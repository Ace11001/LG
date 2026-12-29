import type {
  CircuitDocument,
  LogicValue,
  NetSnapshot,
  Point,
  SubcircuitDef,
  Wire,
} from './types';
import { pinKey } from './types';
import { COMPONENT_DEFS, getComponentPins, getPinWorldPosition } from './components';
import { resolveNetValue } from './logic';
import { isPointOnSegment } from './geometry';

const MAX_DELTA_CYCLES = 256;

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      return x;
    }
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }
}

function ptKey(p: Point): string {
  return `${Math.round(p.x)},${Math.round(p.y)}`;
}

interface NetGraph {
  /** Maps pinKey("compId:pinId") -> net root id */
  pinToNet: Map<string, string>;
  /** Maps wireId -> net root id */
  wireToNet: Map<string, string>;
  /** Maps net root id -> list of output pin references */
  netDrivers: Map<string, Array<{ componentId: string; pinId: string }>>;
  /** Maps net root id -> list of input pin references */
  netSinks: Map<string, Array<{ componentId: string; pinId: string }>>;
  /** Maps net root id -> list of wireIds */
  netWires: Map<string, string[]>;
}

/**
 * Builds the electrical net connectivity graph using union-find.
 * Wires connect when:
 *  - Their endpoints share exact coordinates
 *  - An endpoint lands on another wire's segment (T-junction)
 *  - A wire endpoint is bound to a component pin
 * Crossing wires (perpendicular mid-segment crossing without an endpoint) do NOT connect.
 */
function buildNetGraph(
  doc: CircuitDocument,
  subcircuits?: Record<string, SubcircuitDef>,
): NetGraph {
  const uf = new UnionFind();
  const pinToNode = new Map<string, string>();
  const wireToNode = new Map<string, string>();

  // 1. Register all non-implicit pins with their world positions
  for (const comp of doc.components) {
    const pins = getComponentPins(comp, subcircuits);
    for (const pin of pins) {
      if (pin.implicit) continue;
      const p = getPinWorldPosition(comp, pin, subcircuits);
      const node = `pt:${ptKey(p)}`;
      const pk = pinKey(comp.id, pin.id);
      pinToNode.set(pk, node);
      uf.find(node);
    }
  }

  // 2. Register all wires and connect their endpoints
  const wireEndpoints: Array<{ wire: Wire; start: Point; end: Point }> = [];
  for (const wire of doc.wires) {
    if (wire.points.length === 0) continue;
    const startPt = wire.points[0];
    const endPt = wire.points[wire.points.length - 1];
    const wNode = `wire:${wire.id}`;
    wireToNode.set(wire.id, wNode);

    const sNode = `pt:${ptKey(startPt)}`;
    const eNode = `pt:${ptKey(endPt)}`;
    uf.union(wNode, sNode);
    uf.union(wNode, eNode);

    if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
      const pk = pinKey(wire.start.componentId, wire.start.pinId);
      const pNode = pinToNode.get(pk);
      if (pNode) uf.union(wNode, pNode);
    }
    if (wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
      const pk = pinKey(wire.end.componentId, wire.end.pinId);
      const pNode = pinToNode.get(pk);
      if (pNode) uf.union(wNode, pNode);
    }

    wireEndpoints.push({ wire, start: startPt, end: endPt });
  }

  // 3. Connect T-junctions: endpoints landing on any segment of another wire
  for (let i = 0; i < wireEndpoints.length; i++) {
    const { wire: wA, start, end } = wireEndpoints[i];
    const nodeA = wireToNode.get(wA.id)!;
    for (let j = 0; j < doc.wires.length; j++) {
      const wB = doc.wires[j];
      if (wB.id === wA.id) continue;
      const nodeB = wireToNode.get(wB.id);
      if (!nodeB) continue;
      for (let k = 0; k < wB.points.length - 1; k++) {
        const a = wB.points[k];
        const b = wB.points[k + 1];
        if (isPointOnSegment(start, a, b, 2) || isPointOnSegment(end, a, b, 2)) {
          uf.union(nodeA, nodeB);
          break;
        }
      }
    }
  }

  // 4. Finalize maps
  const pinToNet = new Map<string, string>();
  const wireToNet = new Map<string, string>();
  const netDrivers = new Map<string, Array<{ componentId: string; pinId: string }>>();
  const netSinks = new Map<string, Array<{ componentId: string; pinId: string }>>();
  const netWires = new Map<string, string[]>();

  for (const comp of doc.components) {
    const pins = getComponentPins(comp, subcircuits);
    for (const pin of pins) {
      if (pin.implicit) continue;
      const pk = pinKey(comp.id, pin.id);
      const root = uf.find(pinToNode.get(pk)!);
      pinToNet.set(pk, root);
      if (pin.direction === 'output') {
        const list = netDrivers.get(root) ?? [];
        list.push({ componentId: comp.id, pinId: pin.id });
        netDrivers.set(root, list);
      } else {
        const list = netSinks.get(root) ?? [];
        list.push({ componentId: comp.id, pinId: pin.id });
        netSinks.set(root, list);
      }
    }
  }

  for (const wire of doc.wires) {
    const wNode = wireToNode.get(wire.id);
    if (!wNode) continue;
    const root = uf.find(wNode);
    wireToNet.set(wire.id, root);
    const list = netWires.get(root) ?? [];
    list.push(wire.id);
    netWires.set(root, list);
  }

  return { pinToNet, wireToNet, netDrivers, netSinks, netWires };
}

/**
 * Pure TypeScript 4-state event-driven digital logic simulation engine.
 * Supports delta-cycle propagation, multi-driver contention detection,
 * high-Z floating nets, clocks, and oscillation loop guards.
 */
export class SimulationEngine {
  private internalState = new Map<string, Record<string, unknown>>();
  private outputValues = new Map<string, LogicValue>();
  private childEngines = new Map<string, SimulationEngine>();
  private lastChildSnapshots = new Map<string, NetSnapshot>();
  private tickCount = 0;

  /** Reset all internal component states (clocks, flip-flops, nested subcircuits, etc.) */
  reset(): void {
    this.internalState.clear();
    this.outputValues.clear();
    this.childEngines.clear();
    this.lastChildSnapshots.clear();
    this.tickCount = 0;
  }

  /** Retrieves the last settled snapshot for a nested subcircuit instance path */
  getChildSnapshotByPath(instancePath: string[]): NetSnapshot | undefined {
    let curr: SimulationEngine = this;
    let snap: NetSnapshot | undefined;
    for (const instanceId of instancePath) {
      snap = curr.lastChildSnapshots.get(instanceId);
      const nextEngine = curr.childEngines.get(instanceId);
      if (!snap || !nextEngine) return undefined;
      curr = nextEngine;
    }
    return snap;
  }

  /** Advance all clocks matching the provided IDs (or all clocks if omitted) */
  toggleClocks(doc: CircuitDocument, clockIds?: string[]): void {
    const targetSet = clockIds ? new Set(clockIds) : null;
    for (const comp of doc.components) {
      if (comp.type !== 'CLOCK') continue;
      if (targetSet && !targetSet.has(comp.id)) continue;
      const state = this.getInternalState(comp.id);
      state.clk = state.clk === 1 ? 0 : 1;
    }
  }

  /**
   * Collects all CLOCK components across the circuit hierarchy (including clocks
   * nested inside SUBCIRCUIT instances) with unique per-instance path keys.
   */
  collectClocks(
    doc: CircuitDocument,
    subcircuitsOverride?: Record<string, SubcircuitDef>,
    prefix = '',
    activeStack?: Set<string>,
  ): Array<{ pathKey: string; frequency: number }> {
    const subcircuits = subcircuitsOverride ?? doc.subcircuits ?? {};
    const stack = activeStack ?? new Set<string>();
    const results: Array<{ pathKey: string; frequency: number }> = [];

    for (const comp of doc.components) {
      if (comp.type === 'CLOCK') {
        const pathKey = prefix ? `${prefix}/${comp.id}` : comp.id;
        results.push({
          pathKey,
          frequency: Math.max(0.25, Math.min(16, comp.props.frequency ?? 1)),
        });
      } else if (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId) {
        const sub = subcircuits[comp.props.subcircuitId];
        if (!sub || stack.has(sub.id)) continue;
        const nextStack = new Set(stack);
        nextStack.add(sub.id);
        const childPrefix = prefix ? `${prefix}/${comp.id}` : comp.id;
        const childDoc: CircuitDocument = {
          version: 1,
          name: sub.name,
          mode: sub.mode,
          components: sub.components,
          wires: sub.wires,
          subcircuits,
        };
        results.push(
          ...this.collectClocks(childDoc, subcircuits, childPrefix, nextStack),
        );
      }
    }

    return results;
  }

  /**
   * Toggles clocks matching hierarchical path keys across the root circuit and
   * any nested subcircuit childEngines.
   */
  toggleClocksByPath(
    doc: CircuitDocument,
    pathKeys: Set<string>,
    subcircuitsOverride?: Record<string, SubcircuitDef>,
    prefix = '',
    activeStack?: Set<string>,
  ): void {
    if (pathKeys.size === 0) return;
    const subcircuits = subcircuitsOverride ?? doc.subcircuits ?? {};
    const stack = activeStack ?? new Set<string>();

    for (const comp of doc.components) {
      if (comp.type === 'CLOCK') {
        const pathKey = prefix ? `${prefix}/${comp.id}` : comp.id;
        if (pathKeys.has(pathKey)) {
          const state = this.getInternalState(comp.id);
          state.clk = state.clk === 1 ? 0 : 1;
        }
      } else if (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId) {
        const sub = subcircuits[comp.props.subcircuitId];
        if (!sub || stack.has(sub.id)) continue;
        const childPrefix = prefix ? `${prefix}/${comp.id}` : comp.id;
        const hasMatch = Array.from(pathKeys).some((k) =>
          k.startsWith(`${childPrefix}/`),
        );
        if (!hasMatch) continue;

        let child = this.childEngines.get(comp.id);
        if (!child) {
          child = new SimulationEngine();
          this.childEngines.set(comp.id, child);
        }
        const nextStack = new Set(stack);
        nextStack.add(sub.id);
        const childDoc: CircuitDocument = {
          version: 1,
          name: sub.name,
          mode: sub.mode,
          components: sub.components,
          wires: sub.wires,
          subcircuits,
        };
        child.toggleClocksByPath(
          childDoc,
          pathKeys,
          subcircuits,
          childPrefix,
          nextStack,
        );
      }
    }
  }

  private getInternalState(compId: string): Record<string, unknown> {
    let state = this.internalState.get(compId);
    if (!state) {
      state = {};
      this.internalState.set(compId, state);
    }
    return state;
  }

  /**
   * Settle the circuit using event-driven delta cycles until no net changes
   * or MAX_DELTA_CYCLES is hit (oscillation detected).
   *
   * When settling a subcircuit inside a parent instance, pass `externalInputs`
   * (keyed by SUB_IN component ID) and `activeStack` for cycle detection.
   */
  settle(
    doc: CircuitDocument,
    externalInputs?: Record<string, LogicValue>,
    activeStack?: Set<string>,
    subcircuitsOverride?: Record<string, SubcircuitDef>,
  ): NetSnapshot {
    const subcircuits = subcircuitsOverride ?? doc.subcircuits ?? {};
    const graph = buildNetGraph(doc, subcircuits);
    const compMap = new Map(doc.components.map((c) => [c.id, c]));

    // Prune stale internal states and child engines for removed components
    for (const id of Array.from(this.internalState.keys())) {
      if (!compMap.has(id)) {
        this.internalState.delete(id);
      }
    }
    for (const id of Array.from(this.childEngines.keys())) {
      if (!compMap.has(id)) {
        this.childEngines.delete(id);
        this.lastChildSnapshots.delete(id);
      }
    }

    const netValues = new Map<string, LogicValue>();
    const contentionNets = new Set<string>();

    // Collect all net roots
    const allNets = new Set<string>();
    for (const r of graph.pinToNet.values()) allNets.add(r);
    for (const r of graph.wireToNet.values()) allNets.add(r);

    // Initialize net values from current output cache
    for (const net of allNets) {
      const drivers = graph.netDrivers.get(net) ?? [];
      const driverVals = drivers.map(
        (d) => this.outputValues.get(pinKey(d.componentId, d.pinId)) ?? 'Z',
      );
      const resolved = resolveNetValue(driverVals);
      netValues.set(net, resolved.value);
      if (resolved.contention) contentionNets.add(net);
    }

    // Event-driven queue of components needing evaluation
    const pending = new Set<string>(doc.components.map((c) => c.id));
    let cycles = 0;
    let oscillating = false;

    while (pending.size > 0) {
      if (cycles >= MAX_DELTA_CYCLES) {
        oscillating = true;
        break;
      }
      cycles++;
      this.tickCount++;

      const batch = Array.from(pending);
      pending.clear();

      const dirtyNets = new Set<string>();

      for (const compId of batch) {
        const comp = compMap.get(compId);
        if (!comp) continue;
        const pins = getComponentPins(comp, subcircuits);

        const inputs: Record<string, LogicValue> = {};
        for (const pin of pins) {
          if (pin.direction !== 'input') continue;
          const net = graph.pinToNet.get(pinKey(comp.id, pin.id));
          inputs[pin.id] = net ? (netValues.get(net) ?? 'Z') : 'Z';
        }

        let nextOutputs: Record<string, LogicValue>;
        if (comp.type === 'SUB_IN' && externalInputs) {
          nextOutputs = { out: externalInputs[comp.id] ?? 'Z' };
        } else if (comp.type === 'SUBCIRCUIT') {
          const subId = comp.props.subcircuitId;
          const sub = subId ? subcircuits[subId] : undefined;
          const stack = activeStack ?? new Set<string>();
          if (!sub || stack.has(sub.id)) {
            nextOutputs = {};
            for (const pin of pins) {
              if (pin.direction === 'output') nextOutputs[pin.id] = 'X';
            }
          } else {
            let child = this.childEngines.get(comp.id);
            if (!child) {
              child = new SimulationEngine();
              this.childEngines.set(comp.id, child);
            }
            const nextStack = new Set(stack);
            nextStack.add(sub.id);
            const childDoc: CircuitDocument = {
              version: 1,
              name: sub.name,
              mode: sub.mode,
              components: sub.components,
              wires: sub.wires,
              subcircuits,
            };
            const childSnap = child.settle(childDoc, inputs, nextStack, subcircuits);
            this.lastChildSnapshots.set(comp.id, childSnap);
            if (childSnap.oscillating) oscillating = true;

            nextOutputs = {};
            for (const pin of pins) {
              if (pin.direction === 'output') {
                nextOutputs[pin.id] = childSnap.pinValues[pinKey(pin.id, 'in0')] ?? 'Z';
              }
            }
          }
        } else {
          const def = COMPONENT_DEFS[comp.type];
          nextOutputs = def.evaluate(
            inputs,
            comp.props,
            this.getInternalState(comp.id),
          );
        }

        for (const pin of pins) {
          if (pin.direction !== 'output') continue;
          const pk = pinKey(comp.id, pin.id);
          const nextVal: LogicValue = nextOutputs[pin.id] ?? 'Z';
          if (this.outputValues.get(pk) !== nextVal) {
            this.outputValues.set(pk, nextVal);
            const net = graph.pinToNet.get(pk);
            if (net) dirtyNets.add(net);
          }
        }
      }

      // Resolve dirty nets and queue affected sink components
      for (const net of dirtyNets) {
        const drivers = graph.netDrivers.get(net) ?? [];
        const driverVals = drivers.map(
          (d) => this.outputValues.get(pinKey(d.componentId, d.pinId)) ?? 'Z',
        );
        const resolved = resolveNetValue(driverVals);
        const prevVal = netValues.get(net);

        if (resolved.contention) contentionNets.add(net);
        else contentionNets.delete(net);

        if (prevVal !== resolved.value) {
          netValues.set(net, resolved.value);
          const sinks = graph.netSinks.get(net) ?? [];
          for (const sink of sinks) {
            pending.add(sink.componentId);
          }
        }
      }
    }

    // Build snapshot
    const pinValues: Record<string, LogicValue> = {};
    for (const [pk, net] of graph.pinToNet.entries()) {
      pinValues[pk] = netValues.get(net) ?? 'Z';
    }
    // Expose implicit internal power pins (VCC = 1, GND = 0)
    for (const comp of doc.components) {
      for (const pin of getComponentPins(comp, subcircuits)) {
        if (pin.implicit === 'vcc') pinValues[pinKey(comp.id, pin.id)] = 1;
        else if (pin.implicit === 'gnd') pinValues[pinKey(comp.id, pin.id)] = 0;
      }
    }

    const wireValues: Record<string, LogicValue> = {};
    const contentionWires = new Set<string>();
    for (const [wireId, net] of graph.wireToNet.entries()) {
      wireValues[wireId] = netValues.get(net) ?? 'Z';
      if (contentionNets.has(net)) contentionWires.add(wireId);
    }

    return {
      pinValues,
      wireValues,
      contentionWires,
      tickCount: this.tickCount,
      oscillating,
    };
  }
}

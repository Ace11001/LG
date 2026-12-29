import type {
  CircuitDocument,
  ComponentInstance,
  LogicValue,
  NetSnapshot,
  Point,
  SignalTransition,
  SubcircuitDef,
  TimingSettleResult,
  Wire,
} from './types';
import { pinKey } from './types';
import { COMPONENT_DEFS, getComponentPins, getPinWorldPosition } from './components';
import { resolveNetValue } from './logic';
import { isPointOnSegment } from './geometry';
import {
  getComponentDelayNs,
  getOutputGateGroup,
  isDelayConfigurable,
  roundNs,
  sampleGateDelayNs,
} from './delays';

const MAX_DELTA_CYCLES = 256;
const MAX_TIMING_BATCHES = 1024;
const MAX_TIMING_HORIZON_NS = 1000;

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
  /** Maps net root id -> list of all pinKeys on that net */
  netPins: Map<string, string[]>;
  /** Maps net root id -> list of output pin references */
  netDrivers: Map<string, Array<{ componentId: string; pinId: string }>>;
  /** Maps net root id -> list of input pin references */
  netSinks: Map<string, Array<{ componentId: string; pinId: string }>>;
  /** Maps net root id -> list of wireIds */
  netWires: Map<string, string[]>;
}

/**
 * Computes a structural topology signature for NetGraph caching.
 * Excludes transient input/display properties (switch values, DIP bits, clock frequency,
 * labels, LED colors, custom delayNs) so interactive flips & clock ticks hit the cache.
 */
function computeTopologyKey(
  doc: CircuitDocument,
  subcircuits?: Record<string, SubcircuitDef>,
): string {
  const parts: string[] = [];

  for (const comp of doc.components) {
    let entry = `C:${comp.id}:${comp.type}:${Math.round(comp.x)},${Math.round(comp.y)}:${comp.rotation}:${comp.props.inputCount ?? ''}:${comp.props.subcircuitId ?? ''}`;
    if (comp.type === 'SUBCIRCUIT') {
      const pins = getComponentPins(comp, subcircuits);
      const pinSig = pins
        .map((p) => `${p.id},${p.direction},${p.gridX},${p.gridY},${p.implicit ?? ''}`)
        .join(';');
      entry += `[${pinSig}]`;
    }
    parts.push(entry);
  }

  for (const wire of doc.wires) {
    const pts = wire.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(';');
    const s = `${wire.start.kind}:${wire.start.componentId ?? ''}:${wire.start.pinId ?? ''}`;
    const e = `${wire.end.kind}:${wire.end.componentId ?? ''}:${wire.end.pinId ?? ''}`;
    parts.push(`W:${wire.id}:${s}:${e}:${pts}`);
  }

  return parts.join('|');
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
  const netPins = new Map<string, string[]>();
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

      const pList = netPins.get(root) ?? [];
      pList.push(pk);
      netPins.set(root, pList);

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

  return { pinToNet, wireToNet, netPins, netDrivers, netSinks, netWires };
}

export interface TimingSettleOptions {
  /** Adds small random per-gate delay jitter (Lab 5b race conditions) */
  raceVariance?: boolean;
  /** Explicit starting timestamp in ns (defaults to virtual spacing from previous settle) */
  startTimeNs?: number;
  /** Settle instantly at t = 0 to establish a clean initial steady-state baseline */
  initialBaseline?: boolean;
  /** Optional custom RNG for deterministic tests */
  rng?: () => number;
  /** External SUB_IN values when simulating a subcircuit */
  externalInputs?: Record<string, LogicValue>;
  activeStack?: Set<string>;
  subcircuitsOverride?: Record<string, SubcircuitDef>;
}

interface ScheduledOutputEvent {
  compId: string;
  pinId: string;
  timeNs: number;
  value: LogicValue;
}

/**
 * Pure TypeScript 4-state event-driven digital logic simulation engine.
 * Supports:
 *  - Cached NetGraph by structural topology
 *  - Ideal (zero-delay) delta-cycle propagation
 *  - Discrete-event nanosecond Timing simulation with per-gate delays, inertial
 *    delay cancellation, and optional Race Variance jitter
 *  - Multi-driver contention detection, high-Z floating nets, clocks, and oscillation guards
 */
export class SimulationEngine {
  private internalState = new Map<string, Record<string, unknown>>();
  private outputValues = new Map<string, LogicValue>();
  private childEngines = new Map<string, SimulationEngine>();
  private lastChildSnapshots = new Map<string, NetSnapshot>();
  private cachedTopologyKey: string | null = null;
  private cachedGraph: NetGraph | null = null;
  private tickCount = 0;
  private simTimeNs = 0;
  private hasTimingBaseline = false;

  /** Diagnostic counter incremented whenever NetGraph is rebuilt (exposed for tests) */
  public netGraphBuildCount = 0;

  /** Reset all internal component states (clocks, flip-flops, nested subcircuits, timing clock) */
  reset(): void {
    this.internalState.clear();
    this.outputValues.clear();
    this.childEngines.clear();
    this.lastChildSnapshots.clear();
    this.cachedTopologyKey = null;
    this.cachedGraph = null;
    this.tickCount = 0;
    this.simTimeNs = 0;
    this.hasTimingBaseline = false;
  }

  /** Reset only the virtual nanosecond clock (e.g. when clearing Timing waveforms) */
  resetTimingClock(): void {
    this.simTimeNs = 0;
    this.hasTimingBaseline = false;
  }

  getSimTimeNs(): number {
    return this.simTimeNs;
  }

  private getNetGraph(
    doc: CircuitDocument,
    subcircuits?: Record<string, SubcircuitDef>,
  ): NetGraph {
    const key = computeTopologyKey(doc, subcircuits);
    if (this.cachedGraph && this.cachedTopologyKey === key) {
      return this.cachedGraph;
    }
    const graph = buildNetGraph(doc, subcircuits);
    this.cachedTopologyKey = key;
    this.cachedGraph = graph;
    this.netGraphBuildCount++;
    return graph;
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

  private evaluateComponent(
    comp: ComponentInstance,
    graph: NetGraph,
    netValues: Map<string, LogicValue>,
    subcircuits: Record<string, SubcircuitDef>,
    externalInputs?: Record<string, LogicValue>,
    activeStack?: Set<string>,
  ): { outputs: Record<string, LogicValue>; childOscillating: boolean } {
    const pins = getComponentPins(comp, subcircuits);
    const inputs: Record<string, LogicValue> = {};
    for (const pin of pins) {
      if (pin.direction !== 'input') continue;
      const net = graph.pinToNet.get(pinKey(comp.id, pin.id));
      inputs[pin.id] = net ? (netValues.get(net) ?? 'Z') : 'Z';
    }

    if (comp.type === 'SUB_IN' && externalInputs) {
      return {
        outputs: { out: externalInputs[comp.id] ?? 'Z' },
        childOscillating: false,
      };
    }

    if (comp.type === 'SUBCIRCUIT') {
      const subId = comp.props.subcircuitId;
      const sub = subId ? subcircuits[subId] : undefined;
      const stack = activeStack ?? new Set<string>();
      if (!sub || stack.has(sub.id)) {
        const outputs: Record<string, LogicValue> = {};
        for (const pin of pins) {
          if (pin.direction === 'output') outputs[pin.id] = 'X';
        }
        return { outputs, childOscillating: false };
      }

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

      const outputs: Record<string, LogicValue> = {};
      for (const pin of pins) {
        if (pin.direction === 'output') {
          outputs[pin.id] = childSnap.pinValues[pinKey(pin.id, 'in0')] ?? 'Z';
        }
      }
      return { outputs, childOscillating: childSnap.oscillating };
    }

    const def = COMPONENT_DEFS[comp.type];
    return {
      outputs: def.evaluate(inputs, comp.props, this.getInternalState(comp.id)),
      childOscillating: false,
    };
  }

  private pruneStaleComponents(compMap: Map<string, ComponentInstance>): void {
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
    for (const pk of Array.from(this.outputValues.keys())) {
      const sep = pk.indexOf(':');
      const compId = sep >= 0 ? pk.slice(0, sep) : pk;
      if (!compMap.has(compId)) {
        this.outputValues.delete(pk);
      }
    }
  }

  private buildSnapshot(
    doc: CircuitDocument,
    graph: NetGraph,
    netValues: Map<string, LogicValue>,
    contentionNets: Set<string>,
    subcircuits: Record<string, SubcircuitDef>,
    oscillating: boolean,
  ): NetSnapshot {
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

  /**
   * Settle the circuit using zero-delay event-driven delta cycles (Ideal mode)
   * until no net changes or MAX_DELTA_CYCLES is hit (oscillation detected).
   */
  settle(
    doc: CircuitDocument,
    externalInputs?: Record<string, LogicValue>,
    activeStack?: Set<string>,
    subcircuitsOverride?: Record<string, SubcircuitDef>,
  ): NetSnapshot {
    const subcircuits = subcircuitsOverride ?? doc.subcircuits ?? {};
    const graph = this.getNetGraph(doc, subcircuits);
    const compMap = new Map(doc.components.map((c) => [c.id, c]));

    this.pruneStaleComponents(compMap);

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
        const { outputs: nextOutputs, childOscillating } = this.evaluateComponent(
          comp,
          graph,
          netValues,
          subcircuits,
          externalInputs,
          activeStack,
        );
        if (childOscillating) oscillating = true;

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

    return this.buildSnapshot(
      doc,
      graph,
      netValues,
      contentionNets,
      subcircuits,
      oscillating,
    );
  }

  /**
   * Discrete-event nanosecond propagation delay simulator (Timing mode).
   * - Uses realistic per-type delays (and optional ComponentProps.delayNs overrides).
   * - Schedules multi-gate DIP outputs independently per gate/unit.
   * - Implements inertial delay cancellation (pulses shorter than t_pd cancel pending output events).
   * - Supports optional Race Variance jitter to break symmetric latches (Lab 5b).
   * - Advances virtual nanosecond spacing cleanly only when signal changes actually occur.
   */
  settleTiming(
    doc: CircuitDocument,
    options: TimingSettleOptions = {},
  ): TimingSettleResult {
    const subcircuits = options.subcircuitsOverride ?? doc.subcircuits ?? {};

    // First settle in Timing mode (or explicit baseline): establish steady-state at t = 0
    if (options.initialBaseline || !this.hasTimingBaseline) {
      const snap = this.settle(
        doc,
        options.externalInputs,
        options.activeStack,
        subcircuits,
      );
      this.simTimeNs = 0;
      this.hasTimingBaseline = true;

      const pinTransitions: Record<string, SignalTransition[]> = {};
      for (const [pk, val] of Object.entries(snap.pinValues)) {
        pinTransitions[pk] = [{ timeNs: 0, value: val }];
      }
      const wireTransitions: Record<string, SignalTransition[]> = {};
      for (const [wid, val] of Object.entries(snap.wireValues)) {
        wireTransitions[wid] = [{ timeNs: 0, value: val }];
      }
      return {
        snapshot: snap,
        startTimeNs: 0,
        endTimeNs: 0,
        pinTransitions,
        wireTransitions,
        oscillating: snap.oscillating,
      };
    }

    const raceVariance = Boolean(options.raceVariance);
    const rng = options.rng ?? Math.random;
    const graph = this.getNetGraph(doc, subcircuits);
    const compMap = new Map(doc.components.map((c) => [c.id, c]));

    this.pruneStaleComponents(compMap);

    const tStart =
      options.startTimeNs !== undefined
        ? roundNs(options.startTimeNs)
        : this.simTimeNs === 0
          ? 100
          : Math.ceil((this.simTimeNs + 60) / 50) * 50;

    // Initialize net values from committed outputValues right before tStart
    const netValues = new Map<string, LogicValue>();
    const contentionNets = new Set<string>();
    const allNets = new Set<string>();
    for (const r of graph.pinToNet.values()) allNets.add(r);
    for (const r of graph.wireToNet.values()) allNets.add(r);

    for (const net of allNets) {
      const drivers = graph.netDrivers.get(net) ?? [];
      const driverVals = drivers.map(
        (d) => this.outputValues.get(pinKey(d.componentId, d.pinId)) ?? 'Z',
      );
      const resolved = resolveNetValue(driverVals);
      netValues.set(net, resolved.value);
      if (resolved.contention) contentionNets.add(net);
    }

    const pinTransitions: Record<string, SignalTransition[]> = {};
    const wireTransitions: Record<string, SignalTransition[]> = {};

    const recordNetTransition = (net: string, timeNs: number, value: LogicValue) => {
      const t = roundNs(timeNs);
      const pins = graph.netPins.get(net) ?? [];
      for (const pk of pins) {
        const list = pinTransitions[pk] ?? (pinTransitions[pk] = []);
        const last = list[list.length - 1];
        if (last && Math.abs(last.timeNs - t) < 1e-6) {
          last.value = value;
        } else if (!last || last.value !== value) {
          list.push({ timeNs: t, value });
        }
      }
      const wires = graph.netWires.get(net) ?? [];
      for (const wid of wires) {
        const list = wireTransitions[wid] ?? (wireTransitions[wid] = []);
        const last = list[list.length - 1];
        if (last && Math.abs(last.timeNs - t) < 1e-6) {
          last.value = value;
        } else if (!last || last.value !== value) {
          list.push({ timeNs: t, value });
        }
      }
    };

    const pendingByPin = new Map<string, ScheduledOutputEvent>();
    let oscillating = false;
    let hadActivity = false;

    const scheduleComponentOutputs = (
      comp: ComponentInstance,
      tNow: number,
    ): Set<string> => {
      const immediateDirtyNets = new Set<string>();
      const pins = getComponentPins(comp, subcircuits);
      const { outputs: nextOutputs, childOscillating } = this.evaluateComponent(
        comp,
        graph,
        netValues,
        subcircuits,
        options.externalInputs,
        options.activeStack,
      );
      if (childOscillating) oscillating = true;

      const baseDelay = getComponentDelayNs(comp);
      const groupDelayCache = new Map<string, number>();

      for (const pin of pins) {
        if (pin.direction !== 'output') continue;
        const pk = pinKey(comp.id, pin.id);
        const committed = this.outputValues.get(pk);
        const target: LogicValue = nextOutputs[pin.id] ?? 'Z';
        const existing = pendingByPin.get(pk);

        if (committed === target) {
          // Inertial delay cancellation: input returned before propagation completed
          if (existing) {
            pendingByPin.delete(pk);
          }
          continue;
        }

        // Zero-delay source / 0-ns configured gate commits immediately at tNow
        if (baseDelay <= 0) {
          pendingByPin.delete(pk);
          this.outputValues.set(pk, target);
          hadActivity = true;
          const net = graph.pinToNet.get(pk);
          if (net) immediateDirtyNets.add(net);
          continue;
        }

        // Already scheduled to reach the exact same target value -> keep earlier arrival time
        if (existing && existing.value === target) {
          continue;
        }

        const group = getOutputGateGroup(comp.type, pin.id);
        let delay = groupDelayCache.get(group);
        if (delay === undefined) {
          delay = sampleGateDelayNs(baseDelay, raceVariance, rng);
          groupDelayCache.set(group, delay);
        }

        pendingByPin.set(pk, {
          compId: comp.id,
          pinId: pin.id,
          timeNs: roundNs(tNow + delay),
          value: target,
        });
        hadActivity = true;
      }

      return immediateDirtyNets;
    };

    const resolveNetsAndCollectSinks = (
      dirtyNets: Set<string>,
      tNow: number,
    ): Set<string> => {
      const affectedComps = new Set<string>();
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
          recordNetTransition(net, tNow, resolved.value);
          hadActivity = true;
          const sinks = graph.netSinks.get(net) ?? [];
          for (const sink of sinks) {
            affectedComps.add(sink.componentId);
          }
        }
      }
      return affectedComps;
    };

    // Phase 1 at tStart: evaluate ideal sources (switches, clocks, DIPs, constants, SUB_IN) first
    const sourceDirty = new Set<string>();
    for (const comp of doc.components) {
      if (!isDelayConfigurable(comp.type)) {
        const dirty = scheduleComponentOutputs(comp, tStart);
        for (const n of dirty) sourceDirty.add(n);
      }
    }
    resolveNetsAndCollectSinks(sourceDirty, tStart);

    // Phase 2 at tStart: evaluate all logic/sequential components (catches changed inputs & live edits)
    let zeroCascade = new Set<string>();
    for (const comp of doc.components) {
      if (isDelayConfigurable(comp.type)) {
        const dirty = scheduleComponentOutputs(comp, tStart);
        for (const n of dirty) zeroCascade.add(n);
      }
    }
    // Resolve any 0-ns user-overridden gates that fired at tStart
    let initDelta = 0;
    while (zeroCascade.size > 0 && initDelta < 64) {
      initDelta++;
      const sinks = resolveNetsAndCollectSinks(zeroCascade, tStart);
      zeroCascade = new Set<string>();
      for (const cid of sinks) {
        const c = compMap.get(cid);
        if (!c) continue;
        const dirty = scheduleComponentOutputs(c, tStart);
        for (const n of dirty) zeroCascade.add(n);
      }
    }

    // If nothing changed electrically (e.g. user moved a block or edited a label), don't advance virtual time
    if (!hadActivity && pendingByPin.size === 0) {
      const snap = this.buildSnapshot(
        doc,
        graph,
        netValues,
        contentionNets,
        subcircuits,
        oscillating,
      );
      return {
        snapshot: snap,
        startTimeNs: this.simTimeNs,
        endTimeNs: this.simTimeNs,
        pinTransitions,
        wireTransitions,
        oscillating,
      };
    }

    // Phase 3: Discrete-event priority loop ordered by earliest scheduled timestamp
    let tNow = tStart;
    let batches = 0;

    while (pendingByPin.size > 0) {
      if (batches >= MAX_TIMING_BATCHES) {
        oscillating = true;
        break;
      }

      // Find earliest scheduled event timestamp
      let minTime = Infinity;
      for (const ev of pendingByPin.values()) {
        if (ev.timeNs < minTime) minTime = ev.timeNs;
      }

      if (minTime - tStart > MAX_TIMING_HORIZON_NS) {
        oscillating = true;
        break;
      }

      batches++;
      this.tickCount++;
      tNow = roundNs(minTime);

      // Pop all simultaneous events at tNow (within 1e-4 ns tolerance)
      const dueEvents: ScheduledOutputEvent[] = [];
      for (const [pk, ev] of pendingByPin.entries()) {
        if (ev.timeNs <= tNow + 1e-4) {
          dueEvents.push(ev);
          pendingByPin.delete(pk);
        }
      }

      // Commit all simultaneous driver changes
      const dirtyNets = new Set<string>();
      for (const ev of dueEvents) {
        const pk = pinKey(ev.compId, ev.pinId);
        if (this.outputValues.get(pk) !== ev.value) {
          this.outputValues.set(pk, ev.value);
          const net = graph.pinToNet.get(pk);
          if (net) dirtyNets.add(net);
        }
      }

      // Resolve dirty nets and wake sink components (including 0-ns delta cascades at tNow)
      let sinks = resolveNetsAndCollectSinks(dirtyNets, tNow);
      let deltaGuard = 0;
      while (sinks.size > 0 && deltaGuard < 64) {
        deltaGuard++;
        const nextDirty = new Set<string>();
        for (const compId of sinks) {
          const comp = compMap.get(compId);
          if (!comp) continue;
          const immediate = scheduleComponentOutputs(comp, tNow);
          for (const n of immediate) nextDirty.add(n);
        }
        sinks = nextDirty.size > 0 ? resolveNetsAndCollectSinks(nextDirty, tNow) : new Set();
      }
      if (deltaGuard >= 64) {
        oscillating = true;
        break;
      }
    }

    this.simTimeNs = Math.max(tStart, tNow);

    const snapshot = this.buildSnapshot(
      doc,
      graph,
      netValues,
      contentionNets,
      subcircuits,
      oscillating,
    );

    return {
      snapshot,
      startTimeNs: tStart,
      endTimeNs: this.simTimeNs,
      pinTransitions,
      wireTransitions,
      oscillating,
    };
  }
}

import { describe, expect, it } from 'vitest';
import type {
  CircuitDocument,
  ComponentInstance,
  SubcircuitDef,
  Wire,
} from './types';
import { pinKey } from './types';
import { getComponentPins, getPinWorldPosition } from './components';
import {
  collectSubcircuitClosure,
  countSubcircuitUsages,
  getSubcircuitLayout,
  removeSubcircuitFromDoc,
  wouldCreateCycle,
} from './subcircuits';
import { SimulationEngine } from './engine';

function wirePins(
  id: string,
  a: ComponentInstance,
  aPin: string,
  b: ComponentInstance,
  bPin: string,
  subcircuits?: Record<string, SubcircuitDef>,
): Wire {
  const pinA = getComponentPins(a, subcircuits).find((p) => p.id === aPin)!;
  const pinB = getComponentPins(b, subcircuits).find((p) => p.id === bPin)!;
  const pa = getPinWorldPosition(a, pinA, subcircuits);
  const pb = getPinWorldPosition(b, pinB, subcircuits);
  const mx = Math.round((pa.x + pb.x) / 2);
  return {
    id,
    points: [pa, { x: mx, y: pa.y }, { x: mx, y: pb.y }, pb],
    start: { kind: 'pin', componentId: a.id, pinId: aPin },
    end: { kind: 'pin', componentId: b.id, pinId: bPin },
  };
}

function makeHalfAdderSub(): SubcircuitDef {
  const inA: ComponentInstance = { id: 'ha_in_a', type: 'SUB_IN', x: 0, y: 80, rotation: 0, props: { label: 'A' } };
  const inB: ComponentInstance = { id: 'ha_in_b', type: 'SUB_IN', x: 0, y: 160, rotation: 0, props: { label: 'B' } };
  const xorG: ComponentInstance = { id: 'ha_xor', type: 'XOR', x: 160, y: 60, rotation: 0, props: { inputCount: 2 } };
  const andG: ComponentInstance = { id: 'ha_and', type: 'AND', x: 160, y: 180, rotation: 0, props: { inputCount: 2 } };
  const outS: ComponentInstance = { id: 'ha_out_s', type: 'SUB_OUT', x: 320, y: 80, rotation: 0, props: { label: 'S' } };
  const outC: ComponentInstance = { id: 'ha_out_c', type: 'SUB_OUT', x: 320, y: 180, rotation: 0, props: { label: 'C' } };

  return {
    id: 'sub_ha',
    name: 'Half Adder',
    shortName: 'HA',
    mode: 'standard',
    components: [inA, inB, xorG, andG, outS, outC],
    wires: [
      wirePins('w1', inA, 'out', xorG, 'in0'),
      wirePins('w2', inB, 'out', xorG, 'in1'),
      wirePins('w3', inA, 'out', andG, 'in0'),
      wirePins('w4', inB, 'out', andG, 'in1'),
      wirePins('w5', xorG, 'out', outS, 'in0'),
      wirePins('w6', andG, 'out', outC, 'in0'),
    ],
  };
}

describe('Subcircuits & reusable ICs', () => {
  it('orders boundary pins by Y-position and keeps stable IDs across renames', () => {
    const sub: SubcircuitDef = {
      id: 'sub_order',
      name: 'OrderTest',
      mode: 'standard',
      components: [
        { id: 'in_bottom', type: 'SUB_IN', x: 0, y: 200, rotation: 0, props: { label: 'Z' } },
        { id: 'in_top', type: 'SUB_IN', x: 0, y: 40, rotation: 0, props: { label: 'A' } },
        { id: 'out_1', type: 'SUB_OUT', x: 200, y: 100, rotation: 0, props: { label: 'Y' } },
      ],
      wires: [],
    };

    const layout1 = getSubcircuitLayout(sub);
    expect(layout1.pins.filter((p) => p.direction === 'input').map((p) => p.id)).toEqual([
      'in_top',
      'in_bottom',
    ]);

    // Rename label — pin IDs remain unchanged
    sub.components[1].props.label = 'CLK';
    const layout2 = getSubcircuitLayout(sub);
    expect(layout2.pins.filter((p) => p.direction === 'input').map((p) => p.id)).toEqual([
      'in_top',
      'in_bottom',
    ]);
    expect(layout2.pins.find((p) => p.id === 'in_top')?.label).toBe('CLK');
  });

  it('evaluates a Half Adder subcircuit accurately', () => {
    const haSub = makeHalfAdderSub();
    const subcircuits = { [haSub.id]: haSub };

    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 1 } };
    const haInst: ComponentInstance = { id: 'ha1', type: 'SUBCIRCUIT', x: 160, y: 0, rotation: 0, props: { subcircuitId: haSub.id } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'main',
      mode: 'standard',
      components: [swA, swB, haInst],
      wires: [
        wirePins('w1', swA, 'out', haInst, 'ha_in_a', subcircuits),
        wirePins('w2', swB, 'out', haInst, 'ha_in_b', subcircuits),
      ],
      subcircuits,
    };

    const engine = new SimulationEngine();
    let snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('ha1', 'ha_out_s')]).toBe(0);
    expect(snap.pinValues[pinKey('ha1', 'ha_out_c')]).toBe(1);

    swB.props.value = 0;
    snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('ha1', 'ha_out_s')]).toBe(1);
    expect(snap.pinValues[pinKey('ha1', 'ha_out_c')]).toBe(0);
  });

  it('isolates flip-flop state across multiple instances of the same subcircuit', () => {
    const inD: ComponentInstance = { id: 'd_in', type: 'SUB_IN', x: 0, y: 40, rotation: 0, props: { label: 'D' } };
    const inClk: ComponentInstance = { id: 'clk_in', type: 'SUB_IN', x: 0, y: 120, rotation: 0, props: { label: 'CLK' } };
    const dff: ComponentInstance = { id: 'dff', type: 'D_FF', x: 140, y: 40, rotation: 0, props: {} };
    const outQ: ComponentInstance = { id: 'q_out', type: 'SUB_OUT', x: 300, y: 40, rotation: 0, props: { label: 'Q' } };

    const regSub: SubcircuitDef = {
      id: 'sub_reg',
      name: 'Reg1',
      mode: 'standard',
      components: [inD, inClk, dff, outQ],
      wires: [
        wirePins('w1', inD, 'out', dff, 'd'),
        wirePins('w2', inClk, 'out', dff, 'clk'),
        wirePins('w3', dff, 'q', outQ, 'in0'),
      ],
    };
    const subcircuits = { [regSub.id]: regSub };

    const d1: ComponentInstance = { id: 'd1', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const d2: ComponentInstance = { id: 'd2', type: 'SWITCH', x: 0, y: 200, rotation: 0, props: { value: 0 } };
    const clk: ComponentInstance = { id: 'clk', type: 'SWITCH', x: 0, y: 100, rotation: 0, props: { value: 0 } };
    const r1: ComponentInstance = { id: 'r1', type: 'SUBCIRCUIT', x: 180, y: 0, rotation: 0, props: { subcircuitId: regSub.id } };
    const r2: ComponentInstance = { id: 'r2', type: 'SUBCIRCUIT', x: 180, y: 200, rotation: 0, props: { subcircuitId: regSub.id } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'isolated-state',
      mode: 'standard',
      components: [d1, d2, clk, r1, r2],
      wires: [
        wirePins('w1', d1, 'out', r1, 'd_in', subcircuits),
        wirePins('w2', clk, 'out', r1, 'clk_in', subcircuits),
        wirePins('w3', d2, 'out', r2, 'd_in', subcircuits),
        wirePins('w4', clk, 'out', r2, 'clk_in', subcircuits),
      ],
      subcircuits,
    };

    const engine = new SimulationEngine();
    engine.settle(doc);

    // Rising edge: r1 latches 1, r2 latches 0
    clk.props.value = 1;
    const snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('r1', 'q_out')]).toBe(1);
    expect(snap.pinValues[pinKey('r2', 'q_out')]).toBe(0);

    // Live instance snapshot retrieval matches each copy individually
    expect(engine.getChildSnapshotByPath(['r1'])?.pinValues[pinKey('q_out', 'in0')]).toBe(1);
    expect(engine.getChildSnapshotByPath(['r2'])?.pinValues[pinKey('q_out', 'in0')]).toBe(0);
  });

  it('supports nested subcircuits and live nested snapshot lookup', () => {
    const innerIn: ComponentInstance = { id: 'i_in', type: 'SUB_IN', x: 0, y: 80, rotation: 0, props: { label: 'X' } };
    const notG: ComponentInstance = { id: 'i_not', type: 'NOT', x: 140, y: 60, rotation: 0, props: {} };
    const innerOut: ComponentInstance = { id: 'i_out', type: 'SUB_OUT', x: 280, y: 80, rotation: 0, props: { label: 'Y' } };
    const innerSub: SubcircuitDef = {
      id: 'sub_inner',
      name: 'Inv',
      mode: 'standard',
      components: [innerIn, notG, innerOut],
      wires: [
        wirePins('wi1', innerIn, 'out', notG, 'in0'),
        wirePins('wi2', notG, 'out', innerOut, 'in0'),
      ],
    };

    const oIn: ComponentInstance = { id: 'o_in', type: 'SUB_IN', x: 0, y: 80, rotation: 0, props: { label: 'A' } };
    const innerInst1: ComponentInstance = { id: 'inv1', type: 'SUBCIRCUIT', x: 120, y: 60, rotation: 0, props: { subcircuitId: 'sub_inner' } };
    const innerInst2: ComponentInstance = { id: 'inv2', type: 'SUBCIRCUIT', x: 280, y: 60, rotation: 0, props: { subcircuitId: 'sub_inner' } };
    const oOut: ComponentInstance = { id: 'o_out', type: 'SUB_OUT', x: 440, y: 80, rotation: 0, props: { label: 'B' } };
    const subMap0 = { sub_inner: innerSub };
    const outerSub: SubcircuitDef = {
      id: 'sub_outer',
      name: 'DoubleInv',
      mode: 'standard',
      components: [oIn, innerInst1, innerInst2, oOut],
      wires: [
        wirePins('wo1', oIn, 'out', innerInst1, 'i_in', subMap0),
        wirePins('wo2', innerInst1, 'i_out', innerInst2, 'i_in', subMap0),
        wirePins('wo3', innerInst2, 'i_out', oOut, 'in0', subMap0),
      ],
    };

    const subcircuits = { sub_inner: innerSub, sub_outer: outerSub };
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const outerInst: ComponentInstance = { id: 'out_inst', type: 'SUBCIRCUIT', x: 140, y: 0, rotation: 0, props: { subcircuitId: 'sub_outer' } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'nested',
      mode: 'standard',
      components: [sw, outerInst],
      wires: [wirePins('wm1', sw, 'out', outerInst, 'o_in', subcircuits)],
      subcircuits,
    };

    const engine = new SimulationEngine();
    const snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('out_inst', 'o_out')]).toBe(1);
    expect(engine.getChildSnapshotByPath(['out_inst', 'inv1'])?.pinValues[pinKey('i_out', 'in0')]).toBe(0);
    expect(engine.getChildSnapshotByPath(['out_inst', 'inv2'])?.pinValues[pinKey('i_out', 'in0')]).toBe(1);

    const closure = collectSubcircuitClosure(subcircuits, 'sub_outer');
    expect(Object.keys(closure).sort()).toEqual(['sub_inner', 'sub_outer']);
  });

  it('detects direct and indirect recursion cycles', () => {
    const subA: SubcircuitDef = {
      id: 'A',
      name: 'A',
      mode: 'standard',
      components: [{ id: 'instB', type: 'SUBCIRCUIT', x: 0, y: 0, rotation: 0, props: { subcircuitId: 'B' } }],
      wires: [],
    };
    const subB: SubcircuitDef = {
      id: 'B',
      name: 'B',
      mode: 'standard',
      components: [],
      wires: [],
    };
    const subs = { A: subA, B: subB };

    expect(wouldCreateCycle(subs, 'A', 'A')).toBe(true);
    expect(wouldCreateCycle(subs, 'B', 'A')).toBe(true);
    expect(wouldCreateCycle(subs, 'A', 'B')).toBe(false);
  });

  it('counts usages and cleans up instances and attached wires on deletion', () => {
    const haSub = makeHalfAdderSub();
    const subcircuits = { [haSub.id]: haSub };
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const ha1: ComponentInstance = { id: 'ha1', type: 'SUBCIRCUIT', x: 160, y: 0, rotation: 0, props: { subcircuitId: haSub.id } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'cleanup',
      mode: 'standard',
      components: [sw, ha1],
      wires: [wirePins('w1', sw, 'out', ha1, 'ha_in_a', subcircuits)],
      subcircuits,
    };

    expect(countSubcircuitUsages(doc, haSub.id)).toBe(1);
    removeSubcircuitFromDoc(doc, haSub.id);
    expect(doc.subcircuits?.[haSub.id]).toBeUndefined();
    expect(doc.components.map((c) => c.id)).toEqual(['sw']);
    expect(doc.wires).toHaveLength(0);
  });

  it('collects and toggles clocks nested inside subcircuit instances', () => {
    const clk: ComponentInstance = {
      id: 'inner_clk',
      type: 'CLOCK',
      x: 0,
      y: 60,
      rotation: 0,
      props: { frequency: 2 },
    };
    const outQ: ComponentInstance = {
      id: 'clk_out',
      type: 'SUB_OUT',
      x: 180,
      y: 60,
      rotation: 0,
      props: { label: 'CLK' },
    };
    const oscSub: SubcircuitDef = {
      id: 'sub_osc',
      name: 'Osc',
      mode: 'standard',
      components: [clk, outQ],
      wires: [wirePins('wc1', clk, 'out', outQ, 'in0')],
    };
    const subcircuits = { [oscSub.id]: oscSub };
    const inst1: ComponentInstance = {
      id: 'osc1',
      type: 'SUBCIRCUIT',
      x: 80,
      y: 40,
      rotation: 0,
      props: { subcircuitId: oscSub.id },
    };
    const inst2: ComponentInstance = {
      id: 'osc2',
      type: 'SUBCIRCUIT',
      x: 80,
      y: 180,
      rotation: 0,
      props: { subcircuitId: oscSub.id },
    };
    const doc: CircuitDocument = {
      version: 1,
      name: 'nested-clocks',
      mode: 'standard',
      components: [inst1, inst2],
      wires: [],
      subcircuits,
    };

    const engine = new SimulationEngine();
    const clocks = engine.collectClocks(doc);
    expect(clocks).toEqual([
      { pathKey: 'osc1/inner_clk', frequency: 2 },
      { pathKey: 'osc2/inner_clk', frequency: 2 },
    ]);

    let snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('osc1', 'clk_out')]).toBe(0);
    expect(snap.pinValues[pinKey('osc2', 'clk_out')]).toBe(0);

    // Toggle only inst1's internal clock
    engine.toggleClocksByPath(doc, new Set(['osc1/inner_clk']));
    snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('osc1', 'clk_out')]).toBe(1);
    expect(snap.pinValues[pinKey('osc2', 'clk_out')]).toBe(0);
  });
});

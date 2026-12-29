import { describe, expect, it } from 'vitest';
import type { CircuitDocument, ComponentInstance, Wire } from './types';
import { pinKey } from './types';
import { SimulationEngine } from './engine';
import { COMPONENT_DEFS, getPinWorldPosition } from './components';

function wirePins(
  id: string,
  a: ComponentInstance,
  aPin: string,
  b: ComponentInstance,
  bPin: string,
  midX?: number,
): Wire {
  const pa = getPinWorldPosition(a, COMPONENT_DEFS[a.type].getPins(a.props).find((p) => p.id === aPin)!);
  const pb = getPinWorldPosition(b, COMPONENT_DEFS[b.type].getPins(b.props).find((p) => p.id === bPin)!);
  const mx = midX ?? Math.round((pa.x + pb.x) / 2);
  return {
    id,
    points: [pa, { x: mx, y: pa.y }, { x: mx, y: pb.y }, pb],
    start: { kind: 'pin', componentId: a.id, pinId: aPin },
    end: { kind: 'pin', componentId: b.id, pinId: bPin },
  };
}

describe('4-state SimulationEngine', () => {
  it('evaluates AND, OR, NOT, XOR gates correctly', () => {
    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 0 } };
    const andG: ComponentInstance = { id: 'and1', type: 'AND', x: 160, y: 0, rotation: 0, props: { inputCount: 2 } };
    const orG: ComponentInstance = { id: 'or1', type: 'OR', x: 160, y: 120, rotation: 0, props: { inputCount: 2 } };
    const xorG: ComponentInstance = { id: 'xor1', type: 'XOR', x: 160, y: 240, rotation: 0, props: { inputCount: 2 } };
    const notG: ComponentInstance = { id: 'not1', type: 'NOT', x: 320, y: 0, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'test',
      components: [swA, swB, andG, orG, xorG, notG],
      wires: [
        wirePins('w1', swA, 'out', andG, 'in0', 80),
        wirePins('w2', swB, 'out', andG, 'in1', 120),
        wirePins('w3', swA, 'out', orG, 'in0', 80),
        wirePins('w4', swB, 'out', orG, 'in1', 120),
        wirePins('w5', swA, 'out', xorG, 'in0', 80),
        wirePins('w6', swB, 'out', xorG, 'in1', 120),
        wirePins('w7', andG, 'out', notG, 'in0', 280),
      ],
    };

    const engine = new SimulationEngine();
    const snap = engine.settle(doc);

    expect(snap.pinValues[pinKey('and1', 'out')]).toBe(0);
    expect(snap.pinValues[pinKey('or1', 'out')]).toBe(1);
    expect(snap.pinValues[pinKey('xor1', 'out')]).toBe(1);
    expect(snap.pinValues[pinKey('not1', 'out')]).toBe(1);
    expect(snap.oscillating).toBe(false);
  });

  it('handles 4-state controlling values (0 AND X = 0, 1 OR X = 1)', () => {
    const c0: ComponentInstance = { id: 'c0', type: 'CONST_0', x: 0, y: 0, rotation: 0, props: {} };
    const c1: ComponentInstance = { id: 'c1', type: 'CONST_1', x: 0, y: 80, rotation: 0, props: {} };
    const andG: ComponentInstance = { id: 'and1', type: 'AND', x: 160, y: 0, rotation: 0, props: { inputCount: 2 } };
    const orG: ComponentInstance = { id: 'or1', type: 'OR', x: 160, y: 120, rotation: 0, props: { inputCount: 2 } };

    // Leave second input of both gates floating (Z)
    const doc: CircuitDocument = {
      version: 1,
      name: '4state',
      components: [c0, c1, andG, orG],
      wires: [
        wirePins('w1', c0, 'out', andG, 'in0'),
        wirePins('w2', c1, 'out', orG, 'in0'),
      ],
    };

    const engine = new SimulationEngine();
    const snap = engine.settle(doc);

    expect(snap.pinValues[pinKey('and1', 'out')]).toBe(0);
    expect(snap.pinValues[pinKey('or1', 'out')]).toBe(1);
  });

  it('detects multi-driver contention and resolves to X', () => {
    const c0: ComponentInstance = { id: 'c0', type: 'CONST_0', x: 0, y: 0, rotation: 0, props: {} };
    const c1: ComponentInstance = { id: 'c1', type: 'CONST_1', x: 0, y: 80, rotation: 0, props: {} };
    const led: ComponentInstance = { id: 'led1', type: 'LED', x: 200, y: 40, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'contention',
      components: [c0, c1, led],
      wires: [
        wirePins('w1', c0, 'out', led, 'in0'),
        wirePins('w2', c1, 'out', led, 'in0'),
      ],
    };

    const engine = new SimulationEngine();
    const snap = engine.settle(doc);

    expect(snap.pinValues[pinKey('led1', 'in0')]).toBe('X');
    expect(snap.contentionWires.has('w1')).toBe(true);
    expect(snap.contentionWires.has('w2')).toBe(true);
  });

  it('outputs Z when tri-state buffer is disabled', () => {
    const c1: ComponentInstance = { id: 'c1', type: 'CONST_1', x: 0, y: 0, rotation: 0, props: {} };
    const en: ComponentInstance = { id: 'en', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 0 } };
    const tri: ComponentInstance = { id: 'tri1', type: 'TRISTATE', x: 160, y: 0, rotation: 0, props: {} };
    const probe: ComponentInstance = { id: 'prb', type: 'PROBE', x: 320, y: 0, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'tristate',
      components: [c1, en, tri, probe],
      wires: [
        wirePins('w1', c1, 'out', tri, 'in0'),
        wirePins('w2', en, 'out', tri, 'en'),
        wirePins('w3', tri, 'out', probe, 'in0'),
      ],
    };

    const engine = new SimulationEngine();
    let snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('prb', 'in0')]).toBe('Z');

    en.props.value = 1;
    snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('prb', 'in0')]).toBe(1);
  });

  it('guards against oscillating feedback loop', () => {
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 0 } };
    const nand: ComponentInstance = { id: 'n1', type: 'NAND', x: 140, y: 0, rotation: 0, props: { inputCount: 2 } };
    const doc: CircuitDocument = {
      version: 1,
      name: 'oscillator',
      components: [sw, nand],
      wires: [
        wirePins('w0', sw, 'out', nand, 'in0', 100),
        {
          id: 'w1',
          points: [
            { x: 220, y: 40 },
            { x: 240, y: 40 },
            { x: 240, y: 100 },
            { x: 120, y: 100 },
            { x: 120, y: 40 },
            { x: 140, y: 40 },
          ],
          start: { kind: 'pin', componentId: 'n1', pinId: 'out' },
          end: { kind: 'pin', componentId: 'n1', pinId: 'in1' },
        },
      ],
    };

    const engine = new SimulationEngine();
    // First settle with sw=0 -> NAND outputs stable 1
    let snap = engine.settle(doc);
    expect(snap.oscillating).toBe(false);
    expect(snap.pinValues[pinKey('n1', 'out')]).toBe(1);

    // Toggle sw=1 -> NAND acts as NOT loop starting from 1 -> oscillates!
    sw.props.value = 1;
    snap = engine.settle(doc);
    expect(snap.oscillating).toBe(true);
  });

  it('evaluates Half Adder and Full Adder accurately', () => {
    const ha = COMPONENT_DEFS.HALF_ADDER;
    expect(ha.evaluate({ a: 1, b: 1 }, {}, {})).toEqual({ s: 0, c: 1 });
    expect(ha.evaluate({ a: 1, b: 0 }, {}, {})).toEqual({ s: 1, c: 0 });
    expect(ha.evaluate({ a: 0, b: 0 }, {}, {})).toEqual({ s: 0, c: 0 });

    const fa = COMPONENT_DEFS.FULL_ADDER;
    expect(fa.evaluate({ a: 1, b: 1, cin: 1 }, {}, {})).toEqual({ s: 1, cout: 1 });
    expect(fa.evaluate({ a: 1, b: 1, cin: 0 }, {}, {})).toEqual({ s: 0, cout: 1 });
    expect(fa.evaluate({ a: 0, b: 1, cin: 0 }, {}, {})).toEqual({ s: 1, cout: 0 });
  });

  it('evaluates Mux, Demux, and Decoder', () => {
    const mux2 = COMPONENT_DEFS.MUX2;
    expect(mux2.evaluate({ i0: 0, i1: 1, s0: 0 }, {}, {})).toEqual({ y: 0 });
    expect(mux2.evaluate({ i0: 0, i1: 1, s0: 1 }, {}, {})).toEqual({ y: 1 });
    expect(mux2.evaluate({ i0: 0, i1: 1, s0: 'Z' }, {}, {})).toEqual({ y: 'X' });

    const mux4 = COMPONENT_DEFS.MUX4;
    expect(mux4.evaluate({ i0: 0, i1: 0, i2: 1, i3: 0, s0: 0, s1: 1 }, {}, {})).toEqual({ y: 1 });

    const demux2 = COMPONENT_DEFS.DEMUX2;
    expect(demux2.evaluate({ in0: 1, s0: 1 }, {}, {})).toEqual({ y0: 0, y1: 1 });

    const dec2 = COMPONENT_DEFS.DECODER2;
    expect(dec2.evaluate({ a0: 1, a1: 1, en: 1 }, {}, {})).toEqual({
      y0: 0,
      y1: 0,
      y2: 0,
      y3: 1,
    });
    expect(dec2.evaluate({ a0: 1, a1: 1, en: 0 }, {}, {})).toEqual({
      y0: 0,
      y1: 0,
      y2: 0,
      y3: 0,
    });
  });

  it('evaluates SR Latch, D-FF, JK-FF, and T-FF edge-triggering & reset', () => {
    // SR Latch
    const sr = COMPONENT_DEFS.SR_LATCH;
    const srState: Record<string, unknown> = {};
    expect(sr.evaluate({ s: 1, r: 0 }, {}, srState)).toEqual({ q: 1, qn: 0 });
    expect(sr.evaluate({ s: 0, r: 0 }, {}, srState)).toEqual({ q: 1, qn: 0 }); // hold
    expect(sr.evaluate({ s: 0, r: 1 }, {}, srState)).toEqual({ q: 0, qn: 1 });
    expect(sr.evaluate({ s: 1, r: 1 }, {}, srState)).toEqual({ q: 'X', qn: 'X' });

    // D Flip-Flop
    const dff = COMPONENT_DEFS.D_FF;
    const dState: Record<string, unknown> = {};
    expect(dff.evaluate({ d: 1, clk: 0, rst: 0 }, {}, dState)).toEqual({ q: 0, qn: 1 });
    expect(dff.evaluate({ d: 1, clk: 1, rst: 0 }, {}, dState)).toEqual({ q: 1, qn: 0 }); // rising edge
    expect(dff.evaluate({ d: 0, clk: 1, rst: 0 }, {}, dState)).toEqual({ q: 1, qn: 0 }); // hold while clk high
    expect(dff.evaluate({ d: 0, clk: 1, rst: 1 }, {}, dState)).toEqual({ q: 0, qn: 1 }); // async reset

    // JK Flip-Flop toggle
    const jk = COMPONENT_DEFS.JK_FF;
    const jkState: Record<string, unknown> = {};
    expect(jk.evaluate({ j: 1, k: 1, clk: 0, rst: 0 }, {}, jkState)).toEqual({ q: 0, qn: 1 });
    expect(jk.evaluate({ j: 1, k: 1, clk: 1, rst: 0 }, {}, jkState)).toEqual({ q: 1, qn: 0 });
    expect(jk.evaluate({ j: 1, k: 1, clk: 0, rst: 0 }, {}, jkState)).toEqual({ q: 1, qn: 0 });
    expect(jk.evaluate({ j: 1, k: 1, clk: 1, rst: 0 }, {}, jkState)).toEqual({ q: 0, qn: 1 });

    // T Flip-Flop toggle
    const tff = COMPONENT_DEFS.T_FF;
    const tState: Record<string, unknown> = {};
    expect(tff.evaluate({ t: 1, clk: 0, rst: 0 }, {}, tState)).toEqual({ q: 0, qn: 1 });
    expect(tff.evaluate({ t: 1, clk: 1, rst: 0 }, {}, tState)).toEqual({ q: 1, qn: 0 });
    expect(tff.evaluate({ t: 0, clk: 0, rst: 0 }, {}, tState)).toEqual({ q: 1, qn: 0 });
    expect(tff.evaluate({ t: 0, clk: 1, rst: 0 }, {}, tState)).toEqual({ q: 1, qn: 0 }); // hold when T=0
  });

  it('evaluates Gated SR Latch and D Latch (level-sensitive enable C)', () => {
    const gsr = COMPONENT_DEFS.GATED_SR_LATCH;
    const gsrState: Record<string, unknown> = {};
    // Disabled (C=0) ignores S/R
    expect(gsr.evaluate({ s: 1, c: 0, r: 0 }, {}, gsrState)).toEqual({ q: 0, qn: 1 });
    // Enabled Set
    expect(gsr.evaluate({ s: 1, c: 1, r: 0 }, {}, gsrState)).toEqual({ q: 1, qn: 0 });
    // Disabled holds Q=1 even if R=1
    expect(gsr.evaluate({ s: 0, c: 0, r: 1 }, {}, gsrState)).toEqual({ q: 1, qn: 0 });
    // Enabled Reset
    expect(gsr.evaluate({ s: 0, c: 1, r: 1 }, {}, gsrState)).toEqual({ q: 0, qn: 1 });
    // Forbidden state (S=R=1, C=1) drives Q=Q'=1 (matching 4-NAND Zapah SR)
    expect(gsr.evaluate({ s: 1, c: 1, r: 1 }, {}, gsrState)).toEqual({ q: 1, qn: 1 });

    const dl = COMPONENT_DEFS.D_LATCH;
    const dlState: Record<string, unknown> = {};
    // Disabled holds initial 0
    expect(dl.evaluate({ d: 1, c: 0 }, {}, dlState)).toEqual({ q: 0, qn: 1 });
    // Transparent while C=1
    expect(dl.evaluate({ d: 1, c: 1 }, {}, dlState)).toEqual({ q: 1, qn: 0 });
    // Latched when C drops to 0
    expect(dl.evaluate({ d: 0, c: 0 }, {}, dlState)).toEqual({ q: 1, qn: 0 });
    expect(dl.evaluate({ d: 0, c: 1 }, {}, dlState)).toEqual({ q: 0, qn: 1 });
  });
});

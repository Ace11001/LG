import { describe, expect, it } from 'vitest';
import type { CircuitDocument, ComponentInstance, Wire } from './types';
import { pinKey } from './types';
import { SimulationEngine } from './engine';
import { COMPONENT_DEFS, getPinWorldPosition } from './components';
import {
  DEFAULT_STD_DELAY_NS,
  HC74_TYPICAL_DELAY_NS,
  getComponentDelayNs,
  getDefaultDelayNs,
  isDelayConfigurable,
} from './delays';
import { appendTransitions, detectHazardsInWindow, getSignalValueAt } from './timing';
import { validateCircuitDocument } from './document';

function wirePins(
  id: string,
  a: ComponentInstance,
  aPin: string,
  b: ComponentInstance,
  bPin: string,
  midX?: number,
): Wire {
  const pa = getPinWorldPosition(
    a,
    COMPONENT_DEFS[a.type].getPins(a.props).find((p) => p.id === aPin)!,
  );
  const pb = getPinWorldPosition(
    b,
    COMPONENT_DEFS[b.type].getPins(b.props).find((p) => p.id === bPin)!,
  );
  const mx = midX ?? Math.round((pa.x + pb.x) / 2);
  return {
    id,
    points: [pa, { x: mx, y: pa.y }, { x: mx, y: pb.y }, pb],
    start: { kind: 'pin', componentId: a.id, pinId: aPin },
    end: { kind: 'pin', componentId: b.id, pinId: bPin },
  };
}

describe('M3 — NetGraph caching, propagation delays, hazards & race conditions', () => {
  it('caches NetGraph across switch flips & invalidates on topology edits', () => {
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 0 } };
    const inv: ComponentInstance = { id: 'inv', type: 'NOT', x: 140, y: 0, rotation: 0, props: {} };
    const doc: CircuitDocument = {
      version: 1,
      name: 'cache-test',
      components: [sw, inv],
      wires: [wirePins('w1', sw, 'out', inv, 'in0')],
    };

    const engine = new SimulationEngine();
    expect(engine.netGraphBuildCount).toBe(0);

    engine.settle(doc);
    expect(engine.netGraphBuildCount).toBe(1);

    // Flipping switch or changing label / delayNs should reuse cached NetGraph
    sw.props.value = 1;
    inv.props.label = 'U1';
    inv.props.delayNs = 15;
    const snap = engine.settle(doc);
    expect(snap.pinValues[pinKey('inv', 'out')]).toBe(0);
    expect(engine.netGraphBuildCount).toBe(1);

    // Moving a component invalidates topology cache
    inv.x = 180;
    doc.wires[0] = wirePins('w1', sw, 'out', inv, 'in0');
    engine.settle(doc);
    expect(engine.netGraphBuildCount).toBe(2);
  });

  it('provides realistic per-type default delays and honors custom delayNs override', () => {
    expect(getDefaultDelayNs('AND')).toBe(DEFAULT_STD_DELAY_NS);
    expect(getDefaultDelayNs('NOT')).toBe(10);
    expect(getDefaultDelayNs('HC04')).toBe(9);
    expect(getDefaultDelayNs('HC00')).toBe(10);
    expect(getDefaultDelayNs('HC86')).toBe(14);
    expect(getDefaultDelayNs('HC139')).toBe(18);
    expect(getDefaultDelayNs('HC74')).toBe(20);
    expect(getDefaultDelayNs('HC283')).toBe(22);
    expect(HC74_TYPICAL_DELAY_NS.HC390).toBe(20);

    expect(isDelayConfigurable('SWITCH')).toBe(false);
    expect(isDelayConfigurable('PROBE')).toBe(false);
    expect(isDelayConfigurable('AND')).toBe(true);
    expect(isDelayConfigurable('HC00')).toBe(true);

    const gate: ComponentInstance = {
      id: 'g1',
      type: 'AND',
      x: 0,
      y: 0,
      rotation: 0,
      props: { delayNs: 25 },
    };
    expect(getComponentDelayNs(gate)).toBe(25);
  });

  it('reproduces Lab 3d Static-1 Hazard (F = A*B + !A*C) and detects 10 ns glitch', () => {
    // Classic static-1 hazard: B=1, C=1, A transitions 1 -> 0
    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 1 } };
    const swC: ComponentInstance = { id: 'swC', type: 'SWITCH', x: 0, y: 160, rotation: 0, props: { value: 1 } };
    const notA: ComponentInstance = { id: 'notA', type: 'NOT', x: 140, y: 140, rotation: 0, props: {} };
    const and1: ComponentInstance = { id: 'and1', type: 'AND', x: 280, y: 20, rotation: 0, props: { inputCount: 2 } };
    const and2: ComponentInstance = { id: 'and2', type: 'AND', x: 280, y: 140, rotation: 0, props: { inputCount: 2 } };
    const or1: ComponentInstance = { id: 'or1', type: 'OR', x: 440, y: 80, rotation: 0, props: { inputCount: 2 } };
    const probe: ComponentInstance = { id: 'prb', type: 'PROBE', x: 580, y: 100, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'lab3d-static-1-hazard',
      components: [swA, swB, swC, notA, and1, and2, or1, probe],
      wires: [
        wirePins('w_a_and1', swA, 'out', and1, 'in0', 100),
        wirePins('w_b_and1', swB, 'out', and1, 'in1', 120),
        wirePins('w_a_not', swA, 'out', notA, 'in0', 80),
        wirePins('w_not_and2', notA, 'out', and2, 'in0', 240),
        wirePins('w_c_and2', swC, 'out', and2, 'in1', 220),
        wirePins('w_and1_or', and1, 'out', or1, 'in0', 400),
        wirePins('w_and2_or', and2, 'out', or1, 'in1', 400),
        wirePins('w_or_prb', or1, 'out', probe, 'in0', 540),
      ],
    };

    const engine = new SimulationEngine();
    // Initial steady state at t = 0
    const base = engine.settleTiming(doc, { initialBaseline: true });
    expect(base.endTimeNs).toBe(0);
    expect(base.snapshot.pinValues[pinKey('prb', 'in0')]).toBe(1);

    // Flip A: 1 -> 0
    swA.props.value = 0;
    const res = engine.settleTiming(doc, { raceVariance: false });

    expect(res.startTimeNs).toBe(100);
    expect(res.endTimeNs).toBe(130);
    expect(res.oscillating).toBe(false);
    expect(res.snapshot.pinValues[pinKey('prb', 'in0')]).toBe(1);

    // Verify exact deterministic nanosecond timestamps on probe & wire
    const prbTr = res.pinTransitions[pinKey('prb', 'in0')];
    expect(prbTr).toEqual([
      { timeNs: 120, value: 0 },
      { timeNs: 130, value: 1 },
    ]);
    expect(res.wireTransitions['w_or_prb']).toEqual([
      { timeNs: 120, value: 0 },
      { timeNs: 130, value: 1 },
    ]);

    // Automatic Static-1 hazard detection
    const hazards = detectHazardsInWindow('prb', 1, prbTr);
    expect(hazards).toHaveLength(1);
    expect(hazards[0].kind).toBe('static-1');
    expect(hazards[0].startNs).toBe(120);
    expect(hazards[0].endNs).toBe(130);
    expect(hazards[0].widthNs).toBe(10);

    // No-op settle (e.g. moving a label) does not advance virtual time
    or1.props.label = 'OUT_OR';
    const noop = engine.settleTiming(doc, { raceVariance: false });
    expect(noop.endTimeNs).toBe(130);
    expect(Object.keys(noop.pinTransitions)).toHaveLength(0);
  });

  it('eliminates the Lab 3d Static-1 Hazard when the consensus term B*C is added', () => {
    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 1 } };
    const swC: ComponentInstance = { id: 'swC', type: 'SWITCH', x: 0, y: 160, rotation: 0, props: { value: 1 } };
    const notA: ComponentInstance = { id: 'notA', type: 'NOT', x: 140, y: 140, rotation: 0, props: {} };
    const and1: ComponentInstance = { id: 'and1', type: 'AND', x: 280, y: 20, rotation: 0, props: { inputCount: 2 } };
    const and2: ComponentInstance = { id: 'and2', type: 'AND', x: 280, y: 140, rotation: 0, props: { inputCount: 2 } };
    const and3: ComponentInstance = { id: 'and3', type: 'AND', x: 280, y: 260, rotation: 0, props: { inputCount: 2 } };
    const or1: ComponentInstance = { id: 'or1', type: 'OR', x: 440, y: 80, rotation: 0, props: { inputCount: 3 } };
    const probe: ComponentInstance = { id: 'prb', type: 'PROBE', x: 580, y: 100, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'lab3e-hazard-free',
      components: [swA, swB, swC, notA, and1, and2, and3, or1, probe],
      wires: [
        wirePins('w1', swA, 'out', and1, 'in0', 100),
        wirePins('w2', swB, 'out', and1, 'in1', 120),
        wirePins('w3', swA, 'out', notA, 'in0', 80),
        wirePins('w4', notA, 'out', and2, 'in0', 240),
        wirePins('w5', swC, 'out', and2, 'in1', 220),
        wirePins('w6', swB, 'out', and3, 'in0', 120),
        wirePins('w7', swC, 'out', and3, 'in1', 140),
        wirePins('w8', and1, 'out', or1, 'in0', 400),
        wirePins('w9', and2, 'out', or1, 'in1', 400),
        wirePins('w10', and3, 'out', or1, 'in2', 400),
        wirePins('w11', or1, 'out', probe, 'in0', 540),
      ],
    };

    const engine = new SimulationEngine();
    engine.settleTiming(doc, { initialBaseline: true });
    swA.props.value = 0;
    const res = engine.settleTiming(doc, { raceVariance: false });

    expect(res.snapshot.pinValues[pinKey('prb', 'in0')]).toBe(1);
    expect(res.pinTransitions[pinKey('prb', 'in0')]).toBeUndefined();
  });

  it('schedules cascaded gates inside a single 74HC04 DIP independently (9 ns per stage)', () => {
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 0 } };
    const inv: ComponentInstance = { id: 'u1', type: 'HC04', x: 160, y: 0, rotation: 0, props: {} };
    const prb: ComponentInstance = { id: 'prb', type: 'PROBE', x: 360, y: 0, rotation: 0, props: {} };

    // Chain 3 inverters inside the SAME 74HC04: sw -> a1/y1 -> a2/y2 -> a3/y3 -> prb
    const doc: CircuitDocument = {
      version: 1,
      name: 'hc04-cascade',
      mode: '74hc',
      components: [sw, inv, prb],
      wires: [
        wirePins('w1', sw, 'out', inv, 'a1', 100),
        wirePins('w2', inv, 'y1', inv, 'a2', 120),
        wirePins('w3', inv, 'y2', inv, 'a3', 130),
        wirePins('w4', inv, 'y3', prb, 'in0', 300),
      ],
    };

    const engine = new SimulationEngine();
    const init = engine.settleTiming(doc, { initialBaseline: true });
    expect(init.snapshot.pinValues[pinKey('prb', 'in0')]).toBe(1);

    sw.props.value = 1;
    const res = engine.settleTiming(doc, { raceVariance: false });

    // Stage 1: 100 + 9 = 109 ns, Stage 2: 118 ns, Stage 3: 127 ns
    expect(res.pinTransitions[pinKey('u1', 'y1')]).toEqual([{ timeNs: 109, value: 0 }]);
    expect(res.pinTransitions[pinKey('u1', 'y2')]).toEqual([{ timeNs: 118, value: 1 }]);
    expect(res.pinTransitions[pinKey('u1', 'y3')]).toEqual([{ timeNs: 127, value: 0 }]);
    expect(res.endTimeNs).toBe(127);
  });

  it('reproduces Lab 5b 4-NAND Gated SR Latch race condition on a single 74HC00', () => {
    // 4-NAND Gated SR Latch built on ONE 74HC00:
    // G1: 1Y = NAND(S, C), G2: 2Y = NAND(R, C)
    // G3: 3Y (Q) = NAND(1Y, 4Y), G4: 4Y (Qn) = NAND(2Y, 3Y)
    const buildLatchDoc = (s: 0 | 1, r: 0 | 1, c: 0 | 1): CircuitDocument => {
      const swS: ComponentInstance = { id: 'swS', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: s } };
      const swR: ComponentInstance = { id: 'swR', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: r } };
      const swC: ComponentInstance = { id: 'swC', type: 'SWITCH', x: 0, y: 160, rotation: 0, props: { value: c } };
      const ic: ComponentInstance = { id: 'ic1', type: 'HC00', x: 200, y: 0, rotation: 0, props: {} };
      return {
        version: 1,
        name: 'lab5b-gated-sr',
        mode: '74hc',
        components: [swS, swR, swC, ic],
        wires: [
          wirePins('w_s', swS, 'out', ic, 'a1', 100),
          wirePins('w_c1', swC, 'out', ic, 'b1', 120),
          wirePins('w_r', swR, 'out', ic, 'a2', 110),
          wirePins('w_c2', swC, 'out', ic, 'b2', 120),
          wirePins('w_1y_3a', ic, 'y1', ic, 'a3', 160),
          wirePins('w_4y_3b', ic, 'y4', ic, 'b3', 340),
          wirePins('w_2y_4a', ic, 'y2', ic, 'a4', 170),
          wirePins('w_3y_4b', ic, 'y3', ic, 'b4', 360),
        ],
      };
    };

    // 1. With Race Variance OFF, simultaneous 11 -> 00 oscillates symmetrically
    {
      const doc = buildLatchDoc(1, 1, 1);
      const engine = new SimulationEngine();
      const base = engine.settleTiming(doc, { initialBaseline: true });
      expect(base.snapshot.pinValues[pinKey('ic1', 'y3')]).toBe(1);
      expect(base.snapshot.pinValues[pinKey('ic1', 'y4')]).toBe(1);

      // Simultaneous S=0, R=0 (Stage & Apply)
      doc.components[0].props.value = 0;
      doc.components[1].props.value = 0;
      const res = engine.settleTiming(doc, { raceVariance: false });
      expect(res.oscillating).toBe(true);
    }

    // 2. With Race Variance ON, repeated trials resolve cleanly to complementary (1,0) and (0,1)
    let saw10 = false;
    let saw01 = false;
    for (let trial = 0; trial < 30; trial++) {
      const doc = buildLatchDoc(1, 1, 1);
      const engine = new SimulationEngine();
      engine.settleTiming(doc, { initialBaseline: true });

      doc.components[0].props.value = 0;
      doc.components[1].props.value = 0;
      // Deterministic LCG seeded by trial so test is 100% reproducible
      let seed = (trial + 1) * 1664525 + 1013904223;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      const res = engine.settleTiming(doc, { raceVariance: true, rng });
      expect(res.oscillating).toBe(false);
      const q = res.snapshot.pinValues[pinKey('ic1', 'y3')];
      const qn = res.snapshot.pinValues[pinKey('ic1', 'y4')];
      expect(q === 1 || q === 0).toBe(true);
      expect(qn).toBe(q === 1 ? 0 : 1);
      if (q === 1 && qn === 0) saw10 = true;
      if (q === 0 && qn === 1) saw01 = true;
    }
    expect(saw10).toBe(true);
    expect(saw01).toBe(true);
  });

  it('detects Static-0 and Dynamic hazards and evaluates piecewise waveform queries', () => {
    const s0 = detectHazardsInWindow('out', 0, [
      { timeNs: 120, value: 1 },
      { timeNs: 130, value: 0 },
    ]);
    expect(s0).toHaveLength(1);
    expect(s0[0].kind).toBe('static-0');
    expect(s0[0].widthNs).toBe(10);

    const dyn = detectHazardsInWindow('out', 0, [
      { timeNs: 110, value: 1 },
      { timeNs: 120, value: 0 },
      { timeNs: 130, value: 1 },
    ]);
    expect(dyn).toHaveLength(1);
    expect(dyn[0].kind).toBe('dynamic');
    expect(dyn[0].widthNs).toBe(20);

    const trace = appendTransitions(
      [{ timeNs: 0, value: 0 }],
      [
        { timeNs: 100, value: 1 },
        { timeNs: 100, value: 1 },
        { timeNs: 120, value: 0 },
      ],
    );
    expect(trace).toEqual([
      { timeNs: 0, value: 0 },
      { timeNs: 100, value: 1 },
      { timeNs: 120, value: 0 },
    ]);
    expect(getSignalValueAt(trace, 50)).toBe(0);
    expect(getSignalValueAt(trace, 100)).toBe(1);
    expect(getSignalValueAt(trace, 119.9)).toBe(1);
    expect(getSignalValueAt(trace, 120)).toBe(0);
  });

  it('supports custom per-component delayNs overrides (including 0 ns) and validates in document import', () => {
    // Custom 25 ns delay on NOT gate widens Lab 3d Static-1 glitch from 10 ns to 25 ns
    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 1 } };
    const swC: ComponentInstance = { id: 'swC', type: 'SWITCH', x: 0, y: 160, rotation: 0, props: { value: 1 } };
    const notA: ComponentInstance = { id: 'notA', type: 'NOT', x: 140, y: 140, rotation: 0, props: { delayNs: 25 } };
    const and1: ComponentInstance = { id: 'and1', type: 'AND', x: 280, y: 20, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const and2: ComponentInstance = { id: 'and2', type: 'AND', x: 280, y: 140, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const or1: ComponentInstance = { id: 'or1', type: 'OR', x: 440, y: 80, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const prb: ComponentInstance = { id: 'prb', type: 'PROBE', x: 580, y: 100, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'custom-delay-test',
      components: [swA, swB, swC, notA, and1, and2, or1, prb],
      wires: [
        wirePins('w1', swA, 'out', and1, 'in0', 100),
        wirePins('w2', swB, 'out', and1, 'in1', 120),
        wirePins('w3', swA, 'out', notA, 'in0', 80),
        wirePins('w4', notA, 'out', and2, 'in0', 240),
        wirePins('w5', swC, 'out', and2, 'in1', 220),
        wirePins('w6', and1, 'out', or1, 'in0', 400),
        wirePins('w7', and2, 'out', or1, 'in1', 400),
        wirePins('w8', or1, 'out', prb, 'in0', 540),
      ],
    };

    const valid = validateCircuitDocument(doc);
    expect(valid.ok).toBe(true);

    // Reject negative delayNs in JSON import
    const badDoc = structuredClone(doc);
    badDoc.components[3].props.delayNs = -5;
    expect(validateCircuitDocument(badDoc).ok).toBe(false);

    const engine = new SimulationEngine();
    engine.settleTiming(doc, { initialBaseline: true });
    swA.props.value = 0;
    const res = engine.settleTiming(doc, { raceVariance: false });

    // AND1 drops at 110 -> OR1 drops at 120; NOT1 rises at 125 -> AND2 rises at 135 -> OR1 recovers at 145
    const prbTr = res.pinTransitions[pinKey('prb', 'in0')];
    expect(prbTr).toEqual([
      { timeNs: 120, value: 0 },
      { timeNs: 145, value: 1 },
    ]);
    const hazards = detectHazardsInWindow('prb', 1, prbTr);
    expect(hazards[0].widthNs).toBe(25);
  });

  it('absorbs glitches shorter than downstream gate t_pd via inertial delay cancellation', () => {
    // 10 ns glitch from OR1 (120 -> 130 ns) fed into a 20 ns buffer should be absorbed cleanly
    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { value: 1 } };
    const swC: ComponentInstance = { id: 'swC', type: 'SWITCH', x: 0, y: 160, rotation: 0, props: { value: 1 } };
    const notA: ComponentInstance = { id: 'notA', type: 'NOT', x: 140, y: 140, rotation: 0, props: { delayNs: 10 } };
    const and1: ComponentInstance = { id: 'and1', type: 'AND', x: 280, y: 20, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const and2: ComponentInstance = { id: 'and2', type: 'AND', x: 280, y: 140, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const or1: ComponentInstance = { id: 'or1', type: 'OR', x: 440, y: 80, rotation: 0, props: { inputCount: 2, delayNs: 10 } };
    const slowBuf: ComponentInstance = { id: 'buf', type: 'BUFFER', x: 580, y: 100, rotation: 0, props: { delayNs: 20 } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'inertial-cancel',
      components: [swA, swB, swC, notA, and1, and2, or1, slowBuf],
      wires: [
        wirePins('w1', swA, 'out', and1, 'in0', 100),
        wirePins('w2', swB, 'out', and1, 'in1', 120),
        wirePins('w3', swA, 'out', notA, 'in0', 80),
        wirePins('w4', notA, 'out', and2, 'in0', 240),
        wirePins('w5', swC, 'out', and2, 'in1', 220),
        wirePins('w6', and1, 'out', or1, 'in0', 400),
        wirePins('w7', and2, 'out', or1, 'in1', 400),
        wirePins('w8', or1, 'out', slowBuf, 'in0', 540),
      ],
    };

    const engine = new SimulationEngine();
    engine.settleTiming(doc, { initialBaseline: true });
    swA.props.value = 0;
    const res = engine.settleTiming(doc, { raceVariance: false });

    // OR1 glitches low for 10 ns (120 -> 130), and slowBuf (20 ns) cancels it inertially!
    expect(res.pinTransitions[pinKey('or1', 'out')]).toEqual([
      { timeNs: 120, value: 0 },
      { timeNs: 130, value: 1 },
    ]);
    expect(res.pinTransitions[pinKey('buf', 'out')]).toBeUndefined();
  });
});

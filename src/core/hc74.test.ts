import { describe, expect, it } from 'vitest';
import { HC74_DEFS, type Hc74Type } from './hc74';
import { HC74_INFO, HC74_INFO_ORDER } from './hc74Info';
import { SimulationEngine } from './engine';
import { getComponentPins, getPinWorldPosition } from './components';
import { pinKey, type CircuitDocument, type ComponentInstance } from './types';

describe('74HC chip library', () => {
  it('evaluates 74HC00 quad NAND and 74HC04 hex inverter', () => {
    expect(HC74_DEFS.HC00.evaluate({ a1: 1, b1: 1, a2: 1, b2: 0 }, {}, {})).toMatchObject({
      y1: 0,
      y2: 1,
    });
    expect(HC74_DEFS.HC04.evaluate({ a1: 0, a2: 1 }, {}, {})).toMatchObject({
      y1: 1,
      y2: 0,
    });
  });

  it('evaluates 74HC74 dual D-FF with active-low ~PRE and ~CLR', () => {
    const state: Record<string, unknown> = {};
    // Async clear (~CLR=0)
    expect(
      HC74_DEFS.HC74.evaluate({ d1: 1, clk1: 0, pre1: 1, clr1: 0 }, {}, state),
    ).toMatchObject({ q1: 0, qn1: 1 });
    // Rising edge clocks D=1
    expect(
      HC74_DEFS.HC74.evaluate({ d1: 1, clk1: 1, pre1: 1, clr1: 1 }, {}, state),
    ).toMatchObject({ q1: 1, qn1: 0 });
    // Async preset (~PRE=0) forces Q=1 even when D=0
    expect(
      HC74_DEFS.HC74.evaluate({ d1: 0, clk1: 1, pre1: 0, clr1: 1 }, {}, state),
    ).toMatchObject({ q1: 1, qn1: 0 });
  });

  it('evaluates 74HC138 3-to-8 active-low decoder', () => {
    // Enabled: G1=1, ~G2A=0, ~G2B=0, address CBA = 101 (5) -> ~Y5=0
    const out = HC74_DEFS.HC138.evaluate(
      { a: 1, b: 0, c: 1, g1: 1, g2a: 0, g2b: 0 },
      {},
      {},
    );
    expect(out.y5).toBe(0);
    expect(out.y0).toBe(1);
    expect(out.y7).toBe(1);

    // Disabled when ~G2A=1 -> all high
    const disabled = HC74_DEFS.HC138.evaluate(
      { a: 1, b: 0, c: 1, g1: 1, g2a: 1, g2b: 0 },
      {},
      {},
    );
    expect(disabled.y5).toBe(1);
  });

  it('evaluates 74HC151 8:1 mux with active-low enable', () => {
    expect(
      HC74_DEFS.HC151.evaluate({ e: 0, s0: 1, s1: 1, s2: 0, i3: 1 }, {}, {}),
    ).toEqual({ y: 1, yn: 0 });
    expect(
      HC74_DEFS.HC151.evaluate({ e: 1, s0: 1, s1: 1, s2: 0, i3: 1 }, {}, {}),
    ).toEqual({ y: 0, yn: 1 });
  });

  it('evaluates 74HC161 4-bit synchronous binary counter', () => {
    const state: Record<string, unknown> = {};
    // Load 14 (1110) synchronously
    HC74_DEFS.HC161.evaluate(
      { clk: 0, clr: 1, ld: 0, enp: 1, ent: 1, d0: 0, d1: 1, d2: 1, d3: 1 },
      {},
      state,
    );
    let out = HC74_DEFS.HC161.evaluate(
      { clk: 1, clr: 1, ld: 0, enp: 1, ent: 1, d0: 0, d1: 1, d2: 1, d3: 1 },
      {},
      state,
    );
    expect([out.q3, out.q2, out.q1, out.q0, out.rco]).toEqual([1, 1, 1, 0, 0]);

    // Increment to 15 -> RCO asserts!
    HC74_DEFS.HC161.evaluate({ clk: 0, clr: 1, ld: 1, enp: 1, ent: 1 }, {}, state);
    out = HC74_DEFS.HC161.evaluate({ clk: 1, clr: 1, ld: 1, enp: 1, ent: 1 }, {}, state);
    expect([out.q3, out.q2, out.q1, out.q0, out.rco]).toEqual([1, 1, 1, 1, 1]);

    // Async clear (~CLR=0) resets to 0 immediately
    out = HC74_DEFS.HC161.evaluate({ clk: 1, clr: 0, ld: 1, enp: 1, ent: 1 }, {}, state);
    expect([out.q3, out.q2, out.q1, out.q0, out.rco]).toEqual([0, 0, 0, 0, 0]);
  });

  it('evaluates 74HC283 4-bit binary full adder', () => {
    // 10 (1010) + 7 (0111) + 1 = 18 (10010) -> S=0010, C4=1
    const out = HC74_DEFS.HC283.evaluate(
      {
        a0: 0, a1: 1, a2: 0, a3: 1,
        b0: 1, b1: 1, b2: 1, b3: 0,
        c0: 1,
      },
      {},
      {},
    );
    expect(out).toEqual({ s0: 0, s1: 1, s2: 0, s3: 0, c4: 1 });
  });

  it('uses authentic DIP-14 / DIP-16 pin counts, unique pin numbers, and complete info sheets', () => {
    const dip14: Hc74Type[] = [
      'HC00', 'HC02', 'HC04', 'HC08', 'HC10', 'HC20', 'HC27', 'HC32', 'HC86', 'HC73', 'HC74',
    ];
    for (const key of dip14) {
      const def = HC74_DEFS[key];
      const pins = def.getPins({});
      expect(pins.length).toBe(14);
      expect(pins.some((p) => p.label === 'VCC' && p.implicit === 'vcc')).toBe(true);
      expect(pins.some((p) => p.label === 'GND' && p.implicit === 'gnd')).toBe(true);
      const nums = pins.map((p) => p.pinNumber).sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

      const info = HC74_INFO[key];
      expect(info.packageType).toBe('DIP-14');
      for (const pin of pins) {
        expect(info.pinDescriptions[pin.id], `${key}.${pin.id}`).toBeTruthy();
      }
    }

    const dip16: Hc74Type[] = ['HC138', 'HC139', 'HC151', 'HC153', 'HC161', 'HC283', 'HC390'];
    for (const key of dip16) {
      const def = HC74_DEFS[key];
      const pins = def.getPins({});
      expect(pins.length).toBe(16);
      expect(pins.some((p) => p.label === 'VCC' && p.implicit === 'vcc')).toBe(true);
      expect(pins.some((p) => p.label === 'GND' && p.implicit === 'gnd')).toBe(true);
      const nums = pins.map((p) => p.pinNumber).sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);

      const info = HC74_INFO[key];
      expect(info.packageType).toBe('DIP-16');
      for (const pin of pins) {
        expect(info.pinDescriptions[pin.id], `${key}.${pin.id}`).toBeTruthy();
      }
    }

    expect(new Set(HC74_INFO_ORDER).size).toBe(Object.keys(HC74_DEFS).length);
  });

  it('evaluates 74HC10 (3-NAND), 74HC20 (4-NAND + NC pins), and 74HC27 (3-NOR)', () => {
    expect(
      HC74_DEFS.HC10.evaluate({ a1: 1, b1: 1, c1: 1, a2: 1, b2: 0, c2: 1 }, {}, {}),
    ).toMatchObject({ y1: 0, y2: 1 });

    expect(
      HC74_DEFS.HC20.evaluate(
        { a1: 1, b1: 1, c1: 1, d1: 1, a2: 1, b2: 1, c2: 0, d2: 1 },
        {},
        {},
      ),
    ).toMatchObject({ y1: 0, y2: 1 });
    const pins20 = HC74_DEFS.HC20.getPins({});
    expect(pins20.find((p) => p.pinNumber === 3)?.implicit).toBe('nc');
    expect(pins20.find((p) => p.pinNumber === 11)?.implicit).toBe('nc');

    expect(
      HC74_DEFS.HC27.evaluate({ a1: 0, b1: 0, c1: 0, a2: 0, b2: 1, c2: 0 }, {}, {}),
    ).toMatchObject({ y1: 1, y2: 0 });
  });

  it('evaluates 74HC73 negative-edge JK-FF and uses non-standard VCC=4 / GND=11', () => {
    const pins73 = HC74_DEFS.HC73.getPins({});
    expect(pins73.find((p) => p.id === 'vcc')?.pinNumber).toBe(4);
    expect(pins73.find((p) => p.id === 'gnd')?.pinNumber).toBe(11);

    const state: Record<string, unknown> = {};
    // Rising edge should NOT clock
    HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 0, r1: 1 }, {}, state);
    expect(
      HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 1, r1: 1 }, {}, state),
    ).toMatchObject({ q1: 0, qn1: 1 });
    // Falling edge sets Q=1
    expect(
      HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 0, r1: 1 }, {}, state),
    ).toMatchObject({ q1: 1, qn1: 0 });
    // Toggle on next falling edge
    HC74_DEFS.HC73.evaluate({ j1: 1, k1: 1, cp1: 1, r1: 1 }, {}, state);
    expect(
      HC74_DEFS.HC73.evaluate({ j1: 1, k1: 1, cp1: 0, r1: 1 }, {}, state),
    ).toMatchObject({ q1: 0, qn1: 1 });
    // Set to 1, then async active-low reset (~R=0) clears immediately
    HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 1, r1: 1 }, {}, state);
    HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 0, r1: 1 }, {}, state);
    expect(
      HC74_DEFS.HC73.evaluate({ j1: 1, k1: 0, cp1: 0, r1: 0 }, {}, state),
    ).toMatchObject({ q1: 0, qn1: 1 });
  });

  it('evaluates 74HC139 dual 2:4 decoder and 74HC153 dual 4:1 mux', () => {
    const dec = HC74_DEFS.HC139.evaluate(
      { e1: 0, a1_0: 1, a1_1: 1, e2: 1, a2_0: 0, a2_1: 0 },
      {},
      {},
    );
    expect([dec.y1_0, dec.y1_1, dec.y1_2, dec.y1_3]).toEqual([1, 1, 1, 0]);
    expect([dec.y2_0, dec.y2_1, dec.y2_2, dec.y2_3]).toEqual([1, 1, 1, 1]);

    const mux = HC74_DEFS.HC153.evaluate(
      { e1: 0, e2: 0, s0: 0, s1: 1, i1_2: 1, i2_2: 0 },
      {},
      {},
    );
    expect(mux).toEqual({ y1: 1, y2: 0 });
    expect(
      HC74_DEFS.HC153.evaluate({ e1: 1, e2: 0, s0: 0, s1: 1, i1_2: 1, i2_2: 1 }, {}, {}),
    ).toEqual({ y1: 0, y2: 1 });
  });

  it('counts BCD 0–9 cleanly on 74HC390 when 1QA is wired externally to 1CKB (Lab 6b)', () => {
    const clkSw: ComponentInstance = {
      id: 'sw_clk',
      type: 'SWITCH',
      x: 0,
      y: 20,
      rotation: 0,
      props: { value: 1 },
    };
    const clrSw: ComponentInstance = {
      id: 'sw_clr',
      type: 'SWITCH',
      x: 0,
      y: 80,
      rotation: 0,
      props: { value: 0 },
    };
    const chip: ComponentInstance = {
      id: 'u1',
      type: 'HC390',
      x: 140,
      y: 20,
      rotation: 0,
      props: {},
    };
    const p = (comp: ComponentInstance, pinId: string) =>
      getPinWorldPosition(comp, getComponentPins(comp).find((x) => x.id === pinId)!);

    const doc: CircuitDocument = {
      version: 1,
      name: 'hc390-bcd',
      mode: '74hc',
      components: [clkSw, clrSw, chip],
      wires: [
        {
          id: 'w_clk',
          points: [p(clkSw, 'out'), p(chip, 'cka1')],
          start: { kind: 'pin', componentId: 'sw_clk', pinId: 'out' },
          end: { kind: 'pin', componentId: 'u1', pinId: 'cka1' },
        },
        {
          id: 'w_clr',
          points: [p(clrSw, 'out'), p(chip, 'clr1')],
          start: { kind: 'pin', componentId: 'sw_clr', pinId: 'out' },
          end: { kind: 'pin', componentId: 'u1', pinId: 'clr1' },
        },
        {
          id: 'w_bcd',
          points: [p(chip, 'qa1'), p(chip, 'ckb1')],
          start: { kind: 'pin', componentId: 'u1', pinId: 'qa1' },
          end: { kind: 'pin', componentId: 'u1', pinId: 'ckb1' },
        },
      ],
    };

    const engine = new SimulationEngine();
    const readVal = () => {
      const snap = engine.settle(doc);
      const a = snap.pinValues[pinKey('u1', 'qa1')] as number;
      const b = snap.pinValues[pinKey('u1', 'qb1')] as number;
      const c = snap.pinValues[pinKey('u1', 'qc1')] as number;
      const d = snap.pinValues[pinKey('u1', 'qd1')] as number;
      return (d << 3) | (c << 2) | (b << 1) | a;
    };

    const sequence: number[] = [readVal()];
    for (let step = 0; step < 10; step++) {
      clkSw.props.value = 0; // falling edge increments
      sequence.push(readVal());
      clkSw.props.value = 1; // rising edge holds
      engine.settle(doc);
    }
    expect(sequence).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);

    // Advance to 3 then test active-HIGH CLR
    for (let step = 0; step < 3; step++) {
      clkSw.props.value = 0;
      engine.settle(doc);
      clkSw.props.value = 1;
      engine.settle(doc);
    }
    expect(readVal()).toBe(3);
    clrSw.props.value = 1;
    expect(readVal()).toBe(0);
  });
});

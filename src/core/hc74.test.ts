import { describe, expect, it } from 'vitest';
import { HC74_DEFS } from './hc74';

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

  it('uses authentic DIP-14 / DIP-16 pin counts with implicit VCC and GND', () => {
    const dip14 = [HC74_DEFS.HC00, HC74_DEFS.HC02, HC74_DEFS.HC04, HC74_DEFS.HC08, HC74_DEFS.HC32, HC74_DEFS.HC86, HC74_DEFS.HC74];
    for (const def of dip14) {
      const pins = def.getPins({});
      expect(pins.length).toBe(14);
      expect(pins.some((p) => p.label === 'VCC' && p.implicit === 'vcc')).toBe(true);
      expect(pins.some((p) => p.label === 'GND' && p.implicit === 'gnd')).toBe(true);
    }

    const dip16 = [HC74_DEFS.HC138, HC74_DEFS.HC151, HC74_DEFS.HC161, HC74_DEFS.HC283];
    for (const def of dip16) {
      const pins = def.getPins({});
      expect(pins.length).toBe(16);
      expect(pins.some((p) => p.label === 'VCC' && p.implicit === 'vcc')).toBe(true);
      expect(pins.some((p) => p.label === 'GND' && p.implicit === 'gnd')).toBe(true);
    }
  });
});

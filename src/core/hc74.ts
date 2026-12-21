import type { ComponentDefinition } from './components';
import type { LogicValue, PinDef } from './types';
import {
  logicAnd,
  logicNand,
  logicNor,
  logicNot,
  logicOr,
  logicXor,
} from './logic';

const DIP_WIDTH = 4; // Slim, realistic 74HC DIP proportion (80px wide)

/** Helper to build an authentic counter-clockwise DIP pinout (left: 1..N/2 top->bot, right: N..N/2+1 top->bot) */
function makeDipPins(
  left: Array<{ id: string; label: string; direction: 'input' | 'output'; implicit?: 'vcc' | 'gnd' }>,
  rightTopToBottom: Array<{ id: string; label: string; direction: 'input' | 'output'; implicit?: 'vcc' | 'gnd' }>,
): PinDef[] {
  const pins: PinDef[] = [];
  left.forEach((p, idx) => {
    pins.push({
      id: p.id,
      label: p.label,
      direction: p.direction,
      side: 'left',
      gridX: 0,
      gridY: idx + 1,
      implicit: p.implicit,
    });
  });
  rightTopToBottom.forEach((p, idx) => {
    pins.push({
      id: p.id,
      label: p.label,
      direction: p.direction,
      side: 'right',
      gridX: DIP_WIDTH,
      gridY: idx + 1,
      implicit: p.implicit,
    });
  });
  return pins;
}

/** Standard 74HC00 / 08 / 32 / 86 DIP-14 quad 2-input gate pinout */
function makeQuadGateDip14(
  type: 'HC00' | 'HC08' | 'HC32' | 'HC86',
  shortName: string,
  name: string,
  description: string,
  fn: (vals: LogicValue[]) => LogicValue,
): ComponentDefinition {
  const pins = makeDipPins(
    [
      { id: 'a1', label: '1A', direction: 'input' },
      { id: 'b1', label: '1B', direction: 'input' },
      { id: 'y1', label: '1Y', direction: 'output' },
      { id: 'a2', label: '2A', direction: 'input' },
      { id: 'b2', label: '2B', direction: 'input' },
      { id: 'y2', label: '2Y', direction: 'output' },
      { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
    ],
    [
      { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
      { id: 'b4', label: '4B', direction: 'input' },
      { id: 'a4', label: '4A', direction: 'input' },
      { id: 'y4', label: '4Y', direction: 'output' },
      { id: 'b3', label: '3B', direction: 'input' },
      { id: 'a3', label: '3A', direction: 'input' },
      { id: 'y3', label: '3Y', direction: 'output' },
    ],
  );

  return {
    type,
    name,
    shortName,
    category: '74HC Gates',
    library: '74hc',
    description,
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 8 }),
    getPins: () => pins,
    evaluate: (inputs) => ({
      y1: fn([inputs.a1 ?? 'Z', inputs.b1 ?? 'Z']),
      y2: fn([inputs.a2 ?? 'Z', inputs.b2 ?? 'Z']),
      y3: fn([inputs.a3 ?? 'Z', inputs.b3 ?? 'Z']),
      y4: fn([inputs.a4 ?? 'Z', inputs.b4 ?? 'Z']),
    }),
  };
}

function evalDff74(
  d: LogicValue,
  clk: LogicValue,
  preN: LogicValue,
  clrN: LogicValue,
  prefix: string,
  state: Record<string, unknown>,
): { q: LogicValue; qn: LogicValue } {
  const qKey = `${prefix}_q`;
  const clkKey = `${prefix}_clk`;
  let q: LogicValue = (state[qKey] as LogicValue | undefined) ?? 0;
  const prevClk = state[clkKey] as LogicValue | undefined;

  if (preN === 0 && clrN === 0) {
    state[qKey] = 'X';
    state[clkKey] = clk;
    return { q: 1, qn: 1 };
  }
  if (preN === 0) {
    q = 1;
  } else if (clrN === 0) {
    q = 0;
  } else if (prevClk === 0 && clk === 1) {
    q = d === 0 || d === 1 ? d : 'X';
  }

  state[qKey] = q;
  state[clkKey] = clk;
  return { q, qn: logicNot(q) };
}

export const HC74_DEFS: Record<
  | 'HC00'
  | 'HC02'
  | 'HC04'
  | 'HC08'
  | 'HC32'
  | 'HC86'
  | 'HC74'
  | 'HC138'
  | 'HC151'
  | 'HC161'
  | 'HC283',
  ComponentDefinition
> = {
  HC00: makeQuadGateDip14(
    'HC00',
    '74HC00',
    '74HC00 Quad NAND',
    'DIP-14 Quad 2-input NAND. VCC/GND auto-connected.',
    logicNand,
  ),

  // 74HC02 has the classic swapped NOR pinout (1Y on pin 1, 1A on pin 2, 1B on pin 3)
  HC02: {
    type: 'HC02',
    name: '74HC02 Quad NOR',
    shortName: '74HC02',
    category: '74HC Gates',
    library: '74hc',
    description: 'DIP-14 Quad 2-input NOR (authentic pinout: 1Y,1A,1B). VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 8 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'y1', label: '1Y', direction: 'output' },
          { id: 'a1', label: '1A', direction: 'input' },
          { id: 'b1', label: '1B', direction: 'input' },
          { id: 'y2', label: '2Y', direction: 'output' },
          { id: 'a2', label: '2A', direction: 'input' },
          { id: 'b2', label: '2B', direction: 'input' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'y4', label: '4Y', direction: 'output' },
          { id: 'b4', label: '4B', direction: 'input' },
          { id: 'a4', label: '4A', direction: 'input' },
          { id: 'y3', label: '3Y', direction: 'output' },
          { id: 'b3', label: '3B', direction: 'input' },
          { id: 'a3', label: '3A', direction: 'input' },
        ],
      ),
    evaluate: (inputs) => ({
      y1: logicNor([inputs.a1 ?? 'Z', inputs.b1 ?? 'Z']),
      y2: logicNor([inputs.a2 ?? 'Z', inputs.b2 ?? 'Z']),
      y3: logicNor([inputs.a3 ?? 'Z', inputs.b3 ?? 'Z']),
      y4: logicNor([inputs.a4 ?? 'Z', inputs.b4 ?? 'Z']),
    }),
  },

  HC08: makeQuadGateDip14(
    'HC08',
    '74HC08',
    '74HC08 Quad AND',
    'DIP-14 Quad 2-input AND. VCC/GND auto-connected.',
    logicAnd,
  ),
  HC32: makeQuadGateDip14(
    'HC32',
    '74HC32',
    '74HC32 Quad OR',
    'DIP-14 Quad 2-input OR. VCC/GND auto-connected.',
    logicOr,
  ),
  HC86: makeQuadGateDip14(
    'HC86',
    '74HC86',
    '74HC86 Quad XOR',
    'DIP-14 Quad 2-input XOR. VCC/GND auto-connected.',
    logicXor,
  ),

  HC04: {
    type: 'HC04',
    name: '74HC04 Hex INV',
    shortName: '74HC04',
    category: '74HC Gates',
    library: '74hc',
    description: 'DIP-14 Hex Inverter. VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 8 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'a1', label: '1A', direction: 'input' },
          { id: 'y1', label: '1Y', direction: 'output' },
          { id: 'a2', label: '2A', direction: 'input' },
          { id: 'y2', label: '2Y', direction: 'output' },
          { id: 'a3', label: '3A', direction: 'input' },
          { id: 'y3', label: '3Y', direction: 'output' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'a6', label: '6A', direction: 'input' },
          { id: 'y6', label: '6Y', direction: 'output' },
          { id: 'a5', label: '5A', direction: 'input' },
          { id: 'y5', label: '5Y', direction: 'output' },
          { id: 'a4', label: '4A', direction: 'input' },
          { id: 'y4', label: '4Y', direction: 'output' },
        ],
      ),
    evaluate: (inputs) => ({
      y1: logicNot(inputs.a1 ?? 'Z'),
      y2: logicNot(inputs.a2 ?? 'Z'),
      y3: logicNot(inputs.a3 ?? 'Z'),
      y4: logicNot(inputs.a4 ?? 'Z'),
      y5: logicNot(inputs.a5 ?? 'Z'),
      y6: logicNot(inputs.a6 ?? 'Z'),
    }),
  },

  HC74: {
    type: 'HC74',
    name: '74HC74 Dual D-FF',
    shortName: '74HC74',
    category: '74HC Sequential',
    library: '74hc',
    description: 'DIP-14 Dual D flip-flop with active-low async ~PRE & ~CLR. VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 8 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'clr1', label: '~1C', direction: 'input' },
          { id: 'd1', label: '1D', direction: 'input' },
          { id: 'clk1', label: '1CK', direction: 'input' },
          { id: 'pre1', label: '~1P', direction: 'input' },
          { id: 'q1', label: '1Q', direction: 'output' },
          { id: 'qn1', label: '~1Q', direction: 'output' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'clr2', label: '~2C', direction: 'input' },
          { id: 'd2', label: '2D', direction: 'input' },
          { id: 'clk2', label: '2CK', direction: 'input' },
          { id: 'pre2', label: '~2P', direction: 'input' },
          { id: 'q2', label: '2Q', direction: 'output' },
          { id: 'qn2', label: '~2Q', direction: 'output' },
        ],
      ),
    evaluate: (inputs, _props, state) => {
      const f1 = evalDff74(
        inputs.d1 ?? 'Z',
        inputs.clk1 ?? 'Z',
        inputs.pre1 ?? 1,
        inputs.clr1 ?? 1,
        'f1',
        state,
      );
      const f2 = evalDff74(
        inputs.d2 ?? 'Z',
        inputs.clk2 ?? 'Z',
        inputs.pre2 ?? 1,
        inputs.clr2 ?? 1,
        'f2',
        state,
      );
      return { q1: f1.q, qn1: f1.qn, q2: f2.q, qn2: f2.qn };
    },
  },

  HC161: {
    type: 'HC161',
    name: '74HC161 4-bit Cnt',
    shortName: '74HC161',
    category: '74HC Sequential',
    library: '74hc',
    description: 'DIP-16 4-bit sync binary counter (~CLR, ~LD, ENP, ENT). VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 9 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'clr', label: '~CR', direction: 'input' },
          { id: 'clk', label: 'CK', direction: 'input' },
          { id: 'd0', label: 'D0', direction: 'input' },
          { id: 'd1', label: 'D1', direction: 'input' },
          { id: 'd2', label: 'D2', direction: 'input' },
          { id: 'd3', label: 'D3', direction: 'input' },
          { id: 'enp', label: 'ENP', direction: 'input' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'rco', label: 'RCO', direction: 'output' },
          { id: 'q0', label: 'Q0', direction: 'output' },
          { id: 'q1', label: 'Q1', direction: 'output' },
          { id: 'q2', label: 'Q2', direction: 'output' },
          { id: 'q3', label: 'Q3', direction: 'output' },
          { id: 'ent', label: 'ENT', direction: 'input' },
          { id: 'ld', label: '~LD', direction: 'input' },
        ],
      ),
    evaluate: (inputs, _props, state) => {
      const clk = inputs.clk ?? 0;
      const clr = inputs.clr ?? 1;
      const ld = inputs.ld ?? 1;
      const enp = inputs.enp ?? 1;
      const ent = inputs.ent ?? 1;
      const prevClk = state.prevClk as LogicValue | undefined;
      let count = (state.count as number | undefined) ?? 0;

      if (clr === 0) {
        count = 0;
      } else if (prevClk === 0 && clk === 1) {
        if (ld === 0) {
          const d0 = inputs.d0 === 1 ? 1 : 0;
          const d1 = inputs.d1 === 1 ? 2 : 0;
          const d2 = inputs.d2 === 1 ? 4 : 0;
          const d3 = inputs.d3 === 1 ? 8 : 0;
          count = d0 | d1 | d2 | d3;
        } else if (enp === 1 && ent === 1) {
          count = (count + 1) & 0x0f;
        }
      }

      state.count = count;
      state.prevClk = clk;

      return {
        q0: (count & 1) as 0 | 1,
        q1: ((count >> 1) & 1) as 0 | 1,
        q2: ((count >> 2) & 1) as 0 | 1,
        q3: ((count >> 3) & 1) as 0 | 1,
        rco: count === 15 && ent === 1 ? 1 : 0,
      };
    },
  },

  HC138: {
    type: 'HC138',
    name: '74HC138 3:8 Dec',
    shortName: '74HC138',
    category: '74HC MSI',
    library: '74hc',
    description: 'DIP-16 3-to-8 active-low decoder (G1=1, ~G2A=0, ~G2B=0). VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 9 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'a', label: 'A', direction: 'input' },
          { id: 'b', label: 'B', direction: 'input' },
          { id: 'c', label: 'C', direction: 'input' },
          { id: 'g2a', label: '~G2A', direction: 'input' },
          { id: 'g2b', label: '~G2B', direction: 'input' },
          { id: 'g1', label: 'G1', direction: 'input' },
          { id: 'y7', label: '~Y7', direction: 'output' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'y0', label: '~Y0', direction: 'output' },
          { id: 'y1', label: '~Y1', direction: 'output' },
          { id: 'y2', label: '~Y2', direction: 'output' },
          { id: 'y3', label: '~Y3', direction: 'output' },
          { id: 'y4', label: '~Y4', direction: 'output' },
          { id: 'y5', label: '~Y5', direction: 'output' },
          { id: 'y6', label: '~Y6', direction: 'output' },
        ],
      ),
    evaluate: (inputs) => {
      const allHigh: Record<string, LogicValue> = {
        y0: 1, y1: 1, y2: 1, y3: 1, y4: 1, y5: 1, y6: 1, y7: 1,
      };
      if (inputs.g1 !== 1 || inputs.g2a !== 0 || inputs.g2b !== 0) {
        return allHigh;
      }
      const a = inputs.a ?? 'Z';
      const b = inputs.b ?? 'Z';
      const c = inputs.c ?? 'Z';
      if ((a !== 0 && a !== 1) || (b !== 0 && b !== 1) || (c !== 0 && c !== 1)) {
        return { y0: 'X', y1: 'X', y2: 'X', y3: 'X', y4: 'X', y5: 'X', y6: 'X', y7: 'X' };
      }
      const idx = (c << 2) | (b << 1) | a;
      allHigh[`y${idx}`] = 0;
      return allHigh;
    },
  },

  HC151: {
    type: 'HC151',
    name: '74HC151 8:1 Mux',
    shortName: '74HC151',
    category: '74HC MSI',
    library: '74hc',
    description: 'DIP-16 8-to-1 mux with active-low ~E and Y/~Y outputs. VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 9 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 'i3', label: 'I3', direction: 'input' },
          { id: 'i2', label: 'I2', direction: 'input' },
          { id: 'i1', label: 'I1', direction: 'input' },
          { id: 'i0', label: 'I0', direction: 'input' },
          { id: 'y', label: 'Y', direction: 'output' },
          { id: 'yn', label: '~Y', direction: 'output' },
          { id: 'e', label: '~E', direction: 'input' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'i4', label: 'I4', direction: 'input' },
          { id: 'i5', label: 'I5', direction: 'input' },
          { id: 'i6', label: 'I6', direction: 'input' },
          { id: 'i7', label: 'I7', direction: 'input' },
          { id: 's2', label: 'S2', direction: 'input' },
          { id: 's1', label: 'S1', direction: 'input' },
          { id: 's0', label: 'S0', direction: 'input' },
        ],
      ),
    evaluate: (inputs) => {
      if (inputs.e === 1) return { y: 0, yn: 1 };
      if (inputs.e !== 0) return { y: 'X', yn: 'X' };
      const s0 = inputs.s0 ?? 'Z';
      const s1 = inputs.s1 ?? 'Z';
      const s2 = inputs.s2 ?? 'Z';
      if ((s0 !== 0 && s0 !== 1) || (s1 !== 0 && s1 !== 1) || (s2 !== 0 && s2 !== 1)) {
        return { y: 'X', yn: 'X' };
      }
      const idx = (s2 << 2) | (s1 << 1) | s0;
      const y = inputs[`i${idx}`] ?? 'Z';
      return { y, yn: logicNot(y) };
    },
  },

  HC283: {
    type: 'HC283',
    name: '74HC283 4-bit Add',
    shortName: '74HC283',
    category: '74HC MSI',
    library: '74hc',
    description: 'DIP-16 4-bit binary full adder (C0 in, C4 out). VCC/GND auto-connected.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: DIP_WIDTH, heightUnits: 9 }),
    getPins: () =>
      makeDipPins(
        [
          { id: 's1', label: 'S1', direction: 'output' },
          { id: 'b1', label: 'B1', direction: 'input' },
          { id: 'a1', label: 'A1', direction: 'input' },
          { id: 's0', label: 'S0', direction: 'output' },
          { id: 'a0', label: 'A0', direction: 'input' },
          { id: 'b0', label: 'B0', direction: 'input' },
          { id: 'c0', label: 'C0', direction: 'input' },
          { id: 'gnd', label: 'GND', direction: 'input', implicit: 'gnd' },
        ],
        [
          { id: 'vcc', label: 'VCC', direction: 'input', implicit: 'vcc' },
          { id: 'b2', label: 'B2', direction: 'input' },
          { id: 'a2', label: 'A2', direction: 'input' },
          { id: 's2', label: 'S2', direction: 'output' },
          { id: 'a3', label: 'A3', direction: 'input' },
          { id: 'b3', label: 'B3', direction: 'input' },
          { id: 's3', label: 'S3', direction: 'output' },
          { id: 'c4', label: 'C4', direction: 'output' },
        ],
      ),
    evaluate: (inputs) => {
      const bits = [
        inputs.a0, inputs.a1, inputs.a2, inputs.a3,
        inputs.b0, inputs.b1, inputs.b2, inputs.b3,
        inputs.c0,
      ];
      if (bits.some((v) => v !== 0 && v !== 1)) {
        return { s0: 'X', s1: 'X', s2: 'X', s3: 'X', c4: 'X' };
      }
      const a = (inputs.a0 as number) | ((inputs.a1 as number) << 1) | ((inputs.a2 as number) << 2) | ((inputs.a3 as number) << 3);
      const b = (inputs.b0 as number) | ((inputs.b1 as number) << 1) | ((inputs.b2 as number) << 2) | ((inputs.b3 as number) << 3);
      const sum = a + b + (inputs.c0 as number);
      return {
        s0: (sum & 1) as 0 | 1,
        s1: ((sum >> 1) & 1) as 0 | 1,
        s2: ((sum >> 2) & 1) as 0 | 1,
        s3: ((sum >> 3) & 1) as 0 | 1,
        c4: ((sum >> 4) & 1) as 0 | 1,
      };
    },
  },
};

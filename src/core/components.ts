import type {
  ComponentCategory,
  ComponentInstance,
  ComponentProps,
  ComponentType,
  LogicValue,
  PinDef,
  PinSide,
  Point,
  Rotation,
  SubcircuitDef,
} from './types';
import { GRID_SIZE } from './types';
import {
  logicAnd,
  logicBuf,
  logicNand,
  logicNor,
  logicNot,
  logicOr,
  logicTristate,
  logicXnor,
  logicXor,
} from './logic';
import { HC74_DEFS } from './hc74';
import { getSubcircuitLayout } from './subcircuits';

export interface ComponentDefinition {
  type: ComponentType;
  name: string;
  shortName: string;
  category: ComponentCategory;
  /** Which mode shows this component ('shared' = both Standard and 74HC) */
  library?: 'shared' | 'standard' | '74hc';
  description: string;
  configurableInputs?: boolean;
  defaultProps: ComponentProps;
  getSize: (props: ComponentProps) => { widthUnits: number; heightUnits: number };
  getPins: (props: ComponentProps) => PinDef[];
  evaluate: (
    inputs: Record<string, LogicValue>,
    props: ComponentProps,
    internalState: Record<string, unknown>,
  ) => Record<string, LogicValue>;
}

const INPUT_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function makeMultiInputGatePins(count: number): {
  widthUnits: number;
  heightUnits: number;
  pins: PinDef[];
} {
  const n = Math.max(2, Math.min(8, count));
  const widthUnits = 4;
  // Standardized even height so output pin sits cleanly on a grid line
  const heightUnits = Math.max(4, n + 1 + ((n + 1) % 2));
  const pins: PinDef[] = [];

  for (let i = 0; i < n; i++) {
    const startY = Math.floor((heightUnits - (n - 1)) / 2);
    pins.push({
      id: `in${i}`,
      label: INPUT_NAMES[i] ?? `I${i}`,
      direction: 'input',
      side: 'left',
      gridX: 0,
      gridY: startY + i,
    });
  }

  pins.push({
    id: 'out',
    label: 'Q',
    direction: 'output',
    side: 'right',
    gridX: widthUnits,
    gridY: Math.floor(heightUnits / 2),
  });

  return { widthUnits, heightUnits, pins };
}

function makeDipSwitchDef(
  type: 'DIP_SW_4' | 'DIP_SW_8',
  count: 4 | 8,
): ComponentDefinition {
  const heightUnits = count + 1;
  const widthUnits = 4;
  return {
    type,
    name: `${count}-bit DIP Switch`,
    shortName: `DIP${count}`,
    category: 'Sources',
    library: 'shared',
    description: `${count} independent toggle switches. Click any row directly on canvas to flip 0 / 1.`,
    defaultProps: { label: `DIP${count}`, bits: Array.from({ length: count }, () => 0 as 0 | 1) },
    getSize: () => ({ widthUnits, heightUnits }),
    getPins: () =>
      Array.from({ length: count }, (_, i) => ({
        id: `s${i}`,
        label: `S${i}`,
        direction: 'output' as const,
        side: 'right' as const,
        gridX: widthUnits,
        gridY: i + 1,
      })),
    evaluate: (_inputs, props) => {
      const out: Record<string, LogicValue> = {};
      const bits = props.bits ?? [];
      for (let i = 0; i < count; i++) {
        out[`s${i}`] = bits[i] === 1 ? 1 : 0;
      }
      return out;
    },
  };
}

function makeSingleInputGatePins(): {
  widthUnits: number;
  heightUnits: number;
  pins: PinDef[];
} {
  return {
    widthUnits: 4,
    heightUnits: 2,
    pins: [
      { id: 'in0', label: 'A', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'out', label: 'Q', direction: 'output', side: 'right', gridX: 4, gridY: 1 },
    ],
  };
}

export const COMPONENT_DEFS: Record<ComponentType, ComponentDefinition> = {
  CONST_0: {
    type: 'CONST_0',
    name: 'Logic 0',
    shortName: '0',
    category: 'Sources',
    library: 'shared',
    description: 'Constant logic LOW (0) source.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: '0', direction: 'output', side: 'right', gridX: 3, gridY: 1 },
    ],
    evaluate: () => ({ out: 0 }),
  },

  CONST_1: {
    type: 'CONST_1',
    name: 'Logic 1',
    shortName: '1',
    category: 'Sources',
    library: 'shared',
    description: 'Constant logic HIGH (1) source.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: '1', direction: 'output', side: 'right', gridX: 3, gridY: 1 },
    ],
    evaluate: () => ({ out: 1 }),
  },

  SWITCH: {
    type: 'SWITCH',
    name: 'Toggle Switch',
    shortName: 'SW',
    category: 'Sources',
    library: 'shared',
    description: 'Interactive switch. Click directly on canvas to toggle 0 / 1.',
    defaultProps: { label: 'SW', value: 0 },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: 'Q', direction: 'output', side: 'right', gridX: 3, gridY: 1 },
    ],
    evaluate: (_inputs, props) => ({ out: props.value === 1 ? 1 : 0 }),
  },

  BUTTON: {
    type: 'BUTTON',
    name: 'Push Button',
    shortName: 'BTN',
    category: 'Sources',
    library: 'shared',
    description: 'Momentary button. Hold mouse button to output 1.',
    defaultProps: { label: 'BTN', value: 0 },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: 'Q', direction: 'output', side: 'right', gridX: 3, gridY: 1 },
    ],
    evaluate: (_inputs, props) => ({ out: props.value === 1 ? 1 : 0 }),
  },

  DIP_SW_4: makeDipSwitchDef('DIP_SW_4', 4),
  DIP_SW_8: makeDipSwitchDef('DIP_SW_8', 8),

  CLOCK: {
    type: 'CLOCK',
    name: 'Clock',
    shortName: 'CLK',
    category: 'Sources',
    library: 'shared',
    description: 'Periodic square-wave clock generator.',
    defaultProps: { label: 'CLK', frequency: 1, value: 0 },
    getSize: () => ({ widthUnits: 4, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: 'CLK', direction: 'output', side: 'right', gridX: 4, gridY: 1 },
    ],
    evaluate: (_inputs, _props, internalState) => ({
      out: internalState.clk === 1 ? 1 : 0,
    }),
  },

  LED: {
    type: 'LED',
    name: 'LED',
    shortName: 'LED',
    category: 'Outputs',
    library: 'shared',
    description: 'Visual indicator showing 1 (lit), 0 (off), X (amber), or Z (blue).',
    defaultProps: { label: 'LED', color: '#22c55e' },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'in0', label: 'IN', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
    ],
    evaluate: () => ({}),
  },

  PROBE: {
    type: 'PROBE',
    name: 'Logic Probe',
    shortName: 'PRB',
    category: 'Outputs',
    library: 'shared',
    description: 'Compact 4-state probe (0/1/X/Z). Automatically tracked in Truth Tables and Waveforms.',
    defaultProps: { label: 'OUT' },
    getSize: () => ({ widthUnits: 2, heightUnits: 2 }),
    getPins: () => [
      { id: 'in0', label: 'IN', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
    ],
    evaluate: () => ({}),
  },

  AND: {
    type: 'AND',
    name: 'AND Gate',
    shortName: 'AND',
    category: 'Gates',
    description: 'Outputs 1 only when all inputs are 1.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicAnd(vals) };
    },
  },

  OR: {
    type: 'OR',
    name: 'OR Gate',
    shortName: 'OR',
    category: 'Gates',
    description: 'Outputs 1 when any input is 1.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicOr(vals) };
    },
  },

  NOT: {
    type: 'NOT',
    name: 'NOT Gate',
    shortName: 'NOT',
    category: 'Gates',
    description: 'Inverts the input signal (0 ↔ 1).',
    defaultProps: { label: '' },
    getSize: () => makeSingleInputGatePins(),
    getPins: () => makeSingleInputGatePins().pins,
    evaluate: (inputs) => ({ out: logicNot(inputs.in0 ?? 'Z') }),
  },

  NAND: {
    type: 'NAND',
    name: 'NAND Gate',
    shortName: 'NAND',
    category: 'Gates',
    description: 'Inverted AND gate.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicNand(vals) };
    },
  },

  NOR: {
    type: 'NOR',
    name: 'NOR Gate',
    shortName: 'NOR',
    category: 'Gates',
    description: 'Inverted OR gate.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicNor(vals) };
    },
  },

  XOR: {
    type: 'XOR',
    name: 'XOR Gate',
    shortName: 'XOR',
    category: 'Gates',
    description: 'Outputs 1 when an odd number of inputs are 1.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicXor(vals) };
    },
  },

  XNOR: {
    type: 'XNOR',
    name: 'XNOR Gate',
    shortName: 'XNOR',
    category: 'Gates',
    description: 'Outputs 1 when an even number of inputs are 1.',
    configurableInputs: true,
    defaultProps: { label: '', inputCount: 2 },
    getSize: (props) => makeMultiInputGatePins(props.inputCount ?? 2),
    getPins: (props) => makeMultiInputGatePins(props.inputCount ?? 2).pins,
    evaluate: (inputs, props) => {
      const n = props.inputCount ?? 2;
      const vals = Array.from({ length: n }, (_, i) => inputs[`in${i}`] ?? 'Z');
      return { out: logicXnor(vals) };
    },
  },

  BUFFER: {
    type: 'BUFFER',
    name: 'Buffer',
    shortName: 'BUF',
    category: 'Buffers',
    description: 'Passes input signal straight through.',
    defaultProps: { label: '' },
    getSize: () => makeSingleInputGatePins(),
    getPins: () => makeSingleInputGatePins().pins,
    evaluate: (inputs) => ({ out: logicBuf(inputs.in0 ?? 'Z') }),
  },

  TRISTATE: {
    type: 'TRISTATE',
    name: 'Tri-State Buffer',
    shortName: 'TRI',
    category: 'Buffers',
    description: 'Passes A to Q when EN=1; outputs high-Z when EN=0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 4, heightUnits: 4 }),
    getPins: () => [
      { id: 'in0', label: 'A', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'en', label: 'EN', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'out', label: 'Q', direction: 'output', side: 'right', gridX: 4, gridY: 2 },
    ],
    evaluate: (inputs) => ({
      out: logicTristate(inputs.in0 ?? 'Z', inputs.en ?? 'Z'),
    }),
  },

  HALF_ADDER: {
    type: 'HALF_ADDER',
    name: 'Half Adder',
    shortName: 'HA',
    category: 'Arithmetic',
    description: 'Adds two 1-bit inputs (A, B) producing Sum (S) and Carry (C).',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 4 }),
    getPins: () => [
      { id: 'a', label: 'A', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'b', label: 'B', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 's', label: 'S', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'c', label: 'C', direction: 'output', side: 'right', gridX: 5, gridY: 3 },
    ],
    evaluate: (inputs) => {
      const a = inputs.a ?? 'Z';
      const b = inputs.b ?? 'Z';
      return {
        s: logicXor([a, b]),
        c: logicAnd([a, b]),
      };
    },
  },

  FULL_ADDER: {
    type: 'FULL_ADDER',
    name: 'Full Adder',
    shortName: 'FA',
    category: 'Arithmetic',
    description: 'Adds A, B, and Carry-In (Cin) producing Sum (S) and Carry-Out (Cout).',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'a', label: 'A', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'b', label: 'B', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'cin', label: 'Cin', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 's', label: 'S', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'cout', label: 'Cout', direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs) => {
      const a = inputs.a ?? 'Z';
      const b = inputs.b ?? 'Z';
      const cin = inputs.cin ?? 'Z';
      const abXor = logicXor([a, b]);
      return {
        s: logicXor([abXor, cin]),
        cout: logicOr([logicAnd([a, b]), logicAnd([abXor, cin])]),
      };
    },
  },

  MUX2: {
    type: 'MUX2',
    name: '2:1 Mux',
    shortName: 'MUX2',
    category: 'Plexers',
    description: 'Selects I0 (when S=0) or I1 (when S=1) onto output Y.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'i0', label: 'I0', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'i1', label: 'I1', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 's0', label: 'S', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'y', label: 'Y', direction: 'output', side: 'right', gridX: 5, gridY: 3 },
    ],
    evaluate: (inputs) => {
      const s = inputs.s0 ?? 'Z';
      if (s === 0) return { y: inputs.i0 ?? 'Z' };
      if (s === 1) return { y: inputs.i1 ?? 'Z' };
      return { y: 'X' };
    },
  },

  MUX4: {
    type: 'MUX4',
    name: '4:1 Mux',
    shortName: 'MUX4',
    category: 'Plexers',
    description: 'Selects one of four inputs (I0–I3) using select lines S1 S0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 8 }),
    getPins: () => [
      { id: 'i0', label: 'I0', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'i1', label: 'I1', direction: 'input', side: 'left', gridX: 0, gridY: 2 },
      { id: 'i2', label: 'I2', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'i3', label: 'I3', direction: 'input', side: 'left', gridX: 0, gridY: 4 },
      { id: 's0', label: 'S0', direction: 'input', side: 'left', gridX: 0, gridY: 6 },
      { id: 's1', label: 'S1', direction: 'input', side: 'left', gridX: 0, gridY: 7 },
      { id: 'y', label: 'Y', direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs) => {
      const s0 = inputs.s0 ?? 'Z';
      const s1 = inputs.s1 ?? 'Z';
      if ((s0 !== 0 && s0 !== 1) || (s1 !== 0 && s1 !== 1)) {
        return { y: 'X' };
      }
      const idx = (s1 << 1) | s0;
      return { y: inputs[`i${idx}`] ?? 'Z' };
    },
  },

  DEMUX2: {
    type: 'DEMUX2',
    name: '1:2 Demux',
    shortName: 'DMX2',
    category: 'Plexers',
    description: 'Routes IN to Y0 (when S=0) or Y1 (when S=1). Unselected outputs are 0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 4 }),
    getPins: () => [
      { id: 'in0', label: 'IN', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 's0', label: 'S', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'y0', label: 'Y0', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'y1', label: 'Y1', direction: 'output', side: 'right', gridX: 5, gridY: 3 },
    ],
    evaluate: (inputs) => {
      const inp = inputs.in0 ?? 'Z';
      const s = inputs.s0 ?? 'Z';
      if (s === 0) return { y0: inp, y1: 0 };
      if (s === 1) return { y0: 0, y1: inp };
      return { y0: 'X', y1: 'X' };
    },
  },

  DEMUX4: {
    type: 'DEMUX4',
    name: '1:4 Demux',
    shortName: 'DMX4',
    category: 'Plexers',
    description: 'Routes IN to one of Y0–Y3 based on select lines S1 S0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'in0', label: 'IN', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 's0', label: 'S0', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 's1', label: 'S1', direction: 'input', side: 'left', gridX: 0, gridY: 4 },
      { id: 'y0', label: 'Y0', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'y1', label: 'Y1', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'y2', label: 'Y2', direction: 'output', side: 'right', gridX: 5, gridY: 3 },
      { id: 'y3', label: 'Y3', direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs) => {
      const inp = inputs.in0 ?? 'Z';
      const s0 = inputs.s0 ?? 'Z';
      const s1 = inputs.s1 ?? 'Z';
      if ((s0 !== 0 && s0 !== 1) || (s1 !== 0 && s1 !== 1)) {
        return { y0: 'X', y1: 'X', y2: 'X', y3: 'X' };
      }
      const idx = (s1 << 1) | s0;
      return {
        y0: idx === 0 ? inp : 0,
        y1: idx === 1 ? inp : 0,
        y2: idx === 2 ? inp : 0,
        y3: idx === 3 ? inp : 0,
      };
    },
  },

  DECODER2: {
    type: 'DECODER2',
    name: '2:4 Decoder',
    shortName: 'DEC2',
    category: 'Plexers',
    description: 'Drives exactly one output (Y0–Y3) high matching A1 A0 when EN=1.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'a0', label: 'A0', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'a1', label: 'A1', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'en', label: 'EN', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'y0', label: 'Y0', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'y1', label: 'Y1', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'y2', label: 'Y2', direction: 'output', side: 'right', gridX: 5, gridY: 3 },
      { id: 'y3', label: 'Y3', direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs) => {
      const en = inputs.en ?? 1;
      if (en === 0) return { y0: 0, y1: 0, y2: 0, y3: 0 };
      if (en !== 1) return { y0: 'X', y1: 'X', y2: 'X', y3: 'X' };
      const a0 = inputs.a0 ?? 'Z';
      const a1 = inputs.a1 ?? 'Z';
      if ((a0 !== 0 && a0 !== 1) || (a1 !== 0 && a1 !== 1)) {
        return { y0: 'X', y1: 'X', y2: 'X', y3: 'X' };
      }
      const idx = (a1 << 1) | a0;
      return {
        y0: idx === 0 ? 1 : 0,
        y1: idx === 1 ? 1 : 0,
        y2: idx === 2 ? 1 : 0,
        y3: idx === 3 ? 1 : 0,
      };
    },
  },

  SR_LATCH: {
    type: 'SR_LATCH',
    name: 'SR Latch',
    shortName: 'SR',
    category: 'Sequential',
    description: 'Active-high Set/Reset latch. S=1 sets Q=1, R=1 resets Q=0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 4 }),
    getPins: () => [
      { id: 's', label: 'S', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'r', label: 'R', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 3 },
    ],
    evaluate: (inputs, _props, state) => {
      const s = inputs.s ?? 0;
      const r = inputs.r ?? 0;
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;

      if (s === 1 && r === 0) q = 1;
      else if (s === 0 && r === 1) q = 0;
      else if (s === 1 && r === 1) q = 'X';
      else if (s !== 0 || r !== 0) q = 'X';

      state.q = q;
      return { q, qn: logicNot(q) };
    },
  },

  GATED_SR_LATCH: {
    type: 'GATED_SR_LATCH',
    name: 'Gated SR Latch',
    shortName: 'GSR',
    category: 'Sequential',
    description: 'Level-sensitive SR latch (Zapah SR) enabled when C=1. S=R=1 drives Q=Q\'=1.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 's', label: 'S', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'c', label: 'C', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'r', label: 'R', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs, _props, state) => {
      const s = inputs.s ?? 'Z';
      const c = inputs.c ?? 'Z';
      const r = inputs.r ?? 'Z';
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;
      let qn: LogicValue = (state.qn as LogicValue | undefined) ?? 1;

      if (c === 0) {
        // Hold latched state
      } else if (c === 1) {
        if (s === 0 && r === 0) {
          // Hold
        } else if (s === 0 && r === 1) {
          q = 0;
          qn = 1;
        } else if (s === 1 && r === 0) {
          q = 1;
          qn = 0;
        } else if (s === 1 && r === 1) {
          // Authentic 4-NAND gated SR latch forbidden state: both outputs go HIGH
          q = 1;
          qn = 1;
        } else {
          q = 'X';
          qn = 'X';
        }
      } else {
        q = 'X';
        qn = 'X';
      }

      state.q = q;
      state.qn = qn;
      return { q, qn };
    },
  },

  D_LATCH: {
    type: 'D_LATCH',
    name: 'D Latch',
    shortName: 'DLAT',
    category: 'Sequential',
    description: 'Level-sensitive D latch (Zapah D). Transparent when C=1; holds Q when C=0.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 4 }),
    getPins: () => [
      { id: 'd', label: 'D', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'c', label: 'C', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 1 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 3 },
    ],
    evaluate: (inputs, _props, state) => {
      const d = inputs.d ?? 'Z';
      const c = inputs.c ?? 'Z';
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;

      if (c === 0) {
        // Hold
      } else if (c === 1) {
        q = d === 0 || d === 1 ? d : 'X';
      } else {
        q = 'X';
      }

      state.q = q;
      return { q, qn: logicNot(q) };
    },
  },

  D_FF: {
    type: 'D_FF',
    name: 'D Flip-Flop',
    shortName: 'DFF',
    category: 'Sequential',
    description: 'Rising-edge triggered D flip-flop with active-high async reset (RST).',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'd', label: 'D', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'clk', label: 'CLK', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'rst', label: 'RST', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs, _props, state) => {
      const d = inputs.d ?? 0;
      const clk = inputs.clk ?? 0;
      const rst = inputs.rst ?? 0;
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;
      const prevClk = state.prevClk as LogicValue | undefined;

      if (rst === 1) {
        q = 0;
      } else if (prevClk === 0 && clk === 1) {
        q = d === 0 || d === 1 ? d : 'X';
      }

      state.q = q;
      state.prevClk = clk;
      return { q, qn: logicNot(q) };
    },
  },

  JK_FF: {
    type: 'JK_FF',
    name: 'JK Flip-Flop',
    shortName: 'JKFF',
    category: 'Sequential',
    description: 'Rising-edge triggered JK flip-flop (1,1 toggles) with async RST.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'j', label: 'J', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'clk', label: 'CLK', direction: 'input', side: 'left', gridX: 0, gridY: 2 },
      { id: 'k', label: 'K', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'rst', label: 'RST', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs, _props, state) => {
      const j = inputs.j ?? 0;
      const k = inputs.k ?? 0;
      const clk = inputs.clk ?? 0;
      const rst = inputs.rst ?? 0;
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;
      const prevClk = state.prevClk as LogicValue | undefined;

      if (rst === 1) {
        q = 0;
      } else if (prevClk === 0 && clk === 1) {
        if (j === 0 && k === 1) q = 0;
        else if (j === 1 && k === 0) q = 1;
        else if (j === 1 && k === 1) q = logicNot(q);
        else if (j !== 0 || k !== 0) q = 'X';
      }

      state.q = q;
      state.prevClk = clk;
      return { q, qn: logicNot(q) };
    },
  },

  T_FF: {
    type: 'T_FF',
    name: 'T Flip-Flop',
    shortName: 'TFF',
    category: 'Sequential',
    description: 'Rising-edge triggered Toggle flip-flop with async RST.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 't', label: 'T', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'clk', label: 'CLK', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'rst', label: 'RST', direction: 'input', side: 'left', gridX: 0, gridY: 5 },
      { id: 'q', label: 'Q', direction: 'output', side: 'right', gridX: 5, gridY: 2 },
      { id: 'qn', label: "Q'", direction: 'output', side: 'right', gridX: 5, gridY: 4 },
    ],
    evaluate: (inputs, _props, state) => {
      const t = inputs.t ?? 0;
      const clk = inputs.clk ?? 0;
      const rst = inputs.rst ?? 0;
      let q: LogicValue = (state.q as LogicValue | undefined) ?? 0;
      const prevClk = state.prevClk as LogicValue | undefined;

      if (rst === 1) {
        q = 0;
      } else if (prevClk === 0 && clk === 1) {
        if (t === 1) q = logicNot(q);
        else if (t !== 0) q = 'X';
      }

      state.q = q;
      state.prevClk = clk;
      return { q, qn: logicNot(q) };
    },
  },

  SEVEN_SEG: {
    type: 'SEVEN_SEG',
    name: '7-Segment Display',
    shortName: '7SEG',
    category: 'Outputs',
    library: 'shared',
    description: '4-bit hexadecimal 7-segment display (B3=MSB … B0=LSB).',
    defaultProps: { label: 'HEX', color: '#22c55e' },
    getSize: () => ({ widthUnits: 5, heightUnits: 6 }),
    getPins: () => [
      { id: 'b3', label: 'B3', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
      { id: 'b2', label: 'B2', direction: 'input', side: 'left', gridX: 0, gridY: 2 },
      { id: 'b1', label: 'B1', direction: 'input', side: 'left', gridX: 0, gridY: 3 },
      { id: 'b0', label: 'B0', direction: 'input', side: 'left', gridX: 0, gridY: 4 },
    ],
    evaluate: () => ({}),
  },

  SEVEN_SEG_2: {
    type: 'SEVEN_SEG_2',
    name: 'Double 7-Segment',
    shortName: '2×7SEG',
    category: 'Outputs',
    library: 'shared',
    description: '2-digit hex 7-segment display (D1, D0) with bottom input pins (3=MSB … 0=LSB).',
    defaultProps: { label: 'HEX2', color: '#22c55e' },
    getSize: () => ({ widthUnits: 10, heightUnits: 6 }),
    getPins: () => {
      const pins: PinDef[] = [];
      // Left digit (D1 = high nibble) at gridX 1..4, Right digit (D0 = low nibble) at gridX 6..9
      const digits = [
        { digit: 1, startX: 1 },
        { digit: 0, startX: 6 },
      ];
      for (const { digit, startX } of digits) {
        for (let i = 0; i < 4; i++) {
          const bit = 3 - i;
          pins.push({
            id: `d${digit}_${bit}`,
            label: `D${digit}.${bit}`,
            direction: 'input',
            side: 'bottom',
            gridX: startX + i,
            gridY: 6,
          });
        }
      }
      return pins;
    },
    evaluate: () => ({}),
  },

  SEVEN_SEG_4: {
    type: 'SEVEN_SEG_4',
    name: 'Quad 7-Segment',
    shortName: '4×7SEG',
    category: 'Outputs',
    library: 'shared',
    description: '4-digit hex 7-segment display (D3–D0) with bottom input pins (3=MSB … 0=LSB).',
    defaultProps: { label: 'HEX4', color: '#22c55e' },
    getSize: () => ({ widthUnits: 20, heightUnits: 6 }),
    getPins: () => {
      const pins: PinDef[] = [];
      const digits = [
        { digit: 3, startX: 1 },
        { digit: 2, startX: 6 },
        { digit: 1, startX: 11 },
        { digit: 0, startX: 16 },
      ];
      for (const { digit, startX } of digits) {
        for (let i = 0; i < 4; i++) {
          const bit = 3 - i;
          pins.push({
            id: `d${digit}_${bit}`,
            label: `D${digit}.${bit}`,
            direction: 'input',
            side: 'bottom',
            gridX: startX + i,
            gridY: 6,
          });
        }
      }
      return pins;
    },
    evaluate: () => ({}),
  },

  SUB_IN: {
    type: 'SUB_IN',
    name: 'Input Pin',
    shortName: 'IN',
    category: 'Sources',
    library: 'shared',
    description: 'Subcircuit input boundary pin. Click to toggle 0 / 1 during standalone testing.',
    defaultProps: { label: 'IN', value: 0 },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'out', label: 'OUT', direction: 'output', side: 'right', gridX: 3, gridY: 1 },
    ],
    evaluate: (_inputs, props) => ({ out: props.value === 1 ? 1 : 0 }),
  },

  SUB_OUT: {
    type: 'SUB_OUT',
    name: 'Output Pin',
    shortName: 'OUT',
    category: 'Outputs',
    library: 'shared',
    description: 'Subcircuit output boundary pin. Exposes its signal on the right edge of the IC block.',
    defaultProps: { label: 'OUT' },
    getSize: () => ({ widthUnits: 3, heightUnits: 2 }),
    getPins: () => [
      { id: 'in0', label: 'IN', direction: 'input', side: 'left', gridX: 0, gridY: 1 },
    ],
    evaluate: () => ({}),
  },

  SUBCIRCUIT: {
    type: 'SUBCIRCUIT',
    name: 'Subcircuit',
    shortName: 'IC',
    category: 'Subcircuits',
    library: 'shared',
    description: 'Custom reusable subcircuit block. Double-click to open and edit.',
    defaultProps: { label: '' },
    getSize: () => ({ widthUnits: 6, heightUnits: 4 }),
    getPins: () => [],
    // Handled natively inside SimulationEngine via isolated childEngines
    evaluate: () => ({}),
  },

  ...HC74_DEFS,
};

export const COMPONENT_LIST: ComponentDefinition[] = Object.values(COMPONENT_DEFS);

export function getComponentPins(
  comp: ComponentInstance,
  subcircuits?: Record<string, SubcircuitDef>,
): PinDef[] {
  if (comp.type === 'SUBCIRCUIT') {
    const sub = comp.props.subcircuitId ? subcircuits?.[comp.props.subcircuitId] : undefined;
    return getSubcircuitLayout(sub).pins;
  }
  return COMPONENT_DEFS[comp.type].getPins(comp.props);
}

export function getComponentSizePx(
  comp: ComponentInstance,
  subcircuits?: Record<string, SubcircuitDef>,
): { width: number; height: number } {
  if (comp.type === 'SUBCIRCUIT') {
    const sub = comp.props.subcircuitId ? subcircuits?.[comp.props.subcircuitId] : undefined;
    const { widthUnits, heightUnits } = getSubcircuitLayout(sub);
    return {
      width: widthUnits * GRID_SIZE,
      height: heightUnits * GRID_SIZE,
    };
  }
  const def = COMPONENT_DEFS[comp.type];
  const { widthUnits, heightUnits } = def.getSize(comp.props);
  return {
    width: widthUnits * GRID_SIZE,
    height: heightUnits * GRID_SIZE,
  };
}

function rotateSide(side: PinSide, rotation: Rotation): PinSide {
  const order: PinSide[] = ['right', 'bottom', 'left', 'top'];
  const idx = order.indexOf(side);
  const steps = rotation / 90;
  return order[(idx + steps) % 4];
}

/** Rotate a local point relative to component center in 90-degree clockwise steps */
export function getPinWorldPosition(
  comp: ComponentInstance,
  pin: PinDef,
  subcircuits?: Record<string, SubcircuitDef>,
): Point {
  const { width, height } = getComponentSizePx(comp, subcircuits);
  const cx = width / 2;
  const cy = height / 2;
  const lx = pin.gridX * GRID_SIZE - cx;
  const ly = pin.gridY * GRID_SIZE - cy;

  let rx = lx;
  let ry = ly;
  if (comp.rotation === 90) {
    rx = -ly;
    ry = lx;
  } else if (comp.rotation === 180) {
    rx = -lx;
    ry = -ly;
  } else if (comp.rotation === 270) {
    rx = ly;
    ry = -lx;
  }

  return {
    x: comp.x + cx + rx,
    y: comp.y + cy + ry,
  };
}

export function getPinWorldSide(comp: ComponentInstance, pin: PinDef): PinSide {
  return rotateSide(pin.side, comp.rotation);
}

/** World axis-aligned bounding box of a component accounting for rotation */
export function getComponentBounds(
  comp: ComponentInstance,
  subcircuits?: Record<string, SubcircuitDef>,
): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const { width, height } = getComponentSizePx(comp, subcircuits);
  if (comp.rotation === 90 || comp.rotation === 270) {
    const cx = comp.x + width / 2;
    const cy = comp.y + height / 2;
    return {
      x: cx - height / 2,
      y: cy - width / 2,
      width: height,
      height: width,
    };
  }
  return { x: comp.x, y: comp.y, width, height };
}

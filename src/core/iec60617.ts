import type { ComponentType } from './types';

export type SymbolStyle = 'block' | 'iec';

export interface IecSymbolSpec {
  /** IEC 60617 qualifying symbol shown at top-center of rectangular outline */
  qualifier: string;
  /** Pin IDs that receive an IEC negation bubble (○) on the outside of the box */
  invertedPins?: string[];
  /** Pin IDs that receive an IEC dynamic edge-trigger triangle (>) inside the box */
  clockPins?: string[];
  /** Optional tri-state marker (▽) inside output side */
  tristate?: boolean;
  /** Optional IEC pin label overrides (e.g. '1D', 'C1', 'R', 'Q') */
  pinLabels?: Record<string, string>;
  /** True for simple gates where standard A/B/Q pin letters are omitted in pure IEC style */
  hideDefaultGatePinLabels?: boolean;
}

/**
 * IEC 60617 qualifying symbols and pin annotations for Standard mode logic blocks
 * (matching FE Ljubljana — Digitalne strukture conventions).
 */
export const IEC_SYMBOL_SPECS: Partial<Record<ComponentType, IecSymbolSpec>> = {
  AND: { qualifier: '&', hideDefaultGatePinLabels: true },
  NAND: { qualifier: '&', invertedPins: ['out'], hideDefaultGatePinLabels: true },
  OR: { qualifier: '≥1', hideDefaultGatePinLabels: true },
  NOR: { qualifier: '≥1', invertedPins: ['out'], hideDefaultGatePinLabels: true },
  XOR: { qualifier: '=1', hideDefaultGatePinLabels: true },
  XNOR: { qualifier: '=1', invertedPins: ['out'], hideDefaultGatePinLabels: true },
  BUFFER: { qualifier: '1', hideDefaultGatePinLabels: true },
  NOT: { qualifier: '1', invertedPins: ['out'], hideDefaultGatePinLabels: true },
  TRISTATE: {
    qualifier: '1',
    tristate: true,
    pinLabels: { in0: '', en: 'EN', out: '' },
  },
  HALF_ADDER: {
    qualifier: 'Σ',
    pinLabels: { a: 'A', b: 'B', s: 'S', c: 'CO' },
  },
  FULL_ADDER: {
    qualifier: 'Σ',
    pinLabels: { a: 'A', b: 'B', cin: 'CI', s: 'S', cout: 'CO' },
  },
  MUX2: {
    qualifier: 'MUX',
    pinLabels: { i0: '0', i1: '1', s0: 'G0', y: '' },
  },
  MUX4: {
    qualifier: 'MUX',
    pinLabels: { i0: '0', i1: '1', i2: '2', i3: '3', s0: 'G0', s1: 'G1', y: '' },
  },
  DEMUX2: {
    qualifier: 'DMUX',
    pinLabels: { in0: 'IN', s0: 'G0', y0: '0', y1: '1' },
  },
  DEMUX4: {
    qualifier: 'DMUX',
    pinLabels: { in0: 'IN', s0: 'G0', s1: 'G1', y0: '0', y1: '1', y2: '2', y3: '3' },
  },
  DECODER2: {
    qualifier: 'X/Y',
    pinLabels: { a0: '1', a1: '2', en: 'EN', y0: '0', y1: '1', y2: '2', y3: '3' },
  },
  SR_LATCH: {
    qualifier: 'SR',
    invertedPins: ['qn'],
    pinLabels: { s: 'S', r: 'R', q: 'Q', qn: 'Q' },
  },
  GATED_SR_LATCH: {
    qualifier: 'SR',
    invertedPins: ['qn'],
    pinLabels: { s: '1S', c: 'C1', r: '1R', q: 'Q', qn: 'Q' },
  },
  D_LATCH: {
    qualifier: 'D',
    invertedPins: ['qn'],
    pinLabels: { d: '1D', c: 'C1', q: 'Q', qn: 'Q' },
  },
  D_FF: {
    qualifier: 'D',
    clockPins: ['clk'],
    invertedPins: ['qn'],
    pinLabels: { d: '1D', clk: 'C1', rst: 'R', q: 'Q', qn: 'Q' },
  },
  JK_FF: {
    qualifier: 'JK',
    clockPins: ['clk'],
    invertedPins: ['qn'],
    pinLabels: { j: '1J', clk: 'C1', k: '1K', rst: 'R', q: 'Q', qn: 'Q' },
  },
  T_FF: {
    qualifier: 'T',
    clockPins: ['clk'],
    invertedPins: ['qn'],
    pinLabels: { t: '1T', clk: 'C1', rst: 'R', q: 'Q', qn: 'Q' },
  },
};

export function getIecSpec(type: ComponentType): IecSymbolSpec | undefined {
  return IEC_SYMBOL_SPECS[type];
}

export function isIecInvertedPin(type: ComponentType, pinId: string): boolean {
  return Boolean(IEC_SYMBOL_SPECS[type]?.invertedPins?.includes(pinId));
}

export function isIecClockPin(type: ComponentType, pinId: string): boolean {
  return Boolean(IEC_SYMBOL_SPECS[type]?.clockPins?.includes(pinId));
}

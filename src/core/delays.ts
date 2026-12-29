import type { ComponentInstance, ComponentType } from './types';
import type { Hc74Type } from './hc74';

/** Default propagation delay (ns) for Standard mode logic gates & blocks */
export const DEFAULT_STD_DELAY_NS = 10;

/** Components that represent ideal sources or passive probes/displays (0 ns delay) */
const ZERO_DELAY_TYPES = new Set<ComponentType>([
  'CONST_0',
  'CONST_1',
  'SWITCH',
  'BUTTON',
  'DIP_SW_4',
  'DIP_SW_8',
  'CLOCK',
  'SUB_IN',
  'LED',
  'PROBE',
  'SEVEN_SEG',
  'SEVEN_SEG_2',
  'SEVEN_SEG_4',
  'SUB_OUT',
]);

/**
 * Typical 5V propagation delays (t_pd, ns) from Philips/Nexperia & TI 74HC datasheets.
 */
export const HC74_TYPICAL_DELAY_NS: Record<Hc74Type, number> = {
  HC04: 9,
  HC00: 10,
  HC02: 10,
  HC08: 10,
  HC10: 10,
  HC20: 10,
  HC27: 10,
  HC32: 10,
  HC86: 14,
  HC138: 18,
  HC139: 18,
  HC151: 18,
  HC153: 18,
  HC73: 20,
  HC74: 20,
  HC161: 20,
  HC390: 20,
  HC283: 22,
};

/** Returns true if the component has a configurable propagation delay in Timing mode */
export function isDelayConfigurable(type: ComponentType): boolean {
  return !ZERO_DELAY_TYPES.has(type);
}

/** Returns the realistic default propagation delay (in ns) for a component type */
export function getDefaultDelayNs(type: ComponentType): number {
  if (ZERO_DELAY_TYPES.has(type)) return 0;
  if (type in HC74_TYPICAL_DELAY_NS) {
    return HC74_TYPICAL_DELAY_NS[type as Hc74Type];
  }
  return DEFAULT_STD_DELAY_NS;
}

/** Returns the effective propagation delay (in ns) for a component instance */
export function getComponentDelayNs(comp: ComponentInstance): number {
  if (ZERO_DELAY_TYPES.has(comp.type)) return 0;
  const custom = comp.props.delayNs;
  if (typeof custom === 'number' && Number.isFinite(custom) && custom >= 0) {
    return custom;
  }
  return getDefaultDelayNs(comp.type);
}

/**
 * Maps an output pin of a component to its internal functional gate/unit group.
 * - Independent gates inside multi-gate DIP packages (e.g. 74HC00 y1..y4) get distinct
 *   group keys so Race Variance jitters them independently.
 * - Complementary outputs of the same flip-flop/mux (e.g. 74HC74 q1 & qn1) share a
 *   group key so Q and ~Q transition together cleanly.
 */
export function getOutputGateGroup(type: ComponentType, pinId: string): string {
  switch (type) {
    case 'HC00':
    case 'HC02':
    case 'HC04':
    case 'HC08':
    case 'HC10':
    case 'HC20':
    case 'HC27':
    case 'HC32':
    case 'HC86':
    case 'HC153':
      return pinId; // y1, y2, y3, y4, y5, y6
    case 'HC73':
    case 'HC74':
      return pinId.endsWith('1') ? 'ff1' : 'ff2';
    case 'HC139':
      return pinId.startsWith('y1_') ? 'dec1' : 'dec2';
    case 'HC390':
      if (pinId === 'qa1') return 'c1_div2';
      if (pinId === 'qa2') return 'c2_div2';
      if (pinId.endsWith('1')) return 'c1_div5';
      return 'c2_div5';
    default:
      return 'main';
  }
}

export function roundNs(ns: number): number {
  return Math.round(ns * 10) / 10;
}

/**
 * Computes an event delay in ns, optionally adding small random per-gate CMOS
 * delay jitter when Race Variance is enabled (for Lab 5b race conditions).
 */
export function sampleGateDelayNs(
  baseDelayNs: number,
  raceVariance: boolean,
  rng: () => number = Math.random,
): number {
  if (!raceVariance || baseDelayNs <= 0) {
    return roundNs(baseDelayNs);
  }
  // ±15% jitter (clamped to [1.2 ns, 3.0 ns] half-span), quantized to 0.1 ns
  const halfSpan = Math.max(1.2, Math.min(3.0, baseDelayNs * 0.15));
  const delta = (rng() * 2 - 1) * halfSpan;
  const sampled = Math.max(1, baseDelayNs + delta);
  return roundNs(sampled);
}

import type { LogicValue } from './types';

/**
 * Resolve multiple drivers connected to the same electrical net.
 * - Z is ignored when any stronger driver is present.
 * - If all drivers are Z (or none exist), the net is Z.
 * - If any driver is X, or if both 0 and 1 drive the net, result is X (contention).
 */
export function resolveNetValue(drivers: LogicValue[]): {
  value: LogicValue;
  contention: boolean;
} {
  let has0 = false;
  let has1 = false;
  let hasX = false;

  for (const d of drivers) {
    if (d === 0) has0 = true;
    else if (d === 1) has1 = true;
    else if (d === 'X') hasX = true;
  }

  if (has0 && has1) {
    return { value: 'X', contention: true };
  }
  if (hasX) {
    return { value: 'X', contention: false };
  }
  if (has1) {
    return { value: 1, contention: false };
  }
  if (has0) {
    return { value: 0, contention: false };
  }
  return { value: 'Z', contention: false };
}

/** 4-state NOT */
export function logicNot(a: LogicValue): LogicValue {
  if (a === 0) return 1;
  if (a === 1) return 0;
  return 'X';
}

/** 4-state Buffer */
export function logicBuf(a: LogicValue): LogicValue {
  if (a === 0) return 0;
  if (a === 1) return 1;
  return 'X';
}

/** 4-state Tri-state Buffer: when en=1 pass in, en=0 output Z, else X */
export function logicTristate(input: LogicValue, enable: LogicValue): LogicValue {
  if (enable === 0) return 'Z';
  if (enable === 1) return logicBuf(input);
  return 'X';
}

/** 4-state N-input AND (controlling value is 0) */
export function logicAnd(inputs: LogicValue[]): LogicValue {
  let hasUnknown = false;
  for (const v of inputs) {
    if (v === 0) return 0;
    if (v === 'X' || v === 'Z') hasUnknown = true;
  }
  return hasUnknown ? 'X' : 1;
}

/** 4-state N-input OR (controlling value is 1) */
export function logicOr(inputs: LogicValue[]): LogicValue {
  let hasUnknown = false;
  for (const v of inputs) {
    if (v === 1) return 1;
    if (v === 'X' || v === 'Z') hasUnknown = true;
  }
  return hasUnknown ? 'X' : 0;
}

/** 4-state N-input NAND */
export function logicNand(inputs: LogicValue[]): LogicValue {
  return logicNot(logicAnd(inputs));
}

/** 4-state N-input NOR */
export function logicNor(inputs: LogicValue[]): LogicValue {
  return logicNot(logicOr(inputs));
}

/** 4-state N-input XOR (odd parity) */
export function logicXor(inputs: LogicValue[]): LogicValue {
  let acc = 0;
  for (const v of inputs) {
    if (v === 'X' || v === 'Z') return 'X';
    acc ^= v;
  }
  return acc as 0 | 1;
}

/** 4-state N-input XNOR (even parity) */
export function logicXnor(inputs: LogicValue[]): LogicValue {
  return logicNot(logicXor(inputs));
}

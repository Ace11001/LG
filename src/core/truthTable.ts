import type { CircuitDocument, ComponentInstance, LogicValue } from './types';
import { pinKey } from './types';
import { SimulationEngine } from './engine';

export interface TruthTableSignal {
  id: string;
  label: string;
  type: ComponentInstance['type'];
}

export interface TruthTableResult {
  inputs: TruthTableSignal[];
  outputs: TruthTableSignal[];
  rows: Array<{
    inputs: Array<0 | 1>;
    outputs: LogicValue[];
  }>;
  truncated: boolean;
  tooManyInputs: boolean;
}

const MAX_INPUTS = 6; // 2^6 = 64 rows max

function signalLabel(comp: ComponentInstance, fallbackPrefix: string, index: number): string {
  const custom = comp.props.label?.trim();
  if (custom) return custom;
  return `${fallbackPrefix}${index}`;
}

/**
 * Generates an exhaustive truth table for the current circuit by toggling all
 * SWITCH and BUTTON inputs and observing all LED and PROBE outputs.
 */
export function generateTruthTable(doc: CircuitDocument): TruthTableResult {
  const inputComps = doc.components.filter(
    (c) => c.type === 'SWITCH' || c.type === 'BUTTON' || c.type === 'SUB_IN',
  );
  const outputComps = doc.components.filter(
    (c) => c.type === 'LED' || c.type === 'PROBE' || c.type === 'SUB_OUT',
  );

  const inputs: TruthTableSignal[] = inputComps.map((c, i) => ({
    id: c.id,
    label: signalLabel(c, 'IN', i),
    type: c.type,
  }));
  const outputs: TruthTableSignal[] = outputComps.map((c, i) => ({
    id: c.id,
    label: signalLabel(c, 'OUT', i),
    type: c.type,
  }));

  if (inputComps.length > MAX_INPUTS) {
    return {
      inputs,
      outputs,
      rows: [],
      truncated: true,
      tooManyInputs: true,
    };
  }

  const rowCount = 1 << inputComps.length;
  const rows: TruthTableResult['rows'] = [];
  const tempDoc = structuredClone(doc);

  for (let mask = 0; mask < rowCount; mask++) {
    const inVals: Array<0 | 1> = [];
    for (let i = 0; i < inputComps.length; i++) {
      const bit = ((mask >> (inputComps.length - 1 - i)) & 1) as 0 | 1;
      inVals.push(bit);
      const target = tempDoc.components.find((c) => c.id === inputComps[i].id);
      if (target) target.props.value = bit;
    }

    const engine = new SimulationEngine();
    const snap = engine.settle(tempDoc);
    const outVals: LogicValue[] = outputComps.map(
      (c) => snap.pinValues[pinKey(c.id, 'in0')] ?? 'Z',
    );
    rows.push({ inputs: inVals, outputs: outVals });
  }

  return {
    inputs,
    outputs,
    rows,
    truncated: false,
    tooManyInputs: false,
  };
}

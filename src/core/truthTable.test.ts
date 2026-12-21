import { describe, expect, it } from 'vitest';
import type { CircuitDocument, ComponentInstance } from './types';
import { COMPONENT_DEFS, getPinWorldPosition } from './components';
import { generateTruthTable } from './truthTable';

function pinPos(comp: ComponentInstance, pinId: string) {
  const pin = COMPONENT_DEFS[comp.type].getPins(comp.props).find((p) => p.id === pinId)!;
  return getPinWorldPosition(comp, pin);
}

describe('Truth Table generator', () => {
  it('generates the full 4-row table for an XOR gate', () => {
    const swA: ComponentInstance = { id: 'a', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { label: 'A', value: 0 } };
    const swB: ComponentInstance = { id: 'b', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { label: 'B', value: 0 } };
    const xor: ComponentInstance = { id: 'x1', type: 'XOR', x: 160, y: 20, rotation: 0, props: { inputCount: 2 } };
    const led: ComponentInstance = { id: 'q', type: 'LED', x: 320, y: 40, rotation: 0, props: { label: 'Q' } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'xor',
      components: [swA, swB, xor, led],
      wires: [
        {
          id: 'w1',
          points: [pinPos(swA, 'out'), { x: 100, y: pinPos(swA, 'out').y }, { x: 100, y: pinPos(xor, 'in0').y }, pinPos(xor, 'in0')],
          start: { kind: 'pin', componentId: 'a', pinId: 'out' },
          end: { kind: 'pin', componentId: 'x1', pinId: 'in0' },
        },
        {
          id: 'w2',
          points: [pinPos(swB, 'out'), { x: 120, y: pinPos(swB, 'out').y }, { x: 120, y: pinPos(xor, 'in1').y }, pinPos(xor, 'in1')],
          start: { kind: 'pin', componentId: 'b', pinId: 'out' },
          end: { kind: 'pin', componentId: 'x1', pinId: 'in1' },
        },
        {
          id: 'w3',
          points: [pinPos(xor, 'out'), pinPos(led, 'in0')],
          start: { kind: 'pin', componentId: 'x1', pinId: 'out' },
          end: { kind: 'pin', componentId: 'q', pinId: 'in0' },
        },
      ],
    };

    const result = generateTruthTable(doc);
    expect(result.tooManyInputs).toBe(false);
    expect(result.inputs.map((i) => i.label)).toEqual(['A', 'B']);
    expect(result.outputs.map((o) => o.label)).toEqual(['Q']);
    expect(result.rows).toEqual([
      { inputs: [0, 0], outputs: [0] },
      { inputs: [0, 1], outputs: [1] },
      { inputs: [1, 0], outputs: [1] },
      { inputs: [1, 1], outputs: [0] },
    ]);
  });
});

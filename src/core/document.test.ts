import { describe, expect, it } from 'vitest';
import type { CircuitDocument, ComponentInstance, SubcircuitDef, Wire } from './types';
import { getComponentPins, getPinWorldPosition } from './components';
import { syncSubcircuitInstanceWires, validateCircuitDocument } from './document';

describe('Document validation and subcircuit wire synchronization', () => {
  it('validates a well-formed circuit document and rejects invalid payloads', () => {
    const valid = validateCircuitDocument({
      version: 1,
      name: 'Test',
      mode: 'standard',
      components: [
        { id: 'sw1', type: 'SWITCH', x: 40, y: 40, rotation: 0, props: { value: 1 } },
      ],
      wires: [],
    });
    expect(valid.ok).toBe(true);

    const unknownType = validateCircuitDocument({
      version: 1,
      name: 'Bad',
      components: [
        { id: 'x1', type: 'NOT_A_REAL_GATE', x: 0, y: 0, rotation: 0, props: {} },
      ],
      wires: [],
    });
    expect(unknownType.ok).toBe(false);

    const missingArrays = validateCircuitDocument({ name: 'Incomplete' });
    expect(missingArrays.ok).toBe(false);

    const badSubcircuit = validateCircuitDocument({
      version: 1,
      name: 'BadSub',
      components: [],
      wires: [],
      subcircuits: {
        s1: { id: 's1', name: 'S1', components: [{ id: 'c1', type: 'FAKE', x: 0, y: 0, rotation: 0, props: {} }], wires: [] },
      },
    });
    expect(badSubcircuit.ok).toBe(false);
  });

  it('resyncs parent wires orthogonally when subcircuit pins reorder or get deleted', () => {
    const inA: ComponentInstance = { id: 'in_a', type: 'SUB_IN', x: 0, y: 40, rotation: 0, props: { label: 'A' } };
    const inB: ComponentInstance = { id: 'in_b', type: 'SUB_IN', x: 0, y: 120, rotation: 0, props: { label: 'B' } };
    const outQ: ComponentInstance = { id: 'out_q', type: 'SUB_OUT', x: 240, y: 80, rotation: 0, props: { label: 'Q' } };

    const sub: SubcircuitDef = {
      id: 'sub1',
      name: 'MyGate',
      mode: 'standard',
      components: [inA, inB, outQ],
      wires: [],
    };
    const subcircuits = { [sub.id]: sub };

    const swA: ComponentInstance = { id: 'swA', type: 'SWITCH', x: 0, y: 40, rotation: 0, props: { value: 0 } };
    const swB: ComponentInstance = { id: 'swB', type: 'SWITCH', x: 0, y: 100, rotation: 0, props: { value: 0 } };
    const inst: ComponentInstance = { id: 'inst1', type: 'SUBCIRCUIT', x: 160, y: 20, rotation: 0, props: { subcircuitId: sub.id } };

    const pinSwA = getPinWorldPosition(swA, getComponentPins(swA)[0]);
    const pinSwB = getPinWorldPosition(swB, getComponentPins(swB)[0]);
    const pinInstA = getPinWorldPosition(inst, getComponentPins(inst, subcircuits).find((p) => p.id === 'in_a')!, subcircuits);
    const pinInstB = getPinWorldPosition(inst, getComponentPins(inst, subcircuits).find((p) => p.id === 'in_b')!, subcircuits);

    const wA: Wire = {
      id: 'wA',
      points: [pinSwA, { x: 100, y: pinSwA.y }, { x: 100, y: pinInstA.y }, pinInstA],
      start: { kind: 'pin', componentId: 'swA', pinId: 'out' },
      end: { kind: 'pin', componentId: 'inst1', pinId: 'in_a' },
    };
    const wB: Wire = {
      id: 'wB',
      points: [pinSwB, { x: 120, y: pinSwB.y }, { x: 120, y: pinInstB.y }, pinInstB],
      start: { kind: 'pin', componentId: 'swB', pinId: 'out' },
      end: { kind: 'pin', componentId: 'inst1', pinId: 'in_b' },
    };

    const doc: CircuitDocument = {
      version: 1,
      name: 'main',
      mode: 'standard',
      components: [swA, swB, inst],
      wires: [wA, wB],
      subcircuits,
    };

    // Reorder in_a below in_b inside the subcircuit
    inA.y = 200;
    syncSubcircuitInstanceWires(doc);

    const newPinInstA = getPinWorldPosition(
      inst,
      getComponentPins(inst, subcircuits).find((p) => p.id === 'in_a')!,
      subcircuits,
    );
    expect(newPinInstA.y).not.toBe(pinInstA.y);
    const updatedWA = doc.wires.find((w) => w.id === 'wA')!;
    expect(updatedWA.points[updatedWA.points.length - 1]).toEqual(newPinInstA);
    for (let i = 0; i < updatedWA.points.length - 1; i++) {
      const a = updatedWA.points[i];
      const b = updatedWA.points[i + 1];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }

    // Delete in_b from the subcircuit -> wB should be pruned cleanly
    sub.components = sub.components.filter((c) => c.id !== 'in_b');
    syncSubcircuitInstanceWires(doc);
    expect(doc.wires.map((w) => w.id)).toEqual(['wA']);
  });
});

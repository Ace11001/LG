import { describe, expect, it } from 'vitest';
import type { CircuitDocument } from './types';
import { computeCircuitBounds, copySelection, pasteClipboard } from './clipboard';

describe('Clipboard & bounds helpers', () => {
  it('copies selected components with internal wires and remaps IDs cleanly', () => {
    const doc: CircuitDocument = {
      version: 1,
      name: 'test',
      components: [
        { id: 'sw1', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { value: 1 } },
        { id: 'led1', type: 'LED', x: 160, y: 0, rotation: 0, props: {} },
        { id: 'other', type: 'CONST_0', x: 400, y: 200, rotation: 0, props: {} },
      ],
      wires: [
        {
          id: 'w1',
          points: [{ x: 60, y: 20 }, { x: 160, y: 20 }],
          start: { kind: 'pin', componentId: 'sw1', pinId: 'out' },
          end: { kind: 'pin', componentId: 'led1', pinId: 'in0' },
        },
        {
          id: 'w2',
          points: [{ x: 60, y: 20 }, { x: 400, y: 220 }],
          start: { kind: 'pin', componentId: 'sw1', pinId: 'out' },
          end: { kind: 'pin', componentId: 'other', pinId: 'out' },
        },
      ],
    };

    const clip = copySelection(doc, new Set(['sw1', 'led1']), new Set());
    expect(clip).not.toBeNull();
    expect(clip!.components.length).toBe(2);
    // Only the internal wire connecting sw1 <-> led1 should be included
    expect(clip!.wires.length).toBe(1);

    let i = 1;
    const pasted = pasteClipboard(
      clip!,
      { x: 40, y: 40 },
      (type) => `${type}_copy_${i++}`,
      () => `w_copy_${i++}`,
    );

    expect(pasted.components[0].x).toBe(40);
    expect(pasted.components[0].y).toBe(40);
    expect(pasted.components[0].id).not.toBe('sw1');
    expect(pasted.wires[0].start.componentId).toBe(pasted.components[0].id);
    expect(pasted.wires[0].end.componentId).toBe(pasted.components[1].id);
    expect(pasted.wires[0].points[0]).toEqual({ x: 100, y: 60 });
  });

  it('computes accurate bounds for fit-to-view', () => {
    const doc: CircuitDocument = {
      version: 1,
      name: 'bounds',
      components: [
        { id: 'sw1', type: 'SWITCH', x: 100, y: 80, rotation: 0, props: {} },
      ],
      wires: [],
    };
    expect(computeCircuitBounds(doc)).toEqual({
      minX: 100,
      minY: 80,
      maxX: 160,
      maxY: 120,
    });
  });
});

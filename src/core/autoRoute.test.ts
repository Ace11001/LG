import { describe, expect, it } from 'vitest';
import type { CircuitDocument } from './types';
import { autoRouteAroundComponents } from './autoRoute';

describe('Obstacle-aware A* auto-router', () => {
  it('routes orthogonally around a blocking component in the middle', () => {
    const doc: CircuitDocument = {
      version: 1,
      name: 'route-test',
      components: [
        { id: 'blocker', type: 'AND', x: 140, y: 60, rotation: 0, props: { inputCount: 2 } },
      ],
      wires: [],
    };

    const path = autoRouteAroundComponents(doc, { x: 60, y: 100 }, { x: 300, y: 100 });
    expect(path[0]).toEqual({ x: 60, y: 100 });
    expect(path[path.length - 1]).toEqual({ x: 300, y: 100 });

    // Every segment must be axis-aligned (orthogonal)
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }

    // Must detour above or below the blocker (y=60..140), so > 2 points
    expect(path.length).toBeGreaterThan(2);
  });
});

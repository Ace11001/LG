import { describe, expect, it } from 'vitest';
import {
  computeJunctionDots,
  dragWireSegment,
  routeOrthogonal,
  simplifyPolyline,
  updateWireEndpointOrthogonal,
} from './geometry';
import type { Wire } from './types';

describe('Orthogonal wire geometry', () => {
  it('collapses collinear and duplicate points', () => {
    const pts = simplifyPolyline([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 100, y: 120 },
    ]);
    expect(pts).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 120 },
    ]);
  });

  it('routes orthogonal Z-shape between horizontal pins', () => {
    const pts = routeOrthogonal({ x: 0, y: 0 }, { x: 120, y: 80 }, 'right', 'left');
    expect(pts.length).toBe(4);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const aligned = a.x === b.x || a.y === b.y;
      expect(aligned).toBe(true);
    }
  });

  it('drags a vertical middle segment cleanly', () => {
    const wire: Wire = {
      id: 'w1',
      points: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 100 },
        { x: 120, y: 100 },
      ],
      start: { kind: 'pin', componentId: 'a', pinId: 'out' },
      end: { kind: 'pin', componentId: 'b', pinId: 'in0' },
    };
    const next = dragWireSegment(wire, 1, 'vertical', 80);
    expect(next).toEqual([
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 100 },
      { x: 120, y: 100 },
    ]);
  });

  it('detects T-junction dots where a branch meets a wire', () => {
    const w1: Wire = {
      id: 'w1',
      points: [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
      ],
      start: { kind: 'pin', componentId: 'a', pinId: 'out' },
      end: { kind: 'pin', componentId: 'b', pinId: 'in0' },
    };
    const w2: Wire = {
      id: 'w2',
      points: [
        { x: 60, y: 0 },
        { x: 60, y: 80 },
      ],
      start: { kind: 'point' },
      end: { kind: 'pin', componentId: 'c', pinId: 'in0' },
    };
    const dots = computeJunctionDots([w1, w2]);
    expect(dots).toEqual([{ x: 60, y: 0 }]);
  });

  it('keeps wire segments strictly orthogonal when endpoints move', () => {
    const assertOrthogonal = (pts: Array<{ x: number; y: number }>) => {
      expect(pts.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < pts.length - 1; i++) {
        expect(pts[i].x === pts[i + 1].x || pts[i].y === pts[i + 1].y).toBe(true);
      }
    };

    // 2-point straight wire moving vertically off-axis
    const fromStraight = updateWireEndpointOrthogonal(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      true,
      { x: 20, y: 40 },
      'right',
    );
    expect(fromStraight[0]).toEqual({ x: 20, y: 40 });
    expect(fromStraight[fromStraight.length - 1]).toEqual({ x: 100, y: 0 });
    assertOrthogonal(fromStraight);

    // 4-point Z-wire moving end pin
    const fromZ = updateWireEndpointOrthogonal(
      [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 80 },
        { x: 120, y: 80 },
      ],
      false,
      { x: 140, y: 120 },
      'left',
    );
    expect(fromZ[0]).toEqual({ x: 0, y: 0 });
    expect(fromZ[fromZ.length - 1]).toEqual({ x: 140, y: 120 });
    assertOrthogonal(fromZ);
  });
});

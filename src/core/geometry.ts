import type { PinSide, Point, Wire } from './types';
import { GRID_SIZE } from './types';

export function snap(val: number, enabled: boolean, grid = GRID_SIZE): number {
  if (!enabled) return Math.round(val);
  return Math.round(val / grid) * grid;
}

export function snapPoint(p: Point, enabled: boolean, grid = GRID_SIZE): Point {
  return { x: snap(p.x, enabled, grid), y: snap(p.y, enabled, grid) };
}

export function pointsEqual(a: Point, b: Point, eps = 0.5): boolean {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
}

/**
 * Removes consecutive duplicate points and collapses collinear intermediate points
 * so polylines remain as clean and minimal as possible.
 */
export function simplifyPolyline(points: Point[]): Point[] {
  if (points.length <= 2) {
    if (points.length === 2 && pointsEqual(points[0], points[1])) {
      return [points[0]];
    }
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  // Pass 1: remove consecutive duplicates
  const deduped: Point[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length; i++) {
    if (!pointsEqual(points[i], deduped[deduped.length - 1])) {
      deduped.push({ x: points[i].x, y: points[i].y });
    }
  }
  if (deduped.length <= 2) return deduped;

  // Pass 2: remove collinear middle points (horizontal or vertical)
  const result: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = result[result.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];

    const sameX = Math.abs(prev.x - curr.x) < 0.5 && Math.abs(curr.x - next.x) < 0.5;
    const sameY = Math.abs(prev.y - curr.y) < 0.5 && Math.abs(curr.y - next.y) < 0.5;
    if (sameX || sameY) {
      continue;
    }
    result.push(curr);
  }
  result.push(deduped[deduped.length - 1]);
  return result;
}

/**
 * Creates a clean orthogonal (Manhattan) route between `from` and `to`,
 * respecting the preferred exit direction of the starting pin.
 */
export function routeOrthogonal(
  from: Point,
  to: Point,
  exitSide?: PinSide,
  endSide?: PinSide,
): Point[] {
  if (pointsEqual(from, to)) return [from];

  // Already aligned on a single axis
  if (Math.abs(from.x - to.x) < 0.5 || Math.abs(from.y - to.y) < 0.5) {
    return [from, to];
  }

  const exitHorizontal = exitSide === 'left' || exitSide === 'right';
  const exitVertical = exitSide === 'top' || exitSide === 'bottom';
  const endHorizontal = endSide === 'left' || endSide === 'right';
  const endVertical = endSide === 'top' || endSide === 'bottom';

  // Horizontal -> Horizontal (Z-shape with mid X)
  if (exitHorizontal && (!endSide || endHorizontal)) {
    const forward =
      (exitSide === 'right' && to.x >= from.x) ||
      (exitSide === 'left' && to.x <= from.x);
    if (forward) {
      const midX = Math.round((from.x + to.x) / 2 / GRID_SIZE) * GRID_SIZE;
      return simplifyPolyline([from, { x: midX, y: from.y }, { x: midX, y: to.y }, to]);
    }
    // Backwards route: step out slightly first
    const step = exitSide === 'right' ? GRID_SIZE : -GRID_SIZE;
    const midY = Math.round((from.y + to.y) / 2 / GRID_SIZE) * GRID_SIZE;
    const x1 = from.x + step;
    const x2 = to.x - (endSide === 'right' ? -GRID_SIZE : GRID_SIZE);
    return simplifyPolyline([
      from,
      { x: x1, y: from.y },
      { x: x1, y: midY },
      { x: x2, y: midY },
      { x: x2, y: to.y },
      to,
    ]);
  }

  // Vertical -> Vertical (Z-shape with mid Y)
  if (exitVertical && (!endSide || endVertical)) {
    const forward =
      (exitSide === 'bottom' && to.y >= from.y) ||
      (exitSide === 'top' && to.y <= from.y);
    if (forward) {
      const midY = Math.round((from.y + to.y) / 2 / GRID_SIZE) * GRID_SIZE;
      return simplifyPolyline([from, { x: from.x, y: midY }, { x: to.x, y: midY }, to]);
    }
    const step = exitSide === 'bottom' ? GRID_SIZE : -GRID_SIZE;
    const midX = Math.round((from.x + to.x) / 2 / GRID_SIZE) * GRID_SIZE;
    const y1 = from.y + step;
    const y2 = to.y - (endSide === 'bottom' ? -GRID_SIZE : GRID_SIZE);
    return simplifyPolyline([
      from,
      { x: from.x, y: y1 },
      { x: midX, y: y1 },
      { x: midX, y: y2 },
      { x: to.x, y: y2 },
      to,
    ]);
  }

  // Mixed orientation: clean L-bend
  if (exitHorizontal) {
    return simplifyPolyline([from, { x: to.x, y: from.y }, to]);
  }
  return simplifyPolyline([from, { x: from.x, y: to.y }, to]);
}

/**
 * Updates one endpoint of an existing wire polyline to `newPos` while preserving
 * strict orthogonality (never creating diagonal segments when blocks move or rotate).
 */
export function updateWireEndpointOrthogonal(
  points: Point[],
  isStart: boolean,
  newPos: Point,
  pinSide?: PinSide,
): Point[] {
  if (points.length === 0) return [{ x: newPos.x, y: newPos.y }];
  if (points.length === 1) return [{ x: newPos.x, y: newPos.y }];

  if (points.length === 2) {
    return isStart
      ? routeOrthogonal(newPos, points[1], pinSide)
      : routeOrthogonal(points[0], newPos, undefined, pinSide);
  }

  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  if (isStart) {
    const p0 = pts[0];
    const p1 = pts[1];
    if (Math.abs(p0.y - p1.y) < 1) {
      pts[0] = { x: newPos.x, y: newPos.y };
      pts[1] = { x: p1.x, y: newPos.y };
      return simplifyPolyline(pts);
    }
    if (Math.abs(p0.x - p1.x) < 1) {
      pts[0] = { x: newPos.x, y: newPos.y };
      pts[1] = { x: newPos.x, y: p1.y };
      return simplifyPolyline(pts);
    }
    const seg = routeOrthogonal(newPos, p1, pinSide);
    return simplifyPolyline([...seg, ...pts.slice(2)]);
  } else {
    const last = pts.length - 1;
    const pLast = pts[last];
    const pPrev = pts[last - 1];
    if (Math.abs(pLast.y - pPrev.y) < 1) {
      pts[last] = { x: newPos.x, y: newPos.y };
      pts[last - 1] = { x: pPrev.x, y: newPos.y };
      return simplifyPolyline(pts);
    }
    if (Math.abs(pLast.x - pPrev.x) < 1) {
      pts[last] = { x: newPos.x, y: newPos.y };
      pts[last - 1] = { x: newPos.x, y: pPrev.y };
      return simplifyPolyline(pts);
    }
    const seg = routeOrthogonal(pPrev, newPos, undefined, pinSide);
    return simplifyPolyline([...pts.slice(0, last - 1), ...seg]);
  }
}

/** Distance from point p to line segment [a, b] */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

/** Project point p onto segment [a, b] */
export function projectOntoSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

export function isPointOnSegment(p: Point, a: Point, b: Point, tolerance = 2): boolean {
  return distanceToSegment(p, a, b) <= tolerance;
}

export interface WireSegmentHit {
  wireId: string;
  segmentIndex: number;
  orientation: 'horizontal' | 'vertical';
  projected: Point;
  distance: number;
}

export function hitTestWires(
  wires: Wire[],
  pt: Point,
  tolerance = 7,
): WireSegmentHit | null {
  let best: WireSegmentHit | null = null;
  for (const wire of wires) {
    for (let i = 0; i < wire.points.length - 1; i++) {
      const a = wire.points[i];
      const b = wire.points[i + 1];
      const d = distanceToSegment(pt, a, b);
      if (d <= tolerance && (!best || d < best.distance)) {
        const isHorizontal = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
        best = {
          wireId: wire.id,
          segmentIndex: i,
          orientation: isHorizontal ? 'horizontal' : 'vertical',
          projected: projectOntoSegment(pt, a, b),
          distance: d,
        };
      }
    }
  }
  return best;
}

/**
 * Slides segment `segIndex` perpendicularly to `targetCoord`, inserting corner
 * points if the segment is attached to a pin endpoint so endpoints stay pinned.
 */
export function dragWireSegment(
  wire: Wire,
  segIndex: number,
  orientation: 'horizontal' | 'vertical',
  newCoord: number,
): Point[] {
  const pts = wire.points.map((p) => ({ x: p.x, y: p.y }));
  if (segIndex < 0 || segIndex >= pts.length - 1) return pts;

  const isStartSeg = segIndex === 0;
  const isEndSeg = segIndex === pts.length - 2;

  if (orientation === 'horizontal') {
    if (isStartSeg && isEndSeg) {
      const a = { ...pts[0] };
      const b = { ...pts[1] };
      return simplifyPolyline([
        a,
        { x: a.x, y: newCoord },
        { x: b.x, y: newCoord },
        b,
      ]);
    }
    if (isStartSeg) {
      const a = { ...pts[0] };
      pts[1].y = newCoord;
      return simplifyPolyline([a, { x: a.x, y: newCoord }, ...pts.slice(1)]);
    }
    if (isEndSeg) {
      const b = { ...pts[pts.length - 1] };
      pts[segIndex].y = newCoord;
      return simplifyPolyline([...pts.slice(0, segIndex + 1), { x: b.x, y: newCoord }, b]);
    }
    pts[segIndex].y = newCoord;
    pts[segIndex + 1].y = newCoord;
    return simplifyPolyline(pts);
  } else {
    if (isStartSeg && isEndSeg) {
      const a = { ...pts[0] };
      const b = { ...pts[1] };
      return simplifyPolyline([
        a,
        { x: newCoord, y: a.y },
        { x: newCoord, y: b.y },
        b,
      ]);
    }
    if (isStartSeg) {
      const a = { ...pts[0] };
      pts[1].x = newCoord;
      return simplifyPolyline([a, { x: newCoord, y: a.y }, ...pts.slice(1)]);
    }
    if (isEndSeg) {
      const b = { ...pts[pts.length - 1] };
      pts[segIndex].x = newCoord;
      return simplifyPolyline([...pts.slice(0, segIndex + 1), { x: newCoord, y: b.y }, b]);
    }
    pts[segIndex].x = newCoord;
    pts[segIndex + 1].x = newCoord;
    return simplifyPolyline(pts);
  }
}

/** Compute all T-junction coordinates where a wire endpoint lands on another wire */
export function computeJunctionDots(wires: Wire[]): Point[] {
  const counts = new Map<string, { point: Point; count: number }>();
  const addPoint = (p: Point, amount = 1) => {
    const key = `${Math.round(p.x)},${Math.round(p.y)}`;
    const existing = counts.get(key);
    if (existing) existing.count += amount;
    else counts.set(key, { point: { x: p.x, y: p.y }, count: amount });
  };

  for (const w of wires) {
    if (w.points.length === 0) continue;
    addPoint(w.points[0], 1);
    addPoint(w.points[w.points.length - 1], 1);
  }

  const dots: Point[] = [];
  const added = new Set<string>();

  for (const { point, count } of counts.values()) {
    const key = `${Math.round(point.x)},${Math.round(point.y)}`;
    if (count >= 3) {
      dots.push(point);
      added.add(key);
      continue;
    }
    // Check if this endpoint sits strictly inside any segment of another wire
    for (const w of wires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        const a = w.points[i];
        const b = w.points[i + 1];
        if (
          !pointsEqual(point, a, 1) &&
          !pointsEqual(point, b, 1) &&
          isPointOnSegment(point, a, b, 2)
        ) {
          if (!added.has(key)) {
            dots.push(point);
            added.add(key);
          }
          break;
        }
      }
    }
  }

  return dots;
}

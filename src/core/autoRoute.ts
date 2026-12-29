import type { CircuitDocument, Point } from './types';
import { GRID_SIZE } from './types';
import { getComponentBounds } from './components';
import { routeOrthogonal, simplifyPolyline } from './geometry';

interface AStarNode {
  gx: number;
  gy: number;
  dir: number; // 0: right, 1: left, 2: down, 3: up, -1: none
  g: number;
  f: number;
  parent: AStarNode | null;
}

const DIRS: Array<{ dx: number; dy: number }> = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

/**
 * Grid-based obstacle-aware orthogonal A* router.
 * Routes neatly from `start` to `end` avoiding component bounding boxes,
 * with a small bend penalty to minimize corners.
 */
export function autoRouteAroundComponents(
  doc: CircuitDocument,
  start: Point,
  end: Point,
  ignoreComponentIds: Set<string> = new Set(),
): Point[] {
  const sgx = Math.round(start.x / GRID_SIZE);
  const sgy = Math.round(start.y / GRID_SIZE);
  const egx = Math.round(end.x / GRID_SIZE);
  const egy = Math.round(end.y / GRID_SIZE);

  if (sgx === egx && sgy === egy) return [start, end];

  // Build blocked grid cell set (expanded slightly to keep wires clear of box borders)
  const blocked = new Set<string>();
  let minGx = Math.min(sgx, egx) - 6;
  let maxGx = Math.max(sgx, egx) + 6;
  let minGy = Math.min(sgy, egy) - 6;
  let maxGy = Math.max(sgy, egy) + 6;

  for (const comp of doc.components) {
    const b = getComponentBounds(comp, doc.subcircuits);
    const x0 = Math.floor(b.x / GRID_SIZE);
    const y0 = Math.floor(b.y / GRID_SIZE);
    const x1 = Math.ceil((b.x + b.width) / GRID_SIZE);
    const y1 = Math.ceil((b.y + b.height) / GRID_SIZE);

    minGx = Math.min(minGx, x0 - 4);
    maxGx = Math.max(maxGx, x1 + 4);
    minGy = Math.min(minGy, y0 - 4);
    maxGy = Math.max(maxGy, y1 + 4);

    if (ignoreComponentIds.has(comp.id)) continue;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        // Never block the exact start or end cells
        if ((x === sgx && y === sgy) || (x === egx && y === egy)) continue;
        blocked.add(`${x},${y}`);
      }
    }
  }

  const key = (x: number, y: number, d: number) => `${x},${y},${d}`;
  const open: AStarNode[] = [
    {
      gx: sgx,
      gy: sgy,
      dir: -1,
      g: 0,
      f: Math.abs(egx - sgx) + Math.abs(egy - sgy),
      parent: null,
    },
  ];
  const bestG = new Map<string, number>();
  const MAX_STEPS = 2500;
  let steps = 0;

  while (open.length > 0 && steps < MAX_STEPS) {
    steps++;
    // Pop lowest f-score node
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const curr = open.splice(bestIdx, 1)[0];

    if (curr.gx === egx && curr.gy === egy) {
      const path: Point[] = [];
      let n: AStarNode | null = curr;
      while (n) {
        path.push({ x: n.gx * GRID_SIZE, y: n.gy * GRID_SIZE });
        n = n.parent;
      }
      path.reverse();
      // Preserve exact original start/end coordinates
      path[0] = { x: start.x, y: start.y };
      path[path.length - 1] = { x: end.x, y: end.y };
      return simplifyPolyline(path);
    }

    for (let d = 0; d < 4; d++) {
      const nx = curr.gx + DIRS[d].dx;
      const ny = curr.gy + DIRS[d].dy;
      if (nx < minGx || nx > maxGx || ny < minGy || ny > maxGy) continue;
      if (blocked.has(`${nx},${ny}`)) continue;

      const bendPenalty = curr.dir !== -1 && curr.dir !== d ? 2.5 : 0;
      const ng = curr.g + 1 + bendPenalty;
      const nk = key(nx, ny, d);
      const prevBest = bestG.get(nk);
      if (prevBest !== undefined && ng >= prevBest) continue;

      bestG.set(nk, ng);
      const h = Math.abs(egx - nx) + Math.abs(egy - ny);
      open.push({ gx: nx, gy: ny, dir: d, g: ng, f: ng + h, parent: curr });
    }
  }

  // Fallback to simple orthogonal route if search space is blocked
  return routeOrthogonal(start, end);
}

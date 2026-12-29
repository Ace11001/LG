import type { CircuitDocument, ComponentInstance, Point, Wire } from './types';
import { getComponentBounds } from './components';
import { simplifyPolyline } from './geometry';

export interface ClipboardData {
  components: ComponentInstance[];
  wires: Wire[];
}

export function copySelection(
  doc: CircuitDocument,
  selectedCompIds: Set<string>,
  selectedWireIds: Set<string>,
): ClipboardData | null {
  const components = doc.components
    .filter((c) => selectedCompIds.has(c.id))
    .map((c) => structuredClone(c));
  if (components.length === 0) return null;

  const compIdSet = new Set(components.map((c) => c.id));
  const wires = doc.wires
    .filter((w) => {
      if (selectedWireIds.has(w.id)) return true;
      const startOk =
        w.start.kind === 'pin' && w.start.componentId && compIdSet.has(w.start.componentId);
      const endOk =
        w.end.kind === 'pin' && w.end.componentId && compIdSet.has(w.end.componentId);
      return Boolean(startOk && endOk);
    })
    .map((w) => structuredClone(w));

  return { components, wires };
}

export function pasteClipboard(
  clip: ClipboardData,
  offset: Point,
  makeCompId: (type: ComponentInstance['type']) => string,
  makeWireId: () => string,
): { components: ComponentInstance[]; wires: Wire[] } {
  const idMap = new Map<string, string>();

  const components = clip.components.map((orig) => {
    const newId = makeCompId(orig.type);
    idMap.set(orig.id, newId);
    return {
      ...structuredClone(orig),
      id: newId,
      x: orig.x + offset.x,
      y: orig.y + offset.y,
    };
  });

  const wires = clip.wires.map((orig) => ({
    id: makeWireId(),
    points: simplifyPolyline(orig.points.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }))),
    start:
      orig.start.kind === 'pin' && orig.start.componentId && idMap.has(orig.start.componentId)
        ? { ...orig.start, componentId: idMap.get(orig.start.componentId) }
        : { kind: 'point' as const },
    end:
      orig.end.kind === 'pin' && orig.end.componentId && idMap.has(orig.end.componentId)
        ? { ...orig.end, componentId: idMap.get(orig.end.componentId) }
        : { kind: 'point' as const },
  }));

  return { components, wires };
}

export function computeCircuitBounds(doc: CircuitDocument): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  if (doc.components.length === 0 && doc.wires.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of doc.components) {
    const b = getComponentBounds(c, doc.subcircuits);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  for (const w of doc.wires) {
    for (const p of w.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }

  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

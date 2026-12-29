import type {
  CircuitDocument,
  ComponentInstance,
  PinDef,
  SubcircuitDef,
} from './types';

export const SUBCIRCUIT_LIBRARY_KEY = 'dlls_subcircuit_library_v1';

/**
 * Sorts boundary pins (SUB_IN / SUB_OUT) top-to-bottom by Y position,
 * then left-to-right by X position, then by stable ID.
 */
function sortBoundaryPins(comps: ComponentInstance[]): ComponentInstance[] {
  return [...comps].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
}

export function getSubcircuitShortName(sub: SubcircuitDef): string {
  const custom = sub.shortName?.trim();
  if (custom) return custom.slice(0, 8).toUpperCase();
  const clean = sub.name.trim().replace(/\s+/g, '');
  return (clean || 'IC').slice(0, 6).toUpperCase();
}

/**
 * Computes block size and pin definitions for a SUBCIRCUIT instance.
 * Uses each SUB_IN / SUB_OUT component's stable `id` as the pin ID so
 * renaming a pin label never breaks existing wires.
 */
export function getSubcircuitLayout(sub: SubcircuitDef | undefined): {
  widthUnits: number;
  heightUnits: number;
  pins: PinDef[];
  inputComps: ComponentInstance[];
  outputComps: ComponentInstance[];
} {
  if (!sub) {
    return {
      widthUnits: 6,
      heightUnits: 4,
      pins: [],
      inputComps: [],
      outputComps: [],
    };
  }

  const inputComps = sortBoundaryPins(sub.components.filter((c) => c.type === 'SUB_IN'));
  const outputComps = sortBoundaryPins(sub.components.filter((c) => c.type === 'SUB_OUT'));

  const maxPinCount = Math.max(inputComps.length, outputComps.length, 1);
  // Leave row 0..1 clear for the header bar
  const heightUnits = Math.max(4, maxPinCount + 2);

  const maxLeftLen = inputComps.reduce(
    (max, c, idx) => Math.max(max, (c.props.label?.trim() || `I${idx}`).length),
    0,
  );
  const maxRightLen = outputComps.reduce(
    (max, c, idx) => Math.max(max, (c.props.label?.trim() || `O${idx}`).length),
    0,
  );
  const titleLen = getSubcircuitShortName(sub).length;
  const neededPx = Math.max(
    (maxLeftLen + maxRightLen) * 6.5 + 36,
    titleLen * 8 + 28,
  );
  const widthUnits = Math.max(5, Math.min(12, Math.ceil(neededPx / 20)));

  const pins: PinDef[] = [];

  for (let i = 0; i < inputComps.length; i++) {
    const c = inputComps[i];
    const startY = inputComps.length === 1 && heightUnits === 4 ? 2 : 2 + i;
    pins.push({
      id: c.id,
      label: c.props.label?.trim() || `I${i}`,
      direction: 'input',
      side: 'left',
      gridX: 0,
      gridY: startY,
    });
  }

  for (let i = 0; i < outputComps.length; i++) {
    const c = outputComps[i];
    const startY = outputComps.length === 1 && heightUnits === 4 ? 2 : 2 + i;
    pins.push({
      id: c.id,
      label: c.props.label?.trim() || `O${i}`,
      direction: 'output',
      side: 'right',
      gridX: widthUnits,
      gridY: startY,
    });
  }

  return { widthUnits, heightUnits, pins, inputComps, outputComps };
}

/**
 * Checks whether placing `candidateChildId` inside `parentSubId`
 * would create a direct or indirect recursion cycle (e.g. A -> A or A -> B -> A).
 */
export function wouldCreateCycle(
  subcircuits: Record<string, SubcircuitDef> | undefined,
  parentSubId: string,
  candidateChildId: string,
): boolean {
  if (parentSubId === candidateChildId) return true;
  if (!subcircuits) return false;

  const visited = new Set<string>();
  const stack = [candidateChildId];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === parentSubId) return true;
    if (visited.has(current)) continue;
    visited.add(current);

    const def = subcircuits[current];
    if (!def) continue;
    for (const comp of def.components) {
      if (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId) {
        stack.push(comp.props.subcircuitId);
      }
    }
  }

  return false;
}

/**
 * Collects a subcircuit and all transitive subcircuit definitions it references.
 */
export function collectSubcircuitClosure(
  subcircuits: Record<string, SubcircuitDef> | undefined,
  rootId: string,
): Record<string, SubcircuitDef> {
  const result: Record<string, SubcircuitDef> = {};
  if (!subcircuits || !subcircuits[rootId]) return result;

  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result[id]) continue;
    const def = subcircuits[id];
    if (!def) continue;
    result[id] = structuredClone(def);
    for (const comp of def.components) {
      if (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId) {
        stack.push(comp.props.subcircuitId);
      }
    }
  }
  return result;
}

/**
 * Counts how many SUBCIRCUIT instances reference `subcircuitId` in the main
 * document and inside other subcircuit definitions.
 */
export function countSubcircuitUsages(
  doc: CircuitDocument,
  subcircuitId: string,
): number {
  let count = 0;
  for (const c of doc.components) {
    if (c.type === 'SUBCIRCUIT' && c.props.subcircuitId === subcircuitId) count++;
  }
  if (doc.subcircuits) {
    for (const [id, sub] of Object.entries(doc.subcircuits)) {
      if (id === subcircuitId) continue;
      for (const c of sub.components) {
        if (c.type === 'SUBCIRCUIT' && c.props.subcircuitId === subcircuitId) count++;
      }
    }
  }
  return count;
}

/**
 * Deletes a subcircuit definition and cleans up any instances & attached wires.
 */
export function removeSubcircuitFromDoc(
  doc: CircuitDocument,
  subcircuitId: string,
): void {
  if (doc.subcircuits) {
    delete doc.subcircuits[subcircuitId];
  }

  const prune = (components: ComponentInstance[], wires: CircuitDocument['wires']) => {
    const removedIds = new Set(
      components
        .filter((c) => c.type === 'SUBCIRCUIT' && c.props.subcircuitId === subcircuitId)
        .map((c) => c.id),
    );
    if (removedIds.size === 0) return { components, wires };
    return {
      components: components.filter((c) => !removedIds.has(c.id)),
      wires: wires.filter(
        (w) =>
          !(w.start.componentId && removedIds.has(w.start.componentId)) &&
          !(w.end.componentId && removedIds.has(w.end.componentId)),
      ),
    };
  };

  const mainRes = prune(doc.components, doc.wires);
  doc.components = mainRes.components;
  doc.wires = mainRes.wires;

  if (doc.subcircuits) {
    for (const sub of Object.values(doc.subcircuits)) {
      const res = prune(sub.components, sub.wires);
      sub.components = res.components;
      sub.wires = res.wires;
    }
  }
}

/**
 * Loads the global browser IC library from localStorage.
 * Safely returns `{}` when localStorage is unavailable or corrupt.
 */
export function loadLibrarySubcircuits(): Record<string, SubcircuitDef> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(SUBCIRCUIT_LIBRARY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, SubcircuitDef>;
  } catch {
    return {};
  }
}

/**
 * Saves a subcircuit (and any nested subcircuits it references) to the global
 * browser IC library in localStorage.
 */
export function saveSubcircuitToLibrary(
  sub: SubcircuitDef,
  allSubcircuits?: Record<string, SubcircuitDef>,
): Record<string, SubcircuitDef> {
  const lib = loadLibrarySubcircuits();
  const source: Record<string, SubcircuitDef> = {
    ...(allSubcircuits ?? {}),
    [sub.id]: sub,
  };
  const closure = collectSubcircuitClosure(source, sub.id);
  const next = { ...lib, ...closure };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SUBCIRCUIT_LIBRARY_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

/**
 * Removes a subcircuit from the global browser IC library.
 */
export function deleteSubcircuitFromLibrary(id: string): Record<string, SubcircuitDef> {
  const lib = loadLibrarySubcircuits();
  delete lib[id];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SUBCIRCUIT_LIBRARY_KEY, JSON.stringify(lib));
    }
  } catch {
    // Ignore storage errors
  }
  return lib;
}

import type {
  CircuitDocument,
  CircuitMode,
  ComponentInstance,
  ComponentType,
  Rotation,
  SubcircuitDef,
  Wire,
} from './types';
import {
  COMPONENT_DEFS,
  getComponentPins,
  getPinWorldPosition,
  getPinWorldSide,
} from './components';
import { pointsEqual, updateWireEndpointOrthogonal } from './geometry';

export const WORKSPACE_STORAGE_KEY = 'dlls_workspace_v1';

const VALID_ROTATIONS = new Set<number>([0, 90, 180, 270]);

function isValidComponent(raw: unknown): raw is ComponentInstance {
  if (!raw || typeof raw !== 'object') return false;
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string' || c.id.length === 0) return false;
  if (typeof c.type !== 'string' || !(c.type in COMPONENT_DEFS)) return false;
  if (typeof c.x !== 'number' || !Number.isFinite(c.x)) return false;
  if (typeof c.y !== 'number' || !Number.isFinite(c.y)) return false;
  if (typeof c.rotation !== 'number' || !VALID_ROTATIONS.has(c.rotation)) return false;
  if (!c.props || typeof c.props !== 'object') return false;
  const props = c.props as Record<string, unknown>;
  if (
    props.delayNs !== undefined &&
    (typeof props.delayNs !== 'number' || !Number.isFinite(props.delayNs) || props.delayNs < 0)
  ) {
    return false;
  }
  return true;
}

function isValidWireEndpoint(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const ep = raw as Record<string, unknown>;
  if (ep.kind === 'point') return true;
  if (ep.kind === 'pin') {
    return typeof ep.componentId === 'string' && typeof ep.pinId === 'string';
  }
  return false;
}

function isValidWire(raw: unknown): raw is Wire {
  if (!raw || typeof raw !== 'object') return false;
  const w = raw as Record<string, unknown>;
  if (typeof w.id !== 'string' || w.id.length === 0) return false;
  if (!Array.isArray(w.points)) return false;
  for (const pt of w.points) {
    if (!pt || typeof pt !== 'object') return false;
    const p = pt as Record<string, unknown>;
    if (typeof p.x !== 'number' || !Number.isFinite(p.x)) return false;
    if (typeof p.y !== 'number' || !Number.isFinite(p.y)) return false;
  }
  if (!isValidWireEndpoint(w.start) || !isValidWireEndpoint(w.end)) return false;
  return true;
}

function normalizeRotation(rot: unknown): Rotation {
  if (rot === 0 || rot === 90 || rot === 180 || rot === 270) return rot;
  return 0;
}

function normalizeMode(mode: unknown): CircuitMode {
  return mode === '74hc' ? '74hc' : 'standard';
}

export type ValidationResult =
  | { ok: true; doc: CircuitDocument }
  | { ok: false; error: string };

/**
 * Validates and normalizes an imported or restored CircuitDocument JSON payload.
 * Rejects malformed schemas, unknown component types, and corrupted wire/subcircuit data.
 */
export function validateCircuitDocument(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'File does not contain a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.components) || !Array.isArray(obj.wires)) {
    return {
      ok: false,
      error: 'Missing required "components" or "wires" arrays.',
    };
  }

  for (let i = 0; i < obj.components.length; i++) {
    const c = obj.components[i] as Record<string, unknown> | null;
    if (!isValidComponent(c)) {
      const badType =
        c && typeof c === 'object' && typeof c.type === 'string'
          ? ` (type "${c.type}")`
          : '';
      return {
        ok: false,
        error: `Invalid component at index ${i}${badType}.`,
      };
    }
  }

  for (let i = 0; i < obj.wires.length; i++) {
    if (!isValidWire(obj.wires[i])) {
      return { ok: false, error: `Invalid wire at index ${i}.` };
    }
  }

  const subcircuits: Record<string, SubcircuitDef> = {};
  if (obj.subcircuits !== undefined) {
    if (!obj.subcircuits || typeof obj.subcircuits !== 'object' || Array.isArray(obj.subcircuits)) {
      return { ok: false, error: 'Invalid "subcircuits" map.' };
    }
    for (const [subId, rawSub] of Object.entries(obj.subcircuits as Record<string, unknown>)) {
      if (!rawSub || typeof rawSub !== 'object') {
        return { ok: false, error: `Invalid subcircuit "${subId}".` };
      }
      const s = rawSub as Record<string, unknown>;
      if (!Array.isArray(s.components) || !Array.isArray(s.wires)) {
        return {
          ok: false,
          error: `Subcircuit "${subId}" is missing components or wires.`,
        };
      }
      for (let i = 0; i < s.components.length; i++) {
        if (!isValidComponent(s.components[i])) {
          return {
            ok: false,
            error: `Invalid component #${i} in subcircuit "${subId}".`,
          };
        }
      }
      for (let i = 0; i < s.wires.length; i++) {
        if (!isValidWire(s.wires[i])) {
          return {
            ok: false,
            error: `Invalid wire #${i} in subcircuit "${subId}".`,
          };
        }
      }
      subcircuits[subId] = {
        id: typeof s.id === 'string' && s.id ? s.id : subId,
        name: typeof s.name === 'string' && s.name.trim() ? s.name : subId,
        shortName: typeof s.shortName === 'string' ? s.shortName : undefined,
        mode: normalizeMode(s.mode ?? obj.mode),
        description: typeof s.description === 'string' ? s.description : undefined,
        components: (s.components as ComponentInstance[]).map((c) => ({
          ...structuredClone(c),
          type: c.type as ComponentType,
          rotation: normalizeRotation(c.rotation),
        })),
        wires: (s.wires as Wire[]).map((w) => structuredClone(w)),
      };
    }
  }

  const mode = normalizeMode(obj.mode);
  const doc: CircuitDocument = {
    version: typeof obj.version === 'number' && Number.isFinite(obj.version) ? obj.version : 1,
    name:
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name
        : 'Imported Circuit',
    mode,
    components: (obj.components as ComponentInstance[]).map((c) => ({
      ...structuredClone(c),
      rotation: normalizeRotation(c.rotation),
    })),
    wires: (obj.wires as Wire[]).map((w) => structuredClone(w)),
    subcircuits,
  };

  return { ok: true, doc };
}

/**
 * Keeps wires attached to SUBCIRCUIT instances visually & orthogonally synced
 * whenever boundary pins (SUB_IN / SUB_OUT) are added, removed, reordered, or renamed
 * inside a subcircuit definition.
 */
export function syncSubcircuitInstanceWires(doc: CircuitDocument): void {
  const subcircuits = doc.subcircuits ?? {};

  const syncScope = (scope: { components: ComponentInstance[]; wires: Wire[] }) => {
    const subInstMap = new Map<string, ComponentInstance>();
    for (const c of scope.components) {
      if (c.type === 'SUBCIRCUIT') {
        subInstMap.set(c.id, c);
      }
    }
    if (subInstMap.size === 0) return;

    const keptWires: Wire[] = [];
    for (const wire of scope.wires) {
      let dropWire = false;

      if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
        const inst = subInstMap.get(wire.start.componentId);
        if (inst && inst.props.subcircuitId && subcircuits[inst.props.subcircuitId]) {
          const pin = getComponentPins(inst, subcircuits).find(
            (p) => p.id === wire.start.pinId,
          );
          if (!pin) {
            dropWire = true;
          } else if (wire.points.length > 0) {
            const worldPos = getPinWorldPosition(inst, pin, subcircuits);
            if (!pointsEqual(wire.points[0], worldPos, 0.5)) {
              wire.points = updateWireEndpointOrthogonal(
                wire.points,
                true,
                worldPos,
                getPinWorldSide(inst, pin),
              );
            }
          }
        }
      }

      if (!dropWire && wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
        const inst = subInstMap.get(wire.end.componentId);
        if (inst && inst.props.subcircuitId && subcircuits[inst.props.subcircuitId]) {
          const pin = getComponentPins(inst, subcircuits).find(
            (p) => p.id === wire.end.pinId,
          );
          if (!pin) {
            dropWire = true;
          } else if (wire.points.length > 0) {
            const worldPos = getPinWorldPosition(inst, pin, subcircuits);
            const last = wire.points[wire.points.length - 1];
            if (!pointsEqual(last, worldPos, 0.5)) {
              wire.points = updateWireEndpointOrthogonal(
                wire.points,
                false,
                worldPos,
                getPinWorldSide(inst, pin),
              );
            }
          }
        }
      }

      if (!dropWire) keptWires.push(wire);
    }

    scope.wires = keptWires;
  };

  syncScope(doc);
  for (const sub of Object.values(subcircuits)) {
    syncScope(sub);
  }
}

/** Loads the autosaved workspace from localStorage if valid, else null. */
export function loadAutosavedWorkspace(): CircuitDocument | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const res = validateCircuitDocument(parsed);
    return res.ok ? res.doc : null;
  } catch {
    return null;
  }
}

/** Persists the current workspace to localStorage (ignores storage quota errors). */
export function saveAutosavedWorkspace(doc: CircuitDocument): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

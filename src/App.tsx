import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  StepForward,
  RotateCcw,
  Trash2,
  Undo2,
  Redo2,
  Grid,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Search,
  Magnet,
  Zap,
  Download,
  Upload,
  ChevronDown,
  ChevronRight,
  Hand,
  MousePointer2,
  Copy,
  Maximize2,
  AlertTriangle,
  Table2,
  Activity,
  Route,
  Plus,
  Boxes,
  Bookmark,
  Pencil,
  BookOpen,
  Info,
  Shuffle,
  Layers,
  Check,
  Pin,
  PinOff,
  Clock,
  X,
  Printer,
} from 'lucide-react';
import type {
  CircuitDocument,
  CircuitMode,
  ComponentCategory,
  ComponentInstance,
  ComponentType,
  DetectedHazard,
  NetSnapshot,
  Point,
  Rotation,
  SignalTransition,
  SimulationMode,
  SubcircuitDef,
  TimingSettleResult,
  Wire,
} from './core/types';
import { LOGIC_COLORS, pinKey } from './core/types';
import {
  COMPONENT_DEFS,
  COMPONENT_LIST,
  getComponentPins,
  getPinWorldPosition,
  getPinWorldSide,
} from './core/components';
import { getDefaultDelayNs, isDelayConfigurable } from './core/delays';
import { appendTransitions, detectHazardsInWindow } from './core/timing';
import {
  collectSubcircuitClosure,
  countSubcircuitUsages,
  deleteSubcircuitFromLibrary,
  getSubcircuitShortName,
  loadLibrarySubcircuits,
  removeSubcircuitFromDoc,
  saveSubcircuitToLibrary,
  wouldCreateCycle,
} from './core/subcircuits';
import {
  loadAutosavedWorkspace,
  saveAutosavedWorkspace,
  syncSubcircuitInstanceWires,
  validateCircuitDocument,
} from './core/document';
import { SimulationEngine } from './core/engine';
import { simplifyPolyline, updateWireEndpointOrthogonal } from './core/geometry';
import { createStarterCircuit } from './core/starterCircuit';
import {
  computeCircuitBounds,
  copySelection,
  pasteClipboard,
  type ClipboardData,
} from './core/clipboard';
import { generateTruthTable, type TruthTableResult } from './core/truthTable';
import { autoRouteAroundComponents } from './core/autoRoute';
import { CircuitCanvas } from './components/CircuitCanvas';
import { TruthTableModal } from './components/TruthTableModal';
import { WaveformDrawer, type WaveformChannel } from './components/WaveformDrawer';
import { Hc74InfoModal } from './components/Hc74InfoModal';
import { ExportModal } from './components/ExportModal';
import type { Hc74Type } from './core/hc74';
import type { SymbolStyle } from './core/iec60617';
import type { Camera, StagedInputChange } from './canvas/renderer';

const STANDARD_CATEGORIES: ComponentCategory[] = [
  'Sources',
  'Gates',
  'Buffers',
  'Arithmetic',
  'Plexers',
  'Sequential',
  'Outputs',
];

const HC74_CATEGORIES: ComponentCategory[] = [
  'Sources',
  '74HC Gates',
  '74HC Sequential',
  '74HC MSI',
  'Outputs',
];

function cloneDoc(doc: CircuitDocument): CircuitDocument {
  return structuredClone(doc);
}

let compCounter = 1;
function nextCompId(type: ComponentType): string {
  return `${type.toLowerCase()}_${Date.now().toString(36)}_${compCounter++}`;
}

let wireIdCounter = 1;
function nextWireId(): string {
  return `w_${Date.now().toString(36)}_${wireIdCounter++}`;
}

function createBlankCircuit(mode: CircuitMode = 'standard'): CircuitDocument {
  return {
    version: 1,
    name: mode === '74hc' ? 'Untitled 74HC Circuit' : 'Untitled Circuit',
    mode,
    components: [],
    wires: [],
    subcircuits: {},
  };
}

interface NavFrame {
  subcircuitId: string;
  /** Set when opened by double-clicking a specific instance (for live wire view) */
  instanceId?: string;
}

function getTargetScope(
  root: CircuitDocument,
  navStack: NavFrame[],
): { components: ComponentInstance[]; wires: Wire[] } | null {
  if (navStack.length === 0) return root;
  const activeId = navStack[navStack.length - 1].subcircuitId;
  return root.subcircuits?.[activeId] ?? null;
}

interface WaveformChannelSpec {
  key: string;
  compId: string;
  pinId: string;
  label: string;
}

function getWaveformChannelSpecs(targetDoc: CircuitDocument): WaveformChannelSpec[] {
  const specs: WaveformChannelSpec[] = [];
  targetDoc.components.forEach((c, idx) => {
    const baseLabel = c.props.label?.trim() || `${COMPONENT_DEFS[c.type].shortName}${idx}`;
    if (
      c.type === 'CLOCK' ||
      c.type === 'SWITCH' ||
      c.type === 'BUTTON' ||
      c.type === 'SUB_IN'
    ) {
      specs.push({ key: c.id, compId: c.id, pinId: 'out', label: baseLabel });
    } else if (c.type === 'LED' || c.type === 'PROBE' || c.type === 'SUB_OUT') {
      specs.push({ key: c.id, compId: c.id, pinId: 'in0', label: baseLabel });
    } else if (c.type === 'DIP_SW_4' || c.type === 'DIP_SW_8') {
      const count = c.type === 'DIP_SW_4' ? 4 : 8;
      for (let i = 0; i < count; i++) {
        specs.push({
          key: `${c.id}:s${i}`,
          compId: c.id,
          pinId: `s${i}`,
          label: `${baseLabel}.${i}`,
        });
      }
    }
  });
  return specs;
}

export function App() {
  const [doc, setDoc] = useState<CircuitDocument>(
    () => loadAutosavedWorkspace() ?? createBlankCircuit(),
  );
  const [navStack, setNavStack] = useState<NavFrame[]>([]);
  const [librarySubs, setLibrarySubs] = useState<Record<string, SubcircuitDef>>(() =>
    loadLibrarySubcircuits(),
  );
  const [history, setHistory] = useState<CircuitDocument[]>([]);
  const [future, setFuture] = useState<CircuitDocument[]>([]);
  const [selectedCompIds, setSelectedCompIds] = useState<Set<string>>(new Set());
  const [selectedWireIds, setSelectedWireIds] = useState<Set<string>>(new Set());
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [toolMode, setToolMode] = useState<'select' | 'pan'>('select');
  const [subNotice, setSubNotice] = useState<string | null>(null);

  const [isRunning, setIsRunning] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);
  const [simMode, setSimMode] = useState<SimulationMode>('ideal');
  const [raceVariance, setRaceVariance] = useState(false);
  const [stageMode, setStageMode] = useState(false);
  const [stagedInputs, setStagedInputs] = useState<Record<string, StagedInputChange>>({});
  const [pinnedWires, setPinnedWires] = useState<Array<{ wireId: string; label: string }>>([]);
  const [timingTraces, setTimingTraces] = useState<Record<string, SignalTransition[]>>({});
  const [timingHazards, setTimingHazards] = useState<DetectedHazard[]>([]);
  const [timingTimeNs, setTimingTimeNs] = useState(0);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [search, setSearch] = useState('');
  const [showWaveforms, setShowWaveforms] = useState(false);
  const [truthTableResult, setTruthTableResult] = useState<TruthTableResult | null>(null);
  const [hcInfoType, setHcInfoType] = useState<Hc74Type | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [symbolStyle, setSymbolStyle] = useState<SymbolStyle>('block');
  const [waveformHistory, setWaveformHistory] = useState<Record<string, Array<0 | 1 | 'X' | 'Z'>>>({});
  const [openCategories, setOpenCategories] = useState<Set<ComponentCategory>>(
    () =>
      new Set<ComponentCategory>([
        'Sources',
        'Gates',
        '74HC Gates',
        '74HC Sequential',
        'Outputs',
      ]),
  );
  const mode: CircuitMode = doc.mode ?? 'standard';
  const activeCategories = mode === '74hc' ? HC74_CATEGORIES : STANDARD_CATEGORIES;
  const activeNav = navStack.length > 0 ? navStack[navStack.length - 1] : null;
  const activeSubDef = activeNav ? doc.subcircuits?.[activeNav.subcircuitId] : undefined;
  const isLiveInstanceView =
    navStack.length > 0 && navStack.every((f) => Boolean(f.instanceId));

  // The document currently shown & edited on the canvas (Main or active Subcircuit)
  const activeDoc = useMemo<CircuitDocument>(() => {
    if (!activeSubDef) return doc;
    return {
      version: doc.version,
      name: activeSubDef.name,
      mode: activeSubDef.mode,
      components: activeSubDef.components,
      wires: activeSubDef.wires,
      subcircuits: doc.subcircuits,
    };
  }, [doc, activeSubDef]);

  const showNotice = useCallback((msg: string) => {
    setSubNotice(msg);
    window.setTimeout(() => {
      setSubNotice((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  const handleSwitchMode = (nextMode: CircuitMode) => {
    if (nextMode === mode) return;
    if (
      doc.components.length > 0 ||
      doc.wires.length > 0 ||
      Object.keys(doc.subcircuits ?? {}).length > 0
    ) {
      const ok = window.confirm(
        `Switch to ${nextMode === '74hc' ? '74HC' : 'Standard'} mode? This will start a fresh blank canvas so Standard and 74HC parts stay separated.`,
      );
      if (!ok) return;
    }
    engineRef.current.reset();
    standaloneEngineRef.current.reset();
    setDoc(createBlankCircuit(nextMode));
    setNavStack([]);
    setHistory([]);
    setFuture([]);
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
    setWaveformHistory({});
    setPinnedWires([]);
    setStagedInputs({});
    timingTracesRef.current = {};
    timingHazardsRef.current = [];
    setTimingTraces({});
    setTimingHazards([]);
    setTimingTimeNs(0);
    setCamera({ x: 0, y: 0, zoom: 1 });
  };
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });

  const toggleCategory = (cat: ComponentCategory) => {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const engineRef = useRef(new SimulationEngine());
  const standaloneEngineRef = useRef(new SimulationEngine());
  const clockPhaseRef = useRef<Map<string, number>>(new Map());
  const clipboardRef = useRef<ClipboardData | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const activeDocRef = useRef(activeDoc);
  activeDocRef.current = activeDoc;
  const navStackRef = useRef(navStack);
  navStackRef.current = navStack;
  const simModeRef = useRef(simMode);
  simModeRef.current = simMode;
  const raceVarianceRef = useRef(raceVariance);
  raceVarianceRef.current = raceVariance;
  const stageModeRef = useRef(stageMode);
  stageModeRef.current = stageMode;
  const pinnedWiresRef = useRef(pinnedWires);
  pinnedWiresRef.current = pinnedWires;
  const timingTracesRef = useRef(timingTraces);
  const timingHazardsRef = useRef(timingHazards);

  const [snapshot, setSnapshot] = useState<NetSnapshot>(() =>
    engineRef.current.settle(doc),
  );

  const recordTimingSettle = useCallback(
    (result: TimingSettleResult, targetDoc: CircuitDocument) => {
      const specs = getWaveformChannelSpecs(targetDoc);
      const pinned = pinnedWiresRef.current;
      const prevTraces = timingTracesRef.current;
      const nextTraces: Record<string, SignalTransition[]> = {};
      const addedHazards: DetectedHazard[] = [];

      for (const spec of specs) {
        const pk = pinKey(spec.compId, spec.pinId);
        const currVal = result.snapshot.pinValues[pk] ?? 'Z';
        const prevTrace = prevTraces[spec.key];
        const winTrs = result.pinTransitions[pk] ?? [];

        if (!prevTrace || prevTrace.length === 0) {
          nextTraces[spec.key] =
            result.startTimeNs === 0 && winTrs.length > 0
              ? winTrs
              : [{ timeNs: result.endTimeNs, value: currVal }];
        } else {
          const prevVal = prevTrace[prevTrace.length - 1].value;
          nextTraces[spec.key] = appendTransitions(prevTrace, winTrs);
          if (result.startTimeNs > 0 && winTrs.length >= 2) {
            addedHazards.push(...detectHazardsInWindow(spec.key, prevVal, winTrs));
          }
        }
      }

      for (const pw of pinned) {
        const chKey = `wire:${pw.wireId}`;
        const currVal = result.snapshot.wireValues[pw.wireId] ?? 'Z';
        const prevTrace = prevTraces[chKey];
        const winTrs = result.wireTransitions[pw.wireId] ?? [];

        if (!prevTrace || prevTrace.length === 0) {
          nextTraces[chKey] =
            result.startTimeNs === 0 && winTrs.length > 0
              ? winTrs
              : [{ timeNs: result.endTimeNs, value: currVal }];
        } else {
          const prevVal = prevTrace[prevTrace.length - 1].value;
          nextTraces[chKey] = appendTransitions(prevTrace, winTrs);
          if (result.startTimeNs > 0 && winTrs.length >= 2) {
            addedHazards.push(...detectHazardsInWindow(chKey, prevVal, winTrs));
          }
        }
      }

      timingTracesRef.current = nextTraces;
      setTimingTraces(nextTraces);
      setTimingTimeNs(result.endTimeNs);

      if (addedHazards.length > 0) {
        const merged = [...timingHazardsRef.current, ...addedHazards].slice(-50);
        timingHazardsRef.current = merged;
        setTimingHazards(merged);
      }
    },
    [],
  );

  const computeDisplayedSnapshot = useCallback(
    (
      rootDoc: CircuitDocument,
      stack: NavFrame[],
      options?: { initialBaseline?: boolean },
    ): NetSnapshot => {
      if (simModeRef.current === 'timing') {
        const timingOpts = {
          raceVariance: raceVarianceRef.current,
          initialBaseline: options?.initialBaseline,
        };
        if (stack.length === 0) {
          const res = engineRef.current.settleTiming(rootDoc, timingOpts);
          recordTimingSettle(res, rootDoc);
          return res.snapshot;
        }
        const allLive = stack.every((f) => Boolean(f.instanceId));
        if (allLive) {
          const res = engineRef.current.settleTiming(rootDoc, timingOpts);
          const path = stack.map((f) => f.instanceId!);
          const childSnap = engineRef.current.getChildSnapshotByPath(path);
          return childSnap ?? res.snapshot;
        }
        const activeId = stack[stack.length - 1].subcircuitId;
        const sub = rootDoc.subcircuits?.[activeId];
        if (!sub) {
          const res = engineRef.current.settleTiming(rootDoc, timingOpts);
          recordTimingSettle(res, rootDoc);
          return res.snapshot;
        }
        const subDoc: CircuitDocument = {
          version: 1,
          name: sub.name,
          mode: sub.mode,
          components: sub.components,
          wires: sub.wires,
          subcircuits: rootDoc.subcircuits,
        };
        const res = standaloneEngineRef.current.settleTiming(subDoc, timingOpts);
        recordTimingSettle(res, subDoc);
        return res.snapshot;
      }

      const mainSnap = engineRef.current.settle(rootDoc);
      if (stack.length === 0) return mainSnap;
      const allLive = stack.every((f) => Boolean(f.instanceId));
      if (allLive) {
        const path = stack.map((f) => f.instanceId!);
        const childSnap = engineRef.current.getChildSnapshotByPath(path);
        if (childSnap) return childSnap;
      }
      const activeId = stack[stack.length - 1].subcircuitId;
      const sub = rootDoc.subcircuits?.[activeId];
      if (!sub) return mainSnap;
      return standaloneEngineRef.current.settle({
        version: 1,
        name: sub.name,
        mode: sub.mode,
        components: sub.components,
        wires: sub.wires,
        subcircuits: rootDoc.subcircuits,
      });
    },
    [recordTimingSettle],
  );

  const handleSwitchSimMode = (nextMode: SimulationMode) => {
    if (nextMode === simMode) return;
    simModeRef.current = nextMode;
    setSimMode(nextMode);
    setStagedInputs({});
    if (nextMode === 'ideal') {
      setStageMode(false);
      setWaveformHistory({});
      setSnapshot(computeDisplayedSnapshot(docRef.current, navStackRef.current));
    } else {
      engineRef.current.resetTimingClock();
      standaloneEngineRef.current.resetTimingClock();
      timingTracesRef.current = {};
      timingHazardsRef.current = [];
      setTimingTraces({});
      setTimingHazards([]);
      setTimingTimeNs(0);
      setShowWaveforms(true);
      setSnapshot(
        computeDisplayedSnapshot(docRef.current, navStackRef.current, {
          initialBaseline: true,
        }),
      );
    }
  };

  // Re-settle whenever the document or navigation stack changes
  useEffect(() => {
    setSnapshot(computeDisplayedSnapshot(doc, navStack));
  }, [doc, navStack, computeDisplayedSnapshot]);

  // If the active subcircuit gets deleted (e.g. via Undo), pop back cleanly
  useEffect(() => {
    if (navStack.length === 0) return;
    const valid = navStack.every((f) => Boolean(doc.subcircuits?.[f.subcircuitId]));
    if (!valid) {
      setNavStack((prev) => prev.filter((f) => Boolean(doc.subcircuits?.[f.subcircuitId])));
      setSelectedCompIds(new Set());
      setSelectedWireIds(new Set());
    }
  }, [doc.subcircuits, navStack]);

  // Autosave active workspace to localStorage (debounced)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveAutosavedWorkspace(doc);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [doc]);

  // Reset waveform channel buffer & pinned wires when switching between Main and subcircuit scopes
  const navScopeKey = navStack.map((f) => `${f.subcircuitId}:${f.instanceId ?? 's'}`).join('/');
  useEffect(() => {
    setWaveformHistory({});
    setPinnedWires([]);
    setStagedInputs({});
    timingTracesRef.current = {};
    timingHazardsRef.current = [];
    setTimingTraces({});
    setTimingHazards([]);
    setTimingTimeNs(0);
    engineRef.current.resetTimingClock();
    standaloneEngineRef.current.resetTimingClock();
  }, [navScopeKey]);

  // Prune pinned wires if a wire is deleted from the active scope
  useEffect(() => {
    setPinnedWires((prev) => {
      if (prev.length === 0) return prev;
      const wireIds = new Set(activeDoc.wires.map((w) => w.id));
      const kept = prev.filter((pw) => wireIds.has(pw.wireId));
      return kept.length === prev.length ? prev : kept;
    });
  }, [activeDoc.wires]);

  // Record Ideal-mode waveform samples when snapshot advances (capped at 64 samples per channel)
  useEffect(() => {
    if (!showWaveforms || simMode !== 'ideal') return;
    const specs = getWaveformChannelSpecs(activeDocRef.current);
    const pinned = pinnedWiresRef.current;
    if (specs.length === 0 && pinned.length === 0) return;

    setWaveformHistory((prev) => {
      const next: Record<string, Array<0 | 1 | 'X' | 'Z'>> = {};
      for (const spec of specs) {
        const val = snapshot.pinValues[pinKey(spec.compId, spec.pinId)] ?? 'Z';
        const arr = prev[spec.key] ? [...prev[spec.key], val] : [val];
        next[spec.key] = arr.length > 64 ? arr.slice(arr.length - 64) : arr;
      }
      for (const pw of pinned) {
        const key = `wire:${pw.wireId}`;
        const val = snapshot.wireValues[pw.wireId] ?? 'Z';
        const arr = prev[key] ? [...prev[key], val] : [val];
        next[key] = arr.length > 64 ? arr.slice(arr.length - 64) : arr;
      }
      return next;
    });
  }, [snapshot, showWaveforms, simMode]);

  // Independent per-clock frequency scheduler (supports nested subcircuit & standalone clocks)
  useEffect(() => {
    if (!isRunning) return;
    const TICK_MS = 25;
    let lastTime = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(200, now - lastTime) * simSpeed;
      lastTime = now;

      const stack = navStackRef.current;
      const standalone = stack.length > 0 && !stack.every((f) => Boolean(f.instanceId));
      const targetEngine = standalone ? standaloneEngineRef.current : engineRef.current;
      const targetDoc = standalone ? activeDocRef.current : docRef.current;
      const phasePrefix = standalone ? 'standalone:' : 'main:';

      const clocks = targetEngine.collectClocks(targetDoc);
      if (clocks.length === 0) return;

      const toToggle = new Set<string>();
      for (const clk of clocks) {
        const halfPeriodMs = 500 / clk.frequency;
        const phaseKey = `${phasePrefix}${clk.pathKey}`;
        const elapsed = (clockPhaseRef.current.get(phaseKey) ?? 0) + dt;
        if (elapsed >= halfPeriodMs) {
          clockPhaseRef.current.set(phaseKey, elapsed % halfPeriodMs);
          toToggle.add(clk.pathKey);
        } else {
          clockPhaseRef.current.set(phaseKey, elapsed);
        }
      }

      if (toToggle.size > 0) {
        targetEngine.toggleClocksByPath(targetDoc, toToggle);
        setSnapshot(computeDisplayedSnapshot(docRef.current, stack));
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [isRunning, simSpeed, computeDisplayedSnapshot]);

  const commitDoc = useCallback((updater: (draft: CircuitDocument) => void) => {
    setDoc((prev) => {
      setHistory((h) => [...h.slice(-49), cloneDoc(prev)]);
      setFuture([]);
      const next = cloneDoc(prev);
      updater(next);
      return next;
    });
  }, []);

  /** Mutates the active canvas scope (Main or currently open Subcircuit) with Undo history */
  const commitActive = useCallback(
    (updater: (scope: { components: ComponentInstance[]; wires: Wire[] }, root: CircuitDocument) => void) => {
      commitDoc((draft) => {
        const scope = getTargetScope(draft, navStackRef.current);
        if (scope) {
          updater(scope, draft);
          if (navStackRef.current.length > 0) {
            syncSubcircuitInstanceWires(draft);
          }
        }
      });
    },
    [commitDoc],
  );

  /** Live-mutates the active canvas scope without pushing an Undo frame (for dragging) */
  const updateActiveLive = useCallback(
    (updater: (scope: { components: ComponentInstance[]; wires: Wire[] }, root: CircuitDocument) => void) => {
      setDoc((prev) => {
        const next = cloneDoc(prev);
        const scope = getTargetScope(next, navStackRef.current);
        if (scope) {
          updater(scope, next);
          if (navStackRef.current.length > 0) {
            syncSubcircuitInstanceWires(next);
          }
        }
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [cloneDoc(docRef.current), ...f.slice(0, 49)]);
      setDoc(previous);
      return h.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-49), cloneDoc(docRef.current)]);
      setDoc(next);
      return f.slice(1);
    });
  }, []);

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompIds.size === 0 && selectedWireIds.size === 0) return;
    commitActive((scope) => {
      scope.components = scope.components.filter((c) => !selectedCompIds.has(c.id));
      scope.wires = scope.wires.filter((w) => {
        if (selectedWireIds.has(w.id)) return false;
        if (w.start.componentId && selectedCompIds.has(w.start.componentId)) return false;
        if (w.end.componentId && selectedCompIds.has(w.end.componentId)) return false;
        return true;
      });
    });
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
  }, [selectedCompIds, selectedWireIds, commitActive]);

  const handleRotateSelected = useCallback(() => {
    if (selectedCompIds.size === 0) return;
    commitActive((scope, root) => {
      for (const comp of scope.components) {
        if (!selectedCompIds.has(comp.id)) continue;
        comp.rotation = ((comp.rotation + 90) % 360) as Rotation;
      }
      // Keep attached wire endpoints pinned & orthogonal to rotated pins
      const compMap = new Map(scope.components.map((c) => [c.id, c]));
      for (const wire of scope.wires) {
        if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
          const c = compMap.get(wire.start.componentId);
          const p = c && getComponentPins(c, root.subcircuits).find((x) => x.id === wire.start.pinId);
          if (c && p && selectedCompIds.has(c.id) && wire.points.length > 0) {
            wire.points = updateWireEndpointOrthogonal(
              wire.points,
              true,
              getPinWorldPosition(c, p, root.subcircuits),
              getPinWorldSide(c, p),
            );
          }
        }
        if (wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
          const c = compMap.get(wire.end.componentId);
          const p = c && getComponentPins(c, root.subcircuits).find((x) => x.id === wire.end.pinId);
          if (c && p && selectedCompIds.has(c.id) && wire.points.length > 0) {
            wire.points = updateWireEndpointOrthogonal(
              wire.points,
              false,
              getPinWorldPosition(c, p, root.subcircuits),
              getPinWorldSide(c, p),
            );
          }
        }
      }
    });
  }, [selectedCompIds, commitActive]);

  const handleCopy = useCallback(() => {
    const data = copySelection(activeDocRef.current, selectedCompIds, selectedWireIds);
    if (data) clipboardRef.current = data;
  }, [selectedCompIds, selectedWireIds]);

  const handlePaste = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip) return;
    // Prevent pasting SUB_IN/SUB_OUT onto Main canvas or pasting a cyclic subcircuit
    const activeSubId = navStackRef.current[navStackRef.current.length - 1]?.subcircuitId;
    const filteredComps = clip.components.filter((c) => {
      if (!activeSubId && (c.type === 'SUB_IN' || c.type === 'SUB_OUT')) return false;
      if (
        activeSubId &&
        c.type === 'SUBCIRCUIT' &&
        c.props.subcircuitId &&
        wouldCreateCycle(docRef.current.subcircuits, activeSubId, c.props.subcircuitId)
      ) {
        return false;
      }
      return true;
    });
    if (filteredComps.length === 0) return;
    const allowedIds = new Set(filteredComps.map((c) => c.id));
    const filteredWires = clip.wires.filter(
      (w) =>
        (!w.start.componentId || allowedIds.has(w.start.componentId)) &&
        (!w.end.componentId || allowedIds.has(w.end.componentId)),
    );
    const pasted = pasteClipboard(
      { components: filteredComps, wires: filteredWires },
      { x: 40, y: 40 },
      nextCompId,
      nextWireId,
    );
    commitActive((scope) => {
      scope.components.push(...pasted.components);
      scope.wires.push(...pasted.wires);
    });
    setSelectedCompIds(new Set(pasted.components.map((c) => c.id)));
    setSelectedWireIds(new Set(pasted.wires.map((w) => w.id)));
    // Shift clipboard slightly so repeated Ctrl+V cascades neatly
    clipboardRef.current = {
      components: pasted.components.map((c) => structuredClone(c)),
      wires: pasted.wires.map((w) => structuredClone(w)),
    };
  }, [commitActive]);

  const handleDuplicate = useCallback(() => {
    const data = copySelection(activeDocRef.current, selectedCompIds, selectedWireIds);
    if (!data) return;
    const pasted = pasteClipboard(data, { x: 40, y: 40 }, nextCompId, nextWireId);
    commitActive((scope) => {
      scope.components.push(...pasted.components);
      scope.wires.push(...pasted.wires);
    });
    setSelectedCompIds(new Set(pasted.components.map((c) => c.id)));
    setSelectedWireIds(new Set(pasted.wires.map((w) => w.id)));
  }, [selectedCompIds, selectedWireIds, commitActive]);

  const handleSelectAll = useCallback(() => {
    setSelectedCompIds(new Set(activeDocRef.current.components.map((c) => c.id)));
    setSelectedWireIds(new Set(activeDocRef.current.wires.map((w) => w.id)));
  }, []);

  const handleFitToView = useCallback(() => {
    const bounds = computeCircuitBounds(activeDocRef.current);
    if (!bounds) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const vw = Math.max(300, window.innerWidth - 454);
    const vh = Math.max(200, window.innerHeight - 72);
    const pad = 80;
    const bw = Math.max(80, bounds.maxX - bounds.minX);
    const bh = Math.max(80, bounds.maxY - bounds.minY);
    const zoom = Math.max(
      0.35,
      Math.min(1.6, Math.min((vw - pad * 2) / bw, (vh - pad * 2) / bh)),
    );
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    setCamera({
      x: vw / 2 - cx * zoom,
      y: vh / 2 - cy * zoom,
      zoom,
    });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        mod &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopy();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        handlePaste();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicate();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
      } else if (e.key.toLowerCase() === 'r' && !mod) {
        handleRotateSelected();
      } else if (e.key.toLowerCase() === 'f' && !mod) {
        handleFitToView();
      } else if (e.key.toLowerCase() === 'h' && !mod) {
        setToolMode('pan');
      } else if (e.key.toLowerCase() === 'v' && !mod) {
        setToolMode('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteSelected,
    handleUndo,
    handleRedo,
    handleCopy,
    handlePaste,
    handleDuplicate,
    handleSelectAll,
    handleRotateSelected,
    handleFitToView,
  ]);

  const handleAddComponent = (type: ComponentType, worldPos?: Point) => {
    const def = COMPONENT_DEFS[type];
    let x = worldPos ? worldPos.x : Math.round((240 - camera.x) / camera.zoom / 20) * 20;
    let y = worldPos ? worldPos.y : Math.round((200 - camera.y) / camera.zoom / 20) * 20;

    // Avoid stacking click-added components invisibly at the exact same spot
    if (!worldPos) {
      let attempts = 0;
      while (
        attempts < 20 &&
        activeDocRef.current.components.some((c) => c.x === x && c.y === y)
      ) {
        x += 20;
        y += 20;
        attempts++;
      }
    }

    const comp: ComponentInstance = {
      id: nextCompId(type),
      type,
      x,
      y,
      rotation: 0,
      props: structuredClone(def.defaultProps),
    };
    commitActive((scope) => {
      scope.components.push(comp);
    });
    setSelectedCompIds(new Set([comp.id]));
    setSelectedWireIds(new Set());
  };

  const handleNewSubcircuit = () => {
    const existingCount = Object.keys(docRef.current.subcircuits ?? {}).length;
    const subId = `sub_${Date.now().toString(36)}_${compCounter++}`;
    const name = `IC ${existingCount + 1}`;
    const shortName = `IC${existingCount + 1}`;
    const inId = nextCompId('SUB_IN');
    const outId = nextCompId('SUB_OUT');
    const newSub: SubcircuitDef = {
      id: subId,
      name,
      shortName,
      mode,
      description: 'Custom reusable subcircuit.',
      components: [
        { id: inId, type: 'SUB_IN', x: 80, y: 160, rotation: 0, props: { label: 'A', value: 0 } },
        { id: outId, type: 'SUB_OUT', x: 380, y: 160, rotation: 0, props: { label: 'Q' } },
      ],
      wires: [],
    };
    commitDoc((draft) => {
      if (!draft.subcircuits) draft.subcircuits = {};
      draft.subcircuits[subId] = newSub;
    });
    setNavStack((prev) => [...prev, { subcircuitId: subId }]);
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
    setCamera({ x: 0, y: 0, zoom: 1 });
    showNotice(`Created subcircuit "${name}"`);
  };

  const handleOpenSubcircuit = (subcircuitId: string, instanceId?: string) => {
    // If opening from global library, copy into project first
    if (!docRef.current.subcircuits?.[subcircuitId]) {
      const libSub = librarySubs[subcircuitId];
      if (!libSub) return;
      const closure = collectSubcircuitClosure(librarySubs, subcircuitId);
      commitDoc((draft) => {
        if (!draft.subcircuits) draft.subcircuits = {};
        for (const [id, def] of Object.entries(closure)) {
          if (!draft.subcircuits[id]) draft.subcircuits[id] = def;
        }
      });
    }
    setNavStack((prev) => {
      if (instanceId) return [...prev, { subcircuitId, instanceId }];
      return [{ subcircuitId }];
    });
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
    setCamera({ x: 0, y: 0, zoom: 1 });
  };

  const handleAddSubcircuitInstance = (subcircuitId: string, worldPos?: Point) => {
    const activeSubId = navStackRef.current[navStackRef.current.length - 1]?.subcircuitId;
    const mergedLookup: Record<string, SubcircuitDef> = {
      ...librarySubs,
      ...(docRef.current.subcircuits ?? {}),
    };
    if (activeSubId && wouldCreateCycle(mergedLookup, activeSubId, subcircuitId)) {
      showNotice('Cannot place subcircuit inside itself (would create a cycle).');
      return;
    }

    const def = mergedLookup[subcircuitId];
    if (!def) return;

    let x = worldPos ? worldPos.x : Math.round((240 - camera.x) / camera.zoom / 20) * 20;
    let y = worldPos ? worldPos.y : Math.round((200 - camera.y) / camera.zoom / 20) * 20;
    if (!worldPos) {
      let attempts = 0;
      while (
        attempts < 20 &&
        activeDocRef.current.components.some((c) => c.x === x && c.y === y)
      ) {
        x += 20;
        y += 20;
        attempts++;
      }
    }

    const comp: ComponentInstance = {
      id: nextCompId('SUBCIRCUIT'),
      type: 'SUBCIRCUIT',
      x,
      y,
      rotation: 0,
      props: { subcircuitId },
    };

    const closure = collectSubcircuitClosure(mergedLookup, subcircuitId);
    commitDoc((draft) => {
      if (!draft.subcircuits) draft.subcircuits = {};
      for (const [id, subDef] of Object.entries(closure)) {
        if (!draft.subcircuits[id]) {
          draft.subcircuits[id] = subDef;
        }
      }
      const scope = getTargetScope(draft, navStackRef.current);
      if (scope) scope.components.push(comp);
    });
    setSelectedCompIds(new Set([comp.id]));
    setSelectedWireIds(new Set());
  };

  const handleSaveSubcircuitToLibrary = (subcircuitId: string) => {
    const sub = docRef.current.subcircuits?.[subcircuitId];
    if (!sub) return;
    const nextLib = saveSubcircuitToLibrary(sub, docRef.current.subcircuits);
    setLibrarySubs(nextLib);
    showNotice(`Saved "${sub.name}" to global IC library`);
  };

  const handleDeleteSubcircuit = (subcircuitId: string) => {
    const sub = docRef.current.subcircuits?.[subcircuitId];
    if (!sub) return;
    const usages = countSubcircuitUsages(docRef.current, subcircuitId);
    const msg =
      usages > 0
        ? `Delete "${sub.name}" from this project? It is currently used ${usages} time${usages === 1 ? '' : 's'} and those instances (and attached wires) will be removed.`
        : `Delete "${sub.name}" from this project?`;
    if (!window.confirm(msg)) return;
    commitDoc((draft) => {
      removeSubcircuitFromDoc(draft, subcircuitId);
    });
    setNavStack((prev) => prev.filter((f) => f.subcircuitId !== subcircuitId));
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
    showNotice(`Deleted "${sub.name}" from project`);
  };

  const handleDeleteLibrarySubcircuit = (subcircuitId: string) => {
    const sub = librarySubs[subcircuitId];
    if (!sub) return;
    if (!window.confirm(`Remove "${sub.name}" from your global browser IC library?`)) return;
    const nextLib = deleteSubcircuitFromLibrary(subcircuitId);
    setLibrarySubs(nextLib);
    showNotice(`Removed "${sub.name}" from global library`);
  };

  const handleDoubleClickComponent = useCallback(
    (comp: ComponentInstance) => {
      if (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId) {
        handleOpenSubcircuit(comp.props.subcircuitId, comp.id);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [librarySubs],
  );

  const handleMoveComponents = useCallback(
    (positions: Record<string, Point>, commitHistory: boolean) => {
      const apply = (
        scope: { components: ComponentInstance[]; wires: Wire[] },
        root: CircuitDocument,
      ) => {
        const compMap = new Map<string, ComponentInstance>();
        const deltas = new Map<string, Point>();
        for (const comp of scope.components) {
          const p = positions[comp.id];
          if (p) {
            deltas.set(comp.id, { x: p.x - comp.x, y: p.y - comp.y });
            comp.x = p.x;
            comp.y = p.y;
          }
          compMap.set(comp.id, comp);
        }
        // Keep wire endpoints attached & strictly orthogonal when blocks move
        for (const wire of scope.wires) {
          const startMoved =
            wire.start.kind === 'pin' && wire.start.componentId
              ? deltas.get(wire.start.componentId)
              : undefined;
          const endMoved =
            wire.end.kind === 'pin' && wire.end.componentId
              ? deltas.get(wire.end.componentId)
              : undefined;

          // If both endpoints moved together by the exact same delta, translate the whole wire rigidly
          if (
            startMoved &&
            endMoved &&
            startMoved.x === endMoved.x &&
            startMoved.y === endMoved.y
          ) {
            wire.points = simplifyPolyline(
              wire.points.map((pt) => ({
                x: pt.x + startMoved.x,
                y: pt.y + startMoved.y,
              })),
            );
            continue;
          }

          if (startMoved && wire.start.componentId && wire.start.pinId) {
            const c = compMap.get(wire.start.componentId);
            const pin =
              c && getComponentPins(c, root.subcircuits).find((x) => x.id === wire.start.pinId);
            if (c && pin) {
              const newPos = getPinWorldPosition(c, pin, root.subcircuits);
              wire.points = updateWireEndpointOrthogonal(
                wire.points,
                true,
                newPos,
                getPinWorldSide(c, pin),
              );
            }
          }
          if (endMoved && wire.end.componentId && wire.end.pinId) {
            const c = compMap.get(wire.end.componentId);
            const pin =
              c && getComponentPins(c, root.subcircuits).find((x) => x.id === wire.end.pinId);
            if (c && pin) {
              const newPos = getPinWorldPosition(c, pin, root.subcircuits);
              wire.points = updateWireEndpointOrthogonal(
                wire.points,
                false,
                newPos,
                getPinWorldSide(c, pin),
              );
            }
          }
        }
      };

      if (commitHistory) {
        commitActive(apply);
      } else {
        updateActiveLive(apply);
      }
    },
    [commitActive, updateActiveLive],
  );

  const handleToggleSwitch = useCallback(
    (id: string) => {
      if (simModeRef.current === 'timing' && stageModeRef.current) {
        const comp = activeDocRef.current.components.find((c) => c.id === id);
        if (!comp || (comp.type !== 'SWITCH' && comp.type !== 'BUTTON')) return;
        const committed: 0 | 1 = comp.props.value === 1 ? 1 : 0;
        setStagedInputs((prev) => {
          const currVal: 0 | 1 = prev[id]?.value ?? committed;
          const nextVal: 0 | 1 = currVal === 1 ? 0 : 1;
          const next = { ...prev };
          if (nextVal === committed) delete next[id];
          else next[id] = { value: nextVal };
          return next;
        });
        return;
      }
      updateActiveLive((scope) => {
        const comp = scope.components.find((c) => c.id === id);
        if (comp && comp.type === 'SWITCH') {
          comp.props.value = comp.props.value === 1 ? 0 : 1;
        }
      });
    },
    [updateActiveLive],
  );

  const handleToggleSubIn = useCallback(
    (id: string) => {
      // Only allow manual toggling when testing standalone (not live instance view)
      if (navStackRef.current.length > 0 && navStackRef.current.every((f) => Boolean(f.instanceId))) {
        showNotice('Live instance view: toggle inputs in the parent circuit.');
        return;
      }
      if (simModeRef.current === 'timing' && stageModeRef.current) {
        const comp = activeDocRef.current.components.find((c) => c.id === id);
        if (!comp || comp.type !== 'SUB_IN') return;
        const committed: 0 | 1 = comp.props.value === 1 ? 1 : 0;
        setStagedInputs((prev) => {
          const currVal: 0 | 1 = prev[id]?.value ?? committed;
          const nextVal: 0 | 1 = currVal === 1 ? 0 : 1;
          const next = { ...prev };
          if (nextVal === committed) delete next[id];
          else next[id] = { value: nextVal };
          return next;
        });
        return;
      }
      updateActiveLive((scope) => {
        const comp = scope.components.find((c) => c.id === id);
        if (comp && comp.type === 'SUB_IN') {
          comp.props.value = comp.props.value === 1 ? 0 : 1;
        }
      });
    },
    [updateActiveLive, showNotice],
  );

  const handleToggleDipBit = useCallback(
    (id: string, bitIndex: number) => {
      if (simModeRef.current === 'timing' && stageModeRef.current) {
        const comp = activeDocRef.current.components.find((c) => c.id === id);
        if (!comp || (comp.type !== 'DIP_SW_4' && comp.type !== 'DIP_SW_8')) return;
        const count = comp.type === 'DIP_SW_4' ? 4 : 8;
        const committedBits: Array<0 | 1> = Array.from({ length: count }, (_, i) =>
          comp.props.bits?.[i] === 1 ? 1 : 0,
        );
        setStagedInputs((prev) => {
          const baseBits = prev[id]?.bits ? [...prev[id].bits!] : [...committedBits];
          baseBits[bitIndex] = baseBits[bitIndex] === 1 ? 0 : 1;
          const differs = baseBits.some((b, i) => b !== committedBits[i]);
          const next = { ...prev };
          if (!differs) delete next[id];
          else next[id] = { bits: baseBits };
          return next;
        });
        return;
      }
      updateActiveLive((scope) => {
        const comp = scope.components.find((c) => c.id === id);
        if (comp && (comp.type === 'DIP_SW_4' || comp.type === 'DIP_SW_8')) {
          const count = comp.type === 'DIP_SW_4' ? 4 : 8;
          const bits = comp.props.bits
            ? [...comp.props.bits]
            : Array.from({ length: count }, () => 0 as 0 | 1);
          bits[bitIndex] = bits[bitIndex] === 1 ? 0 : 1;
          comp.props.bits = bits;
        }
      });
    },
    [updateActiveLive],
  );

  const stagedCount = useMemo(() => {
    let count = 0;
    for (const [compId, change] of Object.entries(stagedInputs)) {
      const comp = activeDoc.components.find((c) => c.id === compId);
      if (!comp) continue;
      if (change.value !== undefined) {
        const committed = comp.props.value === 1 ? 1 : 0;
        if (change.value !== committed) count++;
      } else if (change.bits) {
        for (let i = 0; i < change.bits.length; i++) {
          const committed = comp.props.bits?.[i] === 1 ? 1 : 0;
          if (change.bits[i] !== committed) count++;
        }
      }
    }
    return count;
  }, [stagedInputs, activeDoc.components]);

  const handleApplyStaged = useCallback(() => {
    if (Object.keys(stagedInputs).length === 0) return;
    const batch = stagedInputs;
    setStagedInputs({});
    updateActiveLive((scope) => {
      for (const [compId, change] of Object.entries(batch)) {
        const comp = scope.components.find((c) => c.id === compId);
        if (!comp) continue;
        if (change.value !== undefined) {
          comp.props.value = change.value;
        }
        if (change.bits) {
          comp.props.bits = [...change.bits];
        }
      }
    });
  }, [stagedInputs, updateActiveLive]);

  // Press Enter to apply staged inputs simultaneously in Timing mode
  useEffect(() => {
    if (simMode !== 'timing' || stagedCount === 0) return;
    const onEnter = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleApplyStaged();
      }
    };
    window.addEventListener('keydown', onEnter);
    return () => window.removeEventListener('keydown', onEnter);
  }, [simMode, stagedCount, handleApplyStaged]);

  const handleSetButton = useCallback(
    (id: string, value: 0 | 1) => {
      updateActiveLive((scope) => {
        const comp = scope.components.find((c) => c.id === id);
        if (comp && comp.type === 'BUTTON') {
          comp.props.value = value;
        }
      });
    },
    [updateActiveLive],
  );

  const handleAddWire = useCallback(
    (wire: Wire) => {
      commitActive((scope) => {
        scope.wires.push(wire);
      });
    },
    [commitActive],
  );

  const handleUpdateWirePoints = useCallback(
    (wireId: string, points: Point[], commitHistory: boolean) => {
      const apply = (scope: { components: ComponentInstance[]; wires: Wire[] }) => {
        const w = scope.wires.find((x) => x.id === wireId);
        if (w) w.points = points;
      };
      if (commitHistory) commitActive(apply);
      else updateActiveLive(apply);
    },
    [commitActive, updateActiveLive],
  );

  const handleStep = () => {
    const standalone = navStack.length > 0 && !isLiveInstanceView;
    const targetEngine = standalone ? standaloneEngineRef.current : engineRef.current;
    const targetDoc = standalone ? activeDoc : doc;
    const phasePrefix = standalone ? 'standalone:' : 'main:';

    const clocks = targetEngine.collectClocks(targetDoc);
    if (clocks.length === 0) return;

    // Advance time to the next clock edge so multi-frequency clocks step cleanly in binary order
    let minRemaining = Infinity;
    for (const clk of clocks) {
      const halfPeriodMs = 500 / clk.frequency;
      const elapsed = clockPhaseRef.current.get(`${phasePrefix}${clk.pathKey}`) ?? 0;
      const rem = halfPeriodMs - elapsed;
      if (rem < minRemaining) minRemaining = rem;
    }
    const toToggle = new Set<string>();
    for (const clk of clocks) {
      const halfPeriodMs = 500 / clk.frequency;
      const phaseKey = `${phasePrefix}${clk.pathKey}`;
      const elapsed = (clockPhaseRef.current.get(phaseKey) ?? 0) + minRemaining;
      if (elapsed >= halfPeriodMs - 0.5) {
        clockPhaseRef.current.set(phaseKey, Math.max(0, elapsed - halfPeriodMs));
        toToggle.add(clk.pathKey);
      } else {
        clockPhaseRef.current.set(phaseKey, elapsed);
      }
    }
    targetEngine.toggleClocksByPath(targetDoc, toToggle);
    setSnapshot(computeDisplayedSnapshot(doc, navStack));
  };

  const handleResetSim = () => {
    clockPhaseRef.current.clear();
    engineRef.current.reset();
    standaloneEngineRef.current.reset();
    setStagedInputs({});
    setWaveformHistory({});
    timingTracesRef.current = {};
    timingHazardsRef.current = [];
    setTimingTraces({});
    setTimingHazards([]);
    setTimingTimeNs(0);
    setSnapshot(computeDisplayedSnapshot(doc, navStack, { initialBaseline: true }));
  };

  const handleClearWaveforms = () => {
    if (simMode === 'timing') {
      engineRef.current.resetTimingClock();
      standaloneEngineRef.current.resetTimingClock();
      timingTracesRef.current = {};
      timingHazardsRef.current = [];
      setTimingTraces({});
      setTimingHazards([]);
      setTimingTimeNs(0);
      setSnapshot(computeDisplayedSnapshot(doc, navStack, { initialBaseline: true }));
    } else {
      setWaveformHistory({});
    }
  };

  const handleTogglePinWire = useCallback(
    (wireId: string) => {
      setPinnedWires((prev) => {
        const exists = prev.some((pw) => pw.wireId === wireId);
        if (exists) {
          return prev.filter((pw) => pw.wireId !== wireId);
        }
        const label = `Net ${prev.length + 1}`;
        // Seed initial trace value if currently in Timing mode
        if (simModeRef.current === 'timing') {
          const chKey = `wire:${wireId}`;
          const val = snapshot.wireValues[wireId] ?? 'Z';
          const nextTraces = {
            ...timingTracesRef.current,
            [chKey]: [{ timeNs: timingTimeNs, value: val }],
          };
          timingTracesRef.current = nextTraces;
          setTimingTraces(nextTraces);
        }
        return [...prev, { wireId, label }];
      });
      setShowWaveforms(true);
    },
    [snapshot.wireValues, timingTimeNs],
  );

  const handleUnpinWire = useCallback((wireId: string) => {
    setPinnedWires((prev) => prev.filter((pw) => pw.wireId !== wireId));
  }, []);

  const handleRenamePinnedWire = useCallback((wireId: string, label: string) => {
    setPinnedWires((prev) =>
      prev.map((pw) => (pw.wireId === wireId ? { ...pw, label } : pw)),
    );
  }, []);

  const pinnedWireIds = useMemo(
    () => new Set(pinnedWires.map((pw) => pw.wireId)),
    [pinnedWires],
  );

  const handleAutoRouteWire = useCallback(
    (wire: Wire) => {
      if (wire.points.length < 2) return;
      const start = wire.points[0];
      const end = wire.points[wire.points.length - 1];
      const routed = autoRouteAroundComponents(activeDocRef.current, start, end);
      commitActive((scope) => {
        const w = scope.wires.find((x) => x.id === wire.id);
        if (w) w.points = routed;
      });
    },
    [commitActive],
  );

  const handleOpenTruthTable = () => {
    setTruthTableResult(generateTruthTable(activeDoc));
  };

  const handleApplyTruthTableRow = (assignments: Record<string, 0 | 1>) => {
    if (isLiveInstanceView) {
      showNotice('Live instance view: open subcircuit standalone or toggle inputs in the parent circuit.');
      return;
    }
    updateActiveLive((scope) => {
      for (const comp of scope.components) {
        if (comp.id in assignments) {
          comp.props.value = assignments[comp.id];
        }
      }
    });
  };

  const waveformChannels = useMemo<WaveformChannel[]>(() => {
    const pinChannels: WaveformChannel[] = getWaveformChannelSpecs(activeDoc).map((spec) => ({
      id: spec.key,
      label: spec.label,
      sourceKind: 'pin',
      samples: waveformHistory[spec.key] ?? [],
      transitions: timingTraces[spec.key] ?? [],
    }));
    const wireChannels: WaveformChannel[] = pinnedWires.map((pw) => {
      const key = `wire:${pw.wireId}`;
      return {
        id: key,
        label: pw.label.trim() || 'Net',
        sourceKind: 'wire',
        wireId: pw.wireId,
        samples: waveformHistory[key] ?? [],
        transitions: timingTraces[key] ?? [],
      };
    });
    return [...pinChannels, ...wireChannels];
  }, [activeDoc, waveformHistory, timingTraces, pinnedWires]);

  const handleExport = () => {
    const safeName = (doc.name.trim() || 'untitled-circuit')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'circuit';
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed: unknown = JSON.parse(text);
        const result = validateCircuitDocument(parsed);
        if (!result.ok) {
          showNotice(`Import failed: ${result.error}`);
          return;
        }
        clockPhaseRef.current.clear();
        engineRef.current.reset();
        standaloneEngineRef.current.reset();
        setWaveformHistory({});
        setPinnedWires([]);
        setStagedInputs({});
        timingTracesRef.current = {};
        timingHazardsRef.current = [];
        setTimingTraces({});
        setTimingHazards([]);
        setTimingTimeNs(0);
        setSelectedCompIds(new Set());
        setSelectedWireIds(new Set());
        setNavStack([]);
        commitDoc((draft) => {
          draft.version = result.doc.version;
          draft.name = result.doc.name;
          draft.mode = result.doc.mode;
          draft.components = result.doc.components;
          draft.wires = result.doc.wires;
          draft.subcircuits = result.doc.subcircuits ?? {};
        });
        showNotice(`Imported "${result.doc.name}"`);
      } catch {
        showNotice('Import failed: file is not valid JSON.');
      }
    };
    input.click();
  };

  const selectedComp = useMemo(() => {
    if (selectedCompIds.size !== 1) return null;
    const id = Array.from(selectedCompIds)[0];
    return activeDoc.components.find((c) => c.id === id) ?? null;
  }, [activeDoc.components, selectedCompIds]);

  const selectedWire = useMemo(() => {
    if (selectedCompIds.size > 0 || selectedWireIds.size !== 1) return null;
    const id = Array.from(selectedWireIds)[0];
    return activeDoc.wires.find((w) => w.id === id) ?? null;
  }, [activeDoc.wires, selectedCompIds, selectedWireIds]);

  const isEditingSubcircuit = Boolean(activeSubDef);

  const filteredComponents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return COMPONENT_LIST.filter((def) => {
      if (def.type === 'SUBCIRCUIT') return false; // Rendered in dedicated Subcircuits section
      if ((def.type === 'SUB_IN' || def.type === 'SUB_OUT') && !isEditingSubcircuit) {
        return false;
      }
      const lib = def.library ?? 'standard';
      const inMode = lib === 'shared' || lib === mode;
      if (!inMode) return false;
      return (
        !q ||
        def.name.toLowerCase().includes(q) ||
        def.shortName.toLowerCase().includes(q) ||
        def.category.toLowerCase().includes(q)
      );
    });
  }, [search, mode, isEditingSubcircuit]);

  const paletteSubcircuits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const projectSubs = doc.subcircuits ?? {};
    const combined: Array<{ sub: SubcircuitDef; source: 'project' | 'library' }> = [];
    for (const sub of Object.values(projectSubs)) {
      if (sub.mode !== mode) continue;
      if (
        q &&
        !sub.name.toLowerCase().includes(q) &&
        !(sub.shortName ?? '').toLowerCase().includes(q)
      ) {
        continue;
      }
      combined.push({ sub, source: 'project' });
    }
    for (const sub of Object.values(librarySubs)) {
      if (projectSubs[sub.id]) continue; // Project copy takes precedence
      if (sub.mode !== mode) continue;
      if (
        q &&
        !sub.name.toLowerCase().includes(q) &&
        !(sub.shortName ?? '').toLowerCase().includes(q)
      ) {
        continue;
      }
      combined.push({ sub, source: 'library' });
    }
    return combined.sort((a, b) => a.sub.name.localeCompare(b.sub.name));
  }, [doc.subcircuits, librarySubs, mode, search]);

  return (
    <div className="app-shell">
      {/* Clean 2-Row CAD Toolbar (no horizontal scrolling) */}
      <header className="toolbar">
        <div className="toolbar-row toolbar-row-top">
          <div className="toolbar-brand">
            <Zap size={17} className="brand-icon" />
            <span className="brand-title">DLLS</span>
            <input
              type="text"
              className="doc-name-input"
              value={doc.name}
              onChange={(e) => {
                const nextName = e.target.value;
                setDoc((prev) => ({ ...prev, name: nextName }));
              }}
              title="Circuit name (used when exporting JSON)"
              aria-label="Circuit name"
            />
            <div className="mode-toggle" role="group" aria-label="Component Library Mode">
              <button
                className={`mode-btn ${mode === 'standard' ? 'active' : ''}`}
                onClick={() => handleSwitchMode('standard')}
                title="Standard logic blocks (active-high)"
              >
                Std
              </button>
              <button
                className={`mode-btn ${mode === '74hc' ? 'active hc' : ''}`}
                onClick={() => handleSwitchMode('74hc')}
                title="74HC series DIP chips (authentic pinouts, auto-powered VCC/GND)"
              >
                74HC
              </button>
            </div>
            <div className="mode-toggle" role="group" aria-label="Simulation Timing Mode">
              <button
                className={`mode-btn ${simMode === 'ideal' ? 'active' : ''}`}
                onClick={() => handleSwitchSimMode('ideal')}
                title="Ideal zero-delay logic simulation (0 ns)"
              >
                Ideal
              </button>
              <button
                className={`mode-btn ${simMode === 'timing' ? 'active timing' : ''}`}
                onClick={() => handleSwitchSimMode('timing')}
                title="Nanosecond propagation delay simulation with static-hazard & race detection"
              >
                Timing
              </button>
            </div>
          </div>

          <div className="toolbar-group toolbar-group-end">
            {mode === '74hc' && (
              <button
                className="tb-btn"
                onClick={() => setHcInfoType('HC00')}
                title="Open 74HC Datasheet & Pinout Reference"
              >
                <BookOpen size={15} />
                <span>74HC Guide</span>
              </button>
            )}
            <button
              className="tb-btn"
              onClick={handleOpenTruthTable}
              title="Generate Truth Table"
            >
              <Table2 size={15} />
              <span>Truth Table</span>
            </button>
            <button
              className={`tb-btn ${showWaveforms ? 'active' : ''}`}
              onClick={() => setShowWaveforms((w) => !w)}
              title="Toggle Timing Diagram / Waveforms"
            >
              <Activity size={15} />
              <span>Waveforms</span>
            </button>
            <button className="tb-btn" onClick={handleImport} title="Import Circuit JSON">
              <Upload size={15} />
              <span>Import</span>
            </button>
            <button className="tb-btn" onClick={handleExport} title="Export Circuit JSON">
              <Download size={15} />
              <span>JSON</span>
            </button>
            <button
              className="tb-btn"
              onClick={() => setShowExportModal(true)}
              title="Export print-ready Lab Report SVG / PNG schematic & Parts List (BOM)"
            >
              <Printer size={15} />
              <span>Lab Export</span>
            </button>
          </div>
        </div>

        <div className="toolbar-row toolbar-row-bottom">
          <div className="toolbar-group">
            <button
              className={`tb-btn ${toolMode === 'select' ? 'active' : ''}`}
              onClick={() => setToolMode('select')}
              title="Select / Wire Tool (V)"
            >
              <MousePointer2 size={15} />
            </button>
            <button
              className={`tb-btn ${toolMode === 'pan' ? 'active' : ''}`}
              onClick={() => setToolMode('pan')}
              title="Pan Tool (H) — drag anywhere to move canvas"
            >
              <Hand size={15} />
            </button>
          </div>

          <div className="toolbar-group">
            <button
              className={`tb-btn ${isRunning ? 'active-green' : ''}`}
              onClick={() => setIsRunning((r) => !r)}
              title={isRunning ? 'Pause Simulation' : 'Run Simulation'}
            >
              {isRunning ? <Pause size={15} /> : <Play size={15} />}
              <span>{isRunning ? 'Run' : 'Paused'}</span>
            </button>
            <button className="tb-btn" onClick={handleStep} title="Step Clock">
              <StepForward size={15} />
            </button>
            <button className="tb-btn" onClick={handleResetSim} title="Reset Simulation State">
              <RotateCcw size={15} />
            </button>
            <label className="hz-control" title="Global Simulation Speed Multiplier">
              <span>{simSpeed}×</span>
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.5}
                value={simSpeed}
                onChange={(e) => setSimSpeed(Number(e.target.value))}
              />
            </label>
          </div>

          {simMode === 'timing' && (
            <div className="toolbar-group timing-controls-group">
              <button
                className={`tb-btn ${raceVariance ? 'active-amber' : ''}`}
                onClick={() => setRaceVariance((v) => !v)}
                title="Race Variance: add small random per-gate delay jitter so symmetric latches resolve non-deterministically (Lab 5b)"
              >
                <Shuffle size={14} />
                <span>Variance</span>
              </button>
              <button
                className={`tb-btn ${stageMode ? 'active-amber' : ''}`}
                onClick={() => {
                  setStageMode((s) => {
                    if (s) setStagedInputs({});
                    return !s;
                  });
                }}
                title="Stage & Apply: queue multiple switch/DIP/button clicks without settling, then Apply simultaneously at the same nanosecond"
              >
                <Layers size={14} />
                <span>Stage</span>
              </button>
              {(stageMode || stagedCount > 0) && (
                <>
                  <button
                    className={`tb-btn ${stagedCount > 0 ? 'apply-ready' : ''}`}
                    onClick={handleApplyStaged}
                    disabled={stagedCount === 0}
                    title="Apply all staged inputs simultaneously at the exact same nanosecond"
                  >
                    <Check size={14} />
                    <span>Apply{stagedCount > 0 ? ` (${stagedCount})` : ''}</span>
                  </button>
                  {stagedCount > 0 && (
                    <button
                      className="tb-btn"
                      onClick={() => setStagedInputs({})}
                      title="Discard staged input changes"
                    >
                      <X size={13} />
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <div className="toolbar-group">
            <button
              className="tb-btn"
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={15} />
            </button>
            <button
              className="tb-btn"
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (Ctrl+Y)"
            >
              <Redo2 size={15} />
            </button>
            <button
              className="tb-btn"
              onClick={handleDuplicate}
              disabled={selectedCompIds.size === 0}
              title="Duplicate Selected (Ctrl+D)"
            >
              <Copy size={15} />
            </button>
            <button
              className="tb-btn"
              onClick={handleRotateSelected}
              disabled={selectedCompIds.size === 0}
              title="Rotate Selected (R)"
            >
              <RotateCw size={15} />
            </button>
            <button
              className="tb-btn danger"
              onClick={handleDeleteSelected}
              disabled={selectedCompIds.size === 0 && selectedWireIds.size === 0}
              title="Delete Selected (Del)"
            >
              <Trash2 size={15} />
            </button>
          </div>

          <div className="toolbar-group toolbar-group-end">
            {mode === 'standard' && (
              <button
                className={`tb-btn ${symbolStyle === 'iec' ? 'active' : ''}`}
                onClick={() => setSymbolStyle((s) => (s === 'iec' ? 'block' : 'iec'))}
                title="Toggle IEC 60617 rectangular gate & flip-flop symbols (&, ≥1, =1, 1, bubbles)"
              >
                <span>IEC 60617</span>
              </button>
            )}
            <button
              className={`tb-btn ${snapToGrid ? 'active' : ''}`}
              onClick={() => setSnapToGrid((s) => !s)}
              title="Toggle Snap to Grid"
            >
              <Magnet size={15} />
            </button>
            <button
              className={`tb-btn ${showGrid ? 'active' : ''}`}
              onClick={() => setShowGrid((g) => !g)}
              title="Toggle Grid Dots"
            >
              <Grid size={15} />
            </button>
            <button
              className="tb-btn"
              onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.35, c.zoom / 1.15) }))}
              title="Zoom Out"
            >
              <ZoomOut size={15} />
            </button>
            <span className="zoom-readout">{Math.round(camera.zoom * 100)}%</span>
            <button
              className="tb-btn"
              onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(2.5, c.zoom * 1.15) }))}
              title="Zoom In"
            >
              <ZoomIn size={15} />
            </button>
            <button
              className="tb-btn"
              onClick={handleFitToView}
              title="Fit Circuit to View (F)"
            >
              <Maximize2 size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="workspace">
        {/* Left Component Palette */}
        <aside className="palette">
          <div className="palette-search">
            <Search size={14} className="search-icon" />
            <input
              type="text"
              placeholder="Search blocks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="palette-scroll">
            {/* Custom Subcircuits Section (strict per-mode) */}
            <div className="palette-section subcircuit-section">
              <div className="subcircuit-header">
                <span className="palette-accordion-left">
                  <Boxes size={13} />
                  <span>Subcircuits</span>
                </span>
                <button
                  className="sub-new-btn"
                  onClick={handleNewSubcircuit}
                  title="Create a new reusable subcircuit IC"
                >
                  <Plus size={12} />
                  <span>New</span>
                </button>
              </div>
              {paletteSubcircuits.length === 0 ? (
                <div className="subcircuit-empty">
                  No {mode === '74hc' ? '74HC' : 'Std'} subcircuits yet.
                </div>
              ) : (
                <div className="subcircuit-list">
                  {paletteSubcircuits.map(({ sub, source }) => {
                    const activeSubId = activeNav?.subcircuitId;
                    const mergedLookup = {
                      ...librarySubs,
                      ...(doc.subcircuits ?? {}),
                    };
                    const createsCycle = activeSubId
                      ? wouldCreateCycle(mergedLookup, activeSubId, sub.id)
                      : false;
                    const isSavedInLib = Boolean(librarySubs[sub.id]);
                    return (
                      <div
                        key={sub.id}
                        className={`subcircuit-row ${createsCycle ? 'disabled' : ''}`}
                      >
                        <button
                          className="subcircuit-place-btn"
                          draggable={!createsCycle}
                          disabled={createsCycle}
                          onDragStart={(e) => {
                            if (createsCycle) {
                              e.preventDefault();
                              return;
                            }
                            e.dataTransfer.setData('application/logicgrid-subcircuit', sub.id);
                          }}
                          onClick={() => handleAddSubcircuitInstance(sub.id)}
                          title={
                            createsCycle
                              ? 'Cannot place inside itself (would create a cycle)'
                              : `Place "${sub.name}" (click or drag)`
                          }
                        >
                          <span className="subcircuit-chip">{getSubcircuitShortName(sub)}</span>
                          <span className="subcircuit-name">{sub.name}</span>
                          {source === 'library' && (
                            <span className="subcircuit-badge lib" title="From global browser library">
                              LIB
                            </span>
                          )}
                        </button>
                        <div className="subcircuit-actions">
                          <button
                            className="sub-icon-btn"
                            onClick={() => handleOpenSubcircuit(sub.id)}
                            title={source === 'library' ? 'Import & edit subcircuit' : 'Edit subcircuit'}
                          >
                            <Pencil size={12} />
                          </button>
                          {source === 'project' && (
                            <button
                              className={`sub-icon-btn ${isSavedInLib ? 'saved' : ''}`}
                              onClick={() => handleSaveSubcircuitToLibrary(sub.id)}
                              title="Save to global browser IC library"
                            >
                              <Bookmark size={12} />
                            </button>
                          )}
                          <button
                            className="sub-icon-btn danger"
                            onClick={() =>
                              source === 'project'
                                ? handleDeleteSubcircuit(sub.id)
                                : handleDeleteLibrarySubcircuit(sub.id)
                            }
                            title={
                              source === 'project'
                                ? 'Delete subcircuit from project'
                                : 'Remove from global library'
                            }
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {activeCategories.map((category) => {
              const items = filteredComponents.filter((c) => c.category === category);
              if (items.length === 0) return null;
              const isOpen = search.trim().length > 0 || openCategories.has(category);
              return (
                <div key={category} className="palette-section">
                  <button
                    className="palette-accordion-btn"
                    onClick={() => toggleCategory(category)}
                    aria-expanded={isOpen}
                  >
                    <span className="palette-accordion-left">
                      {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <span>{category}</span>
                    </span>
                    <span className="palette-count">{items.length}</span>
                  </button>
                  {isOpen && (
                    <div className="palette-grid">
                      {items.map((def) => (
                        <div key={def.type} className="palette-item-wrap">
                          <button
                            className="palette-item"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('application/logicgrid-component', def.type);
                            }}
                            onClick={() => handleAddComponent(def.type)}
                            title={`${def.description} (click or drag)`}
                          >
                            <span className="palette-chip">{def.shortName}</span>
                            <span className="palette-name">{def.name}</span>
                          </button>
                          {def.library === '74hc' && (
                            <button
                              className="palette-info-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHcInfoType(def.type as Hc74Type);
                              }}
                              title={`View ${def.shortName} pinout & datasheet`}
                              aria-label={`View ${def.shortName} datasheet`}
                            >
                              <Info size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="palette-footer">
            {mode === 'standard' && (
              <button
                className="secondary-btn"
                onClick={() => {
                  engineRef.current.reset();
                  standaloneEngineRef.current.reset();
                  setStagedInputs({});
                  setPinnedWires([]);
                  setWaveformHistory({});
                  timingTracesRef.current = {};
                  timingHazardsRef.current = [];
                  setTimingTraces({});
                  setTimingHazards([]);
                  setTimingTimeNs(0);
                  commitDoc((draft) => {
                    const demo = createStarterCircuit();
                    draft.name = demo.name;
                    draft.mode = 'standard';
                    draft.components = demo.components;
                    draft.wires = demo.wires;
                  });
                }}
              >
                Load Starter Demo
              </button>
            )}
            <button
              className="secondary-btn subtle"
              onClick={() => {
                engineRef.current.resetTimingClock();
                standaloneEngineRef.current.resetTimingClock();
                setStagedInputs({});
                setPinnedWires([]);
                setWaveformHistory({});
                timingTracesRef.current = {};
                timingHazardsRef.current = [];
                setTimingTraces({});
                setTimingHazards([]);
                setTimingTimeNs(0);
                commitActive((scope) => {
                  scope.components = [];
                  scope.wires = [];
                });
              }}
            >
              Clear Canvas
            </button>
          </div>
        </aside>

        {/* Canvas Viewport */}
        <main className="canvas-wrapper">
          {(navStack.length > 0 || subNotice) && (
            <div className="breadcrumb-bar">
              <div className="breadcrumb-trail">
                <button
                  className={`crumb-btn ${navStack.length === 0 ? 'current' : ''}`}
                  onClick={() => {
                    setNavStack([]);
                    setSelectedCompIds(new Set());
                    setSelectedWireIds(new Set());
                  }}
                >
                  Main
                </button>
                {navStack.map((frame, idx) => {
                  const sub = doc.subcircuits?.[frame.subcircuitId];
                  const isLast = idx === navStack.length - 1;
                  return (
                    <span key={`${frame.subcircuitId}_${idx}`} className="crumb-segment">
                      <span className="crumb-sep">›</span>
                      <button
                        className={`crumb-btn ${isLast ? 'current' : ''}`}
                        onClick={() => {
                          setNavStack((prev) => prev.slice(0, idx + 1));
                          setSelectedCompIds(new Set());
                          setSelectedWireIds(new Set());
                        }}
                      >
                        {sub?.name ?? frame.subcircuitId}
                      </button>
                    </span>
                  );
                })}
                {activeSubDef && (
                  <span className={`crumb-mode-badge ${isLiveInstanceView ? 'live' : 'standalone'}`}>
                    {isLiveInstanceView ? 'Live instance' : 'Standalone test'}
                  </span>
                )}
              </div>
              <div className="breadcrumb-right">
                {subNotice && <span className="sub-notice">{subNotice}</span>}
                {activeSubDef && (
                  <>
                    <input
                      type="text"
                      className="crumb-name-input"
                      value={activeSubDef.name}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setDoc((prev) => {
                          const next = cloneDoc(prev);
                          const s = next.subcircuits?.[activeSubDef.id];
                          if (s) {
                            s.name = nextName;
                            syncSubcircuitInstanceWires(next);
                          }
                          return next;
                        });
                      }}
                      title="Subcircuit name"
                      aria-label="Subcircuit name"
                    />
                    <button
                      className="tb-btn"
                      onClick={() => handleSaveSubcircuitToLibrary(activeSubDef.id)}
                      title="Save this subcircuit to the global browser IC library"
                    >
                      <Bookmark size={13} />
                      <span>Save to Library</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          <div className="canvas-stage">
            <CircuitCanvas
              doc={activeDoc}
              snapshot={snapshot}
              camera={camera}
              onCameraChange={setCamera}
              selectedComponentIds={selectedCompIds}
              selectedWireIds={selectedWireIds}
              onSelect={(c, w) => {
                setSelectedCompIds(c);
                setSelectedWireIds(w);
              }}
              snapToGrid={snapToGrid}
              showGrid={showGrid}
              onMoveComponents={handleMoveComponents}
              onToggleSwitch={handleToggleSwitch}
              onToggleDipBit={handleToggleDipBit}
              onToggleSubIn={handleToggleSubIn}
              onDoubleClickComponent={handleDoubleClickComponent}
              onSetButton={handleSetButton}
              onAddWire={handleAddWire}
              onUpdateWirePoints={handleUpdateWirePoints}
              onDropComponent={handleAddComponent}
              onDropSubcircuit={handleAddSubcircuitInstance}
              onCursorMove={setCursorWorld}
              toolMode={toolMode}
              stageMode={simMode === 'timing' && stageMode}
              stagedInputs={stagedInputs}
              pinnedWireIds={pinnedWireIds}
              symbolStyle={symbolStyle}
            />
          </div>
          {showWaveforms && (
            <WaveformDrawer
              simMode={simMode}
              channels={waveformChannels}
              currentTimeNs={timingTimeNs}
              hazards={timingHazards}
              onUnpinWire={handleUnpinWire}
              onClear={handleClearWaveforms}
              onClose={() => setShowWaveforms(false)}
            />
          )}
        </main>

        {/* Right Properties Inspector */}
        <aside className="inspector">
          <div className="inspector-header">Inspector</div>
          {selectedComp ? (
            <div className="inspector-body">
              <div className="inspector-title">
                {selectedComp.type === 'SUBCIRCUIT' && selectedComp.props.subcircuitId
                  ? doc.subcircuits?.[selectedComp.props.subcircuitId]?.name ?? 'Subcircuit'
                  : COMPONENT_DEFS[selectedComp.type].name}
              </div>
              <div className="inspector-desc">
                {selectedComp.type === 'SUBCIRCUIT' && selectedComp.props.subcircuitId
                  ? doc.subcircuits?.[selectedComp.props.subcircuitId]?.description ??
                    'Custom reusable subcircuit block. Double-click to open and edit.'
                  : COMPONENT_DEFS[selectedComp.type].description}
              </div>

              {selectedComp.type === 'SUBCIRCUIT' && selectedComp.props.subcircuitId && (() => {
                const subDef = doc.subcircuits?.[selectedComp.props.subcircuitId];
                return (
                  <>
                    <div className="sub-inspector-actions">
                      <button
                        className="secondary-btn"
                        onClick={() =>
                          handleOpenSubcircuit(selectedComp.props.subcircuitId!, selectedComp.id)
                        }
                      >
                        <span className="btn-inline">
                          <Pencil size={13} />
                          Open / Edit Subcircuit
                        </span>
                      </button>
                      <button
                        className="secondary-btn subtle"
                        onClick={() =>
                          handleSaveSubcircuitToLibrary(selectedComp.props.subcircuitId!)
                        }
                      >
                        <span className="btn-inline">
                          <Bookmark size={13} />
                          Save to Library
                        </span>
                      </button>
                    </div>
                    {subDef && (
                      <>
                        <div className="prop-field">
                          <label>Chip Code (Short Name)</label>
                          <input
                            type="text"
                            maxLength={8}
                            value={subDef.shortName ?? ''}
                            placeholder={getSubcircuitShortName(subDef)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDoc((prev) => {
                                const next = cloneDoc(prev);
                                const s = next.subcircuits?.[subDef.id];
                                if (s) {
                                  s.shortName = val;
                                  syncSubcircuitInstanceWires(next);
                                }
                                return next;
                              });
                            }}
                          />
                        </div>
                        <div className="prop-field">
                          <label>Description</label>
                          <input
                            type="text"
                            value={subDef.description ?? ''}
                            placeholder="Optional IC description"
                            onChange={(e) => {
                              const val = e.target.value;
                              setDoc((prev) => {
                                const next = cloneDoc(prev);
                                const s = next.subcircuits?.[subDef.id];
                                if (s) s.description = val;
                                return next;
                              });
                            }}
                          />
                        </div>
                      </>
                    )}
                  </>
                );
              })()}

              {COMPONENT_DEFS[selectedComp.type].library === '74hc' && (
                <button
                  className="secondary-btn"
                  onClick={() => setHcInfoType(selectedComp.type as Hc74Type)}
                >
                  <span className="btn-inline">
                    <BookOpen size={13} />
                    Pinout &amp; Datasheet
                  </span>
                </button>
              )}

              <div className="prop-field">
                <label>Label</label>
                <input
                  type="text"
                  value={selectedComp.props.label ?? ''}
                  placeholder="Optional label"
                  onChange={(e) => {
                    const val = e.target.value;
                    updateActiveLive((scope) => {
                      const c = scope.components.find((x) => x.id === selectedComp.id);
                      if (c) c.props.label = val;
                    });
                  }}
                />
              </div>

              {selectedComp.type === 'SUB_IN' && !isLiveInstanceView && (
                <div className="prop-field">
                  <label>Standalone Test Value</label>
                  <button
                    className={`freq-pill ${selectedComp.props.value === 1 ? 'active' : ''}`}
                    onClick={() => handleToggleSubIn(selectedComp.id)}
                  >
                    {selectedComp.props.value === 1 ? 'HIGH (1)' : 'LOW (0)'}
                  </button>
                </div>
              )}

              {COMPONENT_DEFS[selectedComp.type].configurableInputs && (
                <div className="prop-field">
                  <label>Inputs ({selectedComp.props.inputCount ?? 2})</label>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    value={selectedComp.props.inputCount ?? 2}
                    onChange={(e) => {
                      const count = Number(e.target.value);
                      commitActive((scope) => {
                        const c = scope.components.find((x) => x.id === selectedComp.id);
                        if (c) c.props.inputCount = count;
                      });
                    }}
                  />
                </div>
              )}

              {(selectedComp.type === 'DIP_SW_4' || selectedComp.type === 'DIP_SW_8') && (
                <div className="prop-field">
                  <label>Switches (click to toggle)</label>
                  <div className="dip-grid">
                    {Array.from(
                      { length: selectedComp.type === 'DIP_SW_4' ? 4 : 8 },
                      (_, i) => {
                        const isOn = selectedComp.props.bits?.[i] === 1;
                        return (
                          <button
                            key={i}
                            className={`freq-pill ${isOn ? 'active' : ''}`}
                            onClick={() => handleToggleDipBit(selectedComp.id, i)}
                          >
                            S{i}: {isOn ? '1' : '0'}
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>
              )}

              {selectedComp.type === 'CLOCK' && (
                <div className="prop-field">
                  <label>Frequency ({selectedComp.props.frequency ?? 1} Hz)</label>
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={selectedComp.props.frequency ?? 1}
                    onChange={(e) => {
                      const freq = Number(e.target.value);
                      clockPhaseRef.current.clear();
                      updateActiveLive((scope) => {
                        const c = scope.components.find((x) => x.id === selectedComp.id);
                        if (c) c.props.frequency = freq;
                      });
                    }}
                  />
                  <div className="freq-presets">
                    {[1, 2, 4, 8].map((f) => (
                      <button
                        key={f}
                        className={`freq-pill ${(selectedComp.props.frequency ?? 1) === f ? 'active' : ''}`}
                        onClick={() => {
                          clockPhaseRef.current.clear();
                          commitActive((scope) => {
                            const c = scope.components.find((x) => x.id === selectedComp.id);
                            if (c) c.props.frequency = f;
                          });
                        }}
                      >
                        {f} Hz
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(selectedComp.type === 'LED' ||
                selectedComp.type === 'SEVEN_SEG' ||
                selectedComp.type === 'SEVEN_SEG_2' ||
                selectedComp.type === 'SEVEN_SEG_4') && (
                <div className="prop-field">
                  <label>Display Color</label>
                  <div className="color-row">
                    {['#22c55e', '#38bdf8', '#f59e0b', '#ef4444', '#a855f7'].map((col) => (
                      <button
                        key={col}
                        className={`color-swatch ${
                          selectedComp.props.color === col ? 'active' : ''
                        }`}
                        style={{ backgroundColor: col }}
                        onClick={() => {
                          commitActive((scope) => {
                            const c = scope.components.find((x) => x.id === selectedComp.id);
                            if (c) c.props.color = col;
                          });
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="prop-field">
                <label>Rotation</label>
                <div className="prop-row">
                  <span>{selectedComp.rotation}°</span>
                  <button className="tb-btn" onClick={handleRotateSelected}>
                    <RotateCw size={13} />
                    <span>Rotate 90°</span>
                  </button>
                </div>
              </div>

              {isDelayConfigurable(selectedComp.type) && (
                <div className="prop-field">
                  <label className="prop-label-inline">
                    <Clock size={11} />
                    <span>Propagation Delay (ns)</span>
                  </label>
                  <div className="delay-input-row">
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={1}
                      value={selectedComp.props.delayNs ?? ''}
                      placeholder={`Default (${getDefaultDelayNs(selectedComp.type)} ns)`}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === '' ? undefined : Math.max(0, Math.min(500, Number(raw)));
                        if (parsed !== undefined && !Number.isFinite(parsed)) return;
                        updateActiveLive((scope) => {
                          const c = scope.components.find((x) => x.id === selectedComp.id);
                          if (c) c.props.delayNs = parsed;
                        });
                      }}
                    />
                    {selectedComp.props.delayNs !== undefined && (
                      <button
                        className="tb-btn"
                        onClick={() => {
                          updateActiveLive((scope) => {
                            const c = scope.components.find((x) => x.id === selectedComp.id);
                            if (c) delete c.props.delayNs;
                          });
                        }}
                        title="Reset to default datasheet delay"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <span className="prop-hint">
                    Typical: {getDefaultDelayNs(selectedComp.type)} ns{' '}
                    {simMode === 'timing' ? '(active)' : '(switch to Timing mode)'}
                  </span>
                </div>
              )}

              <div className="pin-readout">
                <div className="palette-heading">Live Pin States</div>
                {getComponentPins(selectedComp, doc.subcircuits).map((pin) => {
                  const val = snapshot.pinValues[pinKey(selectedComp.id, pin.id)] ?? 'Z';
                  const isNc = pin.implicit === 'nc';
                  return (
                    <div key={pin.id} className="pin-row">
                      <span className="pin-name">
                        {pin.pinNumber !== undefined && (
                          <span className="pin-num-badge">#{pin.pinNumber}</span>
                        )}
                        {pin.label}{' '}
                        <small>
                          ({pin.implicit === 'nc' ? 'nc' : pin.implicit ? 'power' : pin.direction})
                        </small>
                      </span>
                      <span
                        className="pin-badge"
                        style={{ color: isNc ? '#64748b' : LOGIC_COLORS[val] }}
                      >
                        {isNc ? 'NC' : String(val)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : selectedWire ? (
            <div className="inspector-body">
              <div className="inspector-title">Wire</div>
              {(() => {
                const val = snapshot.wireValues[selectedWire.id] ?? 'Z';
                const contention = snapshot.contentionWires.has(selectedWire.id);
                return (
                  <>
                    <div className="pin-row">
                      <span className="pin-name">Signal State</span>
                      <span className="pin-badge" style={{ color: LOGIC_COLORS[val] }}>
                        {String(val)}
                      </span>
                    </div>
                    <div className="pin-row">
                      <span className="pin-name">Segments</span>
                      <span>{Math.max(0, selectedWire.points.length - 1)}</span>
                    </div>
                    {contention && (
                      <div className="contention-banner">
                        <AlertTriangle size={14} />
                        <span>Multi-driver short detected! Two outputs are driving conflicting values onto this net.</span>
                      </div>
                    )}
                    {(() => {
                      const pinned = pinnedWires.find((pw) => pw.wireId === selectedWire.id);
                      return (
                        <>
                          <button
                            className={`secondary-btn ${pinned ? 'pinned-active' : ''}`}
                            onClick={() => handleTogglePinWire(selectedWire.id)}
                            title={
                              pinned
                                ? 'Remove this wire from the Timing Diagram'
                                : 'Probe this internal net directly in the Timing Diagram'
                            }
                          >
                            <span className="btn-inline">
                              {pinned ? <PinOff size={13} /> : <Pin size={13} />}
                              {pinned ? 'Unpin from Timing Diagram' : 'Pin to Timing Diagram'}
                            </span>
                          </button>
                          {pinned && (
                            <div className="prop-field">
                              <label>Probe Label</label>
                              <input
                                type="text"
                                value={pinned.label}
                                placeholder="Net name (e.g. S_n, P1)"
                                onChange={(e) =>
                                  handleRenamePinnedWire(selectedWire.id, e.target.value)
                                }
                              />
                            </div>
                          )}
                        </>
                      );
                    })()}
                    <button
                      className="secondary-btn"
                      onClick={() => handleAutoRouteWire(selectedWire)}
                      title="Re-route orthogonally around blocks"
                    >
                      <span className="btn-inline">
                        <Route size={13} />
                        Auto-Route Wire
                      </span>
                    </button>
                    <button
                      className="secondary-btn subtle"
                      onClick={handleDeleteSelected}
                    >
                      Delete Wire
                    </button>
                  </>
                );
              })()}
            </div>
          ) : selectedCompIds.size > 1 ? (
            <div className="inspector-body">
              <div className="inspector-title">{selectedCompIds.size} Blocks Selected</div>
              <div className="inspector-desc">
                Drag to move together, or use quick actions below.
              </div>
              <button className="secondary-btn" onClick={handleDuplicate}>
                Duplicate Selection (Ctrl+D)
              </button>
              <button className="secondary-btn" onClick={handleRotateSelected}>
                Rotate 90° (R)
              </button>
              <button className="secondary-btn subtle" onClick={handleDeleteSelected}>
                Delete Selection (Del)
              </button>
            </div>
          ) : activeSubDef ? (
            <div className="inspector-body">
              <div className="inspector-title">Subcircuit: {activeSubDef.name}</div>
              <div className="inspector-desc">
                Edit IC metadata below, or select a block/wire inside this subcircuit.
              </div>
              <div className="prop-field">
                <label>Name</label>
                <input
                  type="text"
                  value={activeSubDef.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDoc((prev) => {
                      const next = cloneDoc(prev);
                      const s = next.subcircuits?.[activeSubDef.id];
                      if (s) {
                        s.name = val;
                        syncSubcircuitInstanceWires(next);
                      }
                      return next;
                    });
                  }}
                />
              </div>
              <div className="prop-field">
                <label>Chip Code (Short Name)</label>
                <input
                  type="text"
                  maxLength={8}
                  value={activeSubDef.shortName ?? ''}
                  placeholder={getSubcircuitShortName(activeSubDef)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDoc((prev) => {
                      const next = cloneDoc(prev);
                      const s = next.subcircuits?.[activeSubDef.id];
                      if (s) {
                        s.shortName = val;
                        syncSubcircuitInstanceWires(next);
                      }
                      return next;
                    });
                  }}
                />
              </div>
              <div className="prop-field">
                <label>Description</label>
                <input
                  type="text"
                  value={activeSubDef.description ?? ''}
                  placeholder="Optional IC description"
                  onChange={(e) => {
                    const val = e.target.value;
                    setDoc((prev) => {
                      const next = cloneDoc(prev);
                      const s = next.subcircuits?.[activeSubDef.id];
                      if (s) s.description = val;
                      return next;
                    });
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="inspector-empty">
              <p>Select a component or wire to inspect its properties.</p>
              <div className="tips">
                <div><strong>Wire:</strong> Click pin → click pin</div>
                <div><strong>Waypoint:</strong> Click empty grid while wiring</div>
                <div><strong>Branch:</strong> Shift+Click a wire</div>
                <div><strong>Tidy Wire:</strong> Drag any wire segment</div>
                <div><strong>Copy/Paste:</strong> <code>Ctrl+C</code> / <code>Ctrl+V</code></div>
                <div><strong>Duplicate:</strong> <code>Ctrl+D</code></div>
                <div><strong>Fit View:</strong> <code>F</code></div>
                <div><strong>Pan:</strong> Hand tool (<code>H</code>) or Space+drag</div>
                <div><strong>Select/Wire:</strong> Pointer tool (<code>V</code>)</div>
                <div><strong>Rotate:</strong> Select + press <code>R</code></div>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Status Bar */}
      <footer className="statusbar">
        <div className="legend">
          <span className="legend-item">
            <i style={{ background: LOGIC_COLORS[1] }} /> 1 High
          </span>
          <span className="legend-item">
            <i style={{ background: LOGIC_COLORS[0] }} /> 0 Low
          </span>
          <span className="legend-item">
            <i style={{ background: LOGIC_COLORS.X }} /> X Unknown/Short
          </span>
          <span className="legend-item">
            <i style={{ background: LOGIC_COLORS.Z }} /> Z High-Z
          </span>
        </div>

        <div className="status-right">
          {snapshot.oscillating && (
            <span className="osc-warning">Oscillation detected</span>
          )}
          <span>{activeDoc.components.length} blocks</span>
          <span>{activeDoc.wires.length} wires</span>
          {simMode === 'timing' && (
            <span className="status-time-ns">{timingTimeNs} ns</span>
          )}
          <span>Tick {snapshot.tickCount}</span>
          <span>
            ({cursorWorld.x}, {cursorWorld.y})
          </span>
        </div>
      </footer>

      {truthTableResult && (
        <TruthTableModal
          result={truthTableResult}
          onClose={() => setTruthTableResult(null)}
          onApplyRow={handleApplyTruthTableRow}
        />
      )}

      {hcInfoType && (
        <Hc74InfoModal
          initialType={hcInfoType}
          onClose={() => setHcInfoType(null)}
          onPlaceChip={mode === '74hc' ? (type) => handleAddComponent(type) : undefined}
        />
      )}

      {showExportModal && (
        <ExportModal doc={activeDoc} onClose={() => setShowExportModal(false)} />
      )}
    </div>
  );
}

export default App;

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
} from 'lucide-react';
import type {
  CircuitDocument,
  CircuitMode,
  ComponentCategory,
  ComponentInstance,
  ComponentType,
  NetSnapshot,
  Point,
  Rotation,
  Wire,
} from './core/types';
import { LOGIC_COLORS, pinKey } from './core/types';
import { COMPONENT_DEFS, COMPONENT_LIST, getPinWorldPosition } from './core/components';
import { SimulationEngine } from './core/engine';
import { simplifyPolyline } from './core/geometry';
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
import type { Camera } from './canvas/renderer';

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
  };
}

export function App() {
  const [doc, setDoc] = useState<CircuitDocument>(() => createBlankCircuit());
  const [history, setHistory] = useState<CircuitDocument[]>([]);
  const [future, setFuture] = useState<CircuitDocument[]>([]);
  const [selectedCompIds, setSelectedCompIds] = useState<Set<string>>(new Set());
  const [selectedWireIds, setSelectedWireIds] = useState<Set<string>>(new Set());
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [toolMode, setToolMode] = useState<'select' | 'pan'>('select');

  const [isRunning, setIsRunning] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [search, setSearch] = useState('');
  const [showWaveforms, setShowWaveforms] = useState(false);
  const [truthTableResult, setTruthTableResult] = useState<TruthTableResult | null>(null);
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

  const handleSwitchMode = (nextMode: CircuitMode) => {
    if (nextMode === mode) return;
    if (doc.components.length > 0 || doc.wires.length > 0) {
      const ok = window.confirm(
        `Switch to ${nextMode === '74hc' ? '74HC' : 'Standard'} mode? This will start a fresh blank canvas so Standard and 74HC parts stay separated.`,
      );
      if (!ok) return;
    }
    engineRef.current.reset();
    setDoc(createBlankCircuit(nextMode));
    setHistory([]);
    setFuture([]);
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
    setWaveformHistory({});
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
  const clockPhaseRef = useRef<Map<string, number>>(new Map());
  const clipboardRef = useRef<ClipboardData | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  const [snapshot, setSnapshot] = useState<NetSnapshot>(() =>
    engineRef.current.settle(doc),
  );

  // Re-settle whenever the document changes
  useEffect(() => {
    setSnapshot(engineRef.current.settle(doc));
  }, [doc]);

  // Record waveform samples when snapshot advances (capped at 64 samples per channel)
  useEffect(() => {
    if (!showWaveforms) return;
    const tracked = docRef.current.components.filter(
      (c) =>
        c.type === 'CLOCK' ||
        c.type === 'SWITCH' ||
        c.type === 'LED' ||
        c.type === 'PROBE',
    );
    if (tracked.length === 0) return;

    setWaveformHistory((prev) => {
      const next: Record<string, Array<0 | 1 | 'X' | 'Z'>> = {};
      for (const comp of tracked) {
        const pinId = comp.type === 'LED' || comp.type === 'PROBE' ? 'in0' : 'out';
        const val = snapshot.pinValues[pinKey(comp.id, pinId)] ?? 'Z';
        const arr = prev[comp.id] ? [...prev[comp.id], val] : [val];
        next[comp.id] = arr.length > 64 ? arr.slice(arr.length - 64) : arr;
      }
      return next;
    });
  }, [snapshot, showWaveforms]);

  // Independent per-clock frequency scheduler (supports e.g. 1 Hz, 2 Hz, 4 Hz in lockstep)
  useEffect(() => {
    if (!isRunning) return;
    const TICK_MS = 25;
    let lastTime = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(200, now - lastTime) * simSpeed;
      lastTime = now;

      const clocks = docRef.current.components.filter((c) => c.type === 'CLOCK');
      if (clocks.length === 0) return;

      const toToggle: string[] = [];
      for (const clk of clocks) {
        const freq = Math.max(0.25, Math.min(16, clk.props.frequency ?? 1));
        const halfPeriodMs = 500 / freq;
        const elapsed = (clockPhaseRef.current.get(clk.id) ?? 0) + dt;
        if (elapsed >= halfPeriodMs) {
          clockPhaseRef.current.set(clk.id, elapsed % halfPeriodMs);
          toToggle.push(clk.id);
        } else {
          clockPhaseRef.current.set(clk.id, elapsed);
        }
      }

      if (toToggle.length > 0) {
        engineRef.current.toggleClocks(docRef.current, toToggle);
        setSnapshot(engineRef.current.settle(docRef.current));
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [isRunning, simSpeed]);

  const commitDoc = useCallback((updater: (draft: CircuitDocument) => void) => {
    setDoc((prev) => {
      setHistory((h) => [...h.slice(-49), cloneDoc(prev)]);
      setFuture([]);
      const next = cloneDoc(prev);
      updater(next);
      return next;
    });
  }, []);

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
    commitDoc((draft) => {
      draft.components = draft.components.filter((c) => !selectedCompIds.has(c.id));
      draft.wires = draft.wires.filter((w) => {
        if (selectedWireIds.has(w.id)) return false;
        if (w.start.componentId && selectedCompIds.has(w.start.componentId)) return false;
        if (w.end.componentId && selectedCompIds.has(w.end.componentId)) return false;
        return true;
      });
    });
    setSelectedCompIds(new Set());
    setSelectedWireIds(new Set());
  }, [selectedCompIds, selectedWireIds, commitDoc]);

  const handleRotateSelected = useCallback(() => {
    if (selectedCompIds.size === 0) return;
    commitDoc((draft) => {
      for (const comp of draft.components) {
        if (!selectedCompIds.has(comp.id)) continue;
        comp.rotation = ((comp.rotation + 90) % 360) as Rotation;
      }
      // Keep attached wire endpoints pinned to rotated pins
      const compMap = new Map(draft.components.map((c) => [c.id, c]));
      for (const wire of draft.wires) {
        if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
          const c = compMap.get(wire.start.componentId);
          const p = c && COMPONENT_DEFS[c.type].getPins(c.props).find((x) => x.id === wire.start.pinId);
          if (c && p && wire.points.length > 0) {
            wire.points[0] = getPinWorldPosition(c, p);
          }
        }
        if (wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
          const c = compMap.get(wire.end.componentId);
          const p = c && COMPONENT_DEFS[c.type].getPins(c.props).find((x) => x.id === wire.end.pinId);
          if (c && p && wire.points.length > 0) {
            wire.points[wire.points.length - 1] = getPinWorldPosition(c, p);
          }
        }
        wire.points = simplifyPolyline(wire.points);
      }
    });
  }, [selectedCompIds, commitDoc]);

  const handleCopy = useCallback(() => {
    const data = copySelection(docRef.current, selectedCompIds, selectedWireIds);
    if (data) clipboardRef.current = data;
  }, [selectedCompIds, selectedWireIds]);

  const handlePaste = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip) return;
    const pasted = pasteClipboard(clip, { x: 40, y: 40 }, nextCompId, nextWireId);
    commitDoc((draft) => {
      draft.components.push(...pasted.components);
      draft.wires.push(...pasted.wires);
    });
    setSelectedCompIds(new Set(pasted.components.map((c) => c.id)));
    setSelectedWireIds(new Set(pasted.wires.map((w) => w.id)));
    // Shift clipboard slightly so repeated Ctrl+V cascades neatly
    clipboardRef.current = {
      components: pasted.components.map((c) => structuredClone(c)),
      wires: pasted.wires.map((w) => structuredClone(w)),
    };
  }, [commitDoc]);

  const handleDuplicate = useCallback(() => {
    const data = copySelection(docRef.current, selectedCompIds, selectedWireIds);
    if (!data) return;
    const pasted = pasteClipboard(data, { x: 40, y: 40 }, nextCompId, nextWireId);
    commitDoc((draft) => {
      draft.components.push(...pasted.components);
      draft.wires.push(...pasted.wires);
    });
    setSelectedCompIds(new Set(pasted.components.map((c) => c.id)));
    setSelectedWireIds(new Set(pasted.wires.map((w) => w.id)));
  }, [selectedCompIds, selectedWireIds, commitDoc]);

  const handleSelectAll = useCallback(() => {
    setSelectedCompIds(new Set(docRef.current.components.map((c) => c.id)));
    setSelectedWireIds(new Set(docRef.current.wires.map((w) => w.id)));
  }, []);

  const handleFitToView = useCallback(() => {
    const bounds = computeCircuitBounds(docRef.current);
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
        docRef.current.components.some((c) => c.x === x && c.y === y)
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
    commitDoc((draft) => {
      draft.components.push(comp);
    });
    setSelectedCompIds(new Set([comp.id]));
    setSelectedWireIds(new Set());
  };

  const handleMoveComponents = useCallback(
    (positions: Record<string, Point>, commitHistory: boolean) => {
      const apply = (draft: CircuitDocument) => {
        const compMap = new Map<string, ComponentInstance>();
        for (const comp of draft.components) {
          const p = positions[comp.id];
          if (p) {
            comp.x = p.x;
            comp.y = p.y;
          }
          compMap.set(comp.id, comp);
        }
        // Keep wire endpoints attached to moved component pins
        for (const wire of draft.wires) {
          let changed = false;
          if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
            const c = compMap.get(wire.start.componentId);
            const pin =
              c && COMPONENT_DEFS[c.type].getPins(c.props).find((x) => x.id === wire.start.pinId);
            if (c && pin && positions[c.id]) {
              const newPos = getPinWorldPosition(c, pin);
              wire.points[0] = newPos;
              changed = true;
            }
          }
          if (wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
            const c = compMap.get(wire.end.componentId);
            const pin =
              c && COMPONENT_DEFS[c.type].getPins(c.props).find((x) => x.id === wire.end.pinId);
            if (c && pin && positions[c.id]) {
              const newPos = getPinWorldPosition(c, pin);
              wire.points[wire.points.length - 1] = newPos;
              changed = true;
            }
          }
          if (changed) {
            wire.points = simplifyPolyline(wire.points);
          }
        }
      };

      if (commitHistory) {
        commitDoc(apply);
      } else {
        setDoc((prev) => {
          const next = cloneDoc(prev);
          apply(next);
          return next;
        });
      }
    },
    [commitDoc],
  );

  const handleToggleSwitch = useCallback((id: string) => {
    setDoc((prev) => {
      const next = cloneDoc(prev);
      const comp = next.components.find((c) => c.id === id);
      if (comp && comp.type === 'SWITCH') {
        comp.props.value = comp.props.value === 1 ? 0 : 1;
      }
      return next;
    });
  }, []);

  const handleToggleDipBit = useCallback((id: string, bitIndex: number) => {
    setDoc((prev) => {
      const next = cloneDoc(prev);
      const comp = next.components.find((c) => c.id === id);
      if (comp && (comp.type === 'DIP_SW_4' || comp.type === 'DIP_SW_8')) {
        const count = comp.type === 'DIP_SW_4' ? 4 : 8;
        const bits = comp.props.bits
          ? [...comp.props.bits]
          : Array.from({ length: count }, () => 0 as 0 | 1);
        bits[bitIndex] = bits[bitIndex] === 1 ? 0 : 1;
        comp.props.bits = bits;
      }
      return next;
    });
  }, []);

  const handleSetButton = useCallback((id: string, value: 0 | 1) => {
    setDoc((prev) => {
      const next = cloneDoc(prev);
      const comp = next.components.find((c) => c.id === id);
      if (comp && comp.type === 'BUTTON') {
        comp.props.value = value;
      }
      return next;
    });
  }, []);

  const handleAddWire = useCallback(
    (wire: Wire) => {
      commitDoc((draft) => {
        draft.wires.push(wire);
      });
    },
    [commitDoc],
  );

  const handleUpdateWirePoints = useCallback(
    (wireId: string, points: Point[], commitHistory: boolean) => {
      const apply = (draft: CircuitDocument) => {
        const w = draft.wires.find((x) => x.id === wireId);
        if (w) w.points = points;
      };
      if (commitHistory) commitDoc(apply);
      else {
        setDoc((prev) => {
          const next = cloneDoc(prev);
          apply(next);
          return next;
        });
      }
    },
    [commitDoc],
  );

  const handleStep = () => {
    const clocks = doc.components.filter((c) => c.type === 'CLOCK');
    if (clocks.length === 0) return;
    // Advance time to the next clock edge so multi-frequency clocks step cleanly in binary order
    let minRemaining = Infinity;
    for (const clk of clocks) {
      const freq = Math.max(0.25, Math.min(16, clk.props.frequency ?? 1));
      const halfPeriodMs = 500 / freq;
      const elapsed = clockPhaseRef.current.get(clk.id) ?? 0;
      const rem = halfPeriodMs - elapsed;
      if (rem < minRemaining) minRemaining = rem;
    }
    const toToggle: string[] = [];
    for (const clk of clocks) {
      const freq = Math.max(0.25, Math.min(16, clk.props.frequency ?? 1));
      const halfPeriodMs = 500 / freq;
      const elapsed = (clockPhaseRef.current.get(clk.id) ?? 0) + minRemaining;
      if (elapsed >= halfPeriodMs - 0.5) {
        clockPhaseRef.current.set(clk.id, Math.max(0, elapsed - halfPeriodMs));
        toToggle.push(clk.id);
      } else {
        clockPhaseRef.current.set(clk.id, elapsed);
      }
    }
    engineRef.current.toggleClocks(doc, toToggle);
    setSnapshot(engineRef.current.settle(doc));
  };

  const handleResetSim = () => {
    clockPhaseRef.current.clear();
    engineRef.current.reset();
    setSnapshot(engineRef.current.settle(doc));
  };

  const handleAutoRouteWire = useCallback(
    (wire: Wire) => {
      if (wire.points.length < 2) return;
      const start = wire.points[0];
      const end = wire.points[wire.points.length - 1];
      const routed = autoRouteAroundComponents(docRef.current, start, end);
      commitDoc((draft) => {
        const w = draft.wires.find((x) => x.id === wire.id);
        if (w) w.points = routed;
      });
    },
    [commitDoc],
  );

  const handleOpenTruthTable = () => {
    setTruthTableResult(generateTruthTable(doc));
  };

  const handleApplyTruthTableRow = (assignments: Record<string, 0 | 1>) => {
    setDoc((prev) => {
      const next = cloneDoc(prev);
      for (const comp of next.components) {
        if (comp.id in assignments) {
          comp.props.value = assignments[comp.id];
        }
      }
      return next;
    });
  };

  const waveformChannels = useMemo<WaveformChannel[]>(() => {
    return doc.components
      .filter(
        (c) =>
          c.type === 'CLOCK' ||
          c.type === 'SWITCH' ||
          c.type === 'LED' ||
          c.type === 'PROBE',
      )
      .map((c, idx) => ({
        id: c.id,
        label: c.props.label?.trim() || `${COMPONENT_DEFS[c.type].shortName}${idx}`,
        samples: waveformHistory[c.id] ?? [],
      }));
  }, [doc.components, waveformHistory]);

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
        const parsed = JSON.parse(text) as CircuitDocument;
        if (Array.isArray(parsed.components) && Array.isArray(parsed.wires)) {
          commitDoc((draft) => {
            draft.name = parsed.name || 'Imported Circuit';
            draft.mode = parsed.mode === '74hc' ? '74hc' : 'standard';
            draft.components = parsed.components;
            draft.wires = parsed.wires;
          });
        }
      } catch {
        // Ignore malformed JSON silently in MVP
      }
    };
    input.click();
  };

  const selectedComp = useMemo(() => {
    if (selectedCompIds.size !== 1) return null;
    const id = Array.from(selectedCompIds)[0];
    return doc.components.find((c) => c.id === id) ?? null;
  }, [doc.components, selectedCompIds]);

  const selectedWire = useMemo(() => {
    if (selectedCompIds.size > 0 || selectedWireIds.size !== 1) return null;
    const id = Array.from(selectedWireIds)[0];
    return doc.wires.find((w) => w.id === id) ?? null;
  }, [doc.wires, selectedCompIds, selectedWireIds]);

  const filteredComponents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return COMPONENT_LIST.filter((def) => {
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
  }, [search, mode]);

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
          </div>

          <div className="toolbar-group toolbar-group-end">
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
              <span>Export</span>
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
                        <button
                          key={def.type}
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
                onClick={() =>
                  commitDoc((draft) => {
                    const demo = createStarterCircuit();
                    draft.name = demo.name;
                    draft.mode = 'standard';
                    draft.components = demo.components;
                    draft.wires = demo.wires;
                  })
                }
              >
                Load Starter Demo
              </button>
            )}
            <button
              className="secondary-btn subtle"
              onClick={() =>
                commitDoc((draft) => {
                  draft.components = [];
                  draft.wires = [];
                })
              }
            >
              Clear Canvas
            </button>
          </div>
        </aside>

        {/* Canvas Viewport */}
        <main className="canvas-wrapper">
          <div className="canvas-stage">
            <CircuitCanvas
              doc={doc}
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
              onSetButton={handleSetButton}
              onAddWire={handleAddWire}
              onUpdateWirePoints={handleUpdateWirePoints}
              onDropComponent={handleAddComponent}
              onCursorMove={setCursorWorld}
              toolMode={toolMode}
            />
          </div>
          {showWaveforms && (
            <WaveformDrawer
              channels={waveformChannels}
              onClear={() => setWaveformHistory({})}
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
                {COMPONENT_DEFS[selectedComp.type].name}
              </div>
              <div className="inspector-desc">
                {COMPONENT_DEFS[selectedComp.type].description}
              </div>

              <div className="prop-field">
                <label>Label</label>
                <input
                  type="text"
                  value={selectedComp.props.label ?? ''}
                  placeholder="Optional label"
                  onChange={(e) => {
                    const val = e.target.value;
                    setDoc((prev) => {
                      const next = cloneDoc(prev);
                      const c = next.components.find((x) => x.id === selectedComp.id);
                      if (c) c.props.label = val;
                      return next;
                    });
                  }}
                />
              </div>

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
                      commitDoc((draft) => {
                        const c = draft.components.find((x) => x.id === selectedComp.id);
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
                      clockPhaseRef.current.set(selectedComp.id, 0);
                      setDoc((prev) => {
                        const next = cloneDoc(prev);
                        const c = next.components.find((x) => x.id === selectedComp.id);
                        if (c) c.props.frequency = freq;
                        return next;
                      });
                    }}
                  />
                  <div className="freq-presets">
                    {[1, 2, 4, 8].map((f) => (
                      <button
                        key={f}
                        className={`freq-pill ${(selectedComp.props.frequency ?? 1) === f ? 'active' : ''}`}
                        onClick={() => {
                          clockPhaseRef.current.set(selectedComp.id, 0);
                          commitDoc((draft) => {
                            const c = draft.components.find((x) => x.id === selectedComp.id);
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
                          commitDoc((draft) => {
                            const c = draft.components.find((x) => x.id === selectedComp.id);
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

              <div className="pin-readout">
                <div className="palette-heading">Live Pin States</div>
                {COMPONENT_DEFS[selectedComp.type].getPins(selectedComp.props).map((pin) => {
                  const val = snapshot.pinValues[pinKey(selectedComp.id, pin.id)] ?? 'Z';
                  return (
                    <div key={pin.id} className="pin-row">
                      <span className="pin-name">
                        {pin.label} <small>({pin.direction})</small>
                      </span>
                      <span className="pin-badge" style={{ color: LOGIC_COLORS[val] }}>
                        {String(val)}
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
          <span>{doc.components.length} blocks</span>
          <span>{doc.wires.length} wires</span>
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
    </div>
  );
}

export default App;

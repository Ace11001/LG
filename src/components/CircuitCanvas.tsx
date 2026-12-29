import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CircuitDocument,
  ComponentInstance,
  ComponentType,
  NetSnapshot,
  PinSide,
  Point,
  Wire,
  WireEndpoint,
} from '../core/types';
import {
  COMPONENT_DEFS,
  getComponentBounds,
  getComponentPins,
  getComponentSizePx,
  getPinWorldPosition,
  getPinWorldSide,
} from '../core/components';
import {
  dragWireSegment,
  hitTestWires,
  routeOrthogonal,
  simplifyPolyline,
  snap,
  snapPoint,
} from '../core/geometry';
import {
  renderCircuit,
  type Camera,
  type HoverTarget,
  type StagedInputChange,
} from '../canvas/renderer';
import type { SymbolStyle } from '../core/iec60617';

interface CircuitCanvasProps {
  doc: CircuitDocument;
  snapshot: NetSnapshot;
  camera: Camera;
  onCameraChange: (next: Camera) => void;
  selectedComponentIds: Set<string>;
  selectedWireIds: Set<string>;
  onSelect: (compIds: Set<string>, wireIds: Set<string>) => void;
  snapToGrid: boolean;
  showGrid: boolean;
  onMoveComponents: (positions: Record<string, Point>, commitHistory: boolean) => void;
  onToggleSwitch: (id: string) => void;
  onToggleDipBit: (id: string, bitIndex: number) => void;
  onToggleSubIn?: (id: string) => void;
  onDoubleClickComponent?: (comp: ComponentInstance) => void;
  onSetButton: (id: string, value: 0 | 1) => void;
  onAddWire: (wire: Wire) => void;
  onUpdateWirePoints: (wireId: string, points: Point[], commitHistory: boolean) => void;
  onDropComponent: (type: ComponentType, worldPos: Point) => void;
  onDropSubcircuit?: (subcircuitId: string, worldPos: Point) => void;
  onCursorMove?: (worldPos: Point) => void;
  toolMode: 'select' | 'pan';
  stageMode?: boolean;
  stagedInputs?: Record<string, StagedInputChange>;
  pinnedWireIds?: Set<string>;
  symbolStyle?: SymbolStyle;
}

type InteractionMode =
  | { kind: 'idle' }
  | { kind: 'panning'; startX: number; startY: number; origCamX: number; origCamY: number }
  | {
      kind: 'draggingComponents';
      startWorld: Point;
      origins: Record<string, Point>;
      moved: boolean;
      clickedSwitchId?: string;
      clickedDip?: { id: string; bitIndex: number };
      pressedButtonId?: string;
    }
  | {
      kind: 'draggingWireSegment';
      wireId: string;
      segmentIndex: number;
      orientation: 'horizontal' | 'vertical';
      moved: boolean;
    }
  | {
      kind: 'drawingWire';
      start: WireEndpoint;
      startSide?: PinSide;
      committed: Point[];
      lastSide?: PinSide;
    }
  | {
      kind: 'boxSelect';
      startWorld: Point;
      currWorld: Point;
    };

let wireCounter = 1;
function nextWireId(): string {
  return `w_${Date.now().toString(36)}_${wireCounter++}`;
}

export const CircuitCanvas: React.FC<CircuitCanvasProps> = ({
  doc,
  snapshot,
  camera,
  onCameraChange,
  selectedComponentIds,
  selectedWireIds,
  onSelect,
  snapToGrid,
  showGrid,
  onMoveComponents,
  onToggleSwitch,
  onToggleDipBit,
  onToggleSubIn,
  onDoubleClickComponent,
  onSetButton,
  onAddWire,
  onUpdateWirePoints,
  onDropComponent,
  onDropSubcircuit,
  onCursorMove,
  toolMode,
  stageMode,
  stagedInputs,
  pinnedWireIds,
  symbolStyle,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [hover, setHover] = useState<HoverTarget>({ kind: 'none' });
  const [mode, setMode] = useState<InteractionMode>({ kind: 'idle' });
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });
  const spaceDownRef = useRef(false);

  // Track container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setSize({
          width: Math.max(100, Math.floor(entry.contentRect.width)),
          height: Math.max(100, Math.floor(entry.contentRect.height)),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track Space key for panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        spaceDownRef.current = true;
      }
      if (e.key === 'Escape') {
        setMode({ kind: 'idle' });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDownRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - camera.x) / camera.zoom,
        y: (sy - camera.y) / camera.zoom,
      };
    },
    [camera],
  );

  const findHit = useCallback(
    (worldPt: Point): HoverTarget => {
      // 1. Pins first (highest priority for wiring)
      for (let i = doc.components.length - 1; i >= 0; i--) {
        const comp = doc.components[i];
        const pins = getComponentPins(comp, doc.subcircuits);
        for (const pin of pins) {
          const p = getPinWorldPosition(comp, pin, doc.subcircuits);
          if (Math.hypot(worldPt.x - p.x, worldPt.y - p.y) <= 10) {
            return { kind: 'pin', componentId: comp.id, pinId: pin.id, point: p };
          }
        }
      }

      // 2. Components
      for (let i = doc.components.length - 1; i >= 0; i--) {
        const comp = doc.components[i];
        const b = getComponentBounds(comp, doc.subcircuits);
        if (
          worldPt.x >= b.x &&
          worldPt.x <= b.x + b.width &&
          worldPt.y >= b.y &&
          worldPt.y <= b.y + b.height
        ) {
          return { kind: 'component', componentId: comp.id };
        }
      }

      // 3. Wires
      const wHit = hitTestWires(doc.wires, worldPt, 7 / camera.zoom);
      if (wHit) {
        return {
          kind: 'wire',
          wireId: wHit.wireId,
          segmentIndex: wHit.segmentIndex,
          point: snapPoint(wHit.projected, snapToGrid),
        };
      }

      return { kind: 'none' };
    },
    [doc, camera.zoom, snapToGrid],
  );

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let wirePreview: { committed: Point[]; previewSegment: Point[] } | undefined;
    if (mode.kind === 'drawingWire') {
      const anchor = mode.committed[mode.committed.length - 1];
      let target = snapPoint(cursorWorld, snapToGrid);
      let endSide: PinSide | undefined;
      if (hover.kind === 'pin' && hover.point && hover.componentId && hover.pinId) {
        target = hover.point;
        const c = doc.components.find((x) => x.id === hover.componentId);
        const p = c && getComponentPins(c, doc.subcircuits).find((x) => x.id === hover.pinId);
        if (c && p) endSide = getPinWorldSide(c, p);
      } else if (hover.kind === 'wire' && hover.point) {
        target = hover.point;
      }
      const previewSegment = routeOrthogonal(
        anchor,
        target,
        mode.lastSide ?? mode.startSide,
        endSide,
      );
      wirePreview = { committed: mode.committed, previewSegment };
    }

    let selectionBox: { x: number; y: number; width: number; height: number } | undefined;
    if (mode.kind === 'boxSelect') {
      const x = Math.min(mode.startWorld.x, mode.currWorld.x);
      const y = Math.min(mode.startWorld.y, mode.currWorld.y);
      const width = Math.abs(mode.currWorld.x - mode.startWorld.x);
      const height = Math.abs(mode.currWorld.y - mode.startWorld.y);
      selectionBox = { x, y, width, height };
    }

    renderCircuit(ctx, size.width, size.height, doc, snapshot, {
      camera,
      selectedComponentIds,
      selectedWireIds,
      hover,
      wirePreview,
      selectionBox,
      showGrid,
      stagedInputs,
      pinnedWireIds,
      symbolStyle,
    });
  }, [
    size,
    doc,
    snapshot,
    camera,
    selectedComponentIds,
    selectedWireIds,
    hover,
    mode,
    cursorWorld,
    snapToGrid,
    showGrid,
    stagedInputs,
    pinnedWireIds,
    symbolStyle,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Right-click cancels active wire drawing
    if (e.button === 2) {
      if (mode.kind === 'drawingWire') {
        setMode({ kind: 'idle' });
      }
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);

    // Middle mouse, Pan tool, or Space+Left pan
    if (e.button === 1 || (e.button === 0 && (toolMode === 'pan' || spaceDownRef.current))) {
      setMode({
        kind: 'panning',
        startX: e.clientX,
        startY: e.clientY,
        origCamX: camera.x,
        origCamY: camera.y,
      });
      return;
    }

    if (e.button !== 0) return;

    const hit = findHit(world);

    // If currently drawing a wire
    if (mode.kind === 'drawingWire') {
      const anchor = mode.committed[mode.committed.length - 1];
      if (hit.kind === 'pin' && hit.componentId && hit.pinId && hit.point) {
        const comp = doc.components.find((c) => c.id === hit.componentId)!;
        const pin = getComponentPins(comp, doc.subcircuits).find((p) => p.id === hit.pinId)!;
        if (pin.implicit) return; // VCC/GND are auto-connected internally
        const endSide = getPinWorldSide(comp, pin);
        const seg = routeOrthogonal(anchor, hit.point, mode.lastSide ?? mode.startSide, endSide);
        const fullPoints = simplifyPolyline([...mode.committed, ...seg.slice(1)]);
        if (fullPoints.length >= 2) {
          onAddWire({
            id: nextWireId(),
            points: fullPoints,
            start: mode.start,
            end: { kind: 'pin', componentId: hit.componentId, pinId: hit.pinId },
          });
        }
        setMode({ kind: 'idle' });
        return;
      }

      if (hit.kind === 'wire' && hit.point) {
        const seg = routeOrthogonal(anchor, hit.point, mode.lastSide ?? mode.startSide);
        const fullPoints = simplifyPolyline([...mode.committed, ...seg.slice(1)]);
        if (fullPoints.length >= 2) {
          onAddWire({
            id: nextWireId(),
            points: fullPoints,
            start: mode.start,
            end: { kind: 'point' },
          });
        }
        setMode({ kind: 'idle' });
        return;
      }

      // Add waypoint on empty canvas
      const target = snapPoint(world, snapToGrid);
      const seg = routeOrthogonal(anchor, target, mode.lastSide ?? mode.startSide);
      const nextCommitted = simplifyPolyline([...mode.committed, ...seg.slice(1)]);
      let nextSide: PinSide | undefined;
      if (nextCommitted.length >= 2) {
        const a = nextCommitted[nextCommitted.length - 2];
        const b = nextCommitted[nextCommitted.length - 1];
        if (Math.abs(a.x - b.x) >= Math.abs(a.y - b.y)) {
          nextSide = b.x >= a.x ? 'right' : 'left';
        } else {
          nextSide = b.y >= a.y ? 'bottom' : 'top';
        }
      }
      setMode({
        ...mode,
        committed: nextCommitted,
        lastSide: nextSide,
      });
      return;
    }

    // Start wire from pin (skip implicit VCC/GND power pins)
    if (hit.kind === 'pin' && hit.componentId && hit.pinId && hit.point) {
      const comp = doc.components.find((c) => c.id === hit.componentId)!;
      const pin = getComponentPins(comp, doc.subcircuits).find((p) => p.id === hit.pinId)!;
      if (pin.implicit) return;
      const startSide = getPinWorldSide(comp, pin);
      setMode({
        kind: 'drawingWire',
        start: { kind: 'pin', componentId: hit.componentId, pinId: hit.pinId },
        startSide,
        committed: [hit.point],
      });
      return;
    }

    // Click component -> select & drag (or toggle switch / press button)
    if (hit.kind === 'component' && hit.componentId) {
      const comp = doc.components.find((c) => c.id === hit.componentId)!;
      const isShift = e.shiftKey;
      let nextSelected = new Set(selectedComponentIds);
      if (isShift) {
        if (nextSelected.has(comp.id)) nextSelected.delete(comp.id);
        else nextSelected.add(comp.id);
      } else if (!nextSelected.has(comp.id)) {
        nextSelected = new Set([comp.id]);
      }
      onSelect(nextSelected, new Set());

      if (comp.type === 'BUTTON' && !isShift && !stageMode) {
        onSetButton(comp.id, 1);
      }

      const origins: Record<string, Point> = {};
      for (const id of nextSelected) {
        const c = doc.components.find((x) => x.id === id);
        if (c) origins[id] = { x: c.x, y: c.y };
      }

      let clickedDip: { id: string; bitIndex: number } | undefined;
      if ((comp.type === 'DIP_SW_4' || comp.type === 'DIP_SW_8') && !isShift) {
        const count = comp.type === 'DIP_SW_4' ? 4 : 8;
        const { width, height } = getComponentSizePx(comp);
        const cx = comp.x + width / 2;
        const cy = comp.y + height / 2;
        const dx = world.x - cx;
        const dy = world.y - cy;
        let ly = dy;
        if (comp.rotation === 90) ly = -dx;
        else if (comp.rotation === 180) ly = -dy;
        else if (comp.rotation === 270) ly = dx;
        const localTopY = ly + height / 2;
        const bitIndex = Math.round(localTopY / 20) - 1;
        if (bitIndex >= 0 && bitIndex < count) {
          clickedDip = { id: comp.id, bitIndex };
        }
      }

      setMode({
        kind: 'draggingComponents',
        startWorld: world,
        origins,
        moved: false,
        clickedSwitchId:
          (comp.type === 'SWITCH' ||
            comp.type === 'SUB_IN' ||
            (comp.type === 'BUTTON' && Boolean(stageMode))) &&
          !isShift
            ? comp.id
            : undefined,
        clickedDip,
        pressedButtonId: comp.type === 'BUTTON' && !isShift && !stageMode ? comp.id : undefined,
      });
      return;
    }

    // Click wire -> Shift starts branch, plain drag slides segment
    if (hit.kind === 'wire' && hit.wireId !== undefined && hit.segmentIndex !== undefined) {
      if (e.shiftKey && hit.point) {
        setMode({
          kind: 'drawingWire',
          start: { kind: 'point' },
          committed: [hit.point],
        });
        return;
      }
      const wHit = hitTestWires(doc.wires, world, 8 / camera.zoom);
      onSelect(new Set(), new Set([hit.wireId]));
      if (wHit) {
        setMode({
          kind: 'draggingWireSegment',
          wireId: wHit.wireId,
          segmentIndex: wHit.segmentIndex,
          orientation: wHit.orientation,
          moved: false,
        });
      }
      return;
    }

    // Empty canvas -> box select
    if (!e.shiftKey) {
      onSelect(new Set(), new Set());
    }
    setMode({ kind: 'boxSelect', startWorld: world, currWorld: world });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    setCursorWorld(world);
    onCursorMove?.(snapPoint(world, snapToGrid));

    if (mode.kind === 'panning') {
      onCameraChange({
        ...camera,
        x: mode.origCamX + (e.clientX - mode.startX),
        y: mode.origCamY + (e.clientY - mode.startY),
      });
      return;
    }

    if (mode.kind === 'draggingComponents') {
      const dx = world.x - mode.startWorld.x;
      const dy = world.y - mode.startWorld.y;
      const moved = mode.moved || Math.hypot(dx, dy) > 4;
      if (moved) {
        if (!mode.moved && mode.pressedButtonId) {
          onSetButton(mode.pressedButtonId, 0);
        }
        const nextPositions: Record<string, Point> = {};
        for (const [id, orig] of Object.entries(mode.origins)) {
          nextPositions[id] = {
            x: snap(orig.x + dx, snapToGrid),
            y: snap(orig.y + dy, snapToGrid),
          };
        }
        onMoveComponents(nextPositions, false);
        setMode({ ...mode, moved: true, pressedButtonId: undefined });
      }
      return;
    }

    if (mode.kind === 'draggingWireSegment') {
      const wire = doc.wires.find((w) => w.id === mode.wireId);
      if (wire) {
        const targetCoord =
          mode.orientation === 'horizontal'
            ? snap(world.y, snapToGrid)
            : snap(world.x, snapToGrid);
        const nextPts = dragWireSegment(
          wire,
          mode.segmentIndex,
          mode.orientation,
          targetCoord,
        );
        onUpdateWirePoints(wire.id, nextPts, false);
        setMode({ ...mode, moved: true });
      }
      return;
    }

    if (mode.kind === 'boxSelect') {
      setMode({ ...mode, currWorld: world });
      return;
    }

    setHover(findHit(world));
  };

  const handleMouseUp = () => {
    if (mode.kind === 'draggingComponents') {
      if (mode.pressedButtonId) {
        onSetButton(mode.pressedButtonId, 0);
      }
      if (!mode.moved && mode.clickedSwitchId) {
        const clicked = doc.components.find((c) => c.id === mode.clickedSwitchId);
        if (clicked?.type === 'SUB_IN') {
          onToggleSubIn?.(mode.clickedSwitchId);
        } else {
          onToggleSwitch(mode.clickedSwitchId);
        }
      } else if (!mode.moved && mode.clickedDip) {
        onToggleDipBit(mode.clickedDip.id, mode.clickedDip.bitIndex);
      } else if (mode.moved) {
        const finalPos: Record<string, Point> = {};
        for (const id of Object.keys(mode.origins)) {
          const c = doc.components.find((x) => x.id === id);
          if (c) finalPos[id] = { x: c.x, y: c.y };
        }
        onMoveComponents(finalPos, true);
      }
      setMode({ kind: 'idle' });
      return;
    }

    if (mode.kind === 'draggingWireSegment') {
      if (mode.moved) {
        const wire = doc.wires.find((w) => w.id === mode.wireId);
        if (wire) onUpdateWirePoints(wire.id, wire.points, true);
      }
      setMode({ kind: 'idle' });
      return;
    }

    if (mode.kind === 'boxSelect') {
      const minX = Math.min(mode.startWorld.x, mode.currWorld.x);
      const maxX = Math.max(mode.startWorld.x, mode.currWorld.x);
      const minY = Math.min(mode.startWorld.y, mode.currWorld.y);
      const maxY = Math.max(mode.startWorld.y, mode.currWorld.y);
      if (maxX - minX > 5 || maxY - minY > 5) {
        const comps = new Set<string>();
        for (const c of doc.components) {
          const b = getComponentBounds(c, doc.subcircuits);
          const overlap =
            b.x < maxX && b.x + b.width > minX && b.y < maxY && b.y + b.height > minY;
          if (overlap) comps.add(c.id);
        }
        const wires = new Set<string>();
        for (const w of doc.wires) {
          if (w.points.some((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)) {
            wires.add(w.id);
          }
        }
        onSelect(comps, wires);
      }
      setMode({ kind: 'idle' });
      return;
    }

    if (mode.kind === 'panning') {
      setMode({ kind: 'idle' });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const nextZoom = Math.max(0.35, Math.min(2.5, camera.zoom * factor));
    const worldX = (sx - camera.x) / camera.zoom;
    const worldY = (sy - camera.y) / camera.zoom;

    onCameraChange({
      x: sx - worldX * nextZoom,
      y: sy - worldY * nextZoom,
      zoom: nextZoom,
    });
  };

  const handleDragOver = (e: React.DragEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const subId = e.dataTransfer.getData('application/logicgrid-subcircuit');
    if (subId && onDropSubcircuit) {
      const world = snapPoint(screenToWorld(e.clientX, e.clientY), snapToGrid);
      onDropSubcircuit(subId, world);
      return;
    }
    const type = e.dataTransfer.getData('application/logicgrid-component') as ComponentType;
    if (!type || !COMPONENT_DEFS[type]) return;
    const world = snapPoint(screenToWorld(e.clientX, e.clientY), snapToGrid);
    onDropComponent(type, world);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onDoubleClickComponent) return;
    const world = screenToWorld(e.clientX, e.clientY);
    const hit = findHit(world);
    if (hit.kind === 'component' && hit.componentId) {
      const comp = doc.components.find((c) => c.id === hit.componentId);
      if (comp) onDoubleClickComponent(comp);
    }
  };

  let cursor = 'default';
  if (mode.kind === 'panning') cursor = 'grabbing';
  else if (toolMode === 'pan' || spaceDownRef.current) cursor = 'grab';
  else if (mode.kind === 'drawingWire') cursor = 'crosshair';
  else if (hover.kind === 'pin') cursor = 'crosshair';
  else if (hover.kind === 'wire') cursor = 'move';
  else if (hover.kind === 'component') cursor = 'pointer';

  return (
    <div ref={containerRef} className="canvas-container">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, cursor }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
};

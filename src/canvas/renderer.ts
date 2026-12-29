import type {
  CircuitDocument,
  ComponentInstance,
  LogicValue,
  NetSnapshot,
  PinDef,
  Point,
  SubcircuitDef,
} from '../core/types';
import {
  GRID_SIZE,
  LOGIC_COLORS,
  PIN_RADIUS,
  pinKey,
} from '../core/types';
import {
  COMPONENT_DEFS,
  getComponentPins,
  getComponentSizePx,
  getPinWorldPosition,
  getPinWorldSide,
} from '../core/components';
import { getSubcircuitShortName } from '../core/subcircuits';
import { computeJunctionDots } from '../core/geometry';
import {
  getIecSpec,
  isIecClockPin,
  isIecInvertedPin,
  type SymbolStyle,
} from '../core/iec60617';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface HoverTarget {
  kind: 'pin' | 'component' | 'wire' | 'none';
  componentId?: string;
  pinId?: string;
  wireId?: string;
  segmentIndex?: number;
  point?: Point;
}

export interface StagedInputChange {
  value?: 0 | 1;
  bits?: Array<0 | 1>;
}

export interface RenderOverlayState {
  camera: Camera;
  selectedComponentIds: Set<string>;
  selectedWireIds: Set<string>;
  hover: HoverTarget;
  wirePreview?: {
    committed: Point[];
    previewSegment: Point[];
  };
  selectionBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  showGrid: boolean;
  /** Pending staged input edits (Timing mode Stage & Apply) */
  stagedInputs?: Record<string, StagedInputChange>;
  /** Wire IDs currently pinned to the Timing Diagram */
  pinnedWireIds?: Set<string>;
  /** Canvas rendering style for standard logic gates/FFs ('block' or 'iec') */
  symbolStyle?: SymbolStyle;
}

export function renderCircuit(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  doc: CircuitDocument,
  snapshot: NetSnapshot,
  overlay: RenderOverlayState,
): void {
  const { camera } = overlay;

  // Background
  ctx.save();
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, width, height);

  // World transform
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // Grid
  if (overlay.showGrid) {
    drawGrid(ctx, width, height, camera);
  }

  // Wires
  for (const wire of doc.wires) {
    if (wire.points.length < 2) continue;
    const val: LogicValue = snapshot.wireValues[wire.id] ?? 'Z';
    const isSelected = overlay.selectedWireIds.has(wire.id);
    const isHovered = overlay.hover.kind === 'wire' && overlay.hover.wireId === wire.id;
    const isContention = snapshot.contentionWires.has(wire.id);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(wire.points[0].x, wire.points[0].y);
    for (let i = 1; i < wire.points.length; i++) {
      ctx.lineTo(wire.points[i].x, wire.points[i].y);
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected ? 'rgba(96, 165, 250, 0.45)' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = isSelected ? 8 : 6;
      ctx.stroke();
    }

    if (isContention) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
    } else if (val === 'Z') {
      ctx.strokeStyle = LOGIC_COLORS.Z;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
    } else if (val === 'X') {
      ctx.strokeStyle = LOGIC_COLORS.X;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 3]);
    } else if (val === 1) {
      ctx.strokeStyle = LOGIC_COLORS[1];
      ctx.lineWidth = 2.5;
    } else {
      ctx.strokeStyle = LOGIC_COLORS[0];
      ctx.lineWidth = 2.25;
    }

    ctx.stroke();

    // Subtle probe pin marker at midpoint of pinned wires
    if (overlay.pinnedWireIds?.has(wire.id)) {
      const midIdx = Math.floor((wire.points.length - 1) / 2);
      const a = wire.points[midIdx];
      const b = wire.points[midIdx + 1];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(mx, my, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.strokeStyle = '#0b1120';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Junction dots (for T-junctions & 3+ wire branches)
  const junctions = computeJunctionDots(doc.wires);
  for (const pt of junctions) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Active wire drawing preview
  if (overlay.wirePreview) {
    const { committed, previewSegment } = overlay.wirePreview;
    ctx.save();
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (committed.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(committed[0].x, committed[0].y);
      for (let i = 1; i < committed.length; i++) {
        ctx.lineTo(committed[i].x, committed[i].y);
      }
      ctx.stroke();
    }

    if (previewSegment.length >= 2) {
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(previewSegment[0].x, previewSegment[0].y);
      for (let i = 1; i < previewSegment.length; i++) {
        ctx.lineTo(previewSegment[i].x, previewSegment[i].y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Components
  const symbolStyle = overlay.symbolStyle ?? 'block';
  for (const comp of doc.components) {
    const isSelected = overlay.selectedComponentIds.has(comp.id);
    const isHovered =
      overlay.hover.kind === 'component' && overlay.hover.componentId === comp.id;
    const staged = overlay.stagedInputs?.[comp.id];
    drawComponent(
      ctx,
      comp,
      snapshot,
      isSelected,
      isHovered,
      overlay.hover,
      doc.subcircuits,
      staged,
      symbolStyle,
    );
  }

  // Pin hover tooltip (drawn on top in world space, scaled inversely by zoom)
  if (overlay.hover.kind === 'pin' && overlay.hover.componentId && overlay.hover.pinId && overlay.hover.point) {
    const comp = doc.components.find((c) => c.id === overlay.hover.componentId);
    const pin = comp && getComponentPins(comp, doc.subcircuits).find((p) => p.id === overlay.hover.pinId);
    if (comp && pin) {
      const val = snapshot.pinValues[pinKey(comp.id, pin.id)] ?? 'Z';
      const pinPrefix = pin.pinNumber !== undefined ? `Pin ${pin.pinNumber} · ` : '';
      const text =
        pin.implicit === 'nc'
          ? `${pinPrefix}${pin.label} (not connected)`
          : `${pinPrefix}${pin.label} (${pin.implicit ? 'auto-powered' : pin.direction}): ${String(val)}`;
      ctx.save();
      const inv = 1 / camera.zoom;
      ctx.translate(overlay.hover.point.x, overlay.hover.point.y - 16 * inv);
      ctx.scale(inv, inv);
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const metrics = ctx.measureText(text);
      const pw = metrics.width + 14;
      const ph = 22;
      roundRectPath(ctx, -pw / 2, -ph / 2, pw, ph, 5);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.fill();
      ctx.strokeStyle = pin.implicit === 'nc' ? '#475569' : LOGIC_COLORS[val];
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0.5);
      ctx.restore();
    }
  }

  // Wire branch/junction snap indicator while hovering a wire segment
  if (overlay.hover.kind === 'wire' && overlay.hover.point && overlay.wirePreview) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(overlay.hover.point.x, overlay.hover.point.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#60a5fa';
    ctx.fill();
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // Marquee selection box
  if (overlay.selectionBox) {
    const b = overlay.selectionBox;
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
    ctx.lineWidth = 1.25 / camera.zoom;
    ctx.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
    ctx.fillRect(b.x, b.y, b.width, b.height);
    ctx.strokeRect(b.x, b.y, b.width, b.height);
    ctx.restore();
  }

  ctx.restore();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
): void {
  const startX = Math.floor(-camera.x / camera.zoom / GRID_SIZE) * GRID_SIZE;
  const startY = Math.floor(-camera.y / camera.zoom / GRID_SIZE) * GRID_SIZE;
  const endX = startX + width / camera.zoom + GRID_SIZE * 2;
  const endY = startY + height / camera.zoom + GRID_SIZE * 2;

  const dotStep = camera.zoom < 0.5 ? GRID_SIZE * 2 : GRID_SIZE;

  // Minor grid dots
  ctx.fillStyle = '#1e293b';
  for (let x = startX; x <= endX; x += dotStep) {
    for (let y = startY; y <= endY; y += dotStep) {
      const major = x % (GRID_SIZE * 5) === 0 && y % (GRID_SIZE * 5) === 0;
      if (major) continue;
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  // Major grid dots
  ctx.fillStyle = '#334155';
  const majorStep = GRID_SIZE * 5;
  const mStartX = Math.floor(startX / majorStep) * majorStep;
  const mStartY = Math.floor(startY / majorStep) * majorStep;
  for (let x = mStartX; x <= endX; x += majorStep) {
    for (let y = mStartY; y <= endY; y += majorStep) {
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawComponent(
  ctx: CanvasRenderingContext2D,
  comp: ComponentInstance,
  snapshot: NetSnapshot,
  isSelected: boolean,
  isHovered: boolean,
  hover: HoverTarget,
  subcircuits?: Record<string, SubcircuitDef>,
  staged?: StagedInputChange,
  symbolStyle: SymbolStyle = 'block',
): void {
  const def = COMPONENT_DEFS[comp.type];
  const { width, height } = getComponentSizePx(comp, subcircuits);
  const pins = getComponentPins(comp, subcircuits);
  const cx = comp.x + width / 2;
  const cy = comp.y + height / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((comp.rotation * Math.PI) / 180);
  const bx = -width / 2;
  const by = -height / 2;

  // Component body
  if (comp.type === 'PROBE') {
    const inVal = snapshot.pinValues[pinKey(comp.id, 'in0')] ?? 'Z';
    const color = LOGIC_COLORS[inVal];
    // Compact pointed probe tag shape pointing left into the pin
    const tipX = bx + 2;
    const shoulderX = bx + 11;
    const rightX = bx + width - 1;
    const topY = -11;
    const botY = 11;

    ctx.beginPath();
    ctx.moveTo(tipX, 0);
    ctx.lineTo(shoulderX, topY);
    ctx.lineTo(rightX - 4, topY);
    ctx.quadraticCurveTo(rightX, topY, rightX, topY + 4);
    ctx.lineTo(rightX, botY - 4);
    ctx.quadraticCurveTo(rightX, botY, rightX - 4, botY);
    ctx.lineTo(shoulderX, botY);
    ctx.closePath();

    ctx.fillStyle = inVal === 1 ? '#0f261c' : '#0f172a';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : color;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(inVal), (shoulderX + rightX) / 2, 0.5);
  } else {
    roundRectPath(ctx, bx, by, width, height, 6);
  }

  if (comp.type === 'LED') {
    const inVal = snapshot.pinValues[pinKey(comp.id, 'in0')] ?? 'Z';
    ctx.fillStyle = '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : isHovered ? '#64748b' : '#334155';
    ctx.stroke();

    // Glowing LED indicator circle
    const ledColor = comp.props.color ?? '#22c55e';
    const r = 10;
    const lx = 6;
    ctx.save();
    if (inVal === 1) {
      ctx.shadowColor = ledColor;
      ctx.shadowBlur = 16;
      ctx.fillStyle = ledColor;
    } else if (inVal === 'X') {
      ctx.fillStyle = LOGIC_COLORS.X;
    } else if (inVal === 'Z') {
      ctx.fillStyle = '#1e293b';
    } else {
      ctx.fillStyle = '#0f172a';
    }
    ctx.beginPath();
    ctx.arc(lx, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle =
      inVal === 1 ? '#bbf7d0' : inVal === 'Z' ? LOGIC_COLORS.Z : '#475569';
    ctx.stroke();
    ctx.restore();
  } else if (comp.type === 'PROBE') {
    // Already drawn above as a compact pointed probe tag
  } else if (comp.type === 'SWITCH' || comp.type === 'BUTTON') {
    const committedOn = comp.props.value === 1;
    const hasStagedVal = staged?.value !== undefined && staged.value !== (committedOn ? 1 : 0);
    const isOn = committedOn;
    ctx.fillStyle = isOn ? '#122921' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected || hasStagedVal ? 2.2 : 1.5;
    ctx.strokeStyle = hasStagedVal
      ? '#f59e0b'
      : isSelected
        ? '#60a5fa'
        : isOn
          ? '#22c55e'
          : isHovered
            ? '#64748b'
            : '#334155';
    ctx.stroke();

    ctx.fillStyle = isOn ? '#4ade80' : '#94a3b8';
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isOn ? '1' : '0', -6, 1);

    // Subtle pill toggle indicator
    roundRectPath(ctx, -20, 8, 28, 4, 2);
    ctx.fillStyle = isOn ? '#22c55e' : '#334155';
    ctx.fill();

    // Staged next-value badge (Stage & Apply)
    if (hasStagedVal && staged?.value !== undefined) {
      ctx.save();
      roundRectPath(ctx, bx + width - 27, by - 9, 26, 15, 4);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.fillStyle = '#0b1120';
      ctx.font = '800 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`→${staged.value}`, bx + width - 14, by - 1);
      ctx.restore();
    }
  } else if (comp.type === 'DIP_SW_4' || comp.type === 'DIP_SW_8') {
    const count = comp.type === 'DIP_SW_4' ? 4 : 8;
    const bits = comp.props.bits ?? [];
    const stagedBits = staged?.bits;
    const anyBitStaged = Boolean(
      stagedBits &&
        Array.from({ length: count }, (_, i) => (stagedBits[i] === 1 ? 1 : 0) !== (bits[i] === 1 ? 1 : 0)).some(
          Boolean,
        ),
    );

    // Classic red-accented DIP switch housing
    ctx.fillStyle = '#1b1620';
    ctx.fill();
    ctx.lineWidth = isSelected || anyBitStaged ? 2.2 : 1.5;
    ctx.strokeStyle = anyBitStaged
      ? '#f59e0b'
      : isSelected
        ? '#60a5fa'
        : isHovered
          ? '#9f1239'
          : '#7f1d1d';
    ctx.stroke();

    // Inner recessed dark channel
    roundRectPath(ctx, bx + 4, by + 4, width - 8, height - 8, 4);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    for (let i = 0; i < count; i++) {
      const committedBit = bits[i] === 1 ? 1 : 0;
      const stagedBit = stagedBits ? (stagedBits[i] === 1 ? 1 : 0) : committedBit;
      const isRowStaged = stagedBit !== committedBit;
      const isOn = stagedBit === 1;
      const ry = (i + 1) * GRID_SIZE - height / 2;

      // Bit index label on the left
      ctx.fillStyle = isRowStaged ? '#fbbf24' : isOn ? '#4ade80' : '#64748b';
      ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i), bx + 13, ry + 0.5);

      // Slide track
      const trackX = bx + 22;
      const trackW = 38;
      const trackH = 12;
      roundRectPath(ctx, trackX, ry - trackH / 2, trackW, trackH, 3);
      ctx.fillStyle = isRowStaged
        ? 'rgba(245, 158, 11, 0.22)'
        : isOn
          ? 'rgba(34, 197, 94, 0.22)'
          : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isRowStaged ? '#f59e0b' : isOn ? '#22c55e' : '#334155';
      ctx.stroke();

      // Sliding actuator knob (left = 0, right = 1)
      const knobW = 16;
      const knobX = isOn ? trackX + trackW - knobW - 2 : trackX + 2;
      roundRectPath(ctx, knobX, ry - (trackH - 4) / 2, knobW, trackH - 4, 2);
      ctx.fillStyle = isRowStaged ? '#fbbf24' : isOn ? '#4ade80' : '#cbd5e1';
      ctx.fill();

      // Output value indicator dot on the right edge
      ctx.fillStyle = isRowStaged ? '#fbbf24' : isOn ? '#86efac' : '#475569';
      ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(isOn ? '1' : '0', bx + width - 7, ry + 0.5);
    }
  } else if (comp.type === 'CONST_0' || comp.type === 'CONST_1') {
    const isOne = comp.type === 'CONST_1';
    ctx.fillStyle = isOne ? '#122921' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : isOne ? '#22c55e' : '#475569';
    ctx.stroke();

    ctx.fillStyle = isOne ? '#4ade80' : '#cbd5e1';
    ctx.font = 'bold 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isOne ? '1' : '0', -4, 1);
  } else if (comp.type === 'SEVEN_SEG') {
    const b3 = snapshot.pinValues[pinKey(comp.id, 'b3')] ?? 0;
    const b2 = snapshot.pinValues[pinKey(comp.id, 'b2')] ?? 0;
    const b1 = snapshot.pinValues[pinKey(comp.id, 'b1')] ?? 0;
    const b0 = snapshot.pinValues[pinKey(comp.id, 'b0')] ?? 0;

    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : isHovered ? '#64748b' : '#334155';
    ctx.stroke();

    const valid =
      (b3 === 0 || b3 === 1) &&
      (b2 === 0 || b2 === 1) &&
      (b1 === 0 || b1 === 1) &&
      (b0 === 0 || b0 === 1);
    const val = valid ? (b3 << 3) | (b2 << 2) | (b1 << 1) | b0 : -1;
    const segColor = comp.props.color ?? '#22c55e';
    drawSevenSegmentDigit(ctx, 14, 0, val, segColor);
  } else if (comp.type === 'SEVEN_SEG_2' || comp.type === 'SEVEN_SEG_4') {
    const digitCount = comp.type === 'SEVEN_SEG_2' ? 2 : 4;
    const segColor = comp.props.color ?? '#22c55e';

    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : isHovered ? '#64748b' : '#334155';
    ctx.stroke();

    for (let idx = 0; idx < digitCount; idx++) {
      const digit = digitCount - 1 - idx; // MSB digit on the left
      const startX = idx * 5 + 1;
      const dcx = (startX + 1.5) * GRID_SIZE - width / 2;
      const dcy = -12;

      const b3 = snapshot.pinValues[pinKey(comp.id, `d${digit}_3`)] ?? 0;
      const b2 = snapshot.pinValues[pinKey(comp.id, `d${digit}_2`)] ?? 0;
      const b1 = snapshot.pinValues[pinKey(comp.id, `d${digit}_1`)] ?? 0;
      const b0 = snapshot.pinValues[pinKey(comp.id, `d${digit}_0`)] ?? 0;

      const valid =
        (b3 === 0 || b3 === 1) &&
        (b2 === 0 || b2 === 1) &&
        (b1 === 0 || b1 === 1) &&
        (b0 === 0 || b0 === 1);
      const val = valid ? (b3 << 3) | (b2 << 2) | (b1 << 1) | b0 : -1;

      drawSevenSegmentDigit(ctx, dcx, dcy, val, segColor);

      // Subtle digit group label between bezel and bottom pins
      ctx.fillStyle = '#64748b';
      ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`D${digit}`, dcx, 31);

      // Subtle vertical divider between digits
      if (idx > 0) {
        const divX = idx * 5 * GRID_SIZE - width / 2;
        ctx.save();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(divX, by + 10);
        ctx.lineTo(divX, by + height - 8);
        ctx.stroke();
        ctx.restore();
      }
    }
  } else if (comp.type === 'SUB_IN') {
    const outVal = snapshot.pinValues[pinKey(comp.id, 'out')] ?? (comp.props.value === 1 ? 1 : 0);
    const isOn = outVal === 1;
    const hasStagedVal = staged?.value !== undefined && staged.value !== (comp.props.value === 1 ? 1 : 0);
    // Rounded port tag pointing right toward the pin
    ctx.fillStyle = isOn ? '#1e1b4b' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected || hasStagedVal ? 2.2 : 1.6;
    ctx.strokeStyle = hasStagedVal
      ? '#f59e0b'
      : isSelected
        ? '#60a5fa'
        : isOn
          ? '#818cf8'
          : isHovered
            ? '#6366f1'
            : '#4338ca';
    ctx.stroke();

    // Small direction arrow on right edge inside port
    ctx.fillStyle = isOn ? '#a5b4fc' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(bx + width - 13, -5);
    ctx.lineTo(bx + width - 6, 0);
    ctx.lineTo(bx + width - 13, 5);
    ctx.closePath();
    ctx.fill();

    // Logic value readout
    ctx.fillStyle = LOGIC_COLORS[outVal];
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(outVal), -6, 0.5);

    if (hasStagedVal && staged?.value !== undefined) {
      ctx.save();
      roundRectPath(ctx, bx + width - 27, by - 9, 26, 15, 4);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.fillStyle = '#0b1120';
      ctx.font = '800 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`→${staged.value}`, bx + width - 14, by - 1);
      ctx.restore();
    }
  } else if (comp.type === 'SUB_OUT') {
    const inVal = snapshot.pinValues[pinKey(comp.id, 'in0')] ?? 'Z';
    const isOn = inVal === 1;
    ctx.fillStyle = isOn ? '#1e1b4b' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.6;
    ctx.strokeStyle = isSelected ? '#60a5fa' : isOn ? '#818cf8' : isHovered ? '#6366f1' : '#4338ca';
    ctx.stroke();

    // Small direction arrow on left edge inside port
    ctx.fillStyle = isOn ? '#a5b4fc' : '#64748b';
    ctx.beginPath();
    ctx.moveTo(bx + 6, -5);
    ctx.lineTo(bx + 13, 0);
    ctx.lineTo(bx + 6, 5);
    ctx.closePath();
    ctx.fill();

    // Logic value readout
    ctx.fillStyle = LOGIC_COLORS[inVal];
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(inVal), 6, 0.5);
  } else if (comp.type === 'SUBCIRCUIT') {
    const sub = comp.props.subcircuitId ? subcircuits?.[comp.props.subcircuitId] : undefined;
    const shortTitle = sub ? getSubcircuitShortName(sub) : 'MISSING';
    ctx.fillStyle = '#12152e';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.4 : 1.7;
    ctx.strokeStyle = isSelected
      ? '#60a5fa'
      : isHovered
        ? '#818cf8'
        : sub
          ? '#6366f1'
          : '#ef4444';
    ctx.stroke();

    // Accent header bar
    ctx.save();
    roundRectPath(ctx, bx + 1, by + 1, width - 2, height - 2, 5);
    ctx.clip();
    ctx.fillStyle = sub ? '#312e81' : '#7f1d1d';
    ctx.fillRect(bx, by, width, 18);
    ctx.restore();

    // Short IC name inside header
    ctx.fillStyle = sub ? '#e0e7ff' : '#fecaca';
    ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortTitle, 0, by + 10);

    // Subtle double-click badge hint in footer
    if (isHovered || isSelected) {
      ctx.fillStyle = '#818cf8';
      ctx.font = '600 7.5px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('2× click', 0, by + height - 4);
    }
  } else if (comp.type === 'CLOCK') {
    const outVal = snapshot.pinValues[pinKey(comp.id, 'out')] ?? 0;
    ctx.fillStyle = outVal === 1 ? '#122921' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected ? '#60a5fa' : outVal === 1 ? '#22c55e' : '#334155';
    ctx.stroke();

    // Small square wave icon
    ctx.strokeStyle = outVal === 1 ? '#4ade80' : '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + 12, 2);
    ctx.lineTo(bx + 18, 2);
    ctx.lineTo(bx + 18, -8);
    ctx.lineTo(bx + 26, -8);
    ctx.lineTo(bx + 26, 2);
    ctx.lineTo(bx + 34, 2);
    ctx.lineTo(bx + 34, -8);
    ctx.lineTo(bx + 40, -8);
    ctx.stroke();

    // Frequency readout below square wave
    const freq = comp.props.frequency ?? 1;
    ctx.fillStyle = outVal === 1 ? '#86efac' : '#64748b';
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${freq} Hz`, -8, 12);
  } else {
    // Standard IC rectangle (or IEC 60617 rectangular symbol) for gates & sequential blocks
    const isHC = def.library === '74hc';
    const iec = !isHC && symbolStyle === 'iec' ? getIecSpec(comp.type) : undefined;
    ctx.fillStyle = isHC ? '#0f1b2e' : '#131c31';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    ctx.strokeStyle = isSelected
      ? '#60a5fa'
      : isHovered
        ? '#64748b'
        : isHC
          ? '#0e7490'
          : iec
            ? '#475569'
            : '#334155';
    ctx.stroke();

    // Subtle header tint bar (omitted on crisp IEC 60617 symbols)
    if (!iec) {
      ctx.save();
      roundRectPath(ctx, bx + 1, by + 1, width - 2, height - 2, 5);
      ctx.clip();
      ctx.fillStyle = isHC ? '#134e5e' : '#1a2540';
      ctx.fillRect(bx, by, width, 16);
      ctx.restore();
    }

    // Classic DIP-package semicircle notch at top center for 74HC chips
    if (isHC) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, by + 1, 6, 0, Math.PI, false);
      ctx.fillStyle = '#0b1120';
      ctx.fill();
      ctx.strokeStyle = '#0e7490';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Title text (or IEC 60617 qualifying symbol &, >=1, =1, 1, SR, D, JK, T...)
    ctx.fillStyle = isHC ? '#a5f3fc' : iec ? '#f8fafc' : '#e2e8f0';
    ctx.font = isHC
      ? 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, monospace'
      : iec
        ? 'bold 14px Inter, system-ui, sans-serif'
        : 'bold 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelY = iec
      ? height <= 40
        ? 1
        : by + 14
      : height <= 40
        ? 1
        : isHC
          ? by + 10
          : 0;
    ctx.fillText(iec ? iec.qualifier : def.shortName, 0, labelY);

    // Optional IEC tri-state marker (▽)
    if (iec?.tristate) {
      ctx.save();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx + width - 16, 4);
      ctx.lineTo(bx + width - 8, 4);
      ctx.lineTo(bx + width - 12, 11);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Optional custom label drawn cleanly above component
  // For SUBCIRCUIT blocks, default to showing the subcircuit's full name if no custom label is set
  const displayLabel =
    comp.props.label ||
    (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId
      ? subcircuits?.[comp.props.subcircuitId]?.name
      : undefined);
  if (displayLabel) {
    ctx.save();
    // Keep label upright even if component is rotated
    ctx.rotate((-comp.rotation * Math.PI) / 180);
    const labelY = comp.rotation === 90 || comp.rotation === 270 ? -width / 2 - 12 : -height / 2 - 12;
    ctx.fillStyle = comp.type === 'SUB_IN' || comp.type === 'SUB_OUT' ? '#a5b4fc' : '#94a3b8';
    ctx.font = '600 10.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayLabel, 0, labelY);
    ctx.restore();
  }

  // Pin labels inside rectangle (only for blocks large enough)
  const iecSpec =
    def.library !== '74hc' && symbolStyle === 'iec' ? getIecSpec(comp.type) : undefined;
  ctx.font = '600 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const pin of pins) {
    ctx.fillStyle =
      pin.implicit === 'vcc'
        ? '#4ade80'
        : pin.implicit === 'gnd'
          ? '#64748b'
          : pin.implicit === 'nc'
            ? '#475569'
            : '#94a3b8';
    const lx = pin.gridX * GRID_SIZE - width / 2;
    const ly = pin.gridY * GRID_SIZE - height / 2;
    if (
      comp.type === 'LED' ||
      comp.type === 'PROBE' ||
      comp.type === 'CONST_0' ||
      comp.type === 'CONST_1' ||
      comp.type === 'SWITCH' ||
      comp.type === 'BUTTON' ||
      comp.type === 'DIP_SW_4' ||
      comp.type === 'DIP_SW_8' ||
      comp.type === 'SUB_IN' ||
      comp.type === 'SUB_OUT'
    ) {
      continue;
    }
    if (iecSpec?.hideDefaultGatePinLabels) {
      continue;
    }
    const pinLabelText = iecSpec?.pinLabels?.[pin.id] ?? pin.label;
    if (pin.side === 'left') {
      // Rising-edge clock triangle marker inside flip-flop & counter blocks
      const isClkPin =
        (iecSpec && isIecClockPin(comp.type, pin.id)) ||
        ((comp.type === 'D_FF' || comp.type === 'JK_FF' || comp.type === 'T_FF') &&
          pin.id === 'clk') ||
        (comp.type === 'HC74' && (pin.id === 'clk1' || pin.id === 'clk2')) ||
        (comp.type === 'HC161' && pin.id === 'clk');
      if (isClkPin) {
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(lx + 1, ly - 5);
        ctx.lineTo(lx + 7, ly);
        ctx.lineTo(lx + 1, ly + 5);
        ctx.stroke();
        ctx.restore();
        if (pinLabelText) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(pinLabelText, lx + 11, ly + 0.5);
        }
      } else if (pinLabelText) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(pinLabelText, lx + 8, ly + 0.5);
      }
    } else if (pin.side === 'right' && pinLabelText) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(pinLabelText, lx - 8, ly + 0.5);
    } else if (pin.side === 'bottom' && pinLabelText) {
      const shortLabel = pinLabelText.includes('.')
        ? pinLabelText.split('.')[1]
        : pinLabelText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(shortLabel, lx, ly - 8);
    } else if (pin.side === 'top' && pinLabelText) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(pinLabelText, lx, ly + 8);
    }
  }

  ctx.restore();

  // Draw pins in world space so they stay crisp & exact
  for (const pin of pins) {
    drawPin(ctx, comp, pin, snapshot, hover, subcircuits, symbolStyle);
  }
}

function drawPin(
  ctx: CanvasRenderingContext2D,
  comp: ComponentInstance,
  pin: PinDef,
  snapshot: NetSnapshot,
  hover: HoverTarget,
  subcircuits?: Record<string, SubcircuitDef>,
  symbolStyle: SymbolStyle = 'block',
): void {
  const pos = getPinWorldPosition(comp, pin, subcircuits);
  const side = getPinWorldSide(comp, pin);
  const val: LogicValue = snapshot.pinValues[pinKey(comp.id, pin.id)] ?? 'Z';
  const isHovered =
    hover.kind === 'pin' && hover.componentId === comp.id && hover.pinId === pin.id;

  // Short stub line from pin edge slightly inward
  ctx.save();
  ctx.strokeStyle = pin.implicit === 'nc' ? '#334155' : LOGIC_COLORS[val];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y);
  const stub = 4;
  if (side === 'left') ctx.lineTo(pos.x + stub, pos.y);
  else if (side === 'right') ctx.lineTo(pos.x - stub, pos.y);
  else if (side === 'top') ctx.lineTo(pos.x, pos.y + stub);
  else ctx.lineTo(pos.x, pos.y - stub);
  ctx.stroke();

  // Pin circle (implicit VCC/GND/NC pins show as compact rail/NC pads)
  if (pin.implicit === 'nc') {
    ctx.beginPath();
    ctx.rect(pos.x - 3, pos.y - 3, 6, 6);
    ctx.fillStyle = '#0b1120';
    ctx.fill();
    ctx.strokeStyle = isHovered ? '#94a3b8' : '#475569';
    ctx.lineWidth = isHovered ? 1.8 : 1.1;
    ctx.stroke();
  } else if (pin.implicit) {
    ctx.beginPath();
    ctx.rect(pos.x - 3.5, pos.y - 3.5, 7, 7);
    ctx.fillStyle = pin.implicit === 'vcc' ? '#166534' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = pin.implicit === 'vcc' ? '#22c55e' : '#64748b';
    ctx.lineWidth = isHovered ? 2 : 1.2;
    ctx.stroke();
  } else {
    const isIecBubble = symbolStyle === 'iec' && isIecInvertedPin(comp.type, pin.id);
    if (isIecBubble) {
      // Crisp IEC 60617 output negation bubble ○
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, isHovered ? PIN_RADIUS + 2 : PIN_RADIUS + 0.5, 0, Math.PI * 2);
      ctx.fillStyle = isHovered ? '#f8fafc' : '#0b1120';
      ctx.fill();
      ctx.strokeStyle = isHovered ? '#3b82f6' : LOGIC_COLORS[val];
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, isHovered ? PIN_RADIUS + 2 : PIN_RADIUS - 0.5, 0, Math.PI * 2);
      ctx.fillStyle = isHovered ? '#f8fafc' : LOGIC_COLORS[val];
      ctx.fill();
      ctx.strokeStyle = isHovered ? '#3b82f6' : '#0b1120';
      ctx.lineWidth = isHovered ? 2 : 1.5;
      ctx.stroke();
    }
  }

  // Physical DIP pin number drawn subtly outside the pin edge
  if (pin.pinNumber !== undefined) {
    ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = isHovered ? '#e2e8f0' : '#64748b';
    ctx.textBaseline = 'middle';
    if (side === 'left') {
      ctx.textAlign = 'right';
      ctx.fillText(String(pin.pinNumber), pos.x - 7, pos.y - 6);
    } else if (side === 'right') {
      ctx.textAlign = 'left';
      ctx.fillText(String(pin.pinNumber), pos.x + 7, pos.y - 6);
    } else if (side === 'top') {
      ctx.textAlign = 'left';
      ctx.fillText(String(pin.pinNumber), pos.x + 6, pos.y - 7);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(String(pin.pinNumber), pos.x + 6, pos.y + 8);
    }
  }
  ctx.restore();
}

// Segment bitmasks: [a(top), b(tr), c(br), d(bot), e(bl), f(tl), g(mid)]
const HEX_SEGMENTS: Record<number, number> = {
  0x0: 0b1111110,
  0x1: 0b0110000,
  0x2: 0b1101101,
  0x3: 0b1111001,
  0x4: 0b0110011,
  0x5: 0b1011011,
  0x6: 0b1011111,
  0x7: 0b1110000,
  0x8: 0b1111111,
  0x9: 0b1111011,
  0xa: 0b1110111,
  0xb: 0b0011111,
  0xc: 0b1001110,
  0xd: 0b0111101,
  0xe: 0b1001111,
  0xf: 0b1000111,
  [-1]: 0b0000001, // '-' for unknown/floating
};

function drawSevenSegmentDigit(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  value: number,
  onColor: string,
): void {
  const mask = HEX_SEGMENTS[value] ?? 0b0000001;
  const w = 22;
  const h = 22;
  const t = 4.5;
  const gap = 1.6;

  // Inner dark display bezel
  ctx.save();
  roundRectPath(ctx, cx - w / 2 - 8, cy - h - 10, w + 16, h * 2 + 20, 4);
  ctx.fillStyle = '#070b14';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.stroke();

  const segments: Array<{ bit: number; x: number; y: number; w: number; h: number }> = [
    // a (top)
    { bit: 6, x: cx - w / 2 + gap, y: cy - h - t / 2, w: w - gap * 2, h: t },
    // b (top-right)
    { bit: 5, x: cx + w / 2 - t / 2, y: cy - h + gap, w: t, h: h - gap * 2 },
    // c (bottom-right)
    { bit: 4, x: cx + w / 2 - t / 2, y: cy + gap, w: t, h: h - gap * 2 },
    // d (bottom)
    { bit: 3, x: cx - w / 2 + gap, y: cy + h - t / 2, w: w - gap * 2, h: t },
    // e (bottom-left)
    { bit: 2, x: cx - w / 2 - t / 2, y: cy + gap, w: t, h: h - gap * 2 },
    // f (top-left)
    { bit: 1, x: cx - w / 2 - t / 2, y: cy - h + gap, w: t, h: h - gap * 2 },
    // g (middle)
    { bit: 0, x: cx - w / 2 + gap, y: cy - t / 2, w: w - gap * 2, h: t },
  ];

  for (const seg of segments) {
    const isOn = ((mask >> seg.bit) & 1) === 1;
    roundRectPath(ctx, seg.x, seg.y, seg.w, seg.h, 2);
    if (isOn) {
      ctx.fillStyle = value === -1 ? LOGIC_COLORS.X : onColor;
      ctx.shadowColor = value === -1 ? LOGIC_COLORS.X : onColor;
      ctx.shadowBlur = 9;
    } else {
      ctx.fillStyle = '#151e30';
      ctx.shadowBlur = 0;
    }
    ctx.fill();
  }
  ctx.restore();
}

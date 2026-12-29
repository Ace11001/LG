import type {
  CircuitDocument,
  ComponentInstance,
  SubcircuitDef,
} from './types';
import { GRID_SIZE } from './types';
import {
  COMPONENT_DEFS,
  getComponentBounds,
  getComponentPins,
  getComponentSizePx,
  getPinWorldPosition,
  getPinWorldSide,
} from './components';
import { getSubcircuitShortName } from './subcircuits';
import { computeJunctionDots } from './geometry';
import { getIecSpec, isIecClockPin, isIecInvertedPin } from './iec60617';
import { generateBom, type BomResult } from './bom';

export type ExportDiagramStyle = 'symbolic' | 'wiring';

export interface ExportSchematicOptions {
  /** 'symbolic' = Simbolni načrt (IEC 60617); 'wiring' = Vezalni načrt (74HC DIP wiring) */
  style: ExportDiagramStyle;
  /** Use IEC 60617 qualifying symbols (&, >=1, =1, 1, bubbles, > clock) in symbolic mode */
  iecSymbols: boolean;
  /** Draw faint light-gray alignment dots (off by default for crisp white lab printouts) */
  showGrid: boolean;
  /** Draw crisp black title block at top */
  showTitleBlock: boolean;
  /** Show reference designators (IC1, IC2, G1, SW1...) */
  showDesignators: boolean;
  /** Draw bottom VDD (+5V) & GND (0V) horizontal bus rails with auto-routed IC power drops */
  includePowerRails: boolean;
  /** Route Logic 1 / Logic 0 constant sources cleanly to VDD / GND rails when rails are enabled */
  routeConstantsToRails: boolean;
  /** Append a print-ready BOM table (Spisek uporabljenih elementov) below the schematic */
  includeBomTable: boolean;
  /** Optional subtitle / course line for the title block */
  subtitle?: string;
}

export interface ExportSvgResult {
  svg: string;
  width: number;
  height: number;
  bom: BomResult;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rectIntersectsVerticalSegment(
  rect: { x: number; y: number; width: number; height: number },
  x: number,
  y1: number,
  y2: number,
  margin = 4,
): boolean {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return (
    x >= rect.x - margin &&
    x <= rect.x + rect.width + margin &&
    maxY >= rect.y - margin &&
    minY <= rect.y + rect.height + margin
  );
}

/**
 * Generates a print-ready, white-background, crisp black-line vector SVG
 * suitable for university lab reports (*Simbolni načrt* & *Vezalni načrt*).
 */
export function exportCircuitToSvg(
  doc: CircuitDocument,
  options: ExportSchematicOptions,
): ExportSvgResult {
  const bom = generateBom(doc);
  const subcircuits = doc.subcircuits;
  const isWiring = options.style === 'wiring';
  const usePowerRails = options.includePowerRails && (isWiring || doc.mode === '74hc');
  const routeConsts = usePowerRails && options.routeConstantsToRails;

  // Compute bounding box of all components and wires
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const compBoundsMap = new Map<
    string,
    { x: number; y: number; width: number; height: number }
  >();

  for (const comp of doc.components) {
    const b = getComponentBounds(comp, subcircuits);
    compBoundsMap.set(comp.id, b);
    minX = Math.min(minX, b.x - 16);
    minY = Math.min(minY, b.y - 24);
    maxX = Math.max(maxX, b.x + b.width + 16);
    maxY = Math.max(maxY, b.y + b.height + 16);
  }

  for (const wire of doc.wires) {
    for (const pt of wire.points) {
      minX = Math.min(minX, pt.x - 10);
      minY = Math.min(minY, pt.y - 10);
      maxX = Math.max(maxX, pt.x + 10);
      maxY = Math.max(maxY, pt.y + 10);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 480;
    maxY = 260;
  }

  const padLeft = usePowerRails ? 88 : 48;
  const padRight = 56;
  const padTop = 36;
  const padBottom = 36;
  const titleHeight = options.showTitleBlock ? 54 : 0;
  const railExtraBottom = usePowerRails ? 92 : 0;

  const schematicW = Math.max(460, Math.ceil(maxX - minX));
  const schematicH = Math.max(200, Math.ceil(maxY - minY));

  const bomRowH = 22;
  const bomHeaderH = 44;
  const bomHeight =
    options.includeBomTable && bom.items.length > 0
      ? bomHeaderH + bom.items.length * bomRowH + 28
      : 0;

  const totalW = Math.max(620, schematicW + padLeft + padRight);
  const schematicAreaH = schematicH + padTop + padBottom + railExtraBottom;
  const totalH = titleHeight + schematicAreaH + bomHeight;

  // World-to-SVG offset so schematic is cleanly centered horizontally
  const offsetX = Math.round((totalW - schematicW) / 2 - minX + (usePowerRails ? 18 : 0));
  const offsetY = Math.round(titleHeight + padTop - minY);

  const vddRailY = Math.round(maxY + offsetY + 42);
  const gndRailY = Math.round(maxY + offsetY + 72);
  const railLeftX = Math.max(24, Math.round(minX + offsetX - 30));
  const railRightX = Math.min(totalW - 24, Math.round(maxX + offsetX + 26));

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="Inter, 'Segoe UI', system-ui, Arial, sans-serif">`,
  );
  // Print-ready pure white background
  out.push(`<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#ffffff" />`);
  // Crisp outer frame border
  out.push(
    `<rect x="8" y="8" width="${totalW - 16}" height="${totalH - 16}" fill="none" stroke="#111827" stroke-width="1.2" />`,
  );

  // Optional Title Block
  if (options.showTitleBlock) {
    const styleLabel = isWiring
      ? 'Vezalni načrt (74HC DIP)'
      : options.iecSymbols
        ? 'Simbolni načrt (IEC 60617)'
        : 'Simbolni načrt';
    const subtitle = options.subtitle?.trim() || `${styleLabel} · DLLS`;
    const dateStr = new Date().toISOString().slice(0, 10);
    out.push(
      `<line x1="8" y1="${titleHeight + 8}" x2="${totalW - 8}" y2="${titleHeight + 8}" stroke="#111827" stroke-width="1.2" />`,
    );
    out.push(
      `<text x="22" y="33" font-size="16" font-weight="700" fill="#111827">${escapeXml(doc.name || 'Untitled Circuit')}</text>`,
    );
    out.push(
      `<text x="22" y="50" font-size="11" fill="#4b5563">${escapeXml(subtitle)}</text>`,
    );
    out.push(
      `<text x="${totalW - 22}" y="33" text-anchor="end" font-size="11" font-family="ui-monospace, Consolas, monospace" fill="#374151">${bom.totalComponents} parts · ${bom.totalWires} wires</text>`,
    );
    out.push(
      `<text x="${totalW - 22}" y="50" text-anchor="end" font-size="10.5" font-family="ui-monospace, Consolas, monospace" fill="#6b7280">${dateStr}</text>`,
    );
  }

  // Optional subtle print alignment dot grid
  if (options.showGrid) {
    out.push('<g fill="#d1d5db">');
    const gxStart = Math.floor(minX / GRID_SIZE) * GRID_SIZE;
    const gyStart = Math.floor(minY / GRID_SIZE) * GRID_SIZE;
    for (let gx = gxStart; gx <= maxX; gx += GRID_SIZE) {
      for (let gy = gyStart; gy <= maxY; gy += GRID_SIZE) {
        out.push(`<circle cx="${gx + offsetX}" cy="${gy + offsetY}" r="0.8" />`);
      }
    }
    out.push('</g>');
  }

  // 1. Signal Wires (crisp solid black orthogonal polylines)
  out.push('<g id="wires" fill="none" stroke="#111827" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">');
  for (const wire of doc.wires) {
    if (wire.points.length < 2) continue;
    const pts = wire.points
      .map((p) => `${Math.round((p.x + offsetX) * 10) / 10},${Math.round((p.y + offsetY) * 10) / 10}`)
      .join(' ');
    out.push(`<polyline points="${pts}" />`);
  }
  out.push('</g>');

  // 2. Wire Junction Dots (T-junctions & 3+ branches)
  const junctions = computeJunctionDots(doc.wires);
  if (junctions.length > 0) {
    out.push('<g id="junctions" fill="#111827">');
    for (const pt of junctions) {
      out.push(`<circle cx="${pt.x + offsetX}" cy="${pt.y + offsetY}" r="3.4" />`);
    }
    out.push('</g>');
  }

  // 3. Optional Bottom VDD (+5V) & GND (0V) Bus Rails + Auto-Routed Drops
  if (usePowerRails) {
    out.push('<g id="power-rails">');
    // VDD horizontal bus rail
    out.push(
      `<line x1="${railLeftX}" y1="${vddRailY}" x2="${railRightX}" y2="${vddRailY}" stroke="#111827" stroke-width="2.2" />`,
    );
    out.push(
      `<text x="${railLeftX - 6}" y="${vddRailY + 4}" text-anchor="end" font-size="10.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">VDD (+5V)</text>`,
    );

    // GND horizontal bus rail + IEC ground symbol at right end
    out.push(
      `<line x1="${railLeftX}" y1="${gndRailY}" x2="${railRightX}" y2="${gndRailY}" stroke="#111827" stroke-width="2.2" />`,
    );
    out.push(
      `<text x="${railLeftX - 6}" y="${gndRailY + 4}" text-anchor="end" font-size="10.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">GND (0V)</text>`,
    );
    // Ground symbol at right end of GND rail
    const gx = railRightX + 10;
    out.push(
      `<polyline points="${railRightX},${gndRailY} ${gx},${gndRailY} ${gx},${gndRailY + 8}" fill="none" stroke="#111827" stroke-width="1.6" />`,
    );
    out.push(`<line x1="${gx - 7}" y1="${gndRailY + 8}" x2="${gx + 7}" y2="${gndRailY + 8}" stroke="#111827" stroke-width="1.8" />`);
    out.push(`<line x1="${gx - 4.5}" y1="${gndRailY + 11.5}" x2="${gx + 4.5}" y2="${gndRailY + 11.5}" stroke="#111827" stroke-width="1.4" />`);
    out.push(`<line x1="${gx - 2}" y1="${gndRailY + 15}" x2="${gx + 2}" y2="${gndRailY + 15}" stroke="#111827" stroke-width="1.2" />`);

    // Track used drop X columns so multiple vertical drops stay visually separated
    const usedDropXs: number[] = [];
    const pickClearDropX = (preferredX: number, dir: -1 | 1): number => {
      let x = preferredX;
      for (let attempt = 0; attempt < 12; attempt++) {
        if (!usedDropXs.some((ux) => Math.abs(ux - x) < 7)) {
          usedDropXs.push(x);
          return x;
        }
        x += dir * 8;
      }
      usedDropXs.push(x);
      return x;
    };

    // Route implicit VCC & GND pins of all 74HC chips down to VDD / GND rails
    for (const comp of doc.components) {
      const pins = getComponentPins(comp, subcircuits);
      for (const pin of pins) {
        if (pin.implicit !== 'vcc' && pin.implicit !== 'gnd') continue;
        const pos = getPinWorldPosition(comp, pin, subcircuits);
        const side = getPinWorldSide(comp, pin);
        const sx = pos.x + offsetX;
        const sy = pos.y + offsetY;
        const targetRailY = pin.implicit === 'vcc' ? vddRailY : gndRailY;
        const dir: -1 | 1 = side === 'left' ? -1 : 1;
        const baseOut = sx + dir * 18;
        const dropX = pickClearDropX(baseOut, dir);

        // Check if dropping straight down would cross another component body
        const worldDropX = dropX - offsetX;
        const blocked = doc.components.some((other) => {
          if (other.id === comp.id) return false;
          const ob = compBoundsMap.get(other.id)!;
          return rectIntersectsVerticalSegment(ob, worldDropX, pos.y, targetRailY - offsetY, 3);
        });

        if (!blocked) {
          out.push(
            `<polyline points="${sx},${sy} ${dropX},${sy} ${dropX},${targetRailY}" fill="none" stroke="#374151" stroke-width="1.25" stroke-dasharray="${pin.implicit === 'vcc' ? 'none' : 'none'}" />`,
          );
          out.push(`<circle cx="${dropX}" cy="${targetRailY}" r="2.8" fill="#111827" />`);
        } else {
          // Draw clean local rail tie symbol if another IC sits directly underneath
          const stubX = sx + dir * 14;
          out.push(`<line x1="${sx}" y1="${sy}" x2="${stubX}" y2="${sy}" stroke="#111827" stroke-width="1.35" />`);
          if (pin.implicit === 'vcc') {
            out.push(`<line x1="${stubX}" y1="${sy - 6}" x2="${stubX}" y2="${sy + 6}" stroke="#111827" stroke-width="2" />`);
            out.push(
              `<text x="${stubX + dir * 4}" y="${sy + 3}" text-anchor="${dir > 0 ? 'start' : 'end'}" font-size="8.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">VDD</text>`,
            );
          } else {
            out.push(`<polyline points="${stubX},${sy} ${stubX},${sy + 6}" fill="none" stroke="#111827" stroke-width="1.35" />`);
            out.push(`<line x1="${stubX - 5}" y1="${sy + 6}" x2="${stubX + 5}" y2="${sy + 6}" stroke="#111827" stroke-width="1.6" />`);
            out.push(`<line x1="${stubX - 3}" y1="${sy + 9}" x2="${stubX + 3}" y2="${sy + 9}" stroke="#111827" stroke-width="1.2" />`);
          }
        }
      }
    }

    // Route Logic 1 / Logic 0 constant sources to VDD / GND rails when enabled
    if (routeConsts) {
      for (const comp of doc.components) {
        if (comp.type !== 'CONST_1' && comp.type !== 'CONST_0') continue;
        const pin = getComponentPins(comp, subcircuits)[0];
        if (!pin) continue;
        const pos = getPinWorldPosition(comp, pin, subcircuits);
        const sx = pos.x + offsetX;
        const sy = pos.y + offsetY;
        const isVdd = comp.type === 'CONST_1';
        const targetRailY = isVdd ? vddRailY : gndRailY;
        const dropX = pickClearDropX(sx - 12, -1);
        const worldDropX = dropX - offsetX;

        const blocked = doc.components.some((other) => {
          if (other.id === comp.id) return false;
          if (other.type === 'CONST_0' || other.type === 'CONST_1') return false;
          const ob = compBoundsMap.get(other.id)!;
          return rectIntersectsVerticalSegment(ob, worldDropX, pos.y, targetRailY - offsetY, 3);
        });

        if (!blocked) {
          out.push(
            `<polyline points="${sx},${sy} ${dropX},${sy} ${dropX},${targetRailY}" fill="none" stroke="#111827" stroke-width="1.5" />`,
          );
          out.push(`<circle cx="${dropX}" cy="${targetRailY}" r="3" fill="#111827" />`);
          out.push(
            `<text x="${dropX - 4}" y="${sy - 4}" text-anchor="end" font-size="8.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#374151" stroke="#ffffff" stroke-width="3" paint-order="stroke">${isVdd ? 'VDD' : 'GND'}</text>`,
          );
        } else {
          // Local IEC rail tie symbol
          const tx = sx - 14;
          out.push(`<line x1="${tx}" y1="${sy}" x2="${sx}" y2="${sy}" stroke="#111827" stroke-width="1.5" />`);
          if (isVdd) {
            out.push(`<line x1="${tx}" y1="${sy - 7}" x2="${tx}" y2="${sy + 7}" stroke="#111827" stroke-width="2.2" />`);
            out.push(
              `<text x="${tx - 4}" y="${sy + 3.5}" text-anchor="end" font-size="9.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">VDD</text>`,
            );
          } else {
            out.push(`<polyline points="${tx},${sy} ${tx},${sy + 7}" fill="none" stroke="#111827" stroke-width="1.5" />`);
            out.push(`<line x1="${tx - 6}" y1="${sy + 7}" x2="${tx + 6}" y2="${sy + 7}" stroke="#111827" stroke-width="1.8" />`);
            out.push(`<line x1="${tx - 3.5}" y1="${sy + 10.5}" x2="${tx + 3.5}" y2="${sy + 10.5}" stroke="#111827" stroke-width="1.3" />`);
            out.push(
              `<text x="${tx - 7}" y="${sy + 3}" text-anchor="end" font-size="9" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">GND</text>`,
            );
          }
        }
      }
    }
    out.push('</g>');
  }

  // 4. Components
  out.push('<g id="components">');
  for (const comp of doc.components) {
    if (routeConsts && (comp.type === 'CONST_0' || comp.type === 'CONST_1')) {
      continue; // Rendered as clean VDD/GND rail ties above
    }
    out.push(
      renderComponentSvg(
        comp,
        offsetX,
        offsetY,
        options,
        bom.designators[comp.id],
        subcircuits,
      ),
    );
  }
  out.push('</g>');

  // 5. Optional Embedded BOM Table (Spisek uporabljenih elementov)
  if (options.includeBomTable && bom.items.length > 0) {
    const tableTop = titleHeight + schematicAreaH;
    const tableLeft = 20;
    const tableW = totalW - 40;

    out.push('<g id="bom-table">');
    out.push(
      `<line x1="8" y1="${tableTop}" x2="${totalW - 8}" y2="${tableTop}" stroke="#111827" stroke-width="1.2" />`,
    );
    out.push(
      `<text x="${tableLeft}" y="${tableTop + 20}" font-size="11.5" font-weight="700" fill="#111827">Spisek uporabljenih elementov (Parts List / BOM)</text>`,
    );

    const cols = [
      { label: '#', x: tableLeft + 6, anchor: 'start' },
      { label: 'Part', x: tableLeft + 34, anchor: 'start' },
      { label: 'Description', x: tableLeft + 148, anchor: 'start' },
      { label: 'Package', x: tableLeft + Math.round(tableW * 0.56), anchor: 'start' },
      { label: 'Designators', x: tableLeft + Math.round(tableW * 0.69), anchor: 'start' },
      { label: 'Qty', x: tableLeft + tableW - 8, anchor: 'end' },
    ];

    const headerY = tableTop + 28;
    out.push(
      `<rect x="${tableLeft}" y="${headerY}" width="${tableW}" height="20" fill="#f3f4f6" stroke="#111827" stroke-width="0.9" />`,
    );
    for (const col of cols) {
      out.push(
        `<text x="${col.x}" y="${headerY + 13.5}" text-anchor="${col.anchor}" font-size="9.5" font-weight="700" fill="#111827">${col.label}</text>`,
      );
    }

    bom.items.forEach((item, idx) => {
      const ry = headerY + 20 + idx * bomRowH;
      out.push(
        `<rect x="${tableLeft}" y="${ry}" width="${tableW}" height="${bomRowH}" fill="${idx % 2 === 1 ? '#f9fafb' : '#ffffff'}" stroke="#d1d5db" stroke-width="0.7" />`,
      );
      const descWithUsage = item.utilization
        ? `${item.description} (${item.utilization})`
        : item.description;
      const values = [
        String(idx + 1),
        item.part,
        descWithUsage,
        item.packageType,
        item.designators.join(', '),
        String(item.quantity),
      ];
      cols.forEach((col, ci) => {
        out.push(
          `<text x="${col.x}" y="${ry + 14.5}" text-anchor="${col.anchor}" font-size="9.5" font-family="${ci === 1 || ci === 4 || ci === 5 ? 'ui-monospace, Consolas, monospace' : 'inherit'}" fill="#111827">${escapeXml(values[ci])}</text>`,
        );
      });
    });

    out.push('</g>');
  }

  out.push('</svg>');

  return {
    svg: out.join('\n'),
    width: totalW,
    height: totalH,
    bom,
  };
}

function renderComponentSvg(
  comp: ComponentInstance,
  offsetX: number,
  offsetY: number,
  options: ExportSchematicOptions,
  designator: string | undefined,
  subcircuits?: Record<string, SubcircuitDef>,
): string {
  const def = COMPONENT_DEFS[comp.type];
  const { width, height } = getComponentSizePx(comp, subcircuits);
  const pins = getComponentPins(comp, subcircuits);
  const cx = comp.x + width / 2 + offsetX;
  const cy = comp.y + height / 2 + offsetY;
  const bx = -width / 2;
  const by = -height / 2;

  const isHC = def.library === '74hc';
  const useIec = options.style === 'symbolic' && options.iecSymbols && !isHC;
  const iec = useIec ? getIecSpec(comp.type) : undefined;

  const parts: string[] = [];
  parts.push(`<g transform="translate(${cx}, ${cy}) rotate(${comp.rotation})">`);

  // Body geometry
  if (comp.type === 'PROBE') {
    const tipX = bx + 2;
    const shoulderX = bx + 11;
    const rightX = bx + width - 1;
    const topY = -11;
    const botY = 11;
    parts.push(
      `<polygon points="${tipX},0 ${shoulderX},${topY} ${rightX},${topY} ${rightX},${botY} ${shoulderX},${botY}" fill="#ffffff" stroke="#111827" stroke-width="1.6" />`,
    );
    parts.push(
      `<text x="${(shoulderX + rightX) / 2}" y="3.5" text-anchor="middle" font-size="9" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">TP</text>`,
    );
  } else if (comp.type === 'LED') {
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="4" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    parts.push(
      `<circle cx="6" cy="0" r="10" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    // Classic LED indicator cross/arrows
    parts.push(
      `<line x1="0" y1="-6" x2="12" y2="6" stroke="#111827" stroke-width="1.1" />`,
    );
    parts.push(
      `<line x1="12" y1="-6" x2="0" y2="6" stroke="#111827" stroke-width="1.1" />`,
    );
  } else if (comp.type === 'SWITCH' || comp.type === 'BUTTON') {
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    // Clean schematic switch / pushbutton symbol inside box
    parts.push(
      `<circle cx="${bx + 15}" cy="2" r="2.2" fill="#111827" />`,
    );
    parts.push(
      `<circle cx="${bx + 41}" cy="2" r="2.2" fill="#111827" />`,
    );
    parts.push(
      `<line x1="${bx + 15}" y1="2" x2="${bx + 39}" y2="-8" stroke="#111827" stroke-width="1.6" />`,
    );
  } else if (comp.type === 'DIP_SW_4' || comp.type === 'DIP_SW_8') {
    const count = comp.type === 'DIP_SW_4' ? 4 : 8;
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.6" />`,
    );
    for (let i = 0; i < count; i++) {
      const ry = (i + 1) * GRID_SIZE - height / 2;
      parts.push(
        `<text x="${bx + 12}" y="${ry + 3.5}" text-anchor="middle" font-size="9" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${i}</text>`,
      );
      parts.push(
        `<rect x="${bx + 22}" y="${ry - 5}" width="36" height="10" rx="2" fill="#f9fafb" stroke="#111827" stroke-width="1" />`,
      );
      parts.push(
        `<rect x="${bx + 24}" y="${ry - 3.5}" width="14" height="7" rx="1" fill="#111827" />`,
      );
    }
  } else if (comp.type === 'CONST_0' || comp.type === 'CONST_1') {
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    parts.push(
      `<text x="-4" y="4.5" text-anchor="middle" font-size="13" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${comp.type === 'CONST_1' ? '1' : '0'}</text>`,
    );
  } else if (comp.type === 'CLOCK') {
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    parts.push(
      `<polyline points="${bx + 12},4 ${bx + 18},4 ${bx + 18},-7 ${bx + 28},-7 ${bx + 28},4 ${bx + 38},4 ${bx + 38},-7 ${bx + 46},-7" fill="none" stroke="#111827" stroke-width="1.5" />`,
    );
    parts.push(
      `<text x="-8" y="14" text-anchor="middle" font-size="8.5" font-family="ui-monospace, Consolas, monospace" fill="#374151">${comp.props.frequency ?? 1} Hz</text>`,
    );
  } else if (comp.type === 'SEVEN_SEG' || comp.type === 'SEVEN_SEG_2' || comp.type === 'SEVEN_SEG_4') {
    const digitCount = comp.type === 'SEVEN_SEG_4' ? 4 : comp.type === 'SEVEN_SEG_2' ? 2 : 1;
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.6" />`,
    );
    parts.push(
      `<text x="${digitCount === 1 ? 10 : 0}" y="${digitCount === 1 ? 4 : -6}" text-anchor="middle" font-size="12" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${digitCount === 1 ? '7-SEG' : `${digitCount}×7-SEG`}</text>`,
    );
  } else if (comp.type === 'SUB_IN' || comp.type === 'SUB_OUT') {
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" rx="3" fill="#ffffff" stroke="#111827" stroke-width="1.5" />`,
    );
    parts.push(
      `<text x="0" y="3.5" text-anchor="middle" font-size="10" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${comp.type === 'SUB_IN' ? 'IN' : 'OUT'}</text>`,
    );
  } else if (comp.type === 'SUBCIRCUIT') {
    const sub = comp.props.subcircuitId ? subcircuits?.[comp.props.subcircuitId] : undefined;
    const title = sub ? getSubcircuitShortName(sub) : 'IC';
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" fill="#ffffff" stroke="#111827" stroke-width="1.8" />`,
    );
    parts.push(
      `<text x="0" y="${by + 14}" text-anchor="middle" font-size="11" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${escapeXml(title)}</text>`,
    );
  } else if (isHC) {
    // Authentic DIP package outline with top semicircle notch
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" fill="#ffffff" stroke="#111827" stroke-width="1.8" />`,
    );
    // Top notch arc
    parts.push(
      `<path d="M -7,${by} A 7,7 0 0,0 7,${by}" fill="#ffffff" stroke="#111827" stroke-width="1.4" />`,
    );
    parts.push(
      `<text x="0" y="${by + 19}" text-anchor="middle" font-size="10.5" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#111827">${escapeXml(def.shortName)}</text>`,
    );
  } else {
    // Standard IEC 60617 or clean rectangular logic symbol
    parts.push(
      `<rect x="${bx}" y="${by}" width="${width}" height="${height}" fill="#ffffff" stroke="#111827" stroke-width="1.8" />`,
    );
    const symbolText = iec ? iec.qualifier : def.shortName;
    const textY = iec
      ? height <= 40
        ? 4
        : by + 16
      : height <= 40
        ? 4
        : 4;
    parts.push(
      `<text x="0" y="${textY}" text-anchor="middle" font-size="${iec ? 14 : 11.5}" font-weight="700" font-family="${iec ? 'Inter, Arial, sans-serif' : 'ui-monospace, Consolas, monospace'}" fill="#111827">${escapeXml(symbolText)}</text>`,
    );
    // Optional IEC tri-state marker (▽)
    if (iec?.tristate) {
      parts.push(
        `<polygon points="${bx + width - 16},4 ${bx + width - 8},4 ${bx + width - 12},11" fill="none" stroke="#111827" stroke-width="1.3" />`,
      );
    }
  }

  // Pin labels & IEC dynamic clock triangles inside the block
  const skipInnerLabels =
    comp.type === 'LED' ||
    comp.type === 'PROBE' ||
    comp.type === 'CONST_0' ||
    comp.type === 'CONST_1' ||
    comp.type === 'SWITCH' ||
    comp.type === 'BUTTON' ||
    comp.type === 'DIP_SW_4' ||
    comp.type === 'DIP_SW_8' ||
    comp.type === 'CLOCK' ||
    comp.type === 'SUB_IN' ||
    comp.type === 'SUB_OUT';

  if (!skipInnerLabels) {
    for (const pin of pins) {
      const lx = pin.gridX * GRID_SIZE - width / 2;
      const ly = pin.gridY * GRID_SIZE - height / 2;

      const showClkTri =
        (useIec && isIecClockPin(comp.type, pin.id)) ||
        (!useIec &&
          (((comp.type === 'D_FF' || comp.type === 'JK_FF' || comp.type === 'T_FF') &&
            pin.id === 'clk') ||
            (comp.type === 'HC74' && (pin.id === 'clk1' || pin.id === 'clk2')) ||
            (comp.type === 'HC161' && pin.id === 'clk')));

      if (showClkTri && pin.side === 'left') {
        parts.push(
          `<polyline points="${lx},${ly - 5} ${lx + 7},${ly} ${lx},${ly + 5}" fill="none" stroke="#111827" stroke-width="1.4" />`,
        );
      }

      if (iec?.hideDefaultGatePinLabels) continue;

      const rawLabel = iec?.pinLabels?.[pin.id] ?? pin.label;
      if (!rawLabel) continue;
      const textFill = pin.implicit === 'nc' ? '#9ca3af' : '#111827';
      const fontSize = isHC ? 8 : 8.5;

      if (pin.side === 'left') {
        const xOff = showClkTri ? 10 : 5;
        parts.push(
          `<text x="${lx + xOff}" y="${ly + 3}" text-anchor="start" font-size="${fontSize}" font-family="ui-monospace, Consolas, monospace" fill="${textFill}">${escapeXml(rawLabel)}</text>`,
        );
      } else if (pin.side === 'right') {
        parts.push(
          `<text x="${lx - 5}" y="${ly + 3}" text-anchor="end" font-size="${fontSize}" font-family="ui-monospace, Consolas, monospace" fill="${textFill}">${escapeXml(rawLabel)}</text>`,
        );
      } else if (pin.side === 'bottom') {
        const shortLabel = rawLabel.includes('.') ? rawLabel.split('.')[1] : rawLabel;
        parts.push(
          `<text x="${lx}" y="${ly - 5}" text-anchor="middle" font-size="${fontSize}" font-family="ui-monospace, Consolas, monospace" fill="${textFill}">${escapeXml(shortLabel)}</text>`,
        );
      } else if (pin.side === 'top') {
        parts.push(
          `<text x="${lx}" y="${ly + 11}" text-anchor="middle" font-size="${fontSize}" font-family="ui-monospace, Consolas, monospace" fill="${textFill}">${escapeXml(rawLabel)}</text>`,
        );
      }
    }
  }

  // Component label + optional Reference Designator (kept upright even when rotated)
  const customLabel =
    comp.props.label?.trim() ||
    (comp.type === 'SUBCIRCUIT' && comp.props.subcircuitId
      ? subcircuits?.[comp.props.subcircuitId]?.name
      : undefined);

  const labelText =
    options.showDesignators && designator
      ? customLabel
        ? `${designator} (${customLabel})`
        : designator
      : customLabel;

  if (labelText) {
    const labelY =
      comp.rotation === 90 || comp.rotation === 270
        ? -width / 2 - 9
        : -height / 2 - 9;
    parts.push(
      `<g transform="rotate(${-comp.rotation})"><text x="0" y="${labelY}" text-anchor="middle" font-size="10" font-weight="700" fill="#111827">${escapeXml(labelText)}</text></g>`,
    );
  }

  parts.push('</g>');

  // Pins in world space (negation bubbles ○, DIP pin numbers, clean pin stubs)
  for (const pin of pins) {
    const pos = getPinWorldPosition(comp, pin, subcircuits);
    const side = getPinWorldSide(comp, pin);
    const px = pos.x + offsetX;
    const py = pos.y + offsetY;
    const isNegated = useIec && isIecInvertedPin(comp.type, pin.id);

    if (isNegated) {
      // IEC 60617 output negation bubble ○ right outside the rectangular outline
      const r = 4;
      let bxPos = px;
      let byPos = py;
      if (side === 'right') bxPos = px + r;
      else if (side === 'left') bxPos = px - r;
      else if (side === 'top') byPos = py - r;
      else byPos = py + r;
      parts.push(
        `<circle cx="${bxPos}" cy="${byPos}" r="${r}" fill="#ffffff" stroke="#111827" stroke-width="1.6" />`,
      );
    } else if (pin.implicit === 'nc') {
      // Subtle cross for Not-Connected DIP pins
      parts.push(
        `<line x1="${px - 2.5}" y1="${py - 2.5}" x2="${px + 2.5}" y2="${py + 2.5}" stroke="#9ca3af" stroke-width="1.1" />`,
      );
      parts.push(
        `<line x1="${px + 2.5}" y1="${py - 2.5}" x2="${px - 2.5}" y2="${py + 2.5}" stroke="#9ca3af" stroke-width="1.1" />`,
      );
    }

    // Physical DIP pin numbers outside the edge
    if (pin.pinNumber !== undefined) {
      const numStr = String(pin.pinNumber);
      if (side === 'left') {
        parts.push(
          `<text x="${px - 5}" y="${py - 3.5}" text-anchor="end" font-size="7.5" font-family="ui-monospace, Consolas, monospace" fill="#374151">${numStr}</text>`,
        );
      } else if (side === 'right') {
        parts.push(
          `<text x="${px + 5}" y="${py - 3.5}" text-anchor="start" font-size="7.5" font-family="ui-monospace, Consolas, monospace" fill="#374151">${numStr}</text>`,
        );
      } else if (side === 'top') {
        parts.push(
          `<text x="${px + 5}" y="${py - 5}" text-anchor="start" font-size="7.5" font-family="ui-monospace, Consolas, monospace" fill="#374151">${numStr}</text>`,
        );
      } else {
        parts.push(
          `<text x="${px + 5}" y="${py + 9}" text-anchor="start" font-size="7.5" font-family="ui-monospace, Consolas, monospace" fill="#374151">${numStr}</text>`,
        );
      }
    }
  }

  return parts.join('\n');
}

/**
 * Renders an exported SVG string onto an offscreen Hi-DPI Canvas and returns a PNG Blob.
 */
export async function renderSvgToPngBlob(
  svg: string,
  width: number,
  height: number,
  scale: 2 | 3 | 4 = 3,
): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to rasterize SVG schematic.'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG encoding failed.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

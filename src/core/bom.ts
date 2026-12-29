import type { CircuitDocument, ComponentInstance, ComponentType } from './types';
import { COMPONENT_DEFS, getComponentPins, getPinWorldPosition } from './components';
import { HC74_INFO } from './hc74Info';
import type { Hc74Type } from './hc74';

export type BomCategory = 'ic' | 'logic' | 'io';

export interface BomItem {
  key: string;
  part: string;
  description: string;
  packageType: string;
  category: BomCategory;
  quantity: number;
  designators: string[];
  /** Optional unit utilization note for multi-gate 74HC chips (e.g. "3/4 gates used") */
  utilization?: string;
}

export interface BomResult {
  items: BomItem[];
  designators: Record<string, string>;
  totalIcs: number;
  totalComponents: number;
  totalWires: number;
}

/** Unit pin groupings for computing gate/FF utilization on multi-unit 74HC DIPs */
const HC74_UNITS: Partial<Record<Hc74Type, { label: string; units: string[][] }>> = {
  HC00: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'y1'],
      ['a2', 'b2', 'y2'],
      ['a3', 'b3', 'y3'],
      ['a4', 'b4', 'y4'],
    ],
  },
  HC02: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'y1'],
      ['a2', 'b2', 'y2'],
      ['a3', 'b3', 'y3'],
      ['a4', 'b4', 'y4'],
    ],
  },
  HC08: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'y1'],
      ['a2', 'b2', 'y2'],
      ['a3', 'b3', 'y3'],
      ['a4', 'b4', 'y4'],
    ],
  },
  HC32: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'y1'],
      ['a2', 'b2', 'y2'],
      ['a3', 'b3', 'y3'],
      ['a4', 'b4', 'y4'],
    ],
  },
  HC86: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'y1'],
      ['a2', 'b2', 'y2'],
      ['a3', 'b3', 'y3'],
      ['a4', 'b4', 'y4'],
    ],
  },
  HC04: {
    label: 'inverters',
    units: [
      ['a1', 'y1'],
      ['a2', 'y2'],
      ['a3', 'y3'],
      ['a4', 'y4'],
      ['a5', 'y5'],
      ['a6', 'y6'],
    ],
  },
  HC10: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'c1', 'y1'],
      ['a2', 'b2', 'c2', 'y2'],
      ['a3', 'b3', 'c3', 'y3'],
    ],
  },
  HC27: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'c1', 'y1'],
      ['a2', 'b2', 'c2', 'y2'],
      ['a3', 'b3', 'c3', 'y3'],
    ],
  },
  HC20: {
    label: 'gates',
    units: [
      ['a1', 'b1', 'c1', 'd1', 'y1'],
      ['a2', 'b2', 'c2', 'd2', 'y2'],
    ],
  },
  HC73: {
    label: 'FFs',
    units: [
      ['j1', 'k1', 'cp1', 'r1', 'q1', 'qn1'],
      ['j2', 'k2', 'cp2', 'r2', 'q2', 'qn2'],
    ],
  },
  HC74: {
    label: 'FFs',
    units: [
      ['d1', 'clk1', 'pre1', 'clr1', 'q1', 'qn1'],
      ['d2', 'clk2', 'pre2', 'clr2', 'q2', 'qn2'],
    ],
  },
  HC139: {
    label: 'decoders',
    units: [
      ['e1', 'a1_0', 'a1_1', 'y1_0', 'y1_1', 'y1_2', 'y1_3'],
      ['e2', 'a2_0', 'a2_1', 'y2_0', 'y2_1', 'y2_2', 'y2_3'],
    ],
  },
  HC153: {
    label: 'muxes',
    units: [
      ['e1', 'i1_0', 'i1_1', 'i1_2', 'i1_3', 'y1'],
      ['e2', 'i2_0', 'i2_1', 'i2_2', 'i2_3', 'y2'],
    ],
  },
  HC390: {
    label: 'counters',
    units: [
      ['cka1', 'ckb1', 'clr1', 'qa1', 'qb1', 'qc1', 'qd1'],
      ['cka2', 'ckb2', 'clr2', 'qa2', 'qb2', 'qc2', 'qd2'],
    ],
  },
};

function designatorPrefix(type: ComponentType): string {
  const def = COMPONENT_DEFS[type];
  if (def.library === '74hc') return 'IC';
  if (type === 'SUBCIRCUIT') return 'U';
  if (type === 'SWITCH' || type === 'DIP_SW_4' || type === 'DIP_SW_8') return 'SW';
  if (type === 'BUTTON') return 'BTN';
  if (type === 'CLOCK') return 'CLK';
  if (type === 'LED') return 'LED';
  if (type === 'PROBE') return 'TP';
  if (type === 'SEVEN_SEG' || type === 'SEVEN_SEG_2' || type === 'SEVEN_SEG_4') return 'DISP';
  if (type === 'SUB_IN' || type === 'SUB_OUT') return 'P';
  if (type === 'CONST_0' || type === 'CONST_1') return 'TIE';
  if (
    type === 'SR_LATCH' ||
    type === 'GATED_SR_LATCH' ||
    type === 'D_LATCH' ||
    type === 'D_FF' ||
    type === 'JK_FF' ||
    type === 'T_FF'
  ) {
    return 'FF';
  }
  if (
    type === 'HALF_ADDER' ||
    type === 'FULL_ADDER' ||
    type === 'MUX2' ||
    type === 'MUX4' ||
    type === 'DEMUX2' ||
    type === 'DEMUX4' ||
    type === 'DECODER2'
  ) {
    return 'U';
  }
  return 'G';
}

/**
 * Deterministically assigns clean schematic reference designators (IC1, IC2, G1, SW1...)
 * ordered left-to-right, top-to-bottom across the canvas.
 */
export function assignDesignators(doc: CircuitDocument): Record<string, string> {
  const sorted = [...doc.components].sort((a, b) => {
    const rowDiff = Math.round(a.y / 60) - Math.round(b.y / 60);
    if (rowDiff !== 0) return rowDiff;
    if (a.x !== b.x) return a.x - b.x;
    return a.id.localeCompare(b.id);
  });

  const counters = new Map<string, number>();
  const result: Record<string, string> = {};

  for (const comp of sorted) {
    const prefix = designatorPrefix(comp.type);
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    result[comp.id] = `${prefix}${next}`;
  }

  return result;
}

/** Finds all wired pin keys ("compId:pinId") in the document */
function collectWiredPins(doc: CircuitDocument): Set<string> {
  const wired = new Set<string>();
  const pointLookup = new Map<string, string[]>();

  for (const comp of doc.components) {
    for (const pin of getComponentPins(comp, doc.subcircuits)) {
      if (pin.implicit) continue;
      const p = getPinWorldPosition(comp, pin, doc.subcircuits);
      const k = `${Math.round(p.x)},${Math.round(p.y)}`;
      const list = pointLookup.get(k) ?? [];
      list.push(`${comp.id}:${pin.id}`);
      pointLookup.set(k, list);
    }
  }

  for (const wire of doc.wires) {
    if (wire.start.kind === 'pin' && wire.start.componentId && wire.start.pinId) {
      wired.add(`${wire.start.componentId}:${wire.start.pinId}`);
    }
    if (wire.end.kind === 'pin' && wire.end.componentId && wire.end.pinId) {
      wired.add(`${wire.end.componentId}:${wire.end.pinId}`);
    }
    if (wire.points.length > 0) {
      const first = wire.points[0];
      const last = wire.points[wire.points.length - 1];
      for (const pt of [first, last]) {
        const matches = pointLookup.get(`${Math.round(pt.x)},${Math.round(pt.y)}`);
        if (matches) {
          for (const pk of matches) wired.add(pk);
        }
      }
    }
  }
  return wired;
}

function countUsedUnits(comp: ComponentInstance, wiredPins: Set<string>): { used: number; total: number; label: string } | null {
  const spec = HC74_UNITS[comp.type as Hc74Type];
  if (!spec) return null;
  let used = 0;
  for (const unitPins of spec.units) {
    if (unitPins.some((pinId) => wiredPins.has(`${comp.id}:${pinId}`))) {
      used++;
    }
  }
  return { used, total: spec.units.length, label: spec.label };
}

/**
 * Generates a grouped Parts List / BOM (Spisek uporabljenih elementov) for lab reports.
 */
export function generateBom(doc: CircuitDocument): BomResult {
  const designators = assignDesignators(doc);
  const wiredPins = collectWiredPins(doc);

  const groups = new Map<
    string,
    {
      item: BomItem;
      usedUnits: number;
      totalUnits: number;
      unitLabel?: string;
    }
  >();

  let totalIcs = 0;

  for (const comp of doc.components) {
    // Skip constant power/ground tie markers from the physical parts list
    if (comp.type === 'CONST_0' || comp.type === 'CONST_1') continue;

    const def = COMPONENT_DEFS[comp.type];
    const des = designators[comp.id];

    let key: string = comp.type;
    let part = def.shortName;
    let description = def.name;
    let packageType = 'Block';
    let category: BomCategory = 'logic';

    if (def.library === '74hc') {
      const info = HC74_INFO[comp.type as Hc74Type];
      part = info?.partNumber ?? def.shortName;
      description = info?.title ?? def.name;
      packageType = info?.packageType ?? 'DIP-14';
      category = 'ic';
      totalIcs++;
    } else if (comp.type === 'SUBCIRCUIT') {
      const subId = comp.props.subcircuitId ?? 'unknown';
      const sub = doc.subcircuits?.[subId];
      key = `SUBCIRCUIT:${subId}`;
      part = sub?.name ?? 'Subcircuit';
      description = sub?.description?.trim() || 'Custom Reusable Subcircuit';
      packageType = 'Subcircuit';
      category = 'ic';
      totalIcs++;
    } else if (def.library === 'shared') {
      part = def.name;
      description = def.category === 'Sources' ? 'Input / Source' : 'Output / Indicator';
      packageType = 'I/O';
      category = 'io';
    } else if (def.configurableInputs) {
      const n = comp.props.inputCount ?? 2;
      key = `${comp.type}:${n}`;
      part = `${def.shortName} (${n}-in)`;
      description = `${n}-Input ${def.name}`;
      packageType = 'IEC Gate';
      category = 'logic';
    } else {
      part = def.name;
      description = `${def.category} Block`;
      packageType = 'IEC Block';
      category = 'logic';
    }

    let entry = groups.get(key);
    if (!entry) {
      entry = {
        item: {
          key,
          part,
          description,
          packageType,
          category,
          quantity: 0,
          designators: [],
        },
        usedUnits: 0,
        totalUnits: 0,
      };
      groups.set(key, entry);
    }

    entry.item.quantity++;
    entry.item.designators.push(des);

    if (def.library === '74hc') {
      const usage = countUsedUnits(comp, wiredPins);
      if (usage) {
        entry.usedUnits += usage.used;
        entry.totalUnits += usage.total;
        entry.unitLabel = usage.label;
      }
    }
  }

  const categoryRank: Record<BomCategory, number> = { ic: 0, logic: 1, io: 2 };
  const items: BomItem[] = Array.from(groups.values())
    .map((g) => {
      if (g.totalUnits > 0 && g.unitLabel) {
        g.item.utilization = `${g.usedUnits}/${g.totalUnits} ${g.unitLabel} used`;
      }
      return g.item;
    })
    .sort((a, b) => {
      const cDiff = categoryRank[a.category] - categoryRank[b.category];
      if (cDiff !== 0) return cDiff;
      return a.part.localeCompare(b.part);
    });

  return {
    items,
    designators,
    totalIcs,
    totalComponents: doc.components.length,
    totalWires: doc.wires.length,
  };
}

/** Formats the BOM as a clean Markdown table ready for lab reports */
export function formatBomMarkdown(bom: BomResult, circuitName?: string): string {
  const heading = circuitName
    ? `### Spisek uporabljenih elementov — ${circuitName}`
    : '### Spisek uporabljenih elementov (Parts List / BOM)';

  if (bom.items.length === 0) {
    return `${heading}\n\n_No components in circuit._`;
  }

  const lines = [
    heading,
    '',
    '| # | Part | Description | Package | Designators | Qty | Notes |',
    '| ---: | :--- | :--- | :--- | :--- | ---: | :--- |',
  ];

  bom.items.forEach((item, idx) => {
    lines.push(
      `| ${idx + 1} | ${item.part} | ${item.description} | ${item.packageType} | ${item.designators.join(', ')} | ${item.quantity} | ${item.utilization ?? ''} |`,
    );
  });

  return lines.join('\n');
}

function csvCell(val: string | number): string {
  const s = String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Formats the BOM as RFC-4180 CSV */
export function formatBomCsv(bom: BomResult): string {
  const rows = [
    ['#', 'Part', 'Description', 'Package', 'Designators', 'Qty', 'Notes'].join(','),
  ];
  bom.items.forEach((item, idx) => {
    rows.push(
      [
        idx + 1,
        item.part,
        item.description,
        item.packageType,
        item.designators.join(' '),
        item.quantity,
        item.utilization ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  });
  return rows.join('\r\n');
}

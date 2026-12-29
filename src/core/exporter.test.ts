import { describe, expect, it } from 'vitest';
import type { CircuitDocument, ComponentInstance, Wire } from './types';
import { COMPONENT_DEFS, getPinWorldPosition } from './components';
import { getIecSpec, isIecClockPin, isIecInvertedPin } from './iec60617';
import { assignDesignators, formatBomCsv, formatBomMarkdown, generateBom } from './bom';
import { exportCircuitToSvg } from './exporter';

function wirePins(
  id: string,
  a: ComponentInstance,
  aPin: string,
  b: ComponentInstance,
  bPin: string,
  midX?: number,
): Wire {
  const pa = getPinWorldPosition(
    a,
    COMPONENT_DEFS[a.type].getPins(a.props).find((p) => p.id === aPin)!,
  );
  const pb = getPinWorldPosition(
    b,
    COMPONENT_DEFS[b.type].getPins(b.props).find((p) => p.id === bPin)!,
  );
  const mx = midX ?? Math.round((pa.x + pb.x) / 2);
  return {
    id,
    points: [pa, { x: mx, y: pa.y }, { x: mx, y: pb.y }, pb],
    start: { kind: 'pin', componentId: a.id, pinId: aPin },
    end: { kind: 'pin', componentId: b.id, pinId: bPin },
  };
}

describe('M4 — IEC 60617 symbols, BOM generator, and Lab-Report SVG exporter', () => {
  it('defines authentic IEC 60617 qualifying symbols, negation bubbles, and clock triangles', () => {
    expect(getIecSpec('AND')?.qualifier).toBe('&');
    expect(getIecSpec('NAND')?.qualifier).toBe('&');
    expect(isIecInvertedPin('NAND', 'out')).toBe(true);
    expect(isIecInvertedPin('AND', 'out')).toBe(false);

    expect(getIecSpec('OR')?.qualifier).toBe('≥1');
    expect(getIecSpec('NOR')?.qualifier).toBe('≥1');
    expect(isIecInvertedPin('NOR', 'out')).toBe(true);

    expect(getIecSpec('XOR')?.qualifier).toBe('=1');
    expect(getIecSpec('XNOR')?.qualifier).toBe('=1');
    expect(isIecInvertedPin('XNOR', 'out')).toBe(true);

    expect(getIecSpec('NOT')?.qualifier).toBe('1');
    expect(isIecInvertedPin('NOT', 'out')).toBe(true);
    expect(getIecSpec('BUFFER')?.qualifier).toBe('1');

    expect(isIecClockPin('D_FF', 'clk')).toBe(true);
    expect(isIecInvertedPin('D_FF', 'qn')).toBe(true);
    expect(isIecClockPin('JK_FF', 'clk')).toBe(true);
    expect(isIecClockPin('T_FF', 'clk')).toBe(true);
  });

  it('generates grouped BOM with 74HC gate utilization, Markdown, and CSV output', () => {
    const sw1: ComponentInstance = { id: 'sw1', type: 'SWITCH', x: 0, y: 0, rotation: 0, props: { label: 'A', value: 0 } };
    const sw2: ComponentInstance = { id: 'sw2', type: 'SWITCH', x: 0, y: 80, rotation: 0, props: { label: 'B', value: 0 } };
    const ic1: ComponentInstance = { id: 'ic1', type: 'HC00', x: 160, y: 0, rotation: 0, props: {} };
    const ic2: ComponentInstance = { id: 'ic2', type: 'HC00', x: 340, y: 0, rotation: 0, props: {} };
    const led: ComponentInstance = { id: 'led1', type: 'LED', x: 520, y: 40, rotation: 0, props: { label: 'Y' } };
    const c1: ComponentInstance = { id: 'c1', type: 'CONST_1', x: 0, y: 160, rotation: 0, props: {} };

    const doc: CircuitDocument = {
      version: 1,
      name: 'Lab 1 NAND',
      mode: '74hc',
      components: [sw1, sw2, ic1, ic2, led, c1],
      wires: [
        wirePins('w1', sw1, 'out', ic1, 'a1'),
        wirePins('w2', sw2, 'out', ic1, 'b1'),
        wirePins('w3', ic1, 'y1', ic1, 'a2'),
        wirePins('w4', c1, 'out', ic1, 'b2'),
        wirePins('w5', ic1, 'y2', ic2, 'a1'),
        wirePins('w6', ic2, 'y1', led, 'in0'),
      ],
    };

    const des = assignDesignators(doc);
    expect(des.ic1).toBe('IC1');
    expect(des.ic2).toBe('IC2');
    expect(des.sw1).toBe('SW1');
    expect(des.led1).toBe('LED1');

    const bom = generateBom(doc);
    expect(bom.totalIcs).toBe(2);
    // CONST_1 is excluded from physical parts list
    expect(bom.items.some((it) => it.part.includes('Logic 1'))).toBe(false);

    const hc00Row = bom.items.find((it) => it.part === '74HC00');
    expect(hc00Row).toBeDefined();
    expect(hc00Row?.quantity).toBe(2);
    expect(hc00Row?.designators).toEqual(['IC1', 'IC2']);
    expect(hc00Row?.packageType).toBe('DIP-14');
    // 2 gates wired on IC1 + 1 gate wired on IC2 = 3/8 gates used
    expect(hc00Row?.utilization).toBe('3/8 gates used');

    const md = formatBomMarkdown(bom, doc.name);
    expect(md).toContain('Spisek uporabljenih elementov');
    expect(md).toContain('| 1 | 74HC00 |');
    expect(md).toContain('3/8 gates used');

    const csv = formatBomCsv(bom);
    expect(csv).toContain('74HC00');
    expect(csv).toContain('IC1 IC2');
  });

  it('exports print-ready IEC 60617 Simbolni načrt SVG with title block, bubbles, and BOM table', () => {
    const sw: ComponentInstance = { id: 'sw', type: 'SWITCH', x: 40, y: 80, rotation: 0, props: { label: 'A & B' } };
    const nand: ComponentInstance = { id: 'g1', type: 'NAND', x: 180, y: 60, rotation: 0, props: { inputCount: 2 } };
    const dff: ComponentInstance = { id: 'ff1', type: 'D_FF', x: 340, y: 60, rotation: 0, props: {} };
    const doc: CircuitDocument = {
      version: 1,
      name: 'Lab 3 <Test>',
      mode: 'standard',
      components: [sw, nand, dff],
      wires: [
        wirePins('w1', sw, 'out', nand, 'in0'),
        wirePins('w2', nand, 'out', dff, 'd'),
      ],
    };

    const res = exportCircuitToSvg(doc, {
      style: 'symbolic',
      iecSymbols: true,
      showGrid: false,
      showTitleBlock: true,
      showDesignators: true,
      includePowerRails: false,
      routeConstantsToRails: false,
      includeBomTable: true,
      subtitle: 'FE — Digitalne strukture',
    });

    expect(res.width).toBeGreaterThanOrEqual(620);
    expect(res.height).toBeGreaterThan(250);
    expect(res.svg).toContain('fill="#ffffff"');
    // Properly escaped XML title and IEC '&' qualifier
    expect(res.svg).toContain('Lab 3 &lt;Test&gt;');
    expect(res.svg).toContain('A &amp; B');
    expect(res.svg).toContain('&amp;</text>');
    // Designators and embedded BOM table
    expect(res.svg).toContain('G1');
    expect(res.svg).toContain('FF1');
    expect(res.svg).toContain('id="bom-table"');
    expect(res.svg).toContain('Spisek uporabljenih elementov');
  });

  it('exports 74HC Vezalni načrt SVG with VDD/GND bottom bus rails and Logic 1/0 rail ties', () => {
    const c1: ComponentInstance = { id: 'c1', type: 'CONST_1', x: 40, y: 40, rotation: 0, props: {} };
    const c0: ComponentInstance = { id: 'c0', type: 'CONST_0', x: 40, y: 120, rotation: 0, props: {} };
    const ic: ComponentInstance = { id: 'ic1', type: 'HC00', x: 200, y: 40, rotation: 0, props: {} };
    const led: ComponentInstance = { id: 'led1', type: 'LED', x: 380, y: 80, rotation: 0, props: { label: 'OUT' } };

    const doc: CircuitDocument = {
      version: 1,
      name: 'Lab 5 Vezalni',
      mode: '74hc',
      components: [c1, c0, ic, led],
      wires: [
        wirePins('w1', c1, 'out', ic, 'a1'),
        wirePins('w2', c0, 'out', ic, 'b1'),
        wirePins('w3', ic, 'y1', led, 'in0'),
      ],
    };

    const res = exportCircuitToSvg(doc, {
      style: 'wiring',
      iecSymbols: true,
      showGrid: false,
      showTitleBlock: true,
      showDesignators: true,
      includePowerRails: true,
      routeConstantsToRails: true,
      includeBomTable: false,
    });

    expect(res.svg).toContain('id="power-rails"');
    expect(res.svg).toContain('VDD (+5V)');
    expect(res.svg).toContain('GND (0V)');
    expect(res.svg).toContain('74HC00');
    expect(res.svg).toContain('IC1');
    // Constants routed cleanly as VDD/GND rail ties instead of boxes
    expect(res.svg).toContain('>VDD</text>');
    expect(res.svg).toContain('>GND</text>');
  });
});

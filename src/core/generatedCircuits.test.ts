import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { CircuitDocument, LogicValue } from './types';
import { pinKey } from './types';
import { SimulationEngine } from './engine';

function loadCircuit(name: string): CircuitDocument {
  const filePath = path.resolve(process.cwd(), 'circuits', name);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as CircuitDocument;
}

function readDigit(snap: Record<string, LogicValue>, compId: string, digit: number): number {
  const b3 = snap[pinKey(compId, `d${digit}_3`)];
  const b2 = snap[pinKey(compId, `d${digit}_2`)];
  const b1 = snap[pinKey(compId, `d${digit}_1`)];
  const b0 = snap[pinKey(compId, `d${digit}_0`)];
  expect(
    [b3, b2, b1, b0].every((v) => v === 0 || v === 1),
    `digit ${digit} got [${b3}, ${b2}, ${b1}, ${b0}]`,
  ).toBe(true);
  return ((b3 as number) << 3) | ((b2 as number) << 2) | ((b1 as number) << 1) | (b0 as number);
}

function setBits(val: number, width: number): Array<0 | 1> {
  return Array.from({ length: width }, (_, i) => (((val >> i) & 1) as 0 | 1));
}

describe('Generated IC circuit files', () => {
  it('4bit-to-bcd.json converts all 16 values (0–15) to exact BCD on SEVEN_SEG_2', () => {
    const doc = loadCircuit('4bit-to-bcd.json');
    const engine = new SimulationEngine();
    const dip = doc.components.find((c) => c.id === 'dip_in')!;

    for (let v = 0; v < 16; v++) {
      dip.props.bits = setBits(v, 4);
      const snap = engine.settle(doc);
      expect(snap.oscillating).toBe(false);
      const tens = readDigit(snap.pinValues, 'seg2', 1);
      const ones = readDigit(snap.pinValues, 'seg2', 0);
      expect(tens * 10 + ones).toBe(v);
    }
  });

  it('8bit-to-bcd.json converts all 256 values (0–255) to exact BCD on SEVEN_SEG_4', () => {
    const doc = loadCircuit('8bit-to-bcd.json');
    const engine = new SimulationEngine();
    const dip = doc.components.find((c) => c.id === 'dip_in')!;

    for (let v = 0; v < 256; v++) {
      dip.props.bits = setBits(v, 8);
      const snap = engine.settle(doc);
      expect(snap.oscillating).toBe(false);
      const d3 = readDigit(snap.pinValues, 'seg4', 3);
      const hundreds = readDigit(snap.pinValues, 'seg4', 2);
      const tens = readDigit(snap.pinValues, 'seg4', 1);
      const ones = readDigit(snap.pinValues, 'seg4', 0);
      expect(d3).toBe(0);
      expect(hundreds * 100 + tens * 10 + ones).toBe(v);
    }
  });

  it('4bit-adder.json exhaustively adds all 256 (A, B) pairs with Cin=0 and Cin=1', () => {
    const doc = loadCircuit('4bit-adder.json');
    const engine = new SimulationEngine();
    const dipA = doc.components.find((c) => c.id === 'dip_a')!;
    const dipB = doc.components.find((c) => c.id === 'dip_b')!;
    const swCin = doc.components.find((c) => c.id === 'sw_cin')!;

    for (const cin of [0, 1] as const) {
      swCin.props.value = cin;
      for (let a = 0; a < 16; a++) {
        dipA.props.bits = setBits(a, 4);
        for (let b = 0; b < 16; b++) {
          dipB.props.bits = setBits(b, 4);
          const snap = engine.settle(doc);
          expect(snap.oscillating).toBe(false);
          const hi = readDigit(snap.pinValues, 'seg2', 1);
          const lo = readDigit(snap.pinValues, 'seg2', 0);
          const expected = a + b + cin;
          expect((hi << 4) | lo).toBe(expected);
          expect(snap.pinValues[pinKey('led_cout', 'in0')]).toBe(expected >= 16 ? 1 : 0);
        }
      }
    }
  });

  it('8bit-adder.json accurately adds boundary and representative 8-bit pairs', () => {
    const doc = loadCircuit('8bit-adder.json');
    const engine = new SimulationEngine();
    const dipA = doc.components.find((c) => c.id === 'dip_a')!;
    const dipB = doc.components.find((c) => c.id === 'dip_b')!;
    const swCin = doc.components.find((c) => c.id === 'sw_cin')!;

    const cases: Array<[number, number, 0 | 1]> = [
      [0, 0, 0],
      [0, 0, 1],
      [1, 1, 0],
      [15, 1, 0],
      [127, 1, 0],
      [128, 128, 0],
      [170, 85, 0],
      [170, 85, 1],
      [255, 0, 0],
      [255, 1, 0],
      [255, 255, 0],
      [255, 255, 1],
      [123, 200, 1],
    ];

    for (const [a, b, cin] of cases) {
      dipA.props.bits = setBits(a, 8);
      dipB.props.bits = setBits(b, 8);
      swCin.props.value = cin;
      const snap = engine.settle(doc);
      expect(snap.oscillating).toBe(false);
      const d3 = readDigit(snap.pinValues, 'seg4', 3);
      const d2 = readDigit(snap.pinValues, 'seg4', 2);
      const d1 = readDigit(snap.pinValues, 'seg4', 1);
      const d0 = readDigit(snap.pinValues, 'seg4', 0);
      const got = (d3 << 12) | (d2 << 8) | (d1 << 4) | d0;
      const expected = a + b + cin;
      expect(got).toBe(expected);
      expect(snap.pinValues[pinKey('led_cout', 'in0')]).toBe(expected >= 256 ? 1 : 0);
    }
  });
});

import type { CircuitDocument, ComponentInstance, Wire } from './types';
import { COMPONENT_DEFS, getPinWorldPosition } from './components';

function pinPos(comp: ComponentInstance, pinId: string) {
  const pin = COMPONENT_DEFS[comp.type].getPins(comp.props).find((p) => p.id === pinId)!;
  return getPinWorldPosition(comp, pin);
}

/**
 * A crisp starter circuit demonstrating a Half-Adder built from XOR + AND,
 * driven by a Toggle Switch and a Clock, plus a Tri-State Buffer demo.
 */
export function createStarterCircuit(): CircuitDocument {
  const swA: ComponentInstance = {
    id: 'sw_a',
    type: 'SWITCH',
    x: 80,
    y: 120,
    rotation: 0,
    props: { label: 'A', value: 1 },
  };
  const clkB: ComponentInstance = {
    id: 'clk_b',
    type: 'CLOCK',
    x: 60,
    y: 220,
    rotation: 0,
    props: { label: 'B / CLK', frequency: 1, value: 0 },
  };
  const xorGate: ComponentInstance = {
    id: 'xor_sum',
    type: 'XOR',
    x: 260,
    y: 100,
    rotation: 0,
    props: { label: 'SUM', inputCount: 2 },
  };
  const andGate: ComponentInstance = {
    id: 'and_carry',
    type: 'AND',
    x: 260,
    y: 220,
    rotation: 0,
    props: { label: 'CARRY', inputCount: 2 },
  };
  const ledSum: ComponentInstance = {
    id: 'led_sum',
    type: 'LED',
    x: 420,
    y: 120,
    rotation: 0,
    props: { label: 'SUM', color: '#22c55e' },
  };
  const ledCarry: ComponentInstance = {
    id: 'led_carry',
    type: 'LED',
    x: 420,
    y: 240,
    rotation: 0,
    props: { label: 'CARRY', color: '#38bdf8' },
  };

  // Tri-state buffer showcase (shows Z high-impedance!)
  const c1: ComponentInstance = {
    id: 'const_1',
    type: 'CONST_1',
    x: 80,
    y: 360,
    rotation: 0,
    props: { label: 'DATA' },
  };
  const swEn: ComponentInstance = {
    id: 'sw_en',
    type: 'SWITCH',
    x: 80,
    y: 420,
    rotation: 0,
    props: { label: 'EN', value: 0 },
  };
  const tri: ComponentInstance = {
    id: 'tri_1',
    type: 'TRISTATE',
    x: 260,
    y: 360,
    rotation: 0,
    props: { label: 'BUS DRV' },
  };
  const probe: ComponentInstance = {
    id: 'prb_1',
    type: 'PROBE',
    x: 420,
    y: 380,
    rotation: 0,
    props: { label: 'BUS' },
  };

  const pSwA = pinPos(swA, 'out');
  const pClkB = pinPos(clkB, 'out');
  const pXorA = pinPos(xorGate, 'in0');
  const pXorB = pinPos(xorGate, 'in1');
  const pXorQ = pinPos(xorGate, 'out');
  const pAndA = pinPos(andGate, 'in0');
  const pAndB = pinPos(andGate, 'in1');
  const pAndQ = pinPos(andGate, 'out');
  const pLedSum = pinPos(ledSum, 'in0');
  const pLedCarry = pinPos(ledCarry, 'in0');

  const pC1 = pinPos(c1, 'out');
  const pSwEn = pinPos(swEn, 'out');
  const pTriA = pinPos(tri, 'in0');
  const pTriEn = pinPos(tri, 'en');
  const pTriQ = pinPos(tri, 'out');
  const pPrb = pinPos(probe, 'in0');

  const wires: Wire[] = [
    // A -> XOR.A
    {
      id: 'w_a_xor',
      points: [pSwA, pXorA],
      start: { kind: 'pin', componentId: swA.id, pinId: 'out' },
      end: { kind: 'pin', componentId: xorGate.id, pinId: 'in0' },
    },
    // A branch -> AND.A (clean T-junction at x=200)
    {
      id: 'w_a_and',
      points: [{ x: 200, y: pSwA.y }, { x: 200, y: pAndA.y }, pAndA],
      start: { kind: 'point' },
      end: { kind: 'pin', componentId: andGate.id, pinId: 'in0' },
    },
    // B/CLK -> AND.B
    {
      id: 'w_b_and',
      points: [pClkB, { x: 220, y: pClkB.y }, { x: 220, y: pAndB.y }, pAndB],
      start: { kind: 'pin', componentId: clkB.id, pinId: 'out' },
      end: { kind: 'pin', componentId: andGate.id, pinId: 'in1' },
    },
    // B/CLK branch -> XOR.B (clean T-junction at x=180)
    {
      id: 'w_b_xor',
      points: [{ x: 180, y: pClkB.y }, { x: 180, y: pXorB.y }, pXorB],
      start: { kind: 'point' },
      end: { kind: 'pin', componentId: xorGate.id, pinId: 'in1' },
    },
    // XOR -> SUM LED
    {
      id: 'w_xor_led',
      points: [pXorQ, pLedSum],
      start: { kind: 'pin', componentId: xorGate.id, pinId: 'out' },
      end: { kind: 'pin', componentId: ledSum.id, pinId: 'in0' },
    },
    // AND -> CARRY LED
    {
      id: 'w_and_led',
      points: [pAndQ, pLedCarry],
      start: { kind: 'pin', componentId: andGate.id, pinId: 'out' },
      end: { kind: 'pin', componentId: ledCarry.id, pinId: 'in0' },
    },
    // Tri-state demo
    {
      id: 'w_c1_tri',
      points: [pC1, pTriA],
      start: { kind: 'pin', componentId: c1.id, pinId: 'out' },
      end: { kind: 'pin', componentId: tri.id, pinId: 'in0' },
    },
    {
      id: 'w_en_tri',
      points: [pSwEn, { x: 200, y: pSwEn.y }, { x: 200, y: pTriEn.y }, pTriEn],
      start: { kind: 'pin', componentId: swEn.id, pinId: 'out' },
      end: { kind: 'pin', componentId: tri.id, pinId: 'en' },
    },
    {
      id: 'w_tri_prb',
      points: [pTriQ, pPrb],
      start: { kind: 'pin', componentId: tri.id, pinId: 'out' },
      end: { kind: 'pin', componentId: probe.id, pinId: 'in0' },
    },
  ];

  return {
    version: 1,
    name: 'Half Adder & Tri-State Demo',
    components: [swA, clkB, xorGate, andGate, ledSum, ledCarry, c1, swEn, tri, probe],
    wires,
  };
}

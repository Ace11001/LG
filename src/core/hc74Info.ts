import type { Hc74Type } from './hc74';

export interface Hc74FunctionTable {
  headers: string[];
  rows: string[][];
  notes?: string[];
}

export interface Hc74ChipInfo {
  type: Hc74Type;
  partNumber: string;
  title: string;
  packageType: 'DIP-14' | 'DIP-16';
  /** True if included in the FE Ljubljana Digitalne strukture lab handbook */
  inFeKit: boolean;
  summary: string;
  warnings: string[];
  /** Human-readable description per pin id */
  pinDescriptions: Record<string, string>;
  functionTable: Hc74FunctionTable;
  wiringTip: string;
}

function quadGatePinDesc(gateName: string): Record<string, string> {
  return {
    a1: `Gate 1 input A (${gateName})`,
    b1: `Gate 1 input B (${gateName})`,
    y1: `Gate 1 output Y = ${gateName}(1A, 1B)`,
    a2: `Gate 2 input A (${gateName})`,
    b2: `Gate 2 input B (${gateName})`,
    y2: `Gate 2 output Y = ${gateName}(2A, 2B)`,
    a3: `Gate 3 input A (${gateName})`,
    b3: `Gate 3 input B (${gateName})`,
    y3: `Gate 3 output Y = ${gateName}(3A, 3B)`,
    a4: `Gate 4 input A (${gateName})`,
    b4: `Gate 4 input B (${gateName})`,
    y4: `Gate 4 output Y = ${gateName}(4A, 4B)`,
    vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
    gnd: 'Ground (0 V, auto-connected in DLLS)',
  };
}

function triple3GatePinDesc(gateName: string): Record<string, string> {
  return {
    a1: `Gate 1 input A (${gateName})`,
    b1: `Gate 1 input B (${gateName})`,
    c1: `Gate 1 input C (${gateName}, note: on right side pin 13)`,
    y1: `Gate 1 output Y (pin 12)`,
    a2: `Gate 2 input A (${gateName})`,
    b2: `Gate 2 input B (${gateName})`,
    c2: `Gate 2 input C (${gateName})`,
    y2: `Gate 2 output Y (pin 6)`,
    a3: `Gate 3 input A (${gateName})`,
    b3: `Gate 3 input B (${gateName})`,
    c3: `Gate 3 input C (${gateName})`,
    y3: `Gate 3 output Y (pin 8)`,
    vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
    gnd: 'Ground (0 V, auto-connected in DLLS)',
  };
}

export const HC74_INFO: Record<Hc74Type, Hc74ChipInfo> = {
  HC00: {
    type: 'HC00',
    partNumber: '74HC00',
    title: 'Quad 2-Input NAND Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Four independent 2-input NAND gates. Universal building block used heavily in Labs 1, 3, and 5 (comparators, gated SR/D latches).',
    warnings: [
      'Unused CMOS inputs should be tied to 0 or 1 on a real breadboard to prevent floating oscillation.',
    ],
    pinDescriptions: quadGatePinDesc('NAND'),
    functionTable: {
      headers: ['nA', 'nB', 'nY'],
      rows: [
        ['0', '0', '1'],
        ['0', '1', '1'],
        ['1', '0', '1'],
        ['1', '1', '0'],
      ],
    },
    wiringTip:
      'To build an inverter from one NAND gate, tie both inputs together (nA = nB) or tie one input to 1.',
  },

  HC02: {
    type: 'HC02',
    partNumber: '74HC02',
    title: 'Quad 2-Input NOR Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Four independent 2-input NOR gates. Universal gate used for minimal NOR realizations (Lab 1b).',
    warnings: [
      'SWAPPED PINOUT compared to 74HC00/08/32/86: outputs (1Y, 2Y, 3Y, 4Y) are on pins 1, 4, 10, and 13 — NOT pins 3, 6, 8, 11!',
    ],
    pinDescriptions: quadGatePinDesc('NOR'),
    functionTable: {
      headers: ['nA', 'nB', 'nY'],
      rows: [
        ['0', '0', '1'],
        ['0', '1', '0'],
        ['1', '0', '0'],
        ['1', '1', '0'],
      ],
    },
    wiringTip:
      'Double-check pin 1 (1Y) vs pin 2/3 (1A/1B) before wiring on a breadboard — mixing up 74HC02 with 74HC00 shorts outputs together.',
  },

  HC04: {
    type: 'HC04',
    partNumber: '74HC04',
    title: 'Hex Inverter (NOT Gate)',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Six independent NOT gates (inverters). Used across nearly every lab for complementing inputs and control signals.',
    warnings: [],
    pinDescriptions: {
      a1: 'Inverter 1 input',
      y1: 'Inverter 1 output (~1A)',
      a2: 'Inverter 2 input',
      y2: 'Inverter 2 output (~2A)',
      a3: 'Inverter 3 input',
      y3: 'Inverter 3 output (~3A)',
      a4: 'Inverter 4 input',
      y4: 'Inverter 4 output (~4A)',
      a5: 'Inverter 5 input',
      y5: 'Inverter 5 output (~5A)',
      a6: 'Inverter 6 input',
      y6: 'Inverter 6 output (~6A)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['nA', 'nY'],
      rows: [
        ['0', '1'],
        ['1', '0'],
      ],
    },
    wiringTip:
      'Inputs and outputs alternate down both sides (1→2, 3→4, 5→6 on the left; 13→12, 11→10, 9→8 on the right).',
  },

  HC08: {
    type: 'HC08',
    partNumber: '74HC08',
    title: 'Quad 2-Input AND Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Four independent 2-input AND gates. Used in Lab 1a (1-bit comparator), Lab 3d/3e (AND-OR hazards), and Lab 6c (00–59 counter reset decode).',
    warnings: [],
    pinDescriptions: quadGatePinDesc('AND'),
    functionTable: {
      headers: ['nA', 'nB', 'nY'],
      rows: [
        ['0', '0', '0'],
        ['0', '1', '0'],
        ['1', '0', '0'],
        ['1', '1', '1'],
      ],
    },
    wiringTip:
      'Shares the standard quad-gate pinout with 74HC00, 74HC32, and 74HC86 (outputs on pins 3, 6, 8, 11).',
  },

  HC10: {
    type: 'HC10',
    partNumber: '74HC10',
    title: 'Triple 3-Input NAND Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Three independent 3-input NAND gates. Ideal for minimal 3-literal product terms in Lab 1b without cascading 2-input gates.',
    warnings: [
      'Gate 1 spans BOTH sides of the DIP: 1A=pin 1, 1B=pin 2, 1C=pin 13, 1Y=pin 12.',
    ],
    pinDescriptions: triple3GatePinDesc('3-NAND'),
    functionTable: {
      headers: ['nA', 'nB', 'nC', 'nY'],
      rows: [
        ['0', 'X', 'X', '1'],
        ['X', '0', 'X', '1'],
        ['X', 'X', '0', '1'],
        ['1', '1', '1', '0'],
      ],
      notes: ['Output is LOW only when all three inputs are HIGH.'],
    },
    wiringTip:
      'Gate 2 is entirely on the left (pins 3, 4, 5 → 6) and Gate 3 is entirely on the right (pins 9, 10, 11 → 8).',
  },

  HC20: {
    type: 'HC20',
    partNumber: '74HC20',
    title: 'Dual 4-Input NAND Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Two independent 4-input NAND gates. Used in Lab 1b when combining four product terms into one final NAND stage.',
    warnings: [
      'Pins 3 and 11 are NC (Not Connected internally) — skip them when wiring.',
    ],
    pinDescriptions: {
      a1: 'Gate 1 input A',
      b1: 'Gate 1 input B',
      nc1: 'Not connected internally (skip)',
      c1: 'Gate 1 input C',
      d1: 'Gate 1 input D',
      y1: 'Gate 1 output Y = ~(1A·1B·1C·1D)',
      a2: 'Gate 2 input A',
      b2: 'Gate 2 input B',
      nc2: 'Not connected internally (skip)',
      c2: 'Gate 2 input C',
      d2: 'Gate 2 input D',
      y2: 'Gate 2 output Y = ~(2A·2B·2C·2D)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['nA', 'nB', 'nC', 'nD', 'nY'],
      rows: [
        ['1', '1', '1', '1', '0'],
        ['any 0', '—', '—', '—', '1'],
      ],
      notes: ['Tie unused inputs to 1 (VCC) if using a 4-input NAND as a 2- or 3-input gate.'],
    },
    wiringTip:
      'Gate 1 occupies pins 1, 2, 4, 5 → 6 on the left; Gate 2 occupies pins 9, 10, 12, 13 → 8 on the right.',
  },

  HC27: {
    type: 'HC27',
    partNumber: '74HC27',
    title: 'Triple 3-Input NOR Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Three independent 3-input NOR gates. Used for minimal 3-literal sum terms in NOR-only designs (Lab 1b).',
    warnings: [
      'Gate 1 spans BOTH sides of the DIP: 1A=pin 1, 1B=pin 2, 1C=pin 13, 1Y=pin 12.',
    ],
    pinDescriptions: triple3GatePinDesc('3-NOR'),
    functionTable: {
      headers: ['nA', 'nB', 'nC', 'nY'],
      rows: [
        ['0', '0', '0', '1'],
        ['1', 'X', 'X', '0'],
        ['X', '1', 'X', '0'],
        ['X', 'X', '1', '0'],
      ],
      notes: ['Output is HIGH only when all three inputs are LOW.'],
    },
    wiringTip:
      'Identical physical pinout to 74HC10. Tie unused inputs to 0 (GND) to use as a 2-input NOR.',
  },

  HC32: {
    type: 'HC32',
    partNumber: '74HC32',
    title: 'Quad 2-Input OR Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Four independent 2-input OR gates. Used in AND-OR/OR-AND combinational circuits and Lab 3d/3e hazard experiments.',
    warnings: [],
    pinDescriptions: quadGatePinDesc('OR'),
    functionTable: {
      headers: ['nA', 'nB', 'nY'],
      rows: [
        ['0', '0', '0'],
        ['0', '1', '1'],
        ['1', '0', '1'],
        ['1', '1', '1'],
      ],
    },
    wiringTip:
      'Shares the standard quad-gate pinout with 74HC00, 74HC08, and 74HC86.',
  },

  HC86: {
    type: 'HC86',
    partNumber: '74HC86',
    title: 'Quad 2-Input XOR Gate',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Four independent 2-input Exclusive-OR gates. Core gate for Half/Full Adders & Subtractors (Lab 1c, 1d) and JK counter excitation logic (Lab 6a).',
    warnings: [],
    pinDescriptions: quadGatePinDesc('XOR'),
    functionTable: {
      headers: ['nA', 'nB', 'nY'],
      rows: [
        ['0', '0', '0'],
        ['0', '1', '1'],
        ['1', '0', '1'],
        ['1', '1', '0'],
      ],
    },
    wiringTip:
      'Tip: tying one XOR input to 1 turns it into an inverter; tying it to 0 makes it a buffer (useful for selectable add/subtract).',
  },

  HC73: {
    type: 'HC73',
    partNumber: '74HC73',
    title: 'Dual JK Flip-Flop with Reset (Negative-Edge)',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Two independent falling-edge triggered JK flip-flops with active-LOW asynchronous reset (~R). Primary memory chip for Lab 6a synchronous counters.',
    warnings: [
      'NON-STANDARD POWER PINS! VCC is Pin 4 and GND is Pin 11 (NOT pins 14 and 7!). Always verify before powering a breadboard.',
      'Negative-edge triggered (updates on HIGH → LOW transition of ~CP).',
      '~R (pins 2, 6) is active-LOW: tie to 1 (VCC) during normal operation, or pull to 0 to force Q = 0.',
    ],
    pinDescriptions: {
      cp1: 'FF1 clock input — falling-edge triggered (HIGH → LOW)',
      r1: 'FF1 async reset (active-LOW: 0 forces 1Q=0, 1~Q=1)',
      k1: 'FF1 synchronous K input',
      vcc: 'Positive supply (+5 V) — NOTE: Pin 4, not Pin 14!',
      cp2: 'FF2 clock input — falling-edge triggered (HIGH → LOW)',
      r2: 'FF2 async reset (active-LOW: 0 forces 2Q=0, 2~Q=1)',
      j2: 'FF2 synchronous J input',
      j1: 'FF1 synchronous J input',
      qn1: 'FF1 inverted output (1~Q)',
      q1: 'FF1 true output (1Q)',
      gnd: 'Ground (0 V) — NOTE: Pin 11, not Pin 7!',
      k2: 'FF2 synchronous K input',
      q2: 'FF2 true output (2Q)',
      qn2: 'FF2 inverted output (2~Q)',
    },
    functionTable: {
      headers: ['n~R', 'n~CP', 'J', 'K', 'Q', '~Q', 'Mode'],
      rows: [
        ['0', 'X', 'X', 'X', '0', '1', 'Async Reset'],
        ['1', '↓', '0', '0', 'q', '~q', 'Hold'],
        ['1', '↓', '0', '1', '0', '1', 'Reset (0)'],
        ['1', '↓', '1', '0', '1', '0', 'Set (1)'],
        ['1', '↓', '1', '1', '~q', 'q', 'Toggle'],
      ],
      notes: ['↓ = HIGH-to-LOW clock edge; q = previous output state.'],
    },
    wiringTip:
      'For a synchronous counter (Lab 6a), connect both 1~CP (pin 1) and 2~CP (pin 5) to the same clock, and tie unused 1~R/2~R to 1.',
  },

  HC74: {
    type: 'HC74',
    partNumber: '74HC74',
    title: 'Dual D Flip-Flop with Set & Reset (Positive-Edge)',
    packageType: 'DIP-14',
    inFeKit: true,
    summary:
      'Two independent rising-edge triggered D flip-flops with active-LOW async Preset (~SD / ~PRE) and Clear (~RD / ~CLR). Used in Lab 6a.',
    warnings: [
      'Both ~1C/~2C (~RD, reset) and ~1P/~2P (~SD, preset) are active-LOW. Tie unused preset/clear pins to 1 (VCC)!',
      'Driving both ~RD = 0 and ~SD = 0 simultaneously forces both Q = 1 and ~Q = 1 (non-complementary state).',
    ],
    pinDescriptions: {
      clr1: 'FF1 async reset / clear (~1RD, active-LOW: 0 forces 1Q=0)',
      d1: 'FF1 synchronous D data input',
      clk1: 'FF1 clock input (1CP, rising-edge LOW → HIGH)',
      pre1: 'FF1 async set / preset (~1SD, active-LOW: 0 forces 1Q=1)',
      q1: 'FF1 true output (1Q)',
      qn1: 'FF1 inverted output (~1Q)',
      clr2: 'FF2 async reset / clear (~2RD, active-LOW: 0 forces 2Q=0)',
      d2: 'FF2 synchronous D data input',
      clk2: 'FF2 clock input (2CP, rising-edge LOW → HIGH)',
      pre2: 'FF2 async set / preset (~2SD, active-LOW: 0 forces 2Q=1)',
      q2: 'FF2 true output (2Q)',
      qn2: 'FF2 inverted output (~2Q)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['~SD (~P)', '~RD (~C)', 'CP', 'D', 'Q', '~Q'],
      rows: [
        ['0', '1', 'X', 'X', '1', '0'],
        ['1', '0', 'X', 'X', '0', '1'],
        ['0', '0', 'X', 'X', '1*', '1*'],
        ['1', '1', '↑', '0', '0', '1'],
        ['1', '1', '↑', '1', '1', '0'],
      ],
      notes: ['↑ = LOW-to-HIGH clock edge.'],
    },
    wiringTip:
      'Connect ~Q back to D (pin 6 → pin 2) to turn a 74HC74 half into a divide-by-2 toggle flip-flop.',
  },

  HC139: {
    type: 'HC139',
    partNumber: '74HC139',
    title: 'Dual 2-to-4 Decoder / Demultiplexer',
    packageType: 'DIP-16',
    inFeKit: true,
    summary:
      'Two independent 2-to-4 decoders with active-LOW enable (~E) and active-LOW outputs (~Y0–~Y3). Explicitly used in Lab 2b (2:4) and Lab 2c (3:8 decoder).',
    warnings: [
      'Enable (~E) AND all four outputs (~Y0–~Y3) are active-LOW! When disabled (~E = 1), all outputs stay HIGH (1).',
    ],
    pinDescriptions: {
      e1: 'Decoder 1 enable (active-LOW: 0 = enabled, 1 = all outputs HIGH)',
      a1_0: 'Decoder 1 address bit 0 (LSB)',
      a1_1: 'Decoder 1 address bit 1 (MSB)',
      y1_0: 'Decoder 1 output 0 (LOW when ~E=0, A1A0=00)',
      y1_1: 'Decoder 1 output 1 (LOW when ~E=0, A1A0=01)',
      y1_2: 'Decoder 1 output 2 (LOW when ~E=0, A1A0=10)',
      y1_3: 'Decoder 1 output 3 (LOW when ~E=0, A1A0=11)',
      e2: 'Decoder 2 enable (active-LOW)',
      a2_0: 'Decoder 2 address bit 0 (LSB)',
      a2_1: 'Decoder 2 address bit 1 (MSB)',
      y2_0: 'Decoder 2 output 0 (LOW when ~E=0, A1A0=00)',
      y2_1: 'Decoder 2 output 1 (LOW when ~E=0, A1A0=01)',
      y2_2: 'Decoder 2 output 2 (LOW when ~E=0, A1A0=10)',
      y2_3: 'Decoder 2 output 3 (LOW when ~E=0, A1A0=11)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['n~E', 'nA1', 'nA0', 'n~Y3', 'n~Y2', 'n~Y1', 'n~Y0'],
      rows: [
        ['1', 'X', 'X', '1', '1', '1', '1'],
        ['0', '0', '0', '1', '1', '1', '0'],
        ['0', '0', '1', '1', '1', '0', '1'],
        ['0', '1', '0', '1', '0', '1', '1'],
        ['0', '1', '1', '0', '1', '1', '1'],
      ],
    },
    wiringTip:
      'Lab 2c (3:8 decoder from one 74HC139 + NOT): tie A0→1A0/2A0, A1→1A1/2A1, drive 1~E with A2, and drive 2~E with ~A2.',
  },

  HC151: {
    type: 'HC151',
    partNumber: '74HC151',
    title: '8-to-1 Multiplexer',
    packageType: 'DIP-16',
    inFeKit: true,
    summary:
      'Selects one of 8 data inputs (I0–I7) using 3 select lines (S2 S1 S0) and provides both true (Y) and inverted (~Y) outputs. Used in Labs 2a and 3c.',
    warnings: [
      'Enable ~E (pin 7) is active-LOW — tie pin 7 to 0 (GND) to enable output Y!',
      'Notice the reversed input ordering on the left side: I3=pin 1, I2=pin 2, I1=pin 3, I0=pin 4.',
    ],
    pinDescriptions: {
      i3: 'Data input 3 (selected when S2S1S0 = 011)',
      i2: 'Data input 2 (selected when S2S1S0 = 010)',
      i1: 'Data input 1 (selected when S2S1S0 = 001)',
      i0: 'Data input 0 (selected when S2S1S0 = 000)',
      y: 'Multiplexer true output Y',
      yn: 'Multiplexer inverted output ~Y',
      e: 'Enable input (active-LOW: 0 = enabled, 1 forces Y=0, ~Y=1)',
      i4: 'Data input 4 (selected when S2S1S0 = 100)',
      i5: 'Data input 5 (selected when S2S1S0 = 101)',
      i6: 'Data input 6 (selected when S2S1S0 = 110)',
      i7: 'Data input 7 (selected when S2S1S0 = 111)',
      s2: 'Address select bit 2 (MSB)',
      s1: 'Address select bit 1',
      s0: 'Address select bit 0 (LSB)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['~E', 'S2', 'S1', 'S0', 'Y', '~Y'],
      rows: [
        ['1', 'X', 'X', 'X', '0', '1'],
        ['0', '0', '0', '0', 'I0', '~I0'],
        ['0', '0', '0', '1', 'I1', '~I1'],
        ['0', '…', '…', '…', 'Ik', '~Ik'],
        ['0', '1', '1', '1', 'I7', '~I7'],
      ],
    },
    wiringTip:
      'Lab 2a (4-variable comparator on 74HC151): wire A1→S2, A0→S1, B1→S0, then feed each I0..I7 with 0, 1, B0, or ~B0.',
  },

  HC153: {
    type: 'HC153',
    partNumber: '74HC153',
    title: 'Dual 4-to-1 Multiplexer',
    packageType: 'DIP-16',
    inFeKit: true,
    summary:
      'Two 4-to-1 multiplexers sharing common select lines (S1, S0) with separate active-LOW enables (1~E, 2~E). Used in Lab 2d (Full Adder/Subtractor).',
    warnings: [
      'Both muxes share S0 (pin 14) and S1 (pin 2). Tie both 1~E (pin 1) and 2~E (pin 15) to 0 (GND) to enable.',
      'Left inputs run top-to-bottom 1I3→1I0 (pins 3..6), while right inputs run top-to-bottom 2I3→2I0 (pins 13..10).',
    ],
    pinDescriptions: {
      e1: 'Mux 1 enable (active-LOW: 1 forces 1Y = 0)',
      s1: 'Common select bit 1 (MSB, shared by both muxes)',
      i1_3: 'Mux 1 data input 3 (S1S0 = 11)',
      i1_2: 'Mux 1 data input 2 (S1S0 = 10)',
      i1_1: 'Mux 1 data input 1 (S1S0 = 01)',
      i1_0: 'Mux 1 data input 0 (S1S0 = 00)',
      y1: 'Mux 1 output 1Y',
      e2: 'Mux 2 enable (active-LOW: 1 forces 2Y = 0)',
      s0: 'Common select bit 0 (LSB, shared by both muxes)',
      i2_3: 'Mux 2 data input 3 (S1S0 = 11)',
      i2_2: 'Mux 2 data input 2 (S1S0 = 10)',
      i2_1: 'Mux 2 data input 1 (S1S0 = 01)',
      i2_0: 'Mux 2 data input 0 (S1S0 = 00)',
      y2: 'Mux 2 output 2Y',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['n~E', 'S1', 'S0', 'nY'],
      rows: [
        ['1', 'X', 'X', '0'],
        ['0', '0', '0', 'nI0'],
        ['0', '0', '1', 'nI1'],
        ['0', '1', '0', 'nI2'],
        ['0', '1', '1', 'nI3'],
      ],
    },
    wiringTip:
      'Lab 2d (Full Adder/Subtractor): wire A→S1, B→S0; implement Sum/Diff on Mux 1 (1Y) and Carry/Borrow on Mux 2 (2Y) using 0, 1, Cin, and ~Cin.',
  },

  HC390: {
    type: 'HC390',
    partNumber: '74HC390',
    title: 'Dual 4-Bit Decade Counter (÷2 & ÷5)',
    packageType: 'DIP-16',
    inFeKit: true,
    summary:
      'Two independent decade counters; each half contains a falling-edge ÷2 stage (CKA → QA) and a falling-edge ÷5 stage (CKB → QB, QC, QD) with active-HIGH master clear (CLR). Used in Lab 6b & 6c.',
    warnings: [
      'CLR (pins 2 & 14) is ACTIVE-HIGH! Tie CLR to 0 (GND) to count — driving CLR = 1 resets QA–QD to 0.',
      'For BCD 0–9 counting, you MUST externally wire QA → CKB (pin 3 → pin 4, and pin 13 → pin 12)!',
      'Both CKA and CKB trigger on the FALLING edge (HIGH → LOW).',
    ],
    pinDescriptions: {
      cka1: 'Counter 1 ÷2 clock input (falling-edge HIGH → LOW)',
      clr1: 'Counter 1 async clear (ACTIVE-HIGH: 1 resets 1QA–1QD to 0)',
      qa1: 'Counter 1 bit 0 output (÷2 stage, weight 1 in BCD)',
      ckb1: 'Counter 1 ÷5 clock input (falling-edge; wire 1QA here for BCD)',
      qb1: 'Counter 1 bit 1 output (weight 2 in BCD)',
      qc1: 'Counter 1 bit 2 output (weight 4 in BCD)',
      qd1: 'Counter 1 bit 3 output (weight 8 in BCD; falls 9→0)',
      cka2: 'Counter 2 ÷2 clock input (falling-edge HIGH → LOW)',
      clr2: 'Counter 2 async clear (ACTIVE-HIGH: 1 resets 2QA–2QD to 0)',
      qa2: 'Counter 2 bit 0 output (÷2 stage)',
      ckb2: 'Counter 2 ÷5 clock input (falling-edge; wire 2QA here for BCD)',
      qb2: 'Counter 2 bit 1 output',
      qc2: 'Counter 2 bit 2 output',
      qd2: 'Counter 2 bit 3 output',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['Count', 'QD', 'QC', 'QB', 'QA'],
      rows: [
        ['0', '0', '0', '0', '0'],
        ['1', '0', '0', '0', '1'],
        ['2', '0', '0', '1', '0'],
        ['3', '0', '0', '1', '1'],
        ['4', '0', '1', '0', '0'],
        ['5', '0', '1', '0', '1'],
        ['6', '0', '1', '1', '0'],
        ['7', '0', '1', '1', '1'],
        ['8', '1', '0', '0', '0'],
        ['9', '1', '0', '0', '1'],
      ],
      notes: ['BCD sequence requires QA connected externally to CKB.'],
    },
    wiringTip:
      'Lab 6c (00–59 counter): wire 1QA→1CKB (ones 0–9), 1QD→2CKA (carry into tens), 2QA→2CKB, and AND(2QB, 2QC)→2CLR so tens resets at 6.',
  },

  HC138: {
    type: 'HC138',
    partNumber: '74HC138',
    title: '3-to-8 Line Decoder / Demultiplexer',
    packageType: 'DIP-16',
    inFeKit: false,
    summary:
      'Single 3-to-8 active-LOW decoder with three enable inputs (active-HIGH G1 and active-LOW ~G2A, ~G2B). Bonus chip beyond the FE kit.',
    warnings: [
      'Requires G1 = 1, ~G2A = 0, AND ~G2B = 0 simultaneously to enable outputs.',
    ],
    pinDescriptions: {
      a: 'Address select bit 0 (LSB)',
      b: 'Address select bit 1',
      c: 'Address select bit 2 (MSB)',
      g2a: 'Enable input ~G2A (active-LOW)',
      g2b: 'Enable input ~G2B (active-LOW)',
      g1: 'Enable input G1 (active-HIGH)',
      y0: 'Output ~Y0 (active-LOW)',
      y1: 'Output ~Y1 (active-LOW)',
      y2: 'Output ~Y2 (active-LOW)',
      y3: 'Output ~Y3 (active-LOW)',
      y4: 'Output ~Y4 (active-LOW)',
      y5: 'Output ~Y5 (active-LOW)',
      y6: 'Output ~Y6 (active-LOW)',
      y7: 'Output ~Y7 (active-LOW)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['G1', '~G2A', '~G2B', 'C B A', 'Active Output'],
      rows: [
        ['0', 'X', 'X', 'X', 'None (all 1)'],
        ['X', '1', 'X', 'X', 'None (all 1)'],
        ['X', 'X', '1', 'X', 'None (all 1)'],
        ['1', '0', '0', '000–111', '~Y(CBA) = 0'],
      ],
    },
    wiringTip:
      'Great for address decoding or 1-of-8 active-LOW selection without needing two 74HC139 halves.',
  },

  HC161: {
    type: 'HC161',
    partNumber: '74HC161',
    title: '4-Bit Synchronous Binary Counter',
    packageType: 'DIP-16',
    inFeKit: false,
    summary:
      'Presettable 4-bit rising-edge synchronous binary counter (0–15) with async clear (~CR), sync parallel load (~LD), enables (ENP, ENT), and ripple carry (RCO). Bonus chip.',
    warnings: [
      '~CR (pin 1) and ~LD (pin 9) are active-LOW; ENP (pin 7) and ENT (pin 10) must both be 1 to count.',
    ],
    pinDescriptions: {
      clr: 'Async master clear (~CR, active-LOW)',
      clk: 'Rising-edge clock input',
      d0: 'Parallel load data bit 0 (LSB)',
      d1: 'Parallel load data bit 1',
      d2: 'Parallel load data bit 2',
      d3: 'Parallel load data bit 3 (MSB)',
      enp: 'Count enable parallel (active-HIGH)',
      ent: 'Count enable trickle (active-HIGH, gates RCO)',
      ld: 'Sync parallel load (~LD, active-LOW)',
      q0: 'Counter output bit 0 (LSB)',
      q1: 'Counter output bit 1',
      q2: 'Counter output bit 2',
      q3: 'Counter output bit 3 (MSB)',
      rco: 'Ripple Carry Out (1 when Q=1111 and ENT=1)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['~CR', '~LD', 'ENP', 'ENT', 'CK', 'Operation'],
      rows: [
        ['0', 'X', 'X', 'X', 'X', 'Async Clear (Q = 0000)'],
        ['1', '0', 'X', 'X', '↑', 'Sync Load (Q = D3..D0)'],
        ['1', '1', '1', '1', '↑', 'Increment (Q + 1 mod 16)'],
        ['1', '1', '0/X', 'X/0', '↑', 'Hold'],
      ],
    },
    wiringTip:
      'Cascade two 74HC161s into an 8-bit synchronous counter by wiring RCO of the low nibble to ENP & ENT of the high nibble.',
  },

  HC283: {
    type: 'HC283',
    partNumber: '74HC283',
    title: '4-Bit Binary Full Adder with Fast Carry',
    packageType: 'DIP-16',
    inFeKit: false,
    summary:
      'Adds two 4-bit binary words (A3..A0 + B3..B0 + C0) producing 4-bit sum (S3..S0) and carry-out (C4). Bonus chip beyond the FE kit.',
    warnings: [
      'Tie C0 (pin 7) to 0 when no carry-in is used — leaving C0 floating produces X on all outputs.',
    ],
    pinDescriptions: {
      a0: 'Operand A bit 0 (LSB)',
      a1: 'Operand A bit 1',
      a2: 'Operand A bit 2',
      a3: 'Operand A bit 3 (MSB)',
      b0: 'Operand B bit 0 (LSB)',
      b1: 'Operand B bit 1',
      b2: 'Operand B bit 2',
      b3: 'Operand B bit 3 (MSB)',
      c0: 'Carry-in (pin 7)',
      s0: 'Sum output bit 0 (LSB)',
      s1: 'Sum output bit 1',
      s2: 'Sum output bit 2',
      s3: 'Sum output bit 3 (MSB)',
      c4: 'Carry-out (pin 9)',
      vcc: 'Positive supply (+5 V, auto-connected in DLLS)',
      gnd: 'Ground (0 V, auto-connected in DLLS)',
    },
    functionTable: {
      headers: ['Inputs', 'Result'],
      rows: [
        ['A[3:0], B[3:0], C0', '{C4, S3, S2, S1, S0} = A + B + C0'],
      ],
    },
    wiringTip:
      'Chain C4 (pin 9) into C0 (pin 7) of a second 74HC283 for an 8-bit adder.',
  },
};

export const HC74_INFO_ORDER: Hc74Type[] = [
  'HC00',
  'HC02',
  'HC04',
  'HC08',
  'HC10',
  'HC20',
  'HC27',
  'HC32',
  'HC86',
  'HC73',
  'HC74',
  'HC139',
  'HC151',
  'HC153',
  'HC390',
  'HC138',
  'HC161',
  'HC283',
];

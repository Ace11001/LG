/**
 * 4-state digital logic values:
 *  - 0 : Logic LOW
 *  - 1 : Logic HIGH
 *  - 'X': Unknown / Contention / Oscillation
 *  - 'Z': High-Impedance / Floating
 */
export type LogicValue = 0 | 1 | 'X' | 'Z';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';
export type PinDirection = 'input' | 'output';
export type Rotation = 0 | 90 | 180 | 270;

export interface Point {
  x: number;
  y: number;
}

export interface PinDef {
  id: string;
  label: string;
  direction: PinDirection;
  side: PinSide;
  /** Offset in grid units along the component edge, relative to component top-left */
  gridX: number;
  gridY: number;
  /** Physical DIP package pin number (1..14 or 1..16) for 74HC ICs */
  pinNumber?: number;
  /** Implicit internal power rail or unconnected DIP pin (no wire needed) */
  implicit?: 'vcc' | 'gnd' | 'nc';
}

export type CircuitMode = 'standard' | '74hc';
export type SimulationMode = 'ideal' | 'timing';

export type ComponentCategory =
  | 'Sources'
  | 'Gates'
  | 'Buffers'
  | 'Arithmetic'
  | 'Plexers'
  | 'Sequential'
  | '74HC Gates'
  | '74HC Sequential'
  | '74HC MSI'
  | 'Outputs'
  | 'Subcircuits';

export type ComponentType =
  | 'CONST_0'
  | 'CONST_1'
  | 'SWITCH'
  | 'BUTTON'
  | 'DIP_SW_4'
  | 'DIP_SW_8'
  | 'CLOCK'
  | 'LED'
  | 'PROBE'
  | 'SEVEN_SEG'
  | 'SEVEN_SEG_2'
  | 'SEVEN_SEG_4'
  | 'SUB_IN'
  | 'SUB_OUT'
  | 'SUBCIRCUIT'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'NAND'
  | 'NOR'
  | 'XOR'
  | 'XNOR'
  | 'BUFFER'
  | 'TRISTATE'
  | 'HALF_ADDER'
  | 'FULL_ADDER'
  | 'MUX2'
  | 'MUX4'
  | 'DEMUX2'
  | 'DEMUX4'
  | 'DECODER2'
  | 'SR_LATCH'
  | 'GATED_SR_LATCH'
  | 'D_LATCH'
  | 'D_FF'
  | 'JK_FF'
  | 'T_FF'
  | 'HC00'
  | 'HC02'
  | 'HC04'
  | 'HC08'
  | 'HC10'
  | 'HC20'
  | 'HC27'
  | 'HC32'
  | 'HC86'
  | 'HC73'
  | 'HC74'
  | 'HC138'
  | 'HC139'
  | 'HC151'
  | 'HC153'
  | 'HC161'
  | 'HC283'
  | 'HC390';

export interface ComponentProps {
  label?: string;
  inputCount?: number;
  /** For SWITCH / BUTTON */
  value?: 0 | 1;
  /** For DIP_SW_4 / DIP_SW_8 individual bit states */
  bits?: Array<0 | 1>;
  /** For CLOCK frequency in Hz */
  frequency?: number;
  /** For LED color */
  color?: string;
  /** For SUBCIRCUIT instances referencing doc.subcircuits[subcircuitId] */
  subcircuitId?: string;
  /** Optional per-component propagation delay override in ns (used in Timing mode) */
  delayNs?: number;
}

export interface ComponentInstance {
  id: string;
  type: ComponentType;
  /** Position in world pixels (top-left of unrotated bounding box anchor) */
  x: number;
  y: number;
  rotation: Rotation;
  props: ComponentProps;
}

export interface WireEndpoint {
  kind: 'pin' | 'point';
  componentId?: string;
  pinId?: string;
}

export interface Wire {
  id: string;
  /** Ordered polyline points in world pixels (always orthogonal when routed) */
  points: Point[];
  start: WireEndpoint;
  end: WireEndpoint;
}

export interface SubcircuitDef {
  id: string;
  name: string;
  shortName?: string;
  mode: CircuitMode;
  description?: string;
  components: ComponentInstance[];
  wires: Wire[];
}

export interface CircuitDocument {
  version: number;
  name: string;
  mode?: CircuitMode;
  components: ComponentInstance[];
  wires: Wire[];
  /** Embedded custom subcircuit definitions (self-contained JSON export/import) */
  subcircuits?: Record<string, SubcircuitDef>;
}

export interface NetSnapshot {
  /** Map from "componentId:pinId" -> current LogicValue */
  pinValues: Record<string, LogicValue>;
  /** Map from wireId -> current LogicValue */
  wireValues: Record<string, LogicValue>;
  /** Set of wireIds experiencing multi-driver contention */
  contentionWires: Set<string>;
  /** Total simulation propagation ticks completed */
  tickCount: number;
  /** Whether the engine detected an oscillation loop on the last settle */
  oscillating: boolean;
}

export interface SignalTransition {
  timeNs: number;
  value: LogicValue;
}

export type HazardKind = 'static-1' | 'static-0' | 'dynamic';

export interface DetectedHazard {
  id: string;
  channelId: string;
  kind: HazardKind;
  startNs: number;
  endNs: number;
  widthNs: number;
}

export interface TimingSettleResult {
  snapshot: NetSnapshot;
  startTimeNs: number;
  endTimeNs: number;
  /** Transitions recorded during this settle window, keyed by pinKey("compId:pinId") */
  pinTransitions: Record<string, SignalTransition[]>;
  /** Transitions recorded during this settle window, keyed by wireId */
  wireTransitions: Record<string, SignalTransition[]>;
  /** Whether the engine hit the oscillation / horizon guard */
  oscillating: boolean;
}

export const GRID_SIZE = 20;
export const PIN_RADIUS = 5;

export const LOGIC_COLORS: Record<LogicValue, string> = {
  1: '#22c55e', // vibrant emerald
  0: '#475569', // muted slate
  X: '#f59e0b', // amber warning
  Z: '#38bdf8', // sky blue floating
};

export function pinKey(componentId: string, pinId: string): string {
  return `${componentId}:${pinId}`;
}

export function formatLogicValue(v: LogicValue): string {
  return String(v);
}

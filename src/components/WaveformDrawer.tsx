import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Maximize2,
  Pin,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DetectedHazard,
  LogicValue,
  SignalTransition,
  SimulationMode,
} from '../core/types';
import { LOGIC_COLORS } from '../core/types';
import { roundNs } from '../core/delays';
import { getSignalValueAt } from '../core/timing';

export interface WaveformChannel {
  id: string;
  label: string;
  sourceKind?: 'pin' | 'wire';
  wireId?: string;
  /** Sample-step history (Ideal mode) */
  samples: LogicValue[];
  /** Piecewise-constant nanosecond transitions (Timing mode) */
  transitions?: SignalTransition[];
}

interface WaveformDrawerProps {
  simMode: SimulationMode;
  channels: WaveformChannel[];
  currentTimeNs: number;
  hazards: DetectedHazard[];
  onUnpinWire?: (wireId: string) => void;
  onClear: () => void;
  onClose: () => void;
}

const SAMPLE_WIDTH = 18;
const ROW_HEIGHT = 28;
const RULER_HEIGHT = 22;
const LEFT_PAD = 12;
const HIGH_Y = 5;
const MID_Y = 14;
const LOW_Y = 23;

function getTickSteps(pxPerNs: number): { major: number; minor: number } {
  if (pxPerNs >= 5) return { major: 20, minor: 5 };
  if (pxPerNs >= 2) return { major: 50, minor: 10 };
  if (pxPerNs >= 0.9) return { major: 100, minor: 20 };
  return { major: 200, minor: 50 };
}

function formatHazardKind(kind: DetectedHazard['kind']): string {
  if (kind === 'static-1') return 'Static-1';
  if (kind === 'static-0') return 'Static-0';
  return 'Dynamic';
}

export const WaveformDrawer: React.FC<WaveformDrawerProps> = ({
  simMode,
  channels,
  currentTimeNs,
  hazards,
  onUnpinWire,
  onClear,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pxPerNs, setPxPerNs] = useState(3);
  const [t1, setT1] = useState<number | null>(null);
  const [t2, setT2] = useState<number | null>(null);

  const isTiming = simMode === 'timing';
  const maxSamples = channels.reduce((m, c) => Math.max(m, c.samples.length), 0);

  // End of visible timeline in Timing mode (leave steady-state tail after last settle)
  const timelineEndNs = Math.max(160, Math.ceil((currentTimeNs + 60) / 50) * 50);
  const timingSvgWidth = Math.max(520, Math.ceil(timelineEndNs * pxPerNs) + LEFT_PAD + 28);
  const idealSvgWidth = Math.max(400, maxSamples * SAMPLE_WIDTH + 16);
  const idealSvgHeight = channels.length * ROW_HEIGHT;
  const timingSvgHeight = RULER_HEIGHT + channels.length * ROW_HEIGHT;
  const contentHeight = isTiming ? timingSvgHeight : idealSvgHeight;

  // Clear stale cursors when timeline resets
  useEffect(() => {
    if (currentTimeNs === 0) {
      setT1(null);
      setT2(null);
    }
  }, [currentTimeNs, simMode]);

  // Auto-scroll to latest activity when signals advance
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
  }, [channels, currentTimeNs]);

  // Collect all unique transition timestamps for magnetic cursor snapping
  const allEdgeTimes = useMemo(() => {
    if (!isTiming) return [];
    const set = new Set<number>();
    for (const ch of channels) {
      for (const tr of ch.transitions ?? []) {
        set.add(tr.timeNs);
      }
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [channels, isTiming]);

  const hazardsByChannel = useMemo(() => {
    const map = new Map<string, DetectedHazard[]>();
    for (const h of hazards) {
      const list = map.get(h.channelId) ?? [];
      list.push(h);
      map.set(h.channelId, list);
    }
    return map;
  }, [hazards]);

  const handleTimelineClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isTiming) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const rawNs = Math.max(0, (clickX - LEFT_PAD) / pxPerNs);

    // Magnetically snap to nearest edge within 8px for exact Lab 3b/3d Δt readings
    let snappedNs = roundNs(rawNs);
    const snapToleranceNs = 8 / pxPerNs;
    let bestDist = snapToleranceNs;
    for (const edge of allEdgeTimes) {
      const dist = Math.abs(edge - rawNs);
      if (dist <= bestDist) {
        bestDist = dist;
        snappedNs = edge;
      }
    }

    if (e.shiftKey) {
      setT2(snappedNs);
      return;
    }
    if (t1 === null) {
      setT1(snappedNs);
    } else if (t2 === null) {
      setT2(snappedNs);
    } else {
      setT1(snappedNs);
      setT2(null);
    }
  };

  const handleFitTiming = () => {
    const el = scrollRef.current;
    const availW = el ? Math.max(320, el.clientWidth - LEFT_PAD - 28) : 600;
    const next = Math.max(0.5, Math.min(10, roundNs(availW / Math.max(120, timelineEndNs))));
    setPxPerNs(next);
  };

  const handleJumpToLatestHazard = () => {
    const el = scrollRef.current;
    if (!el || hazards.length === 0) return;
    const latest = hazards[hazards.length - 1];
    const targetX = LEFT_PAD + latest.startNs * pxPerNs - el.clientWidth / 2;
    el.scrollTo({ left: Math.max(0, targetX), behavior: 'smooth' });
    setT1(latest.startNs);
    setT2(latest.endNs);
  };

  const deltaNs = t1 !== null && t2 !== null ? roundNs(Math.abs(t2 - t1)) : null;
  const { major: majorStep, minor: minorStep } = getTickSteps(pxPerNs);

  const majorTicks: number[] = [];
  const minorTicks: number[] = [];
  if (isTiming) {
    for (let t = 0; t <= timelineEndNs; t += minorStep) {
      if (t % majorStep === 0) majorTicks.push(t);
      else minorTicks.push(t);
    }
  }

  return (
    <div className={`waveform-drawer ${isTiming ? 'timing-mode' : ''}`}>
      <div className="waveform-header">
        <div className="waveform-header-left">
          <span className="waveform-title">
            Timing Diagram{' '}
            <small>
              {isTiming ? `(${currentTimeNs} ns)` : `(${maxSamples} samples)`}
            </small>
          </span>

          {isTiming && hazards.length > 0 && (
            <button
              className="hazard-pill"
              onClick={handleJumpToLatestHazard}
              title="Click to jump to the latest detected hazard and place T1/T2 cursors across it"
            >
              <AlertTriangle size={12} />
              <span>
                {hazards.length === 1
                  ? `${formatHazardKind(hazards[0].kind)} hazard (${hazards[0].widthNs} ns)`
                  : `${hazards.length} hazards (latest: ${formatHazardKind(hazards[hazards.length - 1].kind)}, ${hazards[hazards.length - 1].widthNs} ns)`}
              </span>
            </button>
          )}

          {isTiming && (
            <div className="cursor-readout">
              {t1 === null && t2 === null ? (
                <span className="cursor-hint">
                  <Crosshair size={11} /> Click timeline for T1/T2 cursors
                </span>
              ) : (
                <>
                  {t1 !== null && <span className="cursor-tag t1">T1: {t1} ns</span>}
                  {t2 !== null && <span className="cursor-tag t2">T2: {t2} ns</span>}
                  {deltaNs !== null && (
                    <span className="cursor-tag dt">Δt = {deltaNs} ns</span>
                  )}
                  <button
                    className="cursor-clear-btn"
                    onClick={() => {
                      setT1(null);
                      setT2(null);
                    }}
                    title="Clear T1/T2 cursors"
                  >
                    <X size={11} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="waveform-actions">
          {isTiming && (
            <div className="wf-zoom-group">
              <button
                className="tb-btn"
                onClick={() => setPxPerNs((z) => Math.max(0.5, roundNs(z / 1.4)))}
                title="Zoom Out Time Axis"
              >
                <ZoomOut size={13} />
              </button>
              <span className="wf-zoom-label">{pxPerNs} px/ns</span>
              <button
                className="tb-btn"
                onClick={() => setPxPerNs((z) => Math.min(12, roundNs(z * 1.4)))}
                title="Zoom In Time Axis"
              >
                <ZoomIn size={13} />
              </button>
              <button
                className="tb-btn"
                onClick={handleFitTiming}
                title="Fit Timeline to Drawer Width"
              >
                <Maximize2 size={12} />
              </button>
            </div>
          )}

          <button className="tb-btn" onClick={onClear} title="Clear Waveform History">
            <Trash2 size={13} />
            <span>Clear</span>
          </button>
          <button className="tb-btn" onClick={onClose} title="Close Timing Diagram">
            <X size={14} />
          </button>
        </div>
      </div>

      {channels.length === 0 ? (
        <div className="waveform-empty">
          Add a Clock, Switch, Button, DIP Switch, LED, Probe, Subcircuit Pin — or pin any Wire from the Inspector — to record live waveforms.
        </div>
      ) : (
        <div className="waveform-body">
          <div className="waveform-labels">
            {isTiming && <div className="waveform-ruler-corner">Time (ns)</div>}
            {channels.map((ch) => {
              const latestVal: LogicValue = isTiming
                ? ch.transitions && ch.transitions.length > 0
                  ? t1 !== null
                    ? getSignalValueAt(ch.transitions, t1)
                    : ch.transitions[ch.transitions.length - 1].value
                  : 'Z'
                : ch.samples[ch.samples.length - 1] ?? 'Z';
              const chHazards = hazardsByChannel.get(ch.id);

              return (
                <div key={ch.id} className="waveform-label-row" title={ch.label}>
                  <span className="waveform-label-name">
                    {ch.sourceKind === 'wire' && (
                      <Pin size={10} className="wf-pin-icon" />
                    )}
                    <span>{ch.label}</span>
                  </span>
                  <span className="waveform-label-right">
                    {isTiming && chHazards && chHazards.length > 0 && (
                      <span
                        className="wf-row-hazard-dot"
                        title={chHazards
                          .map(
                            (h) =>
                              `${formatHazardKind(h.kind)} (${h.startNs}→${h.endNs} ns, ${h.widthNs} ns)`,
                          )
                          .join('\n')}
                      >
                        !
                      </span>
                    )}
                    <strong style={{ color: LOGIC_COLORS[latestVal] }}>
                      {String(latestVal)}
                    </strong>
                    {ch.sourceKind === 'wire' && ch.wireId && onUnpinWire && (
                      <button
                        className="wf-unpin-btn"
                        onClick={() => onUnpinWire(ch.wireId!)}
                        title="Unpin wire from Timing Diagram"
                      >
                        <X size={10} />
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          <div
            ref={scrollRef}
            className="waveform-scroll"
            style={{ minHeight: `${contentHeight + 10}px` }}
          >
            {isTiming ? (
              <svg
                width={timingSvgWidth}
                height={RULER_HEIGHT + channels.length * ROW_HEIGHT}
                className="timing-svg"
                onClick={handleTimelineClick}
              >
                {/* Top time axis ruler background */}
                <rect
                  x={0}
                  y={0}
                  width={timingSvgWidth}
                  height={RULER_HEIGHT}
                  fill="#0b1120"
                />
                <line
                  x1={0}
                  y1={RULER_HEIGHT}
                  x2={timingSvgWidth}
                  y2={RULER_HEIGHT}
                  stroke="#334155"
                  strokeWidth={1}
                />

                {/* Minor vertical grid lines */}
                {minorTicks.map((t) => {
                  const x = LEFT_PAD + t * pxPerNs;
                  return (
                    <g key={`min-${t}`}>
                      <line
                        x1={x}
                        y1={RULER_HEIGHT - 4}
                        x2={x}
                        y2={RULER_HEIGHT + channels.length * ROW_HEIGHT}
                        stroke="#131c31"
                        strokeWidth={1}
                      />
                    </g>
                  );
                })}

                {/* Major vertical grid lines & ruler labels */}
                {majorTicks.map((t) => {
                  const x = LEFT_PAD + t * pxPerNs;
                  return (
                    <g key={`maj-${t}`}>
                      <line
                        x1={x}
                        y1={RULER_HEIGHT - 7}
                        x2={x}
                        y2={RULER_HEIGHT + channels.length * ROW_HEIGHT}
                        stroke="#1e293b"
                        strokeWidth={1}
                      />
                      <text
                        x={x + 3}
                        y={13}
                        fill="#64748b"
                        fontSize={9.5}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {t}ns
                      </text>
                    </g>
                  );
                })}

                {/* Measurement band between T1 and T2 */}
                {t1 !== null && t2 !== null && (
                  <rect
                    x={LEFT_PAD + Math.min(t1, t2) * pxPerNs}
                    y={RULER_HEIGHT}
                    width={Math.max(1, Math.abs(t2 - t1) * pxPerNs)}
                    height={channels.length * ROW_HEIGHT}
                    fill="rgba(56, 189, 248, 0.10)"
                    pointerEvents="none"
                  />
                )}

                {/* Signal rows */}
                {channels.map((ch, rowIdx) => {
                  const oy = RULER_HEIGHT + rowIdx * ROW_HEIGHT;
                  const trs = ch.transitions ?? [];
                  const chHazards = hazardsByChannel.get(ch.id) ?? [];

                  return (
                    <g key={ch.id} transform={`translate(0, ${oy})`}>
                      <line
                        x1={0}
                        y1={ROW_HEIGHT}
                        x2={timingSvgWidth}
                        y2={ROW_HEIGHT}
                        stroke="#1e293b"
                        strokeWidth={1}
                      />

                      {/* Shaded static/dynamic hazard glitch highlights */}
                      {chHazards.map((h) => {
                        const hx = LEFT_PAD + h.startNs * pxPerNs;
                        const hw = Math.max(4, (h.endNs - h.startNs) * pxPerNs);
                        return (
                          <g key={h.id}>
                            <rect
                              x={hx}
                              y={2}
                              width={hw}
                              height={ROW_HEIGHT - 4}
                              rx={2}
                              fill="rgba(239, 68, 68, 0.24)"
                              stroke="#f59e0b"
                              strokeWidth={1.2}
                              strokeDasharray="3 2"
                            >
                              <title>
                                {`${formatHazardKind(h.kind)} hazard: ${h.startNs} ns → ${h.endNs} ns (width ${h.widthNs} ns)`}
                              </title>
                            </rect>
                            {hw >= 22 && (
                              <text
                                x={hx + hw / 2}
                                y={15}
                                textAnchor="middle"
                                fill="#fde68a"
                                fontSize={8.5}
                                fontWeight={700}
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                pointerEvents="none"
                              >
                                {h.widthNs}ns
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Piecewise-constant signal segments */}
                      {trs.map((tr, i) => {
                        const nextTime =
                          i + 1 < trs.length ? trs[i + 1].timeNs : timelineEndNs;
                        const x0 = LEFT_PAD + tr.timeNs * pxPerNs;
                        const x1 = LEFT_PAD + Math.max(tr.timeNs, nextTime) * pxPerNs;
                        const prevVal = i > 0 ? trs[i - 1].value : tr.value;
                        const y = tr.value === 1 ? HIGH_Y : tr.value === 0 ? LOW_Y : MID_Y;
                        const prevY =
                          prevVal === 1 ? HIGH_Y : prevVal === 0 ? LOW_Y : MID_Y;
                        const color = LOGIC_COLORS[tr.value];

                        if (tr.value === 'X') {
                          return (
                            <g key={`${tr.timeNs}-${i}`}>
                              {prevVal !== 'X' && (
                                <line
                                  x1={x0}
                                  y1={prevY}
                                  x2={x0}
                                  y2={MID_Y}
                                  stroke={LOGIC_COLORS.X}
                                  strokeWidth={2}
                                />
                              )}
                              <rect
                                x={x0}
                                y={HIGH_Y}
                                width={Math.max(1.5, x1 - x0)}
                                height={LOW_Y - HIGH_Y}
                                fill="rgba(245, 158, 11, 0.28)"
                                stroke={LOGIC_COLORS.X}
                                strokeWidth={1}
                              />
                            </g>
                          );
                        }

                        return (
                          <g key={`${tr.timeNs}-${i}`}>
                            {prevVal !== tr.value && (
                              <line
                                x1={x0}
                                y1={prevY}
                                x2={x0}
                                y2={y}
                                stroke={color}
                                strokeWidth={2}
                              />
                            )}
                            <line
                              x1={x0}
                              y1={y}
                              x2={x1}
                              y2={y}
                              stroke={color}
                              strokeWidth={2}
                              strokeDasharray={tr.value === 'Z' ? '4 3' : undefined}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}

                {/* T1 Cursor */}
                {t1 !== null && (
                  <g pointerEvents="none">
                    <line
                      x1={LEFT_PAD + t1 * pxPerNs}
                      y1={0}
                      x2={LEFT_PAD + t1 * pxPerNs}
                      y2={RULER_HEIGHT + channels.length * ROW_HEIGHT}
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                    <rect
                      x={LEFT_PAD + t1 * pxPerNs - 10}
                      y={2}
                      width={20}
                      height={14}
                      rx={3}
                      fill="#0284c7"
                    />
                    <text
                      x={LEFT_PAD + t1 * pxPerNs}
                      y={12}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      T1
                    </text>
                  </g>
                )}

                {/* T2 Cursor */}
                {t2 !== null && (
                  <g pointerEvents="none">
                    <line
                      x1={LEFT_PAD + t2 * pxPerNs}
                      y1={0}
                      x2={LEFT_PAD + t2 * pxPerNs}
                      y2={RULER_HEIGHT + channels.length * ROW_HEIGHT}
                      stroke="#c084fc"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                    <rect
                      x={LEFT_PAD + t2 * pxPerNs - 10}
                      y={2}
                      width={20}
                      height={14}
                      rx={3}
                      fill="#7e22ce"
                    />
                    <text
                      x={LEFT_PAD + t2 * pxPerNs}
                      y={12}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={9}
                      fontWeight={700}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      T2
                    </text>
                  </g>
                )}
              </svg>
            ) : (
              <svg width={idealSvgWidth} height={channels.length * ROW_HEIGHT}>
                {/* Vertical sample grid lines */}
                {Array.from({ length: maxSamples }, (_, i) => (
                  <line
                    key={i}
                    x1={i * SAMPLE_WIDTH}
                    y1={0}
                    x2={i * SAMPLE_WIDTH}
                    y2={channels.length * ROW_HEIGHT}
                    stroke="#1e293b"
                    strokeWidth={1}
                  />
                ))}

                {channels.map((ch, rowIdx) => {
                  const oy = rowIdx * ROW_HEIGHT;
                  return (
                    <g key={ch.id} transform={`translate(0, ${oy})`}>
                      <line
                        x1={0}
                        y1={ROW_HEIGHT}
                        x2={idealSvgWidth}
                        y2={ROW_HEIGHT}
                        stroke="#1e293b"
                        strokeWidth={1}
                      />
                      {ch.samples.map((val, i) => {
                        const x0 = i * SAMPLE_WIDTH;
                        const x1 = x0 + SAMPLE_WIDTH;
                        const prev = i > 0 ? ch.samples[i - 1] : val;
                        const y = val === 1 ? HIGH_Y : val === 0 ? LOW_Y : MID_Y;
                        const prevY = prev === 1 ? HIGH_Y : prev === 0 ? LOW_Y : MID_Y;
                        const color = LOGIC_COLORS[val];

                        if (val === 'X') {
                          return (
                            <rect
                              key={i}
                              x={x0}
                              y={HIGH_Y}
                              width={SAMPLE_WIDTH}
                              height={LOW_Y - HIGH_Y}
                              fill="rgba(245, 158, 11, 0.28)"
                              stroke={LOGIC_COLORS.X}
                              strokeWidth={1}
                            />
                          );
                        }

                        return (
                          <g key={i}>
                            {prev !== val && (
                              <line
                                x1={x0}
                                y1={prevY}
                                x2={x0}
                                y2={y}
                                stroke={color}
                                strokeWidth={2}
                              />
                            )}
                            <line
                              x1={x0}
                              y1={y}
                              x2={x1}
                              y2={y}
                              stroke={color}
                              strokeWidth={2}
                              strokeDasharray={val === 'Z' ? '4 3' : undefined}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

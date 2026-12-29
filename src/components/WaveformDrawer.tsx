import React, { useEffect, useRef } from 'react';
import { Trash2, X } from 'lucide-react';
import type { LogicValue } from '../core/types';
import { LOGIC_COLORS } from '../core/types';

export interface WaveformChannel {
  id: string;
  label: string;
  samples: LogicValue[];
}

interface WaveformDrawerProps {
  channels: WaveformChannel[];
  onClear: () => void;
  onClose: () => void;
}

const SAMPLE_WIDTH = 18;
const ROW_HEIGHT = 28;
const HIGH_Y = 5;
const MID_Y = 14;
const LOW_Y = 23;

export const WaveformDrawer: React.FC<WaveformDrawerProps> = ({
  channels,
  onClear,
  onClose,
}) => {
  const maxSamples = channels.reduce((m, c) => Math.max(m, c.samples.length), 0);
  const svgWidth = Math.max(400, maxSamples * SAMPLE_WIDTH + 16);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Auto-scroll to follow live samples as they reach the right edge
    el.scrollLeft = el.scrollWidth;
  }, [channels]);

  return (
    <div className="waveform-drawer">
      <div className="waveform-header">
        <span className="waveform-title">
          Timing Diagram <small>({maxSamples} samples)</small>
        </span>
        <div className="waveform-actions">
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
          Add a Clock, Switch, Button, DIP Switch, LED, Probe, or Subcircuit Pin to record live waveforms.
        </div>
      ) : (
        <div className="waveform-body">
          <div className="waveform-labels">
            {channels.map((ch) => (
              <div key={ch.id} className="waveform-label-row" title={ch.label}>
                <span>{ch.label}</span>
                <strong
                  style={{
                    color:
                      LOGIC_COLORS[ch.samples[ch.samples.length - 1] ?? 'Z'],
                  }}
                >
                  {String(ch.samples[ch.samples.length - 1] ?? 'Z')}
                </strong>
              </div>
            ))}
          </div>

          <div ref={scrollRef} className="waveform-scroll">
            <svg width={svgWidth} height={channels.length * ROW_HEIGHT}>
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
                      x2={svgWidth}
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
          </div>
        </div>
      )}
    </div>
  );
};

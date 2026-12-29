import React, { useState } from 'react';
import { AlertTriangle, BookOpen, Lightbulb, Plus, X } from 'lucide-react';
import type { Hc74Type } from '../core/hc74';
import { HC74_DEFS } from '../core/hc74';
import { HC74_INFO, HC74_INFO_ORDER } from '../core/hc74Info';
import type { PinDef } from '../core/types';

interface Hc74InfoModalProps {
  initialType: Hc74Type;
  onClose: () => void;
  onPlaceChip?: (type: Hc74Type) => void;
}

function pinRoleBadge(pin: PinDef): { text: string; className: string } {
  if (pin.implicit === 'vcc') return { text: 'VCC', className: 'pin-role-vcc' };
  if (pin.implicit === 'gnd') return { text: 'GND', className: 'pin-role-gnd' };
  if (pin.implicit === 'nc') return { text: 'NC', className: 'pin-role-nc' };
  if (pin.direction === 'output') return { text: 'OUT', className: 'pin-role-out' };
  return { text: 'IN', className: 'pin-role-in' };
}

function pinAccentColor(pin: PinDef): string {
  if (pin.implicit === 'vcc') return '#22c55e';
  if (pin.implicit === 'gnd') return '#64748b';
  if (pin.implicit === 'nc') return '#475569';
  if (pin.direction === 'output') return '#a78bfa';
  return '#38bdf8';
}

export const Hc74InfoModal: React.FC<Hc74InfoModalProps> = ({
  initialType,
  onClose,
  onPlaceChip,
}) => {
  const [activeType, setActiveType] = useState<Hc74Type>(initialType);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  const info = HC74_INFO[activeType];
  const def = HC74_DEFS[activeType];
  const pins = def.getPins({});

  const leftPins = pins
    .filter((p) => p.side === 'left')
    .sort((a, b) => (a.pinNumber ?? 0) - (b.pinNumber ?? 0));
  const rightPins = pins
    .filter((p) => p.side === 'right')
    .sort((a, b) => (b.pinNumber ?? 0) - (a.pinNumber ?? 0));
  const sortedByPinNum = [...pins].sort(
    (a, b) => (a.pinNumber ?? 0) - (b.pinNumber ?? 0),
  );

  // SVG layout for authentic DIP pinout diagram
  const rowCount = leftPins.length;
  const rowSpacing = 24;
  const topPad = 24;
  const bodyX = 92;
  const bodyW = 96;
  const bodyH = rowCount * rowSpacing + 18;
  const svgW = 280;
  const svgH = topPad + bodyH + 18;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card hc-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="hc-modal-title-row">
            <BookOpen size={17} className="hc-modal-icon" />
            <div>
              <h3>74HC Datasheet & Pinout Reference</h3>
              <p className="modal-sub">
                Authentic DIP-14 / DIP-16 pinouts, pin functions, and lab wiring notes
              </p>
            </div>
          </div>
          <button className="tb-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="hc-modal-layout">
          {/* Left chip navigation list */}
          <nav className="hc-modal-sidebar" aria-label="74HC chips">
            {HC74_INFO_ORDER.map((t) => {
              const item = HC74_INFO[t];
              return (
                <button
                  key={t}
                  className={`hc-nav-btn ${t === activeType ? 'active' : ''}`}
                  onClick={() => {
                    setActiveType(t);
                    setHoveredPinId(null);
                  }}
                >
                  <span className="hc-nav-code">{item.partNumber}</span>
                  <span className={`hc-nav-pkg ${item.inFeKit ? 'fe' : 'extra'}`}>
                    {item.inFeKit ? item.packageType : 'Extra'}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right datasheet content */}
          <div className="hc-modal-content">
            <div className="hc-sheet-head">
              <div>
                <div className="hc-sheet-badges">
                  <span className="hc-part-pill">{info.partNumber}</span>
                  <span className="hc-meta-pill">{info.packageType}</span>
                  {info.inFeKit && <span className="hc-fe-pill">FE Lab Kit</span>}
                </div>
                <h4 className="hc-sheet-title">{info.title}</h4>
                <p className="hc-sheet-summary">{info.summary}</p>
              </div>
              {onPlaceChip && (
                <button
                  className="secondary-btn hc-place-btn"
                  onClick={() => {
                    onPlaceChip(activeType);
                    onClose();
                  }}
                >
                  <span className="btn-inline">
                    <Plus size={14} />
                    Place on Canvas
                  </span>
                </button>
              )}
            </div>

            {info.warnings.length > 0 && (
              <div className="hc-warning-box">
                <AlertTriangle size={15} className="hc-warn-icon" />
                <div>
                  {info.warnings.map((w, i) => (
                    <div key={i}>{w}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="hc-pinout-grid">
              {/* Interactive DIP SVG Diagram */}
              <div className="hc-dip-card">
                <div className="hc-section-label">DIP Pinout (Top View)</div>
                <svg
                  width={svgW}
                  height={svgH}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="hc-dip-svg"
                >
                  {/* IC Body */}
                  <rect
                    x={bodyX}
                    y={topPad}
                    width={bodyW}
                    height={bodyH}
                    rx={6}
                    fill="#0b1526"
                    stroke="#0e7490"
                    strokeWidth={1.6}
                  />
                  {/* Top Semicircle Notch */}
                  <path
                    d={`M ${bodyX + bodyW / 2 - 11} ${topPad} A 11 11 0 0 0 ${bodyX + bodyW / 2 + 11} ${topPad}`}
                    fill="#090e1a"
                    stroke="#0e7490"
                    strokeWidth={1.4}
                  />
                  {/* Chip Part Code in center */}
                  <text
                    x={bodyX + bodyW / 2}
                    y={topPad + bodyH / 2 + 4}
                    textAnchor="middle"
                    fill="#67e8f9"
                    fontSize={13}
                    fontWeight={700}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {info.partNumber}
                  </text>

                  {/* Left pins 1..N/2 */}
                  {leftPins.map((pin, idx) => {
                    const cy = topPad + 20 + idx * rowSpacing;
                    const isHover = hoveredPinId === pin.id;
                    const accent = pinAccentColor(pin);
                    return (
                      <g
                        key={pin.id}
                        className="hc-svg-pin"
                        onMouseEnter={() => setHoveredPinId(pin.id)}
                        onMouseLeave={() => setHoveredPinId(null)}
                      >
                        {isHover && (
                          <rect
                            x={4}
                            y={cy - 10}
                            width={bodyX + 18}
                            height={20}
                            rx={4}
                            fill="rgba(56, 189, 248, 0.14)"
                          />
                        )}
                        {/* Pin lead box */}
                        <rect
                          x={bodyX - 24}
                          y={cy - 7}
                          width={24}
                          height={14}
                          rx={2}
                          fill={isHover ? accent : '#132036'}
                          stroke={accent}
                          strokeDasharray={pin.implicit === 'nc' ? '3 2' : undefined}
                          strokeWidth={isHover ? 1.6 : 1.1}
                        />
                        <text
                          x={bodyX - 12}
                          y={cy + 3.5}
                          textAnchor="middle"
                          fill={isHover ? '#0b1120' : '#cbd5e1'}
                          fontSize={10}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {pin.pinNumber}
                        </text>
                        <text
                          x={bodyX - 30}
                          y={cy + 3.5}
                          textAnchor="end"
                          fill={isHover ? '#f8fafc' : accent}
                          fontSize={11}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {pin.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Right pins N..N/2+1 */}
                  {rightPins.map((pin, idx) => {
                    const cy = topPad + 20 + idx * rowSpacing;
                    const isHover = hoveredPinId === pin.id;
                    const accent = pinAccentColor(pin);
                    const rightEdge = bodyX + bodyW;
                    return (
                      <g
                        key={pin.id}
                        className="hc-svg-pin"
                        onMouseEnter={() => setHoveredPinId(pin.id)}
                        onMouseLeave={() => setHoveredPinId(null)}
                      >
                        {isHover && (
                          <rect
                            x={rightEdge - 18}
                            y={cy - 10}
                            width={svgW - rightEdge + 14}
                            height={20}
                            rx={4}
                            fill="rgba(56, 189, 248, 0.14)"
                          />
                        )}
                        <rect
                          x={rightEdge}
                          y={cy - 7}
                          width={24}
                          height={14}
                          rx={2}
                          fill={isHover ? accent : '#132036'}
                          stroke={accent}
                          strokeDasharray={pin.implicit === 'nc' ? '3 2' : undefined}
                          strokeWidth={isHover ? 1.6 : 1.1}
                        />
                        <text
                          x={rightEdge + 12}
                          y={cy + 3.5}
                          textAnchor="middle"
                          fill={isHover ? '#0b1120' : '#cbd5e1'}
                          fontSize={10}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {pin.pinNumber}
                        </text>
                        <text
                          x={rightEdge + 30}
                          y={cy + 3.5}
                          textAnchor="start"
                          fill={isHover ? '#f8fafc' : accent}
                          fontSize={11}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {pin.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Pin Description Table */}
              <div className="hc-pins-card">
                <div className="hc-section-label">Pin Descriptions (hover to highlight)</div>
                <div className="hc-pin-table-wrap">
                  <table className="hc-pin-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Pin</th>
                        <th>Role</th>
                        <th>Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedByPinNum.map((pin) => {
                        const badge = pinRoleBadge(pin);
                        const isHover = hoveredPinId === pin.id;
                        return (
                          <tr
                            key={pin.id}
                            className={isHover ? 'highlighted' : ''}
                            onMouseEnter={() => setHoveredPinId(pin.id)}
                            onMouseLeave={() => setHoveredPinId(null)}
                          >
                            <td className="hc-col-num">{pin.pinNumber}</td>
                            <td className="hc-col-sym">{pin.label}</td>
                            <td>
                              <span className={`pin-role-pill ${badge.className}`}>
                                {badge.text}
                              </span>
                            </td>
                            <td className="hc-col-desc">
                              {info.pinDescriptions[pin.id] ?? pin.direction}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Function / Truth Table */}
            <div className="hc-fn-section">
              <div className="hc-section-label">Function Table</div>
              <table className="tt-table hc-fn-table">
                <thead>
                  <tr>
                    {info.functionTable.headers.map((h, idx) => (
                      <th key={idx}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {info.functionTable.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {info.functionTable.notes && (
                <div className="hc-fn-notes">
                  {info.functionTable.notes.map((n, i) => (
                    <div key={i}>{n}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Practical Wiring Tip */}
            <div className="hc-tip-box">
              <Lightbulb size={15} className="hc-tip-icon" />
              <div>
                <strong>Wiring / Lab Tip:</strong> {info.wiringTip}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

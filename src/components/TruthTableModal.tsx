import React from 'react';
import { X } from 'lucide-react';
import type { TruthTableResult } from '../core/truthTable';
import { LOGIC_COLORS } from '../core/types';

interface TruthTableModalProps {
  result: TruthTableResult;
  onClose: () => void;
  onApplyRow: (assignments: Record<string, 0 | 1>) => void;
}

export const TruthTableModal: React.FC<TruthTableModalProps> = ({
  result,
  onClose,
  onApplyRow,
}) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Truth Table</h3>
            <p className="modal-sub">
              {result.inputs.length} input(s) · {result.outputs.length} output(s)
              {result.rows.length > 0 ? ` · ${result.rows.length} rows (click a row to apply)` : ''}
            </p>
          </div>
          <button className="tb-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {result.tooManyInputs ? (
            <div className="modal-empty">
              Too many inputs ({result.inputs.length}). Truth table generation supports up to 6
              switches/buttons (64 rows).
            </div>
          ) : result.inputs.length === 0 && result.outputs.length === 0 ? (
            <div className="modal-empty">
              Add at least one <strong>Switch / Button</strong> and one{' '}
              <strong>LED / Probe</strong> to generate a truth table.
            </div>
          ) : (
            <div className="tt-scroll">
              <table className="tt-table">
                <thead>
                  <tr>
                    {result.inputs.map((inp) => (
                      <th key={inp.id} className="tt-in">
                        {inp.label}
                      </th>
                    ))}
                    {result.outputs.map((out, idx) => (
                      <th
                        key={out.id}
                        className={`tt-out ${idx === 0 ? 'tt-divider' : ''}`}
                      >
                        {out.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      onClick={() => {
                        const assignments: Record<string, 0 | 1> = {};
                        result.inputs.forEach((inp, i) => {
                          assignments[inp.id] = row.inputs[i];
                        });
                        onApplyRow(assignments);
                      }}
                      title="Click to apply these input values to the circuit"
                    >
                      {row.inputs.map((val, i) => (
                        <td
                          key={i}
                          style={{ color: LOGIC_COLORS[val], fontWeight: val === 1 ? 700 : 500 }}
                        >
                          {val}
                        </td>
                      ))}
                      {row.outputs.map((val, i) => (
                        <td
                          key={i}
                          className={i === 0 ? 'tt-divider' : ''}
                          style={{ color: LOGIC_COLORS[val], fontWeight: val === 1 ? 700 : 500 }}
                        >
                          {String(val)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

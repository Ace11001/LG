import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  FileImage,
  FileSpreadsheet,
  ListChecks,
  Printer,
  X,
} from 'lucide-react';
import type { CircuitDocument } from '../core/types';
import {
  exportCircuitToSvg,
  renderSvgToPngBlob,
  type ExportDiagramStyle,
  type ExportSchematicOptions,
} from '../core/exporter';
import { formatBomCsv, formatBomMarkdown } from '../core/bom';

interface ExportModalProps {
  doc: CircuitDocument;
  onClose: () => void;
}

function makeSafeFilename(name: string, ext: string): string {
  const base =
    (name.trim() || 'circuit')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'circuit';
  return `${base}.${ext}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ExportModal: React.FC<ExportModalProps> = ({ doc, onClose }) => {
  const is74hc = doc.mode === '74hc';
  const [activeTab, setActiveTab] = useState<'schematic' | 'bom'>('schematic');
  const [style, setStyle] = useState<ExportDiagramStyle>(is74hc ? 'wiring' : 'symbolic');
  const [iecSymbols, setIecSymbols] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [showTitleBlock, setShowTitleBlock] = useState(true);
  const [showDesignators, setShowDesignators] = useState(true);
  const [includePowerRails, setIncludePowerRails] = useState(is74hc);
  const [routeConstantsToRails, setRouteConstantsToRails] = useState(is74hc);
  const [includeBomTable, setIncludeBomTable] = useState(false);
  const [subtitle, setSubtitle] = useState('');
  const [pngScale, setPngScale] = useState<2 | 3 | 4>(3);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const options = useMemo<ExportSchematicOptions>(
    () => ({
      style,
      iecSymbols,
      showGrid,
      showTitleBlock,
      showDesignators,
      includePowerRails: style === 'wiring' || is74hc ? includePowerRails : false,
      routeConstantsToRails:
        (style === 'wiring' || is74hc) && includePowerRails && routeConstantsToRails,
      includeBomTable,
      subtitle,
    }),
    [
      style,
      iecSymbols,
      showGrid,
      showTitleBlock,
      showDesignators,
      includePowerRails,
      routeConstantsToRails,
      includeBomTable,
      subtitle,
      is74hc,
    ],
  );

  const exportResult = useMemo(() => exportCircuitToSvg(doc, options), [doc, options]);

  const previewUrl = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportResult.svg)}`,
    [exportResult.svg],
  );

  const flashCopied = (key: string) => {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([exportResult.svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownload(blob, makeSafeFilename(doc.name, 'svg'));
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    setErrorMsg(null);
    try {
      const pngBlob = await renderSvgToPngBlob(
        exportResult.svg,
        exportResult.width,
        exportResult.height,
        pngScale,
      );
      triggerDownload(pngBlob, makeSafeFilename(doc.name, 'png'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleCopySvg = async () => {
    try {
      await navigator.clipboard.writeText(exportResult.svg);
      flashCopied('svg');
    } catch {
      setErrorMsg('Clipboard access blocked by browser.');
    }
  };

  const handleCopyBomMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(formatBomMarkdown(exportResult.bom, doc.name));
      flashCopied('md');
    } catch {
      setErrorMsg('Clipboard access blocked by browser.');
    }
  };

  const handleDownloadBomCsv = () => {
    const csv = formatBomCsv(exportResult.bom);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerDownload(blob, makeSafeFilename(`${doc.name}-bom`, 'csv'));
  };

  const showRailOptions = style === 'wiring' || is74hc;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card export-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Lab Report Export and Parts List"
      >
        <div className="modal-header">
          <div className="hc-modal-title-row">
            <Printer size={18} className="export-modal-icon" />
            <div>
              <h3>Lab Report Export &amp; BOM</h3>
              <p className="modal-sub">
                Print-ready white-background SVG/PNG schematics (IEC 60617 &amp; 74HC DIP) and Parts List
              </p>
            </div>
          </div>
          <div className="export-header-right">
            <div className="mode-toggle" role="tablist">
              <button
                className={`mode-btn ${activeTab === 'schematic' ? 'active' : ''}`}
                onClick={() => setActiveTab('schematic')}
                role="tab"
                aria-selected={activeTab === 'schematic'}
              >
                <span className="btn-inline">
                  <FileImage size={12} />
                  Schematic
                </span>
              </button>
              <button
                className={`mode-btn ${activeTab === 'bom' ? 'active' : ''}`}
                onClick={() => setActiveTab('bom')}
                role="tab"
                aria-selected={activeTab === 'bom'}
              >
                <span className="btn-inline">
                  <ListChecks size={12} />
                  Parts List ({exportResult.bom.items.length})
                </span>
              </button>
            </div>
            <button className="tb-btn" onClick={onClose} title="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        {activeTab === 'schematic' ? (
          <div className="export-layout">
            <aside className="export-controls">
              <div className="export-section">
                <div className="hc-section-label">Diagram Type</div>
                <div className="export-style-grid">
                  <button
                    className={`freq-pill ${style === 'symbolic' ? 'active' : ''}`}
                    onClick={() => setStyle('symbolic')}
                    title="Simbolni načrt — IEC 60617 rectangular symbols"
                  >
                    Simbolni načrt
                  </button>
                  <button
                    className={`freq-pill ${style === 'wiring' ? 'active' : ''}`}
                    onClick={() => {
                      setStyle('wiring');
                      setIncludePowerRails(true);
                    }}
                    title="Vezalni načrt — 74HC DIP wiring diagram with power rails"
                  >
                    Vezalni načrt
                  </button>
                </div>
              </div>

              <div className="export-section">
                <div className="hc-section-label">Options</div>
                {style === 'symbolic' && !is74hc && (
                  <label className="export-check">
                    <input
                      type="checkbox"
                      checked={iecSymbols}
                      onChange={(e) => setIecSymbols(e.target.checked)}
                    />
                    <span>IEC 60617 symbols (&amp;, ≥1, =1, bubbles)</span>
                  </label>
                )}
                <label className="export-check">
                  <input
                    type="checkbox"
                    checked={showDesignators}
                    onChange={(e) => setShowDesignators(e.target.checked)}
                  />
                  <span>Reference designators (IC1, G1, SW1…)</span>
                </label>
                <label className="export-check">
                  <input
                    type="checkbox"
                    checked={showTitleBlock}
                    onChange={(e) => setShowTitleBlock(e.target.checked)}
                  />
                  <span>Header title block</span>
                </label>
                {showTitleBlock && (
                  <div className="prop-field export-subtitle-field">
                    <label>Subtitle / Course (optional)</label>
                    <input
                      type="text"
                      value={subtitle}
                      placeholder="e.g. Lab 3 — FE Digitalne strukture"
                      onChange={(e) => setSubtitle(e.target.value)}
                    />
                  </div>
                )}

                {showRailOptions && (
                  <>
                    <label className="export-check">
                      <input
                        type="checkbox"
                        checked={includePowerRails}
                        onChange={(e) => setIncludePowerRails(e.target.checked)}
                      />
                      <span>Auto-draw VDD / GND bus rails</span>
                    </label>
                    {includePowerRails && (
                      <label className="export-check export-check-indent">
                        <input
                          type="checkbox"
                          checked={routeConstantsToRails}
                          onChange={(e) => setRouteConstantsToRails(e.target.checked)}
                        />
                        <span>Route Logic 1 / 0 ties to rails</span>
                      </label>
                    )}
                  </>
                )}

                <label className="export-check">
                  <input
                    type="checkbox"
                    checked={includeBomTable}
                    onChange={(e) => setIncludeBomTable(e.target.checked)}
                  />
                  <span>Embed Parts List (BOM) table</span>
                </label>
                <label className="export-check">
                  <input
                    type="checkbox"
                    checked={showGrid}
                    onChange={(e) => setShowGrid(e.target.checked)}
                  />
                  <span>Subtle alignment dot grid</span>
                </label>
              </div>

              <div className="export-section">
                <div className="hc-section-label">PNG Resolution</div>
                <div className="export-scale-row">
                  {([2, 3, 4] as const).map((s) => (
                    <button
                      key={s}
                      className={`freq-pill ${pngScale === s ? 'active' : ''}`}
                      onClick={() => setPngScale(s)}
                    >
                      {s}× {s === 3 ? 'Print' : s === 4 ? 'Hi-DPI' : ''}
                    </button>
                  ))}
                </div>
                <div className="export-dims">
                  SVG: {exportResult.width} × {exportResult.height} px
                  <br />
                  PNG: {exportResult.width * pngScale} × {exportResult.height * pngScale} px
                </div>
              </div>

              {errorMsg && <div className="contention-banner">{errorMsg}</div>}

              <div className="export-actions-stack">
                <button className="secondary-btn export-primary-btn" onClick={handleDownloadSvg}>
                  <span className="btn-inline">
                    <Download size={14} />
                    Download SVG (Vector)
                  </span>
                </button>
                <button
                  className="secondary-btn"
                  onClick={handleDownloadPng}
                  disabled={exportingPng}
                >
                  <span className="btn-inline">
                    <FileImage size={14} />
                    {exportingPng ? 'Rendering PNG…' : `Download PNG (${pngScale}×)`}
                  </span>
                </button>
                <button className="secondary-btn subtle" onClick={handleCopySvg}>
                  <span className="btn-inline">
                    {copiedKey === 'svg' ? <Check size={14} /> : <ClipboardCopy size={14} />}
                    {copiedKey === 'svg' ? 'SVG Copied!' : 'Copy SVG Markup'}
                  </span>
                </button>
              </div>
            </aside>

            <div className="export-preview-pane">
              <div className="export-preview-paper">
                <img
                  src={previewUrl}
                  alt={`Print preview of ${doc.name}`}
                  className="export-preview-img"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="bom-tab-body">
            <div className="bom-toolbar">
              <div className="bom-stats">
                <span className="hc-meta-pill">{exportResult.bom.totalIcs} ICs</span>
                <span className="hc-meta-pill">
                  {exportResult.bom.totalComponents} Total Blocks
                </span>
                <span className="hc-meta-pill">{exportResult.bom.totalWires} Wires</span>
              </div>
              <div className="bom-actions">
                <button className="secondary-btn" onClick={handleCopyBomMarkdown}>
                  <span className="btn-inline">
                    {copiedKey === 'md' ? <Check size={13} /> : <ClipboardCopy size={13} />}
                    {copiedKey === 'md' ? 'Markdown Copied!' : 'Copy Markdown'}
                  </span>
                </button>
                <button className="secondary-btn" onClick={handleDownloadBomCsv}>
                  <span className="btn-inline">
                    <FileSpreadsheet size={13} />
                    Download CSV
                  </span>
                </button>
              </div>
            </div>

            {exportResult.bom.items.length === 0 ? (
              <div className="modal-empty">
                No components on the active canvas yet. Place gates, 74HC chips, or I/O blocks to generate a Parts List.
              </div>
            ) : (
              <div className="bom-table-wrap">
                <table className="hc-pin-table bom-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Part</th>
                      <th>Description</th>
                      <th>Package</th>
                      <th>Designators</th>
                      <th>Qty</th>
                      <th>Usage / Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exportResult.bom.items.map((item, idx) => (
                      <tr key={item.key}>
                        <td className="hc-col-num">{idx + 1}</td>
                        <td className="hc-col-sym">{item.part}</td>
                        <td className="hc-col-desc">{item.description}</td>
                        <td>
                          <span className="hc-meta-pill">{item.packageType}</span>
                        </td>
                        <td className="hc-col-sym">{item.designators.join(', ')}</td>
                        <td className="hc-col-num">{item.quantity}</td>
                        <td className="hc-col-desc">{item.utilization ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

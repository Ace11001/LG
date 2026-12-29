# DLLS — Digital Logic Lab Simulator

A web-based **4-state digital logic simulation suite** built with React, TypeScript, Vite, and HTML5 Canvas 2D.

## Features

* **4-State Simulation Engine:** Supports `0` (LOW), `1` (HIGH), `X` (unknown / contention / oscillation), and `Z` (high-impedance / floating) with event-driven delta-cycle propagation, multi-driver contention detection, and oscillation guard.
* **Strict `Std` vs `74HC` Modes:**
  * **Standard Mode:** Active-high gates (2–8 inputs), buffers, tri-state buffer, Half/Full Adders, 2:1/4:1 Mux, 1:2/1:4 Demux, 2:4 Decoder, SR / Gated SR / D Latches, and D/JK/T Flip-Flops.
  * **`74HC` Mode:** Authentic DIP-14 / DIP-16 packages (`74HC00`, `02`, `04`, `08`, `10`, `20`, `27`, `32`, `86`, `73`, `74`, `138`, `139`, `151`, `153`, `161`, `283`, `390`) with visible pin numbers (`1..14`/`1..16`), counter-clockwise datasheet pinouts, DIP top notch, auto-powered `VCC`/`GND` pins, and a built-in **74HC Datasheet & Pinout Reference**.
* **Shared I/O:** Logic `0`/`1`, Toggle Switch, Push Button, 4-bit & 8-bit DIP Switches, independent multi-frequency Clock (`1/2/4/8 Hz` presets + global speed multiplier), LED, compact pointed Logic Probe, and 1/2/4-digit Hex 7-Segment Displays.
* **Custom Reusable Subcircuits:** Create nested custom ICs with `SUB_IN`/`SUB_OUT` boundary pins, isolated per-instance sequential & clock state, cycle detection, breadcrumb live-instance inspection, self-contained JSON export, and a global browser IC library.
* **Orthogonal Wiring & CAD UX:** Grid-snapped (toggleable) Manhattan routing, manual waypoints, segment dragging, T-junction dots, orthogonal wire preservation on move/rotate, obstacle-aware A\* auto-routing, undo/redo, copy/paste/duplicate, pan/select tools, fit-to-view, pin hover tooltips, workspace autosave, and validated JSON import/export.
* **Analysis & Timing Tools:** Exhaustive Truth Table generator (click any row to apply inputs), **Ideal vs Timing (ns)** simulation mode with per-type & per-component propagation delays, inertial delay cancellation, **Stage & Apply** simultaneous input transitions, **Race Variance** jitter, automatic **Static-1 / Static-0 / Dynamic hazard detection**, and an upgraded **Timing Diagram** with nanosecond zoom, `T1`/`T2` Δt cursors, and wire pinning.
* **Lab-Report Export & IEC 60617:** Live **IEC 60617** symbol toggle (`&`, `≥1`, `=1`, `1`, negation bubbles, `>` clock triangles), print-ready white-background **SVG & Hi-DPI PNG (2×/3×/4×)** exporter (*Simbolni načrt* & *Vezalni načrt* with auto-drawn `VDD`/`GND` rails and `Logic 1`/`0` rail ties), plus auto-generated **Parts List / BOM** (Markdown & CSV).

## Getting Started

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit tests
npm run build    # Type-check and build production bundle
```

# DLLS — Digital Logic Lab Simulator

A web-based **4-state digital logic simulation suite** built with React, TypeScript, Vite, and HTML5 Canvas 2D.

## Features

* **4-State Simulation Engine:** Supports `0` (LOW), `1` (HIGH), `X` (unknown / contention / oscillation), and `Z` (high-impedance / floating) with event-driven delta-cycle propagation and oscillation detection.
* **Strict `Std` vs `74HC` Modes:**
  * **Standard Mode:** Clean active-high gates, buffers, tri-state buffer, Half/Full Adders, 2:1/4:1 Mux, 1:2/1:4 Demux, 2:4 Decoder, SR Latch, D/JK/T Flip-Flops.
  * **`74HC` Mode:** Authentic DIP-14 / DIP-16 packages (`74HC00`, `02`, `04`, `08`, `32`, `86`, `74`, `138`, `151`, `161`, `283`) with counter-clockwise datasheet pinouts, DIP top notch, and auto-powered `VCC`/`GND` pins.
* **Shared I/O:** Logic `0`/`1`, Toggle Switch, Push Button, independent multi-frequency Clock (`1/2/4/8 Hz` presets + global speed multiplier), LED, compact pointed Logic Probe, and 4-bit Hex 7-Segment Display.
* **Orthogonal Wiring & CAD UX:** Grid-snapped (toggleable) Manhattan routing, manual waypoints, segment dragging, T-junction dots, obstacle-aware A\* auto-routing, undo/redo, copy/paste/duplicate, pan/select tools, fit-to-view, pin hover tooltips, and JSON import/export with editable circuit names.
* **Analysis Tools:** Exhaustive Truth Table generator (click any row to apply inputs) and an auto-scrolling live 4-state Timing Diagram / Waveform viewer.

## Getting Started

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit tests
npm run build    # Type-check and build production bundle
```

## Notes

See [NOTES.md](./NOTES.md) for architecture details, design decisions, known behaviors, and future ideas.

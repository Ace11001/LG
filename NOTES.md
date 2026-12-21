# DLLS — Digital Logic Lab Simulator (Project Notes & Context)

## Overview
**DLLS (Digital Logic Lab Simulator)** is a web-based 4-state digital logic simulation suite built with **React + TypeScript + Vite + HTML5 Canvas 2D** and unit-tested with **Vitest**.

### Locked-In Design Decisions
* **4-state logic engine:** `0` (LOW), `1` (HIGH), `X` (unknown / contention / oscillation), `Z` (high-impedance / floating).
* **Blank canvas on startup:** Starts empty at `(0, 0)`, `100%` zoom. The starter demo stays accessible via **Load Starter Demo** in the left panel (`Std` mode).
* **Strict mode separation (`Std` vs `74HC`):** Standard active-high logic blocks and real-world `74HC` DIP chips cannot be mixed on the same canvas. Shared I/O (`0`, `1`, Switch, Button, Clock, LED, Probe, 7-Segment) works in both modes. `mode` is saved in exported JSON and auto-switched on import.
* **74HC DIP packages:** Slim authentic DIP-14 (`4×8`) and DIP-16 (`4×9`) rectangles with counter-clockwise datasheet pinouts, top semicircle notch, and **implicit auto-powered `VCC`/`GND` pins** (no power wires needed).
* **Real hardware pin rules:** Unused inputs float (`Z`) rather than defaulting to `0` (e.g., tie unused `B2`/`B3` pins on the 7-Segment Display to `0`).
* **Neat orthogonal wiring:** Grid-snapped (toggleable) Manhattan polylines, exit-direction awareness, manual waypoints, collinear segment collapse, perpendicular segment dragging, T-junction dots, and obstacle-aware A\* auto-routing.

---

## Architecture & Key Files

| File | Responsibility |
| :--- | :--- |
| `src/core/types.ts` | Core types (`LogicValue`, `CircuitMode`, `ComponentInstance`, `Wire`, `CircuitDocument`, `PinDef.implicit`). |
| `src/core/logic.ts` | Pure 4-state boolean logic and multi-driver net resolution. |
| `src/core/components.ts` | Declarative registry for shared I/O and standard logic blocks. |
| `src/core/hc74.ts` | Authentic DIP-14/DIP-16 `74HC` chip definitions (`00`, `02`, `04`, `08`, `32`, `86`, `74`, `138`, `151`, `161`, `283`). |
| `src/core/engine.ts` | Headless event-driven delta-cycle simulator with union-find nets, contention detection, oscillation guard (`MAX_DELTA_CYCLES = 256`), and implicit `VCC`/`GND` rails. |
| `src/core/geometry.ts` | Grid snapping, Manhattan routing, collinear cleanup, hit-testing, segment dragging, T-junction dot detection. |
| `src/core/autoRoute.ts` | Grid-based obstacle-aware A\* wire router with bend penalty. |
| `src/core/clipboard.ts` | Copy/paste/duplicate with internal wire filtering, ID remapping, and circuit bounds for Fit-to-View. |
| `src/core/truthTable.ts` | Exhaustive truth table generator (up to 6 `SWITCH`/`BUTTON` inputs → 64 rows). |
| `src/canvas/renderer.ts` | High-DPI Canvas 2D renderer (grid, 4-state wires, junction dots, DIP notches, glowing 7-seg, compact pointed Probe, pin tooltips). |
| `src/components/CircuitCanvas.tsx` | Canvas interaction state machine (select, pan/hand tool, wire drawing, waypoint/segment dragging, box select, drag-and-drop). |
| `src/components/TruthTableModal.tsx` | Truth table modal (click a row to apply inputs to the live circuit). |
| `src/components/WaveformDrawer.tsx` | Auto-scrolling live 4-state timing diagram drawer (64-sample rolling window). |
| `src/App.tsx` / `src/App.css` | 2-row CAD toolbar, roomier dark-scrollbar collapsible left palette, right inspector, independent per-clock scheduler, JSON import/export. |

---

## Completed Milestones
* **Phase 1:** Core 4-state engine, standardized rectangular blocks, orthogonal wiring, starter demo, undo/redo, JSON import/export.
* **Phase 2:** Separate `Buffers` category, collapsible accordion palette, Half/Full Adders, Mux/Demux/Decoder, SR/D/JK/T Flip-Flops, 4-bit Hex 7-Segment Display.
* **Phase 3:** Copy/paste/duplicate (`Ctrl+C/V/D`), Select All (`Ctrl+A`), Fit to View (`F`), wire & multi-select inspector with contention warnings, pin hover tooltips, wire snap dot.
* **Phase 4:** Truth Table generator, live auto-scrolling Waveform drawer, obstacle-aware A\* Auto-Route.
* **74HC Mode & Polish:** Separated `Std | 74HC` mode with 11 DIP-14/DIP-16 chips and auto-powered `VCC`/`GND`; 2-row toolbar (no scrollbar); roomier left panel; dark custom scrollbars; editable circuit/export name; blank canvas startup; Hand/Pan tool (`H`); Push Button drag fix; independent per-clock frequencies (`1/2/4/8 Hz` presets + global speed multiplier); compact pointed Logic Probe.

---

## Known Behavior & Gotchas
1. **Truth Table input discovery:** `generateTruthTable()` currently sweeps **`SWITCH`** and **`BUTTON`** components only. It does **not** sweep `CLOCK` sources, so circuits driven purely by clocks (like `ProbeAndCLKtest`) show 0 input columns with clocks fixed at `0`.
2. **Duplicate overlapping placement:** Clicking a palette item multiple times without moving the cursor or canvas places new components at the same coordinates (e.g., two `CLOCK` blocks stacked at `(240, 200)` in `ProbeAndCLKtest`).
3. **Hazards & race conditions (current engine):** Zero-delay delta-cycle settlement returns only the final stable state per `settle()` call.
   * **Static/dynamic hazards (glitches)** are settled out and not visible in the Waveform drawer.
   * **Synchronous flip-flop races** are idealized away (zero clock skew / setup / hold skew).
   * **Unstable feedback loops** are caught by `MAX_DELTA_CYCLES = 256` and flagged as `Oscillation detected`.

---

## Future Ideas / Backlog *(not currently scheduled)*
* **Custom Subcircuits / Reusable ICs (Option B):**
  * Extend `CircuitDocument` with `subcircuits?: Record<string, SubcircuitDef>`.
  * Add `SUB_IN` and `SUB_OUT` boundary pin primitives.
  * Give `SimulationEngine` a `childEngines: Map<string, SimulationEngine>` keyed by instance ID so each IC copy keeps isolated flip-flop state, plus a recursion guard (`activeStack`).
  * Add breadcrumb editing UX (`Main > MyIC`) by double-clicking any subcircuit block.
* **Optional Timing / Delay Mode (Hazards & Glitches):**
  * Add an optional per-gate nanosecond propagation delay queue (e.g., `10 ns` standard, `15 ns` `74HC`) and log intermediate transitions to the Waveform drawer so static-1/0 and dynamic hazards visibly spike on the graph.
* **Truth Table `CLOCK` option:** *(Deferred / intentional for now)* — keep truth tables focused on `SWITCH`/`BUTTON` combinational inputs rather than sweeping `CLOCK` sources.
* **Offset newly clicked palette components:** Automatically nudge click-added blocks by `+20/+20` when another block already sits at that exact spot so they don't stack invisibly.
* **Multi-Bit Buses:** Bundle N wires with splitter/combiner blocks and width labels (`[3:0]`).
* **Desktop Packaging (Tauri):** Wrap the existing Vite web app into a lightweight native Windows `.exe` with native file dialogs.

---

## Dev Commands
```bash
npm run dev      # Start local Vite dev server
npm test         # Run Vitest unit tests (23 tests across 6 files)
npm run build    # Type-check (tsc -b) and build production bundle
```

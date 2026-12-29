# DLLS — Digital Logic Lab Simulator (Project Notes & Context)

## Overview
**DLLS (Digital Logic Lab Simulator)** is a web-based 4-state digital logic simulation suite built with **React + TypeScript + Vite + HTML5 Canvas 2D** and unit-tested with **Vitest**. Its primary roadmap is tailored to university digital logic lab courses (specifically **Univerza v Ljubljani, FE — Digitalne strukture**) so students can design, simulate, debug hazards/races, and export lab-report schematics.

### Locked-In Design Decisions
* **4-state logic engine:** `0` (LOW), `1` (HIGH), `X` (unknown / contention / oscillation), `Z` (high-impedance / floating).
* **Blank canvas on startup (with workspace autosave):** Starts empty at `(0, 0)`, `100%` zoom if no autosaved session exists in `localStorage` (`dlls_workspace_v1`). The starter demo stays accessible via **Load Starter Demo** in the left panel (`Std` mode).
* **Strict mode separation (`Std` vs `74HC`):** Standard active-high logic blocks and real-world `74HC` DIP chips cannot be mixed on the same canvas (subcircuits are also scoped per mode). Shared I/O (`0`, `1`, Switch, Button, 4/8-bit DIP Switch, Clock, LED, Probe, 1/2/4-digit 7-Segment) works in both modes. `mode` is saved in exported JSON and auto-switched on import.
* **74HC DIP packages:** Slim authentic DIP-14 (`4×8`) and DIP-16 (`4×9`) rectangles with counter-clockwise datasheet pinouts, top semicircle notch, and **implicit auto-powered `VCC`/`GND` pins** (no power wires needed on canvas; optional `VDD`/`GND` bus rails planned for M4 wiring-diagram export).
* **Real hardware pin rules:** Unused inputs float (`Z`) rather than defaulting to `0` (e.g., tie unused `B2`/`B3` pins on the 7-Segment Display to `0`).
* **Neat orthogonal wiring:** Grid-snapped (toggleable) Manhattan polylines, exit-direction awareness, manual waypoints, collinear segment collapse, perpendicular segment dragging, T-junction dots, obstacle-aware A\* auto-routing, and strict orthogonality preserved when moving/rotating components or editing subcircuit boundary pins.
* **Reusable custom subcircuits:** `SUB_IN` / `SUB_OUT` boundary pins with stable IDs across renames, isolated `childEngines` per instance (separate flip-flop & clock state), cycle detection, breadcrumb navigation (`Main › IC`), live-instance vs. standalone testing, self-contained JSON closure export, and global browser IC library (`dlls_subcircuit_library_v1`).

---

## Architecture & Key Files

| File | Responsibility |
| :--- | :--- |
| `src/core/types.ts` | Core types (`LogicValue`, `CircuitMode`, `ComponentInstance`, `Wire`, `SubcircuitDef`, `CircuitDocument`, `PinDef.implicit`). |
| `src/core/logic.ts` | Pure 4-state boolean logic and multi-driver net resolution. |
| `src/core/components.ts` | Declarative registry for shared I/O (including `DIP_SW_4`/`8`, `SEVEN_SEG_2`/`4`, `SUB_IN`/`SUB_OUT`) and standard logic blocks. |
| `src/core/hc74.ts` | Authentic DIP-14/DIP-16 `74HC` chip definitions (all 15 FE lab chips: `00`, `02`, `04`, `08`, `10`, `20`, `27`, `32`, `86`, `73`, `74`, `139`, `151`, `153`, `390` + 3 extras: `138`, `161`, `283`) with physical `pinNumber` metadata. |
| `src/core/hc74Info.ts` | Datasheet metadata for all 18 `74HC` chips (summaries, breadboard warnings, pin descriptions, function tables, wiring tips). |
| `src/components/Hc74InfoModal.tsx` | Interactive 74HC Datasheet & Pinout Reference modal with hover-synced SVG DIP diagram, pin table, warnings, and one-click placement. |
| `src/core/subcircuits.ts` | Boundary-pin layout, cycle detection (`wouldCreateCycle`), transitive closure bundling, usage cleanup, and `localStorage` IC library. |
| `src/core/document.ts` | JSON document schema validation (`validateCircuitDocument`), parent wire resync when subcircuit pins change (`syncSubcircuitInstanceWires`), and workspace autosave (`dlls_workspace_v1`). |
| `src/core/delays.ts` | Realistic per-type propagation delays (`10 ns` Std, Philips/TI `74HC` typicals), internal multi-gate DIP group mapping, and optional Race Variance delay jitter. |
| `src/core/timing.ts` | Piecewise-constant nanosecond waveform trace helpers and automatic Static-1, Static-0, and Dynamic hazard/glitch detection. |
| `src/core/engine.ts` | Headless 4-state simulator with cached `NetGraph` by structural topology, Ideal delta-cycle mode, discrete-event nanosecond Timing mode (with inertial delay cancellation & Race Variance), multi-driver contention, oscillation guard, implicit `VCC`/`GND` rails, isolated nested `childEngines`, and hierarchical clocks. |
| `src/core/geometry.ts` | Grid snapping, Manhattan routing, collinear cleanup, orthogonal endpoint updates (`updateWireEndpointOrthogonal`), hit-testing, segment dragging, T-junction dot detection. |
| `src/core/autoRoute.ts` | Grid-based obstacle-aware A\* wire router with bend penalty. |
| `src/core/clipboard.ts` | Copy/paste/duplicate with internal wire filtering, ID remapping, and circuit bounds for Fit-to-View. |
| `src/core/truthTable.ts` | Exhaustive truth table generator (up to 6 `SWITCH`/`BUTTON`/`SUB_IN` inputs → 64 rows). |
| `src/core/iec60617.ts` | IEC 60617 qualifying symbols (`&`, `≥1`, `=1`, `1`, `▽`, `Σ`, `MUX`, `DMUX`, `X/Y`, `SR`, `D`, `JK`, `T`), negation bubbles (`○`), and dynamic clock triangles (`>`). |
| `src/core/bom.ts` | Deterministic schematic designator assignment (`IC1`, `G1`, `SW1`…), grouped Parts List / BOM generator with 74HC gate/unit utilization, plus Markdown and CSV formatters. |
| `src/core/exporter.ts` | Print-ready white-background SVG & Hi-DPI PNG schematic exporter supporting *Simbolni načrt* (IEC 60617), *Vezalni načrt* (74HC DIP with auto-drawn `VDD`/`GND` bus rails & `Logic 1`/`0` rail ties), and embedded BOM tables. |
| `src/components/ExportModal.tsx` | Lab Report Export & BOM modal with live print preview, SVG/PNG (2×/3×/4×) downloads, and copyable Markdown / CSV Parts List. |
| `src/canvas/renderer.ts` | High-DPI Canvas 2D renderer (grid, 4-state wires, junction dots, DIP notches, DIP switches, glowing 1/2/4-digit 7-seg, compact pointed Probe, subcircuit blocks, IEC 60617 symbol toggle, staged input badges, pinned wire markers, pin tooltips). |
| `src/components/CircuitCanvas.tsx` | Canvas interaction state machine (select, pan/hand tool, wire drawing, waypoint/segment dragging, box select, drag-and-drop, double-click subcircuits). |
| `src/components/TruthTableModal.tsx` | Truth table modal (click a row to apply inputs to the active circuit). |
| `src/components/WaveformDrawer.tsx` | Dual-mode Timing Diagram drawer: 64-sample rolling window in `Ideal` mode, and proportional nanosecond timeline with zoom (`px/ns`), `T1`/`T2` cursors (`Δt`), shaded hazard highlights, and pinned wires in `Timing` mode. |
| `src/App.tsx` / `src/App.css` | 2-row CAD toolbar, collapsible left palette + Subcircuits library, breadcrumb bar, right inspector, hierarchical clock scheduler, workspace autosave, validated JSON import/export. |
| `circuits/*.json` | Hierarchical subcircuit regression test fixtures (`4bit-adder`, `8bit-adder`, `4bit-to-bcd`, `8bit-to-bcd`), verified exhaustively by `src/core/generatedCircuits.test.ts`. |

---

## Completed Milestones
* **Phase 1:** Core 4-state engine, standardized rectangular blocks, orthogonal wiring, starter demo, undo/redo, JSON import/export.
* **Phase 2:** Separate `Buffers` category, collapsible accordion palette, Half/Full Adders, Mux/Demux/Decoder, SR/D/JK/T Flip-Flops, 4-bit Hex 7-Segment Display.
* **Phase 3:** Copy/paste/duplicate (`Ctrl+C/V/D`), Select All (`Ctrl+A`), Fit to View (`F`), wire & multi-select inspector with contention warnings, pin hover tooltips, wire snap dot.
* **Phase 4:** Truth Table generator, live auto-scrolling Waveform drawer, obstacle-aware A\* Auto-Route.
* **74HC Mode, I/O & Subcircuits:** Separated `Std | 74HC` mode with 11 DIP-14/DIP-16 chips and auto-powered `VCC`/`GND`; `DIP_SW_4`/`8` & `SEVEN_SEG_2`/`4`; independent per-clock frequencies (`1/2/4/8 Hz` + speed multiplier); custom reusable nested Subcircuits with live-instance view & global `localStorage` IC library.
* **M1 — Stabilization & Quick Fixes:**
  * Fixed `npm run build` (`tsconfig.app.json` excludes `*.test.ts`).
  * Fixed subcircuit `handleStep` live-instance view, clocks inside nested/standalone subcircuits, active-scope Waveforms (now also tracking `BUTTON`, `DIP_SW_4`/`8`, `SUB_IN`, `SUB_OUT`) & status-bar counts, and live-view Truth Table row guard.
  * Automatic orthogonal parent-wire resync when subcircuit boundary pins change, plus orthogonal wire preservation on component drag/rotate.
  * Added workspace autosave (`localStorage`), strict JSON import validation with user-facing notices, and editable subcircuit `shortName` & `description`.
* **M2 — Complete FE 74HC Kit & Info Sheets:**
  * Added all 7 remaining FE handbook ICs: `74HC10` (Triple 3-in NAND), `74HC20` (Dual 4-in NAND with `NC` pins 3 & 11), `74HC27` (Triple 3-in NOR), `74HC73` (Dual negative-edge JK-FF with non-standard `VCC=4 / GND=11`), `74HC139` (Dual 2:4 active-low Decoder), `74HC153` (Dual 4:1 Mux), and `74HC390` (Dual Decade Counter `DIV2`+`DIV5`).
  * Rendered physical DIP pin numbers (`1..14`/`1..16`) beside pins on canvas, in tooltips, and in the Inspector; added muted `NC` pin pad styling.
  * Added Gated `SR_LATCH` (`GATED_SR_LATCH`) and `D_LATCH` to `Std` mode matching *Pregled spominskih celic*.
  * Built interactive **74HC Datasheet & Pinout Reference** modal (`Hc74InfoModal`) accessible from the toolbar (`74HC Guide`), palette tile info icons, and Inspector.
* **M3 — Timing Simulation, Static Hazards & Race Conditions (Labs 3 & 5):**
  * Cached `NetGraph` by structural topology inside `SimulationEngine` (cutting exhaustive `8bit-to-bcd` & `4bit-adder` benchmark runtimes by >2.5×).
  * Added `Ideal | Timing` toolbar toggle, realistic per-type default propagation delays (`src/core/delays.ts`), Inspector `Propagation Delay (ns)` override (`ComponentProps.delayNs`, validated in `document.ts`), and per-gate scheduling across multi-gate DIPs (`74HC00`, `74HC04`, etc.) with inertial delay cancellation.
  * Added optional `Race Variance` jitter toggle (reproducing Lab 5b 4-NAND gated SR latch `11 → 00` non-deterministic resolution) and `Stage & Apply` simultaneous input staging (with amber canvas badges and `Enter` shortcut).
  * Added automatic Static-1 / Static-0 / Dynamic hazard detection (`src/core/timing.ts`) and upgraded `WaveformDrawer` with a proportional nanosecond timeline, zoom (`px/ns`), magnetic-snap `T1`/`T2` cursors with `Δt` readout, shaded glitch highlights, and Inspector Wire Pinning.
* **M4 — Lab-Report PNG/SVG Export & IEC 60617 Symbols:**
  * Added **IEC 60617** rectangular gate/FF symbol specs (`src/core/iec60617.ts`: `&`, `≥1`, `=1`, `1`, `▽`, `Σ`, `SR`, `D`, `JK`, `T`, output negation bubbles `○`, dynamic clock triangles `>`) with a live `IEC 60617` canvas toggle in `Std` mode.
  * Built print-ready white-background **SVG & Hi-DPI PNG (2×/3×/4×) Exporter** (`src/core/exporter.ts` + `src/components/ExportModal.tsx`) supporting both *Simbolni načrt* (IEC 60617) and *Vezalni načrt* (74HC DIP wiring diagram with auto-drawn bottom `VDD (+5V)` / `GND (0V)` bus rails, obstacle-aware IC power drops, and optional `Logic 1`/`0` ties routed to rails).
  * Added auto-generated **Parts List / BOM** (*Spisek uporabljenih elementov*, `src/core/bom.ts`) with deterministic reference designators (`IC1`, `G1`, `SW1`…), multi-gate 74HC utilization counts, embedded schematic table option, Markdown copy, and CSV export.

---

## Active Roadmap (FE Digitalne strukture Alignment)
* **M4.1 — Export & BOM Refinements *(Post-Testing Feedback — Revisit Later)*:**
  * **Minimal diagram-first layout:** Drop the padded header title block and redundant `n parts · m wires` metadata from exported schematics by default — keep exports tightly cropped to the schematic itself.
  * **Bus-style inputs & outputs:** Draw inputs and outputs as clean vertical/horizontal **buses** (matching FE lab schematics) rather than individual scattered boxed components.
  * **Multi-part lab chip tally (BOM):** Lab reports only need a **74HC chip-only count** aggregated across all parts of a lab (e.g., Part 1: `2×08, 1×04`; Part 2: `1×04, 1×151`; Part 3: `1×138` → total tally: `2×08, 2×04, 1×151, 1×138`), rather than per-schematic tables listing switches, LEDs, and wires.
  * **Further timing test circuits:** Build and verify additional timing test circuits (e.g., static-0/1 hazards, consensus-term fixes, Lab 5b gated SR latch races) after reviewing course material.
* **M5 — Refactor, Desktop-Tool UI Overhaul & Tauri Packaging:**
  * Split monolithic `src/App.tsx` into focused UI components and hooks.
  * **UI/UX Visual Overhaul *(intentionally deferred until M5)*:** Transition from the current dark webapp/gradient style to a crisp, flat, utilitarian desktop EDA/CAD aesthetic (with Light & Dark themes).
  * **Built-in 74HC Demo Circuits *(M5 / later)*:** Optional loadable starter templates demonstrating key 74HC chips & lab patterns (e.g., `74HC390` BCD counter, `74HC139` 3:8 decoder, `74HC00` gated SR latch, static-hazard demo).
  * **FE Lab Dev-Board Preset *(M5 / later)*:** A ready-to-wire blank canvas preset mirroring the physical lab trainer board — 8-bit input switch bank (`DIP_SW_8`), signal generator (`CLOCK`), BCD 7-segment display, and dual 8-channel red/green LED logic monitors (red = HIGH, green = LOW) for realistic at-home pre-lab validation.
  * Package cross-platform **Tauri** desktop builds (Windows/Linux/macOS) alongside a zero-install web/PWA release.

---

## Future Ideas / Open Design Discussions *(Revisit Later)*
* **Project-Oriented Workflow (CAD / VS Code-style):**
  * Concept: Create a project upfront with locked mode/settings (`Std` vs `74HC`, `Ideal` vs `Timing`) and organize circuits like C source/header files (a main entry canvas + separate subcircuit module files/tabs).
  * Tradeoff to weigh carefully: Strong encapsulation and familiar IDE mental model vs. risk of adding P-SPICE/Vivado-like setup friction that hurts DLLS's lightweight, approachable "open and immediately wire" student UX.
  * File format note: Currently uses self-contained `.json` (human-readable, git-diffable, ~70 KB even for an 8-bit adder). Before considering a custom binary/text format (high rewrite cost), consider keeping JSON under a dedicated `.dlls` extension (or a `.zip` bundle of JSONs if multi-file projects are ever added in Tauri).

---

## Known Behavior & Gotchas
1. **Truth Table input discovery:** `generateTruthTable()` currently sweeps **`SWITCH`**, **`BUTTON`**, and **`SUB_IN`** components only (up to 6 inputs). It does not sweep `CLOCK` or `DIP_SW_*` sources yet.
2. **Ideal vs Timing mode:** `Ideal` mode returns only the final zero-delay stable state per `settle()` call; switch to **`Timing`** mode for propagation delays, static/dynamic hazard detection, `Stage & Apply`, and `Race Variance`.

---

## Dev Commands
```bash
npm run dev      # Start local Vite dev server
npm test         # Run Vitest unit tests (55 tests across 11 files)
npm run build    # Type-check (tsc -b) and build production bundle
```

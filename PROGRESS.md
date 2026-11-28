# OpenPlot Agent Harness — Progress

## M0: Modularise the existing app (DONE)
- Split `legacy-index.html` into native ES modules under `src/` (`core/`, `providers/`, `features/`, `ui/`, `main.js`) and `styles/spatial.css`.
- Replaced `Function(...)` in the `calculate` tool with a safe recursive-descent expression parser (`src/core/calc.js`).
- Copied `reference/{budget,permissions,context,loop}.js` into `src/harness/` for upcoming milestones.
- **Test results:**
  - `node --check` on all `src/**/*.js`: OK
  - `node --test tests/*.test.js`: 9/9 passed (`calc.test.js`, `markdown.test.js`, `state.test.js`, `zip.test.js`)
  - `node --test reference/test-core.mjs`: 13/13 passed
  - `OPD=./opd node --test reference/test.mjs`: 13/13 passed
  - Headless Chrome smoke test (`http://localhost:18080/index.html`): exited 0, rendered OpenPlot UI, zero JS console errors.

## Current Milestone: M1 — Vendor v86 and build the Alpine image

### Plan
1. Check network/Docker availability and obtain `copy/v86` release (`libv86.js`, `v86.wasm`, `seabios.bin`, `vgabios.bin`, plus `docs/` and `tools/`).
2. Read the vendored v86 docs/source to verify all constructor options and APIs (section 21 items 1–6, 8) and record exact findings here.
3. Write `vm/image/Dockerfile`, `vm/image/AGENTS.vm.md`, and `vm/image/build.sh`.
4. Build or pause at `STOP FOR HUMAN #1` if Docker is not available in this environment.
5. Write `vm/boot.js`, `src/vm/vm-driver.js`, `vm-test.html`, and `tests/image-smoke.sh`.

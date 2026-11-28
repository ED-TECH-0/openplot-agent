# OpenPlot Agent Harness - project context

OpenPlot is a static-hostable web app (spatial glass UI) for chatting with many AI providers using the user's own keys.
This repo adds an autonomous agent that operates a Linux VM (Alpine on the v86 emulator) running inside the browser tab.

## Read first, in this order
1. `HERMES-BUILD.md` - the operating protocol and milestone task cards. Follow it exactly.
2. `AGENT-HARNESS.md` - the full technical specification (sections are referenced by number).
3. `reference/` - tested code. Reuse it; do not rewrite it. Run `node --test reference/test-core.mjs` and `OPD=./opd node --test reference/test.mjs` (build `opd` first with `gcc -Os -o opd reference/opd.c`).
4. `ui-reference/spatial-ui-reference.jpg` - the visual target for the UI (floating glass windows, rounded corners, soft blur, ornament dock).
5. `legacy-index.html` - the current single-file app to be split into modules (milestone M0).

## Hard rules
- Static hosting must keep working. Native ES modules, no bundler, no framework, no build step for the web app.
- Never put API keys, proxy tokens or provider URLs inside the VM, a prompt, a tool result or a snapshot.
- Every bridge tool (export, import, web fetch, MCP, network) goes through the permission engine.
- Where the spec says VERIFY, read the real v86 source or docs and record what you found in `PROGRESS.md`. Never guess an API name.
- Every milestone needs tests that you actually run. Show the pass count before marking it done.
- Keep files small and readable. Add comments only where the reason is not obvious.
- Do not modify files under `reference/` except to fix a bug; if you do, add a test that fails first.

## Commands
- Unit tests: `node --test tests/` and `node --test reference/test-core.mjs`
- Daemon tests: `gcc -Os -o opd reference/opd.c && OPD=./opd node --test reference/test.mjs`
- Local dev server: `node server.js` (serves index.html and the proxy)

## Progress
Keep `PROGRESS.md` current: milestone, what changed, test results, open VERIFY items, next step.

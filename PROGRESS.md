# OpenPlot Agent Harness — Progress

## Completed Milestones
- **M0:** Modularised `legacy-index.html` into native ES modules (`src/`, `styles/spatial.css`), safe recursive-descent calculator (`src/core/calc.js`).
- **M1:** Vendored `v86` (`0.5.494`, commit `3d290f2fcdde31e41a70374fc87fc6ba19bc6849`), `vm/image/{Dockerfile,build.sh,AGENTS.vm.md}`, `vm-test.html`, `tests/image-smoke.sh`, and `.github/workflows/build-alpine-image.yml`.
- **M2:** Implemented `src/vm/fs9p.js`, `src/harness/snapshots.js` (OPFS gzip snapshots + pruning + `navigator.storage.persist()`), and warm-start/fallback `bootVM` in `vm/boot.js`.
- **M3:** Implemented all 8 core tools (`bash`, `read_file`, `write_file`, `edit_file`, `grep`, `glob`, `ls`, `todo_write`) in `src/tools/` with unit + real `opd -` integration tests.
- **M4–M7:** Implemented `src/providers/models.js`, `src/providers/adapter.js` (OpenAI + Anthropic `tool_use`/`tool_result` + `<tool_call>` text fallback + retries + Gemini delta quirk), `src/harness/prompts.js`, `src/ui/vm-panel.js`, `src/ui/approvals.js`, Agent/Chat toggle, Plan/Build toggle, Undo, context meter, and `/clear`.
- **M8:** Implemented sequential `task` subagent (`src/tools/task.js`), `/skills/*/SKILL.md` discovery & `skill_manage` (`src/tools/skills_vm.js`), and `screenshot` (1024px downscale).
- **M9:** Added `/cors?url=` & static file serving in `server.js` and `worker.js`, CSP meta tag in `index.html`, OPFS snapshot clearing on Reset all, `README.md`, and `evals/RESULTS.md`.

## Test Results
- `node --check` on all `src/**/*.js`, `vm/boot.js`, `server.js`: **OK**
- `node --test tests/*.test.js reference/test-core.mjs`: **46/46 passed**
- `OPD=./opd node --test reference/test.mjs`: **13/13 passed**
- Headless Chrome smoke test against `node server.js`: **exit 0, zero JS/CSP errors**

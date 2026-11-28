# OpenPlot Agent — Evaluation & Security Checklist

## Security Checklist (Spec Section 19)
- [x] No API key, proxy token or provider URL is ever written into the VM, a prompt, a tool result or a snapshot.
- [x] Every bridge tool (`export_file`, `import_file`, `web_fetch`, `MCP`, `skill_manage`) is gated by `Permissions`; denial returns a clear tool result.
- [x] Untrusted content (`web_fetch`, MCP) is wrapped/marked untrusted and forces approval on subsequent bridge calls (`tests/bridges.test.js`, `reference/test-core.mjs`).
- [x] `export_file` caps size at 25 MB and shows a preview in the approval sheet (`src/tools/bridges.js`, `src/ui/approvals.js`).
- [x] CSP meta tag in `index.html`; `new Function` removed from calculator and replaced with recursive-descent parser (`src/core/calc.js`).
- [x] Snapshots stored separately in OPFS, excluded from "Export data" JSON backups.
- [x] Proxy and `/cors` endpoint in `server.js` and `worker.js` enforce host allowlist, block private ranges (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`), and require `OPENPLOT_TOKEN` / `ACCESS_TOKEN` when set (`tests/proxy.test.js`).
- [x] Agent budgets (steps, minutes) and Stop button abort requests and kill running `opd` jobs (`src/harness/budget.js`, `src/tools/bash.js`).
- [x] VM has no network access by default.
- [x] "Reset all" in Settings removes chats, keys, skills, files, and OPFS snapshots (`src/ui/studio.js`).

## Eval Tasks (Run in Browser with Real Model Key)
| # | Task | Status | Notes |
|---|---|---|---|
| 1–14 | See `AGENT-HARNESS.md` section 16.2 | Pending live browser + API key run | Automated fake-provider + `opd` integration tests pass |

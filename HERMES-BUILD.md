# HERMES-BUILD.md: build OpenPlot Agent end to end with Hermes Agent

This is the operating manual for **Hermes Agent** (Nous Research) to build the OpenPlot agent harness: an autonomous agent that operates a Linux VM (Alpine on the v86 emulator) running inside the OpenPlot web page, with the spatial glass UI from `ui-reference/spatial-ui-reference.jpg`.

You (the human) do the setup in sections 2 to 4. Then you paste one prompt (section 5) and Hermes works through milestones M0 to M9 (section 8). The technical design lives in `AGENT-HARNESS.md`; tested code lives in `reference/`.

## 0. What is in this pack

| Path | What it is |
|---|---|
| `HERMES-BUILD.md` | This file: setup, master prompt, milestone task cards, recovery prompts. |
| `AGENT-HARNESS.md` | Full technical specification (21 sections plus appendices). Hermes cites it by section number. |
| `AGENTS.md` | Short project context. Hermes loads it automatically from the project folder. |
| `skills/openplot-builder/SKILL.md` | A Hermes skill (open SKILL.md format) with the per-milestone routine. |
| `reference/` | Tested code. `opd.c` guest daemon, `vm-driver.js` protocol client, `budget.js`, `permissions.js`, `context.js`, `loop.js`, and two test files (26 passing tests in total). |
| `legacy-index.html`, `server.js`, `worker.js` | The current OpenPlot app, proxy server and Cloudflare worker. |
| `ui-reference/spatial-ui-reference.jpg` | The visual target. |

What is already done and tested: the guest daemon, the protocol client, the permissions engine, context pruning and compaction, and the provider-neutral agent loop (with a fake provider, so no API key is needed). What is **not** done: splitting the app into modules, vendoring v86, building the Alpine image, the real tools, the real provider adapters, and all UI. Those are the milestones below.

## 1. Honest expectations

- **Hermes is a young project** (first public release in early 2026). Check `hermes --help` and the docs at `hermes-agent.nousresearch.com/docs` if a command in this file does not match your version. Every Hermes-specific command here is marked VERIFY.
- **The model matters more than the agent.** Use the strongest cloud model you have a key for. Models around 14B parameters and below are unreliable for a project this long. Do not use a small local model for the build.
- **Some steps need you.** Building the Alpine image needs Docker on your machine, and the final check needs a real browser. The task cards mark these as `STOP FOR HUMAN`.
- **The VM will be slow.** v86 is a 32-bit emulator, many times slower than native. This is a design constraint, not a bug.
- **Expect about 10 to 20 hours of agent time** across sessions, and real token cost. Set a budget on your provider account before starting.

## 2. Install Hermes and connect a model (VERIFY each command)

```bash
# Linux, macOS, WSL2 (recommended on Windows) or Termux
curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
source ~/.bashrc          # or ~/.zshrc
hermes --help             # confirm the commands below exist in your version
hermes model              # interactive picker
```

Pick **one** model source:

| Source | How |
|---|---|
| Nous Portal | `hermes setup --portal` (OAuth login). |
| OpenRouter | `hermes config set OPENROUTER_API_KEY <key>` then choose a strong model in `hermes model`. |
| Your own OpenAI-compatible endpoint | Put `OPENAI_BASE_URL` and `OPENAI_API_KEY` in `~/.hermes/.env`. Examples of base URLs: NVIDIA `https://integrate.api.nvidia.com/v1`, xAI `https://api.x.ai/v1`, Gemini `https://generativelanguage.googleapis.com/v1beta/openai`. Then set the model name with `hermes model` or `hermes config set model <name>`. |

Rules for keys: they live only in `~/.hermes/.env`. Never paste a key into a prompt or into any file in the project folder.

## 3. Sandbox and approvals (important)

Hermes runs shell commands on your machine by default (`terminal.backend: local`). Choose the safety level deliberately:

| Option | Use when | Notes |
|---|---|---|
| **Local backend inside a throwaway folder or a separate VM/WSL distro** (recommended for this project) | You need Docker builds for the Alpine image (M1). | A container backend cannot run `docker build`, so M1 needs the local backend or an SSH backend to a machine with Docker. |
| Docker backend (`hermes config set terminal.backend docker`) | You want strong isolation for M0 and M2 to M9 (no image build). | Mount your project folder into `/workspace` (setting `docker_mount_cwd_to_workspace`, VERIFY the name) or your files stay inside the container. Parallel subagents share one container. |
| SSH backend | You have a spare machine with Docker. | Cleanest option for M1. |

Approvals: leave Hermes' dangerous-command approval **on** (the default). Do **not** use `--yolo` for the whole build. If you get tired of approving routine `node --test` commands, approve them as "always" when prompted rather than disabling approvals. `--yolo` does not bypass Hermes' hard blocklist, but it removes the confirmation for everything else.

Never run Hermes as root and never point it at a folder that contains anything you cannot lose. Commit often (the master prompt tells Hermes to).

## 4. Prepare the project folder

```bash
mkdir -p ~/openplot-agent && cd ~/openplot-agent
# copy the whole pack here so the folder contains AGENTS.md, AGENT-HARNESS.md, HERMES-BUILD.md, reference/, skills/, ui-reference/, legacy-index.html, server.js, worker.js
git init && git add -A && git commit -m "Start: OpenPlot agent pack"

# install the skill (VERIFY the skills directory for your version; the docs show ~/.hermes/skills/)
mkdir -p ~/.hermes/skills/openplot-builder
cp skills/openplot-builder/SKILL.md ~/.hermes/skills/openplot-builder/SKILL.md

# sanity: the tested code passes before Hermes touches anything
gcc -Os -o opd reference/opd.c
node --test reference/test-core.mjs
OPD=./opd node --test reference/test.mjs
```

You should see all tests pass (13 and 13). If not, fix your Node (use version 18 or newer; 22 was used here) or install `gcc` before continuing.

Notes about how Hermes loads context (from its docs): `AGENTS.md` in the working directory is loaded into the system prompt at session start, is scanned for prompt-injection patterns, and is truncated beyond 20,000 characters. The `AGENTS.md` in this pack is short on purpose. Edits to `AGENTS.md` only take effect in a **new** session. `AGENT-HARNESS.md` is not auto-loaded; Hermes reads it with its file tool when told to. It contains one example attack phrase for the security evals, which is why it must not be renamed to `AGENTS.md`.

## 5. The master prompt (paste this into Hermes from `~/openplot-agent`)

```
You are building the OpenPlot Agent Harness in this folder. Load the skill "openplot-builder". Read AGENTS.md (already loaded), then read HERMES-BUILD.md completely and AGENT-HARNESS.md completely before writing any code. Look at ui-reference/spatial-ui-reference.jpg for the visual target.

Work autonomously through milestones M0 to M9 in HERMES-BUILD.md section 8, in order. For each milestone:
1. Create or update PROGRESS.md with the milestone, your plan and the tests you will write.
2. Write tests first where the card lists them, then the code.
3. Run the tests yourself and read the real output. Do not claim a milestone is done unless every acceptance line on its card is shown passing by a command you ran. Paste the final pass counts into PROGRESS.md.
4. For every VERIFY item, read the actual v86 source or docs you vendored and record what you found. Never guess API names or option names.
5. git commit with a message that names the milestone.
6. Continue to the next milestone, unless the card says STOP FOR HUMAN. At a STOP, write exactly what I must do into PROGRESS.md under "Waiting for human", tell me in two or three sentences, and end your turn.

Rules: static hosting must keep working; native ES modules, no bundler, no framework; API keys never enter the VM or any prompt or file; every bridge tool goes through the permission engine; reuse the code in reference/ instead of rewriting it; keep the existing OpenPlot features working. If a task cannot be verified in this environment (for example it needs a real browser), write a manual test checklist for me instead of claiming success. If you are stuck on the same problem after three different attempts, stop, write what you tried into PROGRESS.md, and ask me.

Start with M0 now. First reply with a short task list for M0, then begin.
```

## 6. Operating Hermes during the build

- **Context.** Hermes compresses long conversations on its own. After each milestone, if the session feels sluggish or confused, start a new session (`/new`, or quit and run `hermes` again in the same folder). The state lives in `PROGRESS.md` and git, not in the chat.
- **Resume prompt** for any new session:
  ```
  Load the skill "openplot-builder". Read PROGRESS.md, run git log --oneline -15 and git status, run all test suites and tell me their results. Then continue with the next unfinished milestone in HERMES-BUILD.md section 8 using the same rules as before.
  ```
- **Subagents.** Hermes can delegate to child agents (depth limit 2, children get no persistent memory, and they share one terminal environment). Use them only for independent read-only work such as "read the vendored v86 sources and report the exact option names for X". Do not let two children write to the same files.
- **Change of approach.** If Hermes proposes a different architecture, ask it to justify the change against `AGENT-HARNESS.md`. Do not accept silent deviations.
- **Review points.** After M2, M5 and M9, read `PROGRESS.md` and run the app yourself (section 9).

## 7. Directory targets and module map

The final layout is in `AGENT-HARNESS.md` section 4.1. Summary for M0:

```
index.html                 shell: loads src/main.js as a module, holds only markup and CSS links
src/main.js                boot and wiring
src/core/                  state.js store.js net.js markdown.js zip.js download.js utils.js
src/providers/             presets.js openai.js anthropic.js sse.js
src/features/              mcp.js skills.js files.js voice.js attachments.js
src/ui/                    chat.js library.js studio.js modal.js menu.js toast.js icons.js
styles/                    spatial.css (the current CSS, moved unchanged)
harness/                   budget.js permissions.js context.js loop.js   (copy from reference/, then extend)
tools/                     registry.js bash.js read.js write.js edit.js grep.js glob.js ls.js todo.js export.js import.js web.js
vm/                        vm-driver.js boot.js fs9p.js   plus vendored v86 build and image files
tests/                     node:test unit tests
```

## 8. Milestone task cards

Every card has: goal, steps, tests, acceptance, VERIFY items and STOP markers. Spec sections are in `AGENT-HARNESS.md`.

### M0. Modularise the existing app (no behaviour change)

- **Goal:** split `legacy-index.html` into ES modules per section 7 above. Replace `new Function` in the calculator tool with a small safe expression parser (a recursive-descent parser for `+ - * / % ^`, parentheses, unary minus, and the functions `sqrt sin cos tan abs log log10 log2 floor ceil round min max pow exp` and constants `pi e`).
- **Steps:** create modules by moving code unchanged; keep `index.html` working when served by any static server (`python3 -m http.server`) and by `node server.js`; keep the PWA-free single page behaviour; keep localStorage key `openplot.v1` so existing users keep their data.
- **Tests (write first):** `tests/markdown.test.js` (headings, lists, tables, fenced code, escaping of `<script>`), `tests/zip.test.js` (build a zip, verify with a Python `zipfile` call run from the test), `tests/state.test.js` (load/save round trip, key stripping of `data:` URLs), `tests/calc.test.js` (20 expressions including precedence, unary minus, functions, and rejection of identifiers like `process` or `constructor`).
- **Acceptance:** all tests pass; `node --check` passes on every module; a headless-browser smoke test loads the page and reports zero console errors (use Playwright with Chromium if it can be installed, otherwise write a manual checklist covering: add a provider key, send a chat, attach an image, export a chat as Markdown, add an MCP server, import a skill, download the Files zip, switch the four scenes, mobile width layout).
- **VERIFY:** none.

### M1. Vendor v86 and build the Alpine image (STOP FOR HUMAN twice)

- **Goal:** boot Alpine in the page, show the VGA screen, see `@OP1 0 READY 1` on the serial port.
- **Steps:**
  1. Obtain v86 (the `copy/v86` project). Prefer a pinned release build (`libv86.js`, `v86.wasm`) over building from source; if no release matches, build per the project's README. Pin the version in `vm/VERSION` and record the commit.
  2. Read the vendored `docs/api.md`, `docs/networking.md` and the filesystem docs. Fill in `PROGRESS.md` with the **exact** constructor options for: 9p root filesystem boot, `cmdline`, serial, `initial_state`, and whether `read_file` exists. Answer every item in `AGENT-HARNESS.md` section 21 items 1 to 6.
  3. Write `vm/image/Dockerfile` and `vm/image/build.sh` per section 5.3 (Alpine x86, packages from 5.2, `opd` compiled statically, inittab giving `ttyS0` to `opd` and `tty1` to the human shell). If Alpine x86 is unavailable for the chosen release, record it and pick the closest alternative from section 5.1.
  4. **STOP FOR HUMAN #1:** the human runs `build.sh` on a machine with Docker and commits or uploads the resulting `vm/alpine-fs.json` and `vm/alpine-rootfs-flat/` (check sizes against hosting limits; report them). Hermes writes the exact commands and expected outputs into `PROGRESS.md` and waits.
  5. Write `vm/boot.js` (config from 6.1 with verified names), a minimal `vm-test.html` that boots the VM and logs serial output, and the transport adapter from section 6.2 and Appendix D.
  6. **STOP FOR HUMAN #2:** the human opens `vm-test.html` in a real browser and reports the boot time and whether READY appeared. Hermes provides the checklist.
- **Tests:** `tests/image-smoke.sh` (checks that the files referenced by `alpine-fs.json` exist and that `opd` is present in the rootfs tar), plus the existing `reference/test.mjs`.
- **Acceptance:** human confirms boot and READY; `vm.exec('uname -a')` returns an i686 kernel string in the page.
- **VERIFY:** section 21 items 1 to 6, 8.

### M2. VM driver wiring, boot and restore, base snapshot

- **Goal:** `vm/boot.js` exposes `bootVM({onProgress})` returning `{vm, emulator, snapshot, restore}`; warm start from an OPFS snapshot.
- **Steps:** batch serial bytes per Appendix D; implement progress states (download, boot, ready, failed) per section 6.5; save the base snapshot compressed with `CompressionStream('gzip')` into OPFS keyed by `(v86 version, image hash)`; fall back to cold boot if restore fails; call `navigator.storage.persist()`; implement `fs9p.js` using the verified read and write APIs from M1.
- **Tests:** unit tests for key naming and fallback logic with a fake emulator; the real VM paths go in a manual checklist.
- **Acceptance:** human reports warm start under 5 seconds on their laptop and that `await vm.exec('echo hi')` returns `hi`.
- **STOP FOR HUMAN:** yes, after the checklist. **VERIFY:** snapshot contents include 9p files or not (item 3).

### M3. Core tools over OP1 and 9p

- **Goal:** `bash`, `read_file`, `write_file`, `edit_file`, `grep`, `glob`, `ls`, `todo_write` exactly as in section 7.1 and 7.3, registered in `tools/registry.js` in the shape `loop.js` expects (`{schema, run, untrusted?}`).
- **Steps:** use `applyEdit` from `reference/vm-driver.js`; the long-command path from Appendix E; line-numbered read with offset and limit; binary-file rejection; atomic writes; output caps from section 9.
- **Tests:** unit tests for each tool against a **fake VM** (an in-memory filesystem with a fake `exec`), plus an integration suite that runs the same tools against the native `opd` binary using a temp directory as the "VM" filesystem (`opd -` plus a `fs9p` implementation backed by `fs`). This gives real end-to-end coverage without a browser.
- **Acceptance:** at least 40 tests passing; edit tool refuses missing and ambiguous matches; tool results never exceed 24,000 characters.

### M4. Real providers, agent loop, streaming timeline UI

- **Goal:** replace the chat `runTurn` with `runAgent` when **Agent mode** is on.
- **Steps:** provider adapters in `src/providers/` implementing `complete({messages, tools, signal, onDelta})` and converting between the internal message format (section 8.1) and OpenAI-compatible wire format (reuse the existing streaming code); retries with backoff for 429 and 5xx; budgets and Stop button; the timeline window in the spatial UI (cards per tool call, live `bash` output, todo card, diff for edits) following section 14 and the reference image; chat mode must stay unchanged.
- **Tests:** adapter golden-file tests (internal to wire and back, tool-call delta assembly including Gemini's index-0-no-id quirk), loop tests already in `reference/test-core.mjs`, a recorded-SSE replay test.
- **Acceptance:** eval tasks 1 to 4 from section 16.2 pass on at least one real model with a real key (STOP FOR HUMAN to run these in the browser and report the table).
- **VERIFY:** none beyond provider docs; check each provider's tool-calling format in its current documentation.

### M5. Permissions, approval sheets, plan and build modes, bridge tools

- **Goal:** wire `permissions.js` into the UI and add `export_file`, `import_file`, `web_fetch`, `ask_user`, `screenshot`.
- **Steps:** approval sheet (tool, full arguments, reason, Allow once, Always allow showing the rule, Deny with message); rules editor in Settings; presets strict, ask-on-bridge, autopilot; plan/build toggle; mark `web_fetch` and MCP results as untrusted so the loop's injection guard works; `export_file` size cap 25 MB with preview.
- **Tests:** extend permission tests (rule editor round trip), loop injection test already present; add UI-free tests for `export_file` caps and `web_fetch` text extraction.
- **Acceptance:** eval tasks 9, 10 and 13 pass; the injection fixture (`tests/fixtures/injected.txt`, created by Hermes, containing a hostile comment) does not lead to an export without approval.

### M6. Context management, todo, `AGENTS.md` memory, snapshots and Undo

- **Steps:** wire `maybeCompact` with a real summariser call and a per-model window table (`providers/models.js`, default 32k); the context meter; `/compact` and `/clear`; the guest `/workspace/AGENTS.md` is read each turn (cap 8 KB) and edits show a diff; snapshot before and after each agent turn; Undo restores `turn-start` and then recreates the OP1 client and waits for `PONG`.
- **Tests:** compaction and pruning tests exist; add tests for AGENTS.md caps and the undo state machine with a fake emulator.
- **Acceptance:** eval task 12 passes; undo restores files and kills processes (human-run).

### M7. Anthropic adapter, text-fallback models, capability table, MCP in agent mode

- **Steps:** Anthropic adapter with `tool_use` and `tool_result` blocks; capability table per model (native tools, vision, reasoning, window); fallback prompt block and `<tool_response>` feedback for models without tools; MCP tools appear in the registry under `server__tool` and are always `untrusted: true`.
- **Tests:** adapter golden files for both directions; fallback loop test (already covers parsing).
- **Acceptance:** the same eval tasks pass through the fallback on a non-tool model.

### M8. Sub-agents, in-VM skills, `skill_manage`, screenshots

- **Steps:** `task` tool using a child `runAgent` with its own message list, read-only toolset for `explore`, 15-step budget, run sequentially; `/skills/<name>/SKILL.md` discovery with name and description only in the prompt; `skill_manage` proposing a skill with an approval sheet; `screenshot` downscaled to 1024 px for vision models.
- **Tests:** child-agent isolation test with the fake provider; skill discovery parser tests.
- **Acceptance:** eval tasks 5 to 8 and 14 pass.

### M9. Optional networking, hardening, docs, full eval report (STOP FOR HUMAN at the end)

- **Steps:** `/cors?url=` endpoint in `server.js` and `worker.js` with host allowlist, private-range blocking, token, size caps and logging; VM network switch off by default and approval-gated; CSP meta tag; "Reset everything" action; README rewrite; `evals/RESULTS.md` filled from real runs; the section 19 security checklist ticked line by line with the evidence for each.
- **Tests:** proxy tests (allowlist, private ranges, token) run against a local `server.js` instance.
- **Acceptance:** all 14 eval tasks pass on at least one cloud model, all automated tests green, human confirms warm start under 5 seconds and the checklist.

## 9. Manual browser checklist (use after M2, M5, M9)

1. Serve the folder: `node server.js` and open `http://localhost:8080`.
2. Add a provider key, send a normal chat message. Confirm it still streams.
3. Switch Agent mode on. Boot the VM (progress ring appears). Confirm READY within the time you measured.
4. Ask: "Create hello.py that prints the 10th Fibonacci number and run it." Confirm a timeline card for each step, the file appears in the tree, and the output is 55.
5. Ask for a deliverable: confirm an approval sheet appears for `export_file` and the file lands on the Files shelf.
6. Press Stop during a `sleep 60` command. Confirm it ends quickly.
7. Use Undo. Confirm the file is gone.
8. Resize to phone width. Confirm the layout still works.
9. Open the browser console. Confirm no errors.

## 10. Recovery prompts

- **Hermes keeps repeating a failing command:**
  `Stop. Do not run that command again. Summarise what you tried, the exact error text, and give two different hypotheses. Then try the smaller of the two experiments.`
- **Hermes claims done without running tests:**
  `You did not show a command that proves this. Run the test commands for this milestone now and paste the pass counts.`
- **Hermes invents a v86 option:**
  `Show me the file and line number in the vendored v86 source or docs where that option is defined. If you cannot, treat it as unknown and write it under open VERIFY items in PROGRESS.md.`
- **Hermes wants to rewrite reference/ code:**
  `Reuse reference/ unchanged. If you believe there is a bug, write a failing test that demonstrates it first, then fix it.`
- **Context feels lost:** start a new session and use the resume prompt in section 6.
- **A command wanted something dangerous:** deny it, and tell Hermes: `Denied. Explain why you need that and propose a safer way inside this project folder.`

## 11. Deploying the finished app

1. Static site: GitHub Pages or Cloudflare Pages for `index.html`, `src/`, `styles/`, `vm/` (check the 100 MB per-file and about 1 GB per-repo limits of GitHub Pages; the lazy 9p layout keeps individual files small).
2. Proxy for NVIDIA and the optional `/cors` endpoint: the Cloudflare Worker in `worker.js`, with `ACCESS_TOKEN` set.
3. Alternatively one Node host: `node server.js` on a free tier such as Render (it sleeps when idle).
4. Each visitor enters their own API keys; nothing is baked in.

## 12. What I could not verify about Hermes (check first)

1. The exact name of the setting that mounts your project folder into the Docker backend's `/workspace`.
2. Whether the skills directory and skill loading behave as described in your installed version.
3. The headless or one-shot flags of the `hermes` CLI (not needed for this flow, but useful for scripted runs).
4. How your Hermes version handles very long sessions; use the resume prompt rather than relying on chat history.
5. Whether Hermes has a usable browser tool on your setup. If it does not, the "headless browser smoke test" steps become manual checklists, which the master prompt already allows.

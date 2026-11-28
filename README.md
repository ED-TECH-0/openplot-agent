# OpenPlot Agent

An autonomous coding and operations agent running inside a **32-bit Alpine Linux VM (`v86` + 9p)** directly in your browser tab — static-hostable, bring-your-own-keys (BYOK), and zero backend required.

## Why OpenPlot Agent vs. Other Platforms

| Feature | OpenPlot Agent | Cloud Sandboxes (Replit / Bolt / Devin) | Local CLI Agents (Claude Code / Hermes) |
|---|---|---|---|
| **Hosting & Cost** | 100% static HTML/ES modules/WASM (GitHub Pages / Cloudflare Pages, \$0) | Requires paid cloud containers & subscriptions | Requires local terminal & OS setup |
| **Privacy & Keys** | API keys stay in browser `localStorage` only; never enter the VM | Keys & code sit on third-party servers | Keys on local machine |
| **Execution Sandbox** | Isolated in-browser Alpine Linux x86 VM (`v86` + OPFS snapshots) | Remote cloud container | Runs directly on your host OS |
| **Undo / Rollback** | Instant OPFS VM state snapshots (`turn-start` / `turn-end` Undo) | Git-only or none | Git-only |
| **Model Support** | Gemini, OpenAI, Anthropic, xAI Grok, NVIDIA NIM, OpenRouter, Groq, DeepSeek, Ollama + `<tool_call>` fallback for non-tool models | Locked to platform models | Varies by tool |
| **Prompt-Injection Guard** | Untrusted `web_fetch` / MCP results automatically force approval on bridge tools (`export_file`, `import_file`) | Minimal | Varies |

## Quick Start

### 1. Run locally
```bash
node server.js
# Open http://localhost:8080
```
Or any static server:
```bash
python3 -m http.server 8080
```

### 2. Build the Alpine x86 9p VM image (one-time)
- Either run `./vm/image/build.sh` on a machine with Docker (`linux/386`), or run the included GitHub Actions workflow `.github/workflows/build-alpine-image.yml`.
- Verify with `./tests/image-smoke.sh`.

### 3. Run tests
```bash
gcc -Os -o opd reference/opd.c
node --test tests/*.test.js reference/test-core.mjs
OPD=./opd node --test reference/test.mjs
```

## Deploying for Free
- **GitHub Pages / Cloudflare Pages:** Serve `index.html`, `src/`, `styles/`, `vm/`.
- **Optional CORS Proxy (for NVIDIA NIM / `web_fetch`):** Deploy `worker.js` to Cloudflare Workers (free tier) with optional `ACCESS_TOKEN` and `ALLOW_HOSTS`.

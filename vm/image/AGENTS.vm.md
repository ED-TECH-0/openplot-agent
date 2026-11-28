# OpenPlot VM Workspace

- OS: Alpine Linux 3.21 (32-bit x86 / i686, musl libc).
- Workspace: `/workspace`. Put all project files here.
- Installed tools: `bash`, `python3`, `pip`, `node`, `npm`, `git`, `gcc`, `g++`, `make`, `sqlite3`, `jq`, `ripgrep` (`rg`), `curl`.
- No internet by default. Do not run `pip install`, `npm install`, or `apk add` unless networking is enabled.
- Each `bash` tool call runs in a fresh shell; `cd` and env vars do not persist between calls.

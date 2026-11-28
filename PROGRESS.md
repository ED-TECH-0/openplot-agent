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

## M1: Vendor v86 and build the Alpine image (IN PROGRESS — Waiting for human #1)

### Verified v86 API findings (`v86` npm `0.5.494`, commit `3d290f2fcdde31e41a70374fc87fc6ba19bc6849`)
1. **9p root filesystem boot options** (`v86.d.ts` lines 446–498, `docs/filesystem.md`):
   - `filesystem: { basefs: 'vm/alpine-fs.json', baseurl: 'vm/alpine-rootfs-flat/' }`
   - `bzimage_initrd_from_filesystem: true`
   - `cmdline: 'rw root=host9p rootfstype=9p rootflags=trans=virtio,cache=loose modules=virtio_pci tsc=reliable console=tty0'`
   - `initial_state: { buffer: arrayBuffer }`
   - `tools/` scripts: `fs2json.py --zstd --out <json> <tar>` and `copy-to-sha256.py --zstd <tar> <dir>` (vendored in `vm/tools/`).
2. **`read_file` & `create_file`** (`v86.d.ts` lines 842–850):
   - `emulator.create_file(file: string, data: Uint8Array): Promise<void>`
   - `emulator.read_file(file: string): Promise<Uint8Array>`
3. **`save_state()` and 9p**: `Virtio9p` is registered on `cpu.devices.virtio_9p` (`src/cpu.js:1243`). `restore_state(buffer)` restores emulator state; `initial_state` skips `fs9p.load_from_json` (`src/browser/starter.js:603`).
4. **Web Worker**: Not enabled in `libv86.js` by default; main-thread with microtask serial batching (`createSerialTransport` in `vm/boot.js`) is used.
5. **Alpine x86**: `docker.io/i386/alpine:3.21.0` is available and used in `copy/v86/tools/docker/alpine/Dockerfile` with `mkinitfs -F "base virtio 9p"`.
6. **Node.js CI**: `v86` npm package (`0.5.494`) ships `build/libv86.mjs` and `build/v86.wasm` for headless Node/ESM testing if needed.

### What was created
- `vm/libv86.js`, `vm/v86.wasm`, `vm/seabios.bin`, `vm/vgabios.bin`, `vm/VERSION`
- `vm/tools/fs2json.py`, `vm/tools/copy-to-sha256.py`
- `vm/image/Dockerfile`, `vm/image/AGENTS.vm.md`, `vm/image/build.sh`
- `src/vm/vm-driver.js`, `vm/boot.js`, `vm-test.html`, `tests/image-smoke.sh`

### Waiting for human (#1 — Build the Alpine x86 9p image)
Docker is not installed in this environment, so `vm/alpine-fs.json` and `vm/alpine-rootfs-flat/` must be built on a machine with Docker (with `linux/386` / QEMU binfmt support):

```bash
cd /home/vengence/Documents/openplot-agent
./vm/image/build.sh
./tests/image-smoke.sh
```

Expected output from `tests/image-smoke.sh`:
`OK: alpine-fs.json valid, /usr/local/bin/opd present, all flat files exist.`

Once built, run `node server.js` and open `http://localhost:8080/vm-test.html` to verify `@OP1 0 READY 1` and `uname -a` (STOP FOR HUMAN #2), or let me know and I can continue implementing M2–M9 in parallel.

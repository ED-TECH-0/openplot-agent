import { OpClient } from '../src/vm/vm-driver.js';
import { createFs9p } from '../src/vm/fs9p.js';
import { SnapshotManager } from '../src/harness/snapshots.js';

export function createSerialTransport(emulator) {
  let queue = [];
  let scheduled = false;
  const listeners = [];

  emulator.add_listener('serial0-output-byte', (b) => {
    queue.push(b);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => {
        const chunk = Uint8Array.from(queue);
        queue = [];
        scheduled = false;
        listeners.forEach((l) => l(chunk));
      });
    }
  });

  return {
    write: (s) => emulator.serial0_send(s),
    onData: (cb) => listeners.push(cb),
  };
}

export async function computeImageHash(fsUrl = 'vm/alpine-fs.json') {
  try {
    const r = await fetch(fsUrl, { method: 'HEAD' });
    const etag = r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length');
    if (etag) return etag.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'v1';
  } catch {}
  return 'v1';
}

export async function bootVM({
  screenContainer = null,
  memoryMB = 256,
  v86Version = '0.5.494',
  imageHash = null,
  workspaceId = 'default',
  useSnapshot = true,
  V86Ctor = globalThis.V86,
  snapshots = new SnapshotManager({ workspaceId }),
  onProgress,
} = {}) {
  if (typeof V86Ctor !== 'function') {
    throw new Error('V86 constructor not found. Ensure vm/libv86.js is loaded.');
  }

  const hash = imageHash || (await computeImageHash());
  let baseState = null;
  if (useSnapshot) {
    onProgress?.({ stage: 'download', message: 'Checking saved VM snapshot...' });
    try {
      baseState = await snapshots.loadBaseSnapshot(v86Version, hash);
    } catch {
      baseState = null;
    }
  }

  const startEmulator = async (initialState) => {
    const opts = {
      wasm_path: 'vm/v86.wasm',
      bios: { url: 'vm/seabios.bin' },
      vga_bios: { url: 'vm/vgabios.bin' },
      memory_size: memoryMB * 1024 * 1024,
      vga_memory_size: 8 * 1024 * 1024,
      screen_container: screenContainer,
      filesystem: {
        basefs: 'vm/alpine-fs.json',
        baseurl: 'vm/alpine-rootfs-flat/',
      },
      bzimage_initrd_from_filesystem: true,
      cmdline: 'rw root=host9p rootfstype=9p rootflags=trans=virtio,cache=loose modules=virtio_pci tsc=reliable console=tty0',
      autostart: true,
    };
    if (initialState) opts.initial_state = { buffer: initialState };

    const emulator = new V86Ctor(opts);
    const transport = createSerialTransport(emulator);
    const vm = new OpClient(transport);
    return { emulator, vm };
  };

  let emulator;
  let vm;

  if (baseState) {
    onProgress?.({ stage: 'boot', message: 'Restoring VM from snapshot...' });
    try {
      ({ emulator, vm } = await startEmulator(baseState));
      await vm.ping(8000);
      vm.isReady = true;
    } catch {
      try { emulator?.stop?.(); } catch {}
      await snapshots.deleteBaseSnapshot(v86Version, hash);
      baseState = null;
    }
  }

  if (!baseState) {
    onProgress?.({ stage: 'download', message: 'Loading v86 and Alpine image...' });
    ({ emulator, vm } = await startEmulator(null));
    onProgress?.({ stage: 'boot', message: 'Booting Alpine Linux...' });
    try {
      await vm.ready(90000);
    } catch (e) {
      onProgress?.({ stage: 'failed', message: e.message });
      throw e;
    }
    try {
      await vm.exec('cd /workspace && git init -q 2>/dev/null || true; python3 -c pass 2>/dev/null || true', { timeoutMs: 15000 });
      const stateBuf = await emulator.save_state();
      await snapshots.saveBaseSnapshot(v86Version, hash, stateBuf);
    } catch {}
  }

  const fs9p = createFs9p(emulator);

  const snapshot = async (name = 'manual') => {
    const buf = await emulator.save_state();
    return snapshots.saveCheckpoint(name, buf);
  };

  const restore = async (nameOrBuffer) => {
    const buf = nameOrBuffer instanceof ArrayBuffer
      ? nameOrBuffer
      : await snapshots.loadCheckpoint(nameOrBuffer);
    if (!buf) throw new Error(`Snapshot "${nameOrBuffer}" not found`);
    await emulator.restore_state(buf);
    const freshVm = new OpClient(createSerialTransport(emulator));
    await freshVm.ping(8000);
    freshVm.isReady = true;
    vm = freshVm;
    return vm;
  };

  onProgress?.({ stage: 'ready', message: 'VM ready' });
  return {
    get vm() { return vm; },
    emulator,
    fs9p,
    snapshots,
    snapshot,
    restore,
    resetBaseSnapshot: () => snapshots.deleteBaseSnapshot(v86Version, hash),
  };
}

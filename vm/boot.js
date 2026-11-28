import { OpClient } from '../src/vm/vm-driver.js';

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

export async function bootVM({ screenContainer, memoryMB = 256, initialState = null, onProgress } = {}) {
  if (typeof globalThis.V86 !== 'function') {
    throw new Error('V86 constructor not found. Ensure vm/libv86.js is loaded.');
  }
  onProgress?.({ stage: 'download', message: 'Loading v86 and Alpine image...' });

  const opts = {
    wasm_path: 'vm/v86.wasm',
    bios: { url: 'vm/seabios.bin' },
    vga_bios: { url: 'vm/vgabios.bin' },
    memory_size: memoryMB * 1024 * 1024,
    vga_memory_size: 8 * 1024 * 1024,
    screen_container: screenContainer || null,
    filesystem: {
      basefs: 'vm/alpine-fs.json',
      baseurl: 'vm/alpine-rootfs-flat/',
    },
    bzimage_initrd_from_filesystem: true,
    cmdline: 'rw root=host9p rootfstype=9p rootflags=trans=virtio,cache=loose modules=virtio_pci tsc=reliable console=tty0',
    autostart: true,
  };

  if (initialState) {
    opts.initial_state = { buffer: initialState };
  }

  const emulator = new globalThis.V86(opts);
  const transport = createSerialTransport(emulator);
  const vm = new OpClient(transport);

  onProgress?.({ stage: 'boot', message: 'Booting Alpine Linux...' });
  await vm.ready(90000);
  onProgress?.({ stage: 'ready', message: 'VM ready' });

  return { vm, emulator };
}

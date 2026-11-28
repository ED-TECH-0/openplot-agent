// snapshots.js - OPFS snapshot storage with gzip compression (spec section 12).

export function baseSnapshotKey(v86Version, imageHash) {
  const v = String(v86Version || 'unknown').replace(/[^\w.-]+/g, '_');
  const h = String(imageHash || 'default').replace(/[^\w.-]+/g, '_');
  return `base-${v}-${h}.state.gz`;
}

export async function gzipCompress(arrayBuffer) {
  if (typeof CompressionStream === 'undefined') return new Uint8Array(arrayBuffer);
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(new Uint8Array(arrayBuffer));
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gzipDecompress(u8) {
  if (typeof DecompressionStream === 'undefined') return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(u8);
  writer.close();
  return new Response(ds.readable).arrayBuffer();
}

async function getDir(root, parts, create = false) {
  let dir = root;
  for (const p of parts) {
    dir = await dir.getDirectoryHandle(p, { create });
  }
  return dir;
}

export class SnapshotManager {
  constructor({ workspaceId = 'default', maxCheckpoints = 5, getRoot } = {}) {
    this.workspaceId = String(workspaceId || 'default').replace(/[^\w.-]+/g, '_');
    this.maxCheckpoints = maxCheckpoints;
    this.getRoot = getRoot || (() => navigator.storage.getDirectory());
    this.named = new Map();
    this.history = [];
    this.persistRequested = false;
  }

  async ensurePersist() {
    if (this.persistRequested) return true;
    this.persistRequested = true;
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        return await navigator.storage.persist();
      }
    } catch {}
    return false;
  }

  async _writeOpfs(parts, filename, u8) {
    const root = await this.getRoot();
    const dir = await getDir(root, parts, true);
    const fh = await dir.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(u8);
    await writable.close();
    await this.ensurePersist();
  }

  async _readOpfs(parts, filename) {
    try {
      const root = await this.getRoot();
      const dir = await getDir(root, parts, false);
      const fh = await dir.getFileHandle(filename);
      const file = await fh.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  async _deleteOpfs(parts, filename) {
    try {
      const root = await this.getRoot();
      const dir = await getDir(root, parts, false);
      await dir.removeEntry(filename);
    } catch {}
  }

  async saveBaseSnapshot(v86Version, imageHash, stateBuffer) {
    const gz = await gzipCompress(stateBuffer);
    await this._writeOpfs(['vm'], baseSnapshotKey(v86Version, imageHash), gz);
  }

  async loadBaseSnapshot(v86Version, imageHash) {
    const gz = await this._readOpfs(['vm'], baseSnapshotKey(v86Version, imageHash));
    if (!gz) return null;
    return gzipDecompress(gz);
  }

  async deleteBaseSnapshot(v86Version, imageHash) {
    await this._deleteOpfs(['vm'], baseSnapshotKey(v86Version, imageHash));
  }

  async saveCheckpoint(name, stateBuffer) {
    const gz = await gzipCompress(stateBuffer);
    const id = `${Date.now()}-${name}.state.gz`;
    try {
      await this._writeOpfs(['ws', this.workspaceId], id, gz);
      this.named.set(name, id);
      if (name !== 'turn-start' && name !== 'turn-end') {
        this.history.push(id);
        while (this.history.length > this.maxCheckpoints) {
          const old = this.history.shift();
          await this._deleteOpfs(['ws', this.workspaceId], old);
        }
      }
    } catch {
      // Fallback to in-memory buffer if OPFS is unavailable
      this.named.set(name, stateBuffer);
    }
    return id;
  }

  async loadCheckpoint(name) {
    const ref = this.named.get(name);
    if (!ref) return null;
    if (ref instanceof ArrayBuffer) return ref;
    const gz = await this._readOpfs(['ws', this.workspaceId], ref);
    if (!gz) return null;
    return gzipDecompress(gz);
  }

  async clearAll() {
    this.named.clear();
    this.history = [];
    try {
      const root = await this.getRoot();
      for await (const [name] of root.entries()) {
        await root.removeEntry(name, { recursive: true });
      }
    } catch {}
  }
}

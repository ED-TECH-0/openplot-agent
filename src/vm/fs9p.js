// fs9p.js - 9p filesystem wrapper for v86 emulator (verified: create_file & read_file exist in v86 0.5.494).

export function normalizeVmPath(p, cwd = '/workspace') {
  const raw = String(p || '').trim() || cwd;
  const joined = raw.startsWith('/') ? raw : `${cwd.replace(/\/+$/, '')}/${raw}`;
  const parts = [];
  for (const seg of joined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}

export function createFs9p(emulator) {
  return {
    async read(path) {
      const p = normalizeVmPath(path);
      const data = await emulator.read_file(p);
      return data instanceof Uint8Array ? data : new Uint8Array(data);
    },
    async write(path, data) {
      const p = normalizeVmPath(path);
      const u8 = typeof data === 'string'
        ? new TextEncoder().encode(data)
        : (data instanceof Uint8Array ? data : new Uint8Array(data));
      await emulator.create_file(p, u8);
    },
  };
}

const crcT = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = crcT[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let off = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const used = new Set();
  for (const f of files) {
    let nm = f.name;
    let i = 1;
    while (used.has(nm)) {
      const d = f.name.lastIndexOf('.');
      nm = d > 0 ? `${f.name.slice(0, d)}-${++i}${f.name.slice(d)}` : `${f.name}-${++i}`;
    }
    used.add(nm);
    const name = enc.encode(nm);
    const data = f.content instanceof Uint8Array ? f.content : enc.encode(f.content);
    const crc = crc32(data);
    const size = data.length;
    const lh = new Uint8Array([
      0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0),
    ]);
    parts.push(lh, name, data);
    central.push(new Uint8Array([
      0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0),
      ...u16(0), ...u32(0), ...u32(off),
    ]), name);
    off += lh.length + name.length + size;
  }
  let cdSize = 0;
  central.forEach((c) => { cdSize += c.length; });
  const end = new Uint8Array([
    0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(cdSize), ...u32(off), ...u16(0),
  ]);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

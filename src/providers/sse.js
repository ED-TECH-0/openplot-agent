export async function readSSE(r, onData) {
  const rd = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const ev = (ch) => {
    const d = ch.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (d) onData(d);
  };
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    for (;;) {
      const m = /\r?\n\r?\n/.exec(buf);
      if (!m) break;
      const ch = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      ev(ch);
    }
  }
  if (buf.trim()) ev(buf);
}

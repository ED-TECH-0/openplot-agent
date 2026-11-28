import { state, save } from '../core/state.js';
import { h, uid } from '../core/utils.js';
import { EXT, mimeFor } from '../core/download.js';
import { openModal } from '../ui/modal.js';

let onFilesChange = () => {};
export function setFilesRenderCallback(fn) {
  onFilesChange = fn;
}

export function addFile(name, content, { replace = false, source = '' } = {}) {
  name = String(name || 'file.txt').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || 'file.txt';
  let f = state.files.find((x) => x.name === name);
  if (f && replace) {
    f.content = content;
    f.ts = Date.now();
    f.source = source || f.source;
  } else {
    if (f) {
      const d = name.lastIndexOf('.');
      let n = 2;
      let nn;
      do {
        nn = d > 0 ? `${name.slice(0, d)}-${n}${name.slice(d)}` : `${name}-${n}`;
        n++;
      } while (state.files.some((x) => x.name === nn));
      name = nn;
    }
    f = { id: uid(), name, content, mime: mimeFor(name), ts: Date.now(), source };
    state.files.unshift(f);
  }
  save();
  onFilesChange();
  return f;
}

export function blockName(b, i) {
  const ext = EXT[b.lang] || 'txt';
  if (b.lang === 'html' && i === 0) return 'index.html';
  return `snippet-${i + 1}.${ext}`;
}

export function previewHTML(name, content) {
  const isSvg = /\.svg$/i.test(name);
  const doc = isSvg
    ? `<!doctype html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">${content}</body>`
    : content;
  const f = h('<iframe sandbox="allow-scripts allow-forms allow-modals" title="Preview"></iframe>');
  f.srcdoc = doc;
  openModal(`Preview: ${name}`, f, { wide: true });
}

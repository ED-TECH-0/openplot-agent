import { ui } from '../core/state.js';
import { $, esc, uid } from '../core/utils.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|java|c|h|cpp|hpp|cs|go|rs|rb|php|swift|kt|sql|sh|bash|zsh|ps1|yml|yaml|toml|ini|cfg|conf|env|log|tex|r|lua|vue|svelte|srt|vtt)$/i;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

async function pdfText(file) {
  if (!window.pdfjsLib) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const tc = await pg.getTextContent();
    out += `\n[Page ${i}]\n${tc.items.map((x) => x.str).join(' ')}`;
  }
  return out.trim();
}

async function imgToData(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Cannot read image'));
      i.src = url;
    });
    const s = Math.min(1, 1600 / Math.max(img.width, img.height));
    const w = Math.round(img.width * s);
    const hh = Math.round(img.height * s);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hh;
    c.getContext('2d').drawImage(img, 0, 0, w, hh);
    return c.toDataURL(file.type === 'image/png' && file.size < 1.5e6 ? 'image/png' : 'image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function addFiles(list) {
  for (const f of Array.from(list)) {
    if (ui.pending.length >= 12) {
      toast('Up to 12 attachments per message');
      break;
    }
    try {
      if (f.type.startsWith('image/')) {
        ui.pending.push({ id: uid(), name: f.name || 'image', kind: 'image', data: await imgToData(f) });
      } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        toast('Reading PDF...');
        ui.pending.push({ id: uid(), name: f.name, kind: 'text', data: (await pdfText(f)).slice(0, 300000) });
      } else if (f.type.startsWith('text/') || f.type === 'application/json' || TEXT_EXT.test(f.name)) {
        if (f.size > 2e6) {
          toast(`${f.name} is larger than 2 MB`);
          continue;
        }
        ui.pending.push({ id: uid(), name: f.name, kind: 'text', data: (await f.text()).slice(0, 300000) });
      } else {
        toast(`${f.name}: this file type is not supported yet`);
      }
    } catch (e) {
      toast(`Could not read ${f.name}: ${e.message}`);
    }
  }
  renderPending();
}

export function renderPending() {
  const box = $('#pend');
  box.hidden = !ui.pending.length;
  box.innerHTML = ui.pending.map((a) => (
    a.kind === 'image'
      ? `<span class="pt"><img src="${a.data}" alt="${esc(a.name)}"><button data-rm="${a.id}" aria-label="Remove">${icon('x', 12)}</button></span>`
      : `<span class="fchip">${icon('file', 13)}${esc(a.name)}<button data-rm="${a.id}" aria-label="Remove">${icon('x', 13)}</button></span>`
  )).join('');
}

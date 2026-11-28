import { esc } from './utils.js';
import { icon } from '../ui/icons.js';

const FENCE_SRC = '```([\\w+#.\\-]*)[^\\n]*\\n([\\s\\S]*?)(?:```|$)';

export function fences(src) {
  const re = new RegExp(FENCE_SRC, 'g');
  const out = [];
  let m;
  while ((m = re.exec(src))) {
    out.push({ lang: (m[1] || '').toLowerCase(), code: m[2].replace(/\n$/, '') });
    if (m[0] === '') re.lastIndex++;
  }
  return out;
}

export const codeStore = {};

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (m, c) => {
    codes.push(c);
    return `\u0001${codes.length - 1}\u0001`;
  });
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return s.replace(/\u0001(\d+)\u0001/g, (m, i) => `<code>${codes[i]}</code>`);
}

function codeBlock(b, mid, idx, plain) {
  if (plain) return `<pre><code>${esc(b.code)}</code></pre>`;
  const id = `${mid}#${idx}`;
  codeStore[id] = b;
  const prev = b.lang === 'html' || b.lang === 'svg';
  return `<div class="cb"><div class="cb-h"><span>${esc(b.lang || 'text')}</span><i></i>`
    + (prev ? `<button class="mini" data-act="code-prev" data-cid="${id}" title="Preview">${icon('eye', 15)}</button>` : '')
    + `<button class="mini" data-act="code-copy" data-cid="${id}" title="Copy">${icon('copy', 15)}</button>`
    + `<button class="mini" data-act="code-dl" data-cid="${id}" title="Download file">${icon('down', 15)}</button>`
    + `<button class="mini" data-act="code-save" data-cid="${id}" title="Add to Files">${icon('box', 15)}</button></div><pre><code>${esc(b.code)}</code></pre></div>`;
}

export function md(src, mid, plain) {
  const blocks = [];
  src = String(src).replace(new RegExp(FENCE_SRC, 'g'), (m, lang, code) => {
    blocks.push({ lang: (lang || '').toLowerCase(), code: code.replace(/\n$/, '') });
    return `\n\u0000${blocks.length - 1}\u0000\n`;
  });
  const L = esc(src).split('\n');
  let out = '';
  let i = 0;
  const sepRow = (l) => l && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const isList = (l) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  const isBlock = (l) => /^\u0000\d+\u0000$/.test(l.trim()) || /^#{1,6}\s/.test(l) || /^&gt;/.test(l) || isList(l) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l);
  while (i < L.length) {
    const l = L[i];
    let m;
    if (/^\s*$/.test(l)) { i++; continue; }
    if ((m = /^\u0000(\d+)\u0000$/.exec(l.trim()))) { out += codeBlock(blocks[+m[1]], mid || 'm', m[1], plain); i++; continue; }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { const n = Math.min(m[1].length + 2, 6); out += `<h${n}>${inline(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out += '<hr>'; i++; continue; }
    if (/^&gt;/.test(l)) {
      const q = [];
      while (i < L.length && /^&gt;/.test(L[i])) { q.push(L[i].replace(/^&gt;\s?/, '')); i++; }
      out += `<blockquote>${inline(q.join('<br>'))}</blockquote>`;
      continue;
    }
    if (l.includes('|') && sepRow(L[i + 1])) {
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < L.length && L[i].includes('|') && !/^\s*$/.test(L[i])) { rows.push(cells(L[i])); i++; }
      out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      continue;
    }
    if (isList(l)) {
      const ordered = /^\s*\d/.test(l);
      const items = [];
      while (i < L.length && isList(L[i])) {
        const mm = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(L[i]);
        items.push({ lvl: Math.min(3, Math.floor(mm[1].length / 2)), t: mm[3] });
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      out += `<${tag}>${items.map((it) => `<li${it.lvl ? ` style="margin-left:${it.lvl * 18}px"` : ''}>${inline(it.t)}</li>`).join('')}</${tag}>`;
      continue;
    }
    const para = [];
    while (i < L.length && !/^\s*$/.test(L[i]) && !isBlock(L[i]) && !(L[i].includes('|') && sepRow(L[i + 1]))) { para.push(L[i]); i++; }
    if (!para.length) { para.push(L[i]); i++; }
    out += `<p>${inline(para.join('<br>'))}</p>`;
  }
  return out;
}

export function splitThink(c) {
  const m = /^\s*<think>([\s\S]*?)(?:<\/think>\s*|$)/.exec(c || '');
  if (!m) return { think: '', body: c || '' };
  return { think: m[1].trim(), body: (c || '').slice(m[0].length) };
}

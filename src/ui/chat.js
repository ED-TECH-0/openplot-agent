import { state, ui, save, prov, cur } from '../core/state.js';
import { $, esc, safeName, uid } from '../core/utils.js';
import { download, mimeFor } from '../core/download.js';
import { md, fences, splitThink, codeStore } from '../core/markdown.js';
import { historyOpenAI, streamOpenAI, friendlyError } from '../providers/openai.js';
import { streamAnthropic } from '../providers/anthropic.js';
import { buildTools, runTool } from '../features/builtin-tools.js';
import { addFile, blockName, previewHTML } from '../features/files.js';
import { addFiles, renderPending } from '../features/attachments.js';
import { autosize, toggleMic, speak } from '../features/voice.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { menu } from './menu.js';
import { go } from './nav.js';
import { renderChats, renderProviders, newChat, fetchModels } from './library.js';
import { runAgentTurn, undoLastTurn } from './vm-panel.js';

const act = (a, ic, tip) => `<button class="mini" data-act="${a}" title="${tip}" aria-label="${tip}">${icon(ic, 15)}</button>`;

let raf = 0;
const kickFor = (m) => () => {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    updateMsg(m);
  });
};

export function setBusy(b) {
  ui.busy = b;
  const s = $('#btnSend');
  s.innerHTML = b ? icon('stop', 18) : icon('arrowup', 20);
  s.setAttribute('aria-label', b ? 'Stop' : 'Send');
}

export function renderHeader() {
  const c = cur();
  $('#ctitle').textContent = c.title;
  $('#provSel').innerHTML = state.providers.map((p) => `<option value="${p.id}" ${p.id === c.provider ? 'selected' : ''}>${esc(p.name)}${p.key ? ' (key set)' : p.noKey ? ' (local)' : ''}</option>`).join('');
  const p = prov(c.provider);
  const models = p ? p.models : [];
  $('#modelList').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
  const sel = $('#modelSel');
  const inp = $('#modelIn');
  if (sel && inp) {
    sel.hidden = false;
    inp.hidden = true;
    if (models.length) {
      if (!models.includes(c.model)) {
        c.model = models[0];
        state.settings.lastModel = c.model;
        save();
      }
      sel.innerHTML = models.map((m) => `<option value="${esc(m)}" ${m === c.model ? 'selected' : ''}>${esc(m)}</option>`).join('')
        + '<option value="__custom__">Custom model...</option>';
    } else {
      const label = (p && (p.key || p.noKey || p.custom)) ? 'Fetch models...' : 'Add key to load models';
      sel.innerHTML = `<option value="">${label}</option><option value="__custom__">Enter custom model...</option>`;
    }
  }
  const amBtn = $('#btnAgentMode');
  const pmBtn = $('#btnPlanMode');
  const undoBtn = $('#btnUndo');
  if (amBtn) {
    const on = !!state.settings.agentMode;
    amBtn.textContent = on ? 'Agent' : 'Chat';
    amBtn.classList.toggle('pri', on);
  }
  if (pmBtn) {
    pmBtn.hidden = !state.settings.agentMode;
    pmBtn.textContent = state.settings.planMode ? 'Plan' : 'Build';
  }
  if (undoBtn) undoBtn.hidden = !state.settings.agentMode;
}

function heroHTML() {
  const p = prov(cur().provider);
  const ready = state.providers.some((x) => x.key || (x.noKey && false));
  return `<div class="hero">
  <svg class="plot" viewBox="0 0 320 120" aria-hidden="true"><defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent2)"/></linearGradient></defs>
    <g class="grid"><path d="M10 20H310M10 50H310M10 80H310M10 110H310M60 8V112M130 8V112M200 8V112M270 8V112" fill="none" stroke-width="1"/></g>
    <path class="curve" d="M10 100C60 100 72 34 122 54S196 112 236 62 292 22 308 26"/><circle class="pt" cx="308" cy="26" r="6"/></svg>
  <h1>OpenPlot</h1>
  <p>${ready ? `Chatting with ${esc(p.name)}. Pick any model above.` : 'Bring your own keys. Chat with any model in one floating workspace.'}</p>
  <div class="chips">
    <button data-sug="Build a clean landing page for a coffee shop and save it as a file.">Build a landing page</button>
    <button data-sug="Write a Python script that sorts my photos into folders by date, and save it as a file.">Write and save a script</button>
    <button data-sug="Explain how transformers work, with a small diagram in a table.">Explain with a table</button>
    <button data-sug="Translate this into three languages and note any tricky words: ">Translate text</button>
  </div>
  ${ready ? '' : `<div class="heroact"><button class="btn pri" data-go="providers">${icon('cpu', 16)}Add an API key</button></div>`}
  </div>`;
}

function msgInner(m, c) {
  if (m.role === 'user') {
    const att = (m.attachments || []).map((a) => (
      a.kind === 'image' && a.data
        ? `<img class="thumb" src="${a.data}" alt="${esc(a.name)}">`
        : `<span class="fchip">${icon(a.kind === 'image' ? 'eye' : 'file', 13)}${esc(a.name)}</span>`
    )).join('');
    return `<div class="bub">${att ? `<div class="atts">${att}</div>` : ''}${m.content ? esc(m.content) : ''}</div><div class="acts">${act('copy-msg', 'copy', 'Copy')}${act('del-msg', 'trash', 'Delete')}</div>`;
  }
  const { think, body } = splitThink(m.content || '');
  const reasoning = ((m.reasoning || '') + (think ? (m.reasoning ? '\n' : '') + think : '')).trim();
  const live = !!m._live;
  const metaTxt = m.agentMeta ? ` · ${m.agentMeta.steps}/${m.agentMeta.maxSteps} steps · ${Math.round((m.agentMeta.tokens / Math.max(1, m.agentMeta.windowTokens)) * 100)}% ctx · ${m.agentMeta.elapsedSec}s` : '';
  let html = `<div class="who"><b>${esc(m.provider || 'Assistant')}</b><span>${esc(m.model || '')}${esc(metaTxt)}</span></div>`;
  if (live && m.agentStatus && !(m.tools || []).length && !m.content) {
    html += `<div class="live-think">${esc(m.agentStatus)}</div>`;
  }
  if (m.todos?.length) {
    html += `<div class="card" style="padding:10px 14px;margin-bottom:10px"><div class="t1" style="font-size:12.5px;margin-bottom:6px">Tasks</div>${m.todos.map((td) => `<div class="t2" style="color:${td.status === 'completed' ? 'var(--ok)' : td.status === 'in_progress' ? 'var(--accent)' : 'var(--text2)'}">${td.status === 'completed' ? '✓' : td.status === 'in_progress' ? '▶' : '○'} ${esc(td.content)}</div>`).join('')}</div>`;
  }
  if (reasoning) {
    html += live && !body.trim()
      ? `<div class="live-think">Thinking: ${esc(reasoning.slice(-160))}</div>`
      : `<details class="think"><summary>${icon('spark', 14)}Reasoning</summary><div class="tt">${esc(reasoning)}</div></details>`;
  }
  for (const t of m.tools || []) {
    html += `<details class="tool"><summary>${icon('plug', 14)}<span>${esc(t.name)}</span><span class="${t.pending ? '' : t.ok ? 'ok' : 'bad'}">${t.pending ? 'running' : t.ok ? 'done' : 'failed'}</span>${t.fileId ? `<button class="btn" style="padding:3px 10px;margin-left:auto" data-act="tool-dl" data-fid="${t.fileId}">${icon('down', 13)}Download</button>` : ''}</summary><pre class="tp">${esc((t.args || '').slice(0, 1500))}\n\n${esc((t.out || '').slice(0, 3000))}</pre></details>`;
  }
  if (body.trim()) html += `<div class="md">${md(body, m.id)}${live ? '<span class="caret"></span>' : ''}</div>`;
  else if (live && !reasoning && !(m.tools || []).length) html += '<div class="typing"><i></i><i></i><i></i></div>';
  if (m.error) html += `<div class="err">${esc(m.error)}</div>`;
  if (!live) {
    const last = c.messages[c.messages.length - 1] === m;
    html += `<div class="acts">${act('copy-msg', 'copy', 'Copy')}${act('speak', 'speaker', 'Read aloud')}${act('dl-msg', 'down', 'Download')}${fences(m.content || '').length ? act('collect', 'box', 'Add code blocks to Files') : ''}${last ? act('regen', 'refresh', 'Regenerate') : ''}${act('del-msg', 'trash', 'Delete')}</div>`;
  }
  return html;
}

export function renderMsgs() {
  const c = cur();
  const box = $('#msgs');
  if (!c.messages.length) {
    box.classList.add('empty');
    box.innerHTML = heroHTML();
    return;
  }
  box.classList.remove('empty');
  box.innerHTML = c.messages.map((m) => `<article class="msg ${m.role === 'user' ? 'user' : 'ai'}" data-id="${m.id}">${msgInner(m, c)}</article>`).join('');
  box.scrollTop = box.scrollHeight;
}

export function updateMsg(m) {
  const c = cur();
  const el = $(`#msgs [data-id="${m.id}"]`);
  if (!el) {
    renderMsgs();
    return;
  }
  const box = $('#msgs');
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 100;
  el.innerHTML = msgInner(m, c);
  if (stick) box.scrollTop = box.scrollHeight;
}

export async function runTurn(chat) {
  const p = prov(chat.provider);
  const am = { id: uid(), role: 'assistant', content: '', reasoning: '', tools: [], model: chat.model, provider: p.name, ts: Date.now(), _live: true };
  chat.messages.push(am);
  renderMsgs();
  setBusy(true);
  const kick = kickFor(am);
  ui.ctrl = new AbortController();
  const signal = ui.ctrl.signal;
  try {
    if (state.settings.agentMode) {
      await runAgentTurn(chat, p, am, signal, kick);
    } else if (p.kind === 'anthropic') {
      await streamAnthropic(p, chat, am, signal, kick);
    } else {
      const tools = buildTools();
      const msgs = historyOpenAI(chat, am);
      for (let step = 0; step < 8; step++) {
        if (step > 0 && am.content && !/\n$/.test(am.content)) am.content += '\n\n';
        const res = await streamOpenAI(p, chat, msgs, tools.defs, am, signal, kick);
        if (!res.toolCalls.length) break;
        msgs.push({
          role: 'assistant',
          content: res.text || null,
          tool_calls: res.toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args || '{}' } })),
        });
        for (const tc of res.toolCalls) {
          const rec = { name: tc.name, args: tc.args, out: '', ok: true, pending: true };
          am.tools.push(rec);
          updateMsg(am);
          const r = await runTool(tc.name, tc.args, tools, { chat });
          rec.pending = false;
          rec.ok = r.ok;
          rec.out = r.out;
          if (r.fileId) rec.fileId = r.fileId;
          updateMsg(am);
          msgs.push({ role: 'tool', tool_call_id: tc.id, content: String(r.out).slice(0, 12000) });
        }
        if (step === 7) am.content += '\n\n(Stopped after 8 tool rounds.)';
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') am.error = friendlyError(e, p);
  } finally {
    am._live = false;
    ui.ctrl = null;
    setBusy(false);
    if (!am.content && !am.error && !am.tools.length && !am.reasoning) {
      chat.messages.splice(chat.messages.indexOf(am), 1);
    }
    save();
    renderChats();
    renderMsgs();
  }
}

export async function send() {
  if (ui.busy) {
    ui.ctrl && ui.ctrl.abort();
    return;
  }
  const input = $('#input');
  const text = input.value.trim();
  if (!text && !ui.pending.length) return;
  if (text === '/clear') {
    input.value = '';
    autosize();
    newChat();
    return;
  }
  const chat = cur();
  const p = prov(chat.provider);
  if (!p) { toast('Choose a provider first'); return; }
  if (!p.key && !p.noKey && !p.custom) {
    toast(`Add your ${p.name} API key first`);
    ui.openProv = p.id;
    go('providers');
    return;
  }
  if (!chat.model) {
    toast('Enter a model name');
    $('#modelIn').focus();
    return;
  }
  const um = { id: uid(), role: 'user', content: text, attachments: ui.pending.slice(), ts: Date.now() };
  chat.messages.push(um);
  ui.pending = [];
  renderPending();
  input.value = '';
  autosize();
  if (chat.title === 'New chat') {
    chat.title = (text || um.attachments[0]?.name || 'New chat').replace(/\s+/g, ' ').slice(0, 48);
  }
  chat.ts = Date.now();
  state.settings.lastProvider = chat.provider;
  state.settings.lastModel = chat.model;
  renderChats();
  renderHeader();
  renderMsgs();
  await runTurn(chat);
}

export async function regenerate() {
  const c = cur();
  if (ui.busy) return;
  while (c.messages.length && c.messages[c.messages.length - 1].role === 'assistant') c.messages.pop();
  if (!c.messages.length) return;
  renderMsgs();
  await runTurn(c);
}

const chatToMD = (c) => `# ${c.title}\n\n_${(prov(c.provider) || {}).name || c.provider}, ${c.model}_\n\n`
  + c.messages.map((m) => `## ${m.role === 'user' ? 'You' : 'Assistant'}\n\n${m.content}\n`).join('\n');

const htmlDoc = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:16px/1.7 system-ui,-apple-system,"Segoe UI","Noto Sans Tamil",sans-serif;max-width:820px;margin:40px auto;padding:0 20px;color:#14171f}pre{background:#f3f5f9;padding:14px;border-radius:12px;overflow:auto}code{font-family:ui-monospace,Menlo,monospace;font-size:.92em}table{border-collapse:collapse}td,th{border:1px solid #ccd;padding:6px 10px}blockquote{border-left:3px solid #bbc;margin:0;padding-left:14px;color:#556}h2.role{margin-top:34px;color:#2b4bd0;font-size:15px}@media print{body{margin:0}}</style></head><body>${body}</body></html>`;

const chatToHTML = (c) => htmlDoc(c.title, `<h1>${esc(c.title)}</h1>` + c.messages.map((m) => `<h2 class="role">${m.role === 'user' ? 'You' : 'Assistant'}</h2>${m.role === 'user' ? `<p>${esc(m.content).replace(/\n/g, '<br>')}</p>` : md(m.content, 'x', true)}`).join(''));

function printHTML(html) {
  const w = window.open('', '_blank');
  if (!w) {
    toast('Pop-up blocked. Downloading HTML instead.');
    download('openplot.html', html, 'text/html');
    return;
  }
  w.document.write(html);
  w.document.close();
  setTimeout(() => w.print(), 400);
}

export function exportChatMenu(anchor) {
  const c = cur();
  if (!c.messages.length) { toast('Nothing to export yet'); return; }
  const n = safeName(c.title);
  menu(anchor, [
    { ic: 'down', label: 'Markdown (.md)', fn: () => download(`${n}.md`, chatToMD(c), 'text/markdown') },
    { ic: 'down', label: 'Web page (.html)', fn: () => download(`${n}.html`, chatToHTML(c), 'text/html') },
    { ic: 'down', label: 'PDF (print dialog)', fn: () => printHTML(chatToHTML(c)) },
    { ic: 'down', label: 'JSON (.json)', fn: () => download(`${n}.json`, JSON.stringify(c, (k, v) => (k[0] === '_' || (k === 'data' && typeof v === 'string' && v.startsWith('data:'))) ? undefined : v, 2), 'application/json') },
    { ic: 'down', label: 'Text (.txt)', fn: () => download(`${n}.txt`, c.messages.map((m) => `${m.role === 'user' ? 'You: ' : 'Assistant: '}${m.content}`).join('\n\n'), 'text/plain') },
  ]);
}

function exportMsgMenu(anchor, m) {
  const n = `${safeName(cur().title)}-reply`;
  menu(anchor, [
    { ic: 'down', label: 'Markdown (.md)', fn: () => download(`${n}.md`, m.content, 'text/markdown') },
    { ic: 'down', label: 'Text (.txt)', fn: () => download(`${n}.txt`, m.content, 'text/plain') },
    { ic: 'down', label: 'Web page (.html)', fn: () => download(`${n}.html`, htmlDoc('Reply', md(m.content, 'x', true)), 'text/html') },
    { ic: 'down', label: 'PDF (print dialog)', fn: () => printHTML(htmlDoc('Reply', md(m.content, 'x', true))) },
  ]);
}

export function bindChatEvents() {
  $('#msgs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const c = cur();
    const art = b.closest('.msg');
    const m = art && c.messages.find((x) => x.id === art.dataset.id);
    const a = b.dataset.act;
    if (a === 'copy-msg' && m) {
      navigator.clipboard.writeText(m.content || '').then(() => toast('Copied'), () => toast('Copy failed'));
    } else if (a === 'del-msg' && m) {
      c.messages.splice(c.messages.indexOf(m), 1);
      save();
      renderMsgs();
      renderChats();
    } else if (a === 'speak' && m) {
      speak(splitThink(m.content).body);
    } else if (a === 'dl-msg' && m) {
      exportMsgMenu(b, m);
    } else if (a === 'regen') {
      regenerate();
    } else if (a === 'collect' && m) {
      const bl = fences(m.content);
      bl.forEach((x, i) => addFile(blockName(x, i), x.code, { source: c.title }));
      toast(`${bl.length} file${bl.length > 1 ? 's' : ''} added`);
    } else if (a === 'tool-dl') {
      const f = state.files.find((x) => x.id === b.dataset.fid);
      if (f) download(f.name, f.content, f.mime);
      else toast('File was removed');
    } else if (a.startsWith('code-')) {
      const blk = codeStore[b.dataset.cid];
      if (!blk) return;
      const i = +b.dataset.cid.split('#')[1];
      const nm = blockName(blk, i);
      if (a === 'code-copy') navigator.clipboard.writeText(blk.code).then(() => toast('Code copied'), () => toast('Copy failed'));
      else if (a === 'code-dl') download(nm, blk.code, mimeFor(nm));
      else if (a === 'code-save') { addFile(nm, blk.code, { source: c.title }); toast('Added to Files'); }
      else if (a === 'code-prev') previewHTML(nm, blk.code);
    }
  });

  $('#provSel').addEventListener('change', (e) => {
    const c = cur();
    const p = prov(e.target.value);
    c.provider = p.id;
    c.model = p.models[0] || '';
    state.settings.lastProvider = p.id;
    state.settings.lastModel = c.model;
    save();
    renderHeader();
    if (!p.key && !p.noKey && !p.custom) {
      ui.openProv = p.id;
      renderProviders();
      toast(`Add your ${p.name} key`);
      go('providers');
    } else if (!p.models.length) {
      fetchModels(p);
    }
  });

  $('#modelSel')?.addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === '__custom__') {
      const inp = $('#modelIn');
      $('#modelSel').hidden = true;
      inp.hidden = false;
      inp.value = cur().model || '';
      inp.focus();
      return;
    }
    if (!v) {
      const p = prov(cur().provider);
      if (p && (p.key || p.noKey || p.custom)) fetchModels(p);
      else if (p) { ui.openProv = p.id; renderProviders(); go('providers'); }
      return;
    }
    cur().model = v;
    state.settings.lastModel = v;
    save();
    renderHeader();
  });

  $('#modelIn').addEventListener('input', (e) => {
    const m = e.target.value.trim();
    cur().model = m;
    state.settings.lastModel = m;
    save();
  });
  $('#modelIn').addEventListener('change', (e) => {
    const m = e.target.value.trim();
    cur().model = m;
    state.settings.lastModel = m;
    save();
  });

  $('#btnNew').onclick = newChat;
  $('#btnExport').onclick = (e) => exportChatMenu(e.currentTarget);
  $('#btnAgentMode')?.addEventListener('click', () => {
    state.settings.agentMode = !state.settings.agentMode;
    save();
    renderHeader();
    toast(state.settings.agentMode ? 'Agent mode ON (Linux VM)' : 'Chat mode ON');
  });
  $('#btnPlanMode')?.addEventListener('click', () => {
    state.settings.planMode = !state.settings.planMode;
    save();
    renderHeader();
    toast(state.settings.planMode ? 'Plan mode (read-only)' : 'Build mode (full tools)');
  });
  $('#btnUndo')?.addEventListener('click', () => undoLastTurn());
  $('#btnAttach').onclick = () => $('#file').click();
  $('#file').addEventListener('change', (e) => {
    addFiles(e.target.files);
    e.target.value = '';
  });
  $('#btnMic').onclick = toggleMic;
  $('#btnSend').onclick = send;
  $('#pend').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (b) {
      ui.pending = ui.pending.filter((a) => a.id !== b.dataset.rm);
      renderPending();
    }
  });

  const inputEl = $('#input');
  inputEl.addEventListener('input', autosize);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      const coarse = matchMedia('(pointer:coarse)').matches;
      if (!coarse || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        send();
      }
    }
  });
  inputEl.addEventListener('paste', (e) => {
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });

  const comp = $('#composer');
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
      e.preventDefault();
      comp.classList.add('drag');
    }
  }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
    if (ev === 'drop' || e.target === document.documentElement || !e.relatedTarget) comp.classList.remove('drag');
  }));
  document.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files.length) {
      e.preventDefault();
      addFiles(e.dataTransfer.files);
      go('chat');
    }
  });
}

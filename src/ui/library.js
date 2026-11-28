import { state, ui, save, prov, cur, newChatObj } from '../core/state.js';
import { $, esc, h, uid } from '../core/utils.js';
import { net, errText } from '../core/net.js';
import { friendlyError } from '../providers/openai.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { openModal } from './modal.js';
import { go, view } from './nav.js';

let chatCallbacks = { renderHeader: () => {}, renderMsgs: () => {} };
export function setLibraryChatCallbacks(cbs) {
  chatCallbacks = cbs;
}

export function renderChats() {
  const list = [...state.chats].sort((a, b) => b.ts - a.ts);
  $('#pane-chats').innerHTML = `<button class="btn pri full" data-act="new-chat">${icon('plus', 16)}New chat</button>`
    + (list.length ? '<div class="sec">Recent</div>' : '<div class="note">Your conversations are saved in this browser.</div>')
    + list.map((c) => `<div class="card" data-cid="${c.id}" style="cursor:pointer;${c.id === state.active ? 'border-color:var(--accent)' : ''}"><div class="row"><div class="grow"><div class="t1">${esc(c.title)}</div><div class="t2">${esc((prov(c.provider) || {}).name || c.provider)}, ${c.messages.length} messages</div></div><button class="mini" data-act="del-chat" aria-label="Delete chat">${icon('trash', 15)}</button></div></div>`).join('');
}

export function newChat() {
  const c = newChatObj();
  state.chats.unshift(c);
  state.active = c.id;
  save();
  chatCallbacks.renderHeader();
  renderChats();
  chatCallbacks.renderMsgs();
  view('chat');
  $('#input').focus();
}

export function renderProviders() {
  const pane = $('#pane-providers');
  const c = cur();
  pane.innerHTML = state.providers.map((p) => {
    const open = ui.openProv === p.id;
    const activeModel = c.provider === p.id ? c.model : (p.models[0] || '');
    return `<div class="card" data-pid="${p.id}"><div class="row" data-act="prov-toggle" style="cursor:pointer"><span class="badge" style="background:${p.color || '#ccc'}">${esc(p.name[0])}</span><div class="grow"><div class="t1">${esc(p.name)}</div><div class="t2 psub">${p.key ? 'Key saved' : p.noKey ? 'No key needed' : 'No key yet'}, ${p.models.length} models</div></div><span class="dot ${p.key || p.noKey ? 'ok' : ''}"></span></div>`
      + (open ? `<div class="pbody">
        <label class="lbl">API key</label><input class="inp" type="password" data-f="key" value="${esc(p.key || '')}" placeholder="${p.noKey ? 'Not required' : 'Paste key'}" autocomplete="off" spellcheck="false">
        ${p.hint ? `<div class="note" style="margin:6px 2px 0">${esc(p.hint)}</div>` : ''}
        <label class="lbl">Base URL</label><input class="inp" data-f="base" value="${esc(p.base)}" spellcheck="false">
        ${p.models.length ? `<label class="lbl">Model (${p.models.length} available)</label><select class="sel" data-f="activeModel">${p.models.map((m) => `<option value="${esc(m)}" ${m === activeModel ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>` : '<div class="note" style="margin:8px 2px 0">Paste your API key or click Fetch models to load available models.</div>'}
        <label class="chk"><span class="sw"><input type="checkbox" data-f="useProxy" ${p.useProxy ? 'checked' : ''}><i></i></span>Route through proxy (fixes CORS blocks)</label>
        <div class="btns"><button class="btn" data-act="prov-fetch">${icon('refresh', 15)}Fetch models</button><button class="btn pri" data-act="prov-use">Use in chat</button>${p.custom ? '<button class="btn bad" data-act="prov-del">Remove</button>' : ''}</div>
        <div class="status" id="st-${p.id}"></div></div>` : '')
      + '</div>';
  }).join('') + `<button class="btn full" data-act="prov-add">${icon('plus', 16)}Add custom provider</button><div class="note">Keys stay in this browser's storage and are only sent to the provider you chat with (or to your own proxy).</div>`;
}

export async function fetchModels(p, { fetcher = net, silent = false } = {}) {
  const st = typeof document !== 'undefined' ? $(`#st-${p.id}`) : null;
  const say = (t, c) => {
    if (st) {
      st.textContent = t;
      st.className = `status ${c || ''}`;
    }
  };
  if (!p.key && !p.noKey && !p.custom) {
    say('Paste an API key first to fetch models.', 'bad');
    return [];
  }
  say(`Fetching models from ${p.name}...`);
  try {
    const headers = {};
    if (p.kind === 'anthropic') {
      headers['x-api-key'] = p.key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (p.key) {
      headers.authorization = `Bearer ${p.key}`;
    }
    const r = await fetcher(`${p.base.replace(/\/+$/, '')}/models${p.kind === 'anthropic' ? '?limit=100' : ''}`, { headers }, p.useProxy);
    if (!r.ok) throw new Error(await errText(r));
    const j = await r.json();
    const ids = (j.data || j.models || []).map((x) => (typeof x === 'string' ? x : x.id || x.name)).filter(Boolean).map((s) => String(s).replace(/^models\//, ''));
    if (!ids.length) throw new Error('No models returned');
    p.models = [...new Set(ids)].sort();
    p.modelsFetched = true;
    const c = cur();
    if (c.provider === p.id && (!c.model || !p.models.includes(c.model))) {
      c.model = p.models[0];
      state.settings.lastModel = c.model;
    }
    save();
    say(`Key works. ${p.models.length} models loaded.`, 'ok');
    if (typeof document !== 'undefined') {
      if (ui.openProv === p.id) {
        renderProviders();
        const stAfter = $(`#st-${p.id}`);
        if (stAfter) {
          stAfter.textContent = `Key works. ${p.models.length} models loaded.`;
          stAfter.className = 'status ok';
        }
      } else {
        const card = $(`[data-pid="${p.id}"]`);
        if (card) {
          const sub = $('.psub', card);
          if (sub) sub.textContent = `${p.key ? 'Key saved' : p.noKey ? 'No key needed' : 'No key yet'}, ${p.models.length} models`;
        }
      }
      chatCallbacks.renderHeader();
    }
    if (!silent) toast(`${p.name}: ${p.models.length} models loaded`);
    return p.models;
  } catch (e) {
    const msg = friendlyError(e, p);
    say(msg, 'bad');
    if (!silent) toast(`${p.name}: ${msg.split('\n')[0]}`, 3500);
    return [];
  }
}

export function providerModal() {
  const b = h('<div><label class="lbl">Name</label><input class="inp" id="cpName" placeholder="My server"><label class="lbl">Base URL (OpenAI-compatible, ends with /v1)</label><input class="inp" id="cpBase" placeholder="https://example.com/v1" spellcheck="false"><label class="lbl">API key (optional)</label><input class="inp" id="cpKey" type="password" autocomplete="off"><label class="lbl">Models, comma separated (optional)</label><input class="inp" id="cpModels" placeholder="model-a, model-b" spellcheck="false"><div class="btns"><button class="btn pri" id="cpGo">Add provider</button></div></div>');
  const m = openModal('Custom provider', b);
  $('#cpGo', b).onclick = () => {
    const name = $('#cpName', b).value.trim();
    const base = $('#cpBase', b).value.trim();
    if (!name || !/^https?:\/\//.test(base)) {
      toast('Enter a name and a full URL');
      return;
    }
    const p = {
      id: `c_${uid()}`,
      name,
      kind: 'openai',
      base,
      key: $('#cpKey', b).value.trim(),
      models: $('#cpModels', b).value.split(',').map((s) => s.trim()).filter(Boolean),
      useProxy: false,
      custom: true,
      color: '#cfd4ff',
      hint: '',
    };
    state.providers.push(p);
    ui.openProv = p.id;
    save();
    renderProviders();
    chatCallbacks.renderHeader();
    m.close();
  };
}

export function bindLibraryEvents() {
  $('#pane-chats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && b.dataset.act === 'new-chat') { newChat(); return; }
    const card = e.target.closest('[data-cid]');
    if (!card) return;
    if (b && b.dataset.act === 'del-chat') {
      state.chats = state.chats.filter((c) => c.id !== card.dataset.cid);
      if (state.active === card.dataset.cid) state.active = null;
      save();
      cur();
      renderChats();
      chatCallbacks.renderHeader();
      chatCallbacks.renderMsgs();
      return;
    }
    state.active = card.dataset.cid;
    save();
    renderChats();
    chatCallbacks.renderHeader();
    chatCallbacks.renderMsgs();
    view('chat');
  });

  $('#pane-providers').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'prov-add') { providerModal(); return; }
    const card = b.closest('[data-pid]');
    const p = card && prov(card.dataset.pid);
    if (!p) return;
    if (a === 'prov-toggle') {
      ui.openProv = ui.openProv === p.id ? null : p.id;
      renderProviders();
    } else if (a === 'prov-fetch') {
      fetchModels(p);
    } else if (a === 'prov-use') {
      const c = cur();
      c.provider = p.id;
      c.model = p.models[0] || '';
      state.settings.lastProvider = p.id;
      state.settings.lastModel = c.model;
      save();
      chatCallbacks.renderHeader();
      view('chat');
      toast(`Using ${p.name}`);
      if (!p.models.length && (p.key || p.noKey || p.custom)) fetchModels(p, { silent: true });
    } else if (a === 'prov-del') {
      state.providers = state.providers.filter((x) => x.id !== p.id);
      ui.openProv = null;
      save();
      renderProviders();
      chatCallbacks.renderHeader();
    }
  });

  let keyFetchTimer = null;
  $('#pane-providers').addEventListener('input', (e) => {
    const t = e.target;
    const card = t.closest('[data-pid]');
    if (!card || !t.dataset.f || t.dataset.f === 'activeModel') return;
    const p = prov(card.dataset.pid);
    let v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.f === 'models') v = v.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    if (t.dataset.f === 'key') v = v.trim();
    p[t.dataset.f] = v;
    save();
    if (t.dataset.f === 'key' || t.dataset.f === 'models') {
      const sub = $('.psub', card);
      if (sub) sub.textContent = `${p.key ? 'Key saved' : p.noKey ? 'No key needed' : 'No key yet'}, ${p.models.length} models`;
      const d = $('.dot', card);
      if (d) d.className = `dot ${p.key || p.noKey ? 'ok' : ''}`;
      if (t.dataset.f === 'models') chatCallbacks.renderHeader();
      if (t.dataset.f === 'key') {
        chatCallbacks.renderHeader();
        clearTimeout(keyFetchTimer);
        if (v.length >= 8) {
          keyFetchTimer = setTimeout(() => fetchModels(p, { silent: true }), 500);
        }
      }
    }
  });

  $('#pane-providers').addEventListener('change', (e) => {
    const t = e.target;
    const card = t.closest('[data-pid]');
    if (card && t.dataset.f === 'activeModel') {
      const p = prov(card.dataset.pid);
      if (p) {
        const c = cur();
        c.provider = p.id;
        c.model = t.value;
        state.settings.lastProvider = p.id;
        state.settings.lastModel = t.value;
        save();
      }
    }
    chatCallbacks.renderHeader();
  });
}

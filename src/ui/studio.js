import { state, ui, save, prov } from '../core/state.js';
import { $, $$, esc, h, fmtBytes, uid } from '../core/utils.js';
import { store } from '../core/store.js';
import { net } from '../core/net.js';
import { download } from '../core/download.js';
import { makeZip } from '../core/zip.js';
import { BUILTIN } from '../features/builtin-tools.js';
import { mcpConnect } from '../features/mcp.js';
import { parseSkill, skillToMd } from '../features/skills.js';
import { previewHTML, setFilesRenderCallback } from '../features/files.js';
import { friendlyError } from '../providers/openai.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { openModal } from './modal.js';
import { applyScene } from './nav.js';
import { setPermissionPreset, clearAllSnapshots } from './vm-panel.js';

let onDataImported = () => {};
export function setStudioImportCallback(fn) {
  onDataImported = fn;
}

const SCENES = [
  ['dusk', 'Dusk', 'linear-gradient(135deg,#3b2b4d,#0e1424)'],
  ['aurora', 'Aurora', 'linear-gradient(135deg,#1c6f66,#06161f)'],
  ['ember', 'Ember', 'linear-gradient(135deg,#a03a22,#1b0c0c)'],
  ['daylight', 'Daylight', 'linear-gradient(135deg,#9bb7e0,#e6edf7)'],
];

const LANGS = [
  ['en-US', 'English (US)'], ['en-IN', 'English (India)'], ['ta-IN', 'Tamil'], ['hi-IN', 'Hindi'],
  ['te-IN', 'Telugu'], ['ml-IN', 'Malayalam'], ['kn-IN', 'Kannada'], ['es-ES', 'Spanish'],
  ['fr-FR', 'French'], ['de-DE', 'German'], ['ja-JP', 'Japanese'], ['zh-CN', 'Chinese'], ['ar-SA', 'Arabic'],
];

function parseHeaders(t) {
  const o = {};
  t.split('\n').forEach((l) => {
    const i = l.indexOf(':');
    if (i > 0) {
      const k = l.slice(0, i).trim();
      const v = l.slice(i + 1).trim();
      if (k) o[k] = v;
    }
  });
  return o;
}

export function renderTools() {
  const pane = $('#pane-tools');
  pane.innerHTML = '<div class="sec">Built-in tools</div>'
    + Object.keys(BUILTIN).map((k) => `<div class="card"><div class="row"><div class="grow"><div class="t1">${esc(BUILTIN[k].label)}</div><div class="t2 wrap">${esc(BUILTIN[k].desc.slice(0, 90))}</div></div><label class="sw"><input type="checkbox" data-bi="${k}" ${state.builtin[k] ? 'checked' : ''}><i></i></label></div></div>`).join('')
    + `<div class="sec">MCP servers<span class="spacer"></span><button class="btn" data-act="mcp-import" style="padding:6px 12px">Import</button><button class="btn pri" data-act="mcp-add" style="padding:6px 12px">${icon('plus', 14)}Add</button></div>`
    + (state.mcp.length ? state.mcp.map((s) => {
      const open = ui.openMcp === s.id;
      const n = (s.tools || []).length;
      return `<div class="card" data-mid="${s.id}"><div class="row"><span class="fico">${icon('plug', 17)}</span><div class="grow" data-act="mcp-open" style="cursor:pointer"><div class="t1">${esc(s.name)}</div><div class="t2">${s.error ? `<span class="bad">${esc(s.error.slice(0, 60))}</span>` : `${n} tools`}</div></div><label class="sw"><input type="checkbox" data-mon ${s.on ? 'checked' : ''}><i></i></label></div>`
        + (open ? `<div class="t2 wrap" style="margin-top:8px;word-break:break-all">${esc(s.url)}</div><div class="tools-list">${(s.tools || []).map((t) => `<label class="tl"><input type="checkbox" data-mt="${esc(t.name)}" ${(s.off || []).includes(t.name) ? '' : 'checked'}><div class="grow"><code>${esc(t.name)}</code><div class="t2 wrap">${esc((t.description || '').slice(0, 100))}</div></div></label>`).join('') || '<div class="t2">No tools loaded.</div>'}</div>`
          + `<div class="btns"><button class="btn" data-act="mcp-reconnect">${icon('refresh', 15)}Reconnect</button><button class="btn bad" data-act="mcp-del">Remove</button></div>` : '')
        + '</div>';
    }).join('') : '<div class="note">No MCP servers yet. Add a remote server and its tools become available to every model that supports tool calling.</div>')
    + '<div class="note">Works with remote MCP servers over Streamable HTTP. For local stdio servers, expose them over HTTP with a bridge such as supergateway or mcp-proxy, then add the URL here. Tool calling runs on OpenAI-compatible providers (Gemini, Grok, NVIDIA, OpenAI, OpenRouter and others).</div>';
}

export function mcpModal(prefill) {
  const b = h(`<div><label class="lbl">Name</label><input class="inp" id="mName" placeholder="GitHub" value="${esc(prefill?.name || '')}"><label class="lbl">Server URL</label><input class="inp" id="mUrl" placeholder="https://example.com/mcp" spellcheck="false" value="${esc(prefill?.url || '')}"><label class="lbl">Headers, one per line (optional)</label><textarea class="inp" id="mHead" placeholder="Authorization: Bearer your-token" spellcheck="false"></textarea><label class="chk"><span class="sw"><input type="checkbox" id="mProxy"><i></i></span>Route through proxy (if the server blocks browsers)</label><div class="btns"><button class="btn pri" id="mGo">Connect</button></div><div class="status" id="mSt"></div></div>`);
  const m = openModal('Add MCP server', b);
  $('#mGo', b).onclick = async () => {
    const name = $('#mName', b).value.trim();
    const url = $('#mUrl', b).value.trim();
    if (!name || !/^https?:\/\//.test(url)) {
      toast('Enter a name and a full URL');
      return;
    }
    const srv = { id: uid(), name, url, headers: parseHeaders($('#mHead', b).value), useProxy: $('#mProxy', b).checked, on: true, off: [], tools: [] };
    const st = $('#mSt', b);
    st.className = 'status';
    st.textContent = 'Connecting...';
    try {
      await mcpConnect(srv);
      state.mcp.push(srv);
      ui.openMcp = srv.id;
      save();
      renderTools();
      m.close();
      toast(`${name}: ${srv.tools.length} tools ready`);
    } catch (e) {
      st.className = 'status bad';
      st.textContent = friendlyError(e, { name: 'the MCP server' });
    }
  };
}

export function renderSkills() {
  $('#pane-skills').innerHTML = `<div class="row" style="gap:8px"><button class="btn pri grow" data-act="skill-new">${icon('plus', 15)}New skill</button><button class="btn grow" data-act="skill-import">${icon('up', 15)}Import SKILL.md</button></div>
  <div class="note">Skills are reusable instructions. Switch on the ones you want and they guide every reply. Skills use the same SKILL.md format as Claude skills, so you can import and export them.</div>`
    + state.skills.map((k) => `<div class="card" data-kid="${k.id}"><div class="row"><span class="fico">${icon('spark', 17)}</span><div class="grow"><div class="t1">${esc(k.name)}</div><div class="t2 wrap">${esc(k.description || '')}</div></div><label class="sw"><input type="checkbox" data-kon ${k.on ? 'checked' : ''}><i></i></label></div><div class="btns" style="margin-top:8px"><button class="btn" data-act="skill-edit" style="padding:6px 12px">${icon('edit', 14)}Edit</button><button class="btn" data-act="skill-export" style="padding:6px 12px">${icon('down', 14)}Export</button><button class="btn bad" data-act="skill-del" style="padding:6px 12px">${icon('trash', 14)}</button></div></div>`).join('');
}

export function skillModal(k) {
  const b = h(`<div><label class="lbl">Name</label><input class="inp" id="kName" value="${esc(k?.name || '')}" placeholder="Release notes writer"><label class="lbl">When should it be used?</label><input class="inp" id="kDesc" value="${esc(k?.description || '')}" placeholder="Turn commit logs into release notes"><label class="lbl">Instructions</label><textarea class="inp prose" id="kBody" style="min-height:220px" placeholder="Describe exactly how the model should behave...">${esc(k?.body || '')}</textarea><div class="btns"><button class="btn pri" id="kGo">Save skill</button></div></div>`);
  const m = openModal(k ? 'Edit skill' : 'New skill', b);
  $('#kGo', b).onclick = () => {
    const name = $('#kName', b).value.trim();
    const body = $('#kBody', b).value.trim();
    if (!name || !body) {
      toast('Name and instructions are required');
      return;
    }
    if (k) {
      k.name = name;
      k.description = $('#kDesc', b).value.trim();
      k.body = body;
    } else {
      state.skills.unshift({ id: uid(), name, description: $('#kDesc', b).value.trim(), body, on: true });
    }
    save();
    renderSkills();
    m.close();
  };
}

export function renderFiles() {
  const f = state.files;
  $('#pane-files').innerHTML = `<div class="row" style="gap:8px"><button class="btn pri grow" data-act="zip-all" ${f.length ? '' : 'disabled'}>${icon('down', 15)}Download all (.zip)</button>${f.length ? `<button class="btn bad" data-act="files-clear" aria-label="Clear files">${icon('trash', 15)}</button>` : ''}</div>
  <div class="note">Files made by models (with the Create file tool) and code blocks you add from a reply appear here.</div>`
    + (f.length ? f.map((x) => `<div class="card" data-fid="${x.id}"><div class="row"><span class="fico">${icon('file', 17)}</span><div class="grow"><div class="t1">${esc(x.name)}</div><div class="t2">${fmtBytes(x.content.length)}${x.source ? `, from ${esc(x.source.slice(0, 24))}` : ''}</div></div></div><div class="btns" style="margin-top:8px">${/\.(html?|svg)$/i.test(x.name) ? `<button class="btn" data-act="file-prev" style="padding:6px 12px">${icon('eye', 14)}Preview</button>` : ''}<button class="btn" data-act="file-copy" style="padding:6px 12px">${icon('copy', 14)}Copy</button><button class="btn pri" data-act="file-dl" style="padding:6px 12px">${icon('down', 14)}Download</button><button class="btn bad" data-act="file-del" style="padding:6px 12px">${icon('trash', 14)}</button></div></div>`).join('') : '<div class="note" style="text-align:center;padding:24px 0">Nothing here yet.</div>');
}

export function renderSettings() {
  const s = state.settings;
  $('#pane-settings').innerHTML = `<div class="sec">Environment</div><div class="scns">${SCENES.map((x) => `<button class="scn ${s.scene === x[0] ? 'on' : ''}" data-scene="${x[0]}" style="background:${x[2]}">${x[1]}</button>`).join('')}</div>
  <div class="sec">Model behaviour</div>
  <label class="lbl">System prompt</label><textarea class="inp prose" data-s="system" placeholder="Optional instructions sent with every chat">${esc(s.system)}</textarea>
  <div class="gridtwo"><div><label class="lbl">Temperature</label><input class="inp" data-s="temp" type="number" min="0" max="2" step="0.1" placeholder="Auto" value="${esc(s.temp)}"></div><div><label class="lbl">Max tokens</label><input class="inp" data-s="maxTokens" type="number" min="0" step="100" placeholder="Auto" value="${esc(s.maxTokens)}"></div></div>
  <label class="lbl">Voice input and read-aloud language</label><select class="sel" data-s="lang">${LANGS.map((l) => `<option value="${l[0]}" ${s.lang === l[0] ? 'selected' : ''}>${l[1]}</option>`).join('')}</select>
  <div class="sec">Agent &amp; Linux VM</div>
  <div class="gridtwo">
    <div><label class="lbl">Permission preset</label><select class="sel" data-s="permPreset"><option value="ask-on-bridge" ${s.permPreset === 'ask-on-bridge' ? 'selected' : ''}>Ask on bridge (default)</option><option value="strict" ${s.permPreset === 'strict' ? 'selected' : ''}>Strict (ask everything)</option><option value="autopilot" ${s.permPreset === 'autopilot' ? 'selected' : ''}>Autopilot (guest auto)</option></select></div>
    <div><label class="lbl">VM RAM (MB)</label><select class="sel" data-s="vmRamMB"><option value="128" ${Number(s.vmRamMB) === 128 ? 'selected' : ''}>128 MB</option><option value="256" ${Number(s.vmRamMB) === 256 ? 'selected' : ''}>256 MB</option><option value="512" ${Number(s.vmRamMB) === 512 ? 'selected' : ''}>512 MB</option></select></div>
  </div>
  <div class="sec">Proxy</div>
  <label class="lbl">Proxy URL</label><input class="inp" data-s="proxy" placeholder="${ui.autoProxy ? 'Using this site\'s built-in /proxy' : 'https://your-worker.workers.dev'}" value="${esc(s.proxy)}" spellcheck="false">
  <label class="lbl">Proxy access token (if you set one)</label><input class="inp" data-s="proxyToken" type="password" value="${esc(s.proxyToken)}" autocomplete="off">
  <div class="btns"><button class="btn" data-act="proxy-test">Test proxy</button></div><div class="status" id="proxySt"></div>
  <div class="sec">Your data</div>
  <div class="btns" style="margin-top:0"><button class="btn" data-act="data-export">${icon('down', 15)}Export</button><button class="btn" data-act="data-export-keys">Export with keys</button><button class="btn" data-act="data-import">${icon('up', 15)}Import</button><button class="btn bad" data-act="data-reset">Reset all</button></div>
  <div class="note">Everything is stored locally in this browser. Exports without keys are safe to share.</div>`;
}

export function bindStudioEvents() {
  setFilesRenderCallback(renderFiles);

  $('#pane-tools').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.bi) {
      state.builtin[t.dataset.bi] = t.checked;
      save();
      return;
    }
    const card = t.closest('[data-mid]');
    const s = card && state.mcp.find((x) => x.id === card.dataset.mid);
    if (!s) return;
    if ('mon' in t.dataset) {
      s.on = t.checked;
      save();
    } else if (t.dataset.mt) {
      s.off = s.off || [];
      const i = s.off.indexOf(t.dataset.mt);
      if (t.checked && i >= 0) s.off.splice(i, 1);
      if (!t.checked && i < 0) s.off.push(t.dataset.mt);
      save();
    }
  });

  $('#pane-tools').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'mcp-add') { mcpModal(); return; }
    if (a === 'mcp-import') {
      ui.importKind = 'mcp';
      $('#importFile').accept = '.json';
      $('#importFile').click();
      return;
    }
    const card = b.closest('[data-mid]');
    const s = card && state.mcp.find((x) => x.id === card.dataset.mid);
    if (!s) return;
    if (a === 'mcp-open') {
      ui.openMcp = ui.openMcp === s.id ? null : s.id;
      renderTools();
    } else if (a === 'mcp-del') {
      state.mcp = state.mcp.filter((x) => x !== s);
      save();
      renderTools();
    } else if (a === 'mcp-reconnect') {
      toast('Connecting...');
      try {
        await mcpConnect(s);
        toast(`${s.name}: ${s.tools.length} tools`);
      } catch (err) {
        s.error = String(err.message || err);
        toast('Connection failed');
      }
      renderTools();
    }
  });

  $('#pane-skills').addEventListener('change', (e) => {
    if (!('kon' in e.target.dataset)) return;
    const k = state.skills.find((x) => x.id === e.target.closest('[data-kid]').dataset.kid);
    k.on = e.target.checked;
    save();
  });

  $('#pane-skills').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'skill-new') { skillModal(); return; }
    if (a === 'skill-import') {
      ui.importKind = 'skill';
      $('#importFile').accept = '.md,.txt,text/markdown';
      $('#importFile').click();
      return;
    }
    const card = b.closest('[data-kid]');
    const k = card && state.skills.find((x) => x.id === card.dataset.kid);
    if (!k) return;
    if (a === 'skill-edit') skillModal(k);
    else if (a === 'skill-export') download('SKILL.md', skillToMd(k), 'text/markdown');
    else if (a === 'skill-del') {
      state.skills = state.skills.filter((x) => x !== k);
      save();
      renderSkills();
    }
  });

  $('#pane-files').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'zip-all') { download('openplot-files.zip', makeZip(state.files)); return; }
    if (a === 'files-clear') {
      if (confirm('Remove all files from the shelf?')) {
        state.files = [];
        save();
        renderFiles();
      }
      return;
    }
    const card = b.closest('[data-fid]');
    const f = card && state.files.find((x) => x.id === card.dataset.fid);
    if (!f) return;
    if (a === 'file-dl') download(f.name, f.content, f.mime);
    else if (a === 'file-copy') navigator.clipboard.writeText(f.content).then(() => toast('Copied'), () => toast('Copy failed'));
    else if (a === 'file-prev') previewHTML(f.name, f.content);
    else if (a === 'file-del') {
      state.files = state.files.filter((x) => x !== f);
      save();
      renderFiles();
    }
  });

  $('#pane-settings').addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset.s) return;
    state.settings[t.dataset.s] = t.value;
    if (t.dataset.s === 'permPreset') setPermissionPreset(t.value);
    save();
  });

  $('#pane-settings').addEventListener('click', async (e) => {
    const sc = e.target.closest('[data-scene]');
    if (sc) {
      state.settings.scene = sc.dataset.scene;
      save();
      applyScene();
      $$('.scn').forEach((b) => b.classList.toggle('on', b === sc));
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'proxy-test') {
      const st = $('#proxySt');
      st.className = 'status';
      st.textContent = 'Testing...';
      try {
        const r = await net('https://generativelanguage.googleapis.com/v1beta/openai/models', {}, true);
        st.className = 'status ok';
        st.textContent = `Proxy reached the internet (upstream status ${r.status}).`;
      } catch (err) {
        st.className = 'status bad';
        st.textContent = String(err.message || err);
      }
    } else if (a === 'data-export' || a === 'data-export-keys') {
      const withKeys = a === 'data-export-keys';
      const out = JSON.parse(JSON.stringify(state, (k, v) => (k[0] === '_' ? undefined : (k === 'data' && typeof v === 'string' && v.startsWith('data:')) ? '' : v)));
      if (!withKeys) {
        out.providers.forEach((p) => { p.key = ''; });
        out.settings.proxyToken = '';
      }
      download(`openplot-backup${withKeys ? '-with-keys' : ''}.json`, JSON.stringify(out, null, 2), 'application/json');
    } else if (a === 'data-import') {
      ui.importKind = 'data';
      $('#importFile').accept = '.json';
      $('#importFile').click();
    } else if (a === 'data-reset') {
      if (confirm('Delete all chats, keys, skills, files, and VM snapshots from this browser?')) {
        await clearAllSnapshots();
        store.del('openplot.v1');
        location.reload();
      }
    }
  });

  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const text = await f.text();
    try {
      if (ui.importKind === 'skill') {
        const k = parseSkill(text, f.name.replace(/\.\w+$/, ''));
        state.skills.unshift({ id: uid(), ...k, on: true });
        save();
        renderSkills();
        toast('Skill imported');
      } else if (ui.importKind === 'mcp') {
        const j = JSON.parse(text);
        const sv = j.mcpServers || j.servers || j;
        let added = 0;
        let skipped = 0;
        for (const [name, cfg] of Object.entries(sv)) {
          if (cfg && cfg.url) {
            state.mcp.push({ id: uid(), name, url: cfg.url, headers: cfg.headers || {}, useProxy: false, on: true, off: [], tools: [] });
            added++;
          } else {
            skipped++;
          }
        }
        save();
        renderTools();
        toast(`${added} added${skipped ? `, ${skipped} local (stdio) skipped` : ''}. Open each and press Reconnect.`, 4200);
      } else {
        const j = JSON.parse(text);
        if (j.providers) {
          for (const p of j.providers) {
            const mine = prov(p.id);
            if (mine) Object.assign(mine, { ...p, key: p.key || mine.key });
            else state.providers.push(p);
          }
        }
        ['chats', 'skills', 'mcp', 'files'].forEach((k) => {
          if (Array.isArray(j[k])) state[k] = [...j[k], ...state[k].filter((x) => !j[k].some((y) => y.id === x.id))];
        });
        if (j.settings) Object.assign(state.settings, { ...j.settings, proxyToken: j.settings.proxyToken || state.settings.proxyToken });
        if (j.builtin) Object.assign(state.builtin, j.builtin);
        save();
        onDataImported();
        toast('Backup imported');
      }
    } catch (err) {
      toast(`Import failed: ${err.message}`, 4000);
    }
  });
}

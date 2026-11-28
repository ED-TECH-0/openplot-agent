import { state, ui, save } from '../core/state.js';
import { $, esc } from '../core/utils.js';
import { download, mimeFor } from '../core/download.js';
import { addFile, previewHTML } from '../features/files.js';
import { createAgentProvider } from '../providers/adapter.js';
import { getModelCaps } from '../providers/models.js';
import { runAgent } from '../harness/loop.js';
import { Budget } from '../harness/budget.js';
import { Permissions } from '../harness/permissions.js';
import { SUMMARY_PROMPT, estimateTokens } from '../harness/context.js';
import { buildSystemPrompt } from '../harness/prompts.js';
import { SnapshotManager } from '../harness/snapshots.js';
import { createRegistry, registerAgentTools } from '../tools/index.js';
import { discoverVmSkills } from '../tools/skills_vm.js';
import { askApprovalUI, askUserUI } from './approvals.js';
import { toast } from './toast.js';
import { icon } from './icons.js';

let vmHandle = null;
let vmBooting = null;
let permissions = new Permissions();
const snapshots = new SnapshotManager({ workspaceId: 'default' });
let currentTodos = [];

export function getVmStatus() {
  if (vmBooting) return 'booting';
  if (!vmHandle) return 'off';
  return ui.busy ? 'busy' : 'ready';
}

export function getPermissions() {
  return permissions;
}

export function setPermissionPreset(name) {
  state.settings.permPreset = name;
  permissions = Permissions.preset(name);
  save();
}

function loadV86Script() {
  if (typeof globalThis.V86 === 'function') return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vm/libv86.js';
    s.onload = res;
    s.onerror = () => rej(new Error('Failed to load vm/libv86.js'));
    document.head.appendChild(s);
  });
}

export async function ensureVmBooted(onProgress) {
  if (vmHandle) return vmHandle;
  if (vmBooting) return vmBooting;

  vmBooting = (async () => {
    await loadV86Script();
    const { bootVM } = await import('../../vm/boot.js');
    const isMobile = typeof innerWidth === 'number' && innerWidth <= 900;
    const mem = Number(state.settings.vmRamMB) || (isMobile ? 128 : 256);
    const screenEl = $('#vm-screen');
    vmHandle = await bootVM({
      screenContainer: screenEl,
      memoryMB: mem,
      snapshots,
      onProgress: (p) => {
        onProgress?.(p);
        renderVmPane();
      },
    });
    vmBooting = null;
    renderVmPane();
    refreshVmFiles();
    return vmHandle;
  })().catch((e) => {
    vmBooting = null;
    renderVmPane();
    throw e;
  });

  return vmBooting;
}

export async function refreshVmFiles() {
  const listEl = $('#vm-files-list');
  if (!listEl || !vmHandle) return;
  try {
    const r = await vmHandle.vm.exec('find /workspace -maxdepth 2 -not -path "*/.git*" 2>/dev/null | head -n 60', { cwd: '/workspace', timeoutMs: 8000 });
    const paths = r.output.trim().split('\n').filter((p) => p && p !== '/workspace');
    if (!paths.length) {
      listEl.innerHTML = '<div class="note">/workspace is empty.</div>';
      return;
    }
    listEl.innerHTML = paths.map((p) => {
      const name = p.replace(/^\/workspace\//, '');
      return `<div class="card" style="padding:8px 12px"><div class="row"><span class="t2 grow" style="color:var(--text)">${esc(name)}</span><button class="mini" data-vm-dl="${esc(p)}" title="Download">${icon('down', 14)}</button>${/\.(html?|svg)$/i.test(name) ? `<button class="mini" data-vm-prev="${esc(p)}" title="Preview">${icon('eye', 14)}</button>` : ''}</div></div>`;
    }).join('');
  } catch {}
}

export async function undoLastTurn() {
  if (!vmHandle) {
    toast('VM is not running');
    return;
  }
  try {
    await vmHandle.restore('turn-start');
    toast('Restored VM to start of last turn');
    refreshVmFiles();
  } catch (e) {
    toast(`Undo failed: ${e.message}`);
  }
}

export async function clearAllSnapshots() {
  await snapshots.clearAll();
}

export function renderVmPane() {
  const pane = $('#pane-vm');
  if (!pane) return;
  const st = getVmStatus();
  const dotCls = st === 'ready' ? 'ok' : st === 'booting' || st === 'busy' ? 'ok' : '';
  pane.innerHTML = `
    <div class="card">
      <div class="row">
        <span class="dot ${dotCls}"></span>
        <div class="grow"><div class="t1">Alpine Linux VM (v86)</div><div class="t2">Status: ${esc(st)}</div></div>
      </div>
      <div class="btns">
        <button class="btn pri" data-vm-act="boot" ${st === 'booting' || st === 'ready' ? 'disabled' : ''}>Boot VM</button>
        <button class="btn" data-vm-act="snap" ${!vmHandle ? 'disabled' : ''}>Snapshot</button>
        <button class="btn" data-vm-act="undo" ${!vmHandle ? 'disabled' : ''}>Undo turn</button>
        <button class="btn bad" data-vm-act="reset" >Reset image</button>
      </div>
    </div>
    <div class="sec">VGA Terminal (tty1)</div>
    <div id="vm-screen-wrap" class="card" style="padding:8px;overflow:auto;background:#000">
      <div id="vm-screen"><div style="white-space:pre;font:12px/12px monospace;color:#eee"></div><canvas style="display:none"></canvas></div>
    </div>
    <div class="sec">Workspace (/workspace)<span class="spacer"></span><button class="mini" data-vm-act="refresh-files" title="Refresh">${icon('refresh', 14)}</button></div>
    <div id="vm-files-list"><div class="note">${vmHandle ? 'Loading...' : 'Boot the VM to browse /workspace.'}</div></div>
  `;
}

export function bindVmPaneEvents() {
  const pane = $('#pane-vm');
  if (!pane) return;
  pane.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-vm-act]');
    if (b) {
      const a = b.dataset.vmAct;
      if (a === 'boot') {
        try {
          await ensureVmBooted((p) => toast(`${p.stage}: ${p.message}`, 1500));
        } catch (err) {
          toast(`VM boot failed: ${err.message}`, 4000);
        }
      } else if (a === 'snap' && vmHandle) {
        await vmHandle.snapshot('manual');
        toast('Snapshot saved to OPFS');
      } else if (a === 'undo') {
        await undoLastTurn();
      } else if (a === 'reset') {
        await snapshots.clearAll();
        toast('Cleared saved VM snapshots');
      } else if (a === 'refresh-files') {
        await refreshVmFiles();
      }
      return;
    }
    const dl = e.target.closest('[data-vm-dl]');
    if (dl && vmHandle) {
      try {
        const p = dl.dataset.vmDl;
        const u8 = await vmHandle.fs9p.read(p);
        const name = p.split('/').pop() || 'file';
        download(name, new TextDecoder().decode(u8), mimeFor(name));
      } catch (err) {
        toast(`Download failed: ${err.message}`);
      }
      return;
    }
    const pv = e.target.closest('[data-vm-prev]');
    if (pv && vmHandle) {
      try {
        const p = pv.dataset.vmPrev;
        const u8 = await vmHandle.fs9p.read(p);
        previewHTML(p.split('/').pop() || 'preview.html', new TextDecoder().decode(u8));
      } catch (err) {
        toast(`Preview failed: ${err.message}`);
      }
    }
  });
}

export async function runAgentTurn(chat, providerCfg, am, signal, onUpdate) {
  const handle = await ensureVmBooted((p) => {
    am.agentStatus = `${p.stage}: ${p.message}`;
    onUpdate();
  });

  await handle.snapshot('turn-start').catch(() => {});

  let agentsMd = '';
  try {
    const u8 = await handle.fs9p.read('/workspace/AGENTS.md');
    agentsMd = new TextDecoder('utf-8').decode(u8).slice(0, 8192);
  } catch {}

  const vmSkills = await discoverVmSkills(handle.vm, handle.fs9p);
  const provider = createAgentProvider(providerCfg, chat.model, state.settings);
  const caps = getModelCaps(chat.model);

  const registry = createRegistry();
  registerAgentTools(registry, {
    getVm: () => handle.vm,
    getFs9p: () => handle.fs9p,
    setTodo: (todos) => {
      currentTodos = todos;
      am.todos = todos;
      onUpdate();
    },
    addToShelf: (name, content) => addFile(name, content, { replace: true, source: chat.title }),
    findUserFile: (name) => {
      const f = state.files.find((x) => x.name === name);
      if (f) return f;
      for (const m of chat.messages) {
        for (const a of m.attachments || []) {
          if (a.name === name && a.kind === 'text') return { name: a.name, content: a.data };
        }
      }
      return null;
    },
    promptUser: askUserUI,
    getScreenCanvas: () => $('#vm-screen canvas'),
    supportsVision: () => caps.vision,
    getProvider: () => provider,
    getPermissions: () => permissions,
    askApproval: askApprovalUI,
    getAgentsMd: () => agentsMd,
    getMcpServers: () => state.mcp,
  });

  const mode = state.settings.planMode ? 'plan' : 'build';
  const sys = buildSystemPrompt({
    mode,
    userSystem: state.settings.system,
    userSkills: state.skills,
    vmSkills,
    agentsMd,
    nativeTools: provider.nativeTools,
    tools: registry.forMode(mode),
  });

  const loopMessages = [{ role: 'system', content: sys }];
  for (const m of chat.messages) {
    if (m === am) break;
    if (m.role === 'user') loopMessages.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant' && m.content) loopMessages.push({ role: 'assistant', content: m.content });
  }

  const budget = new Budget({ maxSteps: 60, maxMs: 30 * 60 * 1000 });
  const startMs = Date.now();

  const res = await runAgent({
    messages: loopMessages,
    provider,
    registry,
    permissions,
    askApproval: async (req) => {
      let preview = null;
      if (req.tool === 'export_file' && registry.tools.export_file?.preview) {
        preview = await registry.tools.export_file.preview(req.args);
      }
      return askApprovalUI({ ...req, preview });
    },
    budget,
    signal,
    mode,
    windowTokens: caps.window,
    getTodo: () => currentTodos,
    summarize: async (msgs) => {
      const r = await provider.complete({
        messages: [...msgs, { role: 'user', content: SUMMARY_PROMPT }],
        tools: [],
        signal,
      });
      return r.text || '';
    },
    ui: {
      onDelta: (d) => {
        if (d.type === 'text') am.content += d.text;
        else if (d.type === 'reasoning') am.reasoning = (am.reasoning || '') + d.text;
        onUpdate();
      },
      onEvent: (ev) => {
        if (ev.type === 'tool-start') {
          am.tools.push({ id: ev.id, name: ev.name, args: JSON.stringify(ev.args), out: '', ok: true, pending: true });
          onUpdate();
        } else if (ev.type === 'tool-output') {
          const t = am.tools.find((x) => x.id === ev.id);
          if (t) { t.out += ev.text; onUpdate(); }
        } else if (ev.type === 'tool-end') {
          const t = am.tools.find((x) => x.id === ev.id);
          if (t) { t.pending = false; t.ok = ev.ok; t.ms = ev.ms; onUpdate(); }
        } else if (ev.type === 'compacted') {
          toast('Context compacted to stay within model window');
        }
        am.agentMeta = {
          steps: budget.steps,
          maxSteps: budget.maxSteps,
          elapsedSec: Math.round((Date.now() - startMs) / 1000),
          tokens: estimateTokens(loopMessages),
          windowTokens: caps.window,
        };
      },
    },
  });

  if (res.text && !am.content) am.content = res.text;
  await handle.snapshot('turn-end').catch(() => {});
  refreshVmFiles();
  return res;
}

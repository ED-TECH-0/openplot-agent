import { store } from './store.js';
import { uid } from './utils.js';
import { PRESETS } from '../providers/presets.js';

export const SKILL_PRESETS = [
  { name: 'File Maker', description: 'Create real downloadable files for any deliverable.', on: true, body: 'When the user asks for a deliverable such as a web page, script, document, CSV, JSON file or config, call the create_file tool with a sensible filename and the complete content instead of only pasting it in chat. After creating it, give a one or two line summary of what the file contains.' },
  { name: 'Careful Code Reviewer', description: 'Review code for bugs, security issues and clarity.', on: false, body: 'Review the code the user shares. List problems by severity: bug, security, performance, readability. For each, give the exact location, why it matters and a corrected snippet. Finish with the three most valuable changes.' },
  { name: 'Defensive Security Analyst', description: 'Threat modelling, secure code review and hardening.', on: false, body: 'Act as a defensive security analyst. Help with threat modelling, secure design, log analysis, hardening and incident response. Explain risks and mitigations clearly. Do not produce working malware, exploit chains or step-by-step attack instructions against systems the user does not own.' },
  { name: 'Multilingual Assistant', description: 'Answer in the language the user writes in.', on: false, body: 'Always answer in the language the user writes in, for example Tamil, Hindi or English. If they mix languages, mirror the mix. When asked to translate, give the translation first, then a short note on tricky word choices.' },
  { name: 'Prompt Engineer', description: 'Turn rough ideas into precise, reusable prompts.', on: false, body: 'Rewrite the user\'s rough request as a clear prompt with: role, context, task, constraints, output format and two examples. Ask at most one clarifying question and only if the request cannot be improved without it.' },
  { name: 'Sharp Summariser', description: 'Short, faithful summaries of long text or files.', on: false, body: 'Summarise the supplied text faithfully. Start with a two sentence overview, then list the key points, then any decisions, numbers or deadlines. Never add facts that are not in the source.' },
];

export function loadState() {
  let s = {};
  try { s = JSON.parse(store.get('openplot.v1') || '{}'); } catch {}
  const saved = new Map((s.providers || []).map((p) => [p.id, p]));
  const providers = PRESETS.map((p) => {
    const old = saved.get(p.id) || {};
    const merged = { ...p, key: '', useProxy: !!p.proxy, models: [], ...old };
    if (!merged.key && !p.noKey) merged.models = [];
    return merged;
  });
  const custom = (s.providers || []).filter((p) => p.custom);
  return {
    providers: [...providers, ...custom],
    chats: s.chats || [],
    active: s.active || null,
    files: s.files || [],
    skills: s.skills || SKILL_PRESETS.map((k) => ({ ...k, id: uid() })),
    mcp: s.mcp || [],
    builtin: { get_current_time: true, calculate: true, fetch_url: true, create_file: true, ...(s.builtin || {}) },
    settings: {
      scene: 'dusk', system: '', temp: '', maxTokens: '', proxy: '', proxyToken: '', lang: 'en-US',
      lastProvider: '', lastModel: '',
      agentMode: false, planMode: false, permPreset: 'ask-on-bridge',
      vmRamMB: 256, vmNet: false, netAllowlist: 'dl-cdn.alpinelinux.org,pypi.org,files.pythonhosted.org,registry.npmjs.org,github.com,raw.githubusercontent.com',
      ...(s.settings || {}),
    },
  };
}

export const createState = loadState;

export const state = loadState();

export const ui = {
  left: 'chats',
  right: 'tools',
  last: 'chat',
  openProv: null,
  openMcp: null,
  busy: false,
  ctrl: null,
  pending: [],
  autoProxy: false,
  importKind: null,
};

let saveT;
export function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => saveNow(state), 300);
}

export function saveNow(target = state) {
  try {
    target.chats = target.chats.slice(0, 80);
    const snap = JSON.stringify(target, (k, v) => {
      if (k[0] === '_') return undefined;
      if (k === 'data' && typeof v === 'string' && v.startsWith('data:')) return '';
      return v;
    });
    store.set('openplot.v1', snap);
  } catch (e) {
    console.warn('save failed', e);
  }
}

if (typeof addEventListener === 'function') {
  addEventListener('pagehide', () => saveNow(state));
}

export const prov = (id) => state.providers.find((p) => p.id === id);

export function defaultProvider() {
  const s = state.settings;
  return prov(s.lastProvider) || state.providers.find((p) => p.key) || state.providers[0];
}

export function newChatObj() {
  const p = defaultProvider();
  const m = (p.id === state.settings.lastProvider && state.settings.lastModel) || p.models[0] || '';
  return { id: uid(), title: 'New chat', provider: p.id, model: m, ts: Date.now(), messages: [] };
}

export function cur() {
  let c = state.chats.find((x) => x.id === state.active);
  if (!c) {
    c = newChatObj();
    state.chats.unshift(c);
    state.active = c.id;
  }
  return c;
}

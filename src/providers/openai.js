import { state } from '../core/state.js';
import { uid } from '../core/utils.js';
import { net, errText } from '../core/net.js';
import { splitThink } from '../core/markdown.js';
import { sysPrompt } from '../features/skills.js';
import { readSSE } from './sse.js';

export function textOf(m) {
  let t = m.content || '';
  for (const a of m.attachments || []) {
    if (a.kind === 'text') t += `\n\n--- File: ${a.name} ---\n${a.data}\n--- end of ${a.name} ---`;
  }
  return t;
}

function userContentOpenAI(m) {
  const imgs = (m.attachments || []).filter((a) => a.kind === 'image' && a.data);
  const t = textOf(m) || (imgs.length ? 'Describe this image.' : '');
  if (!imgs.length) return t;
  return [{ type: 'text', text: t }, ...imgs.map((a) => ({ type: 'image_url', image_url: { url: a.data } }))];
}

export function historyOpenAI(chat, upto) {
  const out = [];
  const s = sysPrompt();
  if (s) out.push({ role: 'system', content: s });
  for (const m of chat.messages) {
    if (m === upto) break;
    if (m.role === 'user') out.push({ role: 'user', content: userContentOpenAI(m) });
    else if (m.role === 'assistant' && m.content) out.push({ role: 'assistant', content: splitThink(m.content).body || m.content });
  }
  return out;
}

export async function streamOpenAI(p, chat, msgs, toolDefs, am, signal, kick) {
  const body = { model: chat.model, messages: msgs, stream: true };
  const t = parseFloat(state.settings.temp);
  if (!Number.isNaN(t)) body.temperature = t;
  const mt = parseInt(state.settings.maxTokens, 10);
  if (mt > 0) body.max_tokens = mt;
  if (toolDefs.length) body.tools = toolDefs;
  const headers = { 'content-type': 'application/json' };
  if (p.key) headers.authorization = `Bearer ${p.key}`;
  const r = await net(`${p.base.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal }, p.useProxy);
  if (!r.ok) throw new Error(await errText(r));
  const calls = [];
  let text = '';
  if ((r.headers.get('content-type') || '').includes('application/json')) {
    const j = await r.json();
    const msg = j.choices?.[0]?.message || {};
    if (msg.content) {
      text = msg.content;
      am.content += text;
    }
    (msg.tool_calls || []).forEach((tc) => calls.push({ id: tc.id, name: tc.function.name, args: tc.function.arguments || '' }));
    kick();
    return { text, toolCalls: calls };
  }
  await readSSE(r, (data) => {
    if (data.trim() === '[DONE]') return;
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const d = j.choices?.[0]?.delta;
    if (!d) return;
    if (d.content) {
      am.content += d.content;
      text += d.content;
      kick();
    }
    const rs = d.reasoning_content || d.reasoning;
    if (rs) {
      am.reasoning = (am.reasoning || '') + rs;
      kick();
    }
    for (const tc of d.tool_calls || []) {
      let idx = tc.index ?? 0;
      let c = calls[idx];
      if (c && tc.function?.name && c.name && (!tc.id || tc.id !== c.id)) {
        idx = calls.length;
        c = undefined;
      }
      if (!c) c = calls[idx] = { id: tc.id || `call_${uid()}`, name: '', args: '' };
      if (tc.id && !c.id) c.id = tc.id;
      if (tc.function?.name) c.name += tc.function.name;
      if (tc.function?.arguments) c.args += typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments);
    }
  });
  return { text, toolCalls: calls.filter(Boolean) };
}

export function friendlyError(e, p) {
  const m = String(e.message || e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
    return `Could not reach ${p.name}. The browser blocked the request (CORS) or you are offline. Turn on "Route through proxy" for this provider in Providers and set a Proxy URL in Settings, or host OpenPlot with server.js.`;
  }
  if (/^401|^403/.test(m)) return `${m}\nCheck that the API key for ${p.name} is correct and has access to this model.`;
  if (/^404/.test(m)) return `${m}\nThe model name or base URL may be wrong. Use "Fetch models" in Providers to see valid names.`;
  return m;
}

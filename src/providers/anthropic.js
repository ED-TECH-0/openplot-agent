import { state } from '../core/state.js';
import { net, errText } from '../core/net.js';
import { splitThink } from '../core/markdown.js';
import { sysPrompt } from '../features/skills.js';
import { textOf } from './openai.js';
import { readSSE } from './sse.js';

export function historyAnthropic(chat, upto) {
  const out = [];
  for (const m of chat.messages) {
    if (m === upto) break;
    if (m.role === 'user') {
      const blocks = [];
      for (const a of m.attachments || []) {
        if (a.kind === 'image' && a.data) {
          const mt = /^data:([^;]+);base64,(.*)$/.exec(a.data);
          if (mt) blocks.push({ type: 'image', source: { type: 'base64', media_type: mt[1], data: mt[2] } });
        }
      }
      blocks.push({ type: 'text', text: textOf(m) || 'Describe this image.' });
      out.push({ role: 'user', content: blocks });
    } else if (m.role === 'assistant' && m.content) {
      out.push({ role: 'assistant', content: splitThink(m.content).body || m.content });
    }
  }
  return out;
}

export async function streamAnthropic(p, chat, am, signal, kick) {
  const body = {
    model: chat.model,
    max_tokens: parseInt(state.settings.maxTokens, 10) || 4096,
    stream: true,
    messages: historyAnthropic(chat, am),
  };
  const s = sysPrompt();
  if (s) body.system = s;
  const t = parseFloat(state.settings.temp);
  if (!Number.isNaN(t)) body.temperature = Math.min(1, t);
  const headers = {
    'content-type': 'application/json',
    'x-api-key': p.key,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  const r = await net(`${p.base.replace(/\/+$/, '')}/messages`, { method: 'POST', headers, body: JSON.stringify(body), signal }, p.useProxy);
  if (!r.ok) throw new Error(await errText(r));
  await readSSE(r, (data) => {
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.type === 'error') throw new Error(j.error?.message || 'Anthropic error');
    if (j.type === 'content_block_delta') {
      if (j.delta.type === 'text_delta') {
        am.content += j.delta.text;
        kick();
      } else if (j.delta.type === 'thinking_delta') {
        am.reasoning = (am.reasoning || '') + j.delta.thinking;
        kick();
      }
    }
  });
  return { text: '', toolCalls: [] };
}

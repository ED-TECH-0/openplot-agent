// adapter.js - unified OpenAI-compatible & Anthropic adapters for the agent loop (spec sections 8 & 13.4).
import { net, errText } from '../core/net.js';
import { uid } from '../core/utils.js';
import { readSSE } from './sse.js';
import { getModelCaps } from './models.js';

function cleanSchemaForWire(s) {
  if (Array.isArray(s)) return s.map(cleanSchemaForWire);
  if (s && typeof s === 'object') {
    const o = {};
    for (const k of Object.keys(s)) {
      if (k === '$schema' || k === 'additionalProperties' || k === '$id') continue;
      o[k] = cleanSchemaForWire(s[k]);
    }
    return o;
  }
  return s;
}

export function toOpenAIMessages(messages, { nativeTools = true } = {}) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') {
      out.push({ role: 'system', content: m.content });
    } else if (m.role === 'user') {
      if (Array.isArray(m.content)) {
        out.push({
          role: 'user',
          content: m.content.map((p) => (
            p.type === 'image' ? { type: 'image_url', image_url: { url: p.dataUrl } } : { type: 'text', text: p.text }
          )),
        });
      } else {
        out.push({ role: 'user', content: String(m.content || '') });
      }
    } else if (m.role === 'assistant') {
      if (nativeTools && m.toolCalls?.length) {
        out.push({
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments || '{}' },
          })),
        });
      } else {
        out.push({ role: 'assistant', content: m.content || '' });
      }
    } else if (m.role === 'tool') {
      if (nativeTools) {
        out.push({ role: 'tool', tool_call_id: m.toolCallId, content: String(m.content || '') });
      } else {
        out.push({
          role: 'user',
          content: `<tool_response name="${m.name}" ok="${m.ok}">\n${m.content || ''}\n</tool_response>`,
        });
      }
    }
  }
  return out;
}

export function toAnthropicMessages(messages) {
  const systemParts = [];
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push(m.content);
      continue;
    }
    if (m.role === 'user') {
      if (Array.isArray(m.content)) {
        const blocks = m.content.map((p) => {
          if (p.type === 'image') {
            const mt = /^data:([^;]+);base64,(.*)$/.exec(p.dataUrl || '');
            if (mt) return { type: 'image', source: { type: 'base64', media_type: mt[1], data: mt[2] } };
          }
          return { type: 'text', text: p.text || '' };
        });
        out.push({ role: 'user', content: blocks });
      } else {
        out.push({ role: 'user', content: String(m.content || '') });
      }
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) {
        let input = {};
        try { input = JSON.parse(tc.arguments || '{}'); } catch {}
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input });
      }
      out.push({ role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '' }] });
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: String(m.content || ''), is_error: !m.ok };
      const prev = out[out.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content) && prev.content[0]?.type === 'tool_result') {
        prev.content.push(block);
      } else {
        out.push({ role: 'user', content: [block] });
      }
    }
  }
  return { system: systemParts.join('\n\n'), messages: out };
}

async function fetchWithRetry(url, init, useProxy, signal) {
  const delays = [1000, 2000, 4000];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const r = await net(url, { ...init, signal }, useProxy);
    if (r.ok) return r;
    if ((r.status === 429 || r.status >= 500) && attempt < delays.length) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, delays[attempt]);
        signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')); }, { once: true });
      });
      continue;
    }
    throw new Error(await errText(r));
  }
}

export function parseOpenAISSELine(data, state, onDelta) {
  if (data.trim() === '[DONE]') return;
  let j;
  try { j = JSON.parse(data); } catch { return; }
  if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
  if (j.usage) state.usage = j.usage;
  const d = j.choices?.[0]?.delta;
  if (!d) return;
  if (d.content) {
    state.text += d.content;
    onDelta?.({ type: 'text', text: d.content });
  }
  const rs = d.reasoning_content || d.reasoning;
  if (rs) {
    state.reasoning += rs;
    onDelta?.({ type: 'reasoning', text: rs });
  }
  for (const tc of d.tool_calls || []) {
    let idx = tc.index ?? 0;
    let c = state.calls[idx];
    // Gemini quirk: parallel tool-call deltas may arrive at index 0 with no id or a new name
    if (c && tc.function?.name && c.name && (!tc.id || tc.id !== c.id)) {
      idx = state.calls.length;
      c = undefined;
    }
    if (!c) c = state.calls[idx] = { id: tc.id || `call_${uid()}`, name: '', arguments: '' };
    if (tc.id && !c.id) c.id = tc.id;
    if (tc.function?.name) c.name += tc.function.name;
    if (tc.function?.arguments) {
      c.arguments += typeof tc.function.arguments === 'string'
        ? tc.function.arguments
        : JSON.stringify(tc.function.arguments);
    }
  }
}

export function createAgentProvider(p, model, settings = {}) {
  const caps = getModelCaps(model);
  const nativeTools = caps.nativeTools;

  return {
    nativeTools,
    caps,
    async complete({ messages, tools, signal, onDelta }) {
      const temp = parseFloat(settings.temp);
      const maxTok = parseInt(settings.maxTokens, 10);

      if (p.kind === 'anthropic') {
        const { system, messages: anthMsgs } = toAnthropicMessages(messages);
        const body = {
          model,
          max_tokens: maxTok > 0 ? maxTok : 4096,
          stream: true,
          messages: anthMsgs,
        };
        if (system) body.system = system;
        if (!Number.isNaN(temp)) body.temperature = Math.min(1, temp);
        if (tools?.length) {
          body.tools = tools.map((t) => ({
            name: t.function.name,
            description: t.function.description,
            input_schema: cleanSchemaForWire(t.function.parameters),
          }));
        }
        const headers = {
          'content-type': 'application/json',
          'x-api-key': p.key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        };
        const r = await fetchWithRetry(`${p.base.replace(/\/+$/, '')}/messages`, { method: 'POST', headers, body: JSON.stringify(body) }, p.useProxy, signal);
        let text = '';
        let reasoning = '';
        const blocks = new Map();
        await readSSE(r, (data) => {
          let j;
          try { j = JSON.parse(data); } catch { return; }
          if (j.type === 'error') throw new Error(j.error?.message || 'Anthropic error');
          if (j.type === 'content_block_start' && j.content_block?.type === 'tool_use') {
            blocks.set(j.index, { id: j.content_block.id, name: j.content_block.name, arguments: '' });
          } else if (j.type === 'content_block_delta') {
            if (j.delta.type === 'text_delta') {
              text += j.delta.text;
              onDelta?.({ type: 'text', text: j.delta.text });
            } else if (j.delta.type === 'thinking_delta') {
              reasoning += j.delta.thinking;
              onDelta?.({ type: 'reasoning', text: j.delta.thinking });
            } else if (j.delta.type === 'input_json_delta') {
              const b = blocks.get(j.index);
              if (b) b.arguments += j.delta.partial_json || '';
            }
          }
        });
        const toolCalls = Array.from(blocks.values()).map((b) => ({
          id: b.id,
          name: b.name,
          arguments: b.arguments || '{}',
        }));
        return { text, reasoning, toolCalls };
      }

      // OpenAI-compatible
      const wireMsgs = toOpenAIMessages(messages, { nativeTools });
      const body = { model, messages: wireMsgs, stream: true };
      if (!Number.isNaN(temp)) body.temperature = temp;
      if (maxTok > 0) body.max_tokens = maxTok;
      if (nativeTools && tools?.length) {
        body.tools = tools.map((t) => ({
          type: 'function',
          function: {
            name: t.function.name,
            description: t.function.description,
            parameters: cleanSchemaForWire(t.function.parameters),
          },
        }));
      }
      const headers = { 'content-type': 'application/json' };
      if (p.key) headers.authorization = `Bearer ${p.key}`;
      const r = await fetchWithRetry(`${p.base.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) }, p.useProxy, signal);

      if ((r.headers.get('content-type') || '').includes('application/json')) {
        const j = await r.json();
        const msg = j.choices?.[0]?.message || {};
        const text = msg.content || '';
        if (text) onDelta?.({ type: 'text', text });
        const toolCalls = (msg.tool_calls || []).map((tc) => ({
          id: tc.id || `call_${uid()}`,
          name: tc.function.name,
          arguments: tc.function.arguments || '{}',
        }));
        return { text, reasoning: msg.reasoning_content || msg.reasoning || '', toolCalls, usage: j.usage };
      }

      const st = { text: '', reasoning: '', calls: [], usage: null };
      await readSSE(r, (data) => parseOpenAISSELine(data, st, onDelta));
      return { text: st.text, reasoning: st.reasoning, toolCalls: st.calls.filter(Boolean), usage: st.usage };
    },
  };
}

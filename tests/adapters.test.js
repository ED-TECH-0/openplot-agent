import test from 'node:test';
import assert from 'node:assert/strict';
import { getModelCaps } from '../src/providers/models.js';
import { toOpenAIMessages, toAnthropicMessages, parseOpenAISSELine } from '../src/providers/adapter.js';

test('getModelCaps returns expected windows and capabilities', () => {
  const gem = getModelCaps('gemini-2.5-flash');
  assert.equal(gem.window, 1000000);
  assert.equal(gem.nativeTools, true);
  assert.equal(gem.vision, true);

  const r1 = getModelCaps('deepseek-ai/deepseek-r1');
  assert.equal(r1.nativeTools, false);
  assert.equal(r1.reasoning, true);

  const unk = getModelCaps('some-unknown-model');
  assert.equal(unk.window, 32000);
  assert.equal(unk.nativeTools, true);
});

test('toOpenAIMessages converts native and text-fallback tool messages', () => {
  const msgs = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'ls', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'c1', name: 'ls', ok: true, content: 'a.txt' },
  ];
  const nat = toOpenAIMessages(msgs, { nativeTools: true });
  assert.equal(nat[2].tool_calls[0].id, 'c1');
  assert.equal(nat[3].role, 'tool');

  const fb = toOpenAIMessages(msgs, { nativeTools: false });
  assert.equal(fb[3].role, 'user');
  assert.match(fb[3].content, /<tool_response name="ls" ok="true">/);
});

test('toAnthropicMessages converts tool_use and tool_result blocks', () => {
  const msgs = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'check' },
    { role: 'assistant', content: 'ok', toolCalls: [{ id: 't1', name: 'read_file', arguments: '{"path":"a.txt"}' }] },
    { role: 'tool', toolCallId: 't1', name: 'read_file', ok: true, content: 'hello' },
  ];
  const res = toAnthropicMessages(msgs);
  assert.equal(res.system, 'sys');
  assert.equal(res.messages[1].content[1].type, 'tool_use');
  assert.equal(res.messages[1].content[1].input.path, 'a.txt');
  assert.equal(res.messages[2].content[0].type, 'tool_result');
  assert.equal(res.messages[2].content[0].tool_use_id, 't1');
});

test('parseOpenAISSELine handles Gemini index-0-no-id parallel tool call deltas', () => {
  const st = { text: '', reasoning: '', calls: [], usage: null };
  parseOpenAISSELine(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'read_file', arguments: '{"path":"a"}' } }] } }] }), st);
  parseOpenAISSELine(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'ls', arguments: '{}' } }] } }] }), st);
  assert.equal(st.calls.length, 2);
  assert.equal(st.calls[0].name, 'read_file');
  assert.equal(st.calls[1].name, 'ls');
  assert.ok(st.calls[0].id && st.calls[1].id && st.calls[0].id !== st.calls[1].id);
});

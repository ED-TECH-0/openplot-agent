// loop.js - provider-neutral agent loop (spec section 8). Pure JS, fully testable with a fake provider.
import { Budget, BudgetError } from './budget.js';
import { maybeCompact } from './context.js';
import { PLAN_BASH } from './permissions.js';
import { detectLoop, parseHermesToolCalls } from './vm-driver.js';

export const READ_ONLY = new Set(['read_file', 'grep', 'glob', 'ls', 'web_fetch']);
export const PLAN_TOOLS = new Set(['read_file', 'grep', 'glob', 'ls', 'todo_write', 'web_fetch', 'ask_user', 'task', 'bash']);
export const MAX_RESULT = 24000;

export function capResult(s, head = 16000, tail = 8000) {
  s = String(s);
  if (s.length <= MAX_RESULT) return s;
  return `${s.slice(0, head)}\n[... ${s.length - head - tail} characters omitted ...]\n${s.slice(-tail)}`;
}

/** Minimal JSON-schema check: required fields and primitive types. Returns an error string or null. */
export function validateArgs(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'Arguments must be a JSON object.';
  for (const k of schema.required || []) if (args[k] === undefined) return `Missing required field "${k}".`;
  for (const [k, p] of Object.entries(schema.properties || {})) {
    if (args[k] === undefined || !p.type) continue;
    const t = Array.isArray(args[k]) ? 'array' : typeof args[k];
    const ok = p.type === 'integer' ? Number.isInteger(args[k]) : p.type === t;
    if (!ok) return `Field "${k}" must be ${p.type}, got ${t}.`;
    if (p.enum && !p.enum.includes(args[k])) return `Field "${k}" must be one of ${p.enum.join(', ')}.`;
  }
  return null;
}

/**
 * registry: { tools: {name: {schema, run(args, ctx) -> string | {ok,text}}}, forMode(mode) -> definitions }
 * provider: { nativeTools: bool, complete({messages, tools, signal, onDelta}) -> {text, toolCalls:[{id,name,arguments}], reasoning?} }
 * askApproval(request) -> Promise<{allow:boolean, always?:boolean, message?:string}>
 */
export async function runAgent({ messages, provider, registry, permissions, askApproval, budget = new Budget(), signal, mode = 'build', ui = {}, windowTokens = 32000, summarize, getTodo }) {
  const history = [];
  let invalidStreak = 0, untrusted = false, finalText = '', stopReason = 'done';
  ui.onEvent?.({ type: 'start' });
  try {
    for (;;) {
      budget.assertAlive(signal);
      const compacted = await maybeCompact(messages, { windowTokens, summarize, todo: getTodo?.() });
      if (compacted.compacted) ui.onEvent?.({ type: 'compacted' });
      messages.splice(0, messages.length, ...compacted.messages);

      const tools = registry.forMode(mode);
      const res = await provider.complete({ messages, tools, signal, onDelta: ui.onDelta });
      let calls = res.toolCalls || [];
      if (!calls.length && !provider.nativeTools) calls = parseHermesToolCalls(res.text || '').calls.map((c, i) => ({ id: `t${Date.now()}_${i}`, ...c }));
      messages.push({ role: 'assistant', content: res.text || '', toolCalls: calls.length ? calls : undefined, reasoning: res.reasoning });
      if (!calls.length) { finalText = res.text || ''; break; }

      const results = await executeBatch(calls, { registry, permissions, askApproval, mode, signal, ui, untrusted: () => untrusted });
      for (const r of results) {
        if (r.untrusted) untrusted = true;
        messages.push({ role: 'tool', toolCallId: r.id, name: r.name, ok: r.ok, content: capResult(r.text) });
        history.push({ name: r.name, args: r.args });
        invalidStreak = r.invalid ? invalidStreak + 1 : 0;
      }
      if (invalidStreak >= 3) { messages.push({ role: 'user', content: 'Your last three tool calls were invalid. Re-read the tool list and its schemas, then try again.' }); invalidStreak = 0; }
      if (detectLoop(history)) messages.push({ role: 'user', content: 'You repeated the same action three times. Change approach, or explain what is blocking you.' });
      budget.step();
    }
  } catch (e) {
    if (e instanceof BudgetError) { stopReason = e.code; finalText = e.message; }
    else throw e;
  }
  ui.onEvent?.({ type: 'end', stopReason });
  return { stopReason, text: finalText, steps: budget.steps };
}

async function executeBatch(calls, ctx) {
  const out = new Array(calls.length);
  const runOne = async (c, i) => { out[i] = await executeOne(c, ctx); };
  let i = 0;
  while (i < calls.length) {          // consecutive read-only calls run in parallel, everything else in order
    if (READ_ONLY.has(calls[i].name)) {
      let j = i; while (j < calls.length && READ_ONLY.has(calls[j].name)) j++;
      await Promise.all(calls.slice(i, j).map((c, k) => runOne(c, i + k)));
      i = j;
    } else { await runOne(calls[i], i); i++; }
  }
  return out;
}

async function executeOne(call, { registry, permissions, askApproval, mode, signal, ui, untrusted }) {
  const base = { id: call.id, name: call.name, args: call.arguments };
  const fail = (text, extra = {}) => ({ ...base, ok: false, text, ...extra });
  const tool = registry.tools[call.name];
  if (!tool) return fail(`Unknown tool "${call.name}". Available: ${Object.keys(registry.tools).join(', ')}`, { invalid: true });
  let args;
  try { args = call.arguments && String(call.arguments).trim() ? JSON.parse(call.arguments) : {}; }
  catch (e) { return fail(`Arguments are not valid JSON: ${e.message}`, { invalid: true }); }
  const bad = validateArgs(tool.schema, args);
  if (bad) return fail(`Invalid arguments for ${call.name}: ${bad}`, { invalid: true });
  if (mode === 'plan' && (!PLAN_TOOLS.has(call.name) || (call.name === 'bash' && !PLAN_BASH.test(args.command || ''))))
    return fail(`PLAN mode is read-only. "${call.name}" is not allowed; investigate with read-only tools and present a plan.`);

  const verdict = permissions.evaluate(call.name, args, { untrustedRead: untrusted() });
  if (verdict.action === 'deny') return fail(`Denied by rule. ${verdict.reason}`.trim());
  if (verdict.action === 'ask') {
    const a = await askApproval({ tool: call.name, args, reason: verdict.reason });
    if (!a.allow) return fail(`The user denied this action.${a.message ? ' ' + a.message : ''}`);
    if (a.always) permissions.remember(call.name, args);
  }
  ui.onEvent?.({ type: 'tool-start', id: call.id, name: call.name, args });
  const t0 = Date.now();
  try {
    const r = await tool.run(args, { signal, onOutput: (s) => ui.onEvent?.({ type: 'tool-output', id: call.id, text: s }) });
    const res = typeof r === 'string' ? { ok: true, text: r } : r;
    ui.onEvent?.({ type: 'tool-end', id: call.id, ok: res.ok, ms: Date.now() - t0 });
    return { ...base, ok: res.ok, text: res.text, untrusted: !!tool.untrusted };
  } catch (e) {
    ui.onEvent?.({ type: 'tool-end', id: call.id, ok: false, ms: Date.now() - t0 });
    return fail(`Tool error: ${e.message}`);
  }
}

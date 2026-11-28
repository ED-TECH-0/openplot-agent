// context.js - token estimate, pruning and compaction (spec section 10).
export const estimateTokens = (msgs) => msgs.reduce((n, m) => {
  const c = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
  const tc = m.toolCalls ? JSON.stringify(m.toolCalls) : '';
  return n + Math.ceil((c.length + tc.length) / 4) + 4;
}, 0);

/** Replace all but the last `keepLast` tool results with stubs. Returns a new array. */
export function pruneToolResults(msgs, keepLast = 6) {
  const idx = msgs.map((m, i) => (m.role === 'tool' ? i : -1)).filter((i) => i >= 0);
  const drop = new Set(idx.slice(0, Math.max(0, idx.length - keepLast)));
  return msgs.map((m, i) => (drop.has(i) && !m.pruned
    ? { ...m, pruned: true, content: `[${m.name} output removed: ${m.content.length} characters, ${m.ok ? 'ok' : 'failed'}]` } : m));
}

export const SUMMARY_PROMPT = 'Summarise the conversation so far for yourself so work can continue. Use these headings: Goal, Decisions, Files changed, Commands that worked or failed, Open problems, Next step. Be specific (paths, exact errors). Do not invent anything.';

/**
 * Prune at pruneAt of the window, compact at compactAt. `summarize(msgs)` returns a string.
 * Keeps: system message(s), the first user message, a summary, the last `keepTail` messages, and the latest todo list.
 */
export async function maybeCompact(msgs, { windowTokens = 32000, pruneAt = 0.4, compactAt = 0.6, keepTail = 4, todo = null, summarize } = {}) {
  let out = msgs;
  if (estimateTokens(out) > windowTokens * pruneAt) out = pruneToolResults(out);
  if (estimateTokens(out) <= windowTokens * compactAt || !summarize) return { messages: out, compacted: false };
  const system = out.filter((m) => m.role === 'system');
  const rest = out.filter((m) => m.role !== 'system');
  const firstUser = rest.find((m) => m.role === 'user');
  let tail = rest.slice(-keepTail);
  while (tail.length && tail[0].role === 'tool') tail = rest.slice(rest.length - tail.length - 1); // never start the tail on an orphan tool result
  const middle = rest.slice(0, rest.length - tail.length);
  const summary = await summarize(middle);
  const keep = [...system, ...(firstUser && !tail.includes(firstUser) ? [firstUser] : []),
    { role: 'user', content: `[Summary of earlier work]\n${summary}${todo ? `\n\n[Current todo list]\n${JSON.stringify(todo)}` : ''}` }, ...tail];
  return { messages: keep, compacted: true };
}

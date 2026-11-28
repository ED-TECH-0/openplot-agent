// permissions.js - first-match-wins rules engine (spec section 11).
// A rule: { tool: 'bash' | 'mcp:*' | '*', match?: regex source tested against the "subject", action: allow|ask|deny, reason?, remember?: 'tool'|'host' }
export const PRESETS = {
  strict: [
    { tool: 'read_file', action: 'allow' }, { tool: 'grep', action: 'allow' }, { tool: 'glob', action: 'allow' },
    { tool: 'ls', action: 'allow' }, { tool: 'todo_write', action: 'allow' }, { tool: '*', action: 'ask' },
  ],
  'ask-on-bridge': [
    { tool: 'bash', match: '^\\s*(ls|cat|head|tail|wc|grep|rg|find|stat|pwd|echo|git (status|log|diff))\\b[^;&|`$<>]*$', action: 'allow' },
    { tool: 'bash', match: '\\brm\\s+-[a-z]*r[a-z]*f?[a-z]*\\s+(/|/workspace/?)\\s*($|[;&|])', action: 'ask', reason: 'Deletes the whole workspace or root' },
    { tool: 'read_file', action: 'allow' }, { tool: 'grep', action: 'allow' }, { tool: 'glob', action: 'allow' },
    { tool: 'ls', action: 'allow' }, { tool: 'todo_write', action: 'allow' },
    { tool: 'bash', action: 'allow' },
    { tool: 'write_file', match: '^/workspace/', action: 'allow' }, { tool: 'edit_file', match: '^/workspace/', action: 'allow' },
    { tool: 'write_file', action: 'ask' }, { tool: 'edit_file', action: 'ask' },
    { tool: 'export_file', action: 'ask' }, { tool: 'import_file', action: 'ask' },
    { tool: 'web_fetch', action: 'ask', remember: 'host' },
    { tool: 'mcp:*', action: 'ask', remember: 'tool' },
    { tool: 'task', action: 'allow' }, { tool: 'ask_user', action: 'allow' },
    { tool: '*', action: 'ask' },
  ],
};
PRESETS.autopilot = [
  { tool: 'export_file', action: 'ask' }, { tool: 'import_file', action: 'ask' },
  { tool: 'skill_manage', action: 'ask' },
  { tool: 'web_fetch', action: 'ask', remember: 'host' }, { tool: 'mcp:*', action: 'ask', remember: 'tool' },
  { tool: 'bash', match: '\\brm\\s+-[a-z]*r[a-z]*f?[a-z]*\\s+(/|/workspace/?)\\s*($|[;&|])', action: 'ask', reason: 'Deletes the whole workspace or root' },
  { tool: '*', action: 'allow' },
];

/** The text a rule's `match` is tested against. */
export function subjectOf(tool, args = {}) {
  switch (tool) {
    case 'bash': return String(args.command ?? '');
    case 'read_file': case 'write_file': case 'edit_file': case 'export_file': return String(args.path ?? '');
    case 'web_fetch': return String(args.url ?? '');
    case 'import_file': return String(args.name ?? '');
    default: return JSON.stringify(args);
  }
}
const toolMatches = (pat, tool) => pat === '*' || pat === tool || (pat === 'mcp:*' && tool.includes('__'));

export class Permissions {
  constructor(rules = PRESETS['ask-on-bridge']) { this.rules = rules; this.remembered = new Set(); }
  static preset(name) { return new Permissions(PRESETS[name]); }

  /** Returns { action: 'allow'|'ask'|'deny', rule, reason }. `untrustedRead` forces bridge tools to ask. */
  evaluate(tool, args = {}, { untrustedRead = false } = {}) {
    const subject = subjectOf(tool, args);
    const key = this._rememberKey(tool, args);
    if (key && this.remembered.has(key)) return { action: 'allow', rule: 'remembered', reason: 'Allowed earlier' };
    for (const rule of this.rules) {
      if (!toolMatches(rule.tool, tool)) continue;
      if (rule.match && !new RegExp(rule.match).test(subject)) continue;
      let action = rule.action;
      const bridge = ['export_file', 'import_file', 'web_fetch'].includes(tool) || tool.includes('__');
      if (untrustedRead && bridge && action === 'allow') action = 'ask';
      return { action, rule, reason: rule.reason || '' };
    }
    return { action: 'ask', rule: null, reason: 'No rule matched' };
  }

  remember(tool, args) { const k = this._rememberKey(tool, args); if (k) this.remembered.add(k); }

  _rememberKey(tool, args) {
    const rule = this.rules.find((r) => toolMatches(r.tool, tool) && r.remember);
    if (!rule) return null;
    if (rule.remember === 'host') { try { return `${tool}:${new URL(args.url).hostname}`; } catch { return null; } }
    return `tool:${tool}`;
  }
}

/** Read-only bash allowlist for plan mode. */
export const PLAN_BASH = /^\s*(ls|cat|head|tail|wc|grep|rg|find|stat|file|du|df|uname|env|echo|pwd|git (status|log|diff))\b[^;&|`$<>]*$/;

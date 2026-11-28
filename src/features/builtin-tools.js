import { state } from '../core/state.js';
import { fmtBytes, slug } from '../core/utils.js';
import { net } from '../core/net.js';
import { evalExpr } from '../core/calc.js';
import { addFile } from './files.js';
import { mcpCall } from './mcp.js';
import { toast } from '../ui/toast.js';

export function cleanSchema(s) {
  if (Array.isArray(s)) return s.map(cleanSchema);
  if (s && typeof s === 'object') {
    const o = {};
    for (const k of Object.keys(s)) {
      if (k === '$schema' || k === 'additionalProperties' || k === '$id') continue;
      o[k] = cleanSchema(s[k]);
    }
    return o;
  }
  return s;
}

export const BUILTIN = {
  get_current_time: {
    label: 'Current time',
    desc: 'Get the current date, time and timezone of the user.',
    schema: { type: 'object', properties: {} },
    run: async () => {
      const d = new Date();
      return `${d.toString()} (ISO ${d.toISOString()}, timezone ${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
    },
  },
  calculate: {
    label: 'Calculator',
    desc: 'Evaluate a math expression. Supports + - * / % ^ parentheses and functions such as sqrt, sin, cos, log, abs, round, min, max, pi.',
    schema: { type: 'object', properties: { expression: { type: 'string', description: 'The expression, for example (12.5*4)/3' } }, required: ['expression'] },
    run: async (a) => String(evalExpr(a.expression)),
  },
  fetch_url: {
    label: 'Fetch web page',
    desc: 'Download a web page or text file by URL and return its text content (first 8000 characters).',
    schema: { type: 'object', properties: { url: { type: 'string', description: 'Full http or https URL' } }, required: ['url'] },
    run: async (a) => {
      const url = String(a.url || '');
      if (!/^https?:\/\//i.test(url)) throw new Error('URL must start with http or https');
      let r;
      try { r = await net(url, {}, false); } catch { r = await net(url, {}, true); }
      let t = await r.text();
      if (/<html|<body/i.test(t.slice(0, 2000))) {
        t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      }
      return t.trim().slice(0, 8000) || '(empty response)';
    },
  },
  create_file: {
    label: 'Create file',
    desc: 'Create a downloadable file. Provide the filename with extension and the complete text content. Saving the same filename again replaces the earlier version.',
    schema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: 'For example report.md or index.html' },
        content: { type: 'string', description: 'Full file content' },
      },
      required: ['filename', 'content'],
    },
    run: async (a, ctx) => {
      if (!a.filename || typeof a.content !== 'string') throw new Error('filename and content are required');
      const f = addFile(a.filename, a.content, { replace: true, source: ctx.chat.title });
      toast(`File ready: ${f.name}`);
      return { out: `Saved ${f.name} (${fmtBytes(f.content.length)}) to the Files shelf. The user can download it.`, fileId: f.id };
    },
  },
};

export function buildTools() {
  const defs = [];
  const map = {};
  for (const k of Object.keys(BUILTIN)) {
    if (!state.builtin[k]) continue;
    defs.push({ type: 'function', function: { name: k, description: BUILTIN[k].desc, parameters: BUILTIN[k].schema } });
    map[k] = { builtin: k };
  }
  for (const srv of state.mcp) {
    if (!srv.on || !srv.tools) continue;
    for (const t of srv.tools) {
      if ((srv.off || []).includes(t.name)) continue;
      const fname = `${slug(srv.name)}__${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      let sch = cleanSchema(t.inputSchema || {});
      if (!sch.type) sch = { type: 'object', properties: sch.properties || {} };
      defs.push({ type: 'function', function: { name: fname, description: (t.description || t.name).slice(0, 900), parameters: sch } });
      map[fname] = { srv, tool: t.name };
    }
  }
  return { defs, map };
}

export async function runTool(name, argStr, tools, ctx) {
  let args = {};
  try {
    args = argStr && argStr.trim() ? JSON.parse(argStr) : {};
  } catch {
    return { ok: false, out: `Invalid JSON arguments: ${argStr}` };
  }
  const m = tools.map[name];
  if (!m) return { ok: false, out: `Unknown tool ${name}` };
  try {
    if (m.builtin) {
      const r = await BUILTIN[m.builtin].run(args, ctx);
      return typeof r === 'string' ? { ok: true, out: r } : { ok: true, ...r };
    }
    const res = await mcpCall(m.srv, m.tool, args);
    const txt = (res.content || []).map((c) => (
      c.type === 'text' ? c.text : c.type === 'image' ? '[image returned]' : JSON.stringify(c)
    )).join('\n') || JSON.stringify(res);
    return { ok: !res.isError, out: txt.slice(0, 12000) };
  } catch (e) {
    return { ok: false, out: String(e.message || e) };
  }
}

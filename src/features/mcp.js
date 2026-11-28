import { net, errText } from '../core/net.js';
import { save } from '../core/state.js';

function parseSSEText(text, id) {
  let found = null;
  for (const block of text.split(/\r?\n\r?\n/)) {
    const d = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
    if (!d) continue;
    try {
      const j = JSON.parse(d);
      if (j.id === id) found = j;
    } catch {}
  }
  return found;
}

let rpcId = 0;

export async function mcpRpc(srv, method, params, notify) {
  const id = notify ? undefined : ++rpcId;
  const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params };
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(srv.headers || {}),
  };
  if (srv._sid) headers['mcp-session-id'] = srv._sid;
  if (srv._ver) headers['mcp-protocol-version'] = srv._ver;
  const r = await net(srv.url, { method: 'POST', headers, body: JSON.stringify(body) }, srv.useProxy);
  const sid = r.headers.get('mcp-session-id');
  if (sid) srv._sid = sid;
  if (notify) return null;
  if (!r.ok) throw new Error(await errText(r));
  const ct = r.headers.get('content-type') || '';
  const msg = ct.includes('text/event-stream') ? parseSSEText(await r.text(), id) : await r.json();
  if (!msg) throw new Error('No response from MCP server');
  if (msg.error) throw new Error(msg.error.message || JSON.stringify(msg.error));
  return msg.result;
}

export async function mcpConnect(srv) {
  srv._sid = null;
  srv._ver = null;
  srv._ready = false;
  const init = await mcpRpc(srv, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'openplot', version: '1.0.0' },
  });
  srv._ver = init.protocolVersion;
  try { await mcpRpc(srv, 'notifications/initialized', {}, true); } catch {}
  let tools = [];
  let cursor;
  do {
    const r = await mcpRpc(srv, 'tools/list', cursor ? { cursor } : {});
    tools = tools.concat(r.tools || []);
    cursor = r.nextCursor;
  } while (cursor && tools.length < 300);
  srv.tools = tools;
  srv._ready = true;
  srv.error = '';
  save();
  return tools;
}

export async function mcpCall(srv, tool, args) {
  if (!srv._ready) await mcpConnect(srv);
  try {
    return await mcpRpc(srv, 'tools/call', { name: tool, arguments: args });
  } catch {
    srv._ready = false;
    await mcpConnect(srv);
    return await mcpRpc(srv, 'tools/call', { name: tool, arguments: args });
  }
}

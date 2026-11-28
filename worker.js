// OpenPlot proxy for Cloudflare Workers (free plan works).
// Deploy: dash.cloudflare.com > Workers & Pages > Create > Hello World > paste this file > Deploy.
// Then paste the worker URL into OpenPlot > Settings > Proxy URL.
//
// Optional variables (Worker > Settings > Variables):
//   ACCESS_TOKEN   if set, the browser must send it (Settings > Proxy access token)
//   ALLOW_HOSTS    extra comma-separated hosts for MCP servers, or * for any public host

const DEFAULT_HOSTS = [
  'integrate.api.nvidia.com', 'api.x.ai', 'generativelanguage.googleapis.com',
  'api.openai.com', 'api.anthropic.com', 'openrouter.ai', 'api.groq.com',
  'api.mistral.ai', 'api.deepseek.com', 'api.together.xyz'
];
const DROP = new Set([
  'host', 'origin', 'referer', 'cookie', 'connection', 'content-length', 'accept-encoding',
  'x-target-url', 'x-openplot-token', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor',
  'x-forwarded-for', 'x-forwarded-proto', 'x-real-ip'
]);

function isPrivate(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith('[');
}

export default {
  async fetch(req, env) {
    const cors = {
      'access-control-allow-origin': req.headers.get('origin') || '*',
      'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
      'access-control-allow-headers': req.headers.get('access-control-request-headers') || '*',
      'access-control-expose-headers': 'mcp-session-id,content-type',
      'access-control-max-age': '86400',
      'vary': 'origin'
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, 'content-type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (new URL(req.url).pathname.endsWith('/health')) return json({ openplot: true, token: !!env.ACCESS_TOKEN });

    if (env.ACCESS_TOKEN && req.headers.get('x-openplot-token') !== env.ACCESS_TOKEN)
      return json({ error: 'Missing or wrong proxy access token' }, 401);

    let target;
    const reqUrl = new URL(req.url);
    try { target = new URL(req.headers.get('x-target-url') || reqUrl.searchParams.get('url') || ''); }
    catch (e) { return json({ error: 'Target URL is missing or invalid' }, 400); }

    const extra = (env.ALLOW_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
    const allowAny = extra.includes('*');
    const allowed = new Set([...DEFAULT_HOSTS, ...extra.filter(h => h !== '*')]);
    const ok = /^https?:$/.test(target.protocol) && (allowed.has(target.hostname) || (allowAny && !isPrivate(target.hostname)));
    if (!ok) return json({ error: `Host ${target.hostname} is not allowed. Add it to ALLOW_HOSTS.` }, 403);

    const headers = new Headers();
    for (const [k, v] of req.headers) if (!DROP.has(k.toLowerCase())) headers.set(k, v);

    const up = await fetch(target.toString(), {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
      redirect: 'manual'
    });
    const out = new Headers(cors);
    for (const k of ['content-type', 'cache-control', 'mcp-session-id', 'retry-after'])
      if (up.headers.get(k)) out.set(k, up.headers.get(k));
    return new Response(up.body, { status: up.status, headers: out });
  }
};

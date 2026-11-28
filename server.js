// OpenPlot server: serves index.html and a small CORS proxy at /proxy.
// Needs Node 18 or newer. No npm packages. Start with:  node server.js
//
// Environment variables (all optional):
//   PORT                   port to listen on (default 8080)
//   OPENPLOT_TOKEN         if set, the browser must send this as x-openplot-token
//   OPENPLOT_ALLOW_HOSTS   extra comma-separated hosts the proxy may call
//                          (for MCP servers). Use * to allow any public host.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const TOKEN = process.env.OPENPLOT_TOKEN || '';
const DEFAULT_HOSTS = [
  'integrate.api.nvidia.com', 'api.x.ai', 'generativelanguage.googleapis.com',
  'api.openai.com', 'api.anthropic.com', 'openrouter.ai', 'api.groq.com',
  'api.mistral.ai', 'api.deepseek.com', 'api.together.xyz'
];
const EXTRA = (process.env.OPENPLOT_ALLOW_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
const ALLOW_ANY = EXTRA.includes('*');
const ALLOWED = new Set([...DEFAULT_HOSTS, ...EXTRA.filter(h => h !== '*')]);

const DROP_REQ = new Set([
  'host', 'origin', 'referer', 'cookie', 'connection', 'content-length', 'accept-encoding',
  'x-target-url', 'x-openplot-token', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform'
]);
const KEEP_RES = ['content-type', 'cache-control', 'mcp-session-id', 'retry-after', 'x-request-id'];

function isPrivateHost(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === '::1' || h.startsWith('[') || h.startsWith('fc') || h.startsWith('fd');
}
function hostAllowed(u) {
  if (!/^https?:$/.test(u.protocol)) return false;
  if (ALLOWED.has(u.hostname)) return true;
  return ALLOW_ANY && !isPrivateHost(u.hostname);
}
function cors(req, res) {
  res.setHeader('access-control-allow-origin', req.headers.origin || '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('access-control-expose-headers', 'mcp-session-id,content-type');
  res.setHeader('access-control-max-age', '86400');
  res.setHeader('vary', 'origin');
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 25e6) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function proxy(req, res, urlObj) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (TOKEN && req.headers['x-openplot-token'] !== TOKEN) {
    res.writeHead(401, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Missing or wrong proxy access token' }));
  }
  let target;
  try { target = new URL(req.headers['x-target-url'] || urlObj?.searchParams?.get('url') || ''); } catch (e) {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Target URL is missing or invalid' }));
  }
  if (!hostAllowed(target)) {
    res.writeHead(403, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: `Host ${target.hostname} is not allowed. Add it to OPENPLOT_ALLOW_HOSTS.` }));
  }
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.has(k)) headers[k] = v;
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
    const up = await fetch(target, { method: req.method, headers, body, redirect: 'manual', signal: ctrl.signal });
    const out = {};
    for (const k of KEEP_RES) { const v = up.headers.get(k); if (v) out[k] = v; }
    out['x-accel-buffering'] = 'no';
    res.writeHead(up.status, out);
    if (!up.body) return res.end();
    const reader = up.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise(r => res.once('drain', r));
    }
    res.end();
  } catch (e) {
    if (res.headersSent) return res.end();
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Upstream request failed: ' + e.message }));
  }
}

const ROOT = path.resolve(__dirname);
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/proxy/health') {
    cors(req, res);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ openplot: true, token: !!TOKEN }));
  }
  if (url.pathname === '/proxy' || url.pathname === '/cors') return proxy(req, res, url);

  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.resolve(ROOT, rel.replace(/^\/+/, ''));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    return res.end('Forbidden');
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME_TYPES[ext] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}).listen(PORT, () => console.log(`OpenPlot running on http://localhost:${PORT}`));

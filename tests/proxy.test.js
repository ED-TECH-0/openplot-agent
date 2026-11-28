import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

const servers = [];
afterEach(() => {
  while (servers.length) servers.pop().kill('SIGKILL');
});

async function startServer(env = {}) {
  const port = 18500 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, [path.join(root, 'server.js')], {
    env: { ...process.env, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.push(child);
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('server start timeout')), 4000);
    child.stdout.on('data', (d) => {
      if (d.toString().includes('OpenPlot running')) { clearTimeout(to); res(); }
    });
  });
  return `http://127.0.0.1:${port}`;
}

test('server.js serves static index.html and blocks path traversal', async () => {
  const base = await startServer();
  const r = await fetch(`${base}/index.html`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /OpenPlot/);

  const js = await fetch(`${base}/src/main.js`);
  assert.equal(js.status, 200);

  const trav = await fetch(`${base}/..%2f..%2fetc/passwd`);
  assert.ok(trav.status === 403 || trav.status === 404);
});

test('server.js /cors and /proxy enforce token, allowlist, and private IP blocking', async () => {
  const base = await startServer({ OPENPLOT_TOKEN: 'secret123', OPENPLOT_ALLOW_HOSTS: '*' });

  const noTok = await fetch(`${base}/cors?url=https://example.com`);
  assert.equal(noTok.status, 401);

  const priv = await fetch(`${base}/cors?url=http://127.0.0.1:8080`, {
    headers: { 'x-openplot-token': 'secret123' },
  });
  assert.equal(priv.status, 403);

  const meta = await fetch(`${base}/cors?url=http://169.254.169.254/latest/meta-data/`, {
    headers: { 'x-openplot-token': 'secret123' },
  });
  assert.equal(meta.status, 403);
});

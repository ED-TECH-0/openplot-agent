import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OpClient } from '../src/vm/vm-driver.js';
import { createRegistry, registerCoreTools } from '../src/tools/index.js';
import { capResult, MAX_RESULT } from '../src/harness/loop.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const OPD = process.env.OPD || path.join(here, '..', 'opd');

function makeFakeEnv() {
  const files = new Map();
  const calls = [];
  let todos = [];
  const fs9p = {
    async read(p) {
      if (!files.has(p)) throw new Error('ENOENT');
      return files.get(p);
    },
    async write(p, u8) {
      files.set(p, u8 instanceof Uint8Array ? u8 : new TextEncoder().encode(u8));
    },
  };
  const vm = {
    lastJobId: 1,
    kill() {},
    async exec(cmd, opts = {}) {
      calls.push({ cmd, opts });
      if (cmd.startsWith('mkdir -p ')) return { code: 0, signal: 0, durationMs: 1, timedOut: false, output: '', totalBytes: 0, truncated: false };
      if (cmd.includes('mv ')) {
        const m = /mv '([^']+)' '([^']+)'/.exec(cmd);
        if (m && files.has(m[1])) {
          files.set(m[2], files.get(m[1]));
          files.delete(m[1]);
        }
        return { code: 0, signal: 0, durationMs: 1, timedOut: false, output: '', totalBytes: 0, truncated: false };
      }
      if (cmd.startsWith('ls -la ')) return { code: 0, signal: 0, durationMs: 1, timedOut: false, output: 'total 4\n-rw-r--r-- 1 root root 10 a.txt', totalBytes: 38, truncated: false };
      return { code: 0, signal: 0, durationMs: 2, timedOut: false, output: `ran:${cmd}`, totalBytes: cmd.length + 4, truncated: false };
    },
  };
  const reg = registerCoreTools(createRegistry(), {
    getVm: () => vm,
    getFs9p: () => fs9p,
    setTodo: (t) => { todos = t; },
  });
  return { reg, files, calls, getTodos: () => todos };
}

test('tools: write_file, read_file, edit_file with fake VM', async () => {
  const { reg } = makeFakeEnv();
  const w = await reg.tools.write_file.run({ path: 'app.py', content: 'x = 1\ny = 2\nz = 3\n' });
  assert.equal(w.ok, true);

  const r = await reg.tools.read_file.run({ path: 'app.py', offset: 2, limit: 2 });
  assert.equal(r.ok, true);
  assert.match(r.text, /2\ty = 2/);
  assert.match(r.text, /use offset=4/);

  const eBad = await reg.tools.edit_file.run({ path: 'app.py', old_string: 'missing', new_string: 'x' });
  assert.equal(eBad.ok, false);

  const eOk = await reg.tools.edit_file.run({ path: 'app.py', old_string: 'y = 2', new_string: 'y = 20' });
  assert.equal(eOk.ok, true);
  const r2 = await reg.tools.read_file.run({ path: 'app.py' });
  assert.match(r2.text, /y = 20/);
});

test('tools: read_file rejects binary files and clips long lines', async () => {
  const { reg, files } = makeFakeEnv();
  files.set('/workspace/bin.dat', new Uint8Array([1, 2, 0, 4]));
  const rb = await reg.tools.read_file.run({ path: 'bin.dat' });
  assert.equal(rb.ok, false);
  assert.match(rb.text, /binary/i);

  files.set('/workspace/long.txt', new TextEncoder().encode('a'.repeat(2500)));
  const rl = await reg.tools.read_file.run({ path: 'long.txt' });
  assert.equal(rl.ok, true);
  assert.match(rl.text, /line truncated/);
});

test('tools: edit_file refuses ambiguous match unless replace_all=true', async () => {
  const { reg } = makeFakeEnv();
  await reg.tools.write_file.run({ path: 'dup.txt', content: 'foo\nfoo\n' });
  const r1 = await reg.tools.edit_file.run({ path: 'dup.txt', old_string: 'foo', new_string: 'bar' });
  assert.equal(r1.ok, false);
  assert.match(r1.text, /matches 2 places/);

  const r2 = await reg.tools.edit_file.run({ path: 'dup.txt', old_string: 'foo', new_string: 'bar', replace_all: true });
  assert.equal(r2.ok, true);
});

test('tools: bash rejects empty command, writes long commands via 9p, and warns on unredirected &', async () => {
  const { reg, files, calls } = makeFakeEnv();
  const empty = await reg.tools.bash.run({ command: '   ' });
  assert.equal(empty.ok, false);

  const bg = await reg.tools.bash.run({ command: 'python3 -m http.server &' });
  assert.match(bg.text, /warning: background command/);

  const longCmd = `echo ${'x'.repeat(2100)}`;
  await reg.tools.bash.run({ command: longCmd });
  assert.ok(Array.from(files.keys()).some((k) => k.startsWith('/tmp/.op/cmd-')));
  assert.ok(calls.some((c) => c.cmd.startsWith('sh /tmp/.op/cmd-')));
});

test('tools: todo_write enforces at most one in_progress', async () => {
  const { reg, getTodos } = makeFakeEnv();
  const bad = await reg.tools.todo_write.run({
    todos: [
      { content: 'A', status: 'in_progress' },
      { content: 'B', status: 'in_progress' },
    ],
  });
  assert.equal(bad.ok, false);

  const ok = await reg.tools.todo_write.run({
    todos: [
      { content: 'A', status: 'completed' },
      { content: 'B', status: 'in_progress' },
    ],
  });
  assert.equal(ok.ok, true);
  assert.equal(getTodos().length, 2);
});

test('tools: registry.forMode(plan) filters out write/edit tools', () => {
  const { reg } = makeFakeEnv();
  const planNames = reg.forMode('plan').map((d) => d.function.name);
  assert.ok(planNames.includes('read_file'));
  assert.ok(!planNames.includes('write_file'));
  assert.ok(!planNames.includes('edit_file'));
});

test('tools: capResult never exceeds MAX_RESULT + marker overhead', () => {
  const big = 'x'.repeat(40000);
  const capped = capResult(big);
  assert.ok(capped.length <= MAX_RESULT + 64);
  assert.match(capped, /characters omitted/);
});

// Integration suite against real compiled `opd -` + temp-dir fs9p
const cleanups = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

async function bootRealOpd() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openplot-m3-'));
  const ws = path.join(root, 'workspace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(path.join(root, 'tmp', '.op'), { recursive: true });

  const child = spawn(OPD, ['-'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const listeners = [];
  child.stdout.on('data', (d) => listeners.forEach((l) => l(d)));
  const client = new OpClient({
    write: (s) => child.stdin.write(s),
    onData: (cb) => listeners.push(cb),
  });
  await client.ready(3000);

  const mapPath = (p) => {
    if (p === '/workspace' || p.startsWith('/workspace/')) return path.join(ws, p.slice('/workspace'.length));
    if (p.startsWith('/tmp/')) return path.join(root, p.slice(1));
    return path.join(root, p.replace(/^\/+/, ''));
  };

  // Wrap vm.exec so /workspace and /tmp/.op map to temp root
  const wrappedVm = {
    get lastJobId() { return client.lastJobId; },
    kill: (id) => client.kill(id),
    exec: (cmd, opts = {}) => {
      const mappedCwd = opts.cwd ? mapPath(opts.cwd) : ws;
      const rewritten = cmd
        .replace(/\/workspace/g, ws)
        .replace(/\/tmp\/\.op/g, path.join(root, 'tmp', '.op'));
      return client.exec(rewritten, { ...opts, cwd: mappedCwd });
    },
  };

  const fs9p = {
    async read(p) {
      return new Uint8Array(fs.readFileSync(mapPath(p)));
    },
    async write(p, u8) {
      const target = mapPath(p);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, u8);
    },
  };

  cleanups.push(() => {
    child.stdin.destroy();
    child.stdout.destroy();
    child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
  });

  const reg = registerCoreTools(createRegistry(), {
    getVm: () => wrappedVm,
    getFs9p: () => fs9p,
    setTodo: () => {},
  });
  return { reg, ws };
}

test('integration (opd): write -> read -> edit -> grep -> glob -> ls -> bash', async () => {
  const { reg } = await bootRealOpd();

  const w = await reg.tools.write_file.run({ path: 'sub/hello.py', content: 'def fib(n):\n    return 55\nprint(fib(10))\n' });
  assert.equal(w.ok, true);

  const e = await reg.tools.edit_file.run({ path: 'sub/hello.py', old_string: 'return 55', new_string: 'return 55 # tenth' });
  assert.equal(e.ok, true);

  const r = await reg.tools.read_file.run({ path: 'sub/hello.py' });
  assert.equal(r.ok, true);
  assert.match(r.text, /return 55 # tenth/);

  const g = await reg.tools.grep.run({ pattern: 'tenth', path: '/workspace' });
  assert.equal(g.ok, true);
  assert.match(g.text, /hello\.py:2:/);

  const gl = await reg.tools.glob.run({ pattern: '*.py', path: '/workspace' });
  assert.equal(gl.ok, true);
  assert.match(gl.text, /hello\.py/);

  const lsRes = await reg.tools.ls.run({ path: '/workspace/sub' });
  assert.equal(lsRes.ok, true);
  assert.match(lsRes.text, /hello\.py/);

  const b = await reg.tools.bash.run({ command: 'python3 sub/hello.py' });
  assert.equal(b.ok, true);
  assert.match(b.text, /55/);
});

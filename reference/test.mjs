// Run:  gcc -Os -o opd opd.c && node --test test.mjs
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  OpClient, formatExecResult, applyEdit, parseHermesToolCalls, truncateMiddle, stripAnsi, detectLoop, b64encode,
} from './vm-driver.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const OPD = process.env.OPD || path.join(here, 'opd');

const running = [];
afterEach(() => { while (running.length) running.pop()(); }); // always stop guests, even when an assertion fails

function boot() {
  const child = spawn(OPD, ['-'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const listeners = [];
  child.stdout.on('data', (d) => listeners.forEach((l) => l(d)));
  const client = new OpClient({ write: (s) => child.stdin.write(s), onData: (cb) => listeners.push(cb) });
  const stop = () => { child.stdin.destroy(); child.stdout.destroy(); child.kill('SIGKILL'); };
  running.push(stop);
  return { child, client, stop };
}

test('daemon announces READY and answers ping', async () => {
  const vm = boot();
  await vm.client.ready(3000);
  await vm.client.ping(2000);
  vm.stop();
});

test('exec returns merged output and exit code', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const r = await vm.client.exec('echo out; echo err 1>&2; exit 3', { cwd: '/tmp', timeoutMs: 5000 });
  assert.equal(r.code, 3);
  assert.match(r.output, /out/); assert.match(r.output, /err/);
  assert.match(formatExecResult(r), /exit code 3/);
  vm.stop();
});

test('cwd is honoured and bad cwd reports 126', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const a = await vm.client.exec('pwd', { cwd: '/tmp' });
  assert.equal(a.output.trim(), '/tmp');
  const b = await vm.client.exec('true', { cwd: '/definitely/not/here' });
  assert.equal(b.code, 126);
  vm.stop();
});

test('timeout kills the whole process group', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const t0 = Date.now();
  const r = await vm.client.exec('sleep 30 & sleep 30', { cwd: '/tmp', timeoutMs: 400 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - t0 < 5000, 'returned promptly');
  vm.stop();
});

test('large output is truncated in the middle and counted exactly', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const r = await vm.client.exec('head -c 400000 /dev/zero | tr "\\0" "x"', { cwd: '/tmp', timeoutMs: 20000 });
  assert.equal(r.totalBytes, 400000);
  assert.equal(r.truncated, true);
  assert.ok(r.output.length < 100000);
  assert.match(r.output, /bytes omitted/);
  vm.stop();
});

test('binary-safe output and UTF-8 survive base64 framing', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const r = await vm.client.exec('printf "தமிழ் \\342\\234\\223 ok"', { cwd: '/tmp' });
  assert.equal(r.output, 'தமிழ் ✓ ok');
  vm.stop();
});

test('two jobs run concurrently without mixing output', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const [a, b] = await Promise.all([
    vm.client.exec('sleep 0.3; echo A', { cwd: '/tmp' }),
    vm.client.exec('echo B', { cwd: '/tmp' }),
  ]);
  assert.equal(a.output.trim(), 'A'); assert.equal(b.output.trim(), 'B');
  vm.stop();
});

test('stdin can be streamed and closed', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const p = vm.client.exec('cat', { cwd: '/tmp', timeoutMs: 5000 });
  const id = vm.client.lastJobId;
  vm.client.writeStdin(id, 'hello\n');
  vm.client.writeStdin(id, null);
  const r = await p;
  assert.equal(r.output, 'hello\n');
  vm.stop();
});

test('streaming callback receives output as it arrives', async () => {
  const vm = boot(); await vm.client.ready(3000);
  const seen = [];
  await vm.client.exec('echo one; sleep 0.2; echo two', { cwd: '/tmp', onOutput: (s) => seen.push(s) });
  assert.match(seen.join(''), /one\ntwo/);
  vm.stop();
});

test('noise lines on the serial line are ignored', async () => {
  const vm = boot(); await vm.client.ready(3000);
  vm.client._onData('[    1.234] kernel: random console noise\n');
  const r = await vm.client.exec('echo fine', { cwd: '/tmp' });
  assert.equal(r.output.trim(), 'fine');
  vm.stop();
});

test('applyEdit is strict about missing and ambiguous matches', () => {
  assert.equal(applyEdit('a b a', 'a', 'c').ok, false);
  assert.equal(applyEdit('a b a', 'a', 'c', true).content, 'c b c');
  assert.equal(applyEdit('hello', 'x', 'y').ok, false);
  assert.equal(applyEdit('hello world', 'world', '$& $1').content, 'hello $& $1');
  assert.equal(applyEdit('x', '', 'y').ok, false);
});

test('Hermes-style tool call parser', () => {
  const r = parseHermesToolCalls('Sure.\n<tool_call>{"name":"bash","arguments":{"command":"ls"}}</tool_call>');
  assert.equal(r.calls.length, 1);
  assert.equal(JSON.parse(r.calls[0].arguments).command, 'ls');
  assert.equal(r.text, 'Sure.');
  assert.equal(parseHermesToolCalls('<tool_call>{bad json}</tool_call>').malformed, true);
});

test('utilities', () => {
  assert.equal(stripAnsi('\u001b[31mred\u001b[0m\r\n'), 'red\n');
  assert.equal(truncateMiddle('x'.repeat(50), 10, 10).truncated, true);
  assert.equal(detectLoop([{ name: 'a', args: '1' }, { name: 'a', args: '1' }, { name: 'a', args: '1' }]), true);
  assert.equal(b64encode('hi'), 'aGk=');
});

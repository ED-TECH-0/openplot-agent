import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createExportFileTool,
  createImportFileTool,
  createWebFetchTool,
  MAX_EXPORT_BYTES,
} from '../src/tools/bridges.js';
import { discoverVmSkills } from '../src/tools/skills_vm.js';
import { createTaskTool } from '../src/tools/task.js';
import { createRegistry, registerCoreTools } from '../src/tools/index.js';
import { Permissions } from '../src/harness/permissions.js';

test('export_file enforces 25 MB cap and exports valid files', async () => {
  const files = new Map();
  files.set('/workspace/out.md', new TextEncoder().encode('# Report'));
  files.set('/workspace/huge.bin', new Uint8Array(MAX_EXPORT_BYTES + 1));

  const shelf = [];
  const tool = createExportFileTool({
    getFs9p: () => ({ read: async (p) => files.get(p) }),
    addToShelf: (name, content) => {
      const f = { id: 'f1', name, content };
      shelf.push(f);
      return f;
    },
  });

  const ok = await tool.run({ path: '/workspace/out.md' });
  assert.equal(ok.ok, true);
  assert.equal(shelf[0].name, 'out.md');

  const tooBig = await tool.run({ path: '/workspace/huge.bin' });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.text, /25 MB/);
});

test('import_file writes user file into /workspace', async () => {
  const written = new Map();
  const tool = createImportFileTool({
    getFs9p: () => ({ write: async (p, u8) => written.set(p, u8) }),
    findUserFile: (name) => (name === 'data.csv' ? { name, content: 'a,b\n1,2' } : null),
  });
  const res = await tool.run({ name: 'data.csv' });
  assert.equal(res.ok, true);
  assert.equal(new TextDecoder().decode(written.get('/workspace/data.csv')), 'a,b\n1,2');
});

test('web_fetch strips HTML, marks untrusted, and caps output', async () => {
  const tool = createWebFetchTool({
    fetcher: async () => new Response('<html><script>bad()</script><body><h1>Title</h1><p>Hello world</p></body></html>', { status: 200 }),
  });
  assert.equal(tool.untrusted, true);
  const res = await tool.run({ url: 'https://example.com' });
  assert.equal(res.ok, true);
  assert.match(res.text, /UNTRUSTED WEB CONTENT/);
  assert.match(res.text, /Title Hello world/);
  assert.ok(!res.text.includes('bad()'));
});

test('discoverVmSkills parses /skills/*/SKILL.md frontmatter only', async () => {
  const vm = {
    async exec() {
      return { code: 0, output: '/skills/foo/SKILL.md\n' };
    },
  };
  const fs9p = {
    async read() {
      return new TextEncoder().encode('---\nname: foo-skill\ndescription: Does foo\n---\n\nBody instructions');
    },
  };
  const list = await discoverVmSkills(vm, fs9p);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'foo-skill');
  assert.equal(list[0].description, 'Does foo');
});

test('task subagent runs isolated child loop with fake provider', async () => {
  const reg = registerCoreTools(createRegistry(), {
    getVm: () => ({ lastJobId: 1, kill() {}, exec: async () => ({ code: 0, signal: 0, durationMs: 1, timedOut: false, output: 'file.txt', totalBytes: 8, truncated: false }) }),
    getFs9p: () => ({ read: async () => new Uint8Array(), write: async () => {} }),
    setTodo: () => {},
  });
  let turn = 0;
  const fakeProvider = {
    nativeTools: true,
    async complete() {
      turn++;
      if (turn === 1) return { text: '', toolCalls: [{ id: '1', name: 'ls', arguments: '{}' }] };
      return { text: 'Found file.txt', toolCalls: [] };
    },
  };
  const taskTool = createTaskTool({
    getProvider: () => fakeProvider,
    getRegistry: () => reg,
    getPermissions: () => Permissions.preset('ask-on-bridge'),
    askApproval: async () => ({ allow: true }),
    getAgentsMd: () => '',
  });
  const res = await taskTool.run({ description: 'List files', prompt: 'Check /workspace', mode: 'explore' });
  assert.equal(res.ok, true);
  assert.equal(res.text, 'Found file.txt');
});

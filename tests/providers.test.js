import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/providers/presets.js';
import { fetchModels } from '../src/ui/library.js';
import { state, cur } from '../src/core/state.js';

test('all provider presets start with empty models and include unsloth', () => {
  for (const p of PRESETS) {
    assert.deepEqual(p.models, [], `${p.id} should not have hardcoded sample models`);
  }
  const unsloth = PRESETS.find((p) => p.id === 'unsloth');
  assert.ok(unsloth, 'unsloth preset exists');
  assert.equal(unsloth.kind, 'openai');
});

test('fetchModels populates models from API response and selects first model for active chat', async () => {
  const c = cur();
  c.provider = 'openai';
  c.model = '';
  const p = state.providers.find((x) => x.id === 'openai');
  p.key = 'sk-test-12345678';
  p.models = [];

  const models = await fetchModels(p, {
    silent: true,
    fetcher: async () => new Response(JSON.stringify({ data: [{ id: 'gpt-4.1' }, { id: 'gpt-4o' }] }), { status: 200 }),
  });

  assert.deepEqual(models, ['gpt-4.1', 'gpt-4o']);
  assert.deepEqual(p.models, ['gpt-4.1', 'gpt-4o']);
  assert.equal(c.model, 'gpt-4.1');
});

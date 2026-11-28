import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../src/core/store.js';
import { loadState, saveNow, createState } from '../src/core/state.js';

test('state load/save round trip preserves chats and strips data: URLs', () => {
  store.del('openplot.v1');
  const st = loadState();
  assert.ok(Array.isArray(st.providers) && st.providers.length > 0);
  st.settings.lastProvider = 'openai';
  st.settings.lastModel = 'gpt-4o';
  st.chats.push({
    id: 'c1',
    title: 'Test Chat',
    provider: 'openai',
    model: 'gpt-4o',
    ts: 12345,
    messages: [
      {
        id: 'u1',
        role: 'user',
        content: 'Look at this',
        attachments: [
          { id: 'a1', name: 'img.png', kind: 'image', data: 'data:image/png;base64,AAAA' },
          { id: 'a2', name: 'notes.txt', kind: 'text', data: 'plain text' },
        ],
      },
    ],
  });

  saveNow(st);
  const raw = store.get('openplot.v1');
  assert.ok(raw, 'saved to store under openplot.v1');
  const parsed = JSON.parse(raw);
  assert.equal(parsed.chats[0].messages[0].attachments[0].data, '');
  assert.equal(parsed.chats[0].messages[0].attachments[1].data, 'plain text');

  const reloaded = loadState();
  assert.equal(reloaded.chats.length, 1);
  assert.equal(reloaded.chats[0].title, 'Test Chat');
  assert.equal(reloaded.settings.lastModel, 'gpt-4o');
  assert.equal(reloaded.chats[0].messages[0].attachments[0].data, '');
  assert.equal(reloaded.chats[0].messages[0].attachments[1].data, 'plain text');
  store.del('openplot.v1');
});

test('createState helper returns fresh state', () => {
  store.del('openplot.v1');
  const st = createState();
  assert.equal(st.settings.scene, 'dusk');
});

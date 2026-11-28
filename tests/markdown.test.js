import test from 'node:test';
import assert from 'node:assert/strict';
import { md, fences, splitThink } from '../src/core/markdown.js';

test('markdown renders headings, lists, tables, and fenced code', () => {
  const src = [
    '# Title',
    '## Subtitle',
    '',
    '- alpha',
    '- beta',
    '',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```js',
    'console.log(1);',
    '```',
  ].join('\n');

  const html = md(src, 'm1', true);
  assert.match(html, /<h3>Title<\/h3>/);
  assert.match(html, /<h4>Subtitle<\/h4>/);
  assert.match(html, /<ul><li>alpha<\/li><li>beta<\/li><\/ul>/);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(html, /<pre><code>console\.log\(1\);<\/code><\/pre>/);
});

test('markdown escapes <script> tags and dangerous HTML', () => {
  const html = md('Hello <script>alert(1)</script> **world**', 'm2', true);
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<strong>world<\/strong>/);
});

test('markdown interactive mode adds code block toolbar and fences() extracts blocks', () => {
  const src = '```python\nprint("hi")\n```';
  const blocks = fences(src);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].lang, 'python');
  assert.equal(blocks[0].code, 'print("hi")');

  const html = md(src, 'm3', false);
  assert.match(html, /data-cid="m3#0"/);
  assert.match(html, /data-act="code-copy"/);
});

test('splitThink separates <think> block from body', () => {
  const res = splitThink('<think>reasoning here</think>\nFinal answer');
  assert.equal(res.think, 'reasoning here');
  assert.equal(res.body, 'Final answer');
});

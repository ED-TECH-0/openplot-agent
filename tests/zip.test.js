import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeZip } from '../src/core/zip.js';

test('makeZip builds a valid zip archive verified by Python zipfile', async () => {
  const blob = makeZip([
    { name: 'hello.txt', content: 'Hello, OpenPlot!' },
    { name: 'hello.txt', content: 'Duplicate name' },
    { name: 'dir/utf8.txt', content: 'தமிழ் ✓' },
  ]);
  const buf = Buffer.from(await blob.arrayBuffer());
  const tmp = path.join(os.tmpdir(), `openplot-zip-${Date.now()}.zip`);
  fs.writeFileSync(tmp, buf);
  try {
    const out = execFileSync('python3', [
      '-c',
      `import zipfile, json, sys
with zipfile.ZipFile(sys.argv[1], 'r') as z:
    bad = z.testzip()
    assert bad is None, f"CRC error: {bad}"
    data = {n: z.read(n).decode('utf-8') for n in z.namelist()}
    print(json.dumps(data))`,
      tmp,
    ], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(parsed['hello.txt'], 'Hello, OpenPlot!');
    assert.equal(parsed['hello-2.txt'], 'Duplicate name');
    assert.equal(parsed['dir/utf8.txt'], 'தமிழ் ✓');
  } finally {
    fs.unlinkSync(tmp);
  }
});

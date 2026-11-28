import { normalizeVmPath } from '../vm/fs9p.js';
import { capResult } from '../harness/loop.js';

export const globSchema = {
  type: 'object',
  properties: {
    pattern: { type: 'string' },
    path: { type: 'string' },
  },
  required: ['pattern'],
};

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createGlobTool({ getVm }) {
  return {
    schema: globSchema,
    async run(args) {
      const root = normalizeVmPath(args.path || '/workspace');
      const pat = String(args.pattern || '*');
      const basePat = pat.includes('/') ? pat.split('/').pop() : pat;
      const py = `
import os, fnmatch, sys
root, pat = sys.argv[1], sys.argv[2]
matches = []
for dp, dn, fn in os.walk(root):
    dn[:] = [d for d in dn if d not in ('.git', 'node_modules', '__pycache__')]
    for f in fn:
        full = os.path.join(dp, f)
        rel = os.path.relpath(full, root)
        if fnmatch.fnmatch(rel, pat) or fnmatch.fnmatch(f, pat):
            try: st = os.stat(full).st_mtime
            except OSError: st = 0
            matches.append((st, full))
matches.sort(key=lambda x: -x[0])
total = len(matches)
for _, p in matches[:200]:
    print(p)
if total > 200:
    print(f"[... {total - 200} more files omitted ...]")
`;
      const cmd = `if command -v python3 >/dev/null 2>&1; then python3 -c ${shQuote(py)} ${shQuote(root)} ${shQuote(pat)}; else find ${shQuote(root)} -name ${shQuote(basePat)} | head -n 200; fi`;
      const r = await getVm().exec(cmd, { cwd: '/workspace', timeoutMs: 30000 });
      if (r.code !== 0) return { ok: false, text: r.output.trim() || `glob failed with exit ${r.code}` };
      return { ok: true, text: capResult(r.output.trim() || 'No matching files.') };
    },
  };
}

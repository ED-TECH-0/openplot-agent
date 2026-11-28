import { normalizeVmPath } from '../vm/fs9p.js';
import { capResult } from '../harness/loop.js';

export const grepSchema = {
  type: 'object',
  properties: {
    pattern: { type: 'string' },
    path: { type: 'string' },
    glob: { type: 'string' },
    ignore_case: { type: 'boolean' },
  },
  required: ['pattern'],
};

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createGrepTool({ getVm }) {
  return {
    schema: grepSchema,
    async run(args) {
      const target = normalizeVmPath(args.path || '/workspace');
      const pat = String(args.pattern || '');
      if (!pat) return { ok: false, text: 'pattern is required.' };
      const ic = args.ignore_case ? '-i' : '';
      const globFlag = args.glob ? `-g ${shQuote(args.glob)}` : '';
      const incFlag = args.glob ? `--include=${shQuote(args.glob)}` : '';
      const cmd = `if command -v rg >/dev/null 2>&1; then rg -n --no-heading ${ic} ${globFlag} -- ${shQuote(pat)} ${shQuote(target)}; else grep -rn ${ic} ${incFlag} -- ${shQuote(pat)} ${shQuote(target)}; fi`;
      const r = await getVm().exec(cmd, { cwd: '/workspace', timeoutMs: 30000 });
      if (r.code === 1 && !r.output.trim()) return { ok: true, text: 'No matches found.' };
      if (r.code > 1) return { ok: false, text: r.output.trim() || `grep failed with exit ${r.code}` };
      const lines = r.output.trim().split('\n').filter(Boolean);
      const dropped = Math.max(0, lines.length - 200);
      const shown = lines.slice(0, 200).join('\n');
      return {
        ok: true,
        text: capResult(dropped > 0 ? `${shown}\n[... ${dropped} more matches omitted ...]` : shown),
      };
    },
  };
}

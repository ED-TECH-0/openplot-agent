import { normalizeVmPath } from '../vm/fs9p.js';
import { capResult } from '../harness/loop.js';

export const lsSchema = {
  type: 'object',
  properties: {
    path: { type: 'string' },
  },
  required: [],
};

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createLsTool({ getVm }) {
  return {
    schema: lsSchema,
    async run(args) {
      const target = normalizeVmPath(args.path || '/workspace');
      const r = await getVm().exec(`ls -la ${shQuote(target)}`, { cwd: '/workspace', timeoutMs: 15000 });
      if (r.code !== 0) return { ok: false, text: r.output.trim() || `ls failed with exit ${r.code}` };
      return { ok: true, text: capResult(r.output.trim()) };
    },
  };
}

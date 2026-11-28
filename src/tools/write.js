import { normalizeVmPath } from '../vm/fs9p.js';

export const writeSchema = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    content: { type: 'string' },
  },
  required: ['path', 'content'],
};

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createWriteTool({ getVm, getFs9p }) {
  return {
    schema: writeSchema,
    async run(args) {
      const path = normalizeVmPath(args.path);
      const content = String(args.content ?? '');
      const dir = path.slice(0, path.lastIndexOf('/')) || '/';
      const tmp = `${path}.op-tmp`;
      const vm = getVm();
      const fs9p = getFs9p();

      try {
        await vm.exec(`mkdir -p ${shQuote(dir)}`, { cwd: '/', timeoutMs: 10000 });
        await fs9p.write(tmp, new TextEncoder().encode(content));
        const r = await vm.exec(`if [ -e ${shQuote(path)} ]; then chmod --reference=${shQuote(path)} ${shQuote(tmp)} 2>/dev/null || true; fi && mv ${shQuote(tmp)} ${shQuote(path)}`, { cwd: '/', timeoutMs: 10000 });
        if (r.code !== 0) {
          // Fallback to direct write if mv failed
          await fs9p.write(path, new TextEncoder().encode(content));
        }
        return { ok: true, text: `Wrote ${content.length} characters to ${path}.` };
      } catch (e) {
        return { ok: false, text: `Failed to write ${path}: ${e.message}` };
      }
    },
  };
}

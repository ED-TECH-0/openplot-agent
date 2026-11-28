import { applyEdit } from '../vm/vm-driver.js';
import { normalizeVmPath } from '../vm/fs9p.js';

export const editSchema = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    old_string: { type: 'string' },
    new_string: { type: 'string' },
    replace_all: { type: 'boolean' },
  },
  required: ['path', 'old_string', 'new_string'],
};

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createEditTool({ getVm, getFs9p }) {
  return {
    schema: editSchema,
    async run(args) {
      const path = normalizeVmPath(args.path);
      const fs9p = getFs9p();
      const vm = getVm();
      let u8;
      try {
        u8 = await fs9p.read(path);
      } catch (e) {
        return { ok: false, text: `Cannot read ${path}: ${e.message}` };
      }
      const probeLen = Math.min(8192, u8.length);
      for (let i = 0; i < probeLen; i++) {
        if (u8[i] === 0) return { ok: false, text: `${path} is a binary file and cannot be edited with edit_file.` };
      }
      const original = new TextDecoder('utf-8').decode(u8);
      const res = applyEdit(original, String(args.old_string), String(args.new_string), !!args.replace_all);
      if (!res.ok) return { ok: false, text: res.error };

      const tmp = `${path}.op-tmp`;
      try {
        await fs9p.write(tmp, new TextEncoder().encode(res.content));
        const r = await vm.exec(`chmod --reference=${shQuote(path)} ${shQuote(tmp)} 2>/dev/null || true; mv ${shQuote(tmp)} ${shQuote(path)}`, { cwd: '/', timeoutMs: 10000 });
        if (r.code !== 0) await fs9p.write(path, new TextEncoder().encode(res.content));
        return {
          ok: true,
          text: `Edited ${path} (${res.replacements} replacement${res.replacements > 1 ? 's' : ''}).`,
          diff: { path, old_string: args.old_string, new_string: args.new_string },
        };
      } catch (e) {
        return { ok: false, text: `Failed to save ${path}: ${e.message}` };
      }
    },
  };
}

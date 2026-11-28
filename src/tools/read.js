import { normalizeVmPath } from '../vm/fs9p.js';
import { capResult } from '../harness/loop.js';

export const readSchema = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    offset: { type: 'integer', description: '1-based first line' },
    limit: { type: 'integer', description: 'Max lines, default 400' },
  },
  required: ['path'],
};

export function createReadTool({ getFs9p }) {
  return {
    schema: readSchema,
    async run(args) {
      const path = normalizeVmPath(args.path);
      const fs9p = getFs9p();
      let u8;
      try {
        u8 = await fs9p.read(path);
      } catch (e) {
        return { ok: false, text: `Cannot read ${path}: ${e.message}` };
      }
      const probeLen = Math.min(8192, u8.length);
      for (let i = 0; i < probeLen; i++) {
        if (u8[i] === 0) {
          return { ok: false, text: `${path} appears to be a binary file (${u8.length} bytes). Use bash tools to inspect binary files.` };
        }
      }
      const text = new TextDecoder('utf-8').decode(u8);
      const lines = text.split(/\r?\n/);
      const offset = Math.max(1, Number(args.offset) || 1);
      const limit = Math.max(1, Math.min(2000, Number(args.limit) || 400));
      const startIdx = offset - 1;
      if (startIdx >= lines.length) {
        return { ok: true, text: `(File ${path} has ${lines.length} lines; offset ${offset} is past end of file.)` };
      }
      const slice = lines.slice(startIdx, startIdx + limit);
      const numbered = slice.map((line, i) => {
        const ln = String(offset + i).padStart(6, ' ');
        const clipped = line.length > 2000 ? `${line.slice(0, 2000)}... [line truncated]` : line;
        return `${ln}\t${clipped}`;
      });
      let out = numbered.join('\n');
      const nextOffset = offset + slice.length;
      if (nextOffset <= lines.length) {
        out += `\n[... showing lines ${offset}-${nextOffset - 1} of ${lines.length}; use offset=${nextOffset} to read more ...]`;
      }
      return { ok: true, text: capResult(out) };
    },
  };
}

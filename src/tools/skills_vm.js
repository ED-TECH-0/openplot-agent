import { parseSkill } from '../features/skills.js';

export async function discoverVmSkills(vm, fs9p) {
  try {
    const r = await vm.exec('find /skills -maxdepth 2 -name SKILL.md 2>/dev/null', { cwd: '/', timeoutMs: 8000 });
    if (r.code !== 0 || !r.output.trim()) return [];
    const paths = r.output.trim().split('\n').filter(Boolean);
    const out = [];
    for (const p of paths.slice(0, 30)) {
      try {
        const raw = new TextDecoder('utf-8').decode(await fs9p.read(p));
        const fallback = p.split('/').slice(-2, -1)[0] || 'skill';
        const parsed = parseSkill(raw, fallback);
        out.push({ name: parsed.name, description: parsed.description, path: p });
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

export function createSkillManageTool({ getVm, getFs9p }) {
  return {
    description: 'Create or update a reusable skill in /skills/<name>/SKILL.md inside the VM (requires user approval).',
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['name', 'description', 'body'],
    },
    async run(args) {
      const slug = String(args.name || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      if (!slug) return { ok: false, text: 'Invalid skill name.' };
      const dir = `/skills/${slug}`;
      const path = `${dir}/SKILL.md`;
      const md = `---\nname: ${slug}\ndescription: ${String(args.description || '').replace(/\n/g, ' ')}\n---\n\n${args.body}\n`;
      await getVm().exec(`mkdir -p '${dir}'`, { cwd: '/', timeoutMs: 5000 });
      await getFs9p().write(path, new TextEncoder().encode(md));
      return { ok: true, text: `Saved skill to ${path}.` };
    },
  };
}

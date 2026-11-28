import { state } from '../core/state.js';
import { slug } from '../core/utils.js';

export function sysPrompt() {
  let s = (state.settings.system || '').trim();
  const act = state.skills.filter((k) => k.on);
  if (act.length) {
    s += (s ? '\n\n' : '')
      + '# Active skills\nApply these skills whenever they are relevant to the request.\n\n'
      + act.map((k) => `## ${k.name}\n${k.description ? `Use when: ${k.description}\n` : ''}${k.body}`).join('\n\n');
  }
  return s;
}

export function parseSkill(text, fallback) {
  const m = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/.exec(text.trim());
  let name = fallback;
  let description = '';
  let body = text.trim();
  if (m) {
    name = ((/^name:\s*(.+)$/m.exec(m[1]) || [])[1] || fallback).trim();
    description = ((/^description:\s*(.+)$/m.exec(m[1]) || [])[1] || '').trim().replace(/^["']|["']$/g, '');
    body = m[2].trim();
  }
  return { name, description, body };
}

export const skillToMd = (k) => `---\nname: ${slug(k.name).replace(/_/g, '-')}\ndescription: ${k.description || k.name}\n---\n\n${k.body}\n`;

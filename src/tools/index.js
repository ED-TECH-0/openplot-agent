import { createRegistry } from './registry.js';
import { createBashTool } from './bash.js';
import { createReadTool } from './read.js';
import { createWriteTool } from './write.js';
import { createEditTool } from './edit.js';
import { createGrepTool } from './grep.js';
import { createGlobTool } from './glob.js';
import { createLsTool } from './ls.js';
import { createTodoTool } from './todo.js';
import {
  createExportFileTool,
  createImportFileTool,
  createWebFetchTool,
  createAskUserTool,
  createScreenshotTool,
} from './bridges.js';
import { createTaskTool } from './task.js';
import { createSkillManageTool } from './skills_vm.js';
import { cleanSchema } from '../features/builtin-tools.js';
import { mcpCall } from '../features/mcp.js';
import { slug } from '../core/utils.js';

export function registerCoreTools(registry, ctx) {
  const specs = [
    ['bash', 'Run a shell command in the Linux VM (Alpine, busybox sh/bash, no internet unless enabled). Working directory defaults to /workspace and does not persist between calls, so use absolute paths or \'cd dir && cmd\'. No TTY: interactive programs will not work. Long-running servers must be started with nohup and redirected output. Output is merged stdout+stderr, truncated in the middle when long.', createBashTool(ctx)],
    ['read_file', 'Read a text file with line numbers. Use offset/limit for large files. Always read a file before editing it.', createReadTool(ctx)],
    ['write_file', 'Create or fully overwrite a file. Use edit_file for changes to existing files.', createWriteTool(ctx)],
    ['edit_file', 'Replace exact text in a file. old_string must match exactly once (include surrounding lines to make it unique) unless replace_all is true. Fails instead of guessing.', createEditTool(ctx)],
    ['grep', 'Search file contents with ripgrep (falls back to grep -rn). Returns file:line:text.', createGrepTool(ctx)],
    ['glob', 'List files matching a pattern such as **/*.py, newest first.', createGlobTool(ctx)],
    ['ls', 'List a directory with sizes.', createLsTool(ctx)],
    ['todo_write', 'Replace the task list. Keep exactly one item in_progress. Update it as you work; it is shown to the user and kept in context after compaction.', createTodoTool(ctx)],
  ];
  for (const [name, description, tool] of specs) {
    registry.register(name, { ...tool, description });
  }
  return registry;
}

export function registerAgentTools(registry, ctx) {
  registerCoreTools(registry, ctx);
  registry.register('export_file', createExportFileTool(ctx));
  registry.register('import_file', createImportFileTool(ctx));
  registry.register('web_fetch', createWebFetchTool(ctx));
  registry.register('ask_user', createAskUserTool(ctx));
  registry.register('screenshot', createScreenshotTool(ctx));
  registry.register('task', createTaskTool({ ...ctx, getRegistry: () => registry }));
  registry.register('skill_manage', createSkillManageTool(ctx));

  for (const srv of ctx.getMcpServers?.() || []) {
    if (!srv.on || !srv.tools) continue;
    for (const t of srv.tools) {
      if ((srv.off || []).includes(t.name)) continue;
      const fname = `${slug(srv.name)}__${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      let sch = cleanSchema(t.inputSchema || {});
      if (!sch.type) sch = { type: 'object', properties: sch.properties || {} };
      registry.register(fname, {
        untrusted: true,
        description: (t.description || t.name).slice(0, 900),
        schema: sch,
        async run(args) {
          const res = await mcpCall(srv, t.name, args);
          const txt = (res.content || []).map((c) => (
            c.type === 'text' ? c.text : c.type === 'image' ? '[image returned]' : JSON.stringify(c)
          )).join('\n') || JSON.stringify(res);
          return { ok: !res.isError, text: txt.slice(0, 12000) };
        },
      });
    }
  }
  return registry;
}

export { createRegistry };

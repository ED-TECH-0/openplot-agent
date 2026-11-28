import { runAgent, capResult } from '../harness/loop.js';
import { Budget } from '../harness/budget.js';
import { buildSystemPrompt } from '../harness/prompts.js';

export function createTaskTool({ getProvider, getRegistry, getPermissions, askApproval, getAgentsMd }) {
  return {
    description: 'Delegate a self-contained sub-task to a sub-agent with a fresh context. It shares the same VM. Returns its final report only.',
    schema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        mode: { type: 'string', enum: ['explore', 'build'] },
      },
      required: ['description', 'prompt'],
    },
    async run(args, ctx = {}) {
      const mode = args.mode === 'explore' ? 'plan' : 'build';
      const provider = getProvider();
      const registry = getRegistry();
      const sys = buildSystemPrompt({
        mode,
        role: args.mode === 'explore' ? 'explore' : 'main',
        agentsMd: getAgentsMd?.() || '',
        nativeTools: provider.nativeTools,
        tools: registry.forMode(mode),
      });
      const messages = [
        { role: 'system', content: sys },
        { role: 'user', content: String(args.prompt || '') },
      ];
      const res = await runAgent({
        messages,
        provider,
        registry,
        permissions: getPermissions(),
        askApproval,
        budget: new Budget({ maxSteps: 15, maxMs: 10 * 60 * 1000 }),
        signal: ctx.signal,
        mode,
        ui: {},
      });
      return {
        ok: res.stopReason === 'done',
        text: capResult(res.text || `(Sub-agent finished: ${res.stopReason} after ${res.steps} steps)`),
      };
    },
  };
}

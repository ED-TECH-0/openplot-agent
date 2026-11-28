import { PLAN_TOOLS } from '../harness/loop.js';

export function createRegistry() {
  const tools = {};
  return {
    tools,
    register(name, def) {
      tools[name] = def;
    },
    forMode(mode = 'build') {
      return Object.entries(tools)
        .filter(([name]) => mode !== 'plan' || PLAN_TOOLS.has(name))
        .map(([name, def]) => ({
          type: 'function',
          function: {
            name,
            description: def.description || name,
            parameters: def.schema,
          },
        }));
    },
  };
}

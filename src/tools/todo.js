export const todoSchema = {
  type: 'object',
  properties: {
    todos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          content: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
        },
        required: ['content', 'status'],
      },
    },
  },
  required: ['todos'],
};

export function createTodoTool({ setTodo }) {
  return {
    schema: todoSchema,
    async run(args) {
      const todos = Array.isArray(args.todos) ? args.todos : [];
      const inProg = todos.filter((t) => t.status === 'in_progress').length;
      if (inProg > 1) {
        return { ok: false, text: `Keep at most one item in_progress (got ${inProg}).` };
      }
      setTodo(todos);
      const summary = todos.map((t, i) => `${i + 1}. [${t.status}] ${t.content}`).join('\n');
      return { ok: true, text: summary || '(todo list cleared)' };
    },
  };
}

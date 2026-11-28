import { formatExecResult } from '../vm/vm-driver.js';
import { capResult } from '../harness/loop.js';

export const bashSchema = {
  type: 'object',
  properties: {
    command: { type: 'string' },
    cwd: { type: 'string', description: 'Absolute directory. Default /workspace' },
    timeout_seconds: { type: 'integer', description: 'Default 120, max 900' },
  },
  required: ['command'],
};

export function createBashTool({ getVm, getFs9p }) {
  return {
    schema: bashSchema,
    async run(args, ctx = {}) {
      const command = String(args.command || '');
      if (!command.trim()) return { ok: false, text: 'Command cannot be empty.' };
      const cwd = args.cwd || '/workspace';
      const timeoutMs = Math.min(900, Math.max(1, Number(args.timeout_seconds) || 120)) * 1000;
      const vm = getVm();
      const fs9p = getFs9p();

      let cmd = command;
      let tmpPath = null;
      if (command.length > 2000 && fs9p) {
        tmpPath = `/tmp/.op/cmd-${Date.now()}-${Math.random().toString(36).slice(2)}.sh`;
        await vm.exec('mkdir -p /tmp/.op', { cwd: '/', timeoutMs: 5000 }).catch(() => {});
        await fs9p.write(tmpPath, `${command}\n`);
        cmd = `sh ${tmpPath}; rc=$?; rm -f ${tmpPath}; exit $rc`;
      }

      const bgNoRedirect = /&\s*$/.test(command.trim()) && !/>/.test(command);
      let activeJobId = null;
      const onAbort = () => {
        if (activeJobId != null) vm.kill(activeJobId);
      };
      if (ctx.signal) {
        if (ctx.signal.aborted) return { ok: false, text: 'Stopped by user.' };
        ctx.signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        const p = vm.exec(cmd, { cwd, timeoutMs, onOutput: ctx.onOutput });
        activeJobId = vm.lastJobId;
        const r = await p;
        let out = formatExecResult(r);
        if (bgNoRedirect) {
          out += '\n[warning: background command ended with & without output redirection; it may receive SIGPIPE when the shell exits. Use nohup cmd >log 2>&1 &]';
        }
        return { ok: r.code === 0 && !r.timedOut, text: capResult(out) };
      } finally {
        if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
      }
    },
  };
}

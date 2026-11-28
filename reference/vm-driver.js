// vm-driver.js - OP1 protocol client + harness utilities. Plain ES module, works in browsers and Node 18+.
//
// A "transport" is any object with:
//    write(string)             send text to the guest serial port
//    onData(cb(string|Uint8Array))  register a callback for bytes coming from the guest
// In the browser, wrap v86:
//    const transport = {
//      write: s => emulator.serial0_send(s),
//      onData: cb => emulator.add_listener('serial0-output-byte', b => cb(Uint8Array.of(b))),
//    };

const MAGIC = '@OP1';
const enc = new TextEncoder();

export const b64encode = (str) => {
  const u8 = typeof str === 'string' ? enc.encode(str) : str;
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const b64decodeBytes = (b64) => {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
};

/** Remove ANSI escape sequences and normalise CRLF. */
export function stripAnsi(s) {
  return s.replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*\u0007/g, '').replace(/\r\n/g, '\n');
}

/** Keep the first `head` and last `tail` characters, mark what was cut. */
export function truncateMiddle(s, head = 12000, tail = 8000) {
  if (s.length <= head + tail) return { text: s, truncated: false, omitted: 0 };
  const omitted = s.length - head - tail;
  return { text: s.slice(0, head) + `\n[... ${omitted} characters omitted ...]\n` + s.slice(s.length - tail), truncated: true, omitted };
}

export class OpClient {
  constructor(transport, { headBytes = 48 * 1024, tailBytes = 32 * 1024 } = {}) {
    this.t = transport;
    this.headBytes = headBytes;
    this.tailBytes = tailBytes;
    this.nextId = 1;
    this.jobs = new Map();
    this.buf = '';
    this.dec = new TextDecoder('utf-8');
    this.readyWaiters = [];
    this.isReady = false;
    this.pongs = new Map();
    transport.onData((d) => this._onData(d));
  }

  _onData(d) {
    this.buf += typeof d === 'string' ? d : this.dec.decode(d, { stream: true });
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      const k = line.indexOf(MAGIC + ' ');
      if (k >= 0) this._frame(line.slice(k).split(' '));
    }
    if (this.buf.length > 1 << 20) this.buf = this.buf.slice(-4096); // guard against runaway noise without newlines
  }

  _frame(f) {
    const id = Number(f[1]);
    const kind = f[2];
    if (id === 0 && kind === 'READY') {
      this.isReady = true;
      this.readyWaiters.splice(0).forEach((w) => w());
      return;
    }
    if (kind === 'PONG') {
      const p = this.pongs.get(id);
      if (p) { this.pongs.delete(id); p(); }
      return;
    }
    const job = this.jobs.get(id);
    if (!job) return;
    if (kind === 'O') {
      const bytes = b64decodeBytes(f[3] || '');
      job.total += bytes.length;
      if (job.headLen < this.headBytes) {
        const take = Math.min(bytes.length, this.headBytes - job.headLen);
        job.head.push(bytes.subarray(0, take));
        job.headLen += take;
        if (take < bytes.length) this._tail(job, bytes.subarray(take));
      } else this._tail(job, bytes);
      if (job.onOutput) job.onOutput(job.streamDec.decode(bytes, { stream: true }));
    } else if (kind === 'E') {
      this.jobs.delete(id);
      clearTimeout(job.guard);
      const cat = (chunks) => {
        const n = chunks.reduce((a, c) => a + c.length, 0), out = new Uint8Array(n);
        let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
        return out;
      };
      const d = new TextDecoder();
      const head = d.decode(cat(job.head));
      const tail = d.decode(cat(job.tail));
      const omitted = job.total - job.headLen - job.tailLen;
      const output = omitted > 0 ? `${head}\n[... ${omitted} bytes omitted ...]\n${tail}` : head + tail;
      job.resolve({
        code: Number(f[3]), signal: Number(f[4]), durationMs: Number(f[5]), timedOut: f[6] === '1',
        output: stripAnsi(output), totalBytes: job.total, truncated: omitted > 0,
      });
    }
  }

  _tail(job, bytes) {
    job.tail.push(bytes); job.tailLen += bytes.length;
    while (job.tailLen > this.tailBytes && job.tail.length > 1) {
      const first = job.tail[0];
      if (job.tailLen - first.length >= this.tailBytes) { job.tail.shift(); job.tailLen -= first.length; }
      else break;
    }
    // a final trim keeps the ring within ~2x tailBytes; omitted accounting uses the exact lengths
  }

  ready(timeoutMs = 60000) {
    if (this.isReady) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Guest daemon (opd) did not announce READY')), timeoutMs);
      this.readyWaiters.push(() => { clearTimeout(to); resolve(); });
      this.t.write(`${MAGIC} 0 P\n`); // nudge in case READY was printed before we attached
    });
  }

  ping(timeoutMs = 5000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this.pongs.delete(id); reject(new Error('ping timeout')); }, timeoutMs);
      this.pongs.set(id, () => { clearTimeout(to); resolve(); });
      this.t.write(`${MAGIC} ${id} P\n`);
    });
  }

  /**
   * Run a shell command in the guest.
   * Resolves with { code, signal, durationMs, timedOut, output, totalBytes, truncated }.
   * `hostTimeoutMs` is a safety net in case the guest never answers (default timeout + 10 s).
   */
  exec(command, { cwd = '/workspace', timeoutMs = 120000, onOutput, hostTimeoutMs } = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const job = {
        id, head: [], tail: [], headLen: 0, tailLen: 0, total: 0, onOutput, resolve,
        streamDec: new TextDecoder('utf-8'), guard: null,
      };
      job.guard = setTimeout(() => {
        this.jobs.delete(id);
        reject(new Error('Guest stopped responding (no end frame). The VM may be frozen; restore a snapshot.'));
      }, hostTimeoutMs ?? timeoutMs + 10000);
      this.jobs.set(id, job);
      this.t.write(`${MAGIC} ${id} X ${timeoutMs} ${cwd ? b64encode(cwd) : '-'} ${b64encode(command)}\n`);
    });
  }

  kill(id) { this.t.write(`${MAGIC} ${id} K\n`); }
  writeStdin(id, data) { this.t.write(`${MAGIC} ${id} I ${data == null ? '-' : b64encode(data)}\n`); }
  /** id of the most recently started job, handy for kill buttons */
  get lastJobId() { return this.nextId - 1; }
}

/** Human-readable string a model should see for a finished command. */
export function formatExecResult(r) {
  const head = r.timedOut ? `[timed out after ${Math.round(r.durationMs / 1000)}s and was killed]` : `[exit code ${r.code}${r.signal ? `, signal ${r.signal}` : ''}, ${r.durationMs} ms]`;
  return `${r.output.replace(/\n+$/, '')}\n${head}`.trimStart();
}

/**
 * Exact-match edit used by the edit_file tool.
 * Fails (never guesses) when the text is missing or ambiguous, like Claude Code / OpenCode.
 */
export function applyEdit(content, oldStr, newStr, replaceAll = false) {
  if (oldStr === newStr) return { ok: false, error: 'old_string and new_string are identical.' };
  if (oldStr === '') return { ok: false, error: 'old_string is empty. To create a file use write_file.' };
  let count = 0, idx = -1;
  while ((idx = content.indexOf(oldStr, idx + 1)) !== -1) count++;
  if (count === 0) return { ok: false, error: 'old_string was not found. Read the file again and copy the text exactly, including whitespace.' };
  if (count > 1 && !replaceAll) return { ok: false, error: `old_string matches ${count} places. Add surrounding lines to make it unique, or set replace_all to true.` };
  const out = replaceAll ? content.split(oldStr).join(newStr) : content.replace(oldStr, () => newStr);
  return { ok: true, content: out, replacements: replaceAll ? count : 1 };
}

/**
 * Fallback for models without native tool calling (Hermes-style):
 *   <tool_call>{"name": "bash", "arguments": {"command": "ls"}}</tool_call>
 * Also accepts a ```json fenced block containing the same object. Returns { calls, text }.
 */
export function parseHermesToolCalls(text) {
  const calls = [];
  let rest = text.replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g, (m, body) => {
    try {
      const j = JSON.parse(body);
      if (j && typeof j.name === 'string') {
        calls.push({ name: j.name, arguments: typeof j.arguments === 'string' ? j.arguments : JSON.stringify(j.arguments ?? {}) });
        return '';
      }
    } catch (e) { /* leave malformed block in the text so the model can be told about it */ }
    return m;
  });
  const malformed = /<tool_call>/.test(rest);
  return { calls, text: rest.trim(), malformed };
}

/** Detect a model stuck repeating itself: same tool + same arguments N times in a row. */
export function detectLoop(history, n = 3) {
  if (history.length < n) return false;
  const last = history.slice(-n).map((h) => h.name + '\u0000' + h.args);
  return last.every((x) => x === last[0]);
}

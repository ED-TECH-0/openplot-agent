const CONSTANTS = {
  pi: Math.PI,
  e: Math.E,
};

const FUNCTIONS = {
  sqrt: (x) => Math.sqrt(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  abs: (x) => Math.abs(x),
  log: (x) => Math.log(x),
  ln: (x) => Math.log(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  pow: (a, b) => Math.pow(a, b),
  exp: (x) => Math.exp(x),
};

function tokenize(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('Empty expression');
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '9')) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
      if (!m) throw new Error(`Invalid number near "${s.slice(i, i + 10)}"`);
      const val = Number(m[0]);
      if (!Number.isFinite(val)) throw new Error('Number out of range');
      tokens.push({ type: 'num', value: val });
      i += m[0].length;
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      tokens.push({ type: 'id', value: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ('+-*/%^(),'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}"`);
  }
  return tokens;
}

/**
 * Evaluate a mathematical expression safely using a recursive-descent parser.
 * Supports + - * / % ^, parentheses, unary +/-, constants (pi, e), and math functions.
 */
export function evalExpr(input) {
  const tokens = tokenize(input);
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
      const op = consume().value;
      const right = parseUnary();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero');
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpr();
      if (peek()?.type !== 'op' || peek().value !== ')') throw new Error('Missing closing parenthesis');
      consume();
      return val;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.value;
      if (peek()?.type === 'op' && peek().value === '(') {
        const fn = FUNCTIONS[name];
        if (!fn) throw new Error(`Unknown function "${name}"`);
        consume();
        const args = [];
        if (!(peek()?.type === 'op' && peek().value === ')')) {
          args.push(parseExpr());
          while (peek()?.type === 'op' && peek().value === ',') {
            consume();
            args.push(parseExpr());
          }
        }
        if (peek()?.type !== 'op' || peek().value !== ')') throw new Error(`Missing closing parenthesis for ${name}()`);
        consume();
        if (!args.length) throw new Error(`Function ${name}() requires at least one argument`);
        const out = fn(...args);
        if (!Number.isFinite(out)) throw new Error(`Result of ${name}() is not finite`);
        return out;
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) return CONSTANTS[name];
      throw new Error(`Unknown identifier "${name}"`);
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  const result = parseExpr();
  if (pos < tokens.length) throw new Error(`Unexpected token "${tokens[pos].value}"`);
  if (!Number.isFinite(result)) throw new Error('Result is not finite');
  return result;
}

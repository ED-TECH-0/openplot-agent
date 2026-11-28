import test from 'node:test';
import assert from 'node:assert/strict';
import { evalExpr } from '../src/core/calc.js';

const cases = [
  ['1 + 2', 3],
  ['2 + 3 * 4', 14],
  ['(2 + 3) * 4', 20],
  ['10 - 3 - 2', 5],
  ['2 ^ 3 ^ 2', 512],
  ['-5 + 3', -2],
  ['-(2 + 3) * 4', -20],
  ['-2 ^ 2', -4],
  ['(-2) ^ 2', 4],
  ['17 % 5', 2],
  ['sqrt(144)', 12],
  ['sin(0) + cos(0)', 1],
  ['tan(0)', 0],
  ['abs(-42.5)', 42.5],
  ['log(e)', 1],
  ['log10(1000)', 3],
  ['log2(1024)', 10],
  ['floor(3.9) + ceil(3.1) + round(2.5)', 10],
  ['min(10, 3, 7) + max(1, 9, 4)', 12],
  ['pow(2, 5) + exp(0)', 33],
  ['round(sin(pi / 2) * 100) / 100', 1],
  ['+3.5 * 2', 7],
];

test('calc evaluates 22 valid math expressions accurately', () => {
  for (const [expr, expected] of cases) {
    const actual = evalExpr(expr);
    assert.ok(Math.abs(actual - expected) < 1e-12, `${expr} => ${actual}, expected ${expected}`);
  }
});

test('calc rejects unsafe identifiers and malformed syntax', () => {
  for (const bad of [
    'process.exit(1)',
    'constructor',
    'this.constructor',
    'Math.random()',
    'alert(1)',
    '1 +',
    '(2 + 3',
    '',
    '2 / 0',
  ]) {
    assert.throws(() => evalExpr(bad), Error, `Expected throw for: ${bad}`);
  }
});

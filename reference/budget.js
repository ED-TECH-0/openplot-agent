// budget.js - iteration, time and abort limits for one agent run.
export class BudgetError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export class Budget {
  constructor({ maxSteps = 60, maxMs = 30 * 60 * 1000 } = {}) {
    this.maxSteps = maxSteps;
    this.maxMs = maxMs;
    this.steps = 0;
    this.startedAt = Date.now();
  }
  step() { this.steps++; }
  /** Throws BudgetError with code 'aborted' | 'max_steps' | 'max_time'. */
  assertAlive(signal) {
    if (signal && signal.aborted) throw new BudgetError('aborted', 'Stopped by the user.');
    if (this.steps >= this.maxSteps) throw new BudgetError('max_steps', `Reached the step limit (${this.maxSteps}).`);
    if (Date.now() - this.startedAt > this.maxMs) throw new BudgetError('max_time', `Reached the time limit (${Math.round(this.maxMs / 60000)} min).`);
  }
}

/**
 * Time limits, so a chat never sits on "Hollo is reading…" for good: one model's try, the whole answer
 * (all the models it falls back to) and one tool. Overridable for tests and slow machines.
 */
const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);

export function limits(): { attemptMs: number; answerMs: number; actionMs: number } {
  return {
    attemptMs: num(process.env.HOLLO_MODEL_ATTEMPT_MS, 4 * 60_000),
    answerMs: num(process.env.HOLLO_ANSWER_DEADLINE_MS, 6 * 60_000),
    actionMs: num(process.env.HOLLO_ACTION_DEADLINE_MS, 3 * 60_000),
  };
}

export class DeadlineError extends Error {
  constructor(what: string, ms: number) {
    super(`${what} took too long (over ${Math.round(ms / 1000)} s)`);
    this.name = 'DeadlineError';
  }
}

/** The promise, or a DeadlineError after `ms` (the work itself is left to finish or fail on its own) */
export function withDeadline<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DeadlineError(what, ms)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

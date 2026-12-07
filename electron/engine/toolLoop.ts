/**
 * Several tool rounds in one answer: search → read → act.
 *
 * The first round (the model's own [[ORION_ACTION]] tags) runs in main.ts as before. This loop
 * then shows the model the results and lets it ask for more, up to `maxRounds` rounds of tools in
 * all. It stops when the model answers without new actions, when an action needs your OK (it is
 * returned as pending and shown as a card, never run here), or at the round limit (the last call
 * may not act, so it has to answer).
 *
 * Everything that touches the app is passed in, so the loop itself can be tested without it.
 */

export interface LoopAction {
  connector: string;
  action: string;
  params: Record<string, unknown>;
}

export interface LoopResult {
  connectorId: string;
  action: string;
  status: string;
  summary: string;
  data?: unknown;
}

export interface ToolLoopDeps<A extends LoopAction, R extends LoopResult> {
  /** Ask the model to continue from all results so far. `canAct` false: it must answer now. */
  followUp: (results: R[], canAct: boolean, round: number) => Promise<string>;
  extract: (raw: string) => { cleanText: string; actions: A[] };
  /** Normalizes and filters actions (privacy rules, unknown tools); notes are shown to the user */
  prepare: (actions: A[]) => { ready: A[]; notes: string[] };
  /** `results`: everything the model has seen so far (what it read can make a write need your OK) */
  needsConfirmation: (action: A, results: R[]) => boolean;
  execute: (actions: A[]) => Promise<R[]>;
  maxRounds?: number;
}

export interface ToolLoopOutcome<A, R> {
  text: string;
  /** Results of the rounds this loop ran (not the first round) */
  executed: R[];
  /** Actions that wait for your OK; the loop stopped at them */
  pending: A[];
  notes: string[];
  /** Tool rounds in all, the first one included */
  rounds: number;
}

const keyOf = (a: LoopAction) => `${a.connector}.${a.action}:${JSON.stringify(a.params ?? {})}`;

export async function continueWithTools<A extends LoopAction, R extends LoopResult>(
  firstActions: A[],
  firstResults: R[],
  deps: ToolLoopDeps<A, R>
): Promise<ToolLoopOutcome<A, R>> {
  const maxRounds = Math.max(1, deps.maxRounds ?? 4);
  const all: R[] = [...firstResults];
  const executed: R[] = [];
  const notes: string[] = [];
  // The same call twice would only loop: a repeated action is treated as "no new action"
  const seen = new Set(firstActions.map(keyOf));
  let rounds = 1;
  for (;;) {
    const canAct = rounds < maxRounds;
    const raw = await deps.followUp(all, canAct, rounds + 1);
    const { cleanText, actions } = deps.extract(raw);
    if (!canAct || actions.length === 0) return { text: cleanText || (actions.length ? '' : raw), executed, pending: [], notes, rounds };
    const { ready, notes: more } = deps.prepare(actions);
    notes.push(...more);
    const fresh = ready.filter((a) => !seen.has(keyOf(a)));
    if (fresh.length === 0) return { text: cleanText, executed, pending: [], notes, rounds };
    fresh.forEach((a) => seen.add(keyOf(a)));
    const pending = fresh.filter((a) => deps.needsConfirmation(a, all));
    if (pending.length) return { text: cleanText, executed, pending, notes, rounds };
    const results = await deps.execute(fresh);
    executed.push(...results);
    all.push(...results);
    rounds += 1;
  }
}

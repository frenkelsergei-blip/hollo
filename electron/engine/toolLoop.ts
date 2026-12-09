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

/**
 * A reply that only says it is about to look ("Let me check what you have today…", "בוא אבדוק מה
 * יש לך היום…") and stops. After the tools ran, the model must still be asked for the answer.
 */
const PREAMBLE_EN = /\b(let me (check|see|look|find|pull|get|fetch|search)|i'?ll (check|look|fetch|find|search|pull)|i will (check|look|fetch|find|search)|checking( now)?|fetching|looking (it )?up|one moment|just a (sec|moment))\b/i;
const PREAMBLE_HE = /(בוא(?:י)? (?:א|נ)(?:בדוק|ראה|חפש|סתכל)|אני (?:בודק|בודקת|מחפש|מחפשת)|רק (?:רגע|שנייה|שניה)|(?:^|\s)(?:אבדוק|אחפש|אסתכל|אציץ|נבדוק|נראה|בודק|בודקת)(?=[\s.,…:!]|$)|רגע,? )/;

export function looksLikePreamble(text: string): boolean {
  const t = (text || '').trim();
  if (!t) return true;
  // A real answer is longer than a sentence or two; a short line ending in ":" or "…" is a lead-in
  if (t.length > 220) return false;
  return PREAMBLE_EN.test(t) || PREAMBLE_HE.test(t) || /(?:[:…]|\.\.\.)\s*$/.test(t);
}

/**
 * After the first round of tools: does the model need to see the results and answer again?
 * A read whose data the extension already put in the prompt this turn (its chat context) is the
 * one case where the first reply can stand, and only when that reply is a real answer.
 */
export function needsToolFollowup(
  executed: LoopResult[],
  replyText: string,
  opts: { readAction: RegExp; alwaysFollow?: (r: LoopResult) => boolean; dataAlreadyInPrompt?: (r: LoopResult) => boolean }
): boolean {
  if (looksLikePreamble(replyText)) return executed.length > 0;
  if (executed.some((r) => opts.alwaysFollow?.(r))) return true;
  return executed.some((r) => r.status === 'ok' && r.data != null && opts.readAction.test(r.action) && !opts.dataAlreadyInPrompt?.(r));
}

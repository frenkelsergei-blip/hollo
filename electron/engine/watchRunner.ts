/**
 * Runs the watches (see watches.ts): every minute it looks for one that is due, checks it with a web
 * search (or Claude Code deep research, when the watch asks for it and it is available), lets a model
 * judge the condition, and alerts you on the computer and in your Telegram chat when it is met.
 *
 * One check at a time, so watches never pile up searches and model calls in the background.
 */
import { getStore } from '../store';
import type { ChatMessage, HolloAppState, Watch, WatchCheck } from '../types';
import { executeConnectorAction } from '../connectors/registry';
import { quickComplete } from './modelRouter';
import { deepResearch, deepResearchAvailable, wantsDeepResearch } from './deepResearch';
import {
  PLAN_SYSTEM, alertText, applyCheck, expireWatches, fallbackPlan, isDue, judgeInput, judgeSystem, newWatch, parseEvery,
  parsePlan, parseVerdict, type Verdict, type WatchPlan,
} from './watches';

const BRIEFINGS_ID = 'conv-briefings';

export interface WatchDeps {
  onChange: () => void;
  /** A condition was met: show it (notification, voice…) */
  onAlert: (watch: Watch, text: string) => void;
}

let deps: WatchDeps | null = null;
let timer: NodeJS.Timeout | null = null;
let checking: string | null = null;

const watchesOf = (state: HolloAppState) => state.watches || [];

export function findWatch(idOrTitle: string): Watch | undefined {
  const key = idOrTitle.trim().toLowerCase();
  const all = watchesOf(getStore().getState());
  return all.find((w) => w.id === idOrTitle) || all.find((w) => w.title.toLowerCase() === key)
    || (key.length >= 3 ? all.find((w) => w.title.toLowerCase().includes(key) || w.goal.toLowerCase().includes(key)) : undefined);
}

/** Turn your words into a watch (a model writes the plan; without one, a plain search of your words). */
export async function createWatch(request: string, opts: { conversationId?: string; everyMinutes?: number; deep?: boolean; untilHit?: boolean } = {}): Promise<Watch> {
  const state = getStore().getState();
  const raw = await quickComplete(state, PLAN_SYSTEM, request, 30000, 'local', (t) => parsePlan(t) !== null, { internalContext: true, localTries: 1 })
    .catch(() => null);
  const plan: WatchPlan = (raw && parsePlan(raw)) || fallbackPlan(request);
  // Deep research costs money on every check: only when you ask for it ("לעומק", "deep research")
  plan.deep = opts.deep ?? wantsDeepResearch(request);
  if (opts.untilHit !== undefined) plan.untilHit = opts.untilHit;
  if (plan.deep && !deepResearchAvailable(state)) plan.deep = false;
  const watch = newWatch(request, plan, {
    conversationId: opts.conversationId,
    everyMinutes: opts.everyMinutes ?? parseEvery(request) ?? undefined,
  });
  getStore().updateState((d) => {
    d.watches = [watch, ...(d.watches || [])].slice(0, 100);
  });
  deps?.onChange();
  // The first check right away, so you see the current state now and not in six hours
  setTimeout(() => void checkWatch(watch.id).catch(() => undefined), 1500);
  return watch;
}

export function updateWatch(id: string, patch: Partial<Pick<Watch, 'status' | 'everyMinutes' | 'untilHit' | 'deep' | 'title' | 'condition' | 'query'>>): Watch | null {
  let out: Watch | null = null;
  getStore().updateState((d) => {
    const w = (d.watches || []).find((x) => x.id === id);
    if (!w) return;
    Object.assign(w, patch);
    if (patch.status === 'active') {
      w.doneReason = undefined;
      // Turning a finished watch back on gives it a fresh month and lets it alert again
      if (!w.expiresAt || w.expiresAt < Date.now() + 86400_000) w.expiresAt = Date.now() + 30 * 86400_000;
      w.alertedAt = undefined;
      w.alertedValue = undefined;
    }
    if (patch.status === 'done') w.doneReason = 'stopped';
    out = { ...w };
  });
  deps?.onChange();
  return out;
}

export function deleteWatch(id: string): boolean {
  let removed = false;
  getStore().updateState((d) => {
    const before = (d.watches || []).length;
    d.watches = (d.watches || []).filter((w) => w.id !== id);
    removed = d.watches.length < before;
  });
  deps?.onChange();
  return removed;
}

/** What the watch sees this time: search results, or a researched answer. */
async function gather(state: HolloAppState, w: Watch): Promise<{ material: string; sources: WatchCheck['sources'] } | { error: string }> {
  if (w.deep && deepResearchAvailable(state)) {
    const r = await deepResearch(state, `${w.goal}\n\nFind the current state of this. What matters: ${w.condition}`);
    if (r.ok) return { material: r.text, sources: r.sources.slice(0, 5) };
    // fall through to a plain search
  }
  if (state.connectorEnabled.web_search === false) return { error: 'Web search is turned off (Connections → Web Search).' };
  const r = await executeConnectorAction('web_search', 'search', { query: w.query, recencyDays: 14 });
  const data = r.ok ? (r.data as { formatted?: string; sources?: Array<{ title: string; url: string }> }) : null;
  if (!data?.formatted) return { error: r.summary || 'The search found nothing.' };
  return { material: data.formatted, sources: (data.sources || []).slice(0, 5) };
}

/** Check one watch now. Returns the check (and whether it alerted). */
export async function checkWatch(id: string): Promise<{ ok: boolean; check?: WatchCheck; alerted?: boolean; error?: string }> {
  if (checking === id) return { ok: false, error: 'Already checking this watch.' };
  const start = watchesOf(getStore().getState()).find((w) => w.id === id);
  if (!start) return { ok: false, error: 'Watch not found' };
  checking = id;
  try {
    const state = getStore().getState();
    const at = Date.now();
    let check: Omit<WatchCheck, 'alerted'>;
    let verdict: Verdict | undefined;
    const got = await gather(state, start).catch((err) => ({ error: err instanceof Error ? err.message : String(err) }));
    if ('error' in got) {
      check = { at, met: false, error: got.error };
    } else {
      const raw = await quickComplete(getStore().getState(), judgeSystem(start), judgeInput(start, got.material), 60000, 'local',
        (t) => parseVerdict(t) !== null, { internalContext: true }).catch(() => null);
      verdict = raw ? parseVerdict(raw) ?? undefined : undefined;
      check = verdict
        ? { at, met: verdict.met, value: verdict.value, summary: verdict.summary, sources: got.sources }
        : { at, met: false, error: 'No model could read the results (is a local model or a cloud model set up?)' };
    }
    let alerted = false;
    let snapshot: Watch | null = null;
    getStore().updateState((d) => {
      const w = (d.watches || []).find((x) => x.id === id);
      // Deleted or paused while it was checking: keep nothing
      if (!w || (w.status !== 'active' && start.status === 'active')) return;
      alerted = applyCheck(w, check, verdict);
      snapshot = { ...w };
      if (alerted) fileAlert(d, w, alertText(w, check), check);
    });
    deps?.onChange();
    if (alerted && snapshot) deps?.onAlert(snapshot, alertText(snapshot, check));
    return { ok: !check.error, check, alerted, error: check.error };
  } finally {
    checking = null;
  }
}

/** The alert also stays in Briefings, with its sources, so it's there after the banner is gone. */
function fileAlert(d: HolloAppState, w: Watch, text: string, check: Omit<WatchCheck, 'alerted'>): void {
  let conv = d.conversations.find((c) => c.id === BRIEFINGS_ID);
  const now = Date.now();
  if (!conv) {
    conv = { id: BRIEFINGS_ID, title: 'Briefings & automations', createdAt: now, updatedAt: now, messages: [] };
    d.conversations.push(conv);
  }
  const msg: ChatMessage = {
    id: `msg-watch-${crypto.randomUUID()}`,
    role: 'assistant',
    timestamp: now,
    content: text.replace(/^🔔 (.+)$/m, '🔔 **$1**').replace(/\n\[\d\] https?:\S+/g, ''),
    sources: check.sources?.length ? check.sources : undefined,
  };
  conv.messages.push(msg);
  conv.messages = conv.messages.slice(-60);
  conv.updatedAt = now;
}

export function startWatches(d: WatchDeps): void {
  deps = d;
  if (timer) return;
  const tick = () => {
    const now = Date.now();
    let expired = 0;
    getStore().updateState((draft) => {
      expired = expireWatches(draft.watches || [], now).length;
    });
    if (expired) deps?.onChange();
    if (checking) return;
    const state = getStore().getState();
    // The one waiting longest goes first
    const due = watchesOf(state).filter((w) => isDue(w, now)).sort((a, b) => (a.lastCheckedAt || 0) - (b.lastCheckedAt || 0))[0];
    if (due) void checkWatch(due.id).catch((err) => console.warn('[Hollo watches]', due.title, err));
  };
  timer = setInterval(tick, 60_000);
  setTimeout(tick, 20_000);
}

export function stopWatches(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

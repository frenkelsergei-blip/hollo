/**
 * Runs the watches (see watches.ts): every minute it looks for one that is due, checks it with a web
 * search (or Claude Code deep research, when the watch asks for it and it is available), lets a model
 * judge the condition, and alerts you on the computer and in your Telegram chat when it is met.
 *
 * One check at a time, so watches never pile up searches and model calls in the background.
 */
import { helperMayReport } from './suggestions';
import { withUsage } from './usageLog';
import { getStore } from '../store';
import type { ChatMessage, Helper, HelperReport, HolloAppState, Watch, WatchCheck } from '../types';
import { executeConnectorAction } from '../connectors/registry';
import { quickComplete, quickLocalComplete } from './modelRouter';
import { invokeModel } from './providers';
import { canUseModel, isLocalProvider } from './modelMode';
import { assistantNameOf } from './persona';
import { addNote, helperBadge, personaLines, reportLine, shouldReport } from './helpers';
import { readChatsForHelper } from '../private/inbox';
import { deepResearch, deepResearchAvailable, wantsDeepResearch } from './deepResearch';
import { featureMode } from './capabilities';
import {
  planInLanguage, planSystem, alertText, overLimit, applyCheck, expireWatches, fallbackPlan, isDue, judgeInput, judgeSystem, newWatch, parseEvery,
  parsePlan, parseVerdict, type Verdict, type WatchPlan,
} from './watches';

const BRIEFINGS_ID = 'conv-briefings';

export interface WatchDeps {
  onChange: () => void;
  /** A condition was met: show it (notification, voice…) */
  onAlert: (watch: Watch, text: string) => void;
  /** A helper reported to Hollo (alerted: it found what it was looking for, so it may notify) */
  onHelperReport?: (helper: Helper, watch: Watch | undefined, text: string, alerted: boolean) => void;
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
export async function createWatch(request: string, opts: { conversationId?: string; everyMinutes?: number; deep?: boolean; untilHit?: boolean; helperId?: string; chats?: string[] } = {}): Promise<Watch> {
  const state = getStore().getState();
  const chats = opts.chats?.filter(Boolean).slice(0, 5) || [];
  const accept = (t: string) => {
    const p = parsePlan(t);
    return p !== null && planInLanguage(p, request);
  };
  const system = planSystem(request);
  // A job about your chats may name people and groups: it is planned on this computer only
  const raw = await (chats.length
    ? quickLocalComplete(state, system, request, 30000).then((t) => (t && accept(t) ? t : null))
    : quickComplete(state, system, request, 30000, 'local', accept, { internalContext: true, localTries: 1 })
  ).catch(() => null);
  const plan: WatchPlan = (raw && parsePlan(raw)) || fallbackPlan(request);
  // Deep research costs money on every check: only when you ask for it ("לעומק", "deep research")
  plan.deep = chats.length ? false : opts.deep ?? wantsDeepResearch(request);
  if (opts.untilHit !== undefined) plan.untilHit = opts.untilHit;
  if (plan.deep && !deepResearchAvailable(state)) plan.deep = false;
  const watch = newWatch(request, plan, {
    conversationId: opts.conversationId,
    // Chats are read on this computer, so they can be read often
    everyMinutes: opts.everyMinutes ?? parseEvery(request) ?? (chats.length ? 30 : undefined),
  });
  if (opts.helperId) watch.helperId = opts.helperId;
  if (chats.length) {
    watch.chats = chats;
    // From now on: a new helper doesn't report what was said before you made it
    watch.chatCursor = Object.fromEntries(chats.map((c) => [c, Date.now()]));
  }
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
type Gathered = { material: string; sources: WatchCheck['sources']; cursors?: Record<string, number>; nothingNew?: boolean };

async function gather(state: HolloAppState, w: Watch): Promise<Gathered | { error: string }> {
  if (w.chats?.length) {
    const r = await readChatsForHelper(state, w.chats, w.chatCursor || {});
    if (r.skipped.length === w.chats.length) return { error: 'Hollo can\'t read these chats now (WhatsApp / Telegram is off in Privacy, or the chat is turned off).' };
    return { material: r.material, sources: [], cursors: r.cursors, nothingNew: r.count === 0 };
  }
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
  // usage log: a helper's watch counts as the helper's work
  const owner = watchesOf(getStore().getState()).find((w) => w.id === id);
  return withUsage({ feature: owner?.helperId ? 'helpers' : 'watches' }, () => checkWatchNow(id));
}

async function checkWatchNow(id: string): Promise<{ ok: boolean; check?: WatchCheck; alerted?: boolean; error?: string }> {
  if (checking === id) return { ok: false, error: 'Already checking this watch.' };
  const start = watchesOf(getStore().getState()).find((w) => w.id === id);
  if (!start) return { ok: false, error: 'Watch not found' };
  checking = id;
  try {
    const state = getStore().getState();
    const at = Date.now();
    let check: Omit<WatchCheck, 'alerted'>;
    let verdict: Verdict | undefined;
    let cursors: Record<string, number> | undefined;
    let quiet = false;
    const got = await gather(state, start).catch((err) => ({ error: err instanceof Error ? err.message : String(err) }));
    if ('error' in got) {
      check = { at, met: false, error: got.error };
    } else if (got.nothingNew) {
      // Nothing new in the chats: no model call, and nothing to report
      cursors = got.cursors;
      quiet = true;
      check = { at, met: false, value: start.lastValue, summary: start.lang === 'he' ? 'אין הודעות חדשות' : 'No new messages' };
    } else {
      cursors = got.cursors;
      const priv = Boolean(start.chats?.length);
      const now = getStore().getState();
      const helper = start.helperId ? (now.helpers || []).find((h) => h.id === start.helperId) : undefined;
      const system = judgeSystem(start, helper ? personaLines(helper, assistantNameOf(now)) : []);
      const accept = (t: string) => parseVerdict(t) !== null;
      const input = judgeInput(start, got.material);
      // Your chats are read by models on this computer only
      const raw = await (helper
        ? helperComplete(now, priv ? { ...helper, localOnly: true } : helper, system, input, accept)
        : priv
          ? localJudge(now, system, input, accept)
          : quickComplete(now, system, input, 60000, 'local', accept, { internalContext: true })
      ).catch(() => null);
      verdict = raw ? parseVerdict(raw) ?? undefined : undefined;
      // Small models slip on "is 947 under 900": a found price over the limit is not a hit
      const over = verdict?.met ? overLimit(start.condition, verdict.value, verdict.summary) : null;
      if (verdict && over) verdict = { ...verdict, met: false, summary: `${verdict.summary} (${over})` };
      check = verdict
        ? { at, met: verdict.met, value: verdict.value, summary: verdict.summary, sources: got.sources }
        : { at, met: false, error: priv ? 'No model on this computer could read the messages (is LM Studio or Ollama running?)' : 'No model could read the results (is a local model or a cloud model set up?)' };
    }
    let alerted = false;
    let snapshot: Watch | null = null;
    let report: { helper: Helper; text: string } | null = null;
    getStore().updateState((d) => {
      const w = (d.watches || []).find((x) => x.id === id);
      // Deleted or paused while it was checking: keep nothing
      if (!w || (w.status !== 'active' && start.status === 'active')) return;
      // The cursor only moves when the messages were really read (a model judged them, or there were none)
      if (cursors && (quiet || verdict)) w.chatCursor = { ...(w.chatCursor || {}), ...cursors };
      if (quiet) {
        w.lastCheckedAt = at;
        snapshot = { ...w };
        return;
      }
      alerted = applyCheck(w, check, verdict);
      snapshot = { ...w };
      const helper = w.helperId ? (d.helpers || []).find((h) => h.id === w.helperId) : undefined;
      if (helper) {
        report = helperAfterCheck(d, helper, w, check, verdict, alerted);
      } else if (alerted) {
        fileAlert(d, w, alertText(w, check), check);
      }
    });
    deps?.onChange();
    const r = report as { helper: Helper; text: string } | null;
    if (r && snapshot) deps?.onHelperReport?.(r.helper, snapshot, r.text, alerted);
    else if (alerted && snapshot) deps?.onAlert(snapshot, alertText(snapshot, check));
    return { ok: !check.error, check, alerted, error: check.error };
  } finally {
    checking = null;
  }
}

async function localJudge(state: HolloAppState, system: string, user: string, accept: (t: string) => boolean): Promise<string | null> {
  for (let i = 0; i < 2; i++) {
    const out = await quickLocalComplete(state, system, user, 60000);
    if (out && accept(out)) return out;
  }
  return null;
}

/**
 * A helper's model: the one you chose for it, when it can run here (a helper that reads private chats
 * only gets models on this computer); else Hollo's own choice, local first.
 */
async function helperComplete(state: HolloAppState, helper: Helper, system: string, user: string, accept: (t: string) => boolean): Promise<string | null> {
  const model = helper.modelId ? state.models.find((m) => m.id === helper.modelId && m.enabled) : undefined;
  if (model && (!helper.localOnly || isLocalProvider(model.provider)) && canUseModel(state, model, Boolean(helper.localOnly))) {
    try {
      const r = await invokeModel(model, [{ role: 'system', content: system }, { role: 'user', content: user }], state.credentials, [], 'low');
      if (r.text && accept(r.text)) return r.text;
    } catch {
      // offline or over its limit: Hollo's own choice below
    }
  }
  if (helper.localOnly) {
    for (let i = 0; i < 2; i++) {
      const out = await quickLocalComplete(state, system, user, 60000);
      if (out && accept(out)) return out;
    }
    return null;
  }
  return quickComplete(state, system, user, 60000, 'local', accept, { internalContext: true });
}

/** After a helper's check: its notebook, its report, and Hollo passing it on in the chat (mutates the draft). */
function helperAfterCheck(d: HolloAppState, helper: Helper, w: Watch, check: Omit<WatchCheck, 'alerted'>, verdict: Verdict | undefined, alerted: boolean): { helper: Helper; text: string } | null {
  if (check.error) return null;
  const prevNote = helper.notes[0]?.text;
  addNote(helper, verdict?.note || (check.value && check.value !== prevNote ? check.value : undefined), check.at);
  if (helper.status !== 'active' || !shouldReport(helper, alerted, true) || !helperMayReport(d.suggestionPrefs, helper.id, alerted)) {
    // Quiet helpers ("in the morning brief") keep what they found for the brief
    if (alerted) helper.lastReport = toReport(w, check);
    return null;
  }
  const rep = toReport(w, check);
  helper.lastReport = rep;
  const text = reportLine(helper, rep, alerted);
  postReport(d, helper, rep, text, alerted);
  return { helper: { ...helper }, text };
}

function toReport(w: Watch, check: Omit<WatchCheck, 'alerted'>): HelperReport {
  return { at: check.at, jobId: w.id, jobTitle: w.title, value: check.value, summary: check.summary || '', sources: check.sources?.slice(0, 5) };
}

/**
 * Hollo tells you in the chat you're in (the conversation you used last, if it was in the last half
 * day), else where you made the helper, else Briefings.
 */
export function reportConversation(d: HolloAppState, helper: Helper, now = Date.now()): string {
  const open = d.conversations
    .filter((c) => !c.private && c.id !== BRIEFINGS_ID && now - c.updatedAt < 12 * 3600_000)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (open) return open.id;
  if (helper.conversationId && d.conversations.some((c) => c.id === helper.conversationId && !c.private)) return helper.conversationId;
  return BRIEFINGS_ID;
}

/**
 * A report that doesn't come from a watch (a helper's coding job ended): notebook, chat line, and the
 * usual notification. `conversationId`: where the job was asked, when it still exists.
 */
export function reportFromHelper(helperId: string, rep: HelperReport, text: string, alerted: boolean, conversationId?: string): void {
  let out: Helper | null = null;
  getStore().updateState((d) => {
    const h = (d.helpers || []).find((x) => x.id === helperId);
    if (!h) return;
    addNote(h, rep.value || rep.summary.slice(0, 160), rep.at);
    h.lastReport = rep;
    postReport(d, h, rep, text, alerted, conversationId);
    out = { ...h };
  });
  deps?.onChange();
  if (out) deps?.onHelperReport?.(out, undefined, text, alerted);
}

function postReport(d: HolloAppState, helper: Helper, rep: HelperReport, text: string, alerted: boolean, conversationId?: string): void {
  const now = Date.now();
  const id = conversationId && d.conversations.some((c) => c.id === conversationId && !c.private) ? conversationId : reportConversation(d, helper, now);
  let conv = d.conversations.find((c) => c.id === id);
  if (!conv) {
    conv = { id: BRIEFINGS_ID, title: 'Briefings & automations', createdAt: now, updatedAt: now, messages: [] };
    d.conversations.push(conv);
  }
  // A report from your chats: talking about it in this conversation stays on local models
  if (helper.localOnly || (helper.sources || []).includes('chats')) conv.localOnly = true;
  conv.messages.push({
    id: `msg-helper-${crypto.randomUUID()}`,
    role: 'assistant',
    timestamp: now,
    content: text,
    helperReport: { ...rep, ...helperBadge(helper), status: alerted ? 'reported' : 'checked' },
  });
  if (conv.id === BRIEFINGS_ID) conv.messages = conv.messages.slice(-60);
  conv.updatedAt = now;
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
    // A paused helper pauses its watches
    const paused = new Set((state.helpers || []).filter((h) => h.status !== 'active').map((h) => h.id));
    // Settings → Features: Watches off stops your watches, Helpers off stops the helpers' ones
    const featureOff = (w: Watch) => featureMode(state.capabilities, w.helperId ? 'helpers' : 'watches') === 'off';
    const due = watchesOf(state).filter((w) => isDue(w, now) && !(w.helperId && paused.has(w.helperId)) && !featureOff(w)).sort((a, b) => (a.lastCheckedAt || 0) - (b.lastCheckedAt || 0))[0];
    if (due) void checkWatch(due.id).catch((err) => console.warn('[Hollo watches]', due.title, err));
  };
  timer = setInterval(tick, 60_000);
  setTimeout(tick, 20_000);
}

export function stopWatches(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

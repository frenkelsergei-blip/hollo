/**
 * The smart inbox's mail side: every 15 minutes (when you turned it on in Settings → Messages) Hollo reads
 * the newest mail on this computer (Apple Mail on a Mac, the Outlook app on Windows) and Gmail when it is
 * connected, sorts it (engine/mailTriage.ts: rules first, then a LOCAL model) and keeps only what needs
 * you for "Needs you", the chat cards, the briefs and a notification. The rest is counted, not shown.
 *
 * Mail text goes to local models only, and is never stored: Hollo keeps the sender, the subject and its
 * own one-line "why".
 */
import { permissionMode, sourceOn } from './capabilities';
import type { HolloAppState } from '../types';
import { getStore } from '../store';
import { executeConnectorAction } from '../connectors/registry';
import { quickLocalComplete } from './modelRouter';
import { userWritesHebrew } from './recommendations';
import {
  emptyMailInbox, MailAccount, MailCategory, MailItem, MAIL_KEEP, mailId, mailTime, parseModelVerdicts, RawMail,
  ruleVerdict, toItem, triagePrompt,
} from './mailTriage';
import { localDay } from './evening';
import { cleanLine } from './scriptGuard';

const SCAN_EVERY_MS = 15 * 60_000;
const BATCH = 10;
const KEEP_SEEN = 800;

let timer: NodeJS.Timeout | null = null;
let scanning: Promise<MailItem[]> | null = null;

export function mailInboxOn(state: HolloAppState): boolean {
  // Your choice in Connections → Mail, and only while Mail is on and reading it is allowed
  return state.privacy?.mailInbox === true && sourceOn(state.capabilities, 'mail') && permissionMode(state.capabilities, 'mail.read') !== 'never';
}

/** Where mail can be read from on this computer, now */
function accountsFor(state: HolloAppState): MailAccount[] {
  const out: MailAccount[] = [];
  const computer = (process.platform === 'darwin' || process.platform === 'win32') && state.connectorEnabled.mac_system !== false && state.plugins?.['mac-apps'] !== false;
  if (computer) out.push(process.platform === 'darwin' ? 'apple' : 'outlook');
  if (state.connectorEnabled.google_workspace) out.push('gmail');
  return out;
}

async function readAccount(account: MailAccount): Promise<{ ok: boolean; mails: RawMail[]; detail: string }> {
  if (account === 'gmail') {
    const res = await executeConnectorAction('google_workspace', 'search_gmail', { query: 'in:inbox newer_than:2d -category:promotions -category:social', max: 25 }).catch((err) => ({ ok: false, summary: String(err), data: null }));
    const list = (res.ok && Array.isArray(res.data) ? res.data : []) as Array<{ id: string; from: string; subject: string; date: string; snippet: string }>;
    return { ok: res.ok, detail: res.summary, mails: list.map((m) => ({ id: m.id, from: m.from, subject: m.subject, date: m.date, preview: m.snippet, account })) };
  }
  const res = await executeConnectorAction('mac_system', 'read_mail', { count: 30 }).catch((err) => ({ ok: false, summary: String(err), data: null }));
  const list = (res.ok && Array.isArray(res.data) ? res.data : []) as Array<{ from: string; subject: string; date: string; preview: string; unread?: boolean }>;
  return { ok: res.ok, detail: res.summary, mails: list.map((m) => ({ from: m.from, subject: m.subject, date: m.date, preview: m.preview, unread: m.unread, account })) };
}

/** Reads, sorts and stores new mail. Returns what newly needs you. */
async function scanInner(): Promise<MailItem[]> {
  const store = getStore();
  const state = store.getState();
  if (!mailInboxOn(state)) return [];
  const now = Date.now();
  const box = { ...emptyMailInbox(), ...(state.mailInbox || {}) };
  const seen = new Set(box.seen);
  const fresh: RawMail[] = [];
  const statuses: typeof box.accounts = {};
  for (const account of accountsFor(state)) {
    const r = await readAccount(account);
    statuses[account] = { status: r.ok ? 'ok' : 'error', detail: r.detail.slice(0, 420), checkedAt: now };
    for (const m of r.mails) {
      // Read mail you already handled long ago is no news: only the last two days
      if (now - mailTime(m, now) > MAIL_KEEP.firstReadMs) continue;
      if (!seen.has(mailId(m))) fresh.push(m);
    }
  }

  const ctx = { vips: state.privacy?.mailVips || [] };
  const he = userWritesHebrew();
  const decided: Array<{ m: RawMail; verdict: MailItem['verdict']; category: MailCategory; why?: string; due?: string }> = [];
  const unsure: Array<{ m: RawMail; rule: ReturnType<typeof ruleVerdict> }> = [];
  for (const m of fresh) {
    const rule = ruleVerdict(m, ctx);
    if (rule.sure) decided.push({ m, verdict: rule.verdict, category: rule.category });
    else unsure.push({ m, rule });
  }
  // The rest: the local model decides, ten at a time. No local model: the rules' guess stands.
  for (let i = 0; i < unsure.length; i += BATCH) {
    const chunk = unsure.slice(i, i + BATCH);
    const { system, user } = triagePrompt(chunk.map((c) => c.m), he, new Date());
    const raw = await quickLocalComplete(store.getState(), system, user, 90_000);
    const verdicts = parseModelVerdicts(raw, chunk.length) || [];
    chunk.forEach((c, k) => {
      const v = verdicts.find((x) => x.n === k + 1);
      // A company or a no-reply address never "waits for your reply", whatever the model says
      const verdict = v ? (v.verdict === 'reply' && c.rule.category === 'notification' ? 'fyi' : v.verdict) : c.rule.verdict;
      decided.push({ m: c.m, verdict, category: v?.category || c.rule.category, why: cleanLine(v?.why || '', `${c.m.from} ${c.m.subject} ${c.m.preview || ''}`) || undefined, due: v?.due });
    });
  }

  const added: MailItem[] = [];
  const counts: Partial<Record<MailCategory, number>> = {};
  for (const d of decided) {
    if (d.verdict === 'noise' || d.verdict === 'fyi') counts[d.category] = (counts[d.category] || 0) + 1;
    if (d.verdict !== 'noise') added.push(toItem(d.m, d.verdict, d.category, { why: d.why, due: d.due }, now));
  }
  const today = localDay();
  store.updateState((s) => {
    const cur = { ...emptyMailInbox(), ...(s.mailInbox || {}) };
    const skipped = cur.skipped.date === today ? { ...cur.skipped.counts } : {};
    for (const [k, n] of Object.entries(counts) as Array<[MailCategory, number]>) skipped[k] = (skipped[k] || 0) + n;
    const known = new Set(cur.items.map((i) => i.id));
    s.mailInbox = {
      accounts: { ...cur.accounts, ...statuses },
      items: [...added.filter((i) => !known.has(i.id)), ...cur.items].filter((i) => now - i.createdAt < 7 * 86400_000).slice(0, 300),
      seen: [...decided.map((d) => mailId(d.m)), ...cur.seen].slice(0, KEEP_SEEN),
      skipped: { date: today, counts: skipped },
    };
  });
  return added.filter((i) => i.verdict === 'reply' || i.verdict === 'important');
}

/** Read the mail now (one scan at a time). */
export function scanMailInbox(): Promise<MailItem[]> {
  if (scanning) return scanning;
  scanning = scanInner()
    .catch((err) => {
      console.warn('[Hollo mail]', err instanceof Error ? err.message : err);
      return [] as MailItem[];
    })
    .finally(() => {
      scanning = null;
    });
  return scanning;
}

/** Done / not important: it leaves "Needs you" */
export function mailAction(id: string, action: 'done' | 'dismiss'): boolean {
  let found = false;
  getStore().updateState((s) => {
    const it = s.mailInbox?.items.find((i) => i.id === id);
    if (!it) return;
    it.status = action === 'done' ? 'done' : 'dismissed';
    found = true;
  });
  return found;
}

/** Scans every 15 minutes; onNew gets what newly needs you (to be announced). */
export function startMailInbox(onNew: (items: MailItem[]) => void, onChange: () => void): void {
  if (timer) return;
  const tick = () => {
    if (!mailInboxOn(getStore().getState())) return;
    void scanMailInbox().then((items) => {
      onChange();
      if (items.length) onNew(items);
    });
  };
  timer = setInterval(tick, SCAN_EVERY_MS);
  setTimeout(tick, 60_000);
}

export function stopMailInbox(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

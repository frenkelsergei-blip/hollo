/**
 * Parcel tracking — give Hollo a tracking number ("track LP00123456789012") and it follows it:
 * status on the home screen, a notification when it moves, and answers in chat.
 *
 * Uses Cainiao's public tracking (AliExpress ships through Cainiao, and it also follows the hand-off
 * to Israel Post and other local carriers). Free, no account. AliExpress ORDER numbers can't be
 * tracked without signing in — the tracking number is on the order page ("Track order").
 */
import { holloNotification } from '../notify';
import { Notification } from 'electron';
import { getStore } from '../store';
import { TrackedPackage } from '../types';

const CHECK_EVERY_MS = 3 * 3600_000;
let timer: NodeJS.Timeout | null = null;
let onChange: (() => void) | null = null;
let onOpen: (() => void) | null = null;

/** Tracking numbers: UPU format (RS123456789NL), Cainiao (LP…), and other long carrier codes with letters+digits */
const TRACKING_RE = /\b(?:[A-Z]{2}\d{9}[A-Z]{2}|LP\d{12,16}|CN\d{12,16}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{12,30})\b/g;
const ABOUT_PARCELS = /(\btrack(?:ing)?\b|parcel|package|shipment|aliexpress|עלי ?אקספרס|אלי ?אקספרס|מעקב משלוח|חבילה|חבילות|משלוח|משלוחים)/i;
/** AliExpress order numbers: 16+ digits, no letters */
const ORDER_RE = /\b\d{15,19}\b/g;

export function findTrackingNumbers(text: string): string[] {
  return Array.from(new Set((text.toUpperCase().match(TRACKING_RE) || []).filter((n) => !/^\d+$/.test(n))));
}

export function isParcelQuestion(text: string): boolean {
  return ABOUT_PARCELS.test(text) || findTrackingNumbers(text).length > 0 && /track|מעקב|תעקוב|תבדוק/i.test(text);
}

interface CainiaoDetail {
  time?: number;
  timeStr?: string;
  desc?: string;
  standerdDesc?: string;
  descTitle?: string;
}
interface CainiaoModule {
  mailNo: string;
  status?: string;
  statusDesc?: string;
  detailList?: CainiaoDetail[];
}

/** Look up to 10 numbers at once. Returns what the carrier knows (empty events = not in the system yet). */
async function lookup(numbers: string[]): Promise<Map<string, Pick<TrackedPackage, 'status' | 'lastEventAt' | 'delivered' | 'events' | 'error'>>> {
  const out = new Map<string, Pick<TrackedPackage, 'status' | 'lastEventAt' | 'delivered' | 'events' | 'error'>>();
  const url = `https://global.cainiao.com/global/detail.json?mailNos=${numbers.map(encodeURIComponent).join(',')}&lang=en-US`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Tracking service HTTP ${res.status}`);
  const data = (await res.json()) as { success?: boolean; module?: CainiaoModule[] };
  for (const m of data.module || []) {
    const events = (m.detailList || [])
      .map((d) => ({ at: Number(d.time) || Date.parse(String(d.timeStr || '').replace(' ', 'T')) || 0, text: String(d.standerdDesc || d.desc || d.descTitle || '').trim() }))
      .filter((e) => e.text)
      .sort((a, b) => b.at - a.at);
    const delivered = /deliver(ed|y success)|signed|picked up by recipient|נמסר/i.test(`${m.status || ''} ${m.statusDesc || ''} ${events[0]?.text || ''}`) && !/out for delivery|delivering/i.test(events[0]?.text || '');
    out.set(m.mailNo.toUpperCase(), {
      status: events[0]?.text || m.statusDesc || (events.length === 0 ? 'Not in the tracking system yet — usually shows up 1–3 days after shipping' : 'In transit'),
      lastEventAt: events[0]?.at || 0,
      delivered,
      events: events.slice(0, 8),
      error: undefined,
    });
  }
  return out;
}

function notifyMoves(moved: TrackedPackage[]): void {
  if (moved.length === 0 || !Notification.isSupported()) return;
  const quiet = getStore().getState().privacy;
  const h = new Date().getHours() * 60 + new Date().getMinutes();
  const mins = (t: string) => (parseInt(t.split(':')[0], 10) || 0) * 60 + (parseInt(t.split(':')[1], 10) || 0);
  const a = mins(quiet.quietFrom);
  const b = mins(quiet.quietTo);
  if (a <= b ? h >= a && h < b : h >= a || h < b) return;
  const p = moved[0];
  holloNotification({
    title: moved.length === 1 ? p.label || 'Your package' : `${moved.length} packages moved`,
    body: moved.length === 1 ? p.status : moved.map((m) => `${m.label || m.number}: ${m.status}`).join('\n'),
    onClick: () => onOpen?.(),
  });
}

/** Refresh the given (or all undelivered) packages. */
export async function refreshPackages(numbers?: string[], opts: { notify?: boolean } = {}): Promise<TrackedPackage[]> {
  const store = getStore();
  const targets = (numbers || store.getState().packages.filter((p) => !p.delivered).map((p) => p.number)).slice(0, 40);
  const moved: TrackedPackage[] = [];
  for (let i = 0; i < targets.length; i += 10) {
    const batch = targets.slice(i, i + 10);
    let found: Awaited<ReturnType<typeof lookup>>;
    try {
      found = await lookup(batch);
    } catch (err) {
      store.updateState((d) => {
        for (const p of d.packages) if (batch.includes(p.number)) p.error = (err as Error).message;
      });
      continue;
    }
    store.updateState((d) => {
      for (const p of d.packages) {
        const f = found.get(p.number);
        if (!f) continue;
        const changed = f.lastEventAt > p.lastEventAt && p.checkedAt > 0;
        Object.assign(p, f, { checkedAt: Date.now() });
        if (changed) moved.push({ ...p });
      }
    });
  }
  onChange?.();
  if (opts.notify) notifyMoves(moved);
  const set = new Set(targets);
  return store.getState().packages.filter((p) => set.has(p.number));
}

/** Start following these numbers (and look them up now). */
export async function addPackages(numbers: string[], label?: string): Promise<TrackedPackage[]> {
  const store = getStore();
  const fresh = numbers.map((n) => n.toUpperCase()).filter((n) => !store.getState().packages.some((p) => p.number === n));
  if (fresh.length) {
    store.updateState((d) => {
      d.packages.unshift(
        ...fresh.map((number) => ({ number, label, addedAt: Date.now(), checkedAt: 0, status: 'Checking…', lastEventAt: 0, delivered: false, events: [] }))
      );
    });
  }
  return refreshPackages(numbers.map((n) => n.toUpperCase()));
}

export function removePackage(number: string): void {
  getStore().updateState((d) => {
    d.packages = d.packages.filter((p) => p.number !== number);
  });
  onChange?.();
}

/** Chat: add any tracking numbers in the message and describe all followed parcels. */
export async function parcelContextFor(prompt: string): Promise<string> {
  const numbers = findTrackingNumbers(prompt);
  if (numbers.length) await addPackages(numbers);
  else await refreshPackages();
  const all = getStore().getState().packages;
  const orderNumbers = (prompt.match(ORDER_RE) || []).filter((n) => !numbers.includes(n));
  const lines = ['Parcel tracking (live, from the carrier):'];
  if (all.length === 0) lines.push('- No packages followed yet. The user can paste tracking numbers and Hollo will follow them.');
  for (const p of all.slice(0, 15)) {
    const when = p.lastEventAt ? new Date(p.lastEventAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    lines.push(`- ${p.number}${p.label ? ` (${p.label})` : ''}: ${p.delivered ? 'DELIVERED — ' : ''}${p.status}${when ? ` [${when}]` : ''}${p.error ? ` (lookup failed: ${p.error})` : ''}`);
  }
  if (numbers.length) lines.push(`Just added for following: ${numbers.join(', ')}. Hollo checks every few hours and notifies when they move.`);
  if (orderNumbers.length) {
    lines.push(
      `The message also has ${orderNumbers.length === 1 ? 'a number that looks like an AliExpress ORDER number' : 'numbers that look like AliExpress ORDER numbers'} (${orderNumbers.join(', ')}). Orders can't be tracked without signing in to AliExpress — ask the user for the tracking number instead (AliExpress app → Orders → the order → "Track order"; it usually starts with LP or looks like RS123456789CN).`
    );
  }
  return lines.join('\n');
}

export function startPackageTracker(handlers: { onChange: () => void; onOpen: () => void }): void {
  onChange = handlers.onChange;
  onOpen = handlers.onOpen;
  if (timer) return;
  setTimeout(() => void refreshPackages(undefined, { notify: true }).catch(() => undefined), 60_000);
  timer = setInterval(() => void refreshPackages(undefined, { notify: true }).catch(() => undefined), CHECK_EVERY_MS);
}

export function stopPackageTracker(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

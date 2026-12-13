/**
 * What Hollo offers for something it found in a group: a reminder, a calendar event, or both. Works out
 * a sensible time for the reminder (the evening before), which you can change before saying yes.
 * Pure: no Electron, no storage, so the renderer and the tests use it too.
 */

export interface OfferItem {
  kind: string;
  title: string;
  detail?: string;
  chatName: string;
  source: string;
  event?: { title: string; date?: string; time?: string };
  due?: string;
}

export type OfferAction = 'remind' | 'calendar' | 'both';

const EVENING_HOUR = 19;
const MORNING_HOUR = 8;
const HOUR = 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-17 19:00", local time */
export function localStamp(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "2026-12-17 19:00" or "2026-12-17T19:00" → ms, or null when it isn't a real time */
export function parseStamp(raw: unknown): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h, min] = m.slice(1).map(Number);
  const at = new Date(y, mo - 1, d, h, min);
  return at.getMonth() === mo - 1 && at.getDate() === d && at.getHours() === h && at.getMinutes() === min ? at.getTime() : null;
}

/** Group events and notes get the offer; replies and deals have their own buttons */
export function canOffer(item: Pick<OfferItem, 'kind'>): boolean {
  return item.kind === 'group_event' || item.kind === 'group_note';
}

/** The day it is about, when the message named one (a note's due day counts too) */
export function offerDay(item: OfferItem): string | undefined {
  const day = item.event?.date || item.due;
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
}

/**
 * When to remind: the evening before; when that has gone by, an hour before the event (or that
 * morning); else in an hour. With no day: this evening, or tomorrow morning when it is already late.
 */
export function suggestRemindAt(item: OfferItem, now = Date.now()): number {
  const soon = now + 5 * 60_000;
  const day = offerDay(item);
  const at = (d: Date, plusDays: number, hour: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, hour).getTime();
  if (!day) {
    const today = new Date(now);
    const evening = at(today, 0, EVENING_HOUR);
    return evening > soon ? evening : at(today, 1, MORNING_HOUR);
  }
  const d = new Date(`${day}T00:00`);
  const start = item.event?.time ? parseStamp(`${day} ${item.event.time.padStart(5, '0')}`) : null;
  const options = [at(d, -1, EVENING_HOUR), ...(start !== null ? [start - HOUR] : [at(d, 0, MORNING_HOUR)])];
  return options.find((t) => t > soon) ?? Math.ceil((now + HOUR) / 60_000) * 60_000;
}

/** The event to add, or null when the message gave no day */
export function offerEvent(item: OfferItem): { title: string; date: string; time?: string } | null {
  const date = offerDay(item);
  return date ? { title: item.event?.title || item.title, date, time: item.event?.time } : null;
}

/** What goes in the notes, so you know where it came from */
export function offerNotes(item: OfferItem, sourceLabel: string): string {
  return [item.detail, `${sourceLabel} · ${item.chatName}`].filter(Boolean).join('\n');
}

// ---------- WhatsApp access lost ----------

/**
 * Tell you once when macOS stops letting Hollo read WhatsApp (typically after an update), and only
 * if it could read it before: someone who never gave access already sees the steps in Settings.
 */
export function shouldAlertAccessLost(o: { status: string; hadChats: boolean; alertedAt?: number; notify: boolean; quiet: boolean }): boolean {
  return o.status === 'needs_access' && o.hadChats && !o.alertedAt && o.notify && !o.quiet;
}

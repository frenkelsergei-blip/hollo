/**
 * What a plugin's screen may ask Hollo to do beyond reading: show a notification (`notify`) and keep
 * reminders that come even when the screen is closed (`remind`), and keep calendars of its own (`calendar`). A plugin names them in its manifest
 * ("capabilities": ["notify", "remind"]), the review before Install says so, and a screen gets only
 * what it named. Its reminders are its own: it lists and cancels those, never yours.
 * Pure apart from the deps, so it is tested.
 */
import type { Reminder } from '../types';

export const PLUGIN_CAPABILITIES = ['notify', 'remind', 'calendar'] as const;
export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number];

/** Notifications a plugin may show in 10 minutes, and reminders it may keep waiting */
export const NOTIFY_PER_10_MIN = 6;
export const MAX_PLUGIN_REMINDERS = 30;

export interface CapabilityPlugin {
  id: string;
  name: string;
  capabilities?: string[];
}

export interface CapabilityDeps {
  now: number;
  notify(title: string, body: string): void;
  createReminder(params: Record<string, unknown>): Reminder | { error: string };
  reminders(): Reminder[];
  cancelReminder(id: string): Reminder | null;
}

export type CapabilityResult = { ok: true; data?: unknown } | { ok: false; error: string };

const recent = new Map<string, number[]>();

/** For tests: forget the notification counts */
export function resetCapabilityLimits(): void {
  recent.clear();
}

const clip = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The reminder params a screen may pass (the rest is dropped) */
const REMIND_KEYS = ['text', 'at', 'minutesBefore', 'inMinutes', 'repeat', 'days', 'everyMinutes', 'everyHours', 'until'];

export function runCapability(plugin: CapabilityPlugin, request: unknown, deps: CapabilityDeps): CapabilityResult {
  const r = request && typeof request === 'object' && !Array.isArray(request) ? (request as Record<string, unknown>) : {};
  const op = String(r.op || '');
  const has = (c: PluginCapability) => (plugin.capabilities || []).includes(c);
  const own = () => deps.reminders().filter((x) => x.pluginId === plugin.id && x.status === 'scheduled');

  if (op === 'notify') {
    if (!has('notify')) return { ok: false, error: `${plugin.name} didn't ask to show notifications ("capabilities": ["notify"] in its plugin.json).` };
    const title = clip(r.title, 80);
    const body = clip(r.body, 240);
    if (!title && !body) return { ok: false, error: 'A notification needs a title or a body.' };
    const times = (recent.get(plugin.id) || []).filter((t) => deps.now - t < 10 * 60_000);
    if (times.length >= NOTIFY_PER_10_MIN) return { ok: false, error: `Too many notifications: at most ${NOTIFY_PER_10_MIN} in 10 minutes.` };
    recent.set(plugin.id, [...times, deps.now]);
    deps.notify(title || plugin.name, body);
    return { ok: true };
  }

  if (op === 'remind' || op === 'reminders' || op === 'cancel') {
    if (!has('remind')) return { ok: false, error: `${plugin.name} didn't ask to set reminders ("capabilities": ["remind"] in its plugin.json).` };
    if (op === 'reminders') return { ok: true, data: own().map((x) => ({ id: x.id, text: x.text, at: new Date(x.at).toISOString(), ...(x.repeat ? { repeat: x.repeat } : {}) })) };
    if (op === 'cancel') {
      const id = clip(r.id, 80);
      if (!own().some((x) => x.id === id)) return { ok: false, error: 'No reminder of this plugin with that id.' };
      deps.cancelReminder(id);
      return { ok: true };
    }
    if (own().length >= MAX_PLUGIN_REMINDERS) return { ok: false, error: `A plugin can keep at most ${MAX_PLUGIN_REMINDERS} reminders. Cancel some first.` };
    const params: Record<string, unknown> = {};
    const given = r.reminder && typeof r.reminder === 'object' ? (r.reminder as Record<string, unknown>) : r;
    for (const k of REMIND_KEYS) if (given[k] !== undefined) params[k] = given[k];
    const made = deps.createReminder(params);
    if ('error' in made) return { ok: false, error: made.error };
    return { ok: true, data: { id: made.id, text: made.text, at: new Date(made.at).toISOString() } };
  }

  return { ok: false, error: `Unknown request "${op.slice(0, 30)}".` };
}

/**
 * A calendar request from a screen (`hollo.calendar.set(name, events)`, `.list()`, `.remove(name)`):
 * checked here, run by the Hollo calendar (calendarHub.ts). null when it isn't a calendar request.
 * The app's calendars are its own: it sees and changes only those, you show, hide and copy them.
 */
export type CalendarRequest = { op: 'set'; name: string; events: unknown; color?: string } | { op: 'list' } | { op: 'remove'; name: string };
export function calendarRequest(plugin: CapabilityPlugin, request: unknown): CalendarRequest | { error: string } | null {
  const r = request && typeof request === 'object' && !Array.isArray(request) ? (request as Record<string, unknown>) : {};
  const op = String(r.op || '');
  if (!op.startsWith('calendar.')) return null;
  if (!(plugin.capabilities || []).includes('calendar')) return { error: `${plugin.name} didn't ask to keep a calendar ("capabilities": ["calendar"] in its plugin.json).` };
  if (op === 'calendar.list') return { op: 'list' };
  const name = clip(r.name, 60);
  if (!name) return { error: 'The calendar needs a name ("Blazers games").' };
  if (op === 'calendar.remove') return { op: 'remove', name };
  if (op === 'calendar.set') {
    const color = typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : undefined;
    return { op: 'set', name, events: r.events, ...(color ? { color } : {}) };
  }
  return { error: `Unknown request "${op.slice(0, 30)}".` };
}

/** The review line before Install */
export function capabilityLines(caps: string[] | undefined): string[] {
  const out: string[] = [];
  if (caps?.includes('notify')) out.push(`Its screen may show notifications on this computer (at most ${NOTIFY_PER_10_MIN} in 10 minutes; never on Telegram).`);
  if (caps?.includes('remind')) out.push('Its screen may set reminders that come even when it is closed (a notification, the phone, Telegram when connected). It sees and cancels only its own, and they stop when you uninstall it.');
  if (caps?.includes('calendar')) out.push('It may keep calendars of its own in your Hollo calendar (like “Blazers games”) and keep them up to date. You choose whether they show and whether they are copied to your accounts; it never reads or changes your other events.');
  return out;
}

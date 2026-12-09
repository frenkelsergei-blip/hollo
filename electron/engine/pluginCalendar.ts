/**
 * A plugin screen adding events to a calendar ("capabilities": ["calendar"]): for example every game
 * of a team. The screen sends events in the user's local time; Hollo checks them, asks the user
 * (unless they said to always allow this plugin), adds them one by one to the calendar they chose,
 * and remembers each event's key so the same game isn't added twice. Pure parts here, so they are
 * tested; main.ts asks and writes.
 */
export const MAX_CALENDAR_EVENTS = 40;

export interface PluginEvent {
  title: string;
  /** Local "YYYY-MM-DD HH:mm" */
  start: string;
  end?: string;
  location?: string;
  notes?: string;
  /** The plugin's own id for it (a game id), to skip it next time */
  key: string;
}

const STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);

export function stampTime(s: string): number | null {
  const m = STAMP.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
}

/** The events a screen sent, checked: a title, a start, an end after it (2 h when left out), a key */
export function readPluginEvents(input: unknown, now: number): { events: PluginEvent[] } | { error: string } {
  if (!Array.isArray(input) || !input.length) return { error: 'No events to add.' };
  if (input.length > MAX_CALENDAR_EVENTS) return { error: `At most ${MAX_CALENDAR_EVENTS} events at a time.` };
  const events: PluginEvent[] = [];
  for (const raw of input) {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const title = clip(r.title, 120);
    const start = clip(r.start, 16);
    const t0 = stampTime(start);
    if (!title || t0 === null) return { error: 'Each event needs a title and a start like "2026-12-12 20:00".' };
    if (t0 < now - 3600_000) continue; // already over: nothing to add
    let end = clip(r.end, 16);
    const t1 = end ? stampTime(end) : null;
    if (t1 === null || t1 <= t0) {
      const d = new Date(t0 + 2 * 3600_000);
      end = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    const key = clip(r.key, 80) || `${title}@${start}`;
    events.push({ title, start, end, location: clip(r.location, 120) || undefined, notes: clip(r.notes, 500) || undefined, key });
  }
  return { events };
}

/** Which of them are new for this calendar (by key), and the record after adding them */
export function newEvents(events: PluginEvent[], added: Record<string, string>, target: string): PluginEvent[] {
  return events.filter((e) => added[e.key] !== target);
}

/** The question before writing, in words */
export function calendarQuestion(pluginName: string, targetName: string, events: PluginEvent[]): { message: string; detail: string } {
  const n = events.length;
  const list = events.slice(0, 5).map((e) => `• ${e.title}, ${e.start}`).join('\n');
  return {
    message: `${pluginName} wants to add ${n === 1 ? 'an event' : `${n} events`} to ${targetName}.`,
    detail: `${list}${n > 5 ? `\n…and ${n - 5} more` : ''}`,
  };
}

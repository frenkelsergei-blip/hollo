/**
 * Reading the computer's own apps: Calendar, Reminders, Notes, Contacts and Mail, through their
 * scripting interface (JavaScript for Automation, run by osascript). This file holds the parts that
 * need no Mac: the scripts, reading their JSON answers, and expanding repeating calendar events
 * (Calendar's scripting interface only returns a repeating event once, on its first date). Pure,
 * so it is tested. The first use of each app asks for permission in macOS.
 */

export interface CalEvent {
  calendar: string;
  title: string;
  start: string; // ISO
  end: string; // ISO
  allDay: boolean;
  location?: string;
  /** "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE" for a repeating event */
  recurrence?: string;
  /** ISO dates of occurrences that were removed */
  excluded?: string[];
}

/** JSON-safe string literal for a script */
const lit = (v: unknown) => JSON.stringify(v);

/**
 * Events between two times: those that start in the window, and repeating events that started
 * before it (expanded by `expandRecurring`).
 */
export function calendarScript(from: Date, to: Date): string {
  // Shift by 1s so exact-midnight all-day events starting right at `from` are included by JXA's strict `_greaterThan`
  const fromIncl = new Date(from.getTime() - 1000);
  return `
const Cal = Application('Calendar');
const from = new Date(${lit(fromIncl.toISOString())}), to = new Date(${lit(to.toISOString())});
const out = [];
const take = (c, e) => { try { out.push({ calendar: c.name(), title: e.summary(), start: e.startDate().toISOString(), end: e.endDate().toISOString(), allDay: e.alldayEvent(), location: e.location() || '', recurrence: e.recurrence() || '', excluded: (e.excludedDates() || []).map((d) => d.toISOString()) }); } catch (err) {} };
Cal.calendars().forEach((c) => {
  try { c.events.whose({ _and: [{ startDate: { _greaterThan: from } }, { startDate: { _lessThan: to } }] })().forEach((e) => take(c, e)); } catch (err) {}
  try { c.events.whose({ _and: [{ startDate: { _lessThan: from } }, { recurrence: { _beginsWith: 'FREQ' } }] })().forEach((e) => take(c, e)); } catch (err) {}
});
JSON.stringify(out);`;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function rule(recurrence: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of recurrence.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) out[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }
  return out;
}

/** "20261231T000000Z" or "20261231" → Date */
function untilDate(s: string | undefined): Date | null {
  const m = s?.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 23), +(m[5] || 59), +(m[6] || 59)));
}

/**
 * The occurrences of the events inside [from, to): one-off events as they are, repeating ones
 * (daily, weekly with days, monthly on the same day, yearly) expanded. Sorted by start.
 */
export function expandRecurring(events: CalEvent[], from: Date, to: Date): CalEvent[] {
  const out: CalEvent[] = [];
  const seen = new Set<string>();
  const push = (e: CalEvent, start: Date) => {
    const len = new Date(e.end).getTime() - new Date(e.start).getTime();
    const s = start.toISOString();
    const key = `${e.calendar}|${e.title}|${s}`;
    if (seen.has(key)) return;
    if (e.excluded?.some((x) => Math.abs(new Date(x).getTime() - start.getTime()) < 60_000)) return;
    seen.add(key);
    out.push({ ...e, start: s, end: new Date(start.getTime() + len).toISOString(), recurrence: e.recurrence || undefined });
  };
  for (const e of events) {
    const first = new Date(e.start);
    if (!e.recurrence) {
      if (first < to && new Date(e.end) > from) push(e, first);
      continue;
    }
    const r = rule(e.recurrence);
    const interval = Math.max(1, parseInt(r.INTERVAL || '1', 10) || 1);
    const until = untilDate(r.UNTIL);
    const count = r.COUNT ? parseInt(r.COUNT, 10) : Infinity;
    const end = until && until < to ? until : to;
    let n = 0;
    const consider = (d: Date) => {
      if (d < first) return true;
      n += 1;
      if (n > count) return false;
      if (d >= from && d < end) push(e, d);
      return d < end;
    };
    if (r.FREQ === 'DAILY') {
      for (let d = new Date(first); d < end && n < count; d = new Date(d.getTime() + interval * DAY_MS)) if (!consider(d)) break;
    } else if (r.FREQ === 'WEEKLY') {
      const days = (r.BYDAY ? r.BYDAY.split(',').map((x) => WEEKDAYS.indexOf(x.replace(/^[+-]?\d+/, ''))) : [first.getDay()]).filter((x) => x >= 0);
      const weekStart = new Date(first.getTime() - first.getDay() * DAY_MS);
      for (let w = new Date(weekStart); w < end && n < count; w = new Date(w.getTime() + 7 * interval * DAY_MS)) {
        let go = true;
        for (const day of [...days].sort((a, b) => a - b)) {
          const d = new Date(w.getTime() + day * DAY_MS);
          d.setHours(first.getHours(), first.getMinutes(), first.getSeconds(), 0);
          if (!(go = consider(d))) break;
        }
        if (!go) break;
      }
    } else if (r.FREQ === 'MONTHLY' || r.FREQ === 'YEARLY') {
      const step = r.FREQ === 'MONTHLY' ? interval : 12 * interval;
      for (let i = 0; i < 600 && n < count; i += step) {
        const d = new Date(first);
        d.setMonth(first.getMonth() + i);
        if (d.getDate() !== first.getDate()) continue; // the 31st in a short month
        if (!consider(d)) break;
      }
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** A day window: "today", "tomorrow", or the next N days from now. */
export function dayWindow(params: { day?: unknown; days?: unknown }, now = new Date()): { from: Date; to: Date; label: string } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const day = String(params.day || '').toLowerCase();
  if (day === 'tomorrow' || day === 'מחר') {
    const from = new Date(start.getTime() + DAY_MS);
    return { from, to: new Date(from.getTime() + DAY_MS), label: 'tomorrow' };
  }
  const days = Math.max(1, Math.min(31, Math.round(Number(params.days) || 1)));
  return { from: start, to: new Date(start.getTime() + days * DAY_MS), label: days === 1 ? 'today' : `the next ${days} days` };
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** One line per event, for the model and the chat. */
export function formatEvents(events: CalEvent[]): string {
  return events
    .map((e) => `${date(e.start)} ${e.allDay ? 'all day' : `${time(e.start)}–${time(e.end)}`} · ${e.title}${e.location ? ` @ ${e.location}` : ''} (${e.calendar})`)
    .join('\n');
}

export function remindersScript(list: string, limit: number): string {
  return `
const R = Application('Reminders');
const lists = ${lit(list)} ? R.lists.whose({ name: ${lit(list)} })() : R.lists();
const out = [];
lists.forEach((l) => { try { l.reminders.whose({ completed: false })().slice(0, ${limit}).forEach((r) => { try { const d = r.dueDate(); out.push({ list: l.name(), title: r.name(), due: d ? d.toISOString() : '', notes: (r.body() || '').slice(0, 200), priority: r.priority() }); } catch (e) {} }); } catch (e) {} });
JSON.stringify(out.slice(0, ${limit}));`;
}

export function notesSearchScript(query: string, limit: number): string {
  return `
const N = Application('Notes');
const q = ${lit(query)};
const found = N.notes.whose({ _or: [{ name: { _contains: q } }, { plaintext: { _contains: q } }] })().slice(0, ${limit});
JSON.stringify(found.map((n) => { try { return { title: n.name(), folder: n.container().name(), modified: n.modificationDate().toISOString(), text: (n.plaintext() || '').slice(0, 600) }; } catch (e) { return null; } }).filter(Boolean));`;
}

/**
 * Notes in the iPhone's Call Recordings folder (any language's name for it) created after `since`:
 * id, title, creation time and text (the transcript, when Apple made one).
 */
export function callNotesScript(since: Date, limit: number): string {
  return `
const N = Application('Notes');
const since = new Date(${lit(since.toISOString())});
const NAMES = /call recording|הקלטות שיח|הקלטות של שיח|anrufaufzeichnung|enregistrements d.appel|grabaciones de llamada/i;
const out = [];
for (const f of N.folders()) {
  let name = '';
  try { name = f.name(); } catch (e) { continue; }
  if (!NAMES.test(name)) continue;
  for (const n of f.notes()) {
    try {
      const created = n.creationDate();
      if (created < since) continue;
      out.push({ id: n.id(), title: n.name(), created: created.toISOString(), text: (n.plaintext() || '').slice(0, 200000) });
    } catch (e) {}
    if (out.length >= ${limit}) break;
  }
}
JSON.stringify(out);`;
}

export function contactsScript(name: string, limit: number): string {
  return `
const C = Application('Contacts');
const found = C.people.whose({ name: { _contains: ${lit(name)} } })().slice(0, ${limit});
JSON.stringify(found.map((p) => { try { return { name: p.name(), organization: p.organization() || '', phones: p.phones().map((x) => ({ label: (x.label() || '').replace(/[_$!<>]/g, ''), value: x.value() })), emails: p.emails().map((x) => ({ label: (x.label() || '').replace(/[_$!<>]/g, ''), value: x.value() })), birthday: p.birthDate() ? p.birthDate().toISOString().slice(0, 10) : '' }; } catch (e) { return null; } }).filter(Boolean));`;
}

/**
 * The newest inbox messages through the Mail app. Every detail is a separate question to Mail, and the
 * text of a message can make it download it, so on a big mailbox this is slow: it stops after a while
 * and returns what it has, and leaves the previews out once time runs short.
 */
export function mailScript(count: number, unreadOnly: boolean): string {
  return `
const M = Application('Mail');
const msgs = M.inbox.messages;
const out = [];
const t0 = Date.now();
let misses = 0;
for (let i = 0; i < ${count * 4} && out.length < ${count} && misses < 3 && Date.now() - t0 < 25000; i++) {
  try {
    const m = msgs[i];
    const read = m.readStatus();
    misses = 0;
    if (${unreadOnly} && read) continue;
    const item = { from: m.sender(), subject: m.subject(), date: m.dateReceived().toISOString(), unread: !read, preview: '' };
    out.push(item);
    if (Date.now() - t0 < 12000) item.preview = (m.content() || '').replace(/\\s+/g, ' ').slice(0, 400);
  } catch (e) {
    misses++;
    if (/-1743|not authori[sz]ed|-600/i.test(String(e))) throw e;
  }
}
JSON.stringify(out);`;
}

/** The JSON an osascript run printed; [] when it printed nothing usable. */
export function parseScriptJson<T>(stdout: string): T[] {
  try {
    const v = JSON.parse(stdout.trim() || '[]');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

/** What went wrong, in words: most failures are a permission macOS hasn't given yet. */
export function appleErrorMessage(app: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/-1743|not authori[sz]ed|Not authorized to send Apple events/i.test(msg)) {
    return `macOS hasn't allowed Hollo to use ${app} yet: System Settings → Privacy & Security → Automation → Hollo (or Electron) → ${app}.`;
  }
  if (/-600|isn't running|not running/i.test(msg)) return `${app} didn't start.`;
  // A first use waits on macOS's "allow access?" dialog; when nobody answers it, the script is killed
  if (/timed out|ETIMEDOUT|SIGTERM/i.test(msg) || (err as { killed?: boolean })?.killed) {
    if (app === 'Mail') return "Mail was too slow to answer, so Hollo couldn't read it this time. It will try again by itself. With Full Disk Access (System Settings → Privacy & Security → Full Disk Access → Hollo), Hollo reads your mail directly and doesn't wait for the Mail app.";
    return `${app} didn't answer in time. macOS is probably asking whether Hollo may use ${app}: look for that dialog on the Mac and allow it, or turn Hollo on in System Settings → Privacy & Security → Automation → ${app}${app === 'Contacts' || app === 'Calendar' || app === 'Reminders' ? ` (and → ${app})` : ''}.${app === 'Contacts' ? ' Or give Hollo Full Disk Access (Settings → Messages privacy shows how): then it reads your contacts directly, without asking the Contacts app.' : ''} Then ask again.`;
  }
  return `Could not read ${app}: ${msg.split('\n')[0].slice(0, 160)}`;
}

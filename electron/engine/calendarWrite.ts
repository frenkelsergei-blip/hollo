/**
 * Adding, moving and cancelling events in the computer's own calendar: Apple Calendar on a Mac (which
 * holds the iCloud, Google and Exchange calendars added there), the Outlook app on Windows. This file
 * holds the parts that need neither: reading the model's params, choosing the event a request means,
 * and the scripts. Pure, so it is tested; macSystem.ts runs the scripts.
 *
 * Times are the user's LOCAL time ("2026-12-10 14:00"). A date alone is an all-day event. A repeating
 * event is never moved or cancelled from here: changing one occurrence or all of them is a choice
 * the user makes in the calendar app.
 */
import { parseClock } from './reminders';

export interface EventDraft {
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  location?: string;
  notes?: string;
  /** The calendar to put it in (by name); the first writable one when left out */
  calendar?: string;
}

/** An event found in the calendar, with the id the app knows it by */
export interface FoundEvent {
  id: string;
  calendar: string;
  title: string;
  start: string; // ISO
  end: string; // ISO
  allDay: boolean;
  recurring: boolean;
}

const HE = /[֐-׿]/;
const DATE_ONLY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

function dayStart(s: string): number | null {
  const m = s.trim().match(DATE_ONLY);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d.getTime() : null;
}

/** The model's params for a new event: {title, start, end? | durationMinutes?, allDay?, location?, notes?, calendar?} */
export function readEventParams(params: Record<string, unknown>, now: Date): EventDraft | { error: string } {
  const title = String(params.title ?? params.text ?? params.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const he = HE.test(title);
  if (!title) return { error: he ? 'איך לקרוא לאירוע?' : 'What should the event be called?' };
  const rawStart = String(params.start ?? params.at ?? params.date ?? '').trim();
  if (!rawStart) return { error: he ? 'מתי האירוע?' : 'When is the event?' };
  const dateOnly = dayStart(rawStart);
  const allDay = params.allDay === true || params.allDay === 'true' || dateOnly !== null;
  let start = dateOnly ?? parseClock(rawStart, now);
  if (start === null) return { error: he ? `לא הבנתי את השעה "${rawStart}". תן תאריך ושעה, למשל 2026-12-10 14:00.` : `I couldn't read the time "${rawStart}". Give a date and time, like 2026-12-10 14:00.` };
  if (allDay) {
    const d = new Date(start);
    start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  let end: number | null;
  if (params.end !== undefined && params.end !== null && String(params.end).trim()) {
    const endDay = dayStart(String(params.end));
    end = allDay && endDay !== null ? endDay + 86_400_000 : parseClock(params.end, new Date(start));
    if (end === null) return { error: he ? `לא הבנתי את שעת הסיום "${String(params.end)}".` : `I couldn't read the end time "${String(params.end)}".` };
  } else {
    const minutes = Number(params.durationMinutes);
    end = allDay ? start + 86_400_000 : start + (Number.isFinite(minutes) && minutes > 0 ? minutes : 60) * 60_000;
  }
  if (end <= start) return { error: he ? 'שעת הסיום צריכה להיות אחרי ההתחלה.' : 'The end has to be after the start.' };
  if (start < now.getTime() - 86_400_000 && !allDay) return { error: he ? 'התאריך הזה כבר עבר.' : 'That date has already passed.' };
  const opt = (v: unknown, max: number) => (v === undefined || v === null || !String(v).trim() ? undefined : String(v).trim().slice(0, max));
  return { title, start, end, allDay, location: opt(params.location, 200), notes: opt(params.notes ?? params.description, 2000), calendar: opt(params.calendar, 80) };
}

/** The window to look for an event in: the day given ("on"/"date"), else from yesterday to 60 days ahead */
export function searchWindow(params: Record<string, unknown>, now: Date): { from: number; to: number } {
  const on = String(params.on ?? params.date ?? params.day ?? '').trim();
  const day = on ? dayStart(on) ?? (() => { const t = parseClock(on, now); return t === null ? null : new Date(new Date(t).toDateString()).getTime(); })() : null;
  if (day !== null) return { from: day, to: day + 86_400_000 };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return { from: today - 86_400_000, to: today + 60 * 86_400_000 };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The one event a request means: its title holds all the words asked for (or equals them); the
 * nearest upcoming one wins only when the titles are the same. Several different ones → ask which.
 */
export function pickEvent(found: FoundEvent[], query: string, now: number): { event: FoundEvent } | { error: string; candidates: FoundEvent[] } {
  const he = HE.test(query);
  const words = norm(query).split(' ').filter(Boolean);
  const hits = found.filter((e) => {
    const t = norm(e.title);
    return words.length > 0 && words.every((w) => t.includes(w));
  });
  if (!hits.length) return { error: he ? `לא מצאתי ביומן אירוע בשם "${query}".` : `I couldn't find an event called "${query}" in the calendar.`, candidates: [] };
  const exact = hits.filter((e) => norm(e.title) === norm(query));
  const pool = exact.length ? exact : hits;
  const titles = new Set(pool.map((e) => norm(e.title)));
  if (titles.size > 1) {
    const list = pool.slice(0, 5).map((e) => `"${e.title}" (${new Date(e.start).toLocaleString(he ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})`).join(', ');
    return { error: he ? `יש כמה אירועים כאלה: ${list}. איזה מהם?` : `There are several: ${list}. Which one?`, candidates: pool };
  }
  const upcoming = pool.filter((e) => new Date(e.end).getTime() >= now).sort((a, b) => a.start.localeCompare(b.start));
  return { event: upcoming[0] || pool.sort((a, b) => b.start.localeCompare(a.start))[0] };
}

/** New start/end for a move: {newStart} (keeps the length) and/or {newEnd | durationMinutes} */
export function readMove(params: Record<string, unknown>, ev: FoundEvent, now: Date): { start: number; end: number } | { error: string } {
  const he = HE.test(ev.title);
  const length = new Date(ev.end).getTime() - new Date(ev.start).getTime();
  const raw = String(params.newStart ?? params.start ?? params.to ?? '').trim();
  let start = new Date(ev.start).getTime();
  if (raw) {
    // "15:00" alone moves it within its own day
    const clockOnly = raw.match(/^(\d{1,2})[:.](\d{2})$/);
    if (clockOnly) {
      const d = new Date(ev.start);
      start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(clockOnly[1]), Number(clockOnly[2])).getTime();
    } else {
      const t = dayStart(raw) ?? parseClock(raw, now);
      if (t === null) return { error: he ? `לא הבנתי לאן להזיז ("${raw}").` : `I couldn't read the new time "${raw}".` };
      start = t;
    }
  }
  let end = start + length;
  if (params.newEnd !== undefined && String(params.newEnd).trim()) {
    const t = parseClock(params.newEnd, new Date(start));
    if (t === null) return { error: he ? 'לא הבנתי את שעת הסיום החדשה.' : "I couldn't read the new end time." };
    end = t;
  } else if (Number(params.durationMinutes) > 0) {
    end = start + Number(params.durationMinutes) * 60_000;
  }
  if (!raw && end === start + length) return { error: he ? 'לאן להזיז את האירוע?' : 'When should the event move to?' };
  if (end <= start) return { error: he ? 'שעת הסיום צריכה להיות אחרי ההתחלה.' : 'The end has to be after the start.' };
  return { start, end };
}

export function eventWhen(start: number, allDay: boolean, he: boolean): string {
  const d = new Date(start);
  const day = d.toLocaleDateString(he ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  if (allDay) return he ? `${day} (כל היום)` : `${day} (all day)`;
  return `${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ---------- Apple Calendar (JavaScript for Automation) ----------

const lit = (v: unknown) => JSON.stringify(v);

export function macAddEventScript(ev: EventDraft): string {
  return `
const Cal = Application('Calendar');
const want = ${lit(ev.calendar || '')};
let cal = null;
const all = Cal.calendars();
if (want) cal = all.find((c) => { try { return c.name().toLowerCase() === want.toLowerCase(); } catch (e) { return false; } }) || null;
if (!cal) cal = all.find((c) => { try { return c.writable(); } catch (e) { return false; } }) || null;
if (!cal) throw new Error('No calendar here can be written to');
const e = Cal.Event({ summary: ${lit(ev.title)}, startDate: new Date(${ev.start}), endDate: new Date(${ev.end}), alldayEvent: ${ev.allDay}${ev.location ? `, location: ${lit(ev.location)}` : ''}${ev.notes ? `, description: ${lit(ev.notes)}` : ''} });
cal.events.push(e);
JSON.stringify({ id: e.uid(), calendar: cal.name() });`;
}

export function macFindEventsScript(from: number, to: number): string {
  return `
const Cal = Application('Calendar');
const from = new Date(${from}), to = new Date(${to});
const out = [];
Cal.calendars().forEach((c) => {
  let writable = false;
  try { writable = c.writable(); } catch (e) {}
  if (!writable) return;
  try { c.events.whose({ _and: [{ startDate: { _greaterThan: from } }, { startDate: { _lessThan: to } }] })().forEach((e) => { try { out.push({ id: e.uid(), calendar: c.name(), title: e.summary(), start: e.startDate().toISOString(), end: e.endDate().toISOString(), allDay: e.alldayEvent(), recurring: Boolean(e.recurrence()) }); } catch (err) {} }); } catch (err) {}
});
JSON.stringify(out.slice(0, 300));`;
}

function macByIdScript(id: string, calendar: string, body: string): string {
  return `
const Cal = Application('Calendar');
const c = Cal.calendars.whose({ name: ${lit(calendar)} })()[0];
if (!c) throw new Error('Calendar not found');
const e = c.events.whose({ uid: ${lit(id)} })()[0];
if (!e) throw new Error('Event not found');
${body}`;
}

export function macMoveEventScript(id: string, calendar: string, start: number, end: number): string {
  // The end first when moving later, the start first when moving earlier: never end before start
  return macByIdScript(id, calendar, `
const s = new Date(${start}), en = new Date(${end});
if (s.getTime() > e.startDate().getTime()) { e.endDate = en; e.startDate = s; } else { e.startDate = s; e.endDate = en; }
JSON.stringify({ ok: true });`);
}

export function macCancelEventScript(id: string, calendar: string): string {
  return macByIdScript(id, calendar, `
Cal.delete(e);
JSON.stringify({ ok: true });`);
}

// ---------- Outlook (PowerShell + COM) ----------

const psLit = (v: string) => `'${String(v).replace(/'/g, "''")}'`;
const PS_HEAD = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace('MAPI')`;
const psTime = (ms: number) => `[DateTimeOffset]::FromUnixTimeMilliseconds(${Math.round(ms)}).LocalDateTime`;

export function outlookAddEventScript(ev: EventDraft): string {
  return `${PS_HEAD}
$a = $ol.CreateItem(1)
$a.Subject = ${psLit(ev.title)}
$a.AllDayEvent = $${ev.allDay ? 'true' : 'false'}
$a.Start = ${psTime(ev.start)}
$a.End = ${psTime(ev.end)}
${ev.location ? `$a.Location = ${psLit(ev.location)}` : ''}
${ev.notes ? `$a.Body = ${psLit(ev.notes)}` : ''}
$a.ReminderSet = $true
$a.Save()
ConvertTo-Json -InputObject @{ id = $a.EntryID; calendar = 'Outlook' } -Compress`;
}

export function outlookFindEventsScript(from: number, to: number): string {
  return `${PS_HEAD}
$from = ${psTime(from)}
$to = ${psTime(to)}
$items = $ns.GetDefaultFolder(9).Items
$items.Sort('[Start]')
$filter = "[Start] >= '" + $from.ToString('g') + "' AND [Start] < '" + $to.ToString('g') + "'"
$out = @()
foreach ($i in $items.Restrict($filter)) {
  if ($out.Count -ge 300) { break }
  $out += [pscustomobject]@{ id = [string]$i.EntryID; calendar = 'Outlook'; title = [string]$i.Subject; start = $i.Start.ToUniversalTime().ToString('o'); end = $i.End.ToUniversalTime().ToString('o'); allDay = [bool]$i.AllDayEvent; recurring = [bool]$i.IsRecurring }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 4`;
}

export function outlookMoveEventScript(id: string, start: number, end: number): string {
  return `${PS_HEAD}
$a = $ns.GetItemFromID(${psLit(id)})
$a.Start = ${psTime(start)}
$a.End = ${psTime(end)}
$a.Save()
ConvertTo-Json -InputObject @{ ok = $true } -Compress`;
}

export function outlookCancelEventScript(id: string): string {
  return `${PS_HEAD}
$a = $ns.GetItemFromID(${psLit(id)})
$a.Delete()
ConvertTo-Json -InputObject @{ ok = $true } -Compress`;
}

/** The approval card for add/move/cancel: what will change, in words */
export function describeEventAction(action: string, params: Record<string, unknown>, now: Date): { label: string; preview: string } {
  const words = String(params.title ?? params.event ?? '').trim();
  const he = HE.test(words);
  if (action === 'add_event') {
    const ev = readEventParams(params, now);
    if ('error' in ev) return { label: he ? 'הוספת אירוע ליומן' : 'Add a calendar event', preview: ev.error };
    const lines = [eventWhen(ev.start, ev.allDay, he) + (ev.allDay ? '' : `–${String(new Date(ev.end).getHours()).padStart(2, '0')}:${String(new Date(ev.end).getMinutes()).padStart(2, '0')}`)];
    if (ev.location) lines.push((he ? 'מקום: ' : 'Where: ') + ev.location);
    if (ev.calendar) lines.push((he ? 'יומן: ' : 'Calendar: ') + ev.calendar);
    if (ev.notes) lines.push('', ev.notes);
    return { label: he ? `להוסיף ליומן: ${ev.title}` : `Add to your calendar: ${ev.title}`, preview: lines.join('\n') };
  }
  const on = String(params.on ?? params.date ?? '').trim();
  if (action === 'move_event') {
    const to = String(params.newStart ?? params.start ?? params.to ?? '').trim();
    const end = String(params.newEnd ?? '').trim();
    const dur = Number(params.durationMinutes) > 0 ? `${Number(params.durationMinutes)} ${he ? 'דקות' : 'minutes'}` : '';
    return {
      label: he ? `להזיז ביומן: ${words}` : `Move in your calendar: ${words}`,
      preview: [on ? (he ? `ביום: ${on}` : `On: ${on}`) : '', to ? (he ? `לשעה: ${to}` : `To: ${to}`) : '', end ? (he ? `עד: ${end}` : `Until: ${end}`) : '', dur].filter(Boolean).join('\n'),
    };
  }
  return {
    label: he ? `למחוק מהיומן: ${words}` : `Delete from your calendar: ${words}`,
    preview: [on ? (he ? `ביום: ${on}` : `On: ${on}`) : '', he ? 'האירוע יימחק מהיומן. אם הוזמנו אליו אנשים, ייתכן שהיומן ישלח להם ביטול.' : 'The event is deleted from the calendar. If people were invited, the calendar may send them a cancellation.'].filter(Boolean).join('\n'),
  };
}

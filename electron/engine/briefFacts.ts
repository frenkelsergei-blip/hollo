/**
 * Pure date-accurate fact helpers for the Morning Brief so both runtime and unit tests
 * verify that tomorrow's games are never called "today" and stale undated group notes are dropped.
 */

export function localYmd(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function briefTimeOf(iso: string): { d: Date; hm: string } {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  return { d, hm: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }) };
}

/**
 * Splits upcoming sports fixtures cleanly into TODAY vs TOMORROW so the local model
 * never confuses tomorrow's match (e.g. Saturday 17:30) with today (Friday).
 */
export function splitBriefMatches(
  matches: Array<{ team: string; title: string; when: string }>,
  now = Date.now(),
): {
  todayList: Array<{ title: string; hm: string }>;
  tomorrowList: Array<{ title: string; hm: string; weekday: string }>;
} {
  const todayStr = localYmd(new Date(now));
  const tomorrowDate = new Date(now + 86_400_000);
  const tomorrowStr = localYmd(tomorrowDate);
  const tomorrowWeekday = tomorrowDate.toLocaleDateString('en-GB', { weekday: 'long' });
  const todayList: Array<{ title: string; hm: string }> = [];
  const tomorrowList: Array<{ title: string; hm: string; weekday: string }> = [];
  for (const m of matches) {
    const { d, hm } = briefTimeOf(m.when);
    if (!Number.isFinite(d.getTime())) continue;
    if (d.getTime() < now - 2 * 3600_000) continue;
    const dayStr = localYmd(d);
    if (dayStr === todayStr) todayList.push({ title: m.title, hm });
    else if (dayStr === tomorrowStr) tomorrowList.push({ title: m.title, hm, weekday: tomorrowWeekday });
  }
  return { todayList, tomorrowList };
}

/**
 * Filters group events & notes for the Morning Brief so stale undated messages
 * (e.g. a 3-day-old "bring vegetables" note) don't keep repeating every morning.
 */
export function selectBriefGroupItems(
  items: Array<{ kind: string; title: string; chatName: string; at: number; event?: { date?: string; time?: string }; due?: string }>,
  now = Date.now(),
): string[] {
  const todayStr = localYmd(new Date(now));
  const tomorrowStr = localYmd(new Date(now + 86_400_000));
  const out: string[] = [];
  for (const i of items) {
    if (i.kind !== 'group_event' && i.kind !== 'group_note') continue;
    const targetDate = i.event?.date || i.due;
    if (targetDate) {
      if (targetDate < todayStr || targetDate > tomorrowStr) continue;
      const dayLbl = targetDate === todayStr ? 'TODAY' : 'TOMORROW (not today)';
      const timeLbl = i.event?.time ? ` at ${i.event.time}` : '';
      out.push(`${i.title} (${i.chatName}, ${dayLbl}${timeLbl})`);
    } else {
      // Undated note: only mention in the brief if posted within the last 24 hours
      if (!i.at || now - i.at > 24 * 3600_000) continue;
      const postedLbl = localYmd(new Date(i.at)) === todayStr ? 'posted today' : 'posted yesterday';
      out.push(`${i.title} (${i.chatName}, ${postedLbl}, no specific date)`);
    }
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * Surfaces open action items from recent completed meetings (last 48 hours) for the Morning Brief.
 */
export function selectBriefMeetingActions(
  meetings: Array<{
    title: string;
    startedAt: number;
    status: string;
    summary?: { actionItems?: Array<{ text: string; owner?: string; due?: string }> };
  }>,
  now = Date.now(),
): string[] {
  const cutoff = now - 48 * 3600_000;
  const out: string[] = [];
  for (const m of meetings) {
    if (m.status !== 'done' || !m.startedAt || m.startedAt < cutoff) continue;
    const items = m.summary?.actionItems || [];
    for (const item of items) {
      const text = String(item?.text || '').trim();
      if (!text) continue;
      const meta = [item.owner?.trim(), item.due?.trim()].filter(Boolean).join(', ');
      out.push(`${text}${meta ? ` [${meta}]` : ''} (from ${m.title || 'meeting'})`);
      if (out.length >= 4) return out;
    }
  }
  return out;
}

/**
 * Surfaces currently running or recently finished/failed coding jobs (last 24 hours) for the Morning Brief.
 */
export function selectBriefCodingJobs(
  jobs: Array<{
    project: string;
    tool: string;
    status: string;
    task: string;
    startedAt: number;
    finishedAt?: number;
  }>,
  now = Date.now(),
): string[] {
  const cutoff = now - 24 * 3600_000;
  const out: string[] = [];
  for (const j of jobs) {
    const running = j.status === 'running' || j.status === 'starting';
    const ts = j.finishedAt || j.startedAt || 0;
    if (!running && ts < cutoff) continue;
    const task = String(j.task || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const label = running ? 'running' : j.status;
    out.push(`${j.project} (${j.tool}, ${label}): ${task || 'coding job'}`);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * News the brief already told you (a match result, a headline) is not told again on a later morning.
 * Keys are the item's words, lowercased; the record keeps the day each was first told, for a week.
 */
export type BriefTold = Record<string, string>;

export function briefToldKey(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 160);
}

/** Items not told on an earlier day (a brief rewritten the same day may still tell them). */
export function dropAlreadyTold<T>(items: T[], told: BriefTold | undefined, today: string, text: (i: T) => string = (i) => String(i)): T[] {
  if (!told) return items;
  return items.filter((i) => {
    const k = briefToldKey(text(i));
    const day = k ? told[k] : undefined;
    return !day || day === today;
  });
}

/** Adds today's told items, and forgets what was told more than `keepDays` ago. */
export function rememberTold(told: BriefTold | undefined, items: string[], today: string, keepDays = 7): BriefTold {
  const cutoff = localYmd(new Date(new Date(`${today}T12:00:00`).getTime() - keepDays * 86_400_000));
  const out: BriefTold = {};
  for (const [k, day] of Object.entries(told || {})) if (day >= cutoff) out[k] = day;
  for (const i of items) {
    const k = briefToldKey(i);
    if (k && !out[k]) out[k] = today;
  }
  return out;
}

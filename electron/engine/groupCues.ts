/**
 * A safety net for group messages the local model skipped. A small model sometimes answers "nothing"
 * to a short reminder in the middle of small talk ("…just reminding you about Thursday 🙏"). A message
 * that says in so many words that it is a reminder or a request, and names a day, is never dropped:
 * it becomes a note with the message's own words. Pure, for the tests.
 */
import { eventDay } from './eventDates';

export interface CueMessage { text: string; at: number; fromMe?: boolean }

export interface MissedReminder<M> { msg: M; title: string; date: string; /** The sentence it is in */ cue: string }

// "מזכירה" (I remind), not "המזכירה" (the secretary): the word must start there
const CUE = /(?:^|[^\p{L}])((?:ל|ה)?תזכורת|ו?מזכיר(?:ה|ים|ות)?|ו?להזכיר|אל תשכחו|לא לשכוח|נא|אנא|יש להביא|להביא|reminder|reminding|remind you|don['’]?t forget|please)(?=[^\p{L}]|$)/iu;

/** Sentences; a dot inside 12.12 doesn't end one */
function sentences(text: string): string[] {
  return text.split(/\n+|(?<!\d)[.!?]+|[.!?]+(?!\d)/).map((s) => s.trim()).filter((s) => /[\p{L}\d]/u.test(s));
}

function shorten(s: string, max: number): string {
  const one = s.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trim()}…`;
}

/** The reminder in one message and its day, or null. Only words near the cue count for the day. */
export function reminderIn(text: string, sentAt: number): { title: string; date: string; cue: string } | null {
  const parts = sentences(text);
  for (let i = 0; i < parts.length; i++) {
    const cue = CUE.exec(parts[i]);
    if (!cue) continue;
    // What follows the cue, then the whole sentence ("ביום חמישי נא להביא…"), then the next one ("תזכורת! ביום חמישי…")
    const after = parts[i].slice(cue.index);
    const next = parts[i + 1];
    for (const [where, title] of [[after, parts[i]], [parts[i], parts[i]], ...(next ? [[next, `${parts[i]}: ${next}`]] : [])]) {
      const day = eventDay({ text: where, sentAt });
      if (day) return { title: shorten(title, 120), date: day.date, cue: parts[i] };
    }
  }
  return null;
}

/**
 * Reminders with a day that nothing was made for. `covered` = the days this group already has an item
 * for (from this scan or an earlier one); days before `today` (YYYY-MM-DD) are over.
 */
export function missedReminders<M extends CueMessage>(msgs: M[], covered: Iterable<string>, today: string): Array<MissedReminder<M>> {
  const days = new Set(covered);
  const out: Array<MissedReminder<M>> = [];
  for (const msg of msgs) {
    if (msg.fromMe) continue;
    const found = reminderIn(msg.text, msg.at);
    if (!found || found.date < today || days.has(found.date)) continue;
    days.add(found.date);
    out.push({ msg, ...found });
  }
  return out;
}

/** Bump when group reading gets better, to read the last days again once */
export const GROUP_SCAN_VERSION = 3;

/** Cursors moved back (never forward) so watched groups are read again from `since` */
export function rewindCursors(cursors: Record<string, number>, groups: string[], since: number): Record<string, number> {
  const out = { ...cursors };
  for (const id of groups) if (out[id] > since) out[id] = since;
  return out;
}

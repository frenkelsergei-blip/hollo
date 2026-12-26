import { extensionCalendarEvents, extensionPlugins } from '../extensions';
import { BUILTIN_PLUGINS, pluginSuggests } from '../../electron/engine/plugins';
import type { InboxItem, HolloAppState } from '../types/hollo';
import { importanceScore } from '../../electron/engine/suggestions';
import { cleanCalendarState, HOLIDAYS, holloEntries } from '../../electron/engine/calendar';
import { dayOfHoliday, holidaysBetween } from '../../electron/engine/holidays';
import { pendingInbox } from '../components/PrivateInboxCard';
import { localStamp } from '../../electron/engine/inboxOffer';

/**
 * Suggestions Hollo brings up by itself during the day (v3 Companion, concept 10/13): someone waiting
 * for a reply, an event a group mentioned, a deal or a post from a channel you follow, tonight's game,
 * the next thing on the calendar, the morning brief. Each one is a line from Hollo with a small card
 * and buttons that do the thing right there in the chat. Built from what Hollo already knows; nothing
 * here asks a model.
 */
export type NudgeAction =
  | { label: string; kind: 'ask'; prompt: string; primary?: boolean }
  | { label: string; kind: 'inbox'; id: string; action: 'calendar' | 'remind' | 'both' | 'open' | 'dismiss'; primary?: boolean; done?: string }
  /** Sets a reminder right here, `minutesBefore` the event at `at` (local "YYYY-MM-DD HH:mm") */
  | { label: string; kind: 'remind'; text: string; at: string; minutesBefore: number; primary?: boolean }
  | { label: string; kind: 'brief'; primary?: boolean }
  | { label: string; kind: 'dismiss' };

export interface Nudge {
  key: string;
  /** Its kind in Settings → Suggestions ("needs-you:deal", "hollo:games", "family-hub:pickup") */
  kind: string;
  /** Where it came from, for "Not from …" ("Hot deals", "Dana", "Maccabi") */
  source?: string;
  /** what kind of thing, shown small on the card: REPLY, FROM A GROUP, PRICE DROP, GAME, TODAY, BRIEF */
  eyebrow: string;
  icon: 'reply' | 'event' | 'deal' | 'post' | 'game' | 'calendar' | 'brief' | 'plugin';
  /** Hollo's line */
  text: string;
  card?: { title: string; sub?: string };
  /** the short chip label, when it is offered above the input instead: says what it is */
  chip: string;
  /** the chip's second line: when, and where it came from, so a chip makes sense on its own */
  chipSub?: string;
  actions: NudgeAction[];
  /** More about it, shown when the card is tapped open (what the message said) */
  details?: string;
  /** 0–100: how much it matters (engine/suggestions.ts compares it with the level). Higher first. */
  weight: number;
  /** A suggestion a plugin sent (state.pluginSuggestionInbox): its id, to clear it once done */
  pluginSuggestionId?: string;
  rtl?: boolean;
  /** A holiday's own icon instead of the kind's */
  holiday?: { icon: string; hue: string };
}

export interface SportsNext { team: string; title: string; when: string; league?: string }

const HE = /[֐-׿]/;
// A deal needs a real price (a number with a currency, or "% off") AND a shopping word, and never comes
// from a news channel: "מבצע" is also a police/army operation, and news posts quote prices all the time.
const PRICE = /(?:₪|\$|€|£)\s?\d|\d[\d,.]*\s?(?:₪|ש"ח|שח|שקל|\$|€|£|nis|usd|eur)(?![a-z])|\d+\s?%\s?(?:off|הנחה)|(?:הנחה|off)\s?(?:של\s?)?\d+\s?%/i;
const SHOP = /\bdeal\b|\bsale\b|\bprice\b|\bcoupon\b|\bdiscount\b|\bshop\b|\border\b|הנחה|מחיר|קופון|במקום|מבצע|לקנות|להזמין|משלוח|אמזון|עלי\s?אקספרס|aliexpress|amazon/i;
const NEWS_SOURCE = /חדשות|מבזק|עדכונ|כתב|news|breaking|ערוץ\s?\d+|\b(?:ynet|walla|mako|haaretz|kan|i24)\b|סגל|פוליטי|ביטחוני|צבאי/i;
const NEWS_WORDS = /משטרה|שוטרים|צה"?ל|מחבל|פיגוע|חיסול|תקיפה|ירי|מבצע\s(?:צבאי|משטרתי|אכיפה|נרחב)|כוחות|נהרג|נפצע|police|army|idf|attack|killed|wounded/i;
function isDeal(text: string, chatName: string): boolean {
  if (NEWS_SOURCE.test(chatName) || NEWS_WORDS.test(text)) return false;
  return PRICE.test(text) && SHOP.test(text);
}
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function clock(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function dayWord(t: number, he: boolean): string {
  const d = new Date(t);
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return he ? 'היום' : 'today';
  if (d.toDateString() === tomorrow.toDateString()) return he ? 'מחר' : 'tomorrow';
  return d.toLocaleDateString(he ? 'he-IL' : [], { weekday: 'long' });
}

/** "today · 17:00", "tomorrow", "Thursday", or "24 Dec" further out: what the card says instead of 2026-12-24 */
function eventWhen(date: string | undefined, time: string | undefined, he: boolean, now: number): string {
  if (!date) return time || '';
  const [y, mo, d] = date.split('-').map(Number);
  const at = new Date(y, mo - 1, d).getTime();
  const days = Math.round((at - new Date(new Date(now).toDateString()).getTime()) / 86400_000);
  const day = days >= 0 && days <= 1 ? dayWord(at, he)
    : days > 1 && days < 7 ? new Date(at).toLocaleDateString(he ? 'he-IL' : [], { weekday: 'long' })
    : new Date(at).toLocaleDateString(he ? 'he-IL' : [], { day: 'numeric', month: 'short' });
  return [day, time].filter(Boolean).join(' · ');
}

/** "since 18:25, 3 hours ago" / "מ-18:25, לפני 3 שעות": when the unanswered message came */
export function sinceText(at: number, now: number, he: boolean): string {
  const mins = Math.max(1, Math.round((now - at) / 60000));
  const ago = mins < 60 ? (he ? `לפני ${mins} דק׳` : `${mins} min ago`)
    : mins < 48 * 60 ? (he ? (Math.round(mins / 60) === 1 ? 'לפני שעה' : Math.round(mins / 60) === 2 ? 'לפני שעתיים' : `לפני ${Math.round(mins / 60)} שעות`) : `${Math.round(mins / 60)} h ago`)
    : (he ? `לפני ${Math.round(mins / 1440)} ימים` : `${Math.round(mins / 1440)} days ago`);
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  const when = sameDay ? clock(at) : `${dayWord(at, he) === (he ? 'היום' : 'today') ? '' : new Date(at).toLocaleDateString(he ? 'he-IL' : [], { weekday: 'short' }) + ' '}${clock(at)}`;
  return he ? `מ-${when}, ${ago}` : `since ${when}, ${ago}`;
}

/** The message's own text, without the line breaks a long announcement has */
function cleanDetail(text?: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function fromInbox(item: InboxItem, now = Date.now()): Nudge | null {
  const he = HE.test(`${item.title} ${item.detail ?? ''}`);
  const src = item.source === 'telegram' ? 'Telegram' : 'WhatsApp';
  if (item.kind === 'reply_nudge') {
    return {
      key: `inbox:${item.id}`, kind: 'needs-you:reply', source: item.chatName, eyebrow: he ? 'מחכה לתשובה' : 'Waiting for you', icon: 'reply', weight: 88, rtl: he,
      text: he ? `${item.chatName} מחכה לתשובה שלך (${sinceText(item.at, now, true)}). לנסח לך תשובה?` : `${item.chatName} is still waiting for your reply (${sinceText(item.at, now, false)}). Want me to draft one?`,
      card: { title: item.chatName, sub: `${clip(item.detail || item.title, 70)} · ${sinceText(item.at, now, he)}` },
      chip: he ? `לענות ל${item.chatName}` : `Reply to ${item.chatName}`,
      chipSub: clip(item.detail || item.title, 48),
      actions: [
        { label: he ? 'נסח תשובה' : 'Draft a reply', kind: 'ask', primary: true,
          prompt: he ? `נסח תשובה קצרה ל${item.chatName} ב-${src}. ההודעה שלהם: "${item.detail || item.title}". תראה לי לפני ששולחים.`
            : `Draft a short reply to ${item.chatName} on ${src}. Their message: "${item.detail || item.title}". Show it to me before sending.` },
        { label: he ? 'פתח את הצ׳אט' : 'Open the chat', kind: 'inbox', id: item.id, action: 'open' },
        { label: he ? 'לא עכשיו' : 'Not now', kind: 'dismiss' },
      ],
    };
  }
  if (item.kind === 'group_event' && item.event) {
    const when = eventWhen(item.event.date, item.event.time, he, now);
    return {
      key: `inbox:${item.id}`, kind: 'needs-you:event', source: item.chatName, eyebrow: he ? 'מקבוצה' : 'From a group', icon: 'event', weight: 70, rtl: he,
      // the words the message itself used, so you can tell where the day comes from
      text: (he ? `ב${item.chatName} הזכירו את "${item.event.title}"${when ? ` (${when})` : ''}.` : `${item.chatName} mentioned "${item.event.title}"${when ? ` (${when})` : ''}.`)
        + (item.event.said ? (he ? ` בהודעה כתוב: "${clip(item.event.said, 60)}".` : ` The message says: "${clip(item.event.said, 60)}".`) : '')
        + (he ? ' להזכיר לך או להוסיף ליומן?' : ' Want a reminder, or should I add it to the calendar?'),
      card: { title: item.event.title, sub: [when, item.chatName].filter(Boolean).join(' · ') },
      details: clip(cleanDetail(item.detail) || item.event.said || '', 400) || undefined,
      chip: he ? `להוסיף ליומן: ${clip(item.event.title, 34)}` : `Add to calendar: ${clip(item.event.title, 34)}`,
      chipSub: [when, he ? `מהקבוצה ${item.chatName}` : `from ${item.chatName}`].filter(Boolean).join(' · '),
      actions: [
        // An event with a day: the calendar and its reminder in one tap first, a reminder alone beside it
        { label: he ? 'ליומן + תזכורת' : 'Calendar + reminder', kind: 'inbox', id: item.id, action: 'both', primary: true, done: he ? 'נוספו אירוע ותזכורת' : 'Event and reminder added' },
        { label: he ? 'רק תזכורת' : 'Just remind me', kind: 'inbox', id: item.id, action: 'remind', done: he ? 'נוספה תזכורת' : 'Reminder added' },
        { label: he ? 'פתח את הצ׳אט' : 'Open the chat', kind: 'inbox', id: item.id, action: 'open' },
        { label: he ? 'לא עכשיו' : 'Not now', kind: 'inbox', id: item.id, action: 'dismiss' },
      ],
    };
  }
  if (item.kind === 'group_note') {
    const when = eventWhen(item.due, undefined, he, now);
    return {
      key: `inbox:${item.id}`, kind: 'needs-you:event', source: item.chatName, eyebrow: he ? 'מקבוצה' : 'From a group', icon: 'event', weight: 66, rtl: he,
      text: he ? `ב${item.chatName} ביקשו: ${clip(item.title, 150)}${when ? ` (${when})` : ''}. להזכיר לך?` : `${item.chatName} asked: ${clip(item.title, 150)}${when ? ` (${when})` : ''}. Want a reminder?`,
      card: { title: clip(item.title, 150), sub: [when, item.chatName].filter(Boolean).join(' · ') },
      details: clip(cleanDetail(item.detail) || '', 400) || undefined,
      chip: he ? `להזכיר: ${clip(item.title, 34)}` : `Remind me: ${clip(item.title, 34)}`,
      chipSub: [when, he ? `מהקבוצה ${item.chatName}` : `from ${item.chatName}`].filter(Boolean).join(' · '),
      actions: [
        { label: he ? 'הזכר לי' : 'Remind me', kind: 'inbox', id: item.id, action: 'remind', primary: true, done: he ? 'נוספה תזכורת' : 'Reminder added' },
        ...(item.due ? [{ label: he ? 'ליומן + תזכורת' : 'Calendar + reminder', kind: 'inbox' as const, id: item.id, action: 'both' as const, done: he ? 'נוספו אירוע ותזכורת' : 'Event and reminder added' }] : []),
        { label: he ? 'פתח את הצ׳אט' : 'Open the chat', kind: 'inbox', id: item.id, action: 'open' },
        { label: he ? 'לא צריך' : 'No need', kind: 'inbox', id: item.id, action: 'dismiss' },
      ],
    };
  }
  if (item.kind === 'pick') {
    const deal = isDeal(`${item.title} ${item.detail ?? ''}`, item.chatName ?? '');
    const title = clip(item.title, 80);
    if (deal) {
      return {
        key: `inbox:${item.id}`, kind: 'needs-you:deal', source: item.chatName, eyebrow: he ? 'מבצע' : 'Price drop', icon: 'deal', weight: 50, rtl: he,
        text: he ? `ראיתי מבצע ב${item.chatName}: ${title}. לעקוב אחרי המחיר בשבילך?` : `A deal in ${item.chatName}: ${title}. Want me to watch the price?`,
        card: { title, sub: `${src} · ${item.chatName}` },
        chip: he ? `מבצע: ${clip(item.title, 34)}` : `Deal: ${clip(item.title, 34)}`,
        chipSub: he ? `ב${item.chatName} · לעקוב אחרי המחיר?` : `in ${item.chatName} · watch the price?`,
        actions: [
          { label: he ? 'עקוב אחרי המחיר' : 'Watch the price', kind: 'ask', primary: true,
            prompt: he ? `תיצור אוטומציה בדוק כל יום את המחיר של "${item.title}"${item.link ? ` (${item.link})` : ''} ותגיד לי אם הוא יורד, כל יום ב-09:00`
              : `create automation check the price of "${item.title}"${item.link ? ` (${item.link})` : ''} and tell me if it gets cheaper, every day at 09:00` },
          ...(item.link ? [{ label: he ? 'תראה לי' : 'Show me', kind: 'ask' as const, prompt: he ? `מה הפרטים של המבצע הזה? ${item.title} — ${item.link}` : `What are the details of this deal? ${item.title} — ${item.link}` }] : []),
          { label: he ? 'לא, תודה' : 'No thanks', kind: 'inbox', id: item.id, action: 'dismiss' },
        ],
      };
    }
    return {
      key: `inbox:${item.id}`, kind: 'needs-you:post', source: item.chatName, eyebrow: item.chatName, icon: 'post', weight: 40, rtl: he,
      text: he ? `${item.chatName} פרסם משהו שאולי יעניין אותך.` : `${item.chatName} posted something you might like.`,
      card: { title, sub: clip(item.detail || '', 90) || undefined },
      chip: clip(item.title, 40),
      chipSub: he ? `פורסם ב${item.chatName}` : `posted in ${item.chatName}`,
      actions: [
        { label: he ? 'ספר לי' : 'Tell me more', kind: 'ask', primary: true,
          prompt: he ? `תן לי את עיקרי הדברים ולמה זה חשוב: ${item.title}${item.link ? ` — ${item.link}` : ''}` : `Give me the key points and why this matters: ${item.title}${item.link ? ` — ${item.link}` : ''}` },
        { label: he ? 'לא עכשיו' : 'Not now', kind: 'inbox', id: item.id, action: 'dismiss' },
      ],
    };
  }
  return null;
}

/** Everything worth bringing up right now, best first. */
/** May this plugin bring things up in the chat (Settings → Plugins → Suggest in chat)? Core things always may. */
function pluginName(id: string): string | undefined {
  return [...BUILTIN_PLUGINS, ...extensionPlugins()].find((p) => p.id === id)?.name;
}

function suggestsFrom(state: HolloAppState, pluginId?: string): boolean {
  if (!pluginId) return true;
  const m = [...BUILTIN_PLUGINS, ...extensionPlugins()].find((p) => p.id === pluginId);
  return !m || pluginSuggests(state, m);
}

export function buildNudges(state: HolloAppState, sports: SportsNext[] = [], now = Date.now()): Nudge[] {
  const out: Nudge[] = [];
  const he = (state.dailyBrief?.lang ?? 'en') === 'he';

  // The morning brief, until it has been heard (mornings only)
  const today = new Date(now);
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  if (state.dailyBrief?.date === ymd && !state.dailyBrief.spokenAt && today.getHours() < 12) {
    out.push({
      key: `brief:${ymd}`, kind: 'hollo:brief', eyebrow: he ? 'בוקר' : 'Morning brief', icon: 'brief', weight: 95,
      text: he ? 'סיכום הבוקר שלך מוכן. לשמוע אותו?' : 'Your morning brief is ready. Want to hear it?',
      chip: he ? 'סיכום הבוקר' : 'Brief me',
      actions: [{ label: he ? 'תקריא לי' : 'Brief me', kind: 'brief', primary: true }, { label: he ? 'אחר כך' : 'Later', kind: 'dismiss' }],
    });
  }

  // The evening summary, once it is written and until it has been heard (that evening only)
  const ev = state.eveningSummary;
  if (ev?.date === ymd && ev.text && !ev.spokenAt) {
    const heE = ev.lang === 'he';
    out.push({
      key: `evening:${ymd}`, kind: 'hollo:brief', eyebrow: heE ? 'ערב' : 'Evening summary', icon: 'brief', weight: 90, rtl: heE,
      text: heE ? 'סיכום הערב שלך מוכן: מה נשאר פתוח ומה מחכה מחר. לשמוע?' : 'Your evening summary is ready: what is still open and what tomorrow holds. Want to hear it?',
      chip: heE ? 'סיכום ערב' : 'Evening summary',
      actions: [{ label: heE ? 'תקריא לי' : 'Play it', kind: 'brief', primary: true }, { label: heE ? 'אחר כך' : 'Later', kind: 'dismiss' }],
    });
  }

  // Holidays you follow (Calendar → Holidays): a note the day before (from midday) and on the day
  const cal = cleanCalendarState(state.calendar, he ? 'he' : (typeof navigator !== 'undefined' ? navigator.language : 'en'));
  if (cal.calendars.find((c) => c.id === HOLIDAYS)?.shown !== false) {
    const dayIso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const tomorrow = dayIso(now + 86_400_000);
    for (const h of holidaysBetween(ymd, tomorrow, cal.holidays)) {
      const name = he ? h.name.he : h.name.en;
      const n = dayOfHoliday(h, ymd);
      const about = { label: he ? 'ספר לי עליו' : 'Tell me about it', kind: 'ask' as const, primary: true, prompt: he ? `ספר לי בקצרה על ${h.name.he}: מה חוגגים ואיך.` : `Tell me briefly about ${h.name.en}: what it marks and how people celebrate.` };
      if (n === 0 && h.date === tomorrow && cal.holidayNotes?.dayBefore !== false && today.getHours() >= 12) {
        out.push({
          key: `holiday:${h.id}:${h.date}:before`, kind: 'hollo:holidays', source: name, eyebrow: he ? 'חג' : 'Holiday', icon: 'calendar', holiday: { icon: h.icon, hue: h.hue }, weight: 50, rtl: he,
          text: he ? (h.eve ? `${name} מתחיל הערב.` : `מחר ${name}.`) : (h.eve ? `${name} begins this evening.` : `Tomorrow is ${name}.`),
          card: { title: name, sub: [h.days > 1 ? (he ? `${h.days} ימים` : `${h.days} days`) : '', h.expected ? (he ? 'תאריך משוער' : 'expected date') : ''].filter(Boolean).join(' · ') || undefined },
          chip: name, chipSub: h.eve ? (he ? 'מתחיל הערב' : 'begins this evening') : (he ? 'מחר' : 'tomorrow'),
          actions: [about, { label: he ? 'תודה' : 'Thanks', kind: 'dismiss' }],
        });
      } else if (n > 0 && cal.holidayNotes?.onDay !== false && (n === 1 || h.id === 'hanukkah')) {
        const candle = h.id === 'hanukkah' && n < 8 ? (he ? ` הערב מדליקים ${n + 1} נרות.` : ` ${n + 1} candles tonight.`) : '';
        out.push({
          key: `holiday:${h.id}:${h.date}:day${n}`, kind: 'hollo:holidays', source: name, eyebrow: he ? 'חג' : 'Holiday', icon: 'calendar', holiday: { icon: h.icon, hue: h.hue }, weight: 55, rtl: he,
          text: (h.days > 1 ? (he ? `${name}, יום ${n} מתוך ${h.days}.` : `${name}, day ${n} of ${h.days}.`) : (he ? `היום ${name}. חג שמח!` : `Today is ${name}. Happy ${h.name.en}!`)) + candle,
          card: { title: name, sub: h.expected ? (he ? 'תאריך משוער' : 'expected date') : undefined },
          chip: name, chipSub: he ? 'היום' : 'today',
          actions: [about, { label: he ? 'תודה' : 'Thanks', kind: 'dismiss' }],
        });
      }
    }
  }

  // Your own events (the Hollo calendar) next to the apps' ones
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const holloToday = holloEntries(cal, dayStart, dayStart + 86_400_000)
    .filter((e) => e.date === ymd && e.time)
    .map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.time, location: e.location, plugin: undefined as string | undefined }));

  // What's next on the calendar, within the next three hours
  for (const e of [...holloToday, ...extensionCalendarEvents(state)]) {
    if (!e.time || (e.date && e.date !== ymd) || !suggestsFrom(state, e.plugin)) continue;
    const [h, m] = e.time.split(':').map(Number);
    if (Number.isNaN(h)) continue;
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m || 0).getTime();
    const mins = (at - now) / 60000;
    if (mins < 20 || mins > 180) continue;
    const heE = HE.test(e.title);
    out.push({
      key: `event:${e.id}:${ymd}`, kind: 'hollo:coming-up', source: e.plugin ? pluginName(e.plugin) : undefined, eyebrow: heE ? 'בקרוב' : 'Coming up', icon: 'calendar', weight: Math.round(92 - mins / 10), rtl: heE,
      text: heE ? `${e.title} ב-${e.time}. להזכיר לך חצי שעה לפני?` : `${e.title} at ${e.time}. Want a reminder half an hour before?`,
      card: { title: e.title, sub: [e.time, e.location].filter(Boolean).join(' · ') },
      chip: heE ? `תזכורת ל${clip(e.title, 30)}` : `Remind me about ${clip(e.title, 30)}`,
      chipSub: [heE ? `היום ב-${e.time}` : `today at ${e.time}`, e.location].filter(Boolean).join(' · '),
      actions: [
        { label: heE ? 'הזכר לי' : 'Remind me', kind: 'remind', primary: true, text: e.title, at: localStamp(at), minutesBefore: 30 },
        { label: heE ? 'לא צריך' : 'No need', kind: 'dismiss' },
      ],
    });
  }

  // A followed team playing today or tomorrow
  for (const g of sports) {
    const at = new Date(g.when.endsWith('Z') || g.when.includes('+') ? g.when : `${g.when}Z`).getTime();
    const hours = (at - now) / 3600_000;
    if (!(hours > 0.5 && hours < 30)) continue;
    out.push({
      key: `game:${g.title}:${g.when}`, kind: 'hollo:games', source: g.team, eyebrow: he ? 'משחק' : 'Game', icon: 'game', weight: 60,
      text: he ? `${g.team} משחקת ${dayWord(at, true)} ב-${clock(at)}. להזכיר לך לפני?` : `${g.team} play ${dayWord(at, false)} at ${clock(at)}. Want a reminder before kick-off?`,
      card: { title: g.title, sub: [g.league, `${dayWord(at, he)} · ${clock(at)}`].filter(Boolean).join(' · ') },
      chip: clip(g.title, 36),
      chipSub: [g.league, `${dayWord(at, he)} · ${clock(at)}`].filter(Boolean).join(' · '),
      actions: [
        { label: he ? 'הזכר לי' : 'Remind me', kind: 'remind', primary: true, text: g.title, at: localStamp(at), minutesBefore: 30 },
        { label: he ? 'תן לי תצוגה מקדימה' : 'Preview the game', kind: 'ask', prompt: he ? `תן לי תצוגה מקדימה קצרה למשחק ${g.title}.` : `Give me a short preview of ${g.title}.` },
        { label: he ? 'לא עכשיו' : 'Not now', kind: 'dismiss' },
      ],
    });
  }

  // Messages: someone waiting, an event from a group, a deal or a post from a followed channel.
  // Only the newest post: a busy channel shouldn't fill the chat.
  let posts = 0;
  // pendingInbox already leaves out what no longer matters (past events, ones on the calendar, old posts)
  for (const item of suggestsFrom(state, 'needs-you') ? pendingInbox(state, undefined, now) : []) {
    const n = fromInbox(item, now);
    if (!n) continue;
    if (n.icon === 'post' && posts++ >= 1) continue;
    out.push(n);
  }

  // What plugins sent with host.suggest (a pickup in 30 minutes, the milk ran out…)
  for (const p of state.pluginSuggestionInbox || []) {
    if ((p.expires ?? p.at + 86400_000) <= now || !suggestsFrom(state, p.plugin)) continue;
    const manifest = [...BUILTIN_PLUGINS, ...extensionPlugins()].find((m) => m.id === p.plugin);
    const spec = manifest?.suggestions?.find((k) => k.id === p.kind);
    const rtl = HE.test(p.text);
    out.push({
      key: `plugin:${p.id}`, kind: `${p.plugin}:${p.kind}`, source: p.source, pluginSuggestionId: p.id,
      eyebrow: spec?.label || manifest?.name || p.plugin, icon: 'plugin', rtl,
      weight: importanceScore(p.importance, spec?.importance),
      text: p.text,
      card: p.title ? { title: p.title, sub: p.sub } : undefined,
      chip: clip(p.title || p.text, 40),
      chipSub: [spec?.label, manifest?.name].filter(Boolean).join(' · '),
      actions: [
        ...(p.actions || []).map((a, i) => ({ label: a.label, kind: 'ask' as const, prompt: a.prompt, primary: i === 0 })),
        { label: rtl ? 'לא עכשיו' : 'Not now', kind: 'dismiss' as const },
      ],
    });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

// ---------- does a suggestion belong in the talk you are having? ----------

const STOP = new Set('the and for you your with this that what when from have about more than just there their they them were will would could should tell know today some something new אני אתה את של על עם זה זאת מה מתי איך למה כמה יש אין גם רק כל עוד היום מחר אחרי לפני אבל או אם כי לי לך לו לה לנו שלי שלך היא הוא הם'.split(' '));
const words = (s: string) => new Set(
  s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ')
    // Hebrew glues ב/ל/מ/ה/ו/ש/כ to the word: compare without one of them
    .map((w) => (/^[בלמהושכ][\u0590-\u05FF]{3,}$/.test(w) ? w.slice(1) : w))
    .filter((w) => w.length >= 3 && !STOP.has(w))
);

/** True when the suggestion shares a real word with what you are talking about (a team, a group, a product). */
export function relatedToTalk(n: Nudge, talk: string): boolean {
  if (!talk.trim()) return false;
  const mine = words([n.chip, n.chipSub, n.card?.title, n.card?.sub].filter(Boolean).join(' '));
  for (const w of words(talk)) if (mine.has(w)) return true;
  return false;
}

// ---------- pacing: what has been shown, dismissed or done (per device) ----------

const LOG_KEY = 'orion.nudges';
interface NudgeLog { shown: Record<string, number>; closed: Record<string, number> }

export function readLog(): NudgeLog {
  try {
    const v = JSON.parse(localStorage.getItem(LOG_KEY) || '{}');
    return { shown: v.shown || {}, closed: v.closed || {} };
  } catch {
    return { shown: {}, closed: {} };
  }
}

export function writeLog(log: NudgeLog): void {
  const week = Date.now() - 7 * 86400_000;
  const prune = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).filter(([, t]) => t > week));
  try { localStorage.setItem(LOG_KEY, JSON.stringify({ shown: prune(log.shown), closed: prune(log.closed) })); } catch { /* storage is a nicety */ }
}

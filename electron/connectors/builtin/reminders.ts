import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { cancelReminder, createReminder } from '../../engine/reminderRunner';
import { findReminder, listText, repeatText, setText, upcomingReminders } from '../../engine/reminders';
import { matchChats } from '../../engine/skills';
import type { ReplyCondition } from '../../types';

/** The chat an "unless they reply" reminder watches: a person first, the best match by name */
function replyChat(name: string, text: string): ReplyCondition | { error: string } {
  const state = getStore().getState();
  const he = /[\u0590-\u05FF]/.test(`${name} ${text}`);
  if (!state.privacy.whatsappEnabled && !state.privacy.telegramEnabled) {
    return { error: he ? 'כדי לדעת אם ענו לך צריך לחבר WhatsApp או Telegram (הגדרות → הודעות).' : 'To know whether they replied, connect WhatsApp or Telegram first (Settings → Messages).' };
  }
  const enabled = (c: { source?: string }) => ((c.source || 'whatsapp') === 'telegram' ? state.privacy.telegramEnabled : state.privacy.whatsappEnabled);
  const people = matchChats(state, name, { kind: 'person' }).filter(enabled);
  const c = people[0] || matchChats(state, name).filter(enabled)[0];
  if (!c) return { error: he ? `לא מצאתי צ'אט בשם "${name}" ב-WhatsApp או ב-Telegram.` : `I couldn't find a chat called "${name}" in WhatsApp or Telegram.` };
  return { chatId: c.id, chatName: c.name, source: c.source || 'whatsapp' };
}

/**
 * Reminders at a clock time: "remind me at 21:30", "half an hour before the game tomorrow at 22:00".
 * Hollo's own (a notification here, a notice on the phone, Telegram when connected), not a Mac timer:
 * kept across restarts and delivered late if the app was closed when it came due.
 */
export const remindersConnector: HolloConnector = {
  id: 'reminders',
  name: 'Reminders',
  category: 'productivity',
  tier: 'core',
  description: 'Reminders at a set time, once or repeating: a notification on this computer and the phone (and Telegram when connected), plus a message in the chat. Kept across restarts.',
  configSchema: [],
  actions: [
    { name: 'list_reminders', permission: 'read', description: 'List upcoming reminders' },
    {
      name: 'remind_at',
      permission: 'write',
      description: 'Remind the user at a date and time (local time), once or on a repeat (every day, chosen weekdays, every month or year, every N hours). For "N minutes before <event at time>", give the event time in at and minutesBefore.',
      paramsSchema: { text: 'string', at: 'string? (local "YYYY-MM-DD HH:mm")', unlessReplyFrom: 'string? (a WhatsApp/Telegram chat name)', minutesBefore: 'number?', inMinutes: 'number?', repeat: 'string? (daily|weekdays|weekly|monthly|yearly|hourly|"every 3 hours")', days: 'string[]? (sun..sat, for weekly)', everyMinutes: 'number?', until: 'string? (YYYY-MM-DD)' },
    },
    { name: 'cancel_reminder', permission: 'write', description: 'Cancel an upcoming reminder', paramsSchema: { id: 'string (id or words of its text)' } },
  ],
  promptInstructions: () => {
    const up = upcomingReminders(getStore().getState().reminders).slice(0, 10);
    return [
      '- connector="reminders", action="remind_at", params={"text":"Arsenal vs Real Madrid","at":"2026-12-09 22:00","minutesBefore":30} — Remind the user at a clock time ("remind me at 21:30…", "remind me tomorrow…", "remind me half an hour before the game", "תזכיר לי…"). "at" is LOCAL time "YYYY-MM-DD HH:mm" (use the current date above for today/tomorrow); for "N minutes before X", give X\'s time in "at" and N in "minutesBefore" — do not compute it yourself. Use {"text":"...","inMinutes":90} for "in 90 minutes". It is a notification on the computer and phone and a message in this chat, and survives restarts. Use THIS for any reminder at a time — not mac_system.set_timer, and not mac_system.create_reminder (that is a to-do in the Apple Reminders / Outlook task list).',
      '- Repeating reminders use the same action with "repeat": {"text":"Put the bins out","at":"20:00","repeat":"weekly","days":["sun"]} for "every Sunday at 8pm"; "repeat":"daily" for "every morning at 7:30" (at "07:30"); "repeat":"weekdays" for work days (Sun–Thu in Hebrew, Mon–Fri in English); "repeat":"monthly" / "yearly" take the day from "at" ("every month on the 1st" → at "2027-01-01 09:00"); "repeat":"every 3 hours" (or "hourly") for intervals, which skip quiet hours; "until":"YYYY-MM-DD" to stop. "תזכיר לי כל יום ראשון…", "כל בוקר", "כל חודש" are repeating reminders — never a watch, routine or timer.',
      '- "Remind me / let me know if Dani hasn\'t replied by 18:00", "תזכיר לי אם דני לא עונה עד מחר בבוקר": the same action with "unlessReplyFrom":"<chat name as the user said it>" — {"text":"Dani hasn\'t answered about the contract","at":"2026-12-09 18:00","unlessReplyFrom":"Dani"}. Hollo checks the WhatsApp/Telegram chat at that time and reminds only if no reply came. With no time given, use tomorrow 09:00. Never a web watch.',
      '- connector="reminders", action="list_reminders" | "cancel_reminder", params={"id":"..."} — See or cancel reminders (cancelling a repeating one stops all of it).',
      up.length ? `The user's upcoming reminders: ${up.map((r) => `${r.id} "${r.text}" at ${new Date(r.at).toLocaleString('en-GB')}${r.repeat ? ` (${repeatText(r.repeat, r.at, false)})` : ''}`).join('; ')}.` : '',
    ].filter(Boolean);
  },
  async healthCheck() {
    const n = upcomingReminders(getStore().getState().reminders).length;
    return { status: 'online', detail: n ? `${n} upcoming` : 'No upcoming reminders' };
  },
  async execute(action, params) {
    const reminders = () => getStore().getState().reminders;
    switch (action) {
      case 'list_reminders': {
        const all = reminders();
        const he = upcomingReminders(all).some((r) => r.lang === 'he');
        return { ok: true, summary: listText(all, he), data: upcomingReminders(all).map(({ id, text, at, eventAt, repeat }) => ({ id, text, at: new Date(at).toLocaleString('en-GB'), eventAt, repeat: repeat ? repeatText(repeat, at, false) : undefined })) };
      }
      case 'remind_at': {
        const who = String(params.unlessReplyFrom ?? params.ifNoReplyFrom ?? '').trim();
        let unlessReply: ReplyCondition | undefined;
        if (who) {
          const found = replyChat(who, String(params.text ?? ''));
          if ('error' in found) return { ok: false, summary: found.error };
          unlessReply = found;
        }
        const r = createReminder(params, String(params.conversationId ?? '').trim() || undefined, { unlessReply, private: params.private === true });
        if ('error' in r) return { ok: false, summary: r.error };
        return { ok: true, summary: setText(r), data: { id: r.id, text: r.text, at: r.at, eventAt: r.eventAt, ...(r.repeat ? { repeat: r.repeat } : {}), status: 'set' } };
      }
      case 'cancel_reminder': {
        const target = findReminder(reminders(), String(params.id ?? params.text ?? ''));
        const done = target ? cancelReminder(target.id) : null;
        if (!done) return { ok: false, summary: 'No upcoming reminder like that.' };
        return { ok: true, summary: done.lang === 'he' ? `ביטלתי את התזכורת${done.repeat ? ' החוזרת' : ''}: ${done.text}` : `Cancelled the ${done.repeat ? 'repeating ' : ''}reminder: ${done.text}` };
      }
      default:
        return { ok: false, summary: `Unknown reminders action: ${action}` };
    }
  },
};

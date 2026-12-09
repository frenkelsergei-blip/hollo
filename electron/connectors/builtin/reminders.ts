import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { cancelReminder, createReminder } from '../../engine/reminderRunner';
import { findReminder, listText, setText, upcomingReminders } from '../../engine/reminders';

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
  description: 'Reminders at a set time: a notification on this computer and the phone (and Telegram when connected), plus a message in the chat. Kept across restarts.',
  configSchema: [],
  actions: [
    { name: 'list_reminders', permission: 'read', description: 'List upcoming reminders' },
    {
      name: 'remind_at',
      permission: 'write',
      description: 'Remind the user at a date and time (local time). For "N minutes before <event at time>", give the event time in at and minutesBefore.',
      paramsSchema: { text: 'string', at: 'string? (local "YYYY-MM-DD HH:mm")', minutesBefore: 'number?', inMinutes: 'number?' },
    },
    { name: 'cancel_reminder', permission: 'write', description: 'Cancel an upcoming reminder', paramsSchema: { id: 'string (id or words of its text)' } },
  ],
  promptInstructions: () => {
    const up = upcomingReminders(getStore().getState().reminders).slice(0, 10);
    return [
      '- connector="reminders", action="remind_at", params={"text":"Arsenal vs Real Madrid","at":"2026-12-09 22:00","minutesBefore":30} — Remind the user at a clock time ("remind me at 21:30…", "remind me tomorrow…", "remind me half an hour before the game", "תזכיר לי…"). "at" is LOCAL time "YYYY-MM-DD HH:mm" (use the current date above for today/tomorrow); for "N minutes before X", give X\'s time in "at" and N in "minutesBefore" — do not compute it yourself. Use {"text":"...","inMinutes":90} for "in 90 minutes". It is a notification on the computer and phone and a message in this chat, and survives restarts. Use THIS for any reminder at a time — not mac_system.set_timer, and not Apple Reminders (create_reminder has no due time).',
      '- connector="reminders", action="list_reminders" | "cancel_reminder", params={"id":"..."} — See or cancel reminders.',
      up.length ? `The user's upcoming reminders: ${up.map((r) => `${r.id} "${r.text}" at ${new Date(r.at).toLocaleString('en-GB')}`).join('; ')}.` : '',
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
        return { ok: true, summary: listText(all, he), data: upcomingReminders(all).map(({ id, text, at, eventAt }) => ({ id, text, at: new Date(at).toLocaleString('en-GB'), eventAt })) };
      }
      case 'remind_at': {
        const r = createReminder(params, String(params.conversationId ?? '').trim() || undefined);
        if ('error' in r) return { ok: false, summary: r.error };
        return { ok: true, summary: setText(r), data: { id: r.id, text: r.text, at: r.at, eventAt: r.eventAt, status: 'set' } };
      }
      case 'cancel_reminder': {
        const target = findReminder(reminders(), String(params.id ?? params.text ?? ''));
        const done = target ? cancelReminder(target.id) : null;
        if (!done) return { ok: false, summary: 'No upcoming reminder like that.' };
        return { ok: true, summary: done.lang === 'he' ? `ביטלתי את התזכורת: ${done.text}` : `Cancelled the reminder: ${done.text}` };
      }
      default:
        return { ok: false, summary: `Unknown reminders action: ${action}` };
    }
  },
};

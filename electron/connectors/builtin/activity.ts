import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { logBetween, logText } from '../../engine/actionLog';

/**
 * "What did you do today?": the log of what Hollo changed (engine/actionLog.ts), for the chat. Part of
 * Hollo (core): always on, no switch.
 */
export const activityConnector: HolloConnector = {
  id: 'activity',
  name: 'What Hollo did',
  category: 'productivity',
  tier: 'core',
  description: 'The log of what Hollo did that changed something (sent, added, moved, deleted), last 30 days, kept on this computer.',
  configSchema: [],
  actions: [
    { name: 'recent', permission: 'read', description: 'What Hollo did: days back (1 = today), or from/to dates, and optional words to match', paramsSchema: { days: 'number?', from: 'string? (YYYY-MM-DD)', to: 'string? (YYYY-MM-DD)', query: 'string?' } },
  ],
  promptInstructions: () => [
    '- connector="activity", action="recent", params={"days":1} — What you (Hollo) did that changed something: messages sent, events and reminders added, things deleted. Use it for "what did you do today?", "did you send it?", "מה עשית היום?", "שלחת את ההודעה לדני?". "query" narrows it ("Dani"), "from"/"to" give dates. Answer from it; never claim an action that is not in it.',
  ],
  async healthCheck() {
    return { status: 'online', detail: `${(getStore().getState().actionLog || []).length} actions kept` };
  },
  async execute(action, params) {
    if (action !== 'recent') return { ok: false, summary: `Unknown activity action: ${action}` };
    const now = new Date();
    const day = (s: unknown) => {
      const m = String(s ?? '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
    };
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const days = Math.max(1, Math.min(30, Math.round(Number(params.days) || 1)));
    const from = day(params.from) ?? today - (days - 1) * 86_400_000;
    const to = (day(params.to) ?? today) + 86_400_000;
    const query = String(params.query ?? '').trim().slice(0, 80);
    const found = logBetween(getStore().getState().actionLog, from, Math.min(to, now.getTime() + 60_000), query);
    const he = /[֐-׿]/.test(query) || /\bhe\b|hebrew|עברית/i.test(String(getStore().getState().profile?.languages || ''));
    return { ok: true, summary: found.length ? `${found.length} action${found.length === 1 ? '' : 's'}` : 'Nothing done in that time', data: logText(found, he) };
  },
};

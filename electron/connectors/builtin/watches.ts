import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { checkWatch, createWatch, deleteWatch, findWatch, updateWatch } from '../../engine/watchRunner';
import { clampEvery, everyText, listText, nextCheckAt } from '../../engine/watches';

/**
 * Watches: background tasks that keep checking something for you ("tell me when…") and alert you
 * when it happens. The chat creates them; the Watches screen lists, pauses and deletes them.
 */
export const watchesConnector: HolloConnector = {
  id: 'watches',
  name: 'Watches',
  category: 'productivity',
  tier: 'core',
  description: 'Background watches: “tell me when flights to Rome drop under $300”. Hollo checks on a schedule with web search and alerts you (notification and Telegram) when it happens.',
  configSchema: [],
  actions: [
    { name: 'list_watches', permission: 'read', description: 'List the user’s watches with their status and last finding' },
    { name: 'create_watch', permission: 'write', description: 'Start a background watch that checks something over time and alerts when a condition is met', paramsSchema: { request: 'string (the user’s request in their words)', everyMinutes: 'number?', untilHit: 'boolean?', deep: 'boolean?' } },
    { name: 'check_watch', permission: 'write', description: 'Check a watch right now', paramsSchema: { id: 'string' } },
    { name: 'pause_watch', permission: 'write', description: 'Pause a watch', paramsSchema: { id: 'string' } },
    { name: 'resume_watch', permission: 'write', description: 'Turn a paused or finished watch back on', paramsSchema: { id: 'string' } },
    { name: 'update_watch', permission: 'write', description: 'Change how often a watch checks, or whether it stops after the first alert', paramsSchema: { id: 'string', everyMinutes: 'number?', untilHit: 'boolean?', deep: 'boolean?' } },
    { name: 'delete_watch', permission: 'destructive', description: 'Delete a watch', paramsSchema: { id: 'string' } },
  ],
  promptInstructions: () => {
    const live = (getStore().getState().watches || []).filter((w) => w.status !== 'done').slice(0, 15);
    return [
      '- connector="watches", action="create_watch", params={"request":"the user\'s words"} — When the user wants to be told LATER when something happens or changes (a price drops, tickets go on sale, an apartment appears, a release comes out): start a background watch. Do not answer the question now instead.',
      '- connector="watches", action="list_watches" | "pause_watch" | "resume_watch" | "delete_watch" | "check_watch", params={"id":"..."} — Manage watches.',
      live.length ? `The user's watches: ${live.map((w) => `${w.id} "${w.title}" (${w.status})`).join('; ')}.` : '',
    ].filter(Boolean);
  },
  async healthCheck() {
    const n = (getStore().getState().watches || []).filter((w) => w.status === 'active').length;
    return { status: 'online', detail: n ? `${n} active watches` : 'No active watches' };
  },
  async execute(action, params) {
    const str = (k: string) => String(params[k] ?? '').trim();
    const target = () => findWatch(str('id') || str('title'));
    switch (action) {
      case 'list_watches': {
        const all = getStore().getState().watches || [];
        const hebrew = all.some((w) => w.lang === 'he');
        return {
          ok: true,
          summary: listText(all, hebrew),
          data: all.map((w) => ({ id: w.id, title: w.title, status: w.status, every: everyText(w.everyMinutes, false), lastValue: w.lastValue, lastSummary: w.lastSummary, nextCheckAt: nextCheckAt(w) })),
        };
      }
      case 'create_watch': {
        const request = str('request') || str('goal');
        if (!request) return { ok: false, summary: 'What should I watch?' };
        const every = Number(params.everyMinutes);
        const w = await createWatch(request, {
          conversationId: str('conversationId') || undefined,
          everyMinutes: Number.isFinite(every) && every > 0 ? clampEvery(every) : undefined,
          untilHit: typeof params.untilHit === 'boolean' ? params.untilHit : undefined,
          deep: typeof params.deep === 'boolean' ? params.deep : undefined,
        });
        const he = w.lang === 'he';
        return {
          ok: true,
          summary: he
            ? `פתחתי מעקב: ״${w.title}״. אבדוק ${everyText(w.everyMinutes, true)} ואודיע כש${w.condition.replace(/^כש/, '')}.`
            : `Watching “${w.title}”. I’ll check ${everyText(w.everyMinutes, false)} and tell you when: ${w.condition}.`,
          data: { id: w.id },
        };
      }
      case 'check_watch': {
        const w = target();
        if (!w) return { ok: false, summary: 'Watch not found' };
        const r = await checkWatch(w.id);
        return { ok: r.ok, summary: r.error || r.check?.summary || 'Checked', data: r.check };
      }
      case 'pause_watch':
      case 'resume_watch': {
        const w = target();
        if (!w) return { ok: false, summary: 'Watch not found' };
        updateWatch(w.id, { status: action === 'pause_watch' ? 'paused' : 'active' });
        return { ok: true, summary: `${action === 'pause_watch' ? 'Paused' : 'Watching again'}: ${w.title}` };
      }
      case 'update_watch': {
        const w = target();
        if (!w) return { ok: false, summary: 'Watch not found' };
        const every = Number(params.everyMinutes);
        updateWatch(w.id, {
          ...(Number.isFinite(every) && every > 0 ? { everyMinutes: clampEvery(every) } : {}),
          ...(typeof params.untilHit === 'boolean' ? { untilHit: params.untilHit } : {}),
          ...(typeof params.deep === 'boolean' ? { deep: params.deep } : {}),
        });
        return { ok: true, summary: `Updated: ${w.title}` };
      }
      case 'delete_watch': {
        const w = target();
        if (!w) return { ok: false, summary: 'Watch not found' };
        deleteWatch(w.id);
        return { ok: true, summary: `Deleted: ${w.title}` };
      }
      default:
        return { ok: false, summary: `Unknown action ${action}` };
    }
  },
};

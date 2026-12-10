import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { addJob, giveCodeTask, resolveChats, setJobChats, askHelper, checkHelper, createHelper, deleteHelper, findHelper, helpersOf, jobsOf, updateHelper } from '../../engine/helperRunner';
import { HELPER_LOOKS, cleanLookParts, helpersListText } from '../../engine/helpers';
import { clampEvery, everyText } from '../../engine/watches';
import type { Helper } from '../../types';

const STYLES: Array<Helper['reportStyle']> = ['found', 'every', 'brief'];

/**
 * Helpers: named sub-assistants ("Zip, the flight hunter") that run watches with their own model and
 * report to Hollo, who passes the report on in the chat. The chat and the Helpers screen make them.
 */
/** A helper that reads WhatsApp / Telegram or runs on local models: what it found is private */
export function readsChats(h: Pick<Helper, 'localOnly' | 'sources'>): boolean {
  return Boolean(h.localOnly) || (h.sources || []).includes('chats');
}

export const helpersConnector: HolloConnector = {
  id: 'helpers',
  name: 'Helpers',
  category: 'productivity',
  tier: 'core',
  description: 'Helpers: little assistants with a name, a job and a character that work in the background (with web search) and report to Hollo.',
  configSchema: [],
  actions: [
    { name: 'list_helpers', permission: 'read', description: 'List the user’s helpers, what each is doing and its last report' },
    { name: 'create_helper', permission: 'write', description: 'Make a helper: a named background assistant with a job, that keeps checking and reports to the assistant', paramsSchema: { job: 'string (in the user’s words)', name: 'string?', role: 'string?', look: 'string?', modelId: 'string?', reportStyle: '"found"|"every"|"brief"?', everyMinutes: 'number?', chats: 'string[]? (WhatsApp / Telegram group names it reads instead of the web; read on this computer only)' } },
    { name: 'give_code_task', permission: 'write', description: 'Have a helper do a coding job on one of the user\'s projects (Claude Code / Codex on its own branch, never pushed); it reports when done', paramsSchema: { id: 'string', project: 'string', task: 'string', tool: '"claude"|"codex"|"local"?' } },
    { name: 'set_job_chats', permission: 'write', description: 'Change which WhatsApp / Telegram chats a helper\'s chat job reads', paramsSchema: { watchId: 'string', chats: 'string[] (chat ids or names)' } },
    { name: 'add_job', permission: 'write', description: 'Give a helper one more thing to keep checking', paramsSchema: { id: 'string', request: 'string', everyMinutes: 'number?', chats: 'string[]?' } },
    { name: 'ask_helper', permission: 'read', description: 'Ask a helper what it found', paramsSchema: { id: 'string', question: 'string?' } },
    { name: 'check_helper', permission: 'write', description: 'Have a helper check everything now', paramsSchema: { id: 'string' } },
    { name: 'update_helper', permission: 'write', description: 'Rename a helper or change its role, job, character, model or how it reports', paramsSchema: { id: 'string', name: 'string?', role: 'string?', job: 'string?', look: 'string?', modelId: 'string?', reportStyle: 'string?' } },
    { name: 'pause_helper', permission: 'write', description: 'Pause a helper', paramsSchema: { id: 'string' } },
    { name: 'resume_helper', permission: 'write', description: 'Turn a paused helper back on', paramsSchema: { id: 'string' } },
    { name: 'delete_helper', permission: 'write', description: 'Delete a helper and its watches', paramsSchema: { id: 'string' } },
  ],
  promptInstructions: () => {
    // What a helper that reads your chats found stays out of every prompt (it may go to a cloud model)
    const all = helpersOf().slice(0, 12);
    return [
      '- connector="helpers", action="create_helper", params={"job":"the user\'s words","name":"if they gave one"} — When the user asks for a helper / agent / sub-assistant to keep doing something in the background and report back.',
      '- connector="helpers", action="ask_helper" | "update_helper" | "pause_helper" | "resume_helper" | "delete_helper" | "check_helper", params={"id":"..."} — Talk to, update, or manage a helper.',
      all.length ? `The user's helpers: ${all.map((h) => `${h.id} "${h.name}" (${h.role}, ${h.status})${h.lastReport && !readsChats(h) ? ` last report: ${h.lastReport.value || h.lastReport.summary.slice(0, 80)}` : ''}`).join('; ')}.` : '',
    ].filter(Boolean);
  },
  async healthCheck() {
    const n = helpersOf().filter((h) => h.status === 'active').length;
    return { status: 'online', detail: n ? `${n} helpers working` : 'No helpers yet' };
  },
  async execute(action, params) {
    const str = (k: string) => String(params[k] ?? '').trim();
    const target = () => findHelper(str('id') || str('name'));
    const every = Number(params.everyMinutes);
    const everyMinutes = Number.isFinite(every) && every > 0 ? clampEvery(every) : undefined;
    const list = (k: string): string[] | undefined => {
      const v = params[k];
      const arr = Array.isArray(v) ? v.map(String) : typeof v === 'string' && v.trim() ? v.split(',') : [];
      const out = arr.map((x) => x.trim()).filter(Boolean);
      return out.length ? out : undefined;
    };
    // What a helper read in your chats stays on this computer: this answer may go to a cloud model
    switch (action) {
      case 'list_helpers': {
        const all = helpersOf();
        const hebrew = all.some((h) => h.lang === 'he');
        return {
          ok: true,
          summary: helpersListText(all, hebrew),
          data: all.map((h) => ({ id: h.id, name: h.name, role: h.role, status: h.status, lastReport: readsChats(h) ? undefined : h.lastReport, jobs: jobsOf(h.id).map((w) => w.title) })),
        };
      }
      case 'create_helper': {
        const job = str('job') || str('request');
        if (!job) return { ok: false, summary: 'What should the helper do?' };
        const look = params.look === null || str('look') === 'none' ? null : HELPER_LOOKS.find((l) => l.toLowerCase() === str('look').toLowerCase());
        const style = STYLES.find((s) => s === str('reportStyle'));
        try {
          const { helper, watch } = await createHelper({
            job, name: str('name') || undefined, role: str('role') || undefined, look, lookParts: cleanLookParts(params.lookParts), modelId: str('modelId') || undefined,
            reportStyle: style, everyMinutes, conversationId: str('conversationId') || undefined, chats: list('chats'),
          });
          const he = helper.lang === 'he';
          return {
            ok: true,
            summary: he
              ? `${helper.name} (${helper.role}) מתחיל לעבוד: ${watch.title}. בודק ${everyText(watch.everyMinutes, true)} ומדווח לי כשהוא מוצא משהו.`
              : `${helper.name} (${helper.role}) is on it: ${watch.title}. Checking ${everyText(watch.everyMinutes, false)} and reporting to me when it finds something.`,
            data: { id: helper.id, watchId: watch.id },
          };
        } catch (err) {
          return { ok: false, summary: err instanceof Error ? err.message : String(err) };
        }
      }
      case 'give_code_task': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        const project = str('project');
        const task = str('task');
        if (!project || !task) return { ok: false, summary: 'Which project, and what should it do?' };
        const tool = (['claude', 'codex', 'local'] as const).find((t) => t === str('tool'));
        const r = await giveCodeTask(h.id, project, task, { tool, conversationId: str('conversationId') || undefined });
        return { ok: r.ok, summary: r.ok ? `${h.name}: ${r.summary} It reports when the job ends.` : r.summary, data: r.job ? { jobId: r.job.id } : undefined };
      }
      case 'set_job_chats': {
        const ids = resolveChats('', list('chats'));
        const w = setJobChats(str('watchId'), ids);
        return w ? { ok: true, summary: `Reads ${w.chats?.length || 0} chats now.` } : { ok: false, summary: 'That job does not read chats.' };
      }
      case 'add_job': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        const request = str('request') || str('job');
        if (!request) return { ok: false, summary: 'What should it keep checking?' };
        const w = await addJob(h.id, request, everyMinutes, list('chats'));
        return w ? { ok: true, summary: `${h.name} is also checking: ${w.title}`, data: { watchId: w.id } } : { ok: false, summary: 'Helper not found' };
      }
      case 'ask_helper': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        if (readsChats(h)) {
          return { ok: true, summary: h.lang === 'he' ? `${h.name} קורא את הקבוצות שלך, אז הוא עונה רק כאן במחשב: כתוב לו ישירות בצ'אט ("${h.name}, מה מצאת?").` : `${h.name} reads your chats, so it answers only on this computer: write to it directly in the chat ("${h.name}, what did you find?").` };
        }
        return { ok: true, summary: await askHelper(h, str('question') || (h.lang === 'he' ? 'מה מצאת?' : 'What did you find?')) };
      }
      case 'check_helper': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        const r = await checkHelper(h.id);
        return readsChats(h) ? { ok: r.ok, summary: r.ok ? `${h.name} checked. If it found something it reports in the chat on this computer.` : r.summary } : r;
      }
      case 'update_helper': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        const style = STYLES.find((s) => s === str('reportStyle'));
        const patch: Parameters<typeof updateHelper>[1] = {};
        for (const k of ['name', 'role', 'job', 'modelId'] as const) if (params[k] !== undefined) patch[k] = str(k);
        if (params.look !== undefined) patch.look = HELPER_LOOKS.find((l) => l.toLowerCase() === str('look').toLowerCase()) || '';
        // Its own character from the editor; null takes it away (back to the preset)
        if (params.lookParts !== undefined) patch.lookParts = cleanLookParts(params.lookParts);
        if (style) patch.reportStyle = style;
        const out = updateHelper(h.id, patch);
        return { ok: Boolean(out), summary: `Updated: ${out?.name || h.name}` };
      }
      case 'pause_helper':
      case 'resume_helper': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        updateHelper(h.id, { status: action === 'pause_helper' ? 'paused' : 'active' });
        // Turning a helper back on also wakes its finished watches
        if (action === 'resume_helper') {
          getStore().updateState((d) => {
            for (const w of d.watches || []) if (w.helperId === h.id && w.status === 'paused') w.status = 'active';
          });
        }
        return { ok: true, summary: `${action === 'pause_helper' ? 'Paused' : 'Working again'}: ${h.name}` };
      }
      case 'delete_helper': {
        const h = target();
        if (!h) return { ok: false, summary: 'Helper not found' };
        deleteHelper(h.id);
        return { ok: true, summary: `Deleted: ${h.name}` };
      }
      default:
        return { ok: false, summary: `Unknown action ${action}` };
    }
  },
};

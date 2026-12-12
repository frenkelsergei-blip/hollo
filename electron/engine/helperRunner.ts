/**
 * Helpers in the app: making one (a helper and its first watch), changing, pausing and deleting it,
 * and answering "Zip, what did you find?". The checks themselves run in watchRunner.ts, which knows a
 * watch's helper and reports in its name.
 */
import { getStore } from '../store';
import type { CompanionLook, Helper, Watch } from '../types';
import { quickComplete, quickLocalComplete } from './modelRouter';
import { assistantNameOf } from './persona';
import { HELPER_PLAN_SYSTEM, MAX_HELPERS, fallbackRole, helperStatusText, matchChats, newHelper, parseHelperPlan, wantsChats } from './helpers';
import { checkWatch, createWatch, deleteWatch, reportFromHelper } from './watchRunner';
import { onJobFinished, startJob } from './codingJobs';
import type { CodingJob } from '../types';
import { codeReportLine } from './helpers';

let onChange: (() => void) | null = null;
export function setHelpersChanged(fn: () => void): void {
  onChange = fn;
}

export const helpersOf = () => getStore().getState().helpers || [];
export const jobsOf = (helperId: string): Watch[] => (getStore().getState().watches || []).filter((w) => w.helperId === helperId);

export function findHelper(idOrName: string): Helper | undefined {
  const key = idOrName.trim().toLowerCase();
  if (!key) return undefined;
  const all = helpersOf();
  return all.find((h) => h.id === idOrName) || all.find((h) => h.name.toLowerCase() === key)
    || (key.length >= 3 ? all.find((h) => h.name.toLowerCase().startsWith(key) || h.role.toLowerCase().includes(key)) : undefined);
}

export interface NewHelperInput {
  job: string;
  name?: string;
  role?: string;
  /** A character preset; null = none */
  look?: string | null;
  /** Its own character from the editor */
  lookParts?: CompanionLook | null;
  modelId?: string;
  reportStyle?: Helper['reportStyle'];
  everyMinutes?: number;
  conversationId?: string;
  /**
   * Chats it reads (WhatsApp / Telegram ids or names). Left out, a job that talks about groups or chats
   * gets the chats it names.
   */
  chats?: string[];
}

/** Chats Hollo may read: enabled inbox sources in Privacy, and the chat not turned Off. */
export function readableChats(state = getStore().getState()) {
  const off = new Set(state.privacy.offChats || []);
  return (state.inbox?.chats || []).filter((c) => !off.has(c.id)
    && (c.source === 'whatsapp'
      ? Boolean(state.privacy.whatsappEnabled)
      : c.source === 'telegram'
        ? Boolean(state.privacy.telegramEnabled)
        : true));
}

/** Ids or names → chat ids you can read; for a job that names its chats, the ones it names. */
export function resolveChats(job: string, given?: string[]): string[] {
  const chats = readableChats();
  if (given?.length) {
    return [...new Set(given.map((g) => {
      const key = g.trim().toLowerCase();
      return (chats.find((c) => c.id === g) || chats.find((c) => c.name.toLowerCase() === key)
        || chats.find((c) => key.length >= 3 && c.name.toLowerCase().includes(key)))?.id;
    }).filter((x): x is string => Boolean(x)))].slice(0, 5);
  }
  return wantsChats(job) ? matchChats(job, chats).map((c) => c.id) : [];
}

/** Make a helper and give it its first job (a watch that checks with its model and reports in its name). */
export async function createHelper(input: NewHelperInput): Promise<{ helper: Helper; watch: Watch }> {
  const job = input.job.trim();
  if (!job) throw new Error('What should the helper do?');
  if (helpersOf().length >= MAX_HELPERS) throw new Error(`You have ${MAX_HELPERS} helpers already. Delete one first.`);
  const chats = resolveChats(job, input.chats);
  if (input.chats?.length && !chats.length) throw new Error('Hollo can\'t read those chats. Turn on WhatsApp or Telegram in Privacy, and check the chat isn\'t turned off.');
  let role = input.role?.trim();
  if (!role) {
    const accept = (t: string) => parseHelperPlan(t) !== null;
    const state = getStore().getState();
    // A job about your chats is read by a model on this computer only
    const raw = await (chats.length
      ? quickLocalComplete(state, HELPER_PLAN_SYSTEM, job, 20000).then((t) => (t && accept(t) ? t : null))
      : quickComplete(state, HELPER_PLAN_SYSTEM, job, 20000, 'local', accept, { internalContext: true, localTries: 1 })
    ).catch(() => null);
    role = (raw && parseHelperPlan(raw)?.role) || fallbackRole(job);
  }
  const helper = newHelper({ ...input, job, role, taken: helpersOf(), sources: chats.length ? ['chats'] : ['web'], reportStyle: input.reportStyle });
  getStore().updateState((d) => {
    d.helpers = [...(d.helpers || []), helper];
  });
  onChange?.();
  const watch = await createWatch(job, { helperId: helper.id, conversationId: input.conversationId, everyMinutes: input.everyMinutes, untilHit: false, chats });
  return { helper, watch };
}

/** Give an existing helper one more job. */
export async function addJob(helperId: string, request: string, everyMinutes?: number, chatsIn?: string[]): Promise<Watch | null> {
  const h = helpersOf().find((x) => x.id === helperId);
  if (!h) return null;
  const chats = resolveChats(request, chatsIn);
  if (chats.length) {
    getStore().updateState((d) => {
      const x = (d.helpers || []).find((y) => y.id === helperId);
      if (!x) return;
      if (!x.sources.includes('chats')) x.sources = [...x.sources, 'chats'];
      x.localOnly = true;
    });
    onChange?.();
  }
  return createWatch(request, { helperId, conversationId: h.conversationId, everyMinutes, untilHit: false, chats });
}

/** Change which chats a helper's chat job reads (the UI's chat picker). */
export function setJobChats(watchId: string, chatIds: string[]): Watch | null {
  const ok = new Set(readableChats().map((c) => c.id));
  const chats = [...new Set(chatIds)].filter((c) => ok.has(c)).slice(0, 5);
  let out: Watch | null = null;
  getStore().updateState((d) => {
    const w = (d.watches || []).find((x) => x.id === watchId);
    if (!w || !w.chats) return;
    const now = Date.now();
    w.chats = chats;
    // A newly added chat is read from now on
    w.chatCursor = Object.fromEntries(chats.map((c) => [c, w.chatCursor?.[c] ?? now]));
    out = { ...w };
  });
  onChange?.();
  return out;
}

export function updateHelper(id: string, patch: Partial<Pick<Helper, 'name' | 'role' | 'job' | 'look' | 'modelId' | 'reportStyle' | 'status'>> & { lookParts?: CompanionLook | null }): Helper | null {
  let out: Helper | null = null;
  getStore().updateState((d) => {
    const h = (d.helpers || []).find((x) => x.id === id);
    if (!h) return;
    if (patch.name !== undefined) h.name = patch.name.trim().slice(0, 24) || h.name;
    if (patch.role !== undefined) h.role = patch.role.trim().slice(0, 40) || h.role;
    if (patch.job !== undefined) h.job = patch.job.trim().slice(0, 600) || h.job;
    if (patch.look !== undefined) h.look = patch.look || undefined;
    if (patch.lookParts !== undefined) h.lookParts = patch.lookParts || undefined;
    if (patch.modelId !== undefined) h.modelId = patch.modelId || undefined;
    if (patch.reportStyle) h.reportStyle = patch.reportStyle;
    if (patch.status) h.status = patch.status;
    out = { ...h };
  });
  onChange?.();
  return out;
}

/** Delete a helper and its watches. */
export function deleteHelper(id: string): boolean {
  let removed = false;
  for (const w of jobsOf(id)) deleteWatch(w.id);
  getStore().updateState((d) => {
    const before = (d.helpers || []).length;
    d.helpers = (d.helpers || []).filter((h) => h.id !== id);
    removed = d.helpers.length < before;
  });
  onChange?.();
  return removed;
}

/** Run every active job of a helper now. */
export async function checkHelper(id: string): Promise<{ ok: boolean; summary: string }> {
  const jobs = jobsOf(id).filter((w) => w.status === 'active');
  if (!jobs.length) return { ok: false, summary: 'This helper has nothing to check right now.' };
  const out = [];
  for (const w of jobs) out.push(await checkWatch(w.id));
  const bad = out.find((r) => !r.ok);
  return { ok: !bad, summary: bad?.error || out.map((r) => r.check?.summary).filter(Boolean).join(' ') || 'Checked' };
}

const ANSWER_SYSTEM = (h: Helper, assistant: string) => [
  `You are ${h.name}, a helper (${h.role}) working for ${assistant}. Your job: ${h.job}`,
  'The user asks you something. Answer briefly (1-3 sentences), in the language of the question, only from your notebook and last report below. If you have not found anything yet, say so and that you keep checking.',
].join('\n');

/** "Zip, what did you find?" — the helper answers from its notebook. */
export async function askHelper(h: Helper, question: string, privateConv = false): Promise<string> {
  const state = getStore().getState();
  const jobs = jobsOf(h.id);
  const facts = helperStatusText(h, jobs);
  const system = ANSWER_SYSTEM(h, assistantNameOf(state));
  const user = `${facts}\n\nQuestion: ${question}`;
  // What a chat helper found came from your chats: it answers with a model on this computer
  const local = privateConv || h.localOnly || jobs.some((w) => w.chats?.length);
  const raw = await (local
    ? quickLocalComplete(state, system, user, 30000)
    : quickComplete(state, system, user, 30000, 'local', undefined, { internalContext: true, localTries: 1 })
  ).catch(() => null);
  return raw?.trim() || facts;
}

// ---------- Coding jobs ----------

/**
 * "Pixel, fix the login bug in hollo": the helper starts a coding job (Claude Code / Codex, in its own
 * worktree and branch, never pushed) and reports to Hollo when it ends.
 */
export async function giveCodeTask(helperId: string, project: string, task: string, opts: { tool?: CodingJob['tool']; conversationId?: string } = {}): Promise<{ ok: boolean; summary: string; job?: CodingJob }> {
  const h = helpersOf().find((x) => x.id === helperId);
  if (!h) return { ok: false, summary: 'Helper not found' };
  const r = await startJob({ project, task, tool: opts.tool, conversationId: opts.conversationId || h.conversationId, helperId });
  if (r.ok && !h.sources.includes('code')) {
    getStore().updateState((d) => {
      const x = (d.helpers || []).find((y) => y.id === helperId);
      if (x && !x.sources.includes('code')) x.sources = [...x.sources, 'code'];
    });
    onChange?.();
  }
  return r;
}

let codeReportsOn = false;
/** When a helper's coding job ends, it reports in its name (call once at start). */
export function startHelperCodeReports(): void {
  if (codeReportsOn) return;
  codeReportsOn = true;
  onJobFinished((job) => {
    if (!job.helperId) return;
    const h = helpersOf().find((x) => x.id === job.helperId);
    if (!h) return;
    const rep = {
      at: Date.now(),
      jobId: job.id,
      jobTitle: `${job.project}: ${job.task.slice(0, 60)}`,
      value: job.status === 'done' ? (job.changes?.split('\n')[0] || undefined) : undefined,
      summary: (job.summary || '').slice(0, 400) || (job.status === 'done' ? 'Done' : job.status),
    };
    reportFromHelper(h.id, rep, codeReportLine(h, job), true, job.conversationId);
  });
}

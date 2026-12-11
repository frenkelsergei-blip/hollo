/**
 * Projects and coding jobs. Lists your projects (the Brain's projects folder + your GitHub repos),
 * reads their git status, answers questions about one, and runs a coding agent (Claude Code, Codex,
 * Antigravity, or Codex on a local LM Studio model) on a project in its own git worktree, so your
 * working folder is never touched. Progress is mirrored into a chat message as it happens.
 */
import { APP_HOME, execCli, spawnCli } from '../platform';
import { execFile, execFileSync, ChildProcess } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { promisify } from 'util';
import { getStore } from '../store';
import type { ChatMessage, CodingJob, CodingJobStep, HolloAppState, ProjectInfo } from '../types';
import { absorbUsage, buildExecEnv, resolveCliBinary, type TokenMeter } from './providers';
import { recordModelCall } from './usageLog';
import { normalizeRemote } from './projectNames';
import {
  AgentEvent, CodingTool, CODING_TOOLS, ProjectRef, TOOL_BINARIES, TOOL_LABEL,
  branchName, buildAgentArgs, parseAgentLine, projectRunOptions, wrapTask,
} from './codingAgents';

const execFileAsync = promisify(execFile);

/** Where job worktrees live (outside your projects folder, so the Brain's scan never reads them) */
export const WORKTREES_DIR = path.join(APP_HOME, 'worktrees');
const MAX_JOBS_KEPT = 40;
const MAX_STEPS = 60;
const JOB_TIMEOUT_MS = 60 * 60 * 1000;

let onChange: () => void = () => undefined;
const finishedListeners: Array<(job: CodingJob) => void> = [];
/** Called once each time a job's turn ends (done, error or stopped) */
export function onJobFinished(fn: (job: CodingJob) => void): void {
  finishedListeners.push(fn);
}
/** main.ts passes broadcastState, so windows and the phone see progress */
export function setCodingJobsListener(fn: () => void): void {
  onChange = fn;
}

/**
 * Commits need a name and email. When git has none set on this computer, the job's commits are signed
 * "Hollo" instead of failing.
 */
function jobEnv(cwd: string): NodeJS.ProcessEnv {
  const env = buildExecEnv();
  let email = '';
  try {
    email = execFileSync('git', ['config', 'user.email'], { cwd, env, encoding: 'utf-8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    // not set
  }
  if (email) return env;
  return { ...env, GIT_AUTHOR_NAME: 'Hollo', GIT_AUTHOR_EMAIL: 'orion@localhost', GIT_COMMITTER_NAME: 'Hollo', GIT_COMMITTER_EMAIL: 'orion@localhost' };
}

async function git(args: string[], cwd: string, timeout = 8000): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', args, { cwd, timeout, env: args[0] === 'commit' ? jobEnv(cwd) : buildExecEnv(), maxBuffer: 4 * 1024 * 1024 });
    return stdout.trim();
  } catch {
    return '';
  }
}

async function gitOrThrow(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, timeout: 30000, env: buildExecEnv() });
  return stdout.trim();
}

async function readLocalChanges(cwd: string): Promise<string[] | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=normal'], {
      cwd, timeout: 8000, env: buildExecEnv(), maxBuffer: 4 * 1024 * 1024,
    });
    return stdout.split(/\r?\n/).filter(Boolean);
  } catch {
    return undefined;
  }
}

// ---------- Projects ----------

const SKIP = new Set(['node_modules', 'dist', 'build', 'out']);

/** Your projects: the folders in the Brain's projects folder (worktrees and dot-folders left out). */
export function listLocalProjects(state: HolloAppState = getStore().getState()): ProjectRef[] {
  const folder = state.brain?.projectsFolder;
  if (!folder || !fs.existsSync(folder)) return [];
  const titles = state.brain.projectTitles || {};
  const customNames = state.brain.customProjectNames || {};
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name))
      .filter((d) => {
        const g = path.join(folder, d.name, '.git');
        return !(fs.existsSync(g) && fs.statSync(g).isFile());
      })
      .map((d) => ({ folder: d.name, title: customNames[d.name] || titles[d.name], path: path.join(folder, d.name) }));
  } catch {
    return [];
  }
}

/** A project by folder name, product name or path. */
export function findProject(name: string, state?: HolloAppState): ProjectRef | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const all = listLocalProjects(state);
  return (
    all.find((p) => p.path.toLowerCase() === key || p.folder.toLowerCase() === key) ||
    all.find((p) => (p.title || '').toLowerCase() === key) ||
    all.find((p) => (p.title || '').toLowerCase().startsWith(key) || p.folder.toLowerCase().startsWith(key)) ||
    null
  );
}

interface GithubRepo {
  fullName: string;
  url: string;
  description?: string;
  private: boolean;
  pushedAt?: string;
  openIssues: number;
  defaultBranch?: string;
}

let ghCache: { at: number; repos: GithubRepo[]; error?: string } | null = null;

/** Your GitHub repositories through the GitHub CLI (`gh`) when it is installed and signed in. */
export async function githubRepos(force = false): Promise<{ repos: GithubRepo[]; error?: string }> {
  if (!force && ghCache && Date.now() - ghCache.at < 10 * 60 * 1000) return ghCache;
  const gh = resolveCliBinary('', ['gh']);
  if (!gh) {
    ghCache = { at: Date.now(), repos: [], error: 'GitHub CLI (gh) is not installed' };
    return ghCache;
  }
  try {
    const { stdout } = await execCli(gh, ['api', 'user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator'], {
      timeout: 15000,
      env: buildExecEnv(),
      maxBuffer: 8 * 1024 * 1024,
    });
    const list = JSON.parse(stdout) as Array<Record<string, any>>;
    ghCache = {
      at: Date.now(),
      repos: list.map((r) => ({
        fullName: String(r.full_name),
        url: String(r.html_url),
        description: r.description || undefined,
        private: Boolean(r.private),
        pushedAt: r.pushed_at || undefined,
        openIssues: Number(r.open_issues_count || 0),
        defaultBranch: r.default_branch || undefined,
      })),
    };
  } catch (err) {
    ghCache = { at: Date.now(), repos: [], error: /auth|login/i.test(String(err)) ? 'Sign in with `gh auth login` to see GitHub' : 'Could not reach GitHub' };
  }
  return ghCache;
}

function brainSummary(title: string): string | undefined {
  const root = getStore().getState().brain?.folder;
  if (!root) return undefined;
  const file = path.join(root, 'Projects', `${title.replace(/[\\/:*?"<>|]/g, '-').trim()}.md`);
  try {
    const text = fs.readFileSync(file, 'utf-8');
    const status = text.match(/^status:\s*(.+)$/m)?.[1]?.trim();
    const body = text.replace(/^---[\s\S]*?---\n/, '');
    const para = body.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !p.startsWith('#'));
    return [para?.replace(/\s+/g, ' ').slice(0, 280), status && `(${status})`].filter(Boolean).join(' ') || undefined;
  } catch {
    return undefined;
  }
}

/** One project's state: git branch, uncommitted files, last commit, GitHub, Hollo jobs. */
async function projectInfo(ref: ProjectRef, gh: GithubRepo[], jobs: CodingJob[], customNames: Record<string, string>): Promise<ProjectInfo> {
  const isGit = fs.existsSync(path.join(ref.path, '.git'));
  const [branch, localChanges, last, remote, upstream] = isGit
    ? await Promise.all([
        git(['rev-parse', '--abbrev-ref', 'HEAD'], ref.path),
        readLocalChanges(ref.path),
        git(['log', '-1', '--format=%ct%x09%s'], ref.path),
        git(['config', '--get', 'remote.origin.url'], ref.path),
        git(['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], ref.path),
      ])
    : ['', undefined, '', '', ''] as const;
  const [ts, ...subject] = last.split('\t');
  const [behind, ahead] = upstream.split(/\s+/).map((n) => Number(n) || 0);
  const norm = normalizeRemote(remote);
  const repo = norm ? gh.find((r) => normalizeRemote(r.url) === norm) : undefined;
  const ghName = repo?.fullName.split('/')[1] || (norm.startsWith('github.com/') ? norm.split('/').pop() : undefined);
  // Display priority: explicit user Rename → clean GitHub repo name → folder name (never auto-scraped README headings)
  const name = customNames[ref.folder] || ghName || ref.folder;
  return {
    id: ref.folder,
    name,
    folder: ref.folder,
    path: ref.path,
    summary: brainSummary(name) || (ref.title ? brainSummary(ref.title) : undefined) || brainSummary(ref.folder) || repo?.description,
    isGit,
    branch: branch || undefined,
    changedFiles: localChanges?.length ?? 0,
    localChanges,
    ahead: ahead || 0,
    behind: behind || 0,
    lastCommitAt: ts ? Number(ts) * 1000 : undefined,
    lastCommit: subject.join('\t') || undefined,
    remote: remote ? normalizeRemote(remote) : undefined,
    github: repo ? { fullName: repo.fullName, url: repo.url, private: repo.private, openIssues: repo.openIssues, pushedAt: repo.pushedAt } : undefined,
    jobs: jobs.filter((j) => j.projectPath === ref.path).slice(0, 5).map((j) => ({ id: j.id, tool: j.tool, status: j.status, task: j.task.slice(0, 120), startedAt: j.startedAt, branch: j.branch })),
  };
}

/**
 * Curated projects for the Projects view:
 * - Main grid (`projects`): GitHub-backed repos (deduplicated per remote so branch clones like
 *   `hollo-speech-test` never duplicate `hollo`), plus any local-only folder the user opted into.
 * - `otherLocal`: untracked local folders, duplicate clones, and hidden projects (opt-in anytime).
 * - `githubOnly`: GitHub repos not cloned on this computer yet.
 */
export async function listProjects(force = false): Promise<{
  projects: ProjectInfo[];
  otherLocal: ProjectInfo[];
  githubOnly: ProjectInfo[];
  githubError?: string;
  tools: Record<string, boolean>;
}> {
  const state = getStore().getState();
  const refs = listLocalProjects(state);
  const { repos, error } = await githubRepos(force);
  const jobs = state.codingJobs || [];
  const customNames = state.brain?.customProjectNames || {};
  const allLocal = (await Promise.all(refs.map((r) => projectInfo(r, repos, jobs, customNames)))).sort(
    (a, b) => Math.max(b.lastCommitAt || 0, b.jobs[0]?.startedAt || 0) - Math.max(a.lastCommitAt || 0, a.jobs[0]?.startedAt || 0)
  );
  const included = new Set(state.brain?.includedLocalProjects || []);
  const hidden = new Set(state.brain?.hiddenProjects || []);
  const isGithubRemote = (r?: string) => Boolean(r && r.startsWith('github.com/'));

  // Deduplicate clones of the same remote (prefer the folder matching the repo name, then active jobs, then newest)
  const winnerByRemote = new Map<string, ProjectInfo>();
  for (const p of allLocal) {
    if (!p.remote || !isGithubRemote(p.remote)) continue;
    const prev = winnerByRemote.get(p.remote);
    const repoBase = (p.github?.fullName.split('/')[1] || p.remote.split('/').pop() || '').toLowerCase();
    const score = (x: ProjectInfo) =>
      (hidden.has(x.folder) ? -100 : 0) +
      (x.folder.toLowerCase() === repoBase ? 20 : 0) +
      (x.jobs.length > 0 ? 10 : 0) +
      (included.has(x.folder) ? 5 : 0);
    if (!prev || score(p) > score(prev)) winnerByRemote.set(p.remote, p);
  }
  const winners = new Set(winnerByRemote.values());

  const projects: ProjectInfo[] = [];
  const otherLocal: ProjectInfo[] = [];
  for (const p of allLocal) {
    const hasRunningJob = p.jobs.some((j) => j.status === 'running' || j.status === 'starting');
    const isTrackedGithub = isGithubRemote(p.remote) && winners.has(p);
    const showInMain = !hidden.has(p.folder) && (isTrackedGithub || included.has(p.folder) || hasRunningJob);
    if (showInMain) projects.push(p);
    else otherLocal.push(p);
  }

  const localRemotes = new Set(allLocal.map((p) => p.remote).filter(Boolean));
  const githubOnly: ProjectInfo[] = repos
    .filter((r) => !localRemotes.has(normalizeRemote(r.url)))
    .map((r) => ({
      id: `gh:${r.fullName}`,
      name: r.fullName.split('/')[1],
      folder: '',
      path: '',
      summary: r.description,
      isGit: true,
      changedFiles: 0,
      ahead: 0,
      behind: 0,
      lastCommitAt: r.pushedAt ? Date.parse(r.pushedAt) : undefined,
      github: { fullName: r.fullName, url: r.url, private: r.private, openIssues: r.openIssues, pushedAt: r.pushedAt },
      jobs: [],
    }));
  return { projects, otherLocal, githubOnly, githubError: error, tools: availableTools(state) };
}

/** Rename a project's display title (persisted in brain.customProjectNames so README scans never overwrite it). */
export function renameProject(folder: string, title: string): { ok: boolean; summary: string } {
  const f = folder.trim();
  const next = title.trim().slice(0, 60);
  if (!f || !next) return { ok: false, summary: 'Project folder and new name are required.' };
  getStore().updateState((d) => {
    d.brain.customProjectNames = { ...(d.brain.customProjectNames || {}), [f]: next };
    d.brain.projectTitles = { ...(d.brain.projectTitles || {}), [f]: next };
  });
  return { ok: true, summary: `Renamed “${f}” to “${next}”.` };
}

/** Show or hide a local project folder in the curated Projects view. */
export function setProjectVisibility(folder: string, visible: boolean): { ok: boolean; summary: string } {
  const f = folder.trim();
  if (!f) return { ok: false, summary: 'Project folder is required.' };
  getStore().updateState((d) => {
    const inc = new Set(d.brain.includedLocalProjects || []);
    const hid = new Set(d.brain.hiddenProjects || []);
    if (visible) {
      inc.add(f);
      hid.delete(f);
    } else {
      inc.delete(f);
      hid.add(f);
    }
    d.brain.includedLocalProjects = [...inc];
    d.brain.hiddenProjects = [...hid];
  });
  return { ok: true, summary: visible ? `Added “${f}” to your Projects.` : `Hidden “${f}” from your main Projects list.` };
}

/** Re-analyze a single project with AI and update its Brain summary page. */
export async function rescanProject(folder: string): Promise<{ ok: boolean; summary: string }> {
  const ref = findProject(folder);
  if (!ref) return { ok: false, summary: `Project “${folder}” not found.` };
  const prompt = 'Write a crisp, factual 2-sentence overview of what this project is, its main tech stack, and its current state based on its files and recent commits. Plain text, no markdown heading.';
  const ans = await askProject(ref.folder, prompt, 'local');
  if (!ans.ok || !ans.answer.trim()) {
    return { ok: false, summary: ans.answer || `Could not analyze “${ref.folder}”.` };
  }
  const summary = ans.answer.replace(/\s+/g, ' ').trim().slice(0, 320);
  const root = getStore().getState().brain?.folder;
  const title = ref.title || ref.folder;
  if (root) {
    try {
      const dir = path.join(root, 'Projects');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${title.replace(/[\\/:*?"<>|]/g, '-').trim()}.md`);
      const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '';
      const fromConvIdx = existing.indexOf('## From conversations');
      const keepConv = fromConvIdx >= 0 ? `\n\n${existing.slice(fromConvIdx).trim()}` : '';
      const content = `---\nfolder: ${ref.folder}\nupdated: ${new Date().toISOString().slice(0, 10)}\n---\n# ${title}\n\n${summary}${keepConv}\n`;
      fs.writeFileSync(file, content, 'utf-8');
    } catch {
      // non-fatal if vault folder isn't writable
    }
  }
  return { ok: true, summary };
}

// ---------- Which agents are on this computer ----------

function cliPathSetting(state: HolloAppState, tool: CodingTool): string {
  const c = state.credentials;
  return tool === 'claude' ? c.claudeCliPath : tool === 'codex' ? c.codexCliPath : '';
}

export function toolBinary(tool: CodingTool, state: HolloAppState = getStore().getState()): string | null {
  return resolveCliBinary(cliPathSetting(state, tool) || '', TOOL_BINARIES[tool]);
}

/** claude / codex / antigravity, and 'local' (Codex on the LM Studio model) */
export function availableTools(state: HolloAppState = getStore().getState()): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const t of CODING_TOOLS) out[t] = Boolean(toolBinary(t, state));
  out.local = out.codex;
  return out;
}

/** The tool to use when none was named: your choice in the plugin, else the first one installed. */
export function defaultTool(state: HolloAppState = getStore().getState()): CodingTool | null {
  const chosen = state.connectorConfigs?.projects?.defaultTool as CodingTool | undefined;
  const have = availableTools(state);
  if (chosen && have[chosen]) return chosen;
  return CODING_TOOLS.find((t) => have[t]) || null;
}

// ---------- Jobs ----------

const running = new Map<string, ChildProcess>();
const preparing = new Set<string>();

function updateJob(id: string, patch: (job: CodingJob) => void): CodingJob | undefined {
  let snapshot: CodingJob | undefined;
  getStore().updateState((d) => {
    const job = (d.codingJobs || []).find((j) => j.id === id);
    if (!job) return;
    patch(job);
    job.updatedAt = Date.now();
    if (job.steps.length > MAX_STEPS) job.steps.splice(0, job.steps.length - MAX_STEPS);
    snapshot = job;
    // Mirror onto the chat message that shows this job
    if (job.conversationId && job.messageId) {
      const msg = d.conversations.find((c) => c.id === job.conversationId)?.messages.find((m) => m.id === job.messageId);
      if (msg) {
        msg.codingJob = { ...job, steps: job.steps.slice(-8) };
        if (job.status === 'done' && job.summary) msg.content = jobHeadline(job);
      }
    }
  });
  return snapshot;
}

let notifyTimer: NodeJS.Timeout | null = null;
function notifySoon(): void {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    onChange();
  }, 700);
}

function jobHeadline(job: CodingJob): string {
  const he = /[֐-׿]/.test(job.task);
  const who = TOOL_LABEL[job.tool === 'local' ? 'codex' : job.tool] + (job.tool === 'local' ? (he ? ' (מודל מקומי)' : ' (local model)') : '');
  if (job.status === 'done' && job.project === 'Plugin workshop') return he ? `${who} סיים לבנות את הפלאגין. אפשר להתקין אותו כאן למטה.` : `${who} built your plugin. Install it right here below.`;
  if (job.status === 'done') return he ? `${who} סיים לעבוד על ${job.project}.` : `${who} finished working on ${job.project}.`;
  if (job.status === 'error') return he ? `${who} נעצר עם שגיאה ב-${job.project}.` : `${who} stopped with an error on ${job.project}.`;
  if (job.status === 'stopped') return he ? `עצרתי את ${who} ב-${job.project}.` : `I stopped ${who} on ${job.project}.`;
  return he ? `${who} עובד על ${job.project}…` : `${who} is working on ${job.project}…`;
}

/** Jobs that were running when Hollo quit can't be followed any more. */
export function markInterruptedJobs(): void {
  const stale = (getStore().getState().codingJobs || []).filter((j) => (j.status === 'running' || j.status === 'starting') && !running.has(j.id));
  for (const j of stale) updateJob(j.id, (job) => {
    job.status = 'stopped';
    job.endedAt = Date.now();
    job.steps.push({ at: Date.now(), kind: 'info', text: 'Hollo was closed while this ran. Continue it to pick up where it stopped.' });
  });
}

export interface StartJobInput {
  project: string;
  task: string;
  tool?: CodingTool | 'local';
  model?: unknown;
  reasoningEffort?: unknown;
  conversationId?: string;
  /** Work in the project folder itself instead of a worktree (not recommended) */
  inPlace?: boolean;
  /** A folder outside the projects folder (Help's plugin workshop); used instead of `project` */
  ref?: ProjectRef;
  /** The helper that runs it (it reports when the job ends) */
  helperId?: string;
}

async function prepareWorkdir(ref: ProjectRef, task: string, runId: string): Promise<{ workdir: string; branch?: string; baseCommit?: string; notGit: boolean }> {
  const top = await git(['rev-parse', '--show-toplevel'], ref.path);
  if (!top) return { workdir: ref.path, notGit: true };
  const baseCommit = await git(['rev-parse', 'HEAD'], ref.path);
  if (!baseCommit) return { workdir: ref.path, notGit: true }; // a repository with no commits yet
  const branch = `${branchName(task)}-${runId.slice(0, 8)}`;
  fs.mkdirSync(WORKTREES_DIR, { recursive: true });
  const dir = path.join(WORKTREES_DIR, `${ref.folder.replace(/[^\w.-]+/g, '-')}-${runId}`);
  await gitOrThrow(['worktree', 'add', '-b', branch, dir, baseCommit], ref.path);
  // Builds and tests need the dependencies: share the project's installed ones (read by the job)
  for (const deps of ['node_modules', '.venv']) {
    const src = path.join(ref.path, deps);
    if (fs.existsSync(src) && !fs.existsSync(path.join(dir, deps))) {
      try {
        fs.symlinkSync(src, path.join(dir, deps), process.platform === 'win32' ? 'junction' : 'dir'); // a junction needs no admin rights on Windows
      } catch {
        // the job can install them itself
      }
    }
  }
  return { workdir: dir, branch, baseCommit, notGit: false };
}

function lmStudioBase(state: HolloAppState): string {
  return (state.credentials.lmstudioUrl || 'http://127.0.0.1:1234').replace(/\/+$/, '').replace(/\/v1$/, '');
}

function gitCommonDir(cwd: string): string[] | undefined {
  try {
    const dir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf-8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return dir ? [dir] : undefined;
  } catch {
    return undefined;
  }
}

/** The command for one turn of a job. */
function commandFor(job: CodingJob, prompt: string, state: HolloAppState): { bin: string; args: string[] } {
  const tool: CodingTool = job.tool === 'local' ? 'codex' : job.tool;
  const bin = toolBinary(tool, state);
  if (!bin) throw new Error(`${TOOL_LABEL[tool]} is not installed on this computer (or its path is not set in Settings → Models).`);
  const cfg = state.connectorConfigs?.projects || {};
  const args = buildAgentArgs(tool, {
    prompt,
    workdir: job.workdir,
    resumeId: job.sessionId,
    notGit: !job.branch,
    allowAll: tool === 'antigravity' && cfg.antigravityAllowAll === true,
    model: job.model ?? (job.tool === 'local' ? String(cfg.localModel || '') || undefined : undefined),
    reasoningEffort: job.reasoningEffort,
    // A worktree's .git lives in the main repository, outside Codex's sandbox: let it commit there
    writableDirs: tool === 'codex' && job.branch ? gitCommonDir(job.workdir) : undefined,
    allowWeb: job.project === 'Plugin workshop',
  });
  if (job.tool === 'local') {
    // Codex on the LM Studio server Hollo already uses
    const i = args.indexOf('exec') + 1;
    args.splice(i, 0, '--oss', '--local-provider', 'lmstudio', '-c', `model_providers.lmstudio.base_url="${lmStudioBase(state)}/v1"`);
  }
  return { bin, args };
}

function step(job: CodingJob, kind: CodingJobStep['kind'], text: string): void {
  const last = job.steps[job.steps.length - 1];
  if (last && last.text === text) return;
  job.steps.push({ at: Date.now(), kind, text: text.slice(0, 400) });
}

/** Run one turn (the first, or a "continue") and follow it to the end. */
function runTurn(jobId: string, prompt: string): void {
  const state = getStore().getState();
  const job = (state.codingJobs || []).find((j) => j.id === jobId);
  if (!job) return;
  let cmd: { bin: string; args: string[] };
  try {
    cmd = commandFor(job, prompt, state);
  } catch (err) {
    finish(jobId, { error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const child = spawnCli(cmd.bin, cmd.args, { cwd: job.workdir, env: jobEnv(job.workdir), stdio: ['ignore', 'pipe', 'pipe'] });
  running.set(jobId, child);
  const tool: CodingTool = job.tool === 'local' ? 'codex' : job.tool;
  let lastText = '';
  let doneEvent: Extract<AgentEvent, { kind: 'done' }> | null = null;
  let stderr = '';
  const timer = setTimeout(() => stopJob(jobId, 'It ran for an hour, so I stopped it.'), JOB_TIMEOUT_MS);
  // Usage log: the agent's own token counts from its closing line (Claude "result", Codex "turn.completed")
  const turnStarted = Date.now();
  const meter: TokenMeter = {};
  let noted = false;
  const noteUsage = (ok: boolean, error?: string) => {
    if (noted) return;
    noted = true;
    recordModelCall({
      provider: job.tool === 'local' ? 'local' : job.tool === 'antigravity' ? 'gemini' : job.tool,
      model: job.model || (job.tool === 'claude' ? 'claude-cli' : job.tool === 'codex' ? 'codex-cli' : job.tool === 'antigravity' ? 'antigravity-cli' : 'local-model'),
      kind: 'agent', feature: job.helperId ? 'helpers' : 'coding', inputText: prompt, outputText: lastText, usage: meter,
      latencyMs: Date.now() - turnStarted, ok, error, viaPlan: job.tool !== 'local',
    });
  };

  readline.createInterface({ input: child.stdout! }).on('line', (line) => {
    if (/"type":"(result|turn\.completed)"/.test(line)) {
      try { absorbUsage(meter, JSON.parse(line)); } catch { /* not JSON */ }
    }
    const events = parseAgentLine(tool, line);
    if (!events.length) return;
    updateJob(jobId, (j) => {
      for (const ev of events) {
        if (ev.kind === 'session') j.sessionId = ev.id;
        else if (ev.kind === 'step') step(j, 'tool', ev.text);
        else if (ev.kind === 'text') {
          lastText = ev.text;
          step(j, 'text', ev.text.split('\n')[0]);
        } else if (ev.kind === 'done') {
          doneEvent = ev;
          if (typeof ev.costUsd === 'number') j.costUsd = ev.costUsd;
        }
      }
    });
    notifySoon();
  });
  child.stderr!.on('data', (d) => {
    stderr = (stderr + String(d)).slice(-2000);
  });
  child.on('error', (err) => {
    clearTimeout(timer);
    running.delete(jobId);
    finish(jobId, { error: err.message });
  });
  child.on('close', (code, signal) => {
    clearTimeout(timer);
    running.delete(jobId);
    const current = (getStore().getState().codingJobs || []).find((j) => j.id === jobId);
    if (current?.status === 'stopped') {
      noteUsage(false, 'stopped');
      void finish(jobId, { stopped: true });
      return;
    }
    const d = doneEvent as Extract<AgentEvent, { kind: 'done' }> | null;
    const error = d?.error || (code !== 0 ? (stderr.trim().split('\n').slice(-3).join(' ') || `exited with ${signal || code}`) : undefined);
    noteUsage(!error, error);
    void finish(jobId, { summary: d?.text || lastText, error });
  });
}

/** After a turn: keep what the agent left on the job's branch, and say what changed. */
async function finish(jobId: string, r: { summary?: string; error?: string; stopped?: boolean }): Promise<void> {
  const job = (getStore().getState().codingJobs || []).find((j) => j.id === jobId);
  if (!job) return;
  let changes = job.changes;
  if (job.branch && fs.existsSync(job.workdir)) {
    const dirty = await git(['status', '--porcelain'], job.workdir);
    if (dirty) {
      await git(['add', '-A', '--', '.', ':!node_modules', ':!.venv'], job.workdir);
      await git(['commit', '-m', `Hollo job: ${job.task.replace(/\s+/g, ' ').slice(0, 60)}`], job.workdir, 20000);
    }
    if (job.baseCommit) {
      const stat = await git(['diff', '--shortstat', `${job.baseCommit}..HEAD`], job.workdir);
      const files = await git(['diff', '--name-only', `${job.baseCommit}..HEAD`], job.workdir);
      const list = files.split('\n').filter(Boolean);
      changes = stat ? `${stat}${list.length ? `\n${list.slice(0, 8).join('\n')}${list.length > 8 ? `\n+${list.length - 8} more` : ''}` : ''}` : 'No changes';
    }
  }
  updateJob(jobId, (j) => {
    j.status = r.stopped ? 'stopped' : r.error ? 'error' : 'done';
    j.endedAt = Date.now();
    if (r.summary) j.summary = r.summary.slice(0, 4000);
    if (r.error) step(j, 'error', r.error);
    j.changes = changes;
  });
  onChange();
  const ended = (getStore().getState().codingJobs || []).find((j) => j.id === jobId);
  if (ended) for (const fn of finishedListeners) {
    try {
      fn(ended);
    } catch {
      // a listener's problem is not the job's
    }
  }
}

/** Start a job: a worktree on a new branch, then the agent. Returns at once; progress follows. */
export async function startJob(input: StartJobInput): Promise<{ ok: boolean; summary: string; job?: CodingJob }> {
  const state = getStore().getState();
  const ref = input.ref || findProject(input.project, state);
  if (!ref) return { ok: false, summary: `I couldn't find a project called "${input.project}" in your projects folder.` };
  const tool = input.tool && (input.tool === 'local' || CODING_TOOLS.includes(input.tool)) ? input.tool : defaultTool(state);
  if (!tool) return { ok: false, summary: 'No coding agent is installed on this computer (Claude Code, Codex or Antigravity).' };
  if (!availableTools(state)[tool]) return { ok: false, summary: `${tool === 'local' ? 'Codex (needed for local models)' : TOOL_LABEL[tool]} is not installed on this computer.` };
  const model = input.model ?? (tool === 'local' ? String(state.connectorConfigs?.projects?.localModel || '').trim() || undefined : undefined);
  const options = projectRunOptions(tool, model, input.reasoningEffort);
  if ('error' in options) return { ok: false, summary: options.error };
  const busy = (state.codingJobs || []).find((j) => j.projectPath === ref.path && (j.status === 'running' || j.status === 'starting'));
  if (busy || preparing.has(ref.path)) return { ok: false, summary: `A job is already running on ${ref.title || ref.folder}. Stop it or wait for it to finish.` };

  const runId = randomUUID();
  let wd: Awaited<ReturnType<typeof prepareWorkdir>>;
  preparing.add(ref.path);
  try {
    wd = input.inPlace ? { workdir: ref.path, notGit: true } : await prepareWorkdir(ref, input.task, runId);
  } catch (err) {
    return { ok: false, summary: `Could not prepare a separate copy of the project: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    preparing.delete(ref.path);
  }
  const hebrew = /[֐-׿]/.test(input.task);
  const now = Date.now();
  const job: CodingJob = {
    id: `job-${runId}`,
    tool,
    project: ref.title || ref.folder,
    projectPath: ref.path,
    workdir: wd.workdir,
    branch: wd.branch,
    baseCommit: wd.baseCommit,
    task: input.task.trim(),
    status: 'running',
    startedAt: now,
    updatedAt: now,
    steps: [{ at: now, kind: 'info', text: wd.branch ? `Working on branch ${wd.branch}` : 'Working in the project folder (not a git repository)' }],
    turns: 1,
    ...options,
    ...(input.helperId ? { helperId: input.helperId } : {}),
  };
  const convId = input.conversationId && state.conversations.some((c) => c.id === input.conversationId) ? input.conversationId : state.activeConversationId;
  const msg: ChatMessage = { id: `msg-job-${runId}`, role: 'assistant', timestamp: now, content: jobHeadline(job), codingJob: job };
  job.conversationId = convId;
  job.messageId = msg.id;
  getStore().updateState((d) => {
    d.codingJobs = [job, ...(d.codingJobs || [])].slice(0, MAX_JOBS_KEPT);
    const conv = d.conversations.find((c) => c.id === convId);
    if (conv) {
      conv.messages.push(msg);
      conv.updatedAt = now;
    }
  });
  onChange();
  runTurn(job.id, wrapTask(job.task, { project: job.project, branch: job.branch, hebrew }));
  return { ok: true, summary: `Started ${TOOL_LABEL[tool === 'local' ? 'codex' : tool]} on ${job.project}${job.branch ? ` (branch ${job.branch})` : ''}.`, job };
}

/** Another instruction to a finished or stopped job, in the same conversation of the agent. */
export function continueJob(jobId: string, message: string): { ok: boolean; summary: string } {
  const job = (getStore().getState().codingJobs || []).find((j) => j.id === jobId);
  if (!job) return { ok: false, summary: 'That job is gone.' };
  if (job.status === 'running' || job.status === 'starting') return { ok: false, summary: 'It is still working. Wait for it, or stop it first.' };
  if (!fs.existsSync(job.workdir)) return { ok: false, summary: 'The job’s folder was removed.' };
  const text = message.trim();
  if (!text) return { ok: false, summary: 'What should it do next?' };
  updateJob(jobId, (j) => {
    j.status = 'running';
    j.turns += 1;
    j.endedAt = undefined;
    step(j, 'info', `You: ${text.slice(0, 200)}`);
  });
  onChange();
  // Without a session id (it never started), the task is given again with the new words
  runTurn(jobId, job.sessionId ? text : wrapTask(`${job.task}\n\n${text}`, { project: job.project, branch: job.branch, hebrew: /[֐-׿]/.test(text) }));
  return { ok: true, summary: 'Sent. It is working on it.' };
}

export function stopJob(jobId: string, note?: string): { ok: boolean; summary: string } {
  const child = running.get(jobId);
  updateJob(jobId, (j) => {
    if (j.status === 'running' || j.status === 'starting') j.status = 'stopped';
    if (note) step(j, 'info', note);
  });
  if (!child) {
    void finish(jobId, { stopped: true });
    return { ok: true, summary: 'Stopped.' };
  }
  child.kill('SIGINT');
  setTimeout(() => {
    if (running.get(jobId) === child) child.kill('SIGTERM');
  }, 6000);
  return { ok: true, summary: 'Stopping…' };
}

/**
 * Hollo is quitting: stop every running job, so no agent keeps working where Hollo can't follow it
 * (and two copies never work on the same build after a restart). Continue picks it up later.
 */
export function stopAllJobs(): void {
  for (const [jobId, child] of running) {
    updateJob(jobId, (j) => {
      if (j.status === 'running' || j.status === 'starting') {
        j.status = 'stopped';
        j.endedAt = Date.now();
      }
      step(j, 'info', 'Hollo was closed while this ran. Continue it to pick up where it stopped.');
    });
    try {
      child.kill('SIGTERM');
    } catch {
      // already gone
    }
  }
  running.clear();
}

/** Remove a finished job's worktree (its branch stays, so nothing it made is lost). */
export async function removeWorktree(jobId: string): Promise<{ ok: boolean; summary: string }> {
  const job = (getStore().getState().codingJobs || []).find((j) => j.id === jobId);
  if (!job || !job.branch) return { ok: false, summary: 'Nothing to remove.' };
  if (running.has(jobId)) return { ok: false, summary: 'Stop the job first.' };
  if (!job.workdir.startsWith(WORKTREES_DIR)) return { ok: false, summary: 'Not a job folder.' };
  try {
    for (const deps of ['node_modules', '.venv']) {
      const link = path.join(job.workdir, deps);
      if (fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link);
    }
    await gitOrThrow(['worktree', 'remove', '--force', job.workdir], job.projectPath);
  } catch (err) {
    return { ok: false, summary: err instanceof Error ? err.message : String(err) };
  }
  updateJob(jobId, (j) => step(j, 'info', `Folder removed. The work stays on branch ${j.branch}.`));
  onChange();
  return { ok: true, summary: `Removed. The work stays on branch ${job.branch}.` };
}

// ---------- Questions about a project ----------

/** What a model needs to answer about a project without running anything. */
export async function projectContext(ref: ProjectRef): Promise<string> {
  const read = (f: string, n: number) => {
    try {
      return fs.readFileSync(path.join(ref.path, f), 'utf-8').slice(0, n);
    } catch {
      return '';
    }
  };
  const readme = ['README.md', 'readme.md', 'README'].map((f) => read(f, 5000)).find(Boolean) || '';
  const pkg = read('package.json', 1500);
  const log = await git(['log', '-20', '--date=short', '--pretty=format:%ad %s'], ref.path);
  const status = await git(['status', '--short', '--branch'], ref.path);
  const files = await git(['ls-files'], ref.path);
  const tree = files.split('\n').filter(Boolean).slice(0, 200).join('\n');
  const name = ref.title || ref.folder;
  return [
    `Project: ${name} (folder ${ref.folder})`,
    brainSummary(name) && `Hollo's notes: ${brainSummary(name)}`,
    status && `git status:\n${status}`,
    log && `Recent commits:\n${log}`,
    pkg && `package.json:\n${pkg}`,
    tree && `Files:\n${tree}`,
    readme && `README:\n${readme}`,
  ].filter(Boolean).join('\n\n');
}

/**
 * Ask about a project. 'local' and 'cloud' answer from a summary of the project (README, commits,
 * files) with your models; 'claude' and 'codex' let that agent read the code itself, read-only.
 */
export async function askProject(project: string, question: string, via: 'local' | 'cloud' | 'claude' | 'codex' = 'local'): Promise<{ ok: boolean; answer: string; via: string }> {
  const state = getStore().getState();
  const ref = findProject(project, state);
  if (!ref) return { ok: false, answer: `No project called "${project}".`, via };
  const q = question.trim();
  if (!q) return { ok: false, answer: 'Ask something about the project.', via };
  const he = /[֐-׿]/.test(q);
  if (via === 'claude' || via === 'codex') {
    const bin = toolBinary(via, state);
    if (!bin) return { ok: false, answer: `${TOOL_LABEL[via]} is not installed on this computer.`, via };
    const prompt = `${q}\n\nAnswer from the code in this folder. Do not change anything.${he ? ' Answer in Hebrew.' : ''}`;
    const args = via === 'claude'
      ? ['-p', prompt, '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'Read,Glob,Grep,Bash(git log *),Bash(git status *),Bash(git diff *),Bash(ls *)']
      : ['exec', '--sandbox', 'read-only', '-C', ref.path, prompt];
    try {
      const { stdout } = await execCli(bin, args, { cwd: ref.path, timeout: 5 * 60 * 1000, env: buildExecEnv(), maxBuffer: 8 * 1024 * 1024 });
      let answer = stdout.trim();
      if (via === 'claude') {
        try {
          answer = String(JSON.parse(stdout).result || '').trim();
        } catch {
          // plain text
        }
      }
      return { ok: Boolean(answer), answer: answer || 'No answer came back.', via };
    } catch (err) {
      return { ok: false, answer: err instanceof Error ? err.message.split('\n')[0] : String(err), via };
    }
  }
  const { quickComplete, quickLocalComplete } = await import('./modelRouter');
  const system = [
    "You answer the owner's questions about one of their software projects, from the material given.",
    'Be concrete: name files, commits and features. If the material does not show it, say so plainly.',
    he ? 'Answer in Hebrew.' : '',
  ].filter(Boolean).join('\n');
  const material = `${await projectContext(ref)}\n\nQuestion: ${q}`;
  const answer = via === 'local'
    ? await quickLocalComplete(state, system, material, 90000)
    : await quickComplete(state, system, material, 90000, 'cloud', undefined, { internalContext: true });
  return answer?.trim() ? { ok: true, answer: answer.trim(), via } : { ok: false, answer: via === 'local' ? 'No local model answered. Check Settings → Models.' : 'No model answered. Check Settings → Models.', via };
}

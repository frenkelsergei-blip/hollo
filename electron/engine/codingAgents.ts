/**
 * Coding jobs: the parts that need no process, files or store. Which command runs each coding agent
 * (Claude Code, Codex, Antigravity) without its own window, how to read the events they print, and
 * how to tell a "build this in project X" request from ordinary chat. Pure, so it can be tested.
 */

import type { ReasoningEffort } from '../types';

export type CodingTool = 'claude' | 'codex' | 'antigravity';

export const CODING_TOOLS: CodingTool[] = ['claude', 'codex', 'antigravity'];

export function projectRunOptions(tool: CodingTool | 'local', model: unknown, effort: unknown):
  { model?: string; reasoningEffort?: ReasoningEffort } | { error: string } {
  if (model !== undefined && (typeof model !== 'string' || !/^[a-z\d][a-z\d._:/@-]{0,255}$/i.test(model))) {
    return { error: 'Choose a valid model ID or use the agent default.' };
  }
  if (effort !== undefined && (!['claude', 'codex'].includes(tool) || (effort !== 'low' && effort !== 'medium' && effort !== 'high'))) {
    return { error: 'Choose Low, Medium or High effort for Claude Code or Codex.' };
  }
  return { ...(typeof model === 'string' ? { model } : {}), ...(effort ? { reasoningEffort: effort as ReasoningEffort } : {}) };
}

export const TOOL_LABEL: Record<CodingTool, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/** Program names to look for on this computer, in order */
export const TOOL_BINARIES: Record<CodingTool, string[]> = {
  claude: ['claude'],
  codex: ['codex'],
  antigravity: ['agy'],
};

/**
 * Shell commands Claude Code may run without asking: building, testing and local git on the job's
 * own branch. Anything else (network tools, deleting, pushing) is denied in a run nobody watches.
 */
export const CLAUDE_ALLOWED_TOOLS = [
  'Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite',
  'Bash(npm *)', 'Bash(npx *)', 'Bash(pnpm *)', 'Bash(yarn *)', 'Bash(bun *)', 'Bash(node *)',
  'Bash(python3 *)', 'Bash(pytest *)', 'Bash(uv *)', 'Bash(cargo *)', 'Bash(go *)', 'Bash(swift *)', 'Bash(xcodebuild *)', 'Bash(make *)',
  'Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)', 'Bash(git show *)', 'Bash(git add *)', 'Bash(git commit *)',
  'Bash(ls *)', 'Bash(cat *)', 'Bash(head *)', 'Bash(tail *)', 'Bash(wc *)', 'Bash(grep *)', 'Bash(find *)', 'Bash(mkdir *)',
].join(',');

export interface CommandOptions {
  /** What the agent is asked to do (already wrapped with the job's context) */
  prompt: string;
  /** The folder the job works in */
  workdir: string;
  /** Continue this conversation of the agent instead of starting a new one */
  resumeId?: string;
  /** The folder is not a git repository (Codex asks for a flag then) */
  notGit?: boolean;
  /** Antigravity only: run every action without asking (the user turned this on) */
  allowAll?: boolean;
  model?: string;
  reasoningEffort?: ReasoningEffort;
  /** Codex: folders outside the work folder it may write too (the repository's .git, to commit) */
  writableDirs?: string[];
  /** May read the web (plugin workshop jobs check the API they use): WebFetch and curl for Claude Code */
  allowWeb?: boolean;
}

/** Plugin workshop jobs check the web API they build on */
export const CLAUDE_WEB_TOOLS = ['WebFetch', 'Bash(curl *)'].join(',');

/** The arguments for one run of a coding agent. The process runs with `cwd` = the job's folder. */
export function buildAgentArgs(tool: CodingTool, o: CommandOptions): string[] {
  if (tool === 'claude') {
    const args = ['-p', o.prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--allowedTools', o.allowWeb ? `${CLAUDE_ALLOWED_TOOLS},${CLAUDE_WEB_TOOLS}` : CLAUDE_ALLOWED_TOOLS];
    if (o.resumeId) args.push('--resume', o.resumeId);
    if (o.model) args.push('--model', o.model);
    if (o.reasoningEffort) args.push('--effort', o.reasoningEffort);
    return args;
  }
  if (tool === 'codex') {
    // Options go before `resume`, so they apply to the continued session too
    const args = ['exec', '--json', '--sandbox', 'workspace-write', '-C', o.workdir];
    if (o.notGit) args.push('--skip-git-repo-check');
    if (o.model) args.push('-m', o.model);
    if (o.reasoningEffort) args.push('-c', `model_reasoning_effort=${JSON.stringify(o.reasoningEffort)}`);
    if (o.writableDirs?.length) args.push('-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(o.writableDirs)}`);
    if (o.resumeId) args.push('resume', o.resumeId);
    args.push(o.prompt);
    return args;
  }
  const args = ['-p', o.prompt, '--output-format', 'stream-json'];
  if (o.resumeId) args.push('--conversation', o.resumeId);
  if (o.allowAll) args.push('--dangerously-skip-permissions');
  if (o.model) args.push('--model', o.model);
  return args;
}

/** The instructions every job starts with, around the user's own words. */
export function wrapTask(task: string, ctx: { project: string; branch?: string; hebrew: boolean }): string {
  return [
    `You were started by Hollo, the user's personal assistant, to work on the project "${ctx.project}".`,
    ctx.branch
      ? `You are in a separate git worktree on the new branch "${ctx.branch}". Commit your work on this branch with clear messages. Never push, never switch branches, never touch other folders.`
      : 'This folder is not a git repository: change only what the task needs.',
    'Nobody can answer questions while you work: make reasonable choices and say which ones at the end.',
    "If the project has tests, a typecheck or a build, run them before you finish.",
    `When you are done, reply with a short summary${ctx.hebrew ? ' in Hebrew' : ''}: what changed, how to try it, and anything left to do.`,
    '',
    'The task:',
    task.trim(),
  ].join('\n');
}

// ---------- Reading the agents' event streams ----------

export type AgentEvent =
  | { kind: 'session'; id: string }
  | { kind: 'step'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'done'; text?: string; costUsd?: number; error?: string };

const short = (s: unknown, n = 140) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const base = (p: unknown) => short(p).split(/[\\/]/).slice(-2).join('/');

/** One line for a tool call: "Edit src/App.tsx", "Run npm test". */
export function describeToolUse(name: string, input: Record<string, unknown> = {}): string {
  const n = name.replace(/^mcp__/, '');
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(n)) return `${n === 'Write' ? 'Write' : 'Edit'} ${base(input.file_path || input.path)}`;
  if (n === 'Read') return `Read ${base(input.file_path || input.path)}`;
  if (n === 'Bash') return `Run ${short(input.command, 100)}`;
  if (n === 'Grep' || n === 'Glob') return `Search ${short(input.pattern, 60)}`;
  if (n === 'TodoWrite') return 'Update the plan';
  if (n === 'WebSearch') return `Search the web: ${short(input.query, 80)}`;
  if (n === 'WebFetch') return `Read ${short(input.url, 80)}`;
  if (n === 'Task' || n === 'Agent') return `Helper: ${short(input.description, 80)}`;
  return short(n, 60);
}

/** The events in one line of an agent's JSON output (nothing for lines that aren't JSON). */
export function parseAgentLine(tool: CodingTool, line: string): AgentEvent[] {
  let o: Record<string, any>;
  try {
    o = JSON.parse(line);
  } catch {
    return [];
  }
  if (!o || typeof o !== 'object') return [];
  const out: AgentEvent[] = [];

  if (tool === 'claude') {
    if (o.type === 'system' && o.subtype === 'init' && o.session_id) out.push({ kind: 'session', id: String(o.session_id) });
    if (o.type === 'assistant' && Array.isArray(o.message?.content) && !o.parent_tool_use_id) {
      for (const block of o.message.content) {
        if (block?.type === 'text' && short(block.text)) out.push({ kind: 'text', text: String(block.text).trim() });
        if (block?.type === 'tool_use') out.push({ kind: 'step', text: describeToolUse(String(block.name || ''), block.input || {}) });
      }
    }
    if (o.type === 'result') {
      if (o.session_id) out.push({ kind: 'session', id: String(o.session_id) });
      const failed = o.is_error || (o.subtype && o.subtype !== 'success');
      out.push({
        kind: 'done',
        text: typeof o.result === 'string' ? o.result.trim() : undefined,
        costUsd: typeof o.total_cost_usd === 'number' ? o.total_cost_usd : undefined,
        error: failed ? short(o.result || o.subtype || 'The run failed', 300) : undefined,
      });
    }
    return out;
  }

  if (tool === 'codex') {
    if (o.type === 'thread.started' && o.thread_id) out.push({ kind: 'session', id: String(o.thread_id) });
    if (o.type === 'item.completed' && o.item) {
      const it = o.item;
      if (it.type === 'agent_message' && short(it.text)) out.push({ kind: 'text', text: String(it.text).trim() });
      else if (it.type === 'command_execution') out.push({ kind: 'step', text: `Run ${short(it.command, 100)}${typeof it.exit_code === 'number' && it.exit_code !== 0 ? ` (exit ${it.exit_code})` : ''}` });
      else if (it.type === 'file_change' && Array.isArray(it.changes)) {
        out.push({ kind: 'step', text: `Edit ${it.changes.map((c: any) => base(c?.path)).slice(0, 3).join(', ')}${it.changes.length > 3 ? ` +${it.changes.length - 3}` : ''}` });
      } else if (it.type === 'web_search') out.push({ kind: 'step', text: `Search the web: ${short(it.query, 80)}` });
      else if (it.type === 'mcp_tool_call') out.push({ kind: 'step', text: short(`${it.server || ''} ${it.tool || ''}`, 80) });
      else if (it.type === 'error') out.push({ kind: 'step', text: `Problem: ${short(it.message, 120)}` });
    }
    if (o.type === 'turn.completed') out.push({ kind: 'done' });
    if (o.type === 'turn.failed') out.push({ kind: 'done', error: short(o.error?.message || 'The run failed', 300) });
    if (o.type === 'error' && o.message) out.push({ kind: 'done', error: short(o.message, 300) });
    return out;
  }

  // Antigravity: read the common shapes generously (init / message / tool / result)
  const sid = o.conversation_id || o.session_id;
  if (sid) out.push({ kind: 'session', id: String(sid) });
  const type = String(o.type || o.event || '').toLowerCase();
  if (/tool/.test(type) && (o.name || o.tool_name || o.tool)) {
    out.push({ kind: 'step', text: describeToolUse(String(o.name || o.tool_name || o.tool), o.input || o.args || o.arguments || {}) });
  } else if (/(message|text|assistant)/.test(type)) {
    const text = typeof o.text === 'string' ? o.text : typeof o.content === 'string' ? o.content : typeof o.message?.content === 'string' ? o.message.content : '';
    if (short(text)) out.push({ kind: 'text', text: text.trim() });
  }
  if (/(result|complete|done|final)/.test(type) || (typeof o.response === 'string' && o.status)) {
    const failed = /error|fail/i.test(String(o.status || '')) || o.is_error;
    out.push({ kind: 'done', text: typeof o.response === 'string' ? o.response.trim() : undefined, error: failed ? short(o.error || o.response || 'The run failed', 300) : undefined });
  }
  return out;
}

// ---------- Telling a coding request apart ----------

export interface ProjectRef {
  /** Folder name */
  folder: string;
  /** The product's name from its README, when there is one */
  title?: string;
  path: string;
}

export interface CodingIntent {
  /** null: clearly a coding request, but the project could not be told */
  project: ProjectRef | null;
  tool?: CodingTool;
  task: string;
}

const TOOL_WORDS: Array<[CodingTool, RegExp]> = [
  ['claude', /\b(claude(\s*code)?)\b|קלוד/i],
  ['codex', /\bcodex\b|קודקס/i],
  ['antigravity', /\b(anti-?gravity|agy)\b|אנטי[- ]?גרביטי/i],
];

/** Asking for work on code: a build/fix verb, plus a project or a coding agent named. */
const BUILD_VERB = /\b(build|implement|fix|add|create|refactor|develop|write code|make)\b|(תבנה|תבני|תפתח|תפתחי|תתקן|תתקני|תוסיף|תוסיפי|תיצור|תכתוב|תשפר|תממש|לבנות|לפתח|לתקן|להוסיף|לממש|לשפר)/i;
const PROJECT_WORD = /\b(project|repo|repository)\b|(בפרויקט|פרויקט|בפרוייקט|פרוייקט|בריפו|ריפו)/i;

const latinKey = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9֐-׿]+/g, '');

/** Consonants only, so "אוריון" and "Orion" meet (r-n). Vowel letters and silent letters dropped. */
export function consonantSkeleton(word: string): string {
  const he: Record<string, string> = {
    'ב': 'b', 'ג': 'g', 'ד': 'd', 'ז': 'z', 'ח': '', 'ט': 't', 'כ': 'k', 'ך': 'k', 'ל': 'l', 'מ': 'm', 'ם': 'm',
    'נ': 'n', 'ן': 'n', 'ס': 's', 'פ': 'p', 'ף': 'p', 'צ': 'ts', 'ץ': 'ts', 'ק': 'k', 'ר': 'r', 'ש': 's', 'ת': 't',
  };
  if (/[֐-׿]/.test(word)) {
    return [...word].map((ch) => he[ch] ?? '').join('').replace(/(.)\1+/g, '$1');
  }
  return word
    .toLowerCase()
    .replace(/ph|f/g, 'p')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'h')
    .replace(/ck|c|q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/[^a-z]/g, '')
    .replace(/[aeiouyhv]/g, '')
    .replace(/(.)\1+/g, '$1');
}

const nameVariants = (p: ProjectRef): string[] => {
  const title = (p.title || '').split(/\s[—–-]\s|:/)[0].trim();
  return Array.from(new Set([p.folder, title].filter((s) => s && s.length >= 3)));
};

/** The project named in the message: by its folder or product name, or a Hebrew spelling of it. */
export function matchProject(message: string, projects: ProjectRef[]): ProjectRef | null {
  const msgKey = latinKey(message);
  let best: { p: ProjectRef; score: number } | null = null;
  for (const p of projects) {
    for (const v of nameVariants(p)) {
      const k = latinKey(v);
      if (k.length >= 3 && msgKey.includes(k) && (!best || k.length > best.score)) best = { p, score: k.length };
    }
  }
  if (best) return best.p;
  // Hebrew words: compare consonants with each single-word name ("אוריון" → Orion)
  const heWords = (message.match(/[\u0590-\u05ff]{3,}/g) || []).flatMap((w) => (/^[בלהו]/.test(w) ? [w, w.slice(1)] : [w]));
  for (const p of projects) {
    for (const v of nameVariants(p)) {
      const words = v.split(/[\s_-]+/).filter((w) => w.length >= 3);
      for (const w of words) {
        const sk = consonantSkeleton(w);
        if (sk.length < 2) continue;
        if (heWords.some((hw) => consonantSkeleton(hw) === sk)) return p;
      }
    }
  }
  return null;
}

/**
 * "תבנה לי X בפרויקט אוריון עם קודקס" → { project: Orion, tool: codex, task }. A request counts when
 * it asks to build/fix something AND names a coding agent or the word "project". Ordinary questions
 * about code ("what does this error mean") stay in chat.
 */
export function parseCodingIntent(message: string, projects: ProjectRef[]): CodingIntent | null {
  const text = message.trim();
  if (text.length < 8 || !BUILD_VERB.test(text)) return null;
  const tool = TOOL_WORDS.find(([, re]) => re.test(text))?.[0];
  const project = matchProject(text, projects);
  const namesProject = PROJECT_WORD.test(text);
  if (!tool && !namesProject) return null;
  if (!tool && namesProject && !project) {
    // "project" alone is common in everyday speech; only a coding verb up front makes it a job
    if (!/^(\S+\s+){0,3}\S*(build|implement|fix|תבנה|תפתח|תתקן|תוסיף|תממש)/i.test(text)) return null;
  }
  return { project, tool, task: text };
}

/** A short branch name: orion/<words of the task>-<date>. Latin letters only (git-friendly). */
export function branchName(task: string, now = new Date()): string {
  const words = task
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['the', 'and', 'for', 'with', 'claude', 'codex', 'project', 'please', 'build', 'add'].includes(w))
    .slice(0, 4)
    .join('-');
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `orion/${words || 'job'}-${stamp}`;
}

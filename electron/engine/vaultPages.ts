/**
 * The brain folder (the "vault") is the source of truth for project pages: a scan writes the
 * page file, and the memory Hollo recalls is derived from that file. Notes/ and Topics/ are kept
 * in step file by file: only changed files are written, and the files of memories that are gone
 * move to Archive/ instead of being deleted. No store here, so all of it can be tested on a
 * temporary folder; brain.ts decides what goes in.
 */
import fs from 'fs';
import path from 'path';
import { conversationSection, FROM_CONVERSATIONS, withConversationFacts } from './projectNames';

export interface ProjectPageInput {
  name: string;
  folderName: string;
  folderPath: string;
  summary: string;
  status?: string;
  last?: string;
  stack?: string[];
  topics?: string[];
  highlights?: string[];
  related?: string[];
  /** Bullets ("- …") of what you said about the project in chat */
  fromChat?: string[];
  learned: string;
}

/** The project's page file: frontmatter for Obsidian and later scans, then the page itself. */
export function renderProjectPage(p: ProjectPageInput): string {
  const stack = p.stack || [];
  const topics = p.topics || [];
  const highlights = p.highlights || [];
  const lines = [
    '---',
    'type: project',
    ...(p.folderName !== p.name ? [`aliases: [${p.folderName}]`] : []),
    `folder: ${p.folderName}`,
    `status: ${p.status || 'unknown'}`,
    `last_commit: ${p.last || 'n/a'}`,
    `stack: [${stack.join(', ')}]`,
    `topics: [${topics.join(', ')}]`,
    '---',
    `# ${p.name}`,
    '',
    p.summary.replace(/\s+/g, ' ').trim(),
    '',
    '## Status',
    `- ${p.status || 'unknown'}${p.last ? ` · last commit ${p.last}` : ''}`,
  ];
  if (stack.length) lines.push('', '## Stack', ...stack.map((t) => `- ${t}`));
  if (highlights.length) lines.push('', '## Highlights', ...highlights.map((h) => `- ${h}`));
  if (topics.length) lines.push('', '## Topics', `- ${topics.join(', ')}`);
  if (p.related?.length) lines.push('', `**Related projects:** ${p.related.map((n) => `[[${n}]]`).join(', ')}`);
  if (p.fromChat?.length) lines.push('', FROM_CONVERSATIONS, ...p.fromChat);
  lines.push('', '## Folder', `- \`${p.folderPath}\``, `- Learned: ${p.learned}`, '');
  return lines.join('\n');
}

/** Frontmatter and the title stripped: what the page says, which is what the memory holds. */
export function pageBody(file: string): string {
  return file
    .replace(/^---\n[\s\S]*?\n---\n?/, '')
    .replace(/^\s*#\s+.+\n+/, '')
    .trim();
}

/** The page's title (its first heading), if it has one. */
export function pageTitle(file: string): string | undefined {
  return file.replace(/^---\n[\s\S]*?\n---\n?/, '').match(/^\s*#\s+(.+)$/m)?.[1]?.trim();
}

/**
 * Facts from chat survive a rescan: those already in the page file, plus any the memory had (from
 * before the file was the source of truth), without duplicates.
 */
export function chatFactsToKeep(file: string | null, memory: string | null): string[] {
  const all = [...conversationSection(file || ''), ...conversationSection(memory || '')];
  const seen = new Set<string>();
  return all.filter((b) => {
    const k = b.replace(/^[-*]\s+/, '').trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Adds what you said about a project to its page file, keeping the frontmatter and the rest. */
export function addChatFactsToFile(file: string, facts: string[]): string {
  const fm = file.match(/^---\n[\s\S]*?\n---\n?/)?.[0] || '';
  const rest = file.slice(fm.length);
  return `${fm}${withConversationFacts(rest, facts)}\n`;
}

export interface FolderSyncPlan {
  /** File names to write (new or different content) */
  write: string[];
  /** File names whose memory is gone: moved to Archive/, never deleted */
  archive: string[];
  /** Unchanged: left alone (their dates stay, Obsidian and backups see no change) */
  same: number;
}

/** What to do in one folder Hollo keeps (Notes/ or Topics/) to match the memories. */
export function planFolderSync(existing: Map<string, string>, wanted: Map<string, string>): FolderSyncPlan {
  const write: string[] = [];
  let same = 0;
  for (const [name, text] of wanted) {
    if (existing.get(name) === text) same += 1;
    else write.push(name);
  }
  const archive = [...existing.keys()].filter((name) => !wanted.has(name));
  return { write, archive, same };
}

/** A name in Archive/ that doesn't overwrite an earlier archived file. */
export function archiveName(name: string, taken: (candidate: string) => boolean, today: string): string {
  if (!taken(name)) return name;
  const base = name.replace(/\.md$/i, '');
  let candidate = `${base} (${today}).md`;
  for (let i = 2; taken(candidate); i += 1) candidate = `${base} (${today} ${i}).md`;
  return candidate;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * Writes a project's page from a scan (only if it changed) and returns what the memory should
 * say: the page file is the truth, and what you said in chat (in the file or, from before, only
 * in the memory) is carried over.
 */
export function writeProjectPage(file: string, input: Omit<ProjectPageInput, 'fromChat'>, memoryContent: string | null): { body: string; changed: boolean } {
  const before = readText(file);
  const text = renderProjectPage({ ...input, fromChat: chatFactsToKeep(before, memoryContent) });
  const changed = before !== text;
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return { body: pageBody(text), changed };
}

/** Adds chat facts to a project's page file, if it exists. Returns the new memory body, or null. */
export function addChatFactsToProjectFile(file: string, facts: string[]): string | null {
  const before = readText(file);
  if (before === null) return null;
  const next = addChatFactsToFile(before, facts);
  if (next !== before) fs.writeFileSync(file, next);
  return pageBody(next);
}

/** Project pages in the vault, as memories: `Project: <title>` → the page body. */
export function readProjectPages(dir: string): Array<{ title: string; body: string; file: string }> {
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
  const out: Array<{ title: string; body: string; file: string }> = [];
  for (const f of files) {
    const text = readText(path.join(dir, f));
    const frontmatter = text?.match(/^---\n[\s\S]*?\n---/)?.[0] || '';
    if (!text || !/^type: project$/m.test(frontmatter)) continue;
    const title = pageTitle(text);
    if (title) out.push({ title: `Project: ${title}`, body: pageBody(text), file: path.join(dir, f) });
  }
  return out;
}

/**
 * Makes a folder Hollo keeps (Notes/, Topics/) match `wanted` (file name → content): writes only
 * new or changed files and moves files nobody wants any more to `archiveDir`.
 */
export function syncOwnedFolder(dir: string, archiveDir: string, wanted: Map<string, string>, today = new Date().toISOString().slice(0, 10)): FolderSyncPlan {
  fs.mkdirSync(dir, { recursive: true });
  const existing = new Map<string, string>();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const text = readText(path.join(dir, f));
    if (text !== null) existing.set(f, text);
  }
  const plan = planFolderSync(existing, wanted);
  for (const name of plan.write) fs.writeFileSync(path.join(dir, name), wanted.get(name) as string);
  if (plan.archive.length) fs.mkdirSync(archiveDir, { recursive: true });
  for (const name of plan.archive) {
    const target = archiveName(name, (n) => fs.existsSync(path.join(archiveDir, n)), today);
    fs.renameSync(path.join(dir, name), path.join(archiveDir, target));
  }
  return plan;
}

/**
 * Facts the memory has in "From conversations" that the page file lacks (told to Hollo before the
 * file was the source of truth). They are written into the file so nothing is lost.
 */
export function missingChatFacts(fileBody: string, memoryContent: string): string[] {
  const norm = (b: string) => b.replace(/^[-*]\s+/, '').trim().toLowerCase();
  const have = new Set(conversationSection(fileBody).map(norm));
  return conversationSection(memoryContent).filter((b) => !have.has(norm(b))).map((b) => b.replace(/^[-*]\s+/, '').trim());
}

/** Writes a page's body (what the memory says) into its file, keeping the frontmatter. */
export function writePageBody(file: string, name: string, body: string): boolean {
  const before = readText(file);
  const fm = before?.match(/^---\n[\s\S]*?\n---\n?/)?.[0] || `---\ntype: project\n---\n`;
  const next = `${fm}# ${name}\n\n${body.trim()}\n`;
  if (before === next) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  return true;
}

/** Moves a file to `archiveDir` (an earlier archived copy of the same name is kept). */
export function archiveFile(file: string, archiveDir: string, today = new Date().toISOString().slice(0, 10)): boolean {
  if (!fs.existsSync(file)) return false;
  fs.mkdirSync(archiveDir, { recursive: true });
  const target = archiveName(path.basename(file), (n) => fs.existsSync(path.join(archiveDir, n)), today);
  fs.renameSync(file, path.join(archiveDir, target));
  return true;
}

interface MemoryLike {
  id: string;
  title: string;
  content: string;
  source?: string;
}

const isProjectPage = (m: MemoryLike) => m.source === 'wiki' && /^Project:\s/i.test(m.title);
const projectName = (title: string) => title.replace(/^Project:\s*/i, '').trim();

/**
 * After an edit inside the app (Memory page, saved facts), project pages follow their memories so
 * the vault and the memory never disagree: an added or edited page is written to its file, a
 * renamed one moves to its new file, a deleted one moves to Archive/. Returns the files touched.
 */
export function mirrorProjectMemories(
  before: MemoryLike[],
  after: MemoryLike[],
  fileOf: (name: string) => string,
  archiveDir: string,
  today = new Date().toISOString().slice(0, 10)
): string[] {
  const touched: string[] = [];
  const old = new Map(before.filter(isProjectPage).map((m) => [m.id, m]));
  const now = new Map(after.filter(isProjectPage).map((m) => [m.id, m]));
  for (const [id, m] of old) {
    if (now.has(id)) continue;
    const file = fileOf(projectName(m.title));
    if (archiveFile(file, archiveDir, today)) touched.push(file);
  }
  for (const [id, m] of now) {
    const prev = old.get(id);
    if (prev && prev.title === m.title && prev.content === m.content) continue;
    const file = fileOf(projectName(m.title));
    if (prev && prev.title !== m.title) {
      const prevFile = fileOf(projectName(prev.title));
      if (prevFile !== file && fs.existsSync(prevFile) && !fs.existsSync(file)) fs.renameSync(prevFile, file);
    }
    if (writePageBody(file, projectName(m.title), m.content)) touched.push(file);
  }
  return touched;
}

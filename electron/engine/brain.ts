/**
 * Hollo's "second brain": what Hollo knows about the user.
 *
 * - Memories live in the app state (each with a category and a source).
 * - Embeddings (local, via LM Studio) power "recall what's relevant" for every question,
 *   with a keyword fallback when no embedding model is available.
 * - New durable facts are learned from conversations, an interview, and the user's projects.
 * - Everything is mirrored to plain Markdown in the brain folder (Obsidian-compatible),
 *   so the user can read, edit, back up or sync it.
 */
import fs from 'fs';
import { distinctRepos, normalizeRemote, productNameFromReadme, withConversationFacts } from './projectNames';
import { addChatFactsToProjectFile, mirrorProjectMemories, missingChatFacts, readProjectPages, syncOwnedFolder, writeProjectPage } from './vaultPages';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { app } from 'electron';
import { MemoryCategory, MemoryItem, HolloAppState } from '../types';
import { getStore } from '../store';
import { extensions } from '../extensions';
import { embedTexts } from './providers';
import { quickComplete, quickLocalComplete } from './modelRouter';
import { cleanPrivateSummary, splitForDigest } from './digestRules';
import { assistantNameOf, userNameOf } from './persona';
import { indexScore, KEEP_HEBREW, lostLanguage, parseIndex, IndexEntry } from './brainRecall';
import { describePageChange, linkTargets, pageExists, repairLinks, wikiLink } from './wikiLinks';
import type { BrainStepStatus } from '../types';
import { BRAIN_SCHEMA, ENTITY_SYSTEM, entityHub, entityMentions, entityPage, mergeEntities, parseEntities, PageLike, WikiEntity, withoutOwnPages, leadingName } from './wikiEntities';
import { featureMode, permissionMode } from './capabilities';

const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  identity: 'Who I am',
  family: 'Family & people',
  work: 'Work',
  projects: 'Projects',
  routine: 'Routine & places',
  preferences: 'Preferences',
  health: 'Health & fitness',
  interests: 'Interests & hobbies',
  goals: 'Goals',
  other: 'Other',
};
const CATEGORIES = Object.keys(CATEGORY_LABEL) as MemoryCategory[];

// ---------- Embedding index (userData/memory-index.json) ----------

type Index = Record<string, { v: number[]; h: string }>;
let indexCache: Index | null = null;

function indexPath() {
  return path.join(app.getPath('userData'), 'memory-index.json');
}
function loadIndex(): Index {
  if (indexCache) return indexCache;
  try {
    indexCache = JSON.parse(fs.readFileSync(indexPath(), 'utf-8')) as Index;
  } catch {
    indexCache = {};
  }
  return indexCache!;
}
function saveIndex() {
  try {
    fs.writeFileSync(indexPath(), JSON.stringify(indexCache || {}));
  } catch {
    // best effort
  }
}
const textOf = (m: MemoryItem) => `${m.title}: ${m.content}`;

/**
 * What went wrong in the background, for the Brain page: the portrait, fact extraction, the
 * embedding model, the lint pass. Written only when the outcome changes (or every 10 minutes),
 * so a message per minute doesn't mean a state write per minute.
 */
export function noteBrainStep(step: 'portrait' | 'extraction' | 'embeddings' | 'lint' | 'entities', ok: boolean, note: string): void {
  const prev = getStore().getState().brain.status?.[step];
  if (prev && prev.ok === ok && prev.note === note && Date.now() - prev.at < 10 * 60_000) return;
  getStore().updateState((d) => {
    d.brain.status = { ...(d.brain.status || {}), [step]: { ok, note, at: Date.now() } as BrainStepStatus };
  });
}
const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
};

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Make sure every memory has an up-to-date embedding (batched). */
async function ensureEmbeddings(state: HolloAppState): Promise<boolean> {
  const idx = loadIndex();
  const missing = state.memories.filter((m) => idx[m.id]?.h !== hash(textOf(m)));
  if (missing.length > 0) {
    for (let i = 0; i < missing.length; i += 32) {
      const batch = missing.slice(i, i + 32);
      const vectors = await embedTexts(batch.map(textOf), state, 'document');
      if (!vectors) {
        noteBrainStep('embeddings', false, `The embedding model didn't answer; ${missing.length} page${missing.length === 1 ? '' : 's'} are found by words and index.md until it's back.`);
        return Object.keys(idx).length > 0;
      }
      batch.forEach((m, j) => {
        idx[m.id] = { v: vectors[j], h: hash(textOf(m)) };
      });
    }
    // drop vectors of deleted memories
    const ids = new Set(state.memories.map((m) => m.id));
    for (const id of Object.keys(idx)) if (!ids.has(id)) delete idx[id];
    saveIndex();
    noteBrainStep('embeddings', true, 'Up to date');
  }
  return true;
}

let indexMdCache: { at: number; entries: Map<string, IndexEntry> } | null = null;
/** index.md, by page title (read again when the file changes) */
function indexEntries(state: HolloAppState): Map<string, IndexEntry> {
  const file = path.join(state.brain.folder, 'index.md');
  try {
    const at = fs.statSync(file).mtimeMs;
    if (!indexMdCache || indexMdCache.at !== at) {
      indexMdCache = { at, entries: new Map(parseIndex(fs.readFileSync(file, 'utf-8')).map((e) => [e.title.toLowerCase(), e])) };
    }
    return indexMdCache.entries;
  } catch {
    return new Map();
  }
}

/**
 * The memories most relevant to this message (pinned ones are always included separately).
 * Pages with an up-to-date vector are ranked by meaning; pages without one (the embedding model
 * is off, or the page changed since) by their words and what index.md says about them, so a
 * stale index never hides a page.
 */
export async function recallMemories(state: HolloAppState, query: string, k = 6): Promise<MemoryItem[]> {
  const candidates = state.memories.filter((m) => !m.pinned);
  if (candidates.length === 0 || !query.trim()) return [];
  const listed = indexEntries(state);
  const byWords = (ms: MemoryItem[]) =>
    ms
      .map((m) => ({ m, s: indexScore(query, m, listed.get(m.title.toLowerCase())) }))
      .filter((x) => x.s > 0.3)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.m);
  try {
    if (await ensureEmbeddings(state)) {
      const q = await embedTexts([query], state, 'query');
      if (q) {
        const idx = loadIndex();
        const fresh = (m: MemoryItem) => idx[m.id]?.h === hash(textOf(m));
        const byMeaning = candidates
          .filter(fresh)
          .map((m) => ({ m, s: cosine(q[0], idx[m.id].v) }))
          .filter((x) => x.s > 0.45)
          .sort((a, b) => b.s - a.s)
          .map((x) => x.m);
        const stale = byWords(candidates.filter((m) => !fresh(m)));
        return [...byMeaning.slice(0, k - Math.min(2, stale.length)), ...stale].slice(0, k);
      }
    }
  } catch {
    // fall back to words and the index
  }
  return byWords(candidates).slice(0, k);
}

// ---------- Saving memories (with de-duplication) ----------

export interface NewFact {
  title: string;
  content: string;
  category?: MemoryCategory;
}

async function findDuplicate(state: HolloAppState, fact: NewFact): Promise<MemoryItem | null> {
  const sameTitle = state.memories.find((m) => m.title.trim().toLowerCase() === fact.title.trim().toLowerCase());
  if (sameTitle) return sameTitle;
  try {
    if (!(await ensureEmbeddings(state))) return null;
    const v = await embedTexts([`${fact.title}: ${fact.content}`], state, 'document');
    if (!v) return null;
    const idx = loadIndex();
    let best: { m: MemoryItem; s: number } | null = null;
    for (const m of state.memories) {
      const e = idx[m.id];
      if (!e) continue;
      const s = cosine(v[0], e.v);
      if (!best || s > best.s) best = { m, s };
    }
    return best && best.s > 0.92 ? best.m : null;
  } catch {
    return null;
  }
}

const AUTO_SOURCES = new Set(['conversation', 'chatgpt', 'projects', 'interview', 'import', 'extension', 'meetings']);

export async function saveFacts(facts: NewFact[], source: MemoryItem['source'], pinned = false): Promise<{ added: number; updated: number }> {
  // Learned knowledge goes into the maintained wiki pages; only notes you add yourself stay separate
  if (!pinned && (AUTO_SOURCES.has(String(source)) || extensions().some((x) => x.memorySources?.includes(String(source))))) return ingestFacts(facts, source);
  return saveNotes(facts, source, pinned);
}

async function saveNotes(facts: NewFact[], source: MemoryItem['source'], pinned = false): Promise<{ added: number; updated: number }> {
  const store = getStore();
  let added = 0;
  let updated = 0;
  for (const f of facts) {
    if (!f.title?.trim() || !f.content?.trim()) continue;
    const category = CATEGORIES.includes(f.category as MemoryCategory) ? (f.category as MemoryCategory) : 'other';
    const dup = await findDuplicate(store.getState(), f);
    withProjectPagesMirrored(() => store.updateState((d) => {
      if (dup) {
        const target = d.memories.find((m) => m.id === dup.id);
        if (target) {
          target.content = f.content.trim();
          target.category = target.category || category;
          target.updatedAt = Date.now();
        }
      } else {
        d.memories.unshift({
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: f.title.trim().slice(0, 80),
          content: f.content.trim().slice(0, 600),
          tags: [category, source || 'manual'],
          pinned,
          createdAt: Date.now(),
          category,
          source,
        });
      }
    }));
    if (dup) updated += 1;
    else added += 1;
  }
  if (added || updated) scheduleMarkdownSync();
  return { added, updated };
}


// ---------- The wiki: a fixed set of pages that new knowledge merges into (Karpathy-style) ----------

/** One page per topic. New facts update these pages instead of becoming new notes. */
export const CORE_PAGES: Record<MemoryCategory, string> = {
  identity: 'About me',
  family: 'Family & home',
  work: 'Work',
  projects: 'Projects overview',
  routine: 'Routines & places',
  preferences: 'Preferences & style',
  health: 'Health & fitness',
  interests: 'Interests',
  goals: 'Goals',
  other: 'Other notes',
};

const PAGE_MERGE_SYSTEM = [
  "You maintain one page of a personal wiki about the user (an LLM-maintained wiki). Integrate the new information into the page.",
  '- Output Markdown only: short "## Section" headings and "- " bullets. No title line, no preamble.',
  '- Add genuinely new facts as bullets in the right section (create a section when needed).',
  '- If new information changes or contradicts a bullet, rewrite that bullet with the newer information.',
  '- Merge duplicates and near-duplicates; never state the same thing twice.',
  '- Never drop existing facts unless they are clearly superseded.',
  '- Be concise: at most ~40 bullets; combine related bullets.',
  '- Keep each fact in its original language (Hebrew stays Hebrew).',
  'Return ONLY the full updated page body.',
].join('\n');

const bullets = (t: string) => (t.match(/^\s*[-*] /gm) || []).length;

function cleanPage(raw: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .replace(/^#\s+.+\n+/, '')
    .trim();
}

/** Upsert a page (a MemoryItem whose content is the page body). */
function upsertPage(title: string, category: MemoryCategory, content: string): 'added' | 'updated' | 'same' {
  const store = getStore();
  const existing = store.getState().memories.find((m) => m.title.trim().toLowerCase() === title.trim().toLowerCase() && m.source === 'wiki');
  if (existing && existing.content.trim() === content.trim()) return 'same';
  store.updateState((d) => {
    const target = d.memories.find((m) => m.id === existing?.id);
    if (target) {
      target.content = content.slice(0, 8000);
      target.updatedAt = Date.now();
    } else {
      d.memories.unshift({
        id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        content: content.slice(0, 8000),
        tags: [category, 'wiki'],
        pinned: false,
        createdAt: Date.now(),
        category,
        source: 'wiki',
      });
    }
  });
  return existing ? 'updated' : 'added';
}

/** Append-only record of what the brain ingested (log.md in the brain folder). */
function appendLog(line: string): void {
  try {
    const file = path.join(getStore().getState().brain.folder, 'log.md');
    if (!fs.existsSync(file)) fs.writeFileSync(file, '# Hollo brain log\n\nWhat Hollo learned and when (newest last).\n\n');
    fs.appendFileSync(file, `## [${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${line}\n`);
  } catch {
    // the log is a convenience
  }
}

const pageLocks = new Map<string, Promise<unknown>>();
function withPageLock<T>(title: string, fn: () => Promise<T>): Promise<T> {
  const prev = pageLocks.get(title) || Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  pageLocks.set(title, next);
  return next;
}

/** Merge new facts into one page with the local model; never lose what the page already knew. */
async function mergeIntoPage(title: string, category: MemoryCategory, facts: NewFact[], source: string): Promise<'added' | 'updated' | 'same'> {
  return withPageLock(title, async () => {
    const st = getStore().getState();
    const current = st.memories.find((m) => m.title === title && m.source === 'wiki')?.content || '';
    // A project page is rewritten by every project scan: what you said about the project lives
    // in its own section, which scans keep (merging it into the body would be lost on the next scan)
    if (/^Project:\s/i.test(title)) {
      const lines = facts.map((f) => f.content.replace(/\s+/g, ' ').trim());
      // The page file is the truth: the facts go into it and the memory is read back from it
      const fromFile = addChatFactsToProjectFile(projectPageFile(title), lines);
      return upsertPage(title, category, fromFile ?? withConversationFacts(current, lines));
    }
    const news = facts.map((f) => `- ${f.title}: ${f.content}`).join('\n');
    const raw = await quickComplete(
      st,
      PAGE_MERGE_SYSTEM,
      `Page: ${title}\nToday: ${new Date().toISOString().slice(0, 10)}\n\nCurrent page:\n${current || '(empty page)'}\n\nNew information (from ${source}):\n${news}`,
      60000
    );
    let next = cleanPage(raw);
    // Guard: if the model shrank the page a lot or returned nothing, keep the page and add the facts plainly
    if (!next || (bullets(current) >= 5 && bullets(next) < bullets(current) * 0.6)) {
      const recent = facts.map((f) => `- ${f.content}`).join('\n');
      next = current ? (/^## Recent/m.test(current) ? current.replace(/^## Recent\n/m, `## Recent\n${recent}\n`) : `${current}\n\n## Recent\n${recent}`) : `## Notes\n${recent}`;
    }
    return upsertPage(title, category, next);
  });
}

function projectNameFor(title: string, projectNames: string[]): string | undefined {
  const direct = title.match(/^Project:\s*(.+)$/i)?.[1]?.trim();
  if (direct) return direct;
  const prefix = title.match(/^([^:]{2,60}):\s/)?.[1]?.trim().toLowerCase();
  return prefix ? projectNames.find((n) => n.toLowerCase() === prefix) : undefined;
}

/** Ingest facts into the wiki: route each to its page, merge, log it. */
export async function ingestFacts(facts: NewFact[], source: MemoryItem['source']): Promise<{ added: number; updated: number }> {
  const clean = facts.filter((f) => f?.title?.trim() && f?.content?.trim());
  if (clean.length === 0) return { added: 0, updated: 0 };
  const projectNames = getStore()
    .getState()
    .memories.filter((m) => m.source === 'wiki' && m.category === 'projects')
    .map((m) => m.title.replace(/^Project:\s*/i, ''));
  // "orion-app: …" from a fact still reaches the page now titled by the product's name
  const aliases = getStore().getState().brain.projectTitles || {};
  const pageNameOf = (n: string | undefined) => (n && aliases[n]) || n;
  const groups = new Map<string, { category: MemoryCategory; facts: NewFact[] }>();
  for (const f of clean) {
    const category = CATEGORIES.includes(f.category as MemoryCategory) ? (f.category as MemoryCategory) : 'other';
    const project = pageNameOf(projectNameFor(f.title, [...projectNames, ...Object.keys(aliases)]));
    const title = project ? `Project: ${project}` : CORE_PAGES[category];
    const g = groups.get(title) || { category: project ? 'projects' : category, facts: [] };
    g.facts.push(f);
    groups.set(title, g);
  }
  let added = 0;
  let updated = 0;
  for (const [title, g] of groups) {
    const r = await mergeIntoPage(title, g.category, g.facts, String(source));
    if (r === 'added') added += 1;
    if (r === 'updated') updated += 1;
    if (r !== 'same') appendLog(`ingest | ${source} | ${title} | ${g.facts.map((f) => f.title).join('; ').slice(0, 200)}`);
  }
  if (added || updated) scheduleMarkdownSync();
  return { added, updated };
}

const LINT_SYSTEM = [
  'You tidy one page of a personal wiki about the user. Keep every distinct fact, but:',
  '- merge bullets that say the same thing (keep the most specific wording),',
  '- fix contradictions in favour of the newest information,',
  '- group bullets under short "## Section" headings; at most ~40 bullets.',
  'Keep each fact in its original language. Return ONLY the page body in Markdown (no title line).',
].join('\n');

/**
 * Lint pass (Karpathy's "lint"): tidy pages that changed since the last tending. Runs on the local
 * model first, like the rest of the brain. Every run leaves one clear line in log.md: what changed
 * on which page, or that the pages were already tidy.
 */
export async function lintPages(since: number): Promise<number> {
  const pages = getStore()
    .getState()
    .memories.filter((m) => m.source === 'wiki' && (m.updatedAt || m.createdAt) > since && bullets(m.content) >= 3 && !/^Project:/i.test(m.title));
  if (pages.length === 0) return 0;
  const changes: string[] = [];
  let tidy = 0;
  let failed = 0;
  for (const p of pages) {
    await withPageLock(p.title, async () => {
      const cur = getStore().getState().memories.find((m) => m.id === p.id);
      if (!cur) return;
      const raw = await quickComplete(getStore().getState(), LINT_SYSTEM, cur.content, 60000, 'local', undefined, { internalContext: true });
      const next = cleanPage(raw);
      if (!next) {
        failed += 1;
        return;
      }
      // A page that would lose more than half its facts is a bad reply, not a tidy-up
      if (bullets(next) < Math.max(1, Math.floor(bullets(cur.content) * 0.5))) {
        failed += 1;
        return;
      }
      const change = describePageChange(cur.content, next);
      if (!change) {
        tidy += 1;
        return;
      }
      if (upsertPage(cur.title, (cur.category || 'other') as MemoryCategory, next) === 'updated') changes.push(`${cur.title}: ${change}`);
      else tidy += 1;
    });
  }
  const summary = [
    `${pages.length} page${pages.length === 1 ? '' : 's'} checked`,
    changes.length ? `tidied ${changes.join('; ')}` : null,
    tidy ? `${tidy} already tidy` : null,
    failed ? `${failed} skipped (no usable reply from the model)` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  appendLog(`lint | ${summary}`);
  noteBrainStep('lint', failed === 0 || changes.length + tidy > 0, summary);
  return changes.length;
}

/** Only the lines of a long page that matter for this question (keeps prompts small). */
export function pageExcerpt(content: string, query: string, max = 700): string {
  if (content.length <= max) return content;
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const lines = content.split('\n').filter((l) => l.trim());
  const scored = lines.map((l, i) => {
    const low = l.toLowerCase();
    return { l, i, s: words.reduce((a, w) => a + (low.includes(w) ? 1 : 0), 0) + (l.startsWith('#') ? 0.1 : 0) };
  });
  const keep = scored
    .filter((x) => x.s > 0.5)
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.l);
  const out = (keep.length ? keep : lines.slice(0, 8)).join('\n');
  return out.slice(0, max);
}

/**
 * One-time reorganisation: the old one-note-per-fact brain becomes wiki pages.
 * Every old note is archived to Sources/ first, so nothing is lost.
 */
export async function consolidateBrain(onProgress?: (done: number, total: number, name: string) => void): Promise<{ pages: number; archived: number }> {
  const store = getStore();
  const state = store.getState();
  if ((state.brain.pagesVersion || 0) >= 1) return { pages: 0, archived: 0 };
  const old = state.memories.filter((m) => m.source !== 'wiki' && m.source !== 'manual' && !m.pinned);
  if (old.length === 0) {
    store.updateState((d) => {
      d.brain.pagesVersion = 1;
    });
    return { pages: 0, archived: 0 };
  }
  // archive
  const date = new Date().toISOString().slice(0, 10);
  const dir = path.join(state.brain.folder, 'Sources');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `notes-before-wiki-${date}.md`),
    `# Notes before the wiki (${date})\n\n${old.map((m) => `- **${m.title}** (${m.category || 'other'}, ${m.source || 'manual'}): ${m.content}`).join('\n')}\n`
  );
  // projects: the project's own wiki page (from the projects scan) becomes its page
  const projectNotes = old.filter((m) => /^Project:/i.test(m.title));
  const projectNames = projectNotes.map((m) => m.title.replace(/^Project:\s*/i, ''));
  let done = 0;
  const total = projectNotes.length + CATEGORIES.length;
  for (const p of projectNotes) {
    onProgress?.(done++, total, p.title);
    const page = readWikiPage(p.title)?.text?.replace(/^- (Folder|Learned):.*$/gm, '').trim();
    upsertPage(p.title, 'projects', page && page.length > 40 ? page : p.content);
  }
  const rest = old.filter((m) => !/^Project:/i.test(m.title) && !projectNameFor(m.title, projectNames));
  for (const c of CATEGORIES) {
    const items = rest.filter((m) => (m.category || 'other') === c);
    onProgress?.(done++, total, CORE_PAGES[c]);
    if (items.length === 0) continue;
    await mergeIntoPage(CORE_PAGES[c], c, items.map((m) => ({ title: m.title, content: m.content, category: c })), 'reorganize');
  }
  const oldIds = new Set(old.map((m) => m.id));
  store.updateState((d) => {
    d.memories = d.memories.filter((m) => !oldIds.has(m.id));
    d.brain.pagesVersion = 1;
  });
  appendLog(`reorganize | ${old.length} notes → ${store.getState().memories.filter((m) => m.source === 'wiki').length} pages (old notes archived in Sources/notes-before-wiki-${date}.md)`);
  scheduleMarkdownSync();
  return { pages: store.getState().memories.filter((m) => m.source === 'wiki').length, archived: old.length };
}

// ---------- Learning from conversations ----------

const EXTRACT_SYSTEM = [
  'You maintain a long-term memory about the user of a personal assistant.',
  'From the user\'s message, extract ONLY durable personal facts worth remembering for months: identity, family and people in their life, work, projects, routines and places, preferences (food, music, tools, style), health/fitness, interests, goals.',
  'Do NOT extract: questions, one-off requests or tasks, temporary states ("I\'m tired today"), facts about the world, or anything the assistant said.',
  `Reply with ONLY JSON: {"facts":[{"title":"short label","content":"the fact, written about the user in third person","category":"${CATEGORIES.join('|')}"}]}. Use {"facts":[]} when there is nothing durable.`,
  'Write the fact in the same language the user used.',
].join('\n');

/** True when the user explicitly opted into cloud fallback for chat/wiki memory learning (never used for private messages). */
export function brainAllowsCloudFallback(state: Pick<HolloAppState, 'brain' | 'modelRoutingMode'>): boolean {
  return state.brain?.learningMode === 'local_first' && state.modelRoutingMode !== 'local_only';
}

/** Runs a Brain completion on a local model first; falls back to the active cloud model only when opted in and allowed. */
async function brainComplete(
  state: HolloAppState,
  system: string,
  userText: string,
  timeoutMs: number,
  opts?: { allowCloud?: boolean },
): Promise<string | null> {
  const local = await quickLocalComplete(state, system, userText, timeoutMs);
  if (local) return local;
  if (opts?.allowCloud !== false && brainAllowsCloudFallback(state)) {
    return quickComplete(state, system, userText, timeoutMs).catch(() => null);
  }
  return null;
}

export async function learnFromMessage(userText: string): Promise<number> {
  const state = getStore().getState();
  // Settings → Features → Memory off, or Permissions → Remember things about you: Never
  if (!state.brain?.autoLearn || featureMode(state.capabilities, 'memory') === 'off' || permissionMode(state.capabilities, 'memory.write') === 'never') return 0;
  const text = userText.trim();
  // Cheap pre-filter: most messages are requests, not facts about the user
  if (text.length < 12 || !/\b(i|i'm|im|my|me|we|our|i've|i'd)\b|אני|שלי|אשתי|הילדים|הבן|הבת|אנחנו|שלנו|עובד|גר /i.test(text)) return 0;
  const raw = await brainComplete(state, EXTRACT_SYSTEM, text, 15000);
  if (!raw) {
    noteBrainStep(
      'extraction',
      false,
      brainAllowsCloudFallback(state)
        ? 'No model answered, so facts from chat are paused right now.'
        : "The local model didn't answer, so facts from chat aren't being learned right now. You can allow cloud fallback in Brain settings.",
    );
    return 0;
  }
  noteBrainStep('extraction', true, 'Learning from chat');
  try {
    let facts = parseFacts(raw).slice(0, 5);
    // A small model often translates Hebrew into English facts: ask once more, insisting
    if (lostLanguage(text, facts)) {
      const again = parseFacts(await brainComplete(state, `${EXTRACT_SYSTEM}\n${KEEP_HEBREW}`, text, 15000));
      if (again.length && !lostLanguage(text, again)) facts = again.slice(0, 5);
    }
    if (facts.length === 0) return 0;
    const res = await saveFacts(facts, 'conversation');
    return res.added + res.updated;
  } catch {
    return 0;
  }
}

// ---------- Importing knowledge from elsewhere (ChatGPT, notes) ----------

const IMPORT_SYSTEM = [
  'You build a long-term memory about one person (the user) from material they exported from another assistant.',
  'Extract durable facts about the user: identity, family and people, work and projects, places and routines, preferences, health/fitness, interests, goals, opinions, recurring needs.',
  'Skip general knowledge, one-off tasks and anything not about the user.',
  `Reply with ONLY JSON: {"facts":[{"title":"short label","content":"the fact, about the user in third person","category":"${CATEGORIES.join('|')}"}]}. Use {"facts":[]} when there is nothing.`,
  'Keep the language of the source (Hebrew stays Hebrew).',
].join('\n');

const PERSONAL = /\b(i|i'm|im|my|me|we|our|i've|i'd|mine)\b|אני|שלי|אשתי|בעלי|הילדים|הבן|הבת|אנחנו|שלנו|עובד|גר |אצלי|לי /i;

const INTERESTS_SYSTEM = [
  'From what a person asks an assistant about, infer their lasting interests, hobbies, teams, tools, places and recurring needs.',
  'Only infer an interest when it shows up clearly (a topic asked about more than once, or a clearly personal question). Ignore one-off homework-style or generic questions.',
  `Reply with ONLY JSON: {"facts":[{"title":"short label","content":"what they are into, in third person, with an example of what they asked","category":"interests|preferences|work|health|goals|routine"}]}. Use {"facts":[]} when nothing is clear.`,
  'Keep the language of the source.',
].join('\n');

/** The facts in a model's JSON reply ({"facts":[…]}); none when it isn't usable. */
function parseFacts(raw: string | null | undefined): NewFact[] {
  try {
    const json = raw?.match(/\{[\s\S]*\}/)?.[0];
    const parsed = json ? (JSON.parse(json) as { facts?: NewFact[] }) : { facts: [] };
    return (parsed.facts || []).filter((f) => f && f.title && f.content);
  } catch {
    return [];
  }
}

async function extractFacts(material: string, system = IMPORT_SYSTEM, timeoutMs = 45000, retry = true): Promise<NewFact[]> {
  const state = getStore().getState();
  const raw = await brainComplete(state, system, material, timeoutMs);
  if (raw === null) noteBrainStep('extraction', false, "The local model didn't answer, so imports and today's conversations weren't read.");
  else noteBrainStep('extraction', true, 'Learning from chat and imports');
  let facts = parseFacts(raw).slice(0, 12);
  if (lostLanguage(material, facts)) {
    const again = parseFacts(await brainComplete(getStore().getState(), `${system}\n${KEEP_HEBREW}`, material, timeoutMs)).slice(0, 12);
    if (again.length && !lostLanguage(material, again)) facts = again;
  }
  // Small local models sometimes return nothing on a first pass — one more try for material that is clearly personal
  if (facts.length === 0 && retry && PERSONAL.test(material) && material.length > 80) {
    return extractFacts(`${material}\n\n(Read carefully: list every durable fact about the user in these messages.)`, system, timeoutMs, false);
  }
  return facts;
}

function chunkText(text: string, size = 2800): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const para of text.split(/\n{2,}|\n(?=[-*•] )/)) {
    if ((cur + '\n\n' + para).length > size && cur) {
      chunks.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n\n${para}` : para;
    while (cur.length > size) {
      chunks.push(cur.slice(0, size));
      cur = cur.slice(size);
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

interface ChatGptConversation {
  title?: string;
  create_time?: number;
  mapping?: Record<string, { message?: { author?: { role?: string }; content?: { parts?: unknown[] }; create_time?: number } | null }>;
}


/** Read a ChatGPT data export (the .zip, or conversations.json inside it). */
function readChatGptExport(file: string): ChatGptConversation[] {
  let jsonText: string;
  if (file.toLowerCase().endsWith('.zip')) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-import-'));
    try {
      // Windows 10+ ships bsdtar, which reads zip files; macOS and Linux have unzip
      if (process.platform === 'win32') execFileSync('tar.exe', ['-xf', file, '-C', tmp, 'conversations.json'], { timeout: 120000, windowsHide: true });
      else execFileSync(fs.existsSync('/usr/bin/unzip') ? '/usr/bin/unzip' : 'unzip', ['-o', '-qq', file, 'conversations.json', '-d', tmp], { timeout: 120000 });
      jsonText = fs.readFileSync(path.join(tmp, 'conversations.json'), 'utf-8');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    jsonText = fs.readFileSync(file, 'utf-8');
  }
  const data = JSON.parse(jsonText) as unknown;
  return Array.isArray(data) ? (data as ChatGptConversation[]) : [];
}

function conversationTurns(c: ChatGptConversation): Array<{ role: string; text: string; at: number }> {
  return Object.values(c.mapping || {})
    .map((n) => n.message)
    .filter((m): m is NonNullable<typeof m> => Boolean(m && m.author?.role && m.content?.parts))
    .map((m) => ({
      role: m.author!.role!,
      text: (m.content!.parts || []).filter((p) => typeof p === 'string').join('\n').trim(),
      at: m.create_time || 0,
    }))
    .filter((t) => t.text && (t.role === 'user' || t.role === 'assistant'))
    .sort((a, b) => a.at - b.at);
}

/**
 * Bring knowledge in from elsewhere:
 *  - kind "text": pasted text (e.g. ChatGPT's answer to "tell me everything you remember about me")
 *  - kind "chatgpt": a ChatGPT data export. Every conversation is kept as a Markdown source in
 *    the brain folder (Sources/ChatGPT), and facts about the user are distilled into notes.
 */
export async function importKnowledge(
  input: { kind: 'text'; text: string } | { kind: 'chatgpt'; file: string },
  onProgress?: (done: number, total: number, name: string) => void
): Promise<{ ok: boolean; added: number; updated: number; sources: number; detail: string }> {
  const store = getStore();
  if (input.kind === 'text') {
    const chunks = chunkText(input.text.trim()).slice(0, 30);
    const facts: NewFact[] = [];
    for (let i = 0; i < chunks.length; i++) {
      onProgress?.(i, chunks.length, 'Reading what you pasted');
      facts.push(...(await extractFacts(chunks[i])));
    }
    onProgress?.(chunks.length, chunks.length, '');
    const res = await saveFacts(facts, 'chatgpt');
    return { ok: true, ...res, sources: 0, detail: `Learned ${res.added} new things and refreshed ${res.updated}.` };
  }

  let convs: ChatGptConversation[];
  try {
    convs = readChatGptExport(input.file);
  } catch (err) {
    return { ok: false, added: 0, updated: 0, sources: 0, detail: `Could not read the export: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (convs.length === 0) return { ok: false, added: 0, updated: 0, sources: 0, detail: 'No conversations found in that file.' };

  // 1) Keep every conversation as a plain Markdown source (Karpathy-style raw material)
  const srcDir = path.join(store.getState().brain.folder, 'Sources', 'ChatGPT');
  fs.mkdirSync(srcDir, { recursive: true });
  const personal: Array<{ text: string; at: number }> = [];
  convs.sort((a, b) => (b.create_time || 0) - (a.create_time || 0));
  convs.forEach((c, i) => {
    const turns = conversationTurns(c);
    if (turns.length === 0) return;
    const date = new Date((c.create_time || turns[0].at || 0) * 1000).toISOString().slice(0, 10);
    const title = (c.title || 'Untitled').trim();
    const body = turns.map((t) => `**${t.role === 'user' ? 'Me' : 'ChatGPT'}:** ${t.role === 'user' ? t.text : t.text.slice(0, 1200)}`).join('\n\n');
    fs.writeFileSync(path.join(srcDir, `${date} ${safeName(title)}.md`), `---\nsource: chatgpt\ndate: ${date}\n---\n# ${title}\n\n${body}\n`);
    for (const t of turns) if (t.role === 'user' && t.text.length > 15 && PERSONAL.test(t.text)) personal.push({ text: t.text.slice(0, 700), at: t.at });
    if (i % 50 === 0) onProgress?.(0, 1, `Saving conversations (${i}/${convs.length})`);
  });

  // 2) What they keep asking about: conversation titles are a strong signal of interests
  const titles = convs.map((c) => (c.title || '').trim()).filter((t) => t && !/^new chat$/i.test(t));
  const titleBatches = chunkText(titles.map((t) => `- ${t}`).join('\n'), 2500).slice(0, 8);
  const interestFacts: NewFact[] = [];
  for (let i = 0; i < titleBatches.length; i++) {
    onProgress?.(i, titleBatches.length, `Finding what you're into (${i + 1}/${titleBatches.length})`);
    interestFacts.push(...(await extractFacts(`Titles of conversations the user had with ChatGPT:\n${titleBatches[i]}`, INTERESTS_SYSTEM)));
  }

  // 3) Distil facts from the user's own messages, newest first, in batches
  personal.sort((a, b) => b.at - a.at);
  const batches = chunkText(personal.map((p) => `- ${p.text.replace(/\n+/g, ' ')}`).join('\n'), 3000).slice(0, 60);
  const facts: NewFact[] = [];
  for (let i = 0; i < batches.length; i++) {
    onProgress?.(i, batches.length, `Learning from your ChatGPT history (${i + 1}/${batches.length})`);
    facts.push(...(await extractFacts(`Messages the user wrote to ChatGPT:\n${batches[i]}`)));
  }
  onProgress?.(batches.length, batches.length, '');
  const res = await saveFacts([...interestFacts, ...facts], 'chatgpt');
  store.updateState((d) => {
    d.brain.lastImportAt = Date.now();
  });
  return {
    ok: true,
    ...res,
    sources: convs.length,
    detail: `Kept ${convs.length} conversations as sources and learned ${res.added} new things (${res.updated} refreshed).`,
  };
}

const PRIVATE_SUMMARY_SYSTEM =
  'Summarize in one or two short sentences what the user worked on in this conversation with their assistant (the topic and the outcome). It may involve private messages from other people: never quote a message, never name or describe other people, no phone numbers, no message text. Reply with the summary only, in the language the user wrote in.';

/** Facts the per-message filter missed: read the day's conversations with Hollo and keep them as sources. */
async function digestConversations(since: number): Promise<number> {
  const store = getStore();
  const state = store.getState();
  // Private conversations (they read your WhatsApp/Telegram) never go into the folder as text
  const { open: msgs, secret } = splitForDigest(state.conversations, since);
  const privateLines: string[] = [];
  for (const conv of secret.slice(0, 5)) {
    const material = conv.messages
      .filter((m) => m.role === 'user')
      .map((m) => `- ${m.text.slice(0, 300).replace(/\n+/g, ' ')}`)
      .join('\n')
      .slice(0, 3000);
    if (!material) continue;
    const summary = cleanPrivateSummary(await quickLocalComplete(state, PRIVATE_SUMMARY_SYSTEM, material, 30000));
    if (summary) privateLines.push(`- *Private conversation (summary only):* ${summary}`);
  }
  if (msgs.length === 0 && privateLines.length === 0) return 0;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dir = path.join(state.brain.folder, 'Sources', 'Orion');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${date}.md`);
  const body = [
    msgs
      .sort((a, b) => a.at - b.at)
      .map((m) => `**${m.role === 'user' ? 'Me' : 'Hollo'}** (${m.conv}): ${m.role === 'user' ? m.text : m.text.slice(0, 600)}`)
      .join('\n\n'),
    privateLines.join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
  // A raw source is kept whole: a second digest the same day adds to the file instead of
  // replacing the morning's conversations with the afternoon's
  if (fs.existsSync(file)) {
    fs.appendFileSync(file, `\n## Later · ${now.toTimeString().slice(0, 5)}\n\n${body}\n`);
  } else {
    fs.writeFileSync(file, `---\nsource: orion\ndate: ${date}\n---\n# Conversations · ${date}\n\n${body}\n`);
  }
  const mine = msgs.filter((m) => m.role === 'user' && m.text.length > 15).map((m) => `- ${m.text.slice(0, 500).replace(/\n+/g, ' ')}`);
  if (mine.length === 0) return 0;
  const facts: NewFact[] = [];
  for (const batch of chunkText(mine.join('\n'), 3000).slice(0, 8)) {
    facts.push(...(await extractFacts(`Messages the user wrote to their assistant today:\n${batch}`)));
    facts.push(...(await extractFacts(`What the user asked their assistant today:\n${batch}`, INTERESTS_SYSTEM, 45000, false)));
  }
  const res = await saveFacts(facts, 'conversation');
  return res.added + res.updated;
}

// ---------- Learning from the user's projects folder ----------

const README_NAMES = ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README.txt', 'README'];
const DOC_NAMES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', 'docs/README.md', 'ARCHITECTURE.md'];
const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Gemfile', 'pubspec.yaml', 'wrangler.toml', 'project.godot'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'dist-electron', 'coverage', '.turbo', 'Pods']);

function sh(cmd: string, args: string[], cwd: string): string {
  try {
    return execFileSync(cmd, args, { cwd, timeout: 8000, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** Two levels of the folder tree, skipping build output and dependencies. */
function tree(dir: string, depth = 2, prefix = '', budget = { n: 70 }): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))) {
    if (budget.n <= 0) break;
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    budget.n -= 1;
    out.push(`${prefix}${e.name}${e.isDirectory() ? '/' : ''}`);
    if (e.isDirectory() && depth > 1) out.push(...tree(path.join(dir, e.name), depth - 1, `${prefix}  `, budget));
  }
  return out;
}

interface ProjectDigest {
  summary?: string;
  stack?: string[];
  status?: string;
  highlights?: string[];
  topics?: string[];
}

const PROJECT_SYSTEM = [
  "You write the owner's personal wiki page about one of their software projects, from the material given (README, manifests, folder tree, recent git commits).",
  'Reply with ONLY JSON: {"summary":"2-3 sentences: what it is, who it is for, what it does","stack":["main technologies"],"status":"active|paused|early|archived","highlights":["3-5 notable features or recent work, short"],"topics":["2-4 domain topics, e.g. home management, education, games"]}',
  'Be concrete and factual. Never invent features that are not in the material.',
].join('\n');

/**
 * Learn the user's projects, Karpathy-style: every repository becomes a wiki page in the brain
 * folder (Projects/<name>.md: what it is, stack, status, recent work) and a note Hollo recalls.
 * Git worktrees (a `.git` file, not a folder) are folded into their main project.
 */
/** Newest change in a project: its last commit and its newest top-level file or doc. */
function projectStamp(dir: string): string {
  const head = fs.existsSync(path.join(dir, '.git')) ? sh('git', ['log', '-1', '--pretty=%H'], dir) : '';
  let newest = 0;
  const look = (p: string) => {
    try {
      newest = Math.max(newest, fs.statSync(p).mtimeMs);
    } catch {
      // gone
    }
  };
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      look(path.join(dir, e.name));
      if (e.isDirectory() && /^(docs?|notes|wiki)$/i.test(e.name)) {
        for (const f of fs.readdirSync(path.join(dir, e.name))) look(path.join(dir, e.name, f));
      }
    }
  } catch {
    // unreadable
  }
  return `${head}|${Math.round(newest / 1000)}`;
}

/** Read what an earlier scan wrote for a project (to link new pages to it without re-reading it). */
function readProjectFrontmatter(file: string): ProjectDigest | null {
  try {
    const t = fs.readFileSync(file, 'utf-8');
    const list = (k: string) => (t.match(new RegExp(`^${k}: \\[(.*)\\]$`, 'm'))?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
    return { stack: list('stack'), topics: list('topics'), status: t.match(/^status: (.*)$/m)?.[1] };
  } catch {
    return null;
  }
}

/**
 * Learn the projects folder. With `onlyChanged`, only projects that are new or changed since the
 * last scan are read again (cheap — this runs every few hours and on "Tend now").
 */
export async function scanProjects(
  onProgress?: (done: number, total: number, name: string) => void,
  opts: { onlyChanged?: boolean } = {}
): Promise<{ ok: boolean; projects: number; detail: string; changed?: string[] }> {
  const store = getStore();
  const folder = store.getState().brain.projectsFolder;
  if (!folder || !fs.existsSync(folder)) return { ok: false, projects: 0, detail: `Folder not found: ${folder}` };
  const mtime = (name: string) => {
    try {
      return fs.statSync(path.join(folder, name)).mtimeMs;
    } catch {
      return 0;
    }
  };
  const stampsBefore = store.getState().brain.projectStamps || {};
  const listed = fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP_DIRS.has(d.name))
    .filter((d) => {
      const g = path.join(folder, d.name, '.git');
      return !(fs.existsSync(g) && fs.statSync(g).isFile()); // a worktree of another project
    })
    // newest first, so a new project is never the one cut off
    .sort((a, b) => mtime(b.name) - mtime(a.name))
    .slice(0, 40);
  // A second local clone of the same repository is the same project: read it once
  const remoteOf = (name: string) => {
    const dir = path.join(folder, name);
    return fs.existsSync(path.join(dir, '.git')) ? normalizeRemote(sh('git', ['config', '--get', 'remote.origin.url'], dir)) : '';
  };
  const { keep, skipped: clones } = distinctRepos(listed.map((d) => ({ d, name: d.name, remote: remoteOf(d.name) })), (n) => n in stampsBefore);
  const allDirs = keep.map((x) => x.d);
  if (clones.length) appendLog(`ingest | projects | skipped clones: ${clones.map((c) => `${c.name} (same repo as ${c.sameAs})`).join(', ')}`);
  // Page titles: the product's name from the README, the folder name kept as an alias
  const titles = { ...(store.getState().brain.projectTitles || {}) };
  const titleOf = (name: string) => titles[name] || name;
  const readmeOf = (name: string) => {
    const file = README_NAMES.map((n) => path.join(folder, name, n)).find((p) => fs.existsSync(p));
    try {
      return file ? fs.readFileSync(file, 'utf-8').slice(0, 4000) : '';
    } catch {
      return '';
    }
  };
  const stamps = { ...(store.getState().brain.projectStamps || {}) };
  const brainProjects = path.join(store.getState().brain.folder, 'Projects');
  const current = new Map(allDirs.map((d) => [d.name, projectStamp(path.join(folder, d.name))]));
  const pageFile = (name: string) => path.join(brainProjects, `${safeName(titleOf(name))}.md`);
  const dirs = opts.onlyChanged
    ? allDirs.filter((d) => stamps[d.name] !== current.get(d.name) || !fs.existsSync(pageFile(d.name)) || productNameFromReadme(readmeOf(d.name), d.name) !== titleOf(d.name))
    : allDirs;
  if (opts.onlyChanged && dirs.length === 0) return { ok: true, projects: 0, detail: 'Projects are up to date.', changed: [] };
  const facts: NewFact[] = [];
  fs.mkdirSync(brainProjects, { recursive: true });
  const stackCount = new Map<string, number>();
  const pages: Array<{ name: string; folderName: string; digest: ProjectDigest; last: string }> = [];
  // Projects not re-read this time still count for links between pages
  const known: Array<{ name: string; digest: ProjectDigest }> = allDirs
    .filter((d) => !dirs.includes(d))
    .map((d) => ({ name: titleOf(d.name), digest: readProjectFrontmatter(pageFile(d.name)) || {} }));
  let done = 0;
  for (const d of dirs) {
    const dir = path.join(folder, d.name);
    onProgress?.(done, dirs.length, d.name);
    const readme = README_NAMES.map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
    const docs = DOC_NAMES.map((n) => path.join(dir, n)).filter((p) => fs.existsSync(p));
    const manifests = MANIFESTS.map((n) => path.join(dir, n)).filter((p) => fs.existsSync(p));
    let pkgLine = '';
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')) as { description?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string> };
      pkgLine = [
        pkg.description,
        pkg.dependencies && `dependencies: ${Object.keys(pkg.dependencies).slice(0, 20).join(', ')}`,
        pkg.devDependencies && `devDependencies: ${Object.keys(pkg.devDependencies).slice(0, 12).join(', ')}`,
        pkg.scripts && `scripts: ${Object.keys(pkg.scripts).slice(0, 10).join(', ')}`,
      ]
        .filter(Boolean)
        .join('\n');
    } catch {
      // not a node project
    }
    const isGit = fs.existsSync(path.join(dir, '.git'));
    const log = isGit ? sh('git', ['log', '-15', '--date=short', '--pretty=format:%ad %s'], dir) : '';
    const last = log.split('\n')[0]?.slice(0, 10) || '';
    const material = [
      `Project folder: ${d.name}`,
      pkgLine,
      manifests.filter((m) => !m.endsWith('package.json')).map((m) => `${path.basename(m)}:\n${fs.readFileSync(m, 'utf-8').slice(0, 800)}`).join('\n\n'),
      `Folder tree:\n${tree(dir).join('\n')}`,
      log && `Recent commits (newest first):\n${log}`,
      readme && `README:\n${fs.readFileSync(readme, 'utf-8').slice(0, 4000)}`,
      ...docs.map((p) => `${path.basename(p)}:\n${fs.readFileSync(p, 'utf-8').slice(0, 1500)}`),
    ]
      .filter(Boolean)
      .join('\n\n');

    let digest: ProjectDigest = {};
    const raw = await quickLocalComplete(store.getState(), PROJECT_SYSTEM, material, 45000);
    try {
      const json = raw?.match(/\{[\s\S]*\}/)?.[0];
      if (json) digest = JSON.parse(json) as ProjectDigest;
    } catch {
      digest = {};
    }
    // The local model didn't answer (e.g. LM Studio is off): keep the page that is already there
    // instead of overwriting it with "status unknown", and leave the stamp so the next scan retries.
    const modelAnswered = Boolean(digest.summary);
    const existingPage = pageFile(d.name);
    if (!modelAnswered && fs.existsSync(existingPage)) {
      console.warn(`[brain] project scan of ${d.name} got no answer from the local model; kept the existing page`);
      known.push({ name: titleOf(d.name), digest: readProjectFrontmatter(existingPage) || {} });
      done += 1;
      continue;
    }
    if (!digest.summary) digest.summary = (pkgLine.split('\n')[0] || (readme ? fs.readFileSync(readme, 'utf-8').split('\n').find((l) => l.trim() && !l.startsWith('#')) : '') || 'Project folder').trim();
    const stack = (digest.stack || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 8);
    stack.forEach((t) => stackCount.set(t, (stackCount.get(t) || 0) + 1));
    // The product's name: rename the page (and its memory) if it was filed under the folder name
    const title = productNameFromReadme(readme ? fs.readFileSync(readme, 'utf-8').slice(0, 4000) : '', d.name);
    const before = titleOf(d.name);
    if (title !== before) {
      const oldFile = pageFile(d.name);
      const newFile = path.join(brainProjects, `${safeName(title)}.md`);
      try {
        if (fs.existsSync(oldFile) && oldFile !== newFile) {
          if (fs.existsSync(newFile)) fs.unlinkSync(oldFile);
          else fs.renameSync(oldFile, newFile);
        }
      } catch (err) {
        console.warn('[brain] could not rename project page:', (err as Error).message);
      }
      store.updateState((s2) => {
        const page = s2.memories.find((m) => m.source === 'wiki' && m.title.toLowerCase() === `project: ${before}`.toLowerCase());
        const clash = s2.memories.some((m) => m.source === 'wiki' && m.title.toLowerCase() === `project: ${title}`.toLowerCase());
        if (page && !clash) page.title = `Project: ${title}`;
      });
      titles[d.name] = title;
      appendLog(`ingest | projects | renamed "${before}" → "${title}"`);
    } else if (!titles[d.name]) {
      titles[d.name] = title;
    }
    pages.push({ name: title, folderName: d.name, digest: { ...digest, stack }, last });
    if (modelAnswered) stamps[d.name] = current.get(d.name) || '';

    done += 1;
  }

  // Wiki pages, linked to each other through shared technologies and topics
  const everyone = [...pages, ...known];
  for (const p of pages) {
    const relatedNames = everyone
      .filter((o) => o.name !== p.name && (o.digest.stack || []).some((t) => (p.digest.stack || []).includes(t)))
      .slice(0, 6)
      .map((o) => o.name);
    // One page per project, written to the vault; the memory Hollo recalls is read back from
    // that file. What you said about the project in chat is kept (from the file, or the memory).
    const memory = getStore().getState().memories.find((m) => m.source === 'wiki' && m.title.toLowerCase() === `project: ${p.name}`.toLowerCase());
    const { body } = writeProjectPage(
      path.join(brainProjects, `${safeName(p.name)}.md`),
      {
        name: p.name,
        folderName: p.folderName,
        folderPath: path.join(folder, p.folderName),
        summary: p.digest.summary || '',
        status: p.digest.status,
        last: p.last,
        stack: p.digest.stack,
        topics: p.digest.topics,
        highlights: p.digest.highlights,
        related: relatedNames,
        learned: new Date().toISOString().slice(0, 10),
      },
      memory?.content || null
    );
    upsertPage(`Project: ${p.name}`, 'projects', body);
  }
  // What the user builds with, across projects
  const favourite = [...stackCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (favourite.length && !opts.onlyChanged) {
    facts.push({ title: 'Favourite tech stack', content: `Builds most projects with ${favourite.map(([t, n]) => `${t} (${n})`).join(', ')}.`, category: 'work' });
  }
  facts.push({ title: 'Projects folder', content: `Keeps ${allDirs.length} projects in ${folder}: ${allDirs.map((d) => d.name).join(', ')}.`, category: 'projects' });
  onProgress?.(done, dirs.length, '');
  const res = await saveFacts(facts, 'projects');
  store.updateState((d) => {
    if (!opts.onlyChanged) d.brain.lastProjectsScan = Date.now();
    d.brain.projectStamps = stamps;
    d.brain.projectTitles = titles;
  });
  scheduleMarkdownSync();
  appendLog(`ingest | projects | ${pages.length} project pages refreshed${opts.onlyChanged ? ` (changed: ${pages.map((p) => p.name).join(', ')})` : ''}`);
  return {
    ok: true,
    projects: dirs.length,
    changed: pages.map((p) => p.name),
    detail: opts.onlyChanged
      ? `Read ${pages.length} new or changed project${pages.length === 1 ? '' : 's'}: ${pages.map((p) => p.name).join(', ')}.`
      : `Learned ${dirs.length} projects — one wiki page each (Brain → Notes, and your brain folder → Projects).`,
  };
}

/**
 * Call around any in-app change to memories (Memory page, saved facts): project pages are written
 * to (or archived from) the vault in the same step, so the next sync from the vault can't undo it.
 */
export function withProjectPagesMirrored<T>(change: () => T): T {
  // The store changes memories in place: copy the fields that matter before the change
  const before = getStore().getState().memories.map(({ id, title, content, source }) => ({ id, title, content, source }));
  const out = change();
  const root = getStore().getState().brain.folder;
  try {
    const touched = mirrorProjectMemories(before, getStore().getState().memories, (name) => path.join(root, 'Projects', `${safeName(name)}.md`), path.join(root, 'Archive', 'Projects'));
    if (touched.length) appendLog(`edit | project pages from the app: ${touched.map((f) => path.basename(f)).join(', ')}`);
  } catch (err) {
    console.warn('[brain] could not mirror a project page to the vault:', (err as Error).message);
  }
  return out;
}

/** A project page's file in the vault (`Project: <name>` → Projects/<name>.md). */
function projectPageFile(title: string): string {
  return path.join(getStore().getState().brain.folder, 'Projects', `${safeName(title.replace(/^Project:\s*/i, ''))}.md`);
}

/** The wiki page behind a note: a project's page, or the note's own page in Notes/. */
export function readWikiPage(title: string): { file: string; text: string } | null {
  const root = getStore().getState().brain.folder;
  const project = title.match(/^Project:\s*(.+)$/i)?.[1];
  const candidates = [
    project && path.join(root, 'Projects', `${safeName(project)}.md`),
    path.join(root, 'Notes', `${safeName(title)}.md`),
  ].filter(Boolean) as string[];
  for (const file of candidates) {
    try {
      const text = fs.readFileSync(file, 'utf-8').replace(/^---[\s\S]*?---\n/, '');
      return { file, text };
    } catch {
      // try the next one
    }
  }
  return null;
}

// ---------- Markdown mirror ----------

let syncTimer: NodeJS.Timeout | null = null;
export function scheduleMarkdownSync(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    // Keep the whole wiki (notes, topics, hub) in sync — writeWiki also writes "About me.md"
    void writeWiki().catch((err) => console.error('[Hollo brain] markdown sync failed', err));
  }, 2500);
}

export function writeMarkdown(): string {
  const state = getStore().getState();
  const folder = state.brain.folder;
  fs.mkdirSync(folder, { recursive: true });
  const readme = path.join(folder, 'README.md');
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(
      readme,
      '# Hollo Brain\n\nWhat Hollo knows about you, kept as plain Markdown so you can read, edit, back up or open it in Obsidian.\n\n- `About me.md` — everything Hollo has learned, by topic (regenerated by Hollo).\n- `Projects/` — one page per project from your projects folder. These pages are the source: edit them here and Hollo remembers the change.\n- `Notes/`, `Topics/` — kept by Hollo, one file per memory. A note whose memory is gone moves to `Archive/`.\n\nEdit other memories inside Hollo (Memory page) — changes here in `About me.md` are overwritten on the next sync.\n'
    );
  }
  const groups = CATEGORIES.map((c) => ({ c, items: state.memories.filter((m) => (m.category || 'other') === c) })).filter((g) => g.items.length > 0);
  const lines = [
    `# About ${userNameOf(state) || 'me'}`,
    '',
    `_Updated ${new Date().toLocaleString('en-GB')} by Hollo · ${state.memories.length} memories_`,
    '',
  ];
  const pr = state.profile || ({} as typeof state.profile);
  const profileLines = [
    pr.role && `- Works as: ${pr.role}${pr.workplace ? ` at ${pr.workplace}` : ''}`,
    !pr.role && pr.workplace && `- Works at: ${pr.workplace}`,
    pr.city && `- City: ${pr.city}`,
    pr.household && `- Household: ${pr.household}`,
    pr.languages && `- Languages: ${pr.languages}`,
    pr.birthday && `- Birthday: ${pr.birthday}`,
    (pr.wakeTime || pr.sleepTime) && `- Day: up ${pr.wakeTime || '?'}, sleeps ${pr.sleepTime || '?'}`,
    pr.teams?.length && `- Follows teams: ${pr.teams.map((t) => t.name).join(', ')}`,
    pr.stocks?.length && `- Follows stocks: ${pr.stocks.join(', ')}`,
    pr.interests && `- Interests: ${pr.interests}`,
    pr.about && `- In his words: ${pr.about.replace(/\n+/g, ' ')}`,
  ].filter(Boolean) as string[];
  if (profileLines.length) lines.push('## Profile', '', ...profileLines, '');
  for (const g of groups) {
    lines.push(`## ${CATEGORY_LABEL[g.c]}`, '');
    for (const m of g.items) lines.push(`- **${m.title}** — ${m.content.replace(/\n+/g, ' ')}${m.pinned ? ' 📌' : ''} _(${m.source || 'manual'})_`);
    lines.push('');
  }
  const file = path.join(folder, 'About me.md');
  fs.writeFileSync(file, lines.join('\n'));
  return file;
}

export { CATEGORY_LABEL };

// ======================================================================================
// Graph, portrait, wiki and daily tending — the brain grows a little every day
// ======================================================================================

/** Memory ↔ memory links by meaning (embedding similarity), top neighbours per note. */
async function relatedPairs(state: HolloAppState, perNode = 2, threshold = 0.68): Promise<Array<{ a: string; b: string; s: number }>> {
  if (!(await ensureEmbeddings(state).catch(() => false))) return [];
  const idx = loadIndex();
  const items = state.memories.filter((m) => idx[m.id]);
  const pairs = new Map<string, { a: string; b: string; s: number }>();
  for (const m of items) {
    const scored = items
      .filter((o) => o.id !== m.id)
      .map((o) => ({ o, s: cosine(idx[m.id].v, idx[o.id].v) }))
      .filter((x) => x.s >= threshold)
      .sort((x, y) => y.s - x.s)
      .slice(0, perNode);
    for (const { o, s } of scored) {
      const key = [m.id, o.id].sort().join('|');
      if (!pairs.has(key)) pairs.set(key, { a: m.id, b: o.id, s });
    }
  }
  return Array.from(pairs.values());
}

export async function buildBrainGraph(): Promise<import('../types').BrainGraph> {
  const state = getStore().getState();
  const nodes: import('../types').BrainGraph['nodes'] = [{ id: 'me', label: userNameOf(state) || 'Me', type: 'me' }];
  const links: import('../types').BrainGraph['links'] = [];

  // Projects own their features: "shop: Nightly price sync" hangs off "Project: shop", not off the hub
  const projectByName = new Map<string, MemoryItem>();
  for (const m of state.memories) {
    const name = m.title.match(/^Project:\s*(.+)$/i)?.[1];
    if (name) projectByName.set(name.trim().toLowerCase(), m);
  }
  const parentOf = new Map<string, string>();
  for (const m of state.memories) {
    if (/^Project:/i.test(m.title)) continue;
    const prefix = m.title.match(/^([^:]{2,60}):\s/)?.[1]?.trim().toLowerCase();
    const parent = prefix ? projectByName.get(prefix) : undefined;
    if (parent) parentOf.set(m.id, parent.id);
  }

  const counts = new Map<string, number>();
  for (const m of state.memories) if (!parentOf.has(m.id)) counts.set(m.category || 'other', (counts.get(m.category || 'other') || 0) + 1);
  for (const c of CATEGORIES) {
    const n = counts.get(c) || 0;
    if (!n) continue;
    nodes.push({ id: `cat:${c}`, label: `${CATEGORY_LABEL[c]} · ${n}`, type: 'category', category: c });
    links.push({ source: 'me', target: `cat:${c}`, kind: 'category' });
  }
  for (const m of state.memories) {
    const c = m.category || 'other';
    nodes.push({ id: m.id, label: m.title, type: 'memory', category: c, content: m.content, source: m.source, pinned: m.pinned, createdAt: m.createdAt });
    const parent = parentOf.get(m.id);
    links.push(parent ? { source: parent, target: m.id, kind: 'part' } : { source: `cat:${c}`, target: m.id, kind: 'category' });
    // A page's "## Status / Stack / Highlights" sections are no longer nodes of their own: they
    // filled the graph with dozens of identical "Status" dots. The section text is in the page.
  }

  // Project ↔ project: one mentions the other (an app ↔ its backend), or they share most of their stack
  const projects = [...projectByName.entries()].map(([name, m]) => {
    // the page's own "Related projects" / folder lines are ours, not the project's — leave them out
    const page = (readWikiPage(m.title)?.text || '')
      .split('\n')
      .filter((l) => !/^\*\*Related projects:|^- Folder:|^- Learned:|^# /.test(l))
      .join('\n');
    const stackSection = m.content.match(/## Stack\n((?:- .+\n?)+)/)?.[1];
    const stack = (stackSection ? stackSection.split('\n').map((l) => l.replace(/^- /, '')) : (m.content.match(/Stack:\s*([^.]+)\./)?.[1] || '').split(','))
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    // and what the project's own README / agent docs say (e.g. an app's README names its backend)
    const dir = path.join(state.brain.projectsFolder || '', m.title.replace(/^Project:\s*/i, ''));
    const own = [...README_NAMES, ...DOC_NAMES]
      .map((n) => path.join(dir, n))
      .filter((p) => fs.existsSync(p))
      .slice(0, 3)
      .map((p) => fs.readFileSync(p, 'utf-8').slice(0, 8000))
      .join('\n');
    const body = m.content.split('\n').filter((l) => !/^\*\*Related projects:/.test(l)).join('\n');
    return { name, m, text: `${body}\n${page}\n${own}`.toLowerCase(), stack };
  });
  const seen = new Set<string>();
  const add = (a: string, b: string, strength: number) => {
    const key = [a, b].sort().join('|');
    if (a === b || seen.has(key)) return;
    seen.add(key);
    links.push({ source: a, target: b, kind: 'related', strength });
  };
  for (const a of projects) {
    for (const b of projects) {
      if (a === b) continue;
      const short = b.name.replace(/[^a-z0-9]+/g, '');
      if (short.length >= 4 && (a.text.includes(b.name) || a.text.replace(/[^a-z0-9]+/g, '').includes(short))) add(a.m.id, b.m.id, 0.95);
      // same family of names: rift-arena / rift-brawlers, slice-quest / slice-quest-site
      const fam = (n: string) => n.split(/[-_. ]/)[0];
      if (fam(a.name).length >= 4 && fam(a.name) === fam(b.name)) add(a.m.id, b.m.id, 0.85);
      const shared = a.stack.filter((t) => b.stack.includes(t)).length;
      const jaccard = shared / Math.max(1, new Set([...a.stack, ...b.stack]).size);
      if (shared >= 2 && jaccard >= 0.34) add(a.m.id, b.m.id, 0.5 + jaccard * 0.4);
    }
  }
  // People & things: an entity is a small node joined to every page that mentions it
  const mentioned = entityMentions(entitiesOf(state), state.memories.map((m) => ({ id: m.id, title: m.title, content: m.content })));
  for (const e of entitiesOf(state)) {
    const hits = mentioned.get(e.name);
    // one mention says little: only entities that connect two or more pages become nodes
    if (!hits || hits.length < 2) continue;
    const id = `ent:${e.name}`;
    nodes.push({ id, label: e.name, type: 'entity', content: [e.about, `Mentioned in ${hits.length} pages: ${hits.map((h) => h.page.title).join(', ')}`].filter(Boolean).join('\n\n'), source: 'entity' });
    for (const h of hits) links.push({ source: id, target: h.page.id, kind: 'related', strength: 0.6 });
  }
  // Meaning: notes that say similar things (embeddings)
  for (const p of await relatedPairs(state)) {
    if (parentOf.get(p.a) === p.b || parentOf.get(p.b) === p.a) continue;
    add(p.a, p.b, Math.round(p.s * 100) / 100);
  }
  return { nodes, links };
}

const portraitSystem = (state: HolloAppState) => [
  `You are ${assistantNameOf(state)}, a personal assistant, writing your private understanding of the user from what you know.`,
  'Reply with ONLY JSON: {"portrait":"...","gaps":["...","...","..."]}.',
  '"portrait": 4–6 warm, specific sentences in second person ("You…") about who they are, what they care about, their days and goals. Only use facts given — never invent.',
  '"gaps": 3 short questions you would most like to ask to understand them better (things not covered yet).',
].join('\n');

export async function generatePortrait(): Promise<{ text: string; gaps: string[]; at: number } | null> {
  const store = getStore();
  const state = store.getState();
  const p = state.profile || ({} as HolloAppState['profile']);
  const facts = [
    userNameOf(state) && `Name: ${userNameOf(state)}`,
    p.city && `City: ${p.city}`,
    p.role && `Role: ${p.role}${p.workplace ? ` at ${p.workplace}` : ''}`,
    p.household && `Household: ${p.household}`,
    p.languages && `Languages: ${p.languages}`,
    p.teams?.length && `Follows: ${p.teams.map((t) => t.name).join(', ')}`,
    p.interests && `Interests: ${p.interests}`,
    p.wakeTime && `Usually up at ${p.wakeTime}${p.sleepTime ? `, sleeps around ${p.sleepTime}` : ''}`,
    p.about && `In their words: ${p.about}`,
    ...state.memories.slice(0, 60).map((m) => `${m.title}: ${m.content}`),
  ].filter(Boolean);
  const raw = await brainComplete(state, portraitSystem(state), facts.join('\n'), 40000);
  if (!raw) {
    noteBrainStep('portrait', false, "The local model didn't answer, so the portrait wasn't refreshed.");
    return null;
  }
  try {
    const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || '{}') as { portrait?: string; gaps?: string[] };
    if (!parsed.portrait) {
      noteBrainStep('portrait', false, "The model's reply had no portrait in it; it will try again tomorrow.");
      return null;
    }
    noteBrainStep('portrait', true, 'Refreshed');
    const portrait = { text: parsed.portrait.trim(), gaps: (parsed.gaps || []).slice(0, 4), at: Date.now() };
    store.updateState((d) => {
      d.profile = { ...d.profile, portrait };
    });
    return portrait;
  } catch {
    noteBrainStep('portrait', false, "The model's reply wasn't usable; it will try again tomorrow.");
    return null;
  }
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';

/**
 * Project pages edited in the vault (by you in Obsidian, or by a scan) are what Hollo remembers:
 * each `Projects/*.md` page with `type: project` updates its memory when the two differ.
 */
function projectMemoriesFromVault(root: string): void {
  const memories = getStore().getState().memories;
  for (const page of readProjectPages(path.join(root, 'Projects'))) {
    const memory = memories.find((m) => m.source === 'wiki' && m.title.toLowerCase() === page.title.toLowerCase());
    // Never lose what you told Hollo: facts only the memory had go into the file first
    const missing = memory ? missingChatFacts(page.body, memory.content) : [];
    const body = missing.length ? addChatFactsToProjectFile(page.file, missing) ?? page.body : page.body;
    upsertPage(page.title, 'projects', body.slice(0, 8000));
  }
}

/**
 * Write the brain as an interlinked wiki (Obsidian-compatible): one note per memory, a page per
 * topic and a hub "About me". Hollo owns `Notes/` and `Topics/`: only files whose content changed
 * are written, and the file of a memory that is gone moves to `Archive/` (never deleted).
 */
export async function writeWiki(): Promise<void> {
  const root = getStore().getState().brain.folder;
  projectMemoriesFromVault(root);
  const state = getStore().getState();
  const wantedNotes = new Map<string, string>();
  const wantedTopics = new Map<string, string>();
  const pairs = await relatedPairs(state).catch(() => []);
  const byId = new Map(state.memories.map((m) => [m.id, m]));
  const names = noteNamesOf(state.memories);
  const { byId: targets, byOldName } = linkTargets(state.memories, safeName, names);
  const linkTo = (m: MemoryItem) => wikiLink(targets.get(m.id) || safeName(m.title), m.title);
  for (const m of state.memories) {
    if (m.source === 'wiki' && m.category === 'projects' && /^Project:/i.test(m.title)) continue; // lives in Projects/
    const topic = CATEGORY_LABEL[m.category || 'other'];
    const related = pairs
      .filter((p) => p.a === m.id || p.b === m.id)
      .map((p) => byId.get(p.a === m.id ? p.b : p.a))
      .filter((x): x is MemoryItem => Boolean(x));
    const body = [
      '---',
      `topic: "${topic}"`,
      `source: ${m.source || 'manual'}`,
      `created: ${new Date(m.createdAt).toISOString().slice(0, 10)}`,
      m.pinned ? 'pinned: true' : null,
      '---',
      '',
      `# ${m.title}`,
      '',
      m.content,
      '',
      `Topic: [[${topic}]] · [[About me]]`,
      related.length ? `\nRelated: ${related.map(linkTo).join(' · ')}` : null,
      '',
    ]
      .filter((l) => l !== null)
      .join('\n');
    wantedNotes.set(`${names.get(m.id)}.md`, body);
  }
  for (const c of CATEGORIES) {
    const items = state.memories.filter((m) => (m.category || 'other') === c);
    if (items.length === 0) continue;
    wantedTopics.set(
      `${CATEGORY_LABEL[c]}.md`,
      [`# ${CATEGORY_LABEL[c]}`, '', `Part of [[About me]].`, '', ...items.map((m) => `- ${linkTo(m)} — ${m.content.replace(/\n+/g, ' ').slice(0, 140)}`), ''].join('\n')
    );
  }
  // People & things: a page per entity, linking back to every page that mentions it
  const pagesForEntities: PageLike[] = state.memories.map((m) => ({ id: m.id, title: m.title, content: m.content }));
  const mentions = entityMentions(entitiesOf(state), pagesForEntities);
  const entities = entitiesOf(state).filter((e) => mentions.has(e.name));
  const entityTarget = (e: WikiEntity) => `Entities/${safeName(e.name)}`;
  const wantedEntities = new Map<string, string>();
  for (const e of entities) {
    wantedEntities.set(`${safeName(e.name)}.md`, entityPage(e, mentions.get(e.name) || [], (p) => linkTo(byId.get(p.id) as MemoryItem)));
  }
  // Each note lists the entities it mentions, so the links go both ways
  for (const e of entities) {
    for (const { page } of mentions.get(e.name) || []) {
      const file = `${names.get(page.id)}.md`;
      const body = wantedNotes.get(file);
      if (!body) continue;
      const link = wikiLink(entityTarget(e), e.name);
      wantedNotes.set(file, /\nMentions: /.test(body) ? body.replace(/(\nMentions: [^\n]*)/, `$1 · ${link}`) : `${body.trimEnd()}\nMentions: ${link}\n`);
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const entitySync = syncOwnedFolder(path.join(root, 'Entities'), path.join(root, 'Archive', 'Entities'), wantedEntities, today);
  if (entitySync.archive.length) appendLog(`sync | archived ${entitySync.archive.length} entity page(s): no longer mentioned, or they have a page of their own`);
  const entityPages = entities.map((e) => ({ name: e.name, kind: e.kind, about: e.about, pages: (mentions.get(e.name) || []).map((h) => h.page.title) }));
  if (JSON.stringify(entityPages) !== JSON.stringify(state.brain.entityPages || [])) {
    getStore().updateState((d) => {
      d.brain.entityPages = entityPages;
    });
  }
  if (entities.length) {
    fs.writeFileSync(
      path.join(root, 'People & things.md'),
      entityHub(entities.map((e) => ({ ...e, count: mentions.get(e.name)?.length || 0 })), (e) => wikiLink(entityTarget(e), e.name))
    );
  }
  const schemaFile = path.join(root, 'SCHEMA.md');
  if (!fs.existsSync(schemaFile) || fs.readFileSync(schemaFile, 'utf-8') !== BRAIN_SCHEMA) fs.writeFileSync(schemaFile, BRAIN_SCHEMA);
  const notes = syncOwnedFolder(path.join(root, 'Notes'), path.join(root, 'Archive', 'Notes'), wantedNotes, today);
  const topicsSync = syncOwnedFolder(path.join(root, 'Topics'), path.join(root, 'Archive', 'Topics'), wantedTopics, today);
  const archived = notes.archive.length + topicsSync.archive.length;
  if (archived) appendLog(`sync | archived ${archived} page(s) of forgotten memories: ${[...notes.archive, ...topicsSync.archive].join(', ')}`);
  // index.md: the catalog the wiki starts from (every page with a one-line summary, by topic)
  const firstLine = (t: string) => (t.split('\n').find((l) => l.trim() && !l.startsWith('#')) || '').replace(/^[-*]\s*/, '').slice(0, 140);
  const indexLines = ['# Index', '', 'Every page in Hollo’s brain, by topic. Updated automatically.', ''];
  for (const c of CATEGORIES) {
    const items = state.memories.filter((m) => (m.category || 'other') === c);
    if (!items.length) continue;
    indexLines.push(`## ${CATEGORY_LABEL[c]}`, '');
    for (const m of items) {
      indexLines.push(`- ${linkTo(m)} — ${firstLine(m.content)}`);
    }
    indexLines.push('');
  }
  if (entities.length) {
    indexLines.push('## People & things', '');
    for (const e of entities) indexLines.push(`- ${wikiLink(entityTarget(e), e.name)} — ${e.about || e.kind} (${mentions.get(e.name)?.length || 0} pages)`);
    indexLines.push('');
  }
  fs.writeFileSync(path.join(root, 'index.md'), indexLines.join('\n'));

  // Hub page
  writeMarkdown();
  const hub = path.join(root, 'About me.md');
  const portrait = state.profile?.portrait?.text;
  const topics = CATEGORIES.filter((c) => state.memories.some((m) => (m.category || 'other') === c)).map((c) => `[[${CATEGORY_LABEL[c]}]]`);
  if (entities.length) topics.push('[[People & things]]');
  const existing = fs.readFileSync(hub, 'utf-8');
  fs.writeFileSync(hub, existing.replace(/\n/, `\n\n${portrait ? `> ${portrait}\n\n` : ''}Topics: ${topics.join(' · ')}\n`));
  // Journal notes from before a project was renamed to its product name still find its page
  for (const [folder, title] of Object.entries(state.brain.projectTitles || {})) {
    const target = byOldName.get(safeName(title).toLowerCase());
    if (target) byOldName.set(safeName(`Project: ${folder}`).toLowerCase(), target);
  }
  repairVaultLinks(root, byOldName);
}

let lastBrokenLinks = -1;

/** File names in Notes/ for every memory (titles made safe, duplicates numbered). */
function noteNamesOf(memories: MemoryItem[]): Map<string, string> {
  const names = new Map<string, string>();
  const seen = new Set<string>();
  for (const m of memories) {
    let n = safeName(m.title);
    let i = 2;
    while (seen.has(n.toLowerCase())) n = `${safeName(m.title)} ${i++}`;
    seen.add(n.toLowerCase());
    names.set(m.id, n);
  }
  return names;
}

/** Every page in the vault, as paths relative to it (Archive/ and dot-folders left out). */
function vaultPages(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!(rel === '' && e.name === 'Archive')) walk(path.join(dir, e.name), r);
      } else if (e.name.endsWith('.md')) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

/**
 * Journal notes written before links were fixed point at "Project- X" and other pages that never
 * existed: they're pointed at the real page, or become plain text when the fact now lives inside
 * a page. Other files are never changed here; links nobody can place are counted in log.md.
 */
function repairVaultLinks(root: string, byOldName: Map<string, string>): void {
  const pages = vaultPages(root);
  const exists = pageExists(pages);
  let fixed = 0;
  let broken = 0;
  for (const rel of pages) {
    const file = path.join(root, rel);
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    const r = repairLinks(text, exists, byOldName, rel.startsWith('Journal/'));
    if (rel.startsWith('Journal/') && r.fixed > 0) {
      // The note as it was is kept once in Archive/, in case a link was better left alone
      const keep = path.join(root, 'Archive', rel);
      if (!fs.existsSync(keep)) {
        fs.mkdirSync(path.dirname(keep), { recursive: true });
        fs.copyFileSync(file, keep);
      }
      fs.writeFileSync(file, r.text);
      fixed += r.fixed;
      broken += r.broken;
    } else {
      broken += repairLinks(text, exists, new Map()).broken;
    }
  }
  if (!fixed && broken === lastBrokenLinks) return;
  lastBrokenLinks = broken;
  if (fixed || broken) appendLog(`links | ${fixed ? `fixed ${fixed} link${fixed === 1 ? '' : 's'} in Journal/` : 'nothing to fix'}${broken ? ` · ${broken} still point nowhere` : ''}`);
}

/**
 * Daily tending: refresh links, rewrite the wiki, write a journal note about what was learned,
 * and refresh Hollo's portrait of the user.
 */
/** Names that already have a page of their own (projects by folder and product name), plus you and Hollo. */
function ownPageNames(state: HolloAppState): string[] {
  return [
    ...state.memories.map((m) => m.title),
    ...state.memories.filter((m) => /^Project:/i.test(m.title)).map((m) => leadingName(m.content) || ''),
    ...Object.keys(state.brain.projectTitles || {}),
    ...Object.values(state.brain.projectTitles || {}),
    userNameOf(state) || '',
    (userNameOf(state) || '').split(/\s+/)[0],
    assistantNameOf(state),
    'Hollo',
  ];
}

/** The entities worth a page now: not one of your own pages. */
const entitiesOf = (state: HolloAppState) => withoutOwnPages(state.brain.entities || [], ownPageNames(state));

/**
 * Name the people, places and things the pages talk about (local model first; a cloud model only
 * when local isn't running and you allow cloud). Kept in state; the pages that mention each are
 * found on every sync without a model. A failed pass keeps the entities from last time.
 */
export async function discoverEntities(): Promise<number> {
  const state = getStore().getState();
  const pages = state.memories.map((m) => `## ${m.title}\n${m.content.slice(0, 900)}`);
  const chunks: string[] = [];
  let buf = '';
  for (const p of pages) {
    if (buf && buf.length + p.length > 4000) {
      chunks.push(buf);
      buf = '';
    }
    buf += `${p}\n\n`;
  }
  if (buf) chunks.push(buf);
  let found: WikiEntity[] = [];
  let answered = 0;
  for (const chunk of chunks.slice(0, 8)) {
    const raw = await quickLocalComplete(getStore().getState(), ENTITY_SYSTEM, chunk, 120000).catch(() => null);
    if (raw) answered += 1;
    found = mergeEntities(found, parseEntities(raw));
  }
  // Nothing named (no model answered, or it was unloaded halfway): keep last time's, try again later
  if (!answered || found.length === 0) {
    noteBrainStep('entities', false, answered ? 'The local model named nothing: people & things were not updated' : 'No local model answered: people & things were not updated');
    return 0;
  }
  const merged = withoutOwnPages(mergeEntities(state.brain.entities || [], found), ownPageNames(state));
  getStore().updateState((d) => {
    d.brain.entities = merged;
    d.brain.entitiesAt = Date.now();
  });
  noteBrainStep('entities', true, `${merged.length} people & things`);
  appendLog(`entities | ${found.length} named this pass, ${merged.length} in all`);
  return merged.length;
}

export async function tendBrain(): Promise<import('../types').BrainJournalEntry> {
  const store = getStore();
  const state = store.getState();
  const since = state.brain.lastTendedAt || 0;
  // Ingest first: today's conversations, and the projects folder once a week
  await digestConversations(since || Date.now() - 86400000).catch((err) => console.error('[Hollo brain] digest', err));
  // New or changed projects every time; a full re-read once a week
  const fullScan = !state.brain.lastProjectsScan || Date.now() - state.brain.lastProjectsScan > 7 * 86400000;
  await scanProjects(undefined, { onlyChanged: !fullScan }).catch((err) => console.error('[Hollo brain] projects', err));
  await lintPages(since).catch((err) => console.error('[Hollo brain] lint', err));
  const fresh = store.getState().memories.filter((m) => (m.updatedAt || m.createdAt) > since);
  const pairs = await relatedPairs(state).catch(() => []);
  await generatePortrait().catch(() => null);
  await discoverEntities().catch((err) => console.error('[Hollo brain] entities', err));
  await writeWiki().catch((err) => console.error('[Hollo brain] wiki', err));
  const date = new Date().toISOString().slice(0, 10);
  let summary = fresh.length === 0 ? 'Nothing new today — the brain is up to date.' : `Learned ${fresh.length} new thing${fresh.length === 1 ? '' : 's'}: ${fresh.slice(0, 6).map((m) => m.title).join(', ')}.`;
  if (fresh.length > 0) {
    const s = await quickLocalComplete(
      store.getState(),
      'Write one or two warm sentences, in second person, summarizing what the assistant learned about the user today. Plain text.',
      fresh.map((m) => `${m.title}: ${m.content}`).join('\n'),
      20000
    );
    if (s) summary = s.trim();
  }
  const entry = { date, learned: fresh.length, linked: pairs.length, summary };
  const journalTargets = linkTargets(store.getState().memories, safeName, noteNamesOf(store.getState().memories)).byId;
  const journalDir = path.join(store.getState().brain.folder, 'Journal');
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(
    path.join(journalDir, `${date}.md`),
    [`# ${date}`, '', summary, '', fresh.length ? '## Learned' : '', ...fresh.map((m) => `- ${wikiLink(journalTargets.get(m.id) || safeName(m.title), m.title)} — ${m.content}`), '', `${pairs.length} connections between notes · [[About me]]`, ''].join('\n')
  );
  store.updateState((d) => {
    d.brain.lastTendedAt = Date.now();
    d.brain.journal = [entry, ...(d.brain.journal || []).filter((j) => j.date !== date)].slice(0, 60);
  });
  return entry;
}

let gardener: NodeJS.Timeout | null = null;
/** Tend the brain once a day (after the chosen hour, or on first launch that day). */
export function startBrainGardener(
  onTended: (entry: import('../types').BrainJournalEntry) => void,
  /** The brain changed in the background (project scan): refresh the windows */
  onChanged: () => void = () => undefined,
): void {
  if (gardener) return;
  const check = async () => {
    const st = getStore().getState();
    const last = st.brain.lastTendedAt ? new Date(st.brain.lastTendedAt).toISOString().slice(0, 10) : '';
    const today = new Date().toISOString().slice(0, 10);
    if (last === today || new Date().getHours() < (st.brain.tendHour ?? 4)) return;
    try {
      onTended(await tendBrain());
    } catch (err) {
      console.error('[Hollo brain] tending failed', err);
    }
  };
  gardener = setInterval(() => void check(), 30 * 60_000);
  // New or changed projects show up in the brain within a few hours, not next week
  setInterval(() => {
    const st = getStore().getState();
    if (st.brain.projectsFolder && st.brain.lastProjectsScan) {
      void scanProjects(undefined, { onlyChanged: true })
        .then((res) => { if (res.projects > 0) onChanged(); })
        .catch((err) => console.error('[Hollo brain] projects', err));
    }
  }, 3 * 3600_000);
  setTimeout(() => void check(), 90_000); // shortly after launch
  // A brand-new brain learns the projects folder right away instead of waiting for the weekly pass
  setTimeout(() => {
    const st = getStore().getState();
    void (async () => {
      try {
        // The old one-note-per-fact brain becomes wiki pages (once; old notes archived)
        const reorganized = (st.brain.pagesVersion || 0) < 1;
        if (reorganized) await consolidateBrain();
        // Everything said to Hollo so far — once
        if (!st.brain.historyDigestedAt) {
          await digestConversations(0);
          getStore().updateState((d) => {
            d.brain.historyDigestedAt = Date.now();
          });
        }
        if ((reorganized || !st.brain.lastProjectsScan) && st.brain.projectsFolder && fs.existsSync(st.brain.projectsFolder)) await scanProjects();
        // People & things pages, the first time (then daily with the tending)
        if (!getStore().getState().brain.entitiesAt) {
          if ((await discoverEntities().catch(() => 0)) > 0) {
            await writeWiki().catch(() => undefined);
            onChanged();
          }
        }
        if (!st.brain.historyDigestedAt || !st.brain.lastProjectsScan || (st.brain.pagesVersion || 0) < 1) {
          await writeWiki().catch(() => undefined);
          onTended({ date: new Date().toISOString().slice(0, 10), learned: 0, linked: 0, summary: 'Learned your projects and history.' });
        }
      } catch (err) {
        console.error('[Hollo brain] first learning pass', err);
      }
    })();
  }, 120_000);
}

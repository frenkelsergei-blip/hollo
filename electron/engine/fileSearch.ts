/**
 * Finding your own files from chat: "find the rental contract", "the PDF from the bank last week",
 * "my screenshot of the boarding pass". Part of Hollo (core), on every computer.
 *
 * - Mac: Spotlight (mdfind), which already indexes file names AND the text inside PDFs, Word,
 *   Pages, Excel… and knows which pictures are screenshots.
 * - Windows: Windows Search (the SystemIndex, the same index as the Start menu search), through
 *   PowerShell. When the index is off or fails, a quick walk of the home folder by name.
 * - Anything else: the walk.
 *
 * Only your home folder is searched, never system folders, app data, hidden folders or code
 * dependencies. Results are paths; reading a file's text is a separate step (readFileText) that a
 * local model answers from, like files attached to the chat.
 *
 * The query builders and filters are pure, so they are tested (scripts/test-file-search.cjs).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { psEscape } from './powershell';

const execFileAsync = promisify(execFile);

export type FileKindFilter = 'any' | 'pdf' | 'document' | 'spreadsheet' | 'presentation' | 'image' | 'screenshot' | 'video' | 'audio' | 'archive';

export const KIND_EXTS: Record<Exclude<FileKindFilter, 'any' | 'screenshot'>, string[]> = {
  pdf: ['pdf'],
  document: ['pdf', 'doc', 'docx', 'pages', 'rtf', 'txt', 'md', 'odt'],
  spreadsheet: ['xls', 'xlsx', 'xlsm', 'csv', 'numbers', 'ods'],
  presentation: ['ppt', 'pptx', 'key', 'odp'],
  image: ['jpg', 'jpeg', 'png', 'heic', 'gif', 'webp', 'tif', 'tiff', 'bmp'],
  video: ['mp4', 'mov', 'm4v', 'avi', 'mkv'],
  audio: ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz'],
};

/** Words a model or a person may use for a kind, in English and Hebrew */
const KIND_WORDS: Array<[RegExp, FileKindFilter]> = [
  [/^(screenshots?|screen ?shots?|צילומי? מסך)$/i, 'screenshot'],
  [/^(pdfs?)$/i, 'pdf'],
  [/^(docs?|documents?|word|מסמכים?|קבצי וורד)$/i, 'document'],
  [/^(sheets?|spreadsheets?|excel|xlsx?|csv|טבלאות?|אקסל)$/i, 'spreadsheet'],
  [/^(presentations?|slides?|decks?|powerpoint|keynote|מצגות?)$/i, 'presentation'],
  [/^(images?|photos?|pictures?|pics?|תמונות?)$/i, 'image'],
  [/^(videos?|movies?|סרטונים?|וידאו)$/i, 'video'],
  [/^(audio|music|sound|recordings?|הקלטות?|שמע)$/i, 'audio'],
  [/^(archives?|zips?|ארכיון)$/i, 'archive'],
];

export function readKind(v: unknown): FileKindFilter {
  const s = String(v ?? '').trim();
  if (!s || /^(any|all|everything|הכל)$/i.test(s)) return 'any';
  if ((Object.keys(KIND_EXTS) as string[]).includes(s.toLowerCase()) || s.toLowerCase() === 'screenshot') return s.toLowerCase() as FileKindFilter;
  for (const [re, kind] of KIND_WORDS) if (re.test(s)) return kind;
  return 'any';
}

export interface FileQuery {
  /** Words of the name or of the text inside; may be empty when kind or days narrow it */
  query: string;
  kind: FileKindFilter;
  /** Only files changed in the last N days */
  days?: number;
  limit: number;
}

export interface FoundFile {
  path: string;
  name: string;
  folder: string;
  /** ms since epoch */
  modified: number;
  size: number;
  /** How it matched: by its name or by words inside it */
  match: 'name' | 'content';
}

export function readFileQuery(params: Record<string, unknown>): FileQuery | { error: string } {
  const query = String(params.query ?? '').replace(/["'`*%\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const kind = readKind(params.kind ?? params.type);
  const daysRaw = Number(params.days);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(Math.round(daysRaw), 3650) : undefined;
  const limitRaw = Number(params.limit);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.round(limitRaw), 30) : 12;
  if (query.length < 2 && kind === 'any' && !days) return { error: 'What should I look for? A word from the file name or from inside it.' };
  return { query, kind, days, limit };
}

/** Up to 5 words, longest first matter most; single letters are dropped */
export function queryWords(query: string): string[] {
  return query.split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2).slice(0, 5);
}

// ---------- Mac: Spotlight ----------

const mdq = (s: string) => s.replace(/["\\]/g, '');

/** A Spotlight query: every word in the name or in the text, plus kind and date filters. */
export function spotlightQuery(q: FileQuery): string {
  const parts: string[] = [];
  for (const w of queryWords(q.query)) {
    const word = mdq(w);
    parts.push(`(kMDItemFSName == "*${word}*"cd || kMDItemTextContent == "${word}*"cdw)`);
  }
  if (q.kind === 'screenshot') parts.push('kMDItemIsScreenCapture == 1');
  else if (q.kind !== 'any') parts.push(`(${KIND_EXTS[q.kind].map((e) => `kMDItemFSName == "*.${e}"c`).join(' || ')})`);
  if (q.days) parts.push(`kMDItemFSContentChangeDate >= $time.today(-${q.days})`);
  return parts.join(' && ');
}

// ---------- Windows: Windows Search ----------

const sqlq = (s: string) => s.replace(/['\u2018\u2019\u201A\u201B]/g, "''").replace(/["%_[\]]/g, ' ');

/** A Windows Search SQL query scoped to the home folder (pure, tested). */
export function windowsSearchSql(q: FileQuery, home: string, now = new Date()): string {
  const scope = `file:${home.replace(/\\/g, '/')}`;
  const where: string[] = [`SCOPE='${scope.replace(/'/g, "''")}'`];
  for (const w of queryWords(q.query)) {
    const word = sqlq(w);
    where.push(`(System.FileName LIKE '%${word}%' OR CONTAINS(*, '"${word}*"'))`);
  }
  if (q.kind === 'screenshot') where.push("(System.FileName LIKE 'Screenshot%' OR System.ItemPathDisplay LIKE '%\\Screenshots\\%')");
  else if (q.kind !== 'any') where.push(`System.FileExtension IN (${KIND_EXTS[q.kind].map((e) => `'.${e}'`).join(', ')})`);
  if (q.days) {
    const since = new Date(now.getTime() - q.days * 86400000).toISOString().slice(0, 10);
    where.push(`System.DateModified >= '${since}'`);
  }
  return `SELECT TOP ${Math.max(q.limit * 3, 30)} System.ItemPathDisplay, System.DateModified, System.Size FROM SYSTEMINDEX WHERE ${where.join(' AND ')} ORDER BY System.DateModified DESC`;
}

function windowsSearchScript(sql: string): string {
  const lit = psEscape(sql);
  return [
    '$ErrorActionPreference = "Stop"',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$c = New-Object -ComObject ADODB.Connection',
    '$r = New-Object -ComObject ADODB.Recordset',
    `$c.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")`,
    `$r.Open('${lit}', $c)`,
    '$out = @()',
    'while (-not $r.EOF) { $out += $r.Fields.Item("System.ItemPathDisplay").Value; $r.MoveNext() }',
    '$r.Close(); $c.Close()',
    'ConvertTo-Json -Compress -InputObject @($out)',
  ].join('; ');
}

// ---------- Filters shared by every search ----------

const SKIP_DIRS = new Set(['node_modules', 'AppData', 'Library', '.git', '.cache', '.npm', '.Trash', '$Recycle.Bin', 'Application Data', '__pycache__', '.venv', 'venv']);

/** Paths a search never returns: outside home, hidden folders, app data, dependencies */
export function skipPath(p: string, home: string): boolean {
  const rel = path.relative(home, p);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return true;
  return rel.split(/[\\/]/).some((seg) => seg.startsWith('.') || SKIP_DIRS.has(seg));
}

export function extOf(name: string): string {
  return (name.toLowerCase().match(/\.([a-z0-9]{1,6})$/) || [])[1] || '';
}

/** Name check for the walk (and to tell a name match from a content match) */
export function nameMatches(name: string, q: FileQuery): boolean {
  const lower = name.toLowerCase();
  const words = queryWords(q.query);
  if (words.length && !words.every((w) => lower.includes(w.toLowerCase()))) return false;
  if (q.kind === 'screenshot') return /^(screenshot|screen shot|צילום מסך|צילום־מסך)/i.test(name) && KIND_EXTS.image.includes(extOf(name));
  if (q.kind !== 'any' && !KIND_EXTS[q.kind].includes(extOf(name))) return false;
  return true;
}

async function walk(home: string, q: FileQuery): Promise<string[]> {
  const found: string[] = [];
  const deadline = Date.now() + 5000;
  const queue: Array<{ dir: string; depth: number }> = [{ dir: home, depth: 0 }];
  while (queue.length && found.length < q.limit * 3 && Date.now() < deadline) {
    const { dir, depth } = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 6) queue.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile() && nameMatches(e.name, q)) {
        found.push(full);
      }
    }
  }
  return found;
}

async function describe(paths: string[], q: FileQuery, home: string): Promise<FoundFile[]> {
  const since = q.days ? Date.now() - q.days * 86400000 : 0;
  const out: FoundFile[] = [];
  const seen = new Set<string>();
  for (const p of paths) {
    if (seen.has(p) || skipPath(p, home)) continue;
    seen.add(p);
    try {
      const st = await fs.promises.stat(p);
      if (!st.isFile() || st.mtimeMs < since) continue;
      const name = path.basename(p);
      const words = queryWords(q.query);
      const byName = !words.length || words.every((w) => name.toLowerCase().includes(w.toLowerCase()));
      out.push({ path: p, name, folder: path.dirname(p).replace(home, '~'), modified: Math.round(st.mtimeMs), size: st.size, match: byName ? 'name' : 'content' });
    } catch {
      /* gone or not readable */
    }
  }
  // Name matches first, then the newest
  return out.sort((a, b) => (a.match === b.match ? b.modified - a.modified : a.match === 'name' ? -1 : 1)).slice(0, q.limit);
}

export interface SearchOutcome {
  files: FoundFile[];
  /** spotlight | windows-search | walk */
  via: string;
}

export async function searchFiles(q: FileQuery, home = os.homedir()): Promise<SearchOutcome> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('mdfind', ['-onlyin', home, spotlightQuery(q)], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 });
      const paths = stdout.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 400);
      return { files: await describe(paths, q, home), via: 'spotlight' };
    } catch {
      /* Spotlight off for this disk: walk */
    }
  } else if (process.platform === 'win32') {
    try {
      const script = windowsSearchScript(windowsSearchSql(q, home));
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
        timeout: 15000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout.trim() || '[]') as unknown;
      const paths = (Array.isArray(parsed) ? parsed : [parsed]).filter((x): x is string => typeof x === 'string');
      return { files: await describe(paths, q, home), via: 'windows-search' };
    } catch {
      /* Windows Search service off: walk */
    }
  }
  return { files: await describe(await walk(home, q), q, home), via: 'walk' };
}

// ---------- One file: safe to open or read? ----------

const PRIVATE_DIRS = ['.ssh', '.gnupg', '.aws', '.config', 'Library', 'AppData', '.hollo', '.orion'];

/** A file Hollo may open or read for you: a real file inside home, not in a hidden or app folder. */
export function checkUserFile(p: unknown, home = os.homedir(), opts: { folders?: boolean } = {}): { ok: true; path: string } | { ok: false; error: string } {
  let raw = String(p ?? '').trim().replace(/^file:\/\//, '');
  if (!raw) return { ok: false, error: 'Which file? Give its full path from the search results.' };
  if (raw.startsWith('~')) raw = path.join(home, raw.slice(1));
  if (!path.isAbsolute(raw)) return { ok: false, error: 'Give the full path of the file (from the search results).' };
  let real: string;
  try {
    real = fs.realpathSync(raw);
  } catch {
    return { ok: false, error: `There is no file at ${raw}.` };
  }
  // Compare real paths on both sides (macOS: /var is /private/var; a home behind a link)
  let realHome = home;
  try {
    realHome = fs.realpathSync(home);
  } catch {
    /* keep it */
  }
  const rel = path.relative(realHome, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'Only files in your home folder.' };
  const segs = rel.split(/[\\/]/);
  // Never a whole top folder (Documents, Desktop…) in one go
  if (opts.folders && segs.length < 2 && fs.statSync(real).isDirectory()) return { ok: false, error: 'Not a whole top folder of your home.' };
  if (segs.some((s) => s.startsWith('.') || PRIVATE_DIRS.includes(s))) return { ok: false, error: 'That file is in a private or app folder.' };
  try {
    if (!opts.folders && !fs.statSync(real).isFile()) return { ok: false, error: 'That is a folder, not a file.' };
  } catch {
    return { ok: false, error: `There is no file at ${raw}.` };
  }
  return { ok: true, path: real };
}

/** "3.2 MB", "840 KB" */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The list the model sees: one line per file with a full path it can pass to read/open */
export function filesForModel(files: FoundFile[]): string {
  return files
    .map((f, i) => `${i + 1}. ${f.name} — ${f.folder} · ${new Date(f.modified).toISOString().slice(0, 10)} · ${sizeText(f.size)}${f.match === 'content' ? ' · matched words inside' : ''}\n   path: ${f.path}`)
    .join('\n');
}

import { shell } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { HolloConnector } from '../types';
import { checkUserFile, filesForModel, readFileQuery, searchFiles, sizeText } from '../../engine/fileSearch';
import { kindOf, readFiles } from '../../engine/attachments';
import { isRunnableFile, readablePath } from '../../engine/fileAccess';

/**
 * Your files, from chat: find them (by name or by words inside), read one, open it, show it in its
 * folder. Part of Hollo (core) on Mac and Windows. What is read from a file is private: main.ts
 * sends files.read results to local models only (PRIVATE_TOOL_ACTIONS).
 */

const isWin = process.platform === 'win32';
/** What one file may be to read it here (the same as a file attached to the chat) */
const MAX_READ_BYTES = 7 * 1024 * 1024;
/** How much of a file's text goes to the model (main.ts gives files.read this much room) */
export const FILE_TEXT_FOR_MODEL = 9000;

export const filesConnector: HolloConnector = {
  id: 'files',
  name: 'Files',
  category: 'productivity',
  tier: 'core',
  description: 'Find files on this computer by their name or the words inside them, then read, open or show them.',
  configSchema: [],
  actions: [
    {
      name: 'search',
      permission: 'read',
      description: 'Find files in your home folder by name or by words inside (PDFs, documents, sheets, screenshots…), newest first',
      paramsSchema: { query: 'string?', kind: 'string? (any|pdf|document|spreadsheet|presentation|image|screenshot|video|audio|archive)', days: 'number? (changed in the last N days)', limit: 'number?' },
    },
    { name: 'read', permission: 'read', description: 'Read the text of one file (PDF, Word, Excel/CSV, text) so you can answer from it. Private: a local model answers', paramsSchema: { path: 'string' } },
    { name: 'open', permission: 'write', description: 'Open a document, picture or media file in its usual app (programs and scripts are only shown in their folder)', paramsSchema: { path: 'string' } },
    { name: 'show', permission: 'write', description: `Show a file in ${isWin ? 'File Explorer' : 'Finder'}`, paramsSchema: { path: 'string' } },
  ],
  promptInstructions: () => [
    `- connector="files", action="search", params={"query":"rental contract","kind":"pdf","days":30} — Find the user's own files on this computer by words in the name OR inside the file (${process.platform === 'darwin' ? 'Spotlight' : isWin ? 'Windows Search' : 'name search'}). "kind" and "days" are optional filters; query may be empty when they are enough ("my screenshots from today" = {"kind":"screenshot","days":1}). Use it for "find the file/document/PDF…", "where is my…", "תמצא לי את הקובץ / המסמך / החוזה", "איפה שמרתי…". Search with the most distinctive one or two words, in the language the file is likely written in; if nothing comes back, try once more with another word or without kind.`,
    '- connector="files", action="read", params={"path":"<full path from search>"} — Read a found file to answer about what is in it ("what does the contract say about…", "כמה עלה…"). One file at a time.',
    `- connector="files", action="open", params={"path":"<full path>"} — Open the file in its app. action="show" shows it in ${isWin ? 'File Explorer' : 'Finder'}. Use when the user says "open it", "תפתח", "show me where it is".`,
    '- Files rule: when listing found files, give the name, the folder and the date; never invent a file or a path that the search did not return.',
  ],
  async healthCheck() {
    return { status: 'online', detail: process.platform === 'darwin' ? 'Searching with Spotlight' : isWin ? 'Searching with Windows Search' : 'Searching by file name' };
  },
  async execute(action, params) {
    if (action === 'search') {
      const q = readFileQuery(params);
      if ('error' in q) return { ok: false, summary: q.error };
      try {
        const { files, via } = await searchFiles(q);
        const what = [q.query && `“${q.query}”`, q.kind !== 'any' && q.kind, q.days && `last ${q.days} days`].filter(Boolean).join(', ');
        if (!files.length) return { ok: true, summary: `No files found for ${what}`, data: { files: [], via } };
        return {
          ok: true,
          summary: `Found ${files.length} file(s) for ${what}`,
          // A string, so the model sees every full path (objects are cut per field)
          data: filesForModel(files),
        };
      } catch (err) {
        return { ok: false, summary: 'File search failed', error: err instanceof Error ? err.message : String(err) };
      }
    }

    const file = checkUserFile(params.path ?? params.file);
    if (!file.ok) return { ok: false, summary: file.error };
    // Keys and sign-ins (.env, id_rsa, .pem, password stores) are never read or opened
    const secret = readablePath(file.path, os.homedir(), (p) => fs.realpathSync(p));
    if ('error' in secret) return { ok: false, summary: secret.error };
    const name = path.basename(file.path);

    if (action === 'read') {
      if (!kindOf(name)) return { ok: false, summary: `I can read PDF, Word (.docx), Excel/CSV and text files; “${name}” is another kind. I can open it instead.` };
      const size = fs.statSync(file.path).size;
      if (size > MAX_READ_BYTES) return { ok: false, summary: `“${name}” is too big to read here (${sizeText(size)}). I can open it instead.` };
      const data = (await fs.promises.readFile(file.path)).toString('base64');
      const [got] = await readFiles([{ name, mime: '', data }]);
      if (!got || 'error' in got) return { ok: false, summary: `Couldn't read “${name}”: ${got && 'error' in got ? got.error : 'unknown error'}` };
      return {
        ok: true,
        summary: `Read “${name}”${got.detail ? ` (${got.detail})` : ''}${got.cut ? ', the beginning of it' : ''}`,
        data: `<file name="${name.replace(/"/g, "'")}" path="${file.path.replace(/"/g, "'")}">\n${got.text.slice(0, FILE_TEXT_FOR_MODEL)}\n</file>`,
      };
    }
    if (action === 'open') {
      // A program, script or installer is shown, never run: the ask may have come from a message or a page
      if (isRunnableFile(file.path)) {
        shell.showItemInFolder(file.path);
        return { ok: false, summary: `“${name}” is a program or script, so Hollo doesn't open it. It's shown in ${isWin ? 'File Explorer' : 'Finder'}: open it yourself if you trust it.` };
      }
      const err = await shell.openPath(file.path);
      return err ? { ok: false, summary: `Couldn't open “${name}”`, error: err } : { ok: true, summary: `Opened “${name}”` };
    }
    if (action === 'show') {
      shell.showItemInFolder(file.path);
      return { ok: true, summary: `Showing “${name}” in ${isWin ? 'File Explorer' : 'Finder'}` };
    }
    return { ok: false, summary: `Unknown files action: ${action}` };
  },
};

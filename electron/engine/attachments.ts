/**
 * Files in the chat: PDF, Excel, Word, CSV and plain text. They are read here, on this computer, into
 * text that goes with your question. Pictures are handled by vision.ts.
 */

export interface ChatFileInput {
  name: string;
  mime: string;
  /** base64, no data: prefix */
  data: string;
}

export type FileKind = 'pdf' | 'sheet' | 'doc' | 'text';

export interface ReadFile {
  name: string;
  kind: FileKind;
  text: string;
  /** The file was longer than what is sent to the model */
  cut: boolean;
  /** e.g. "12 pages", "3 sheets" */
  detail?: string;
}

export const MAX_FILES = 3;
/** ~7 MB per file (base64 grows by a third) */
const MAX_B64 = 9_500_000;
/** What one question can carry of a file's text: local models have a limited context */
const MAX_CHARS_TOTAL = 40_000;

export function kindOf(name: string, mime = ''): FileKind | null {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)) return 'sheet';
  if (ext === 'docx') return 'doc';
  if (['txt', 'md', 'markdown', 'json', 'log', 'xml', 'html', 'htm', 'yaml', 'yml', 'ics', 'vcf', 'srt', 'vtt'].includes(ext) || mime.startsWith('text/')) return 'text';
  return null;
}

export function cleanFiles(input: unknown): ChatFileInput[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((x): x is ChatFileInput => Boolean(x) && typeof x === 'object' &&
      typeof (x as ChatFileInput).name === 'string' && (x as ChatFileInput).name.length < 260 &&
      typeof (x as ChatFileInput).data === 'string' && (x as ChatFileInput).data.length > 0 && (x as ChatFileInput).data.length <= MAX_B64 &&
      kindOf((x as ChatFileInput).name, String((x as ChatFileInput).mime || '')) !== null)
    .slice(0, MAX_FILES)
    .map((x) => ({ name: x.name.replace(/[\\/]/g, '_'), mime: String(x.mime || ''), data: x.data }));
}

// unpdf is an ES module; keep a real import() in the CommonJS build
const esmImport = new Function('s', 'return import(s)') as <T>(s: string) => Promise<T>;

async function pdfText(buf: Buffer): Promise<{ text: string; detail: string }> {
  type Unpdf = {
    getDocumentProxy: (data: Uint8Array) => Promise<unknown>;
    extractText: (pdf: unknown, opts: { mergePages: false }) => Promise<{ totalPages: number; text: string[] }>;
  };
  const { extractText, getDocumentProxy } = await esmImport<Unpdf>('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = (Array.isArray(text) ? text : [text]).map((t, i) => `--- Page ${i + 1} ---\n${String(t).trim()}`);
  return { text: pages.join('\n\n'), detail: `${totalPages} page${totalPages === 1 ? '' : 's'}` };
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, v.getUTCHours() || v.getUTCMinutes() ? 16 : 10).replace('T', ' ');
  if (typeof v === 'object') {
    const o = v as { result?: unknown; text?: unknown; richText?: Array<{ text: string }>; hyperlink?: string; error?: string };
    if (o.result !== undefined) return cellText(o.result);
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (o.text !== undefined) return cellText(o.text);
    if (o.error) return o.error;
    return '';
  }
  return String(v);
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

async function sheetText(buf: Buffer, name: string): Promise<{ text: string; detail: string }> {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'csv' || ext === 'tsv') {
    const text = buf.toString('utf8').replace(/^﻿/, '');
    return { text, detail: `${text.split('\n').filter(Boolean).length} rows` };
  }
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const parts: string[] = [];
  wb.eachSheet((ws) => {
    const rows: string[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = (row.values as unknown[]).slice(1).map((v) => csvCell(cellText(v).trim()));
      while (values.length && !values[values.length - 1]) values.pop();
      if (values.length) rows.push(`${row.number}: ${values.join(',')}`);
    });
    parts.push(`--- Sheet "${ws.name}" (${ws.rowCount} rows; row numbers first, then comma-separated cells) ---\n${rows.join('\n')}`);
  });
  return { text: parts.join('\n\n'), detail: `${parts.length} sheet${parts.length === 1 ? '' : 's'}` };
}

async function docText(buf: Buffer): Promise<{ text: string; detail?: string }> {
  const mammoth = await import('mammoth');
  const res = await mammoth.extractRawText({ buffer: buf });
  return { text: res.value };
}

/** Read every attached file into text, sharing one length budget between them. */
export async function readFiles(files: ChatFileInput[]): Promise<Array<ReadFile | { name: string; error: string }>> {
  const out: Array<ReadFile | { name: string; error: string }> = [];
  const budget = Math.floor(MAX_CHARS_TOTAL / Math.max(1, files.length));
  for (const f of files) {
    const kind = kindOf(f.name, f.mime)!;
    try {
      const buf = Buffer.from(f.data, 'base64');
      const got = kind === 'pdf' ? await pdfText(buf) : kind === 'sheet' ? await sheetText(buf, f.name) : kind === 'doc' ? await docText(buf) : { text: buf.toString('utf8') };
      const text = got.text.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
      if (!text) {
        out.push({ name: f.name, error: kind === 'pdf' ? 'no text (a scanned PDF? send a photo of the page instead)' : 'empty' });
        continue;
      }
      out.push({ name: f.name, kind, text: text.slice(0, budget), cut: text.length > budget, detail: got.detail });
    } catch (err) {
      out.push({ name: f.name, error: (err instanceof Error ? err.message : String(err)).slice(0, 160) });
    }
  }
  return out;
}

/** The files as one block of context in front of the question. */
export function filesContext(read: Array<ReadFile | { name: string; error: string }>): string {
  return read.map((r) => 'error' in r
    ? `[Attached file "${r.name}" could not be read: ${r.error}]`
    : `<attached_file name="${r.name.replace(/"/g, "'")}"${r.detail ? ` info="${r.detail}"` : ''}${r.cut ? ' note="only the beginning is included"' : ''}>\n${r.text}\n</attached_file>`).join('\n\n');
}

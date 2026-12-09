/**
 * A plugin's records on disk (<app home>/plugin-data/<id>.records.json): read, apply one request
 * (engine/pluginRecords.ts), and save, written to a temporary file first so a crash never leaves
 * half a file.
 */
import fs from 'fs';
import path from 'path';
import { applyRecordsOp, parseRecordsOp, RECORDS_MAX_BYTES, type PluginData, type RecordsResult, type RecordsStore } from './pluginRecords';

const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

export function pluginRecordsFile(dir: string, id: string): string | null {
  return ID.test(id) ? path.join(dir, `${id}.records.json`) : null;
}

/**
 * The saved records. Nothing saved yet is an empty store; a file that can't be read or parsed is an
 * error, never "empty": saving over it would wipe the Space. A damaged file is copied aside first.
 */
export function readRecords(file: string): RecordsStore {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return {};
    throw new Error('This Space’s records could not be read right now. Nothing was changed.');
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as RecordsStore;
  } catch {
    /* damaged: below */
  }
  try {
    const aside = `${file}.damaged-${Date.now()}`;
    if (!fs.existsSync(aside)) fs.copyFileSync(file, aside);
  } catch {
    /* best effort */
  }
  throw new Error('This Space’s records file is damaged. A copy was kept next to it; nothing was changed.');
}

/** Read, apply and save */
export function pluginRecordsOp(dir: string, id: string, data: PluginData, raw: unknown, now = Date.now()): RecordsResult & { changed?: boolean } {
  const file = pluginRecordsFile(dir, id);
  if (!file) return { ok: false, error: 'Not a plugin id' };
  const op = parseRecordsOp(raw, data);
  if ('error' in op) return { ok: false, error: op.error };
  let current: RecordsStore;
  try {
    current = readRecords(file);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const { result, next } = applyRecordsOp(current, data, op, now);
  if (!next || !result.ok) return result;
  const text = JSON.stringify(next);
  if (Buffer.byteLength(text, 'utf-8') > RECORDS_MAX_BYTES) return { ok: false, error: 'This plugin’s records are full (4 MB)' };
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, 'utf-8');
  fs.renameSync(tmp, file);
  return { ...result, changed: true };
}

/**
 * A plugin screen's own small store (hollo.storage in the page): its settings, like the teams you
 * follow. One JSON file per plugin in <app home>/plugin-data/<id>.json, at most 64 KB, keys of up
 * to 60 characters. Deleted with the plugin's data when you uninstall it. The rules are pure, so
 * they are tested; reading and writing the file is pluginStorageOp below.
 */
import fs from 'fs';
import path from 'path';

export const PLUGIN_STORAGE_MAX_BYTES = 64 * 1024;
const KEY = /^[A-Za-z0-9_.:-]{1,60}$/;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

export type StorageOp = { op: 'get'; key: string } | { op: 'set'; key: string; value: unknown } | { op: 'remove'; key: string } | { op: 'keys' };

export type StorageResult = { ok: true; data?: unknown } | { ok: false; error: string };

/** Apply one operation to a plugin's store; returns the answer and the store to save (if it changed) */
export function applyStorageOp(store: Record<string, unknown>, op: StorageOp): { result: StorageResult; next?: Record<string, unknown> } {
  if (op.op === 'keys') return { result: { ok: true, data: Object.keys(store) } };
  if (!KEY.test(String(op.key))) return { result: { ok: false, error: 'A key is up to 60 letters, digits and . _ : -' } };
  if (op.op === 'get') return { result: { ok: true, data: Object.prototype.hasOwnProperty.call(store, op.key) ? store[op.key] : null } };
  if (op.op === 'remove') {
    if (!(op.key in store)) return { result: { ok: true } };
    const next = { ...store };
    delete next[op.key];
    return { result: { ok: true }, next };
  }
  let value: unknown;
  try {
    // Only plain JSON is kept (no functions, no undefined)
    value = op.value === undefined ? null : JSON.parse(JSON.stringify(op.value));
  } catch {
    return { result: { ok: false, error: 'Only JSON values can be saved' } };
  }
  const next = { ...store, [op.key]: value };
  if (Buffer.byteLength(JSON.stringify(next), 'utf-8') > PLUGIN_STORAGE_MAX_BYTES) return { result: { ok: false, error: 'This plugin’s storage is full (64 KB)' } };
  return { result: { ok: true }, next };
}

export function parseStorageOp(raw: unknown): StorageOp | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.op === 'keys') return { op: 'keys' };
  if (typeof r.key !== 'string') return null;
  if (r.op === 'get' || r.op === 'remove') return { op: r.op, key: r.key };
  if (r.op === 'set') return { op: 'set', key: r.key, value: r.value };
  return null;
}

export function pluginStorageFile(dir: string, id: string): string | null {
  return ID.test(id) ? path.join(dir, `${id}.json`) : null;
}

/** Read, apply and save */
export function pluginStorageOp(dir: string, id: string, raw: unknown): StorageResult {
  const file = pluginStorageFile(dir, id);
  const op = parseStorageOp(raw);
  if (!file || !op) return { ok: false, error: 'Not a storage request' };
  let store: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) store = parsed;
  } catch {
    // nothing saved yet
  }
  const { result, next } = applyStorageOp(store, op);
  if (next) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next), 'utf-8');
    fs.renameSync(tmp, file);
  }
  return result;
}

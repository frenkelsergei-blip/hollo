/**
 * A plugin's own records (manifest "data"): what makes a plugin a Space. A half-marathon tracker,
 * a reading list, a habit log: collections of entries with typed fields, kept on this computer in
 * <app home>/plugin-data/<id>.records.json. The chat reads and writes them (the plugin's
 * "data-<id>" connector), and so does its screen (hollo.data in the page). The rules are pure, so
 * they are tested (and the preview runs them in the browser); reading and writing the file is
 * pluginRecordsStore.ts.
 */
export type FieldType = 'text' | 'number' | 'date' | 'bool' | 'choice';

export interface DataField {
  name: string;
  type: FieldType;
  label: string;
  /** For a choice: the values it may take */
  options?: string[];
  required?: boolean;
  /** Filled in when an entry leaves it out: "today" for a date, or a value */
  default?: string | number | boolean;
  /** A short unit shown after numbers ("km", "min") */
  unit?: string;
}

export interface DataCollection {
  name: string;
  label: string;
  fields: DataField[];
}

export interface PluginData {
  collections: DataCollection[];
}

export interface DataRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  [field: string]: unknown;
}

export type RecordsStore = Record<string, DataRecord[]>;

export const MAX_COLLECTIONS = 6;
export const MAX_FIELDS = 20;
export const MAX_RECORDS = 5000;
export const RECORDS_MAX_BYTES = 4 * 1024 * 1024;
const NAME = /^[a-z][a-z0-9_]{0,30}$/;
const RESERVED = new Set(['id', 'createdat', 'updatedat', 'collection']);
const TYPES = new Set<FieldType>(['text', 'number', 'date', 'bool', 'choice']);
const TYPE_ALIASES: Record<string, FieldType> = { string: 'text', boolean: 'bool', checkbox: 'bool', int: 'number', integer: 'number', float: 'number', select: 'choice', enum: 'choice', datetime: 'date' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const words = (name: string) => name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Reads a manifest's "data"; an error says what's wrong in words. */
export function parseDataSpec(raw: unknown): { data: PluginData } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'data must be { "collections": [ … ] }' };
  const list = (raw as { collections?: unknown }).collections;
  if (!Array.isArray(list) || !list.length) return { error: 'data.collections must list at least one collection' };
  if (list.length > MAX_COLLECTIONS) return { error: `data may have at most ${MAX_COLLECTIONS} collections` };
  const collections: DataCollection[] = [];
  for (const c of list as Array<Record<string, unknown>>) {
    const name = String(c?.name || '');
    if (!NAME.test(name)) return { error: `Collection name "${name.slice(0, 30)}" must be lowercase letters, digits and _` };
    if (collections.some((x) => x.name === name)) return { error: `Two collections are called "${name}"` };
    if (!Array.isArray(c.fields) || !c.fields.length) return { error: `Collection "${name}" needs fields` };
    if (c.fields.length > MAX_FIELDS) return { error: `Collection "${name}" may have at most ${MAX_FIELDS} fields` };
    const fields: DataField[] = [];
    for (const f of c.fields as Array<Record<string, unknown>>) {
      const fname = String(f?.name || '');
      if (!NAME.test(fname)) return { error: `Field name "${fname.slice(0, 30)}" in "${name}" must be lowercase letters, digits and _` };
      if (RESERVED.has(fname.toLowerCase().replace(/_/g, ''))) return { error: `"${fname}" is kept by Hollo; call the field something else` };
      if (fields.some((x) => x.name === fname)) return { error: `Two fields in "${name}" are called "${fname}"` };
      const t = String(f.type || 'text').toLowerCase();
      const type = (TYPES.has(t as FieldType) ? t : TYPE_ALIASES[t]) as FieldType | undefined;
      if (!type) return { error: `Field "${fname}" has type "${t.slice(0, 20)}": use text, number, date, bool or choice` };
      const field: DataField = { name: fname, type, label: typeof f.label === 'string' && f.label.trim() ? f.label.trim().slice(0, 40) : words(fname) };
      if (type === 'choice') {
        const options = Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).map((o) => o.trim().slice(0, 40)).slice(0, 30) : [];
        if (!options.length) return { error: `Choice field "${fname}" needs "options"` };
        field.options = options;
      }
      if (f.required === true) field.required = true;
      if (f.default !== undefined && f.default !== null && ['string', 'number', 'boolean'].includes(typeof f.default)) field.default = f.default as string | number | boolean;
      if (typeof f.unit === 'string' && f.unit.trim()) field.unit = f.unit.trim().slice(0, 12);
      fields.push(field);
    }
    collections.push({ name, label: typeof c.label === 'string' && c.label.trim() ? c.label.trim().slice(0, 40) : words(name), fields });
  }
  return { data: { collections } };
}

/** Today on this computer, as YYYY-MM-DD */
export function localDate(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * "1,200" and "1.200,50" and "8,5": a comma is a decimal point only when it is the last separator
 * and fewer or more than 3 digits follow it; otherwise commas (and dots before a final comma) group
 * thousands.
 */
export function numberText(raw: string): string {
  let t = raw.trim().replace(/[\s\u00a0\u202f']/g, '');
  const lastComma = t.lastIndexOf(',');
  const lastDot = t.lastIndexOf('.');
  if (lastComma > lastDot) {
    const after = t.slice(lastComma + 1).replace(/\D.*$/, '');
    // "1.200,50" or "8,5": the comma is the decimal point
    if (lastDot >= 0 || after.length !== 3) t = t.replace(/\./g, '').replace(/,(?=[^,]*$)/, '.').replace(/,/g, '');
    else t = t.replace(/,/g, ''); // "1,200" / "12,345,678"
  } else {
    t = t.replace(/,/g, ''); // "1,200.50"
  }
  return t.replace(/[^\d.eE+\-]/g, '');
}

/** One value, read as its field's type ("8,5" → 8.5, "today" → the date). An error in words. */
export function coerceValue(field: DataField, v: unknown, now = Date.now()): { value: unknown } | { error: string } {
  if (v === null || v === '') return { value: null };
  switch (field.type) {
    case 'number': {
      const digits = numberText(String(v));
      const n = typeof v === 'number' ? v : /\d/.test(digits) ? Number(digits) : NaN;
      return Number.isFinite(n) ? { value: n } : { error: `${field.label} must be a number` };
    }
    case 'bool': {
      if (typeof v === 'boolean') return { value: v };
      const s = String(v).trim().toLowerCase();
      if (['true', 'yes', '1', 'done', 'on', 'כן', 'v'].includes(s)) return { value: true };
      if (['false', 'no', '0', 'off', 'לא'].includes(s)) return { value: false };
      return { error: `${field.label} must be yes or no` };
    }
    case 'date': {
      const s = String(v).trim();
      const lower = s.toLowerCase();
      if (['today', 'now', 'היום'].includes(lower)) return { value: localDate(now) };
      if (['yesterday', 'אתמול'].includes(lower)) return { value: localDate(now - 86400_000) };
      if (DATE.test(s)) return { value: s };
      const t = Date.parse(s);
      return Number.isFinite(t) ? { value: localDate(t) } : { error: `${field.label} must be a date (YYYY-MM-DD)` };
    }
    case 'choice': {
      const s = String(v).trim();
      const hit = field.options?.find((o) => o.toLowerCase() === s.toLowerCase());
      return hit ? { value: hit } : { error: `${field.label} must be one of: ${field.options?.join(', ')}` };
    }
    default:
      return { value: (typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 2000) };
  }
}

/** The fields of an entry, checked against its collection. `partial` for an update. */
export function normalizeValues(col: DataCollection, input: Record<string, unknown>, partial: boolean, now = Date.now()): { values: Record<string, unknown> } | { error: string } {
  const values: Record<string, unknown> = {};
  const unknown = Object.keys(input).filter((k) => !col.fields.some((f) => f.name === k));
  if (unknown.length) return { error: `${col.label} has no field ${unknown.map((k) => `"${k.slice(0, 30)}"`).join(', ')}. Its fields: ${col.fields.map((f) => f.name).join(', ')}` };
  for (const f of col.fields) {
    let v = input[f.name];
    if (v === undefined) {
      if (partial) continue;
      if (f.default !== undefined) v = f.default;
      else if (f.required) return { error: `${col.label}: ${f.label} is missing` };
      else continue;
    }
    const c = coerceValue(f, v, now);
    if ('error' in c) return c;
    if (c.value === null && f.required) return { error: `${col.label}: ${f.label} is missing` };
    values[f.name] = c.value;
  }
  if (!partial && !Object.values(values).some((v) => v !== null && v !== undefined && v !== '')) return { error: `Nothing to add to ${col.label}` };
  return { values };
}

export type RecordsOp =
  | { op: 'list'; collection: string; from?: string; to?: string; limit?: number; where?: Record<string, unknown> }
  | { op: 'add'; collection: string; values: Record<string, unknown> }
  | { op: 'update'; collection: string; id: string; values: Record<string, unknown> }
  | { op: 'remove'; collection: string; id: string };

export type RecordsResult = { ok: true; data?: unknown; summary?: string } | { ok: false; error: string };

const asObject = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A request from a screen or the chat. The chat often puts the fields next to "collection" instead
 *  of inside "values", so both are read. The collection may be left out when there is only one. */
export function parseRecordsOp(raw: unknown, data: PluginData): RecordsOp | { error: string } {
  const r = asObject(raw);
  if (!r) return { error: 'Not a records request' };
  const op = String(r.op || '');
  const collection = String(r.collection || (data.collections.length === 1 ? data.collections[0].name : ''));
  if (!data.collections.some((c) => c.name === collection)) return { error: collection ? `No collection called "${collection.slice(0, 30)}" (there is ${data.collections.map((c) => c.name).join(', ')})` : `Say which collection: ${data.collections.map((c) => c.name).join(', ')}` };
  const loose = () => Object.fromEntries(Object.entries(r).filter(([k]) => !['op', 'collection', 'id', 'values', 'conversationId'].includes(k)));
  const values = asObject(r.values) || loose();
  const id = typeof r.id === 'string' ? r.id : '';
  switch (op) {
    case 'list': {
      const limit = Number(r.limit);
      return {
        op, collection,
        from: typeof r.from === 'string' ? r.from : undefined,
        to: typeof r.to === 'string' ? r.to : undefined,
        limit: Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), MAX_RECORDS) : undefined,
        where: asObject(r.where) || undefined,
      };
    }
    case 'add':
      return { op, collection, values };
    case 'update':
    case 'remove':
      if (!id) return { error: 'Which entry? Give its id (list the entries first)' };
      return op === 'update' ? { op, collection, id, values } : { op, collection, id };
    default:
      return { error: 'op must be list, add, update or remove' };
  }
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The first date field: what "from"/"to" and charts by week go by (else when it was added) */
export const dateFieldOf = (col: DataCollection) => col.fields.find((f) => f.type === 'date')?.name;

/** Totals of the number fields, so a question like "how far did I run this month" needs no maths */
export function numberStats(col: DataCollection, rows: DataRecord[]): Record<string, { sum: number; avg: number; min: number; max: number; count: number }> {
  const out: Record<string, { sum: number; avg: number; min: number; max: number; count: number }> = {};
  for (const f of col.fields.filter((x) => x.type === 'number')) {
    const ns = rows.map((r) => r[f.name]).filter((v): v is number => typeof v === 'number');
    if (!ns.length) continue;
    const sum = ns.reduce((a, b) => a + b, 0);
    out[f.name] = { sum: Math.round(sum * 100) / 100, avg: Math.round((sum / ns.length) * 100) / 100, min: Math.min(...ns), max: Math.max(...ns), count: ns.length };
  }
  return out;
}

const dayOf = (col: DataCollection, r: DataRecord) => {
  const f = dateFieldOf(col);
  const v = f ? r[f] : undefined;
  return typeof v === 'string' && DATE.test(v) ? v : localDate(r.createdAt);
};

/** Newest first: by the date field, then by when it was added */
function sorted(col: DataCollection, rows: DataRecord[]): DataRecord[] {
  return [...rows].sort((a, b) => dayOf(col, b).localeCompare(dayOf(col, a)) || b.createdAt - a.createdAt);
}

const describe = (col: DataCollection, r: Record<string, unknown>) =>
  col.fields.filter((f) => r[f.name] !== undefined && r[f.name] !== null && r[f.name] !== '').map((f) => `${f.label} ${f.type === 'bool' ? (r[f.name] ? 'yes' : 'no') : String(r[f.name])}${f.unit ? ` ${f.unit}` : ''}`).join(', ');

/** Apply one request to the store; returns the answer and the store to save (if it changed) */
export function applyRecordsOp(store: RecordsStore, data: PluginData, op: RecordsOp, now = Date.now(), makeId = newId): { result: RecordsResult; next?: RecordsStore } {
  const col = data.collections.find((c) => c.name === op.collection)!;
  const rows = Array.isArray(store[col.name]) ? store[col.name] : [];
  if (op.op === 'list') {
    let picked = sorted(col, rows);
    if (op.from && DATE.test(op.from)) picked = picked.filter((r) => dayOf(col, r) >= op.from!);
    if (op.to && DATE.test(op.to)) picked = picked.filter((r) => dayOf(col, r) <= op.to!);
    if (op.where) {
      for (const [k, v] of Object.entries(op.where)) {
        const f = col.fields.find((x) => x.name === k);
        if (!f) continue;
        const c = coerceValue(f, v, now);
        if ('value' in c) picked = picked.filter((r) => (typeof r[k] === 'string' && typeof c.value === 'string' ? (r[k] as string).toLowerCase() === c.value.toLowerCase() : r[k] === c.value));
      }
    }
    const total = picked.length;
    const stats = numberStats(col, picked);
    if (op.limit) picked = picked.slice(0, op.limit);
    return { result: { ok: true, data: { collection: col.name, total, entries: picked, stats, today: localDate(now) }, summary: `${col.label}: ${total} ${total === 1 ? 'entry' : 'entries'}` } };
  }
  if (op.op === 'add') {
    if (rows.length >= MAX_RECORDS) return { result: { ok: false, error: `${col.label} is full (${MAX_RECORDS} entries)` } };
    const v = normalizeValues(col, op.values, false, now);
    if ('error' in v) return { result: { ok: false, error: v.error } };
    const rec: DataRecord = { id: makeId(), createdAt: now, updatedAt: now, ...v.values };
    return { result: { ok: true, data: rec, summary: `Added to ${col.label}: ${describe(col, rec)}` }, next: { ...store, [col.name]: [...rows, rec] } };
  }
  const i = rows.findIndex((r) => r.id === op.id);
  if (i < 0) return { result: { ok: false, error: `No entry ${op.id.slice(0, 30)} in ${col.label}` } };
  if (op.op === 'remove') {
    const gone = rows[i];
    return { result: { ok: true, summary: `Removed from ${col.label}: ${describe(col, gone)}` }, next: { ...store, [col.name]: rows.filter((_, j) => j !== i) } };
  }
  const v = normalizeValues(col, op.values, true, now);
  if ('error' in v) return { result: { ok: false, error: v.error } };
  const rec = { ...rows[i], ...v.values, updatedAt: now };
  return { result: { ok: true, data: rec, summary: `Updated in ${col.label}: ${describe(col, rec)}` }, next: { ...store, [col.name]: rows.map((r, j) => (j === i ? rec : r)) } };
}

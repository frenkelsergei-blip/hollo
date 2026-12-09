/**
 * Checks the params a model gave a tool against the tool's paramsSchema before it runs, so a missing
 * field or a word where a number belongs comes back to the model as a clear message it can fix in the
 * next round, instead of a half-done action. Pure, so it is tested.
 *
 * Schemas are the short strings connectors already declare: "string", "number?", "string[]?",
 * "ISO datetime", "string (in the user’s words)", '"found"|"every"?'. A trailing "?" (before any
 * note in brackets) means optional. Unknown params are passed through: models often add context.
 */

export type ParamCheck = { ok: true; params: Record<string, unknown> } | { ok: false; problem: string };

function kindOf(spec: string): { optional: boolean; type: 'number' | 'boolean' | 'array' | 'other' } {
  const bare = spec.replace(/\s*\(.*\)\s*$/, '').trim();
  const optional = /\?$/.test(bare);
  const t = bare.replace(/\?$/, '').trim().toLowerCase();
  const type = t === 'number' ? 'number' : t === 'boolean' ? 'boolean' : /\[\]$/.test(t) ? 'array' : 'other';
  return { optional, type };
}

/** Names models often use for the same field: copied over when the schema's own name is missing */
const ALIASES: Record<string, string[]> = {
  text: ['title', 'label', 'message', 'body', 'content'],
  title: ['name', 'text', 'summary'],
  query: ['q', 'search', 'term'],
  name: ['title'],
  body: ['text', 'content'],
  to: ['recipient', 'phone', 'number'],
  appName: ['app', 'name'],
  id: ['text', 'name'],
  url: ['link', 'href'],
  path: ['file', 'filePath', 'filepath'],
};

const empty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);

export function checkParams(schema: Record<string, string> | undefined, params: Record<string, unknown> | undefined): ParamCheck {
  const out: Record<string, unknown> = { ...(params || {}) };
  if (!schema) return { ok: true, params: out };
  const missing: string[] = [];
  const wrong: string[] = [];
  for (const [key, spec] of Object.entries(schema)) {
    // "<field>": a placeholder for the record's own fields, not a param
    if (key.startsWith('<')) continue;
    const { optional, type } = kindOf(String(spec));
    if (empty(out[key])) {
      const alias = (ALIASES[key] || []).find((a) => !empty(out[a]) && !(a in schema));
      if (alias) out[key] = out[alias];
    }
    const v = out[key];
    if (empty(v)) {
      if (!optional) missing.push(key);
      continue;
    }
    if (type === 'number' && typeof v !== 'number') {
      const n = Number(String(v).replace(/,/g, '').trim());
      if (Number.isFinite(n)) out[key] = n;
      else wrong.push(`${key} must be a number (got "${String(v).slice(0, 40)}")`);
    } else if (type === 'boolean' && typeof v !== 'boolean') {
      const s = String(v).trim().toLowerCase();
      if (['true', 'yes', '1'].includes(s)) out[key] = true;
      else if (['false', 'no', '0'].includes(s)) out[key] = false;
      else wrong.push(`${key} must be true or false`);
    } else if (type === 'array' && !Array.isArray(v)) {
      out[key] = String(v).split(/\s*,\s*/).filter(Boolean);
    }
  }
  if (!missing.length && !wrong.length) return { ok: true, params: out };
  const parts = [
    missing.length ? `missing ${missing.map((k) => `"${k}"`).join(', ')}` : '',
    ...wrong,
  ].filter(Boolean);
  return { ok: false, problem: `${parts.join('; ')}. Expected params: ${JSON.stringify(schema)}` };
}

/** "key: value" lines for an approval card (instead of raw JSON) */
export function paramsPreview(params: Record<string, unknown> | undefined, max = 600): string {
  const lines = Object.entries(params || {})
    .filter(([k, v]) => !empty(v) && k !== 'conversationId')
    .map(([k, v]) => {
      const label = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
      const text = Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${text}`;
    });
  return lines.join('\n').slice(0, max);
}

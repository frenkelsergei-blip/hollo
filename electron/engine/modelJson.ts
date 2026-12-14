/**
 * Reading JSON that a model wrote. Small models slip in ways JSON.parse refuses, and Hebrew has one
 * of its own: the quote mark inside ש"ח, ארה"ב or ד"ר, which ends the string in the middle of a word.
 * A whole answer was then lost (every message about a payment in a watched group, for one). Valid
 * JSON comes out exactly as it was written. Pure, for the tests.
 */

/** After the quote that really ends a string comes one of these (or the end of the text) */
function endsString(text: string, after: number): boolean {
  let i = after;
  while (i < text.length && /\s/.test(text[i])) i++;
  return i >= text.length || ',:}]'.includes(text[i]);
}

/**
 * The JSON object that starts at `start`, with the small slips fixed: a quote inside a word, a line
 * break inside a string, a comma before a closing bracket. null when it never closes.
 */
export function readModelObject(text: string, start: number): { json: string; end: number } | null {
  if (text[start] !== '{') return null;
  let out = '';
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') { out += ch + (text[i + 1] ?? ''); i++; continue; }
      if (ch === '"') {
        if (endsString(text, i + 1)) { inString = false; out += ch; } else out += '\\"';
      } else out += ch === '\n' ? '\\n' : ch === '\r' ? '' : ch === '\t' ? ' ' : ch;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    if (ch === '}' || ch === ']') out = out.replace(/,\s*$/, '');
    out += ch;
    if (ch === '}' && --depth === 0) return { json: out, end: i + 1 };
  }
  return null;
}

/** The first JSON object in a model's answer (fences, a sentence around it and an extra bracket are fine), or null */
export function modelJson<T = Record<string, unknown>>(raw: string | null | undefined): T | null {
  const text = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  for (let at = text.indexOf('{'), tries = 0; at >= 0 && tries < 5; at = text.indexOf('{', at + 1), tries++) {
    const found = readModelObject(text, at);
    if (!found) continue;
    try {
      const v = JSON.parse(found.json) as unknown;
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as T;
    } catch { /* not this one */ }
  }
  return null;
}

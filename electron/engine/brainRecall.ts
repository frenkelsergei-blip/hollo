/**
 * Recall without embeddings, and keeping facts in the language they were said in. Pure.
 *
 * When the embedding model is off (LM Studio closed) or a memory's vector is out of date, Hollo
 * used to find nothing for it. index.md lists every page with its topic and a one-line summary:
 * matching the question against that, and against the page itself, still finds the right pages.
 */

export interface IndexEntry {
  title: string;
  topic: string;
  summary: string;
}

/** The entries of index.md: "## Topic" headings, then "- [[link|Title]] — summary" lines. */
export function parseIndex(text: string): IndexEntry[] {
  const out: IndexEntry[] = [];
  let topic = '';
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      topic = h[1].trim();
      continue;
    }
    const m = line.match(/^[-*]\s+\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*(?:[—–-]\s*(.*))?$/);
    if (m) out.push({ title: (m[2] || m[1]).trim(), topic, summary: (m[3] || '').trim() });
  }
  return out;
}

// Hebrew attaches "and", "the", "in", "to", "from", "that", "like" to the word: ובבית → בית
const HE_PREFIX = /^(?:ו|ה|ב|ל|מ|ש|כ){1,3}(?=[֐-׿]{2,})/;

// Question words say nothing about which page is meant
const STOP = new Set(
  'what when where which who whom whose why how does did do you your yours know about tell the and for with that this from have has are was were can could would should will just any some all please me my mine our'
    .split(' ')
    .concat('מה מתי איפה איך למה מי אתה את אתם יודע יודעת תגיד תגידי לי שלי על עם זה זאת של יש אין גם רק כל'.split(' '))
);

/** Words worth matching on, with Hebrew prefixes taken off. */
export function queryWords(text: string): string[] {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w));
  return [...new Set(words.flatMap((w) => (/[֐-׿]/.test(w) ? [w, w.replace(HE_PREFIX, '')] : [w])).filter((w) => w.length > 1))];
}

/** Share of the question's words found in the text (0 … 1). */
export function wordScore(query: string, text: string): number {
  const words = queryWords(query);
  if (words.length === 0) return 0;
  const hay = text.toLowerCase();
  // A Hebrew word and its prefix-less form count once
  const groups = new Map<string, boolean>();
  for (const w of words) {
    const key = /[֐-׿]/.test(w) ? w.replace(HE_PREFIX, '') : w;
    groups.set(key, groups.get(key) || hay.includes(w));
  }
  return [...groups.values()].filter(Boolean).length / groups.size;
}

/**
 * Score of one memory without embeddings: its own text, plus what index.md says about it (topic
 * and summary), which often uses the words a question does ("family", "work").
 */
export function indexScore(query: string, memory: { title: string; content: string }, entry?: IndexEntry): number {
  const own = wordScore(query, `${memory.title}: ${memory.content}`);
  const listed = entry ? wordScore(query, `${entry.title} ${entry.topic} ${entry.summary}`) : 0;
  return Math.max(own, listed * 0.9);
}

const hebrewShare = (s: string) => {
  const letters = s.match(/\p{L}/gu) || [];
  if (letters.length === 0) return 0;
  return letters.filter((c) => /[֐-׿]/.test(c)).length / letters.length;
};

/** The material is mostly Hebrew. */
export const mostlyHebrew = (s: string) => hebrewShare(s) > 0.5;

/**
 * The model translated: the material was mostly Hebrew but none of the facts it wrote has any
 * Hebrew in it. The caller asks again, insisting on the source language.
 */
export function lostLanguage(material: string, facts: Array<{ content: string }>): boolean {
  return facts.length > 0 && mostlyHebrew(material) && facts.every((f) => hebrewShare(f.content) === 0);
}

export const KEEP_HEBREW = 'The material is in Hebrew: write every fact (title and content) in Hebrew, exactly as the user would say it. Do not translate to English.';

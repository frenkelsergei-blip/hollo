import type { ChatThread, Conversation } from '../types';

/**
 * One search over everything you talked about: words, people and dates together, so
 * "Dana last week" finds what you and Hollo said about Dana last week, in any chat.
 * A word that names a person of a story matches the whole story; date words narrow the time.
 * Pure (used by the Chats screen, tested in scripts/test-chat-threads.cjs).
 */

const DAY = 24 * 3600_000;

export interface ChatQuery { words: string[]; from?: number; to?: number; when?: string }

function startOfDay(t: number): number { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function startOfWeek(t: number): number { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - d.getDay()); return d.getTime(); }
function startOfMonth(t: number): number { const d = new Date(startOfDay(t)); d.setDate(1); return d.getTime(); }

const DATE_PHRASES: Array<{ re: RegExp; range: (now: number) => [number, number]; label: string }> = [
  { re: /\b(?:last|previous) week\b|בשבוע שעבר|שבוע שעבר/i, range: (n) => [startOfWeek(n) - 7 * DAY, startOfWeek(n)], label: 'last week' },
  { re: /\bthis week\b|השבוע/i, range: (n) => [startOfWeek(n), n + DAY], label: 'this week' },
  { re: /\blast month\b|בחודש שעבר|חודש שעבר/i, range: (n) => { const m = startOfMonth(n); return [startOfMonth(m - DAY), m]; }, label: 'last month' },
  { re: /\bthis month\b|החודש/i, range: (n) => [startOfMonth(n), n + DAY], label: 'this month' },
  { re: /\byesterday\b|אתמול/i, range: (n) => [startOfDay(n) - DAY, startOfDay(n)], label: 'yesterday' },
  { re: /\btoday\b|היום/i, range: (n) => [startOfDay(n), n + DAY], label: 'today' },
];

const STOP = new Set(['about', 'with', 'the', 'and', 'what', 'did', 'we', 'i', 'on', 'in', 'a', 'of', 'to', 'על', 'עם', 'מה', 'של', 'את']);

export function parseChatQuery(q: string, now = Date.now()): ChatQuery {
  let text = ` ${q} `;
  let from: number | undefined; let to: number | undefined; let when: string | undefined;
  for (const p of DATE_PHRASES) {
    if (p.re.test(text)) { [from, to] = p.range(now); when = p.label; text = text.replace(p.re, ' '); break; }
  }
  const words = text.toLowerCase().split(/[\s,.;:!?"'״]+/).map((w) => w.trim()).filter((w) => w && !STOP.has(w));
  return { words, from, to, when };
}

export interface ChatHit { threadId?: string; convId: string; msgId: string; at: number; role: 'user' | 'assistant'; text: string }
export interface ChatSearchResult { hits: ChatHit[]; people: string[]; threadIds: string[] }

/** Matches newest first (at most `limit`), the people named in the query, and the stories they fall in */
export function searchChats(threads: ChatThread[], convs: Conversation[], query: ChatQuery, limit = 40): ChatSearchResult {
  const owner = new Map<string, ChatThread>();
  for (const t of threads) for (const r of t.refs) owner.set(r.msgId, t);
  const people = new Set<string>();
  for (const t of threads) for (const p of t.people) if (query.words.includes(p.toLowerCase())) people.add(p);
  const hits: ChatHit[] = [];
  if (!query.words.length && query.from === undefined) return { hits, people: [], threadIds: [] };
  for (const c of convs) {
    if (c.id === 'conv-briefings') continue;
    let story: ChatThread | undefined;
    for (const m of c.messages) {
      if (m.noise || m.resume || (m.role !== 'user' && m.role !== 'assistant')) continue;
      if (m.role === 'user') story = owner.get(m.id) || story;
      if (query.from !== undefined && (m.timestamp < query.from || m.timestamp >= (query.to ?? Infinity))) continue;
      const hay = `${m.content} ${m.topic ?? ''} ${story?.title ?? ''} ${story?.people.join(' ') ?? ''} ${story?.tags.map((x) => `#${x}`).join(' ') ?? ''}`.toLowerCase();
      if (!query.words.every((w) => hay.includes(w))) continue;
      // with only story-level words (a person, a tag), show your own questions, not every answer
      const inText = query.words.some((w) => m.content.toLowerCase().includes(w));
      if (!inText && m.role === 'assistant') continue;
      hits.push({ threadId: story?.id, convId: c.id, msgId: m.id, at: m.timestamp, role: m.role, text: m.content });
    }
  }
  hits.sort((a, b) => b.at - a.at);
  const top = hits.slice(0, limit);
  return { hits: top, people: [...people], threadIds: [...new Set(top.map((h) => h.threadId).filter((x): x is string => Boolean(x)))] };
}

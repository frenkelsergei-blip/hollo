/**
 * Memory from chat: find what Hollo remembers, change it, forget it. "What do you know about my
 * work?", "Dani's birthday is the 12th, not the 21st", "forget my old address". Pure, so it is
 * tested; connectors/builtin/memory.ts runs it on the store.
 */
import type { MemoryItem } from '../types';
import { wordScore } from './brainRecall';

const HE = /[֐-׿]/;

export interface MemoryHit {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  score: number;
}

/** The memories that match a question, best first */
export function searchMemories(memories: MemoryItem[], query: string, limit = 8): MemoryHit[] {
  const q = query.trim();
  if (!q) return [];
  return memories
    .map((m) => ({ m, score: Math.max(wordScore(q, `${m.title}: ${m.content}`), m.title.toLowerCase() === q.toLowerCase() ? 1 : 0) }))
    .filter((x) => x.score >= 0.34)
    .sort((a, b) => b.score - a.score || Number(b.m.pinned) - Number(a.m.pinned) || (b.m.updatedAt || b.m.createdAt) - (a.m.updatedAt || a.m.createdAt))
    .slice(0, limit)
    .map(({ m, score }) => ({ id: m.id, title: m.title, content: m.content.slice(0, 400), pinned: m.pinned, score: Math.round(score * 100) / 100 }));
}

/** The one memory a change means: by id, or the clear best match of its words */
export function findMemory(memories: MemoryItem[], key: string): { memory: MemoryItem } | { error: string; candidates: MemoryHit[] } {
  const k = key.trim();
  const he = HE.test(k);
  const byId = memories.find((m) => m.id === k);
  if (byId) return { memory: byId };
  const hits = searchMemories(memories, k, 5);
  if (!hits.length) return { error: he ? `לא מצאתי בזיכרון משהו על "${k}".` : `I don't remember anything about "${k}".`, candidates: [] };
  // A clear winner: the only one, or well ahead of the next
  if (hits.length === 1 || hits[0].score - hits[1].score >= 0.3 || (hits[0].score === 1 && hits[1].score < 1)) {
    return { memory: memories.find((m) => m.id === hits[0].id)! };
  }
  const list = hits.slice(0, 4).map((h) => `"${h.title}" (${h.id})`).join(', ');
  return { error: he ? `יש כמה דברים כאלה בזיכרון: ${list}. איזה מהם?` : `Several memories match: ${list}. Which one?`, candidates: hits };
}

/** The change asked for: new content (replaces), text to add, a new title, pinned or not */
export function memoryPatch(params: Record<string, unknown>): Partial<MemoryItem> | { error: string } {
  const patch: Partial<MemoryItem> = {};
  const content = params.content ?? params.newContent;
  if (content !== undefined && String(content).trim()) patch.content = String(content).trim().slice(0, 4000);
  if (params.title !== undefined && String(params.title).trim()) patch.title = String(params.title).trim().slice(0, 120);
  if (params.pinned !== undefined) patch.pinned = params.pinned === true || params.pinned === 'true';
  if (!Object.keys(patch).length && !(params.append !== undefined && String(params.append).trim())) return { error: 'What should change? Give the new content, text to add, or a title.' };
  return patch;
}

export function searchText(hits: MemoryHit[], he: boolean): string {
  if (!hits.length) return he ? 'לא מצאתי בזיכרון משהו על זה.' : 'Nothing in memory about that.';
  return hits.map((h) => `- ${h.id} "${h.title}"${h.pinned ? ' (pinned)' : ''}: ${h.content}`).join('\n');
}

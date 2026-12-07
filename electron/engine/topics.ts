import type { Conversation, HolloAppState } from '../types';
import { quickLocalComplete } from './modelRouter';

/**
 * Topic labels for one continuous conversation. After an answer arrives, Hollo names the question's
 * topic in 1–3 words (or keeps the previous one when the talk carries on), so the history can be
 * browsed by topic and day. Runs on the local model only, in the background; private chats never
 * leave the Mac for this. A question it cannot label simply has no topic.
 */
const SYSTEM = `You label the topic of a question in an ongoing chat with an assistant.
Answer with the topic only: 1 to 3 words, Title Case for English, in the language of the question, no quotes, no full stop.
If the question carries on the previous topic, answer exactly the previous topic.
Examples: "Blazers game", "Weekend plans", "Mom's birthday", "משחק של מכבי", "תכנון השבוע".`;

const busy = new Set<string>();
const tried = new Set<string>();

export function clean(label: string | null | undefined): string | null {
  if (!label) return null;
  const line = label.replace(/<think>[\s\S]*?<\/think>/g, '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const t = line.replace(/^(topic|נושא)\s*[:：-]\s*/i, '').replace(/^["'“”«»]+|["'“”«».]+$/g, '').trim();
  if (!t || t.length > 40 || t.split(/\s+/).length > 4) return null;
  return t;
}

/** Questions that have an answer after them and no topic yet (the newest few). */
export function untagged(conv: Conversation, limit = 3): number[] {
  const out: number[] = [];
  for (let i = conv.messages.length - 1; i >= 0 && out.length < limit; i--) {
    const m = conv.messages[i];
    if (m.role !== 'user' || m.topic || tried.has(m.id)) continue;
    if (conv.messages.slice(i + 1).some((n) => n.role === 'assistant')) out.unshift(i);
  }
  return out;
}

export async function tagTopics(
  getState: () => HolloAppState,
  save: (convId: string, msgId: string, topic: string) => void,
  convId: string,
): Promise<void> {
  if (busy.has(convId)) return;
  busy.add(convId);
  try {
    // a handful per pass, so an old, long conversation is labelled bit by bit, not in one burst
    for (let n = 0; n < 6; n++) {
      const state = getState();
      const conv = state.conversations.find((c) => c.id === convId);
      if (!conv) return;
      const [i] = untagged(conv, 1);
      if (i === undefined) return;
      const q = conv.messages[i];
      tried.add(q.id);
      const prev = [...conv.messages.slice(0, i)].reverse().find((m) => m.role === 'user' && m.topic)?.topic;
      const answer = conv.messages.slice(i + 1).find((m) => m.role === 'assistant')?.content || '';
      const user = `${prev ? `Previous topic: ${prev}\n` : ''}Question: ${q.content.slice(0, 500)}\nAnswer (start): ${answer.slice(0, 300)}`;
      const label = clean(await quickLocalComplete(state, SYSTEM, user, 20000));
      if (label) save(convId, q.id, label);
    }
  } finally {
    busy.delete(convId);
  }
}

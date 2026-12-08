import type { ChatMessage, HolloAppState } from '../types';
import { getStore } from '../store';
import { quickLocalComplete } from './modelRouter';
import {
  THREAD_SYSTEM, applyNotes, buildThreads, expiredNoise, findNoise, needsNotes, parseThreadNotes, resumeChips, threadTranscript,
} from './chatThreads';

/**
 * Keeps Chats' stories up to date (engine/chatThreads.ts): tidies noise, regroups questions into
 * stories, and has the local model write the notes of stories that changed. Runs when the talk has
 * paused (after topics are named) and every half hour. Never on a cloud model: if there is no local
 * model the stories still work, with topic names and no summary.
 */

let running = false;
let timer: NodeJS.Timeout | null = null;

export async function tendChatThreads(onChange: () => void, now = Date.now()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const store = getStore();
    // 1. noise: hide what went nowhere; delete what was hidden more than 30 days ago
    const noise = findNoise(store.getState().conversations, now);
    const gone = expiredNoise(store.getState().conversations, now);
    if (noise.length || gone.length) {
      store.updateState((d) => {
        for (const n of noise) {
          const m = d.conversations.find((c) => c.id === n.convId)?.messages.find((x) => x.id === n.msgId);
          if (m && !m.keep) m.noise = { at: now, why: n.why };
        }
        for (const g of gone) {
          const c = d.conversations.find((x) => x.id === g.convId);
          if (c) c.messages = c.messages.filter((m) => m.id !== g.msgId);
        }
      });
    }
    // 2. stories
    store.updateState((d) => { d.chatThreads = buildThreads(d.conversations, d.chatThreads || [], now); });
    onChange();
    // 3. notes for up to three stories that changed (one model call each)
    for (const t of needsNotes(store.getState().chatThreads || [], now).slice(0, 3)) {
      const state = store.getState();
      const open = (t.open || []).filter((o) => !o.done).map((o) => o.text);
      const user = `${t.summary ? `Notes so far: ${t.summary}\n` : ''}${open.length ? `Open before: ${open.join('; ')}\n` : ''}Exchanges:\n${threadTranscript(t, state.conversations)}`;
      const notes = parseThreadNotes(await quickLocalComplete(state, THREAD_SYSTEM, user, 45000));
      store.updateState((d) => {
        const list = d.chatThreads || [];
        const i = list.findIndex((x) => x.id === t.id);
        if (i < 0) return;
        // no usable notes: remember we tried, so it is not asked again until the story grows
        list[i] = notes ? applyNotes(list[i], notes, Date.now()) : { ...list[i], summarizedRefs: list[i].refs.length };
        d.chatThreads = buildThreads(d.conversations, list, Date.now());
      });
      onChange();
    }
  } catch (err) {
    console.warn('[chats]', err instanceof Error ? err.message : err);
  } finally {
    running = false;
  }
}

export function startChatThreads(onChange: () => void): void {
  if (timer) return;
  setTimeout(() => void tendChatThreads(onChange), 90_000);
  timer = setInterval(() => void tendChatThreads(onChange), 30 * 60_000);
}

/** Chats → Continue this chat: back in the chat the story was last in, with a card on where you were */
export function continueThread(threadId: string): HolloAppState {
  const store = getStore();
  const state = store.getState();
  const t = (state.chatThreads || []).find((x) => x.id === threadId);
  if (!t) throw new Error('This chat is no longer available.');
  const lastRef = t.refs[t.refs.length - 1];
  const convId = state.conversations.some((c) => c.id === lastRef?.convId) ? lastRef.convId : state.activeConversationId;
  const card: ChatMessage = {
    id: `msg-resume-${Date.now().toString(36)}`,
    role: 'system',
    content: `Back to: ${t.title}`,
    timestamp: Date.now(),
    resume: { threadId: t.id, title: t.title, summary: t.summary, chips: resumeChips(t), lastAt: lastRef?.at },
  };
  return store.updateState((d) => {
    const c = d.conversations.find((x) => x.id === convId);
    if (!c) return;
    // one card at a time: a newer "continue" replaces one you did not answer
    if (c.messages.at(-1)?.resume) c.messages.pop();
    c.messages.push(card);
    c.threadId = t.id;
    c.updatedAt = Date.now();
    d.activeConversationId = c.id;
  });
}

export function leaveThread(convId: string): HolloAppState {
  return getStore().updateState((d) => {
    const c = d.conversations.find((x) => x.id === convId);
    if (c) delete c.threadId;
  });
}

export function setThreadDone(threadId: string, done: boolean): HolloAppState {
  return getStore().updateState((d) => {
    const t = d.chatThreads?.find((x) => x.id === threadId);
    if (t) t.done = done || undefined;
  });
}

export function toggleThreadItem(threadId: string, itemId: string): HolloAppState {
  return getStore().updateState((d) => {
    const o = d.chatThreads?.find((x) => x.id === threadId)?.open?.find((x) => x.id === itemId);
    if (o) { o.done = !o.done || undefined; o.at = Date.now(); }
  });
}

/** Undo a tidy: the messages come back and are never tidied again */
export function restoreNoise(ids: string[]): HolloAppState {
  const want = new Set(ids);
  return getStore().updateState((d) => {
    for (const c of d.conversations) for (const m of c.messages) if (want.has(m.id) && m.noise) { delete m.noise; m.keep = true; }
    d.chatThreads = buildThreads(d.conversations, d.chatThreads || []);
  });
}

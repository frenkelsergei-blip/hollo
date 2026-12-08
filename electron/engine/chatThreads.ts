import type { ChatMessage, ChatThread, Conversation, NoiseReason, ThreadOpenItem } from '../types';

/**
 * Chats as stories. Every question you ask gets a short topic label (engine/topics.ts); here the
 * questions are gathered into stories, one per subject, across days and across chats, so Chats can
 * show "Athens trip in June: 4 chats, with Dana, 1 thing open" instead of a list of sessions.
 * The second brain then writes each story's summary, people, tags and open things (local model), and
 * stories that share a person or a tag are linked.
 *
 * It also tidies noise: a message you stopped before any answer, a "test", the same message sent
 * twice. Those are hidden from the chat, from search and from memory, kept 30 days (Undo), then deleted.
 *
 * Everything here except the model call is pure, so it is tested (scripts/test-chat-threads.cjs).
 */

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** A message is only judged once it has had time to get its answer */
export const NOISE_AFTER_MS = 10 * MIN;
/** Tidied messages are kept this long (for Undo), then deleted */
export const NOISE_KEEP_MS = 30 * DAY;

const TEST_WORDS = /^(?:test(?:ing)?|טסט|בדיקה|ניסיון|asdf|\.+|\?+|!+)$/i;

const norm = (s: string): string => s.toLowerCase().replace(/[\s‏‎]+/g, ' ').replace(/[.!?,…"'״׳]+$/g, '').trim();

/** The chats that hold stories: not the morning briefings, not empty ones */
export function storyConversations(convs: Conversation[]): Conversation[] {
  return convs.filter((c) => c.id !== 'conv-briefings' && c.messages.some((m) => m.role === 'user'));
}

function answeredAt(msgs: ChatMessage[], i: number): boolean {
  for (let j = i + 1; j < msgs.length; j++) {
    if (msgs[j].role === 'user') return false;
    if (msgs[j].role === 'assistant' && !msgs[j].resume) return true;
  }
  return false;
}

/** Messages that went nowhere, oldest first. Never one that got a real answer, never a fresh one. */
export function findNoise(convs: Conversation[], now: number): Array<{ convId: string; msgId: string; why: NoiseReason }> {
  const out: Array<{ convId: string; msgId: string; why: NoiseReason }> = [];
  for (const c of convs) {
    const msgs = c.messages;
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      if (m.role !== 'user' || m.noise || m.keep || now - m.timestamp < NOISE_AFTER_MS) continue;
      if (m.images?.length || m.files?.length) continue;
      const text = norm(m.content);
      const answered = answeredAt(msgs, i);
      const next = msgs[i + 1];
      let why: NoiseReason | null = null;
      if (!text) why = 'stray';
      else if (TEST_WORDS.test(text)) why = 'test';
      else if (m.stopped && !answered) why = 'stopped';
      else if (!answered && next?.role === 'user' && next.timestamp - m.timestamp < 5 * MIN) {
        const n = norm(next.content);
        if (n === text || (text.length >= 6 && (n.startsWith(text) || text.startsWith(n)))) why = 'sent_twice';
        else if (text.length < 4 && next.timestamp - m.timestamp < MIN) why = 'stray';
      }
      if (!why) continue;
      out.push({ convId: c.id, msgId: m.id, why });
      // the answer to a "test" is noise too
      if (why === 'test') {
        for (let j = i + 1; j < msgs.length && msgs[j].role !== 'user'; j++) {
          if (msgs[j].role === 'assistant' && !msgs[j].noise && !msgs[j].keep) out.push({ convId: c.id, msgId: msgs[j].id, why: 'test_reply' });
        }
      }
    }
  }
  return out;
}

/** Tidied messages older than NOISE_KEEP_MS, to delete for good */
export function expiredNoise(convs: Conversation[], now: number): Array<{ convId: string; msgId: string }> {
  const out: Array<{ convId: string; msgId: string }> = [];
  for (const c of convs) for (const m of c.messages) if (m.noise && now - m.noise.at > NOISE_KEEP_MS) out.push({ convId: c.id, msgId: m.id });
  return out;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Which story a question belongs to: the one you continued, else its topic, else its chat */
function keyOf(m: ChatMessage, lastTopic: string | undefined, conv: Conversation): string {
  if (m.threadId) return `thread:${m.threadId}`;
  const topic = m.topic || lastTopic;
  if (topic) return `topic:${norm(topic)}`;
  return `conv:${conv.id}`;
}

/**
 * Gather questions into stories. Existing stories keep their id, summary and open things; a story
 * absorbs any key it already owns, so a story renamed by the model or merged keeps its questions.
 */
export function buildThreads(convs: Conversation[], existing: ChatThread[] = [], now = Date.now()): ChatThread[] {
  const byKey = new Map<string, ChatThread>();
  const byId = new Map<string, ChatThread>();
  const result: ChatThread[] = [];
  for (const t of existing) {
    const copy: ChatThread = { ...t, keys: [...t.keys], refs: [] };
    result.push(copy);
    byId.set(t.id, copy);
    for (const k of t.keys) byKey.set(k, copy);
  }
  for (const c of storyConversations(convs)) {
    let lastTopic: string | undefined;
    for (const m of c.messages) {
      if (m.role !== 'user' || m.noise) continue;
      if (m.topic) lastTopic = m.topic;
      const key = keyOf(m, lastTopic, c);
      let t = key.startsWith('thread:') ? byId.get(key.slice(7)) : byKey.get(key);
      if (!t) {
        const title = m.topic || lastTopic || (c.title && c.title !== 'New Conversation' ? c.title : m.content.replace(/\s+/g, ' ').slice(0, 48));
        const id = `thread-${hash(key).toString(36)}`;
        t = byId.get(id) || { id, title, keys: [], color: hash(key) % 5, tags: [], people: [], createdAt: m.timestamp, updatedAt: m.timestamp, refs: [] };
        if (!byId.has(id)) { result.push(t); byId.set(id, t); }
      }
      if (!key.startsWith('thread:') && !t.keys.includes(key)) { t.keys.push(key); byKey.set(key, t); }
      t.refs.push({ convId: c.id, msgId: m.id, at: m.timestamp });
    }
  }
  const out = result.filter((t) => t.refs.length > 0);
  for (const t of out) {
    t.refs.sort((a, b) => a.at - b.at);
    t.createdAt = Math.min(t.createdAt || Infinity, t.refs[0].at);
    t.updatedAt = Math.max(t.refs[t.refs.length - 1].at, t.open?.reduce((a, o) => Math.max(a, o.at), 0) ?? 0);
  }
  void now;
  return linkThreads(out).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Stories that share a person or a tag are linked (at most 3 links each, newest stories first). */
export function linkThreads(threads: ChatThread[]): ChatThread[] {
  const people = (t: ChatThread) => new Set(t.people.map(norm));
  for (const t of threads) {
    const mine = people(t);
    const links: Array<{ threadId: string; why: string; at: number }> = [];
    for (const o of threads) {
      if (o.id === t.id) continue;
      const who = o.people.find((p) => mine.has(norm(p)));
      const tag = !who ? o.tags.find((x) => t.tags.some((y) => norm(x) === norm(y))) : undefined;
      if (who) links.push({ threadId: o.id, why: `also with ${who}`, at: o.updatedAt });
      else if (tag) links.push({ threadId: o.id, why: `also #${tag.replace(/^#/, '')}`, at: o.updatedAt });
    }
    t.links = links.sort((a, b) => b.at - a.at).slice(0, 3).map(({ threadId, why }) => ({ threadId, why }));
  }
  return threads;
}

/** How many separate chats a story spans: sittings more than 3 hours apart count as separate */
export function sittings(t: ChatThread): number {
  let n = 0;
  let last = -Infinity;
  for (const r of t.refs) {
    if (r.at - last > 3 * 60 * MIN) n++;
    last = r.at;
  }
  return n;
}

// ---------- the second brain's notes on a story ----------

export const THREAD_SYSTEM = [
  'You keep notes on one subject from a person\'s chats with their assistant.',
  'Read the exchanges and answer with JSON only, in this shape:',
  '{"title": "...", "summary": "...", "people": ["..."], "tags": ["..."], "open": [{"text": "...", "why": "..."}], "done": ["..."]}',
  'title: 2 to 5 words naming the subject, like "Athens trip in June" or "יום הולדת של דנה".',
  'summary: at most 2 short sentences with what is known or decided so far (dates, numbers, choices). No advice.',
  'people: names of other people or groups involved (not the user, not the assistant). Empty if none.',
  'tags: 1 or 2 one-word tags in lower case, like travel, family, work, home, health, money.',
  'open: things the user still means to do or decide, at most 3, each at most 8 words; why = at most 8 words of context. Empty if none.',
  'done: open things from the "Open before" list that the exchanges show are finished.',
  'Write in the language the user writes in.',
].join(' ');

export interface ThreadNotes { title?: string; summary?: string; people: string[]; tags: string[]; open: Array<{ text: string; why?: string }>; done: string[] }

const strList = (v: unknown, max: number, len: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x && x.length <= len).slice(0, max) : [];

/** The model's answer, cleaned. null when it is not usable. */
export function parseThreadNotes(raw: string | null | undefined): ThreadNotes | null {
  if (!raw) return null;
  const json = raw.replace(/<think>[\s\S]*?<\/think>/g, '').match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  let o: Record<string, unknown>;
  try { o = JSON.parse(json); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const title = typeof o.title === 'string' ? o.title.trim().replace(/^["'“]+|["'”.]+$/g, '') : '';
  const summary = typeof o.summary === 'string' ? o.summary.trim() : '';
  const open = Array.isArray(o.open)
    ? o.open.map((x) => (typeof x === 'string' ? { text: x } : x && typeof x === 'object' ? { text: String((x as { text?: unknown }).text ?? ''), why: typeof (x as { why?: unknown }).why === 'string' ? String((x as { why: string }).why) : undefined } : null))
      .filter((x): x is { text: string; why?: string } => Boolean(x && x.text.trim() && x.text.length <= 120)).slice(0, 3)
    : [];
  return {
    title: title && title.length <= 60 && title.split(/\s+/).length <= 7 ? title : undefined,
    summary: summary && summary.length <= 400 ? summary : undefined,
    people: strList(o.people, 6, 40),
    tags: strList(o.tags, 2, 20).map((t) => t.replace(/^#/, '').toLowerCase()),
    open,
    done: strList(o.done, 6, 120),
  };
}

const similar = (a: string, b: string): boolean => {
  const x = norm(a); const y = norm(b);
  return x === y || (x.length > 8 && (x.includes(y) || y.includes(x)));
};

/** Put the model's notes on a story: open things you ticked stay ticked, new ones are added once. */
export function applyNotes(t: ChatThread, notes: ThreadNotes, now: number): ChatThread {
  const open: ThreadOpenItem[] = (t.open || []).map((o) => (notes.done.some((d) => similar(d, o.text)) ? { ...o, done: true } : o));
  for (const n of notes.open) {
    if (open.some((o) => similar(o.text, n.text))) continue;
    open.push({ id: `open-${hash(t.id + n.text).toString(36)}`, text: n.text, why: n.why, at: now });
  }
  return {
    ...t,
    title: notes.title || t.title,
    summary: notes.summary || t.summary,
    people: notes.people.length ? notes.people : t.people,
    tags: notes.tags.length ? notes.tags : t.tags,
    open: open.filter((o) => !o.done || now - o.at < 14 * DAY).slice(-6),
    summarizedAt: now,
    summarizedRefs: t.refs.length,
  };
}

/** The exchanges of a story as text for the model (newest last, within a budget) */
export function threadTranscript(t: ChatThread, convs: Conversation[], budget = 3500, maxQuestions = 12): string {
  const lines: string[] = [];
  for (const r of t.refs.slice(-maxQuestions)) {
    const c = convs.find((x) => x.id === r.convId);
    if (!c) continue;
    const i = c.messages.findIndex((m) => m.id === r.msgId);
    if (i < 0) continue;
    const day = new Date(r.at).toISOString().slice(0, 10);
    lines.push(`[${day}] User: ${c.messages[i].content.slice(0, 400)}`);
    for (let j = i + 1; j < c.messages.length && c.messages[j].role !== 'user'; j++) {
      const a = c.messages[j];
      if (a.role === 'assistant' && !a.noise && !a.resume) { lines.push(`Assistant: ${a.content.slice(0, 300)}`); break; }
    }
  }
  let text = lines.join('\n');
  while (text.length > budget && lines.length > 2) { lines.shift(); text = lines.join('\n'); }
  return text;
}

/** Stories whose notes are behind: new questions since the last summary, quiet for a while (newest first) */
export function needsNotes(threads: ChatThread[], now: number, quietMs = 15 * MIN): ChatThread[] {
  return threads.filter((t) => (t.summarizedRefs ?? 0) < t.refs.length && now - t.updatedAt > quietMs);
}

/** What the model is told when you continue a story, so the answer carries on from there */
export function threadContextBlock(t: ChatThread, convs: Conversation[]): string {
  const open = (t.open || []).filter((o) => !o.done).map((o) => `- ${o.text}${o.why ? ` (${o.why})` : ''}`).join('\n');
  return [
    `The user is continuing an earlier subject: "${t.title}" (first talked about ${new Date(t.createdAt).toISOString().slice(0, 10)}).`,
    t.summary ? `What is known so far: ${t.summary}` : '',
    t.people.length ? `People involved: ${t.people.join(', ')}.` : '',
    open ? `Still open:\n${open}` : '',
    `Earlier exchanges on it:\n${threadTranscript(t, convs, 2500, 8)}`,
    'Carry on from there without retelling it all.',
  ].filter(Boolean).join('\n');
}

/** The chips on the "Back to an earlier chat" card */
export function resumeChips(t: ChatThread): string[] {
  const open = (t.open || []).filter((o) => !o.done).length;
  return [...t.people.slice(0, 2), open ? `${open} thing${open > 1 ? 's' : ''} open` : '', `${sittings(t)} chat${sittings(t) > 1 ? 's' : ''}`].filter(Boolean);
}

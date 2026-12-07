/**
 * Short spoken phrases (greetings, "one moment", "done") without the parrot effect. Pure: the
 * caller keeps the history and passes it in.
 *
 * - The same phrase never comes back while it is among the last few used of its kind.
 * - The user's name is said at most once in four phrases.
 * - No greeting if one was spoken in the last 30 minutes.
 */
export interface PhraseHistory {
  /** Last phrases used, per kind (templates), newest last */
  recent: Record<string, string[]>;
  /** Whether each of the last phrases spoken said the name, newest last */
  named: boolean[];
  lastGreetingAt: number;
}

export const GREETING_GAP_MS = 30 * 60_000;

export function newPhraseHistory(): PhraseHistory {
  return { recent: {}, named: [], lastGreetingAt: Number.NEGATIVE_INFINITY };
}

export const isGreetingKind = (kind: string) => kind.startsWith('greeting_') || kind === 'call_open';

/** Removes "{name}" with the comma or space around it: "Yes, {name}?" → "Yes?" */
export function withoutName(template: string): string {
  return template
    .replace(/,\s*\{name\}/g, '')
    .replace(/\{name\},\s*/g, '')
    .replace(/\s*\{name\}/g, '')
    .replace(/\s+([?.!,])/g, '$1')
    .trim();
}

/**
 * The kind actually spoken. Tapping the character opens with a greeting; when you were greeted in
 * the last 30 minutes it answers with a short "Yes?" instead of staying silent (silence after a tap
 * looked like Hollo was broken). Greetings on opening the app still stay quiet.
 */
export function spokenKind(kind: string, history: PhraseHistory, now: number): string {
  return kind === 'call_open' && now - history.lastGreetingAt < GREETING_GAP_MS ? 'wake' : kind;
}

export function choosePhrase(
  kind: string,
  set: string[],
  name: string,
  history: PhraseHistory,
  now: number,
  rand: () => number = Math.random
): string | null {
  if (set.length === 0) return null;
  if (isGreetingKind(kind) && now - history.lastGreetingAt < GREETING_GAP_MS) return null;
  const recent = history.recent[kind] || [];
  const avoid = new Set(recent.slice(-Math.min(set.length - 1, 4)));
  const fresh = set.filter((t) => !avoid.has(t));
  const pool = fresh.length ? fresh : set;
  const template = pool[Math.floor(rand() * pool.length) % pool.length];
  // The name: at most once in four phrases, and only if there is one
  const sayName = Boolean(name) && template.includes('{name}') && !history.named.slice(-3).some(Boolean);
  const text = sayName ? template.replace(/\{name\}/g, name) : withoutName(template);
  history.recent[kind] = [...recent, template].slice(-6);
  history.named = [...history.named, sayName].slice(-6);
  if (isGreetingKind(kind)) history.lastGreetingAt = now;
  return text;
}

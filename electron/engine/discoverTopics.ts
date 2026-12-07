import type { FeedItem } from '../connectors/builtin/feeds';
import type { DiscoverAction, UserProfile } from '../types';

export interface DiscoverTopic {
  label: string;
  query: string;
  terms: string[];
  sports?: boolean;
}

const AI = ['ai', 'artificial intelligence', 'בינה מלאכותית', 'llm', 'openai', 'chatgpt', 'codex', 'anthropic', 'claude', 'gemini', 'machine learning', 'אנתרופיק', 'צ אט ג י פי טי'];
const SPORTS = ['sports', 'football', 'soccer', 'basketball', 'nba', 'uefa', 'premier league', 'sports news', 'ספורט', 'כדורגל', 'כדורסל', 'ליגת העל', 'ליגת האלופות', 'יורוליג', 'הפודיום', 'ברצלונה', 'מונדיאל', 'שערים', 'הדרבי', 'גרנד סלאם'];
const WORLD = ['world news', 'international news', 'foreign affairs', 'geopolitics', 'חדשות חוץ', 'חדשות העולם', 'גאופוליטיקה'];
const TOPICS: DiscoverTopic[] = [
  { label: 'AI', query: 'artificial intelligence OR ChatGPT OR Claude OR Gemini', terms: AI },
  { label: 'OpenAI', query: 'OpenAI OR ChatGPT OR Codex', terms: ['openai', 'chatgpt', 'codex', 'אופן איי'] },
  { label: 'Claude', query: 'Anthropic OR "Claude AI"', terms: ['anthropic', 'claude', 'קלוד', 'קלאוד'] },
  { label: 'Gemini', query: 'Google Gemini AI', terms: ['gemini', 'google deepmind', 'ג׳מיני', 'גמיני', 'ג’מיני', "ג'מיני", 'ג׳מינה', "ג'מינה"] },
  { label: 'Sports', query: 'חדשות ספורט כדורגל כדורסל', terms: SPORTS, sports: true },
  { label: 'World news', query: 'חדשות חוץ OR חדשות העולם', terms: WORLD },
];

/** Broad interests typed in the profile: one literal term ("tech") matched almost nothing */
const BROAD_TOPICS: DiscoverTopic[] = [
  { label: 'Tech', query: 'technology news gadgets', terms: ['tech', 'technology', 'gadget', 'iphone', 'apple', 'macbook', 'android', 'samsung', 'google', 'microsoft', 'nvidia', 'chip', 'review', 'hands on', 'טכנולוגיה', 'גאדג', 'אייפון', 'אפל', 'מחשב'] },
  { label: 'Gaming', query: 'video games news', terms: ['gaming', 'game', 'games', 'playstation', 'ps5', 'xbox', 'nintendo', 'switch 2', 'steam', 'gameplay', 'trailer', 'גיימינג', 'משחק', 'משחקים', 'פלייסטיישן'] },
  { label: 'Coding', query: 'software development programming', terms: ['coding', 'programming', 'developer', 'javascript', 'typescript', 'python', 'react', 'github', 'vs code', 'cursor', 'תכנות', 'פיתוח', 'מתכנת'] },
];

const RELATED_TOPICS = [
  { label: 'AI agents', parents: ['AI', 'Claude', 'Gemini', 'OpenAI', 'coding'], query: '"AI agents" OR "coding agents"', terms: ['ai agents', 'coding agent', 'coding agents', 'סוכני בינה מלאכותית', 'אייג נטים'] },
  { label: 'Open-source AI', parents: ['AI', 'Claude', 'Gemini', 'OpenAI', 'tech'], query: 'open source AI models', terms: ['open source ai', 'open weight model', 'open weight models', 'local llm', 'llama', 'ollama'] },
  { label: 'Model releases', parents: ['AI', 'Claude', 'Gemini', 'OpenAI'], query: 'AI model releases LLM', terms: ['model release', 'new ai model', 'model launch', 'llm release', 'השקת מודל'] },
  { label: 'Football transfers', parents: ['Sports'], query: 'חדשות כדורגל העברות OR football transfers', terms: ['football transfers', 'transfer window', 'חלון ההעברות', 'העברות'], sports: true },
  { label: 'Champions League', parents: ['Sports'], query: 'Champions League OR ליגת האלופות', terms: ['champions league', 'ליגת האלופות'], sports: true },
  { label: 'International relations', parents: ['World news'], query: 'geopolitics diplomacy international relations', terms: ['international relations', 'geopolitics', 'diplomacy', 'יחסים בינלאומיים', 'גאופוליטיקה', 'דיפלומטיה'] },
  { label: 'Space technology', parents: ['tech', 'World news', 'AI'], query: 'space technology satellite launch', terms: ['space technology', 'satellite launch', 'space exploration', 'שיגור לוויין', 'חקר החלל'] },
];

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

interface MemoryLike {
  title: string;
  category?: string;
}

const KNOWN = () => [...TOPICS, ...BROAD_TOPICS, ...RELATED_TOPICS];

/**
 * Topics from what the Brain knows: the titles of interests and goals memories ("Interested in
 * Formula 1" → Formula 1), and known topics the written portrait mentions. At most 8, never one
 * you skipped.
 */
export function brainTopics(memories: MemoryLike[], portrait: string | undefined, skipped: string[] = []): DiscoverTopic[] {
  const out: DiscoverTopic[] = [];
  const skip = new Set(skipped.map(normalize));
  const add = (topic: DiscoverTopic) => {
    const key = normalize(topic.label);
    if (key && !skip.has(key) && !out.some((t) => normalize(t.label) === key)) out.push(topic);
  };
  for (const m of memories) {
    if (m.category !== 'interests' && m.category !== 'goals') continue;
    const label = m.title
      .replace(/^(?:interested in|interest(?:s)?:|likes?|loves?|enjoys?|into|fan of|follows?|wants? to (?:learn|get better at)|learning|goal:|goals?:)\s+/i, '')
      .replace(/^(?:מתעניין|מתעניינת|אוהב|אוהבת|מחובר ל|רוצה ללמוד)\s+(?:ב|את\s+)?/, '')
      .replace(/[.!]+$/, '')
      .trim();
    if (!label || label.split(/\s+/).length > 4 || label.length > 40) continue;
    const key = normalize(label);
    const known = KNOWN().find((t) => normalize(t.label) === key || t.terms.some((term) => normalize(term) === key));
    add(known || { label, query: label, terms: [label] });
  }
  const text = ` ${normalize(portrait || '')} `;
  if (text.trim()) {
    for (const t of [...TOPICS, ...BROAD_TOPICS]) {
      if (t.terms.some((term) => normalize(term).length > 3 && text.includes(` ${normalize(term)} `))) add(t);
    }
  }
  return out.slice(0, 8);
}

export function discoverTopics(
  profile: UserProfile,
  memories: MemoryLike[] = [],
  /** Topics from Discover packs that are on (Settings → Plugins) */
  packs: Array<string | { label: string; query: string; terms?: string[] }> = []
): DiscoverTopic[] {
  const teams = (profile.teams || []).map(({ name, nameHe }) => {
    const aliases = [name, nameHe || ''];
    if (normalize(name) === 'ac milan') aliases.push('milan', 'מילאן');
    if (normalize(name) === 'real madrid') aliases.push('ריאל מדריד');
    if (normalize(name) === 'portland trail blazers') aliases.push('trail blazers', 'פורטלנד');
    if (normalize(name) === 'maccabi haifa') aliases.push('מכבי חיפה');
    return { label: name, query: nameHe || name, terms: aliases.filter(Boolean), sports: true };
  });
  const typed = String(profile.interests || '').split(/[,;\n،]/).map((part) => part.trim()).filter(Boolean);
  const own = packs.filter((p): p is { label: string; query: string; terms?: string[] } => typeof p !== 'string')
    .map((p) => ({ label: p.label, query: p.query, terms: p.terms?.length ? p.terms : [p.label] }));
  const interests = [...typed, ...packs.filter((p): p is string => typeof p === 'string')].map((label) => {
    const key = normalize(label);
    const known = [...TOPICS, ...BROAD_TOPICS, ...RELATED_TOPICS].find((topic) => normalize(topic.label) === key)
      || [...TOPICS].reverse().find(({ terms }) => terms.some((term) => normalize(term) === key));
    return known || { label, query: label, terms: [label] };
  });
  // What you typed comes first; what the Brain learned adds to it
  const learned = brainTopics(memories, profile.portrait?.text, profile.discover?.skippedTopics);
  return [...new Map([...learned, ...teams, ...interests, ...own].map((topic) => [normalize(topic.label), topic])).values()];
}

export function canSuggestDiscoverTopic(profile: UserProfile, now = Date.now()) {
  return now - (profile.discover?.lastTopicPromptAt || 0) >= 7 * 86_400_000;
}

export function suggestedDiscoverTopics(profile: UserProfile, topics = discoverTopics(profile)) {
  if (!canSuggestDiscoverTopic(profile)) return [];
  const followed = new Set(topics.map(({ label }) => normalize(label)));
  const skipped = new Set(profile.discover?.skippedTopics?.map(normalize));
  return RELATED_TOPICS.filter(({ label, parents }) =>
    !followed.has(normalize(label)) && !skipped.has(normalize(label)) &&
    parents.some((parent) => followed.has(normalize(parent)) || (parent === 'Sports' && topics.some((topic) => topic.sports))));
}

export function novelDiscoverTopic(profile: UserProfile, value: unknown, topics = discoverTopics(profile)) {
  if (!canSuggestDiscoverTopic(profile) || typeof value !== 'string') return;
  const label = value.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '&+.-]{1,54}$/u.test(label) || label.split(/\s+/).length > 6) return;
  const key = normalize(label);
  if (topics.some((topic) => normalize(topic.label) === key) || profile.discover?.skippedTopics?.some((skip) => normalize(skip) === key)) return;
  return label;
}

function cleanTopic(value: unknown) {
  return typeof value === 'string' ? value.replace(/[\s]+/g, ' ').trim().slice(0, 70) : '';
}

export function discoverPreferencePatch(profile: UserProfile, action: DiscoverAction, now = Date.now()): Partial<UserProfile> | undefined {
  const existing = profile.discover || {};
  const topic = cleanTopic(action?.topic);
  if (action?.type === 'more' || action?.type === 'hide') {
    if (typeof action.url !== 'string' || action.url.length > 2048 || !/^https?:\/\//i.test(action.url)) return;
    const author = cleanTopic(action.author) || undefined;
    const feedback = [...(existing.feedback || []).filter(({ url }) => url !== action.url), { url: action.url, topic: topic || undefined, author, vote: action.type }].slice(-200);
    return { discover: { ...existing, feedback } };
  }
  if (!topic || /[,;،]/.test(topic)) return;
  if (action?.type === 'skip') {
    const skippedTopics = [...(existing.skippedTopics || []).filter((label) => normalize(label) !== normalize(topic)), topic].slice(-100);
    return { discover: { ...existing, skippedTopics, lastTopicPromptAt: now } };
  }
  if (action?.type !== 'follow') return;
  const interests = (profile.interests || '').split(/[,;\n،]/).map((part) => part.trim()).filter(Boolean);
  if (!interests.some((label) => normalize(label) === normalize(topic))) interests.push(topic);
  return {
    interests: interests.join(', '),
    discover: { ...existing, lastTopicPromptAt: action.suggested ? now : existing.lastTopicPromptAt },
  };
}

function contains(haystack: string, terms: string[]) {
  return terms.some((term) => haystack.includes(` ${normalize(term)} `));
}

export function matchesDiscoverTopic(topic: DiscoverTopic, text: string) {
  return contains(` ${normalize(text)} `, topic.terms);
}

type ScoredItem = FeedItem & { topic?: string; sports?: boolean; score: number };

export function selectDiscoverFeeds(
  items: FeedItem[], topics: DiscoverTopic[], now = Date.now(),
  semantic?: Map<string, DiscoverTopic>, pool = false,
): ScoredItem[] {
  const seen = new Set<string>();
  const providers = new Map<string, number>();
  return items.flatMap((item) => {
    const title = ` ${normalize(item.title)} `;
    const author = ` ${normalize(item.author || '')} `;
    const body = ` ${normalize((item.excerpt || '').slice(0, 450))} `;
    if (contains(title + author, ['for kids', 'nursery rhymes', 'cocomelon', 'baby shark', 'kids songs', 'kids tv', 'ילדים קטנים', 'שירי ילדים', 'שירים לילדים', 'סרטונים לילדים', 'ערוץ הילדים', 'לימוד לילדים', 'דיג דיג דוג', 'לולי'])) return [];
    if (item.source === 'rss' && /^(?:originally (?:aired|published)|from the archives|rerun|rebroadcast)\b/i.test((item.excerpt || '').trim()) &&
        /\b20[0-9]{2}\b/.test((item.excerpt || '').slice(0, 105))) {
      const originalYear = Number((item.excerpt || '').slice(0, 105).match(/\b20[0-9]{2}\b/)?.[0]);
      if (originalYear < new Date(now).getFullYear()) return [];
    }
    const date = Date.parse(item.published || '');
    if (item.source === 'youtube' && Number.isFinite(date) && (date > now || date < now - 14 * 86_400_000)) return [];
    const matches = topics.flatMap((topic) => {
      const score = (contains(title, topic.terms) ? 5 : 0) + (contains(author, topic.terms) ? 3 : 0) + (contains(body, topic.terms) ? 2 : 0);
      return score ? [{ topic, score }] : [];
    });
    const classified = semantic?.get(item.url);
    if (classified && !matches.some(({ topic }) => topic === classified)) matches.push({ topic: classified, score: 5 });
    matches.sort((a, b) => b.score - a.score || a.topic.terms.length - b.topic.terms.length);
    const match = matches[0];
    // Your own subscriptions and follows always count — a topic match ranks them higher, but a terse
    // headline no longer hides a channel you chose. Only unrequested news needs a topic match.
    if (topics.length && !match && item.source === 'rss' && !item.libraryPriority && !item.explicitFollow && !item.accountFeed) return [];
    // New beats old: up to 8 points over the first week, and a penalty after two weeks
    const ageDays = Number.isFinite(date) ? (now - date) / 86_400_000 : 3;
    const freshness = ageDays > 14 ? -4 : Math.max(0, 8 - ageDays * (8 / 7));
    const score = (match?.score || 0) + (item.explicitFollow ? 2 : 0) + (item.libraryPriority || 0) + freshness;
    return [{ item: { ...item, topic: match?.topic.label, sports: matches.some(({ topic }) => topic.sports), score }, date }];
  }).sort((a, b) => b.item.score - a.item.score || (b.date || 0) - (a.date || 0)).flatMap(({ item }) => {
    if (seen.has(item.url)) return [];
    const author = item.author?.toLowerCase();
    const key = author ? `${item.source}:${author}` : undefined;
    const count = key ? providers.get(key) || 0 : 0;
    if (count >= (pool ? 8 : item.source === 'rss' ? 3 : 6)) return [];
    if (key) providers.set(key, count + 1);
    seen.add(item.url);
    return [item];
  });
}

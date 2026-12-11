/**
 * "For you today": Hollo looks at what is happening today and at what it knows about the user
 * (interests, teams, city, family schedule, the brain's portrait and notes) and suggests a few
 * things worth knowing or doing. Refreshed every few hours in the background.
 */
import { getStore } from '../store';
import { searchGoogleNewsRss } from '../connectors/builtin/webSearch';
import { fetchFeedsDigest } from '../connectors/builtin/feeds';
import { executeConnectorAction } from '../connectors/registry';
import { quickComplete } from './modelRouter';
import { myDay } from '../extensions';
import { assistantNameOf } from './persona';

export interface Recommendation {
  title: string;
  why: string;
  kind: 'watch' | 'read' | 'do' | 'plan' | 'listen' | 'remind';
  url?: string;
  /** What to ask Hollo when the user taps it */
  prompt?: string;
}

export interface RecommendationSet {
  items: Recommendation[];
  at: number;
  lang: 'he' | 'en';
  /** The teams and topics these suggestions were built from (shown to the user) */
  basis?: string[];
}

const KINDS = ['watch', 'read', 'do', 'plan', 'listen', 'remind'];

export function userWritesHebrew(): boolean {
  const s = getStore().getState();
  if (s.appearance?.uiLanguage === 'he') return true;
  const mine = s.conversations
    .flatMap((c) => c.messages)
    .filter((m) => m.role === 'user')
    .slice(-30)
    .map((m) => m.content)
    .join(' ');
  const he = (mine.match(/[֐-׿]/g) || []).length;
  const en = (mine.match(/[A-Za-z]/g) || []).length;
  return mine ? he > en * 0.5 : s.profile?.newsEdition === 'he';
}

/** Teams and interests from the profile, mixed so one team doesn't crowd out everything else. */
export function profileTopics(): Array<{ label: string; query: string }> {
  const p = getStore().getState().profile;
  const teams = (p?.teams || []).map((t) => ({ label: t.name, query: t.nameHe || t.name }));
  const interests = String(p?.interests || '')
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => ({ label: x, query: x }));
  const mixed: Array<{ label: string; query: string }> = [];
  for (let i = 0; i < Math.max(teams.length, interests.length); i += 1) {
    if (teams[i]) mixed.push(teams[i]);
    if (interests[i]) mixed.push(interests[i]);
  }
  return mixed.slice(0, 8);
}

async function gather(): Promise<{ context: string; links: Array<{ title: string; url: string }>; basis: string[] }> {
  const s = getStore().getState();
  const p = s.profile;
  const blocks: string[] = [];
  const links: Array<{ title: string; url: string }> = [];
  const today = new Date();
  blocks.push(`Today is ${today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, now ${today.toTimeString().slice(0, 5)}.`);

  const about = [
    p.city && `Lives in ${p.city}`,
    p.role && `Works as ${p.role}${p.workplace ? ` at ${p.workplace}` : ''}`,
    p.household && `Household: ${p.household}`,
    p.teams?.length && `Follows: ${p.teams.map((t) => t.name).join(', ')}`,
    p.interests && `Interests: ${p.interests}`,
    p.about,
    p.portrait?.text,
  ].filter(Boolean);
  // Interests and goals first: project pages are long and used to fill most of the prompt.
  // Health notes stay out — this prompt can go to a cloud model.
  const order = ['interests', 'goals', 'preferences', 'routine', 'family', 'work', 'projects'];
  const notes = s.memories
    .filter((m) => order.includes(String(m.category)))
    .sort((a, b) => order.indexOf(String(a.category)) - order.indexOf(String(b.category)))
    .slice(0, 25)
    .map((m) => `- ${m.title}: ${String(m.content).replace(/\s+/g, ' ').slice(0, 300)}`);
  blocks.push(`About the user:\n${about.join('\n')}${notes.length ? `\nFrom Hollo's brain:\n${notes.join('\n')}` : ''}`);

  // Weather
  const w = await executeConnectorAction('weather', 'get_weather', { city: p.city || undefined }).catch(() => null);
  if (w?.ok) blocks.push(`Weather: ${w.summary}`);

  // Your calendar and open tasks (from an extension's calendar source, when there is one)
  const day = await myDay(s, false);
  if (day?.live) {
    // The local date: after midnight here the UTC date is still yesterday
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const ev = day.events.filter((e) => !e.date || e.date === iso).map((e) => `${e.time || ''} ${e.title}`.trim());
    blocks.push(`Calendar today: ${ev.join('; ') || 'nothing'}\nOpen tasks: ${day.tasks.slice(0, 10).map((t) => t.title).join('; ') || 'none'}`);
  }

  // Fresh headlines on every team and interest (mixed, so one team doesn't take over)
  const topics = profileTopics();
  const news = await Promise.all(topics.map((t) => searchGoogleNewsRss(t.query, 3, 1).catch(() => [])));
  topics.forEach((t, i) => {
    if (news[i].length === 0) return;
    blocks.push(`Fresh news about "${t.label}":\n${news[i].map((n) => `- ${n.title}${n.published ? ` (${n.published})` : ''} <${n.url}>`).join('\n')}`);
    news[i].forEach((n) => links.push({ title: n.title, url: n.url }));
  });

  // Official Feeds plugin (YouTube channels/session, X feed, Podcasts/RSS) when enabled
  if (s.connectorEnabled.feeds) {
    const feedCfg = s.connectorConfigs.feeds || {};
    const feedItems = await fetchFeedsDigest({ ...feedCfg, useSignedInX: false }).catch(() => []);
    if (feedItems.length > 0) {
      blocks.push(
        `Fresh items from sources the user chose to follow in Hollo:\n${feedItems
          .slice(0, 12)
          .map((f) => `- [${f.source.toUpperCase()}] ${f.author ? `${f.author}: ` : ''}${f.title}${f.published ? ` (published ${f.published})` : ''} <${f.url}>`)
          .join('\n')}`
      );
      feedItems.forEach((f) => links.push({ title: f.title, url: f.url }));
    }
  }
  return { context: blocks.join('\n\n'), links, basis: topics.map((t) => t.label) };
}

function parse(raw: string | null, links: Array<{ title: string; url: string }>): Recommendation[] {
  if (!raw) return [];
  try {
    const json = raw.match(/\{[\s\S]*\}/)?.[0];
    const parsed = json ? (JSON.parse(json) as { items?: Recommendation[] }) : { items: [] };
    const allowed = new Set(links.map((l) => l.url));
    return (parsed.items || [])
      .filter((r) => r && r.title && r.why)
      .slice(0, 5)
      .map((r) => ({
        title: String(r.title).slice(0, 90),
        why: String(r.why).slice(0, 180),
        kind: (KINDS.includes(r.kind) ? r.kind : 'do') as Recommendation['kind'],
        url: r.url && allowed.has(r.url) ? r.url : undefined, // only links Hollo actually found
        prompt: r.prompt ? String(r.prompt).slice(0, 200) : undefined,
      }));
  } catch {
    return [];
  }
}

let cache: RecommendationSet | null = null;
let inflight: Promise<RecommendationSet> | null = null;

/** The profile changed: the next request builds fresh suggestions (and one starts right away). */
/** The suggestions already computed, if any. Never waits for a model. */
export function cachedRecommendations(): RecommendationSet | null {
  return cache;
}

export function invalidateRecommendations(): void {
  cache = null;
  if (!inflight) void getRecommendations(true).catch(() => undefined);
}

export async function getRecommendations(force = false): Promise<RecommendationSet> {
  if (!force && cache && Date.now() - cache.at < 3 * 3600_000) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    const he = userWritesHebrew();
    const { context, links, basis } = await gather();
    const system = [
      `You are ${assistantNameOf(getStore().getState())}, a thoughtful personal assistant. Suggest 3 to 5 things for the user TODAY, based only on the material given.`,
      'Good suggestions are specific and timely: a match of their team today and when, a news story on a topic they follow, something the weather is perfect for, a gap in the family schedule, a step toward one of their goals or projects.',
      'Spread the suggestions across DIFFERENT teams and topics the user follows — never more than one suggestion about the same team or topic.',
      'For watch, read, and listen picks, use a stated profile interest, followed team, or explicitly followed feed as the reason. A household member’s activity is not evidence of the user’s media interests.',
      'Never invent events, times or facts that are not in the material. Do not repeat the family calendar back as suggestions unless you add something useful.',
      'At least two of the suggestions must be things to do, plan or be reminded of today (kind do, plan or remind).',
      `Write in ${he ? 'Hebrew' : 'English'}. Titles max 8 words; "why" is one short sentence saying why it fits the user.`,
      'Reply with ONLY JSON: {"items":[{"title":"...","why":"...","kind":"watch|read|do|plan|listen|remind","url":"<a link from the material, optional>","prompt":"<what the user could ask Hollo to follow up, optional>"}]}',
    ].join('\n');
    // One local try, then the cloud: two slow local tries took longer than anyone waits for a card
    const response = await quickComplete(getStore().getState(), system, context, 60000, 'local', (text) => parse(text, links).length > 0, {
      localTries: 1,
      internalContext: true,
    });
    const items = parse(response, links);
    // Nothing came back (model offline or slow): try again in 10 minutes, not in 3 hours
    const at = items.length ? Date.now() : Date.now() - 3 * 3600_000 + 10 * 60_000;
    cache = { items, at, lang: he ? 'he' : 'en', basis };
    return cache;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

let timer: NodeJS.Timeout | null = null;
/** Keep suggestions fresh in the background (every 3 hours while Hollo runs). */
export function startRecommendationRefresher(onFresh: (set: RecommendationSet) => void): void {
  if (timer) return;
  const run = () => getRecommendations(true).then(onFresh).catch((err) => console.error('[Hollo for-you]', err));
  setTimeout(run, 2 * 60_000);
  timer = setInterval(run, 3 * 3600_000);
}

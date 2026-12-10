/**
 * Movies & TV: what's new and popular on the streaming services you have, where a title is
 * streaming in your country, and what's like something you enjoyed. Data from TMDB (free API key;
 * its where-to-watch data comes from JustWatch). Works with any service, Netflix to Apple TV+.
 */
import { HolloConnector } from '../types';

const API = 'https://api.themoviedb.org/3';

type Kind = 'movie' | 'tv';
type Title = { id: number; media_type?: string; title?: string; name?: string; release_date?: string; first_air_date?: string; vote_average?: number; overview?: string };
type Provider = { provider_id: number; provider_name: string };

export const DEFAULT_SERVICES = 'Netflix, Apple TV+, Amazon Prime Video, Disney Plus';

/** "Netflix, Apple TV+" → provider ids, matching TMDB's names loosely. Pure, for tests. */
export function matchProviders(wanted: string, providers: Provider[]): Provider[] {
  const norm = (s: string) => s.toLowerCase().replace(/\+/g, ' plus').replace(/[^a-z0-9]+/g, ' ').trim();
  return wanted
    .split(/[,\n]/)
    .map((w) => norm(w))
    .filter(Boolean)
    .map((w) => providers.find((p) => norm(p.provider_name) === w) || providers.find((p) => norm(p.provider_name).startsWith(w)) || providers.find((p) => norm(p.provider_name).includes(w)))
    .filter((p, i, all): p is Provider => Boolean(p) && all.findIndex((q) => q?.provider_id === p!.provider_id) === i);
}

const nameOf = (t: Title) => t.title || t.name || '?';
const yearOf = (t: Title) => (t.release_date || t.first_air_date || '').slice(0, 4);
const line = (t: Title, kind?: Kind) => `${nameOf(t)}${yearOf(t) ? ` (${yearOf(t)})` : ''}${kind || t.media_type ? ` · ${(kind || t.media_type) === 'tv' ? 'series' : 'movie'}` : ''}${t.vote_average ? ` · ★${t.vote_average.toFixed(1)}` : ''}`;

function client(config: Record<string, unknown>) {
  const key = String(config.apiKey || '').trim();
  const language = String(config.language || 'en-US').trim() || 'en-US';
  const region = (String(config.region || 'US').trim() || 'US').toUpperCase();
  const get = async <T>(path: string, query: Record<string, string | number> = {}): Promise<T> => {
    if (!key) throw new Error('Add a TMDB API key in Connections → Movies & TV.');
    const u = new URL(API + path);
    // A v4 read token is a long JWT and goes in the header; a v3 key goes in the query
    const bearer = key.length > 60;
    for (const [k, v] of Object.entries({ language, ...query, ...(bearer ? {} : { api_key: key }) })) u.searchParams.set(k, String(v));
    const res = await fetch(u, { headers: bearer ? { Authorization: `Bearer ${key}` } : {} });
    if (res.status === 401) throw new Error('TMDB did not accept the API key.');
    if (!res.ok) throw new Error(`TMDB answered ${res.status}`);
    return (await res.json()) as T;
  };
  return { get, region };
}

const providerCache = new Map<string, Provider[]>();
async function providersFor(get: ReturnType<typeof client>['get'], region: string): Promise<Provider[]> {
  const hit = providerCache.get(region);
  if (hit) return hit;
  const [m, t] = await Promise.all([
    get<{ results: Provider[] }>('/watch/providers/movie', { watch_region: region }),
    get<{ results: Provider[] }>('/watch/providers/tv', { watch_region: region }),
  ]);
  const all = [...m.results, ...t.results].filter((p, i, a) => a.findIndex((q) => q.provider_id === p.provider_id) === i);
  providerCache.set(region, all);
  return all;
}

async function findTitle(get: ReturnType<typeof client>['get'], query: string): Promise<(Title & { media_type: Kind }) | null> {
  const r = await get<{ results: Title[] }>('/search/multi', { query, include_adult: 'false' });
  const hit = r.results.find((t) => t.media_type === 'movie' || t.media_type === 'tv');
  return (hit as Title & { media_type: Kind }) || null;
}

export const streamingGuideConnector: HolloConnector = {
  id: 'streaming_guide',
  name: 'Movies & TV',
  category: 'media',
  tier: 'official',
  description: 'What’s new and popular on the streaming services you have, where a movie or series is streaming, and what’s like something you loved. Powered by TMDB (free API key from themoviedb.org).',
  configSchema: [
    { key: 'apiKey', label: 'TMDB API key', type: 'password', placeholder: 'themoviedb.org → Settings → API (free)' },
    { key: 'services', label: 'Your streaming services', type: 'text', placeholder: DEFAULT_SERVICES },
    { key: 'region', label: 'Country (2 letters)', type: 'text', placeholder: 'US, IL, GB…' },
    { key: 'language', label: 'Title language (one locale code)', type: 'text', placeholder: 'he-IL or en-US' },
  ],
  actions: [
    { name: 'new_on_my_services', permission: 'read', description: 'New and popular movies and series on your services', paramsSchema: { kind: 'movie|tv?', days: 'number?', service: 'string?' } },
    { name: 'trending', permission: 'read', description: 'What everyone is watching this week' },
    { name: 'where_to_watch', permission: 'read', description: 'Where a movie or series is streaming in your country', paramsSchema: { title: 'string' } },
    { name: 'like_this', permission: 'read', description: 'Movies or series like one you name', paramsSchema: { title: 'string' } },
  ],
  promptInstructions: () => [
    '- connector="streaming_guide", action="new_on_my_services", params={"kind":"tv|movie","service":"Netflix?"} — What\'s new on the user\'s streaming services.',
    '- connector="streaming_guide", action="trending", params={} — Trending movies and shows this week.',
    '- connector="streaming_guide", action="where_to_watch", params={"title":"..."} — Which service streams a title in their country.',
    '- connector="streaming_guide", action="like_this", params={"title":"..."} — Recommendations like a title (combine with connector="netflix" history when they ask what to watch).',
  ],
  async healthCheck(config) {
    if (!String(config.apiKey || '').trim()) return { status: 'disconnected', detail: 'Add a free TMDB API key' };
    try {
      const { get, region } = client(config);
      const mine = matchProviders(String(config.services || DEFAULT_SERVICES), await providersFor(get, region));
      return { status: 'online', detail: `${region} · ${mine.map((p) => p.provider_name).join(', ') || 'no services matched'}` };
    } catch (err) {
      return { status: 'error', detail: err instanceof Error ? err.message : 'TMDB error' };
    }
  },
  async execute(action, params, config) {
    try {
      const { get, region } = client(config);
      if (action === 'new_on_my_services') {
        const services = String(params.service || config.services || DEFAULT_SERVICES);
        const mine = matchProviders(services, await providersFor(get, region));
        if (!mine.length) return { ok: false, summary: `None of “${services}” streams in ${region} according to TMDB.` };
        const days = Math.min(365, Math.max(7, Number(params.days) || 60));
        const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
        const today = new Date().toISOString().slice(0, 10);
        const kinds: Kind[] = params.kind === 'movie' ? ['movie'] : params.kind === 'tv' ? ['tv'] : ['tv', 'movie'];
        const lists = await Promise.all(
          kinds.map(async (kind) => {
            const dateKey = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
            const r = await get<{ results: Title[] }>(`/discover/${kind}`, {
              watch_region: region,
              with_watch_providers: mine.map((p) => p.provider_id).join('|'),
              with_watch_monetization_types: 'flatrate',
              [`${dateKey}.gte`]: since,
              [`${dateKey}.lte`]: today,
              sort_by: 'popularity.desc',
              'vote_count.gte': 5,
            });
            return { kind, items: r.results.slice(0, 10) };
          })
        );
        const text = lists.map((l) => `${l.kind === 'tv' ? 'Series' : 'Movies'}:\n${l.items.map((t) => `- ${line(t, l.kind)}`).join('\n') || '- nothing new'}`).join('\n');
        return { ok: true, summary: `New on ${mine.map((p) => p.provider_name).join(', ')} (${region}, last ${days} days):\n${text}`, data: lists };
      }
      if (action === 'trending') {
        const r = await get<{ results: Title[] }>('/trending/all/week');
        const items = r.results.filter((t) => t.media_type === 'movie' || t.media_type === 'tv').slice(0, 15);
        return { ok: true, summary: `Trending this week:\n${items.map((t) => `- ${line(t)}`).join('\n')}`, data: items };
      }
      if (action === 'where_to_watch' || action === 'like_this') {
        const query = String(params.title || '').trim();
        if (!query) return { ok: false, summary: 'Which movie or series?' };
        const t = await findTitle(get, query);
        if (!t) return { ok: false, summary: `I couldn't find “${query}” on TMDB.` };
        if (action === 'where_to_watch') {
          const r = await get<{ results: Record<string, { flatrate?: Provider[]; rent?: Provider[]; buy?: Provider[] }> }>(`/${t.media_type}/${t.id}/watch/providers`);
          const here = r.results[region];
          if (!here) return { ok: true, summary: `${line(t)} isn't streaming in ${region} right now.` };
          const names = (list?: Provider[]) => (list || []).map((p) => p.provider_name).join(', ');
          const parts = [here.flatrate?.length && `Streaming on ${names(here.flatrate)}`, here.rent?.length && `rent on ${names(here.rent)}`, here.buy?.length && `buy on ${names(here.buy)}`].filter(Boolean);
          return { ok: true, summary: `${line(t)}: ${parts.join('; ') || 'not available'} (${region}).`, data: here };
        }
        const r = await get<{ results: Title[] }>(`/${t.media_type}/${t.id}/recommendations`);
        const items = r.results.slice(0, 10);
        return { ok: true, summary: `Like ${nameOf(t)}:\n${items.map((x) => `- ${line(x, t.media_type)}`).join('\n') || '- nothing found'}`, data: items };
      }
      return { ok: false, summary: `Unknown Movies & TV action: ${action}` };
    } catch (err) {
      return { ok: false, summary: err instanceof Error ? err.message : 'TMDB error' };
    }
  },
};

import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { getWidgetData } from '../../engine/widgetData';
import { discoverTopics } from '../../engine/discoverTopics';
import { pluginDiscoverTopics } from '../../engine/plugins';
import { allPlugins } from '../localPlugins';

interface DiscoverStory {
  title: string;
  source?: string;
  topic?: string;
  url?: string;
  published?: string;
}

/**
 * Discover for chat: lets Hollo answer questions about the user's personalized reading feed
 * and followed topics ("What's new in Discover?", "Any AI stories in my feed today?").
 * Gated by the Discover app (plugins.ts).
 */
export const discoverConnector: HolloConnector = {
  id: 'discover',
  name: 'Discover',
  category: 'media',
  tier: 'core',
  description: 'Your personalized Discover reading feed and followed topics — ask Hollo what is new or filter stories by topic.',
  sidebarView: { id: 'discover', label: 'Discover' },
  configSchema: [],
  actions: [
    {
      name: 'get_stories',
      permission: 'read',
      description: 'Read top stories and feed items currently in the user’s Discover feed, optionally filtered by topic or keyword',
      paramsSchema: { topic: 'string?', limit: 'number?' },
    },
    {
      name: 'list_topics',
      permission: 'read',
      description: 'List the topics the user is currently following in Discover',
    },
  ],
  promptInstructions: () => [
    'When the user asks what is new in Discover, what is in their reading feed, or for stories on the topics they follow, use discover.get_stories (pass topic to narrow down) or discover.list_topics. Share the titles and links cleanly; do not invent articles.',
  ],
  async healthCheck() {
    const state = getStore().getState();
    const count = discoverTopics(state.profile, state.memories, pluginDiscoverTopics(state, allPlugins())).length;
    return { status: 'online', detail: count ? `${count} followed topics` : 'Ready' };
  },
  async execute(action, params) {
    const state = getStore().getState();
    if (action === 'list_topics') {
      const topics = discoverTopics(state.profile, state.memories, pluginDiscoverTopics(state, allPlugins())).map((t) => ({
        label: t.label,
        sports: Boolean(t.sports),
      }));
      return {
        ok: true,
        summary: topics.length ? `Following ${topics.length} topics: ${topics.slice(0, 10).map((t) => t.label).join(', ')}` : 'No Discover topics followed yet.',
        data: topics,
      };
    }
    if (action === 'get_stories') {
      const topicFilter = String(params.topic || '').trim().toLowerCase();
      const limit = Math.min(15, Math.max(1, Number(params.limit) || 8));
      const [newsRes, feedsRes] = await Promise.all([
        getWidgetData('discoverNews', {}).catch(() => null),
        getWidgetData('discoverFeeds', {}).catch(() => null),
      ]);
      const newsItems = Array.isArray(newsRes?.data)
        ? (newsRes.data as Array<{ title?: string; source?: string; topic?: string; url?: string; published?: string }>)
        : [];
      const feedData = feedsRes?.data as { items?: Array<{ title?: string; author?: string; source?: string; url?: string; published?: string }> } | undefined;
      const feedItems = Array.isArray(feedData?.items) ? feedData.items : [];
      const combined: DiscoverStory[] = [
        ...newsItems.map((i) => ({
          title: String(i.title || '').trim(),
          source: i.source || undefined,
          topic: i.topic || undefined,
          url: i.url || undefined,
          published: i.published || undefined,
        })),
        ...feedItems.map((i) => ({
          title: String(i.title || '').trim(),
          source: i.author || i.source || undefined,
          topic: i.source || undefined,
          url: i.url || undefined,
          published: i.published || undefined,
        })),
      ].filter((s) => Boolean(s.title));

      const filtered = topicFilter
        ? combined.filter((s) => `${s.topic || ''} ${s.title} ${s.source || ''}`.toLowerCase().includes(topicFilter))
        : combined;
      const seen = new Set<string>();
      const unique = filtered.filter((s) => {
        const key = (s.url || s.title).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, limit);

      return {
        ok: true,
        summary: unique.length
          ? `${unique.length} Discover stor${unique.length === 1 ? 'y' : 'ies'}${topicFilter ? ` matching “${params.topic}”` : ''}: ${unique.slice(0, 4).map((s) => s.title).join(' | ')}`
          : topicFilter
            ? `No stories in Discover matching “${params.topic}” right now.`
            : 'No stories loaded in Discover right now.',
        data: unique,
      };
    }
    return { ok: false, summary: `Unknown discover action: ${action}` };
  },
};

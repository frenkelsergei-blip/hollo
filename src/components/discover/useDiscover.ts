import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiscoverPreferences } from '../../types/hollo';

export const DISCOVER_SOURCES = ['youtube', 'x', 'rss', 'news'] as const;
export type DiscoverSource = typeof DISCOVER_SOURCES[number];
export interface DiscoverItem {
  source: DiscoverSource;
  title: string;
  url: string;
  author?: string;
  published?: string;
  publishedLabel?: string;
  thumb?: string;
  duration?: string;
  excerpt?: string;
  topic?: string;
  sports?: boolean;
  score?: number;
  accountFeed?: boolean;
}

function httpUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function useDiscover(enabled: boolean, profileKey: string, preferences?: DiscoverPreferences) {
  const [feeds, setFeeds] = useState<DiscoverItem[]>([]);
  const [news, setNews] = useState<DiscoverItem[]>([]);
  const [insights, setInsights] = useState<{ key: string; additional: DiscoverItem[]; suggestion?: string }>();
  const [updatedAt, setUpdatedAt] = useState<number>();
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  /** "3 podcast feeds didn't load…" */
  const [feedNote, setFeedNote] = useState<string>();
  const run = useRef(0);
  const refresh = useCallback(async (force = false) => {
    if (!enabled || !window.hollo) return;
    const token = ++run.current;
    setLoading(true);
    setFailed(false);
    const results = await Promise.all([
      window.hollo.widgetData('discoverFeeds', { profileKey }, force).then((res) => {
        if (res.ok && run.current === token) {
          setFeeds((res.data as { items?: DiscoverItem[] }).items || []);
          setFeedNote((res.data as { failedNote?: string }).failedNote);
        }
        return res.ok;
      }).catch(() => false),
      window.hollo.widgetData('discoverNews', { profileKey }, force).then((res) => {
        if (res.ok && run.current === token) setNews((res.data as DiscoverItem[]).map((item) => ({ ...item, source: 'news' })));
        return res.ok;
      }).catch(() => false),
    ]);
    if (run.current === token) {
      setLoading(false);
      setFailed(results.some((ok) => !ok));
      if (results.some(Boolean)) setUpdatedAt(Date.now());
      void window.hollo.widgetData('discoverInsights', { profileKey }).then((res) => {
        if (run.current !== token || !res.ok || !res.data) return;
        const result = res.data as { additional?: DiscoverItem[]; suggestion?: string };
        setInsights({ key: profileKey, additional: result.additional || [], suggestion: result.suggestion });
      }).catch(() => undefined);
    }
  }, [enabled, profileKey]);

  useEffect(() => {
    if (!enabled || !window.hollo) {
      setLoading(false);
      return;
    }
    void refresh();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const interval = window.setInterval(onFocus, 15 * 60_000);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      ++run.current;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [enabled, refresh]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    const votes = new Map<string, number>();
    const hidden = new Set<string>();
    for (const entry of preferences?.feedback || []) {
      const url = httpUrl(entry.url);
      if (url && entry.vote === 'hide') hidden.add(url);
      const key = entry.topic ? `topic:${entry.topic}` : entry.author ? `author:${entry.author}` : undefined;
      if (key) votes.set(key, (votes.get(key) || 0) + (entry.vote === 'more' ? 3 : -1));
    }
    const now = Date.now();
    const rank = (item: DiscoverItem) => {
      const published = Date.parse(item.published || '');
      const freshness = Number.isFinite(published) ? Math.max(0, 5 - (now - published) / 86_400_000) : 1;
      const adjustment = (votes.get(`topic:${item.topic}`) || 0) + (votes.get(`author:${item.author}`) || 0);
      const bonus = Math.min(8, Math.max(-4, adjustment));
      return (item.score ?? (item.topic ? 6 + freshness : freshness)) + bonus;
    };
    const candidates = [...feeds, ...news, ...(insights?.key === profileKey ? insights.additional : [])];
    const groups = DISCOVER_SOURCES.map((source) => candidates.flatMap((item) => {
      if (item.source !== source || !item.title?.trim()) return [];
      const url = httpUrl(item.url);
      if (!url || hidden.has(url) || seen.has(url)) return [];
      seen.add(url);
      return [{ ...item, url, thumb: httpUrl(item.thumb) }];
    }).sort((a, b) => rank(b) - rank(a)));
    const mixed: DiscoverItem[] = [];
    while (groups.some((group) => group.length)) {
      const earlierTopics = new Set(mixed.slice(-3).map(({ topic }) => topic).filter(Boolean));
      const row = groups.flatMap((group) => {
        if (!group.length) return [];
        const varied = group.findIndex((item, index) => index < 4 && (!item.topic || !earlierTopics.has(item.topic)));
        return group.splice(Math.max(0, varied), 1);
      });
      mixed.push(...row.sort((a, b) => rank(b) - rank(a)));
    }
    return mixed;
  }, [feeds, news, insights, preferences, profileKey]);

  const showSuggestion = Date.now() - (preferences?.lastTopicPromptAt || 0) >= 7 * 86_400_000;
  const suggestion = showSuggestion && insights?.key === profileKey ? insights.suggestion : undefined;
  return { items, loading, failed, refresh, updatedAt, suggestion, feedNote };
}

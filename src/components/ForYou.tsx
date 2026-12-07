import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarClock, Headphones, Newspaper, RefreshCw, Sparkles, Tv, Zap, ChevronRight } from 'lucide-react';
import { isHebrewText } from './PrivateInboxCard';

interface Recommendation {
  title: string;
  why: string;
  kind: 'watch' | 'read' | 'do' | 'plan' | 'listen' | 'remind';
  url?: string;
  prompt?: string;
}
interface RecommendationSet {
  items: Recommendation[];
  at: number;
  lang: 'he' | 'en';
  /** Teams and topics the suggestions were built from */
  basis?: string[];
}

/** tint = the older themes' wash; tone = the Studio glyph tone (rose, sage, sand, lilac). */
const KIND: Record<Recommendation['kind'], { icon: React.FC<{ className?: string; strokeWidth?: number }>; tint: string; tone: string }> = {
  watch: { icon: Tv, tint: '#f87171', tone: 'rose' },
  read: { icon: Newspaper, tint: '#60a5fa', tone: 'lilac' },
  do: { icon: Zap, tint: '#fbbf24', tone: 'sand' },
  plan: { icon: CalendarClock, tint: '#a78bfa', tone: 'sage' },
  listen: { icon: Headphones, tint: '#f472b6', tone: 'rose' },
  remind: { icon: Bell, tint: '#2dd4bf', tone: 'sage' },
};

let memo: RecommendationSet | null = null;

const profileKey = (s: { profile?: { teams?: Array<{ name: string }>; interests?: string } } | null | undefined) =>
  JSON.stringify([(s?.profile?.teams || []).map((t) => t.name), s?.profile?.interests || '']);

/** The suggestions Hollo prepares in the background (shared memo, refreshed every 30 min and when your interests change). */
export function useForYou() {
  const [set, setSet] = useState<RecommendationSet | null>(memo);
  const [loading, setLoading] = useState(!memo);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const res = await window.hollo?.widgetData('foryou', {}, force);
      if (res?.ok && res.data) {
        memo = res.data as RecommendationSet;
        setSet(memo);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30 * 60_000);
    // The background refresh (every 3 hours) pushes new suggestions: show them right away
    const unsub = window.hollo?.onRecommendations?.((fresh) => {
      memo = fresh as RecommendationSet;
      setSet(memo);
    });
    return () => {
      clearInterval(t);
      unsub?.();
    };
  }, [load]);

  // You changed your teams or interests: Hollo rebuilds the suggestions, so show the new ones
  useEffect(() => {
    let last: string | null = null;
    void window.hollo?.getState?.().then((s) => {
      if (last === null) last = profileKey(s);
    });
    const unsub = window.hollo?.onStateChanged?.((s) => {
      const key = profileKey(s);
      if (last !== null && key !== last) {
        memo = null;
        setSet(null);
        void load();
      }
      last = key;
    });
    return () => unsub?.();
  }, [load]);

  return { set, loading, load };
}

const act = (r: Recommendation, onSendPrompt?: (prompt: string) => void) => {
  if (r.url) window.open(r.url, '_blank', 'noopener');
  else if (r.prompt) onSendPrompt?.(r.prompt);
};

/** Dashboard phone card: the top suggestion as the card's figure (concept "For you today" glance card). */
export const ForYouGlance: React.FC = () => {
  const { set, loading } = useForYou();
  const items = set?.items || [];
  const top = items[0];
  const rtl = set?.lang === 'he';
  if (!top) return <div className="dash-muted">{loading ? 'Loading…' : 'No suggestions yet'}</div>;
  return (
    <div className="dash-glance-body">
      <strong className="dash-figure__value" data-long="true" dir={rtl ? 'rtl' : 'auto'}>
        {top.title}
      </strong>
      <span className="dash-figure__detail" dir={rtl ? 'rtl' : 'auto'}>
        {top.why}
      </span>
      {items.length > 1 && (
        <div className="dash-data">
          <span>
            {items.length - 1} more idea{items.length === 2 ? '' : 's'}
          </span>
        </div>
      )}
    </div>
  );
};

/** "For you today": suggestions Hollo prepares in the background from your interests and today's world. */
export const ForYou: React.FC<{ onSendPrompt?: (prompt: string) => void; bare?: boolean; activitiesOnly?: boolean; onEditInterests?: () => void }> = ({ onSendPrompt, bare, activitiesOnly, onEditInterests }) => {
  const { set, loading, load } = useForYou();

  // The dashboard card lists five ideas, Home's suggestions three activities
  const items = (set?.items || []).filter((item) => !activitiesOnly || ['do', 'plan', 'remind'].includes(item.kind)).slice(0, activitiesOnly ? 3 : 5);
  const rtl = set?.lang === 'he';
  const basis = set?.basis || [];
  const body = (
    <div className="flex flex-col" dir={rtl ? 'rtl' : 'ltr'}>
      {!activitiesOnly && basis.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5 text-[11px] pt-0.5 pb-2 mb-0.5"
          dir="ltr"
          style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--rule, var(--border-subtle))' }}
        >
          <span>Based on</span>
          {basis.map((b) => (
            <span key={b} className="px-2 py-0.5 rounded-full font-medium" style={{ background: 'var(--paper, var(--pill-bg))', color: 'var(--text-secondary)' }} dir="auto">
              {b}
            </span>
          ))}
          {onEditInterests && (
            <button type="button" onClick={onEditInterests} className="cursor-pointer font-semibold hover:underline" style={{ color: 'var(--accent-primary)' }}>
              Edit ›
            </button>
          )}
        </div>
      )}
      {loading && items.length === 0 &&
        [0, 1, 2].map((i) => (
          <div key={i} className="h-[48px] my-1 rounded-xl animate-pulse" style={{ background: 'var(--pill-bg)', animationDelay: `${i * 120}ms` }} />
        ))}
      {!loading && !items.length && (
        <p className="dash-muted">
          {activitiesOnly ? 'No suggestions for today yet.' : 'No suggestions yet.'}{' '}
          <button type="button" className="cursor-pointer font-semibold hover:underline" style={{ color: 'var(--accent-primary)' }} onClick={() => void load(true)}>
            Try again
          </button>
        </p>
      )}
      {items.map((r, i) => {
        const k = KIND[r.kind] || KIND.do;
        const Icon = k.icon;
        const clickable = Boolean(r.url || (r.prompt && onSendPrompt));
        const rowRtl = isHebrewText(r.title);
        return (
          <button
            key={`${r.title}-${i}`}
            type="button"
            disabled={!clickable}
            onClick={() => act(r, onSendPrompt)}
            dir={rowRtl ? 'rtl' : 'ltr'}
            className="orion-foryou-row w-full flex items-center gap-3 px-2 py-2 rounded-xl text-start transition-all enabled:cursor-pointer"
            style={{ ['--tint' as string]: k.tint, ['--dir' as string]: rowRtl ? '225deg' : '135deg' } as React.CSSProperties}
          >
            <span className="dash-glyph orion-foryou-glyph" data-tone={k.tone} aria-hidden="true">
              <Icon strokeWidth={1.6} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                {r.title}
              </span>
              <span className="block text-[11.5px] leading-snug mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {r.why}
              </span>
            </span>
            {clickable && <ChevronRight className={`w-4 h-4 shrink-0 opacity-50 ${rowRtl ? 'rotate-180' : ''}`} />}
          </button>
        );
      })}
    </div>
  );

  if (bare) return body;
  return (
    <div className="w-full glass-panel rounded-2xl p-4 space-y-3 text-start">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide orion-foryou-title" style={{ color: 'var(--accent-primary)' }}>
          <Sparkles className="w-4 h-4" />
          For you today
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="opacity-60 hover:opacity-100 cursor-pointer disabled:opacity-30"
          title="Think again"
          aria-label="Refresh suggestions"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {body}
    </div>
  );
};

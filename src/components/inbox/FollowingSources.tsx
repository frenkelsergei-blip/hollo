import React, { useMemo, useState } from 'react';
import { Headphones, Newspaper, PlayCircle, Sparkles, X } from 'lucide-react';
import type { HolloAppState } from '../../types/hollo';
import { parseXHandleList, xHandlesOf } from '../../../electron/engine/automationSettings';
import { TagChipInput, shortChipLabel, splitTagString } from '../TagChipInput';
import { onPhone } from './InboxFiles';
import { useI18n } from '../../i18n';

/** Counts every followed X handle, YouTube channel, podcast feed/show, and news RSS feed. */
export function countFollowedSources(state: HolloAppState): number {
  const xSet = new Set<string>();
  for (const r of state.automations || []) {
    for (const h of xHandlesOf(r.xProfile)) xSet.add(h.toLowerCase());
  }
  const feeds = (state.connectorConfigs?.feeds || {}) as Record<string, unknown>;
  const yt = splitTagString(String(feeds.youtubeChannels || '')).length;
  const manualPods = splitTagString(String(feeds.podcastFeeds || ''));
  const appleShows = Array.isArray(feeds.applePodcastShows)
    ? (feeds.applePodcastShows as Array<{ feedUrl?: string }>).map((s) => s.feedUrl || '').filter(Boolean)
    : splitTagString(String(feeds.applePodcastFeeds || ''));
  const pods = new Set([...manualPods, ...appleShows]).size;
  const news = new Set([
    ...splitTagString(String(feeds.newsFeeds || '')),
    ...splitTagString(String(feeds.rssFeeds || '')),
  ]).size;
  return xSet.size + yt + pods + news;
}

/**
 * Transparent, one-place editor for every non-chat source Hollo follows:
 * X (Twitter) profiles, YouTube channels, Podcasts, and News/RSS feeds.
 * No comma-separated guesswork — every source is a removable chip with instant + Add.
 */
export const FollowingSources: React.FC<{
  state: HolloAppState;
  onOpenConnections?: () => void;
}> = ({ state, onOpenConnections }) => {
  const { lang } = useI18n();
  const isHe = lang === 'he';
  const phone = onPhone();
  const [busy, setBusy] = useState<string>('');
  const [error, setError] = useState<string>('');

  const feeds = (state.connectorConfigs?.feeds || {}) as Record<string, unknown>;
  const xRules = useMemo(() => (state.automations || []).filter((r) => Boolean(r.xProfile)), [state.automations]);
  const xHandles = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of xRules) {
      for (const h of xHandlesOf(r.xProfile)) {
        const k = h.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          out.push(`@${h}`);
        }
      }
    }
    return out;
  }, [xRules]);

  const ytChannels = useMemo(() => splitTagString(String(feeds.youtubeChannels || '')), [feeds.youtubeChannels]);
  const manualPods = useMemo(() => splitTagString(String(feeds.podcastFeeds || '')), [feeds.podcastFeeds]);
  const appleShows = useMemo<Array<{ name: string; feedUrl: string }>>(() => {
    if (Array.isArray(feeds.applePodcastShows)) {
      return (feeds.applePodcastShows as Array<{ name?: string; feedUrl?: string }>)
        .filter((s) => Boolean(s.feedUrl))
        .map((s) => ({ name: s.name || shortChipLabel(s.feedUrl!), feedUrl: s.feedUrl! }));
    }
    return splitTagString(String(feeds.applePodcastFeeds || '')).map((url) => ({
      name: shortChipLabel(url),
      feedUrl: url,
    }));
  }, [feeds.applePodcastShows, feeds.applePodcastFeeds]);
  const newsFeeds = useMemo(() => {
    const merged = [...splitTagString(String(feeds.newsFeeds || '')), ...splitTagString(String(feeds.rssFeeds || ''))];
    const seen = new Set<string>();
    return merged.filter((u) => {
      const k = u.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [feeds.newsFeeds, feeds.rssFeeds]);

  const saveFeeds = async (key: string, patch: Record<string, unknown>) => {
    setBusy(key);
    setError('');
    try {
      const nextCfg = { ...feeds, ...patch };
      await window.hollo?.updateConnector('feeds', true, nextCfg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setBusy('');
    }
  };

  const updateXHandles = async (nextWithAt: string[]) => {
    setBusy('x');
    setError('');
    try {
      const nextClean = parseXHandleList(nextWithAt);
      const nextSet = new Set(nextClean.map((h) => h.toLowerCase()));
      const prevSet = new Set(xHandles.map((h) => h.replace(/^@/, '').toLowerCase()));
      const added = nextClean.filter((h) => !prevSet.has(h.toLowerCase()));
      const removed = [...prevSet].filter((h) => !nextSet.has(h));

      // Handle removals across any existing X rules
      if (removed.length) {
        for (const r of xRules) {
          const cur = xHandlesOf(r.xProfile);
          const kept = cur.filter((h) => nextSet.has(h.toLowerCase()));
          if (kept.length === cur.length) continue;
          if (kept.length === 0) {
            await window.hollo?.deleteAutomation(r.id);
          } else {
            await window.hollo?.updateAutomation(r.id, {
              name: r.name,
              description: r.description,
              trigger: r.trigger,
              schedule: r.schedule,
              startsAt: r.startsAt,
              connectorIds: r.connectorIds,
              promptTemplate: r.promptTemplate,
              enabled: r.enabled,
              xHandles: kept,
            });
          }
        }
      }

      // Handle additions: append to the first existing X rule or create a clean multi-handle rule
      if (added.length) {
        const target = xRules[0];
        if (target) {
          const merged = parseXHandleList([...xHandlesOf(target.xProfile), ...added]);
          await window.hollo?.updateAutomation(target.id, {
            name: target.name,
            description: target.description,
            trigger: target.trigger,
            schedule: target.schedule,
            startsAt: target.startsAt,
            connectorIds: target.connectorIds,
            promptTemplate: target.promptTemplate,
            enabled: target.enabled,
            xHandles: merged,
          });
        } else {
          await window.hollo?.addAutomation({
            name: isHe ? 'מעקב X' : 'X Watch',
            description: isHe ? 'עדכונים על פוסטים חדשים מהחשבונות במעקב' : 'Updates on new posts from followed X accounts',
            trigger: 'schedule',
            schedule: '0 */2 * * *',
            connectorIds: ['feeds'],
            promptTemplate: '',
            enabled: true,
            xHandles: added,
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update X profiles.');
    } finally {
      setBusy('');
    }
  };

  const removeAppleShow = async (feedUrl: string) => {
    const remaining = appleShows.filter((s) => s.feedUrl !== feedUrl);
    await saveFeeds('podcasts', {
      applePodcastShows: remaining,
      applePodcastFeeds: remaining.map((s) => s.feedUrl).join(', '),
    });
  };

  const xSignedIn = Boolean(state.connectorEnabled?.feeds && feeds.useSignedInX);

  return (
    <div className="ib-sources-grid">
      {phone && (
        <p className="ib-note">
          {isHe
            ? 'צפייה בכל המקורות שאתה עוקב אחריהם. הוספה או הסרה של חשבונות X, YouTube, פודקאסטים וחדשות מתבצעת מהמחשב.'
            : 'Viewing all sources you follow. Adding or removing X, YouTube, Podcasts, or News is done on your computer.'}
        </p>
      )}
      {error && <p className="ib-error" role="alert">{error}</p>}

      {/* ---------- X (Twitter) ---------- */}
      <section className="ib-card ib-src-card" aria-busy={busy === 'x'}>
        <header className="ib-src-card__head">
          <span className="ib-ico"><Sparkles size={17} /></span>
          <div className="ib-src-card__copy">
            <strong>{isHe ? 'חשבונות X (טוויטר)' : 'X (Twitter) profiles'}</strong>
            <small>
              {isHe
                ? 'כל האנשים שאתה עוקב אחרי הפוסטים שלהם. הוסף כמה שתרצה — הכל נבדק אוטומטית ומופיע בשגרות ← פעילות.'
                : 'Everyone whose posts you watch. Add as many handles as you like — new posts appear in Routines → Activity.'}
            </small>
          </div>
          <span className="ib-mode" data-mode={xHandles.length ? 'auto' : 'off'}>{xHandles.length}</span>
        </header>
        {!xSignedIn && (
          <p className="ib-src-card__hint">
            {isHe ? 'כדי לקרוא פוסטים מ-X, חבר את חשבון ה-X שלך בחיבורים.' : 'To fetch X posts, sign in to X in Connections.'}
            {onOpenConnections && (
              <> <button type="button" className="ib-link" onClick={onOpenConnections}>{isHe ? 'פתח חיבורים' : 'Open Connections'}</button></>
            )}
          </p>
        )}
        <TagChipInput
          items={xHandles}
          disabled={phone}
          onChange={(next) => void updateXHandles(next)}
          placeholder="@sama, @karpathy, @thsottiaux"
          addLabel={isHe ? 'הוסף' : 'Add'}
          emptyHint={isHe ? 'עדיין אין חשבונות X במעקב.' : 'No X profiles followed yet.'}
          splitPattern={/[\n,\s]+/}
          normalize={(raw) => {
            const p = parseXHandleList(raw)[0];
            return p ? `@${p}` : '';
          }}
        />
      </section>

      {/* ---------- YouTube ---------- */}
      <section className="ib-card ib-src-card" aria-busy={busy === 'youtube'}>
        <header className="ib-src-card__head">
          <span className="ib-ico"><PlayCircle size={17} /></span>
          <div className="ib-src-card__copy">
            <strong>{isHe ? 'ערוצי YouTube' : 'YouTube channels'}</strong>
            <small>
              {isHe
                ? 'ערוצים שמופיעים ב-Discover ובסיכומים. אפשר להוסיף @handle או קישור לערוץ.'
                : 'Channels shown in Discover and digests. Add any @handle or channel URL.'}
            </small>
          </div>
          <span className="ib-mode" data-mode={ytChannels.length ? 'auto' : 'off'}>{ytChannels.length}</span>
        </header>
        <TagChipInput
          items={ytChannels}
          disabled={phone}
          onChange={(next) => void saveFeeds('youtube', { youtubeChannels: next.join(', ') })}
          placeholder="@MKBHD, @Fireship, @3blue1brown"
          addLabel={isHe ? 'הוסף' : 'Add'}
          emptyHint={isHe ? 'עדיין לא הוספת ערוצי YouTube.' : 'No YouTube channels added yet.'}
          normalize={(raw) => raw.trim()}
        />
      </section>

      {/* ---------- Podcasts ---------- */}
      <section className="ib-card ib-src-card" aria-busy={busy === 'podcasts'}>
        <header className="ib-src-card__head">
          <span className="ib-ico"><Headphones size={17} /></span>
          <div className="ib-src-card__copy">
            <strong>{isHe ? 'פודקאסטים' : 'Podcasts'}</strong>
            <small>
              {isHe
                ? 'פודקאסטים שאתה עוקב אחריהם (RSS, Apple Podcasts או Spotify).'
                : 'Podcasts you follow via RSS, Apple Podcasts, or Spotify show links.'}
            </small>
          </div>
          <span className="ib-mode" data-mode={(manualPods.length + appleShows.length) ? 'auto' : 'off'}>
            {manualPods.length + appleShows.length}
          </span>
        </header>
        {appleShows.length > 0 && (
          <div className="ib-src-sub">
            <span className="ib-src-sub__lbl">{isHe ? 'מסונכרן מ-Apple Podcasts' : 'Synced from Apple Podcasts'}</span>
            <div className="tag-chip-list">
              {appleShows.map((show) => (
                <span key={show.feedUrl} className="tag-chip" title={show.feedUrl}>
                  <bdi dir="auto">{show.name}</bdi>
                  {!phone && (
                    <button
                      type="button"
                      className="tag-chip__x"
                      aria-label={`Remove ${show.name}`}
                      onClick={() => void removeAppleShow(show.feedUrl)}
                    >
                      <X size={12} strokeWidth={2.2} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
        <TagChipInput
          items={manualPods}
          disabled={phone}
          onChange={(next) => void saveFeeds('podcasts', { podcastFeeds: next.join(', ') })}
          placeholder="https://feeds.simplecast.com/…"
          addLabel={isHe ? 'הוסף' : 'Add'}
          emptyHint={appleShows.length ? undefined : (isHe ? 'הדבק קישור RSS או לינק לפודקאסט.' : 'Paste a podcast RSS, Apple, or Spotify show link.')}
        />
      </section>

      {/* ---------- News, Blogs & Substack ---------- */}
      <section className="ib-card ib-src-card" aria-busy={busy === 'news'}>
        <header className="ib-src-card__head">
          <span className="ib-ico"><Newspaper size={17} /></span>
          <div className="ib-src-card__copy">
            <strong>{isHe ? 'חדשות, בלוגים ו-Substack' : 'News, blogs & Substack (RSS)'}</strong>
            <small>
              {isHe
                ? 'אתרי חדשות, ניוזלטרים ופידים של RSS שנכנסים ל-Discover ולתדריכים.'
                : 'News sites, blogs, and Substack RSS feeds surfaced in Discover and digests.'}
            </small>
          </div>
          <span className="ib-mode" data-mode={newsFeeds.length ? 'auto' : 'off'}>{newsFeeds.length}</span>
        </header>
        <TagChipInput
          items={newsFeeds}
          disabled={phone}
          onChange={(next) => void saveFeeds('news', { newsFeeds: next.join(', '), rssFeeds: '' })}
          placeholder="https://example.substack.com/feed"
          addLabel={isHe ? 'הוסף' : 'Add'}
          emptyHint={isHe ? 'עדיין אין פידים של חדשות או בלוגים.' : 'No news or blog RSS feeds added yet.'}
        />
      </section>
    </div>
  );
};

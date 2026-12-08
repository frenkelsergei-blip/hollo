import React, { useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, Compass, LayoutGrid, MessageCircle, Newspaper, Play, Podcast, RefreshCw, Search, Sparkles, ThumbsUp, Trophy, X, Youtube } from 'lucide-react';
import { DISCOVER_SOURCES, type DiscoverItem, type DiscoverSource } from './useDiscover';
import type { DiscoverAction, DiscoverPreferences } from '../../types/hollo';
import newsCover from './assets/news-cover.jpg';
import xCover from './assets/x-cover.jpg';

const SOURCE = {
  youtube: { label: 'YouTube', icon: Play, action: 'Watch on YouTube' },
  x: { label: 'X', icon: MessageCircle, action: 'Read on X' },
  rss: { label: 'Podcasts', icon: AudioLines, action: 'Open episode' },
  news: { label: 'News', icon: Newspaper, action: 'Read article' },
};
/** The X logo (lucide only has the old bird), sized and colored like a lucide icon */
const XLogo: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117l11.966 15.644Z" />
  </svg>
);
type FilterId = 'all' | DiscoverSource | 'sports';
const FILTER_ICON: Record<FilterId, React.FC<{ size?: number }>> = {
  all: LayoutGrid,
  youtube: Youtube,
  x: XLogo,
  rss: Podcast,
  news: Newspaper,
  sports: Trophy,
};
const SOURCE_COVER: Partial<Record<DiscoverSource, string>> = {
  x: xCover,
  news: newsCover,
};

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function ItemMeta({ item }: { item: DiscoverItem }) {
  const date = Date.parse(item.published || '');
  return (
    <div className="discover-meta">
      <span>{SOURCE[item.source].label}</span>
      {item.author && <bdi>{item.author}</bdi>}
      {Number.isFinite(date) && <time dateTime={new Date(date).toISOString()}>{item.publishedLabel || dateFormat.format(date)}</time>}
      {item.duration && <span>{item.duration}</span>}
    </div>
  );
}

function why(item: DiscoverItem) {
  if (item.topic) return `Related to ${item.topic}`;
  if (item.source === 'news') return 'From your news edition';
  if (item.source === 'x' && item.accountFeed) return 'From accounts you follow on X';
  if (item.source === 'youtube' && item.accountFeed) return 'From your YouTube subscriptions';
  if (item.source === 'rss') return 'From a show or feed you follow';
  return 'From your followed sources';
}

function excerpt(item: DiscoverItem) {
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const body = normalize(item.excerpt || '');
  const title = normalize(item.title);
  if (!body || body === title) return '';
  if (item.source === 'news') {
    const headline = title.replace(/\s+[-–—]\s+[^-–—]+$/, '').toLowerCase();
    if (body.toLowerCase().startsWith(headline)) return '';
  }
  return item.excerpt?.trim() || '';
}

function Art({ item }: { item: DiscoverItem }) {
  const [failedThumbnail, setFailedThumbnail] = useState<string>();
  const thumbnail = item.thumb !== failedThumbnail ? item.thumb : undefined;
  const cover = SOURCE_COVER[item.source];
  const Icon = SOURCE[item.source].icon;
  return (
    <div className="discover-art" data-source={item.source} data-cover={!thumbnail && cover ? 'true' : undefined} aria-hidden="true">
      {thumbnail ? <img key={thumbnail} src={thumbnail} alt="" loading="lazy" onError={() => setFailedThumbnail(thumbnail)} />
        : cover ? <img src={cover} alt="" loading="lazy" />
          : <Icon size={68} strokeWidth={1.15} />}
    </div>
  );
}

interface CarouselProps {
  items: DiscoverItem[];
  index: number;
  loading: boolean;
  failed: boolean;
  onStep: (direction: number) => void;
  onOpen: (item?: DiscoverItem) => void;
}

export function DiscoverCarousel({ items, index, loading, failed, onStep, onOpen }: CarouselProps) {
  const total = items.length;
  const item = items[index];
  const nextPicks = items.slice(index + 1).concat(items.slice(0, index)).slice(0, 3);
  const title = useId();
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <section className="discover-carousel" aria-labelledby={title} onKeyDown={(e) => {
      if (total <= 1 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      onStep(e.key === 'ArrowRight' ? 1 : -1);
    }}>
      <header className="discover-carousel-head">
        <h2 id={title}><Compass size={19} aria-hidden="true" /> For you</h2>
        <button type="button" className="discover-link" onClick={() => onOpen()}>Explore all <ArrowUpRight size={14} aria-hidden="true" /></button>
      </header>
      {item ? (
        <div className="discover-feature" onPointerDown={(e) => {
          if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY };
        }} onPointerCancel={() => { start.current = null; }} onPointerUp={(e) => {
          const from = start.current;
          start.current = null;
          if (!from || total <= 1) return;
          const dx = e.clientX - from.x;
          if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.3) onStep(dx < 0 ? 1 : -1);
        }}>
          <Art key={item.url} item={item} />
          <div className="discover-feature-copy" aria-live="polite">
            <ItemMeta item={item} />
            <h3 dir="auto">{item.title}</h3>
            {excerpt(item) && item.source !== 'x' && <p className="discover-teaser" dir="auto">{excerpt(item)}</p>}
            <p className="discover-reason" dir="auto">{why(item)}</p>
            <div className="discover-feature-actions">
              <button type="button" className="discover-primary" onClick={() => onOpen(item)}>View details <ArrowRight size={16} aria-hidden="true" /></button>
              <div className="discover-pager" aria-label="Recommendations">
                <button type="button" aria-label="Previous recommendation" disabled={total <= 1} onClick={() => onStep(-1)}><ArrowLeft size={17} /></button>
                <span aria-live="polite">{index + 1} / {total}</span>
                <button type="button" aria-label="Next recommendation" disabled={total <= 1} onClick={() => onStep(1)}><ArrowRight size={17} /></button>
              </div>
            </div>
          </div>
        </div>
      ) : <p className="discover-empty" role="status">{loading ? 'Finding recent items…' : failed ? 'Recent items could not be loaded. Open Discover to try again.' : 'No recent items from your sources yet.'}</p>}
      {nextPicks.length > 0 && (
        <div className="discover-up-next" aria-label="Up next">
          {nextPicks.map((pick, offset) => (
            <button type="button" key={pick.url} onClick={() => onStep(offset + 1)}>
              <Art item={pick} />
              <span><small>{SOURCE[pick.source].label}</small><strong dir="auto">{pick.title}</strong></span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** The concept's "For you today": a few picks as quiet rows (icon, source, title, a small tag). */
export function DiscoverList({ items, loading, failed, onOpen, limit = 4 }: { items: DiscoverItem[]; loading: boolean; failed: boolean; onOpen: (item?: DiscoverItem) => void; limit?: number }) {
  const shown = items.slice(0, limit);
  if (!shown.length) return <p className="today-empty" role="status">{loading ? 'Finding recent items…' : failed ? 'Recent items could not be loaded.' : 'Nothing new from your sources yet.'}</p>;
  return (
    <ul className="today-list" aria-label="For you today">
      {shown.map((item) => {
        const Icon = FILTER_ICON[item.sports ? 'sports' : item.source];
        const from = item.author || SOURCE[item.source].label;
        const tag = item.sports ? 'Sport' : item.topic || SOURCE[item.source].label;
        return (
          <li key={item.url}>
            <button type="button" onClick={() => onOpen(item)}>
              <span className="today-list__icon" aria-hidden="true"><Icon size={15} /></span>
              <span className="today-list__text"><bdi className="today-list__title">{item.title}</bdi><small dir="auto">{from}</small></span>
              <span className="today-tag">{tag}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function DiscoverView({
  items, loading, failed, selected, onSelect, onRefresh, onAsk, updatedAt, suggestion,
  preferences, onPreference, onManageInterests, feedNote,
}: {
  items: DiscoverItem[];
  loading: boolean;
  failed: boolean;
  /** "3 podcast feeds didn't load…" */
  feedNote?: string;
  selected?: string;
  onSelect: (url?: string) => void;
  onRefresh: () => void;
  onAsk: (item: DiscoverItem) => void;
  updatedAt?: number;
  suggestion?: string;
  preferences?: DiscoverPreferences;
  onPreference: (action: DiscoverAction) => Promise<unknown>;
  onManageInterests: () => void;
}) {
  const [source, setSource] = useState<DiscoverSource | 'all' | 'sports'>('all');
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const [newOnly, setNewOnly] = useState(false);
  const [limit, setLimit] = useState({ scope: '', count: 18 });
  const [newTopic, setNewTopic] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const savingRef = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const browse = useRef<HTMLHeadingElement>(null);
  const browseScroll = useRef(0);
  const search = query.trim().toLocaleLowerCase();
  const topics = [...new Set(items.map((item) => item.topic).filter((label): label is string => Boolean(label)))].sort((a, b) => a.localeCompare(b));
  const selectedTopic = topics.includes(topic) ? topic : '';
  const recentSince = Date.now() - 2 * 86_400_000;
  const filtered = items.filter((item) =>
    (source === 'all' || item.source === source || (source === 'sports' && item.sports)) &&
    (!selectedTopic || item.topic === selectedTopic) &&
    (!newOnly || Date.parse(item.published || '') >= recentSince) &&
    (!search || [item.title, item.author, item.topic, item.excerpt].some((value) => value?.toLocaleLowerCase().includes(search))));
  const scope = JSON.stringify([source, selectedTopic, newOnly, search]);
  const visibleCount = scope === limit.scope ? limit.count : 18;
  const liked = new Set(preferences?.feedback?.filter(({ vote }) => vote === 'more').map(({ url }) => url));
  const current = items.find((item) => item.url === selected);
  const readingQueue = current && filtered.includes(current) ? filtered : items;
  const readingIndex = current ? readingQueue.indexOf(current) : -1;

  function openItem(item: DiscoverItem) {
    if (!current) browseScroll.current = page.current?.scrollTop || 0;
    onSelect(item.url);
    window.requestAnimationFrame(() => {
      page.current?.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    });
  }

  function backToBrowse() {
    onSelect(undefined);
    window.requestAnimationFrame(() => {
      page.current?.scrollTo(0, browseScroll.current);
      browse.current?.focus({ preventScroll: true });
    });
  }

  async function savePreference(action: DiscoverAction) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setNotice('');
    try {
      await onPreference(action);
      if (action.type === 'follow') {
        setNewTopic('');
        setNotice(`Following ${action.topic}`);
      } else if (action.type === 'more') {
        setNotice(action.topic ? `You’ll see more about ${action.topic}` : action.author ? `You’ll see more from ${action.author}` : 'Preference saved');
      } else if (action.type === 'hide') {
        if (action.url === selected) backToBrowse();
        setNotice('Item hidden');
      } else {
        setNotice('Topic skipped');
      }
    } catch {
      setNotice('Could not save your preference. Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function itemFeedback(item: DiscoverItem) {
    return (
      <div className="discover-feedback" role="group" aria-label="Recommendation feedback">
        <button type="button" className="discover-link" aria-pressed={liked.has(item.url)}
          aria-label={`More like this: ${item.title}`} disabled={saving || liked.has(item.url)}
          onClick={() => void savePreference({ type: 'more', url: item.url, topic: item.topic, author: item.author })}>
          <ThumbsUp size={15} aria-hidden="true" /> {liked.has(item.url) ? 'Liked' : 'More like this'}
        </button>
        <button type="button" className="discover-link" aria-label={`Not for me: ${item.title}`} disabled={saving}
          onClick={() => void savePreference({ type: 'hide', url: item.url, topic: item.topic, author: item.author })}>
          <X size={15} aria-hidden="true" /> Not for me
        </button>
      </div>
    );
  }

  return (
    <div ref={page} className="orion-scroll discover-page">
      <p role="status" className={notice ? 'discover-status' : 'sr-only'}>{notice}</p>
      {current ? (
        <>
          <div className="discover-reader-bar">
            <button type="button" className="discover-link" onClick={backToBrowse}><ArrowLeft size={17} aria-hidden="true" /> Back to Discover</button>
            <div className="discover-pager" aria-label="Reading queue">
              <button type="button" aria-label="Previous item" disabled={readingIndex <= 0} onClick={() => openItem(readingQueue[readingIndex - 1])}><ArrowLeft size={17} /></button>
              <span>{readingIndex + 1} / {readingQueue.length}</span>
              <button type="button" aria-label="Next item" disabled={readingIndex + 1 >= readingQueue.length} onClick={() => openItem(readingQueue[readingIndex + 1])}><ArrowRight size={17} /></button>
            </div>
          </div>
          <article className="discover-article">
            <ItemMeta item={current} />
            <h1 ref={heading} tabIndex={-1} dir="auto">{current.title}</h1>
            <p className="discover-reason" dir="auto">{why(current)}</p>
            {(current.thumb || SOURCE_COVER[current.source]) && <Art key={current.url} item={current} />}
            {excerpt(current) ? (
              <div className="discover-excerpt">
                <h2>{current.source === 'x' ? 'Post' : 'From the source'}</h2>
                <p dir="auto">{excerpt(current)}</p>
              </div>
            ) : <p className="discover-note">{current.source === 'x' ? 'Open the original post for any images, video or replies.' : 'This source did not include a description in the feed.'}</p>}
            <div className="discover-article-actions">
              <a className="discover-primary" href={current.url} target="_blank" rel="noreferrer">{SOURCE[current.source].action} <ArrowUpRight size={16} aria-hidden="true" /></a>
              <button type="button" className="discover-link" onClick={() => onAsk(current)}>Ask Hollo for context</button>
            </div>
            {itemFeedback(current)}
          </article>
          {readingQueue[readingIndex + 1] && (
            <section className="discover-reader-next" aria-label="Up next">
              <h2>Up next</h2>
              <BrowseCard item={readingQueue[readingIndex + 1]} onOpen={openItem} />
            </section>
          )}
        </>
      ) : (
        <>
          <header className="discover-page-head">
            <div><h1 ref={browse} tabIndex={-1}>Discover</h1><p>Recent posts, videos, episodes and news matched to your interests.</p></div>
            <div className="discover-refresh">
              <button className="discover-link" type="button" onClick={onRefresh} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> {loading ? 'Refreshing…' : 'Refresh'}</button>
              {updatedAt && <small>Checked {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(updatedAt)}</small>}
            </div>
          </header>
          <div className="discover-toolbar">
            <div className="discover-filters" role="group" aria-label="Filter by source">
              {(['all', ...DISCOVER_SOURCES, 'sports'] as const).map((filter) => {
                const Icon = FILTER_ICON[filter];
                return (
                  <button type="button" key={filter} aria-pressed={source === filter} onClick={() => setSource(filter)}>
                    <Icon size={15} aria-hidden="true" />
                    <span>{filter === 'all' ? 'All sources' : filter === 'sports' ? 'Sports' : SOURCE[filter].label}</span>
                  </button>
                );
              })}
            </div>
            <div className="discover-search">
              <Search size={17} aria-hidden="true" />
              <input ref={searchInput} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your feed" aria-label="Search your feed" dir="auto" />
              {query && <button type="button" aria-label="Clear search" onClick={() => {
                setQuery('');
                searchInput.current?.focus();
              }}><X size={15} /></button>}
            </div>
          </div>
          <div className="discover-topic-tools">
            <label className="discover-topic-picker">
              <span>Topic</span>
              <select value={selectedTopic} onChange={(event) => setTopic(event.target.value)}>
                <option value="">All topics</option>
                {topics.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="discover-link" aria-pressed={newOnly} onClick={() => setNewOnly(!newOnly)}>Last 48 hours</button>
            <details className="discover-interests">
              <summary>Follow a topic</summary>
              <form onSubmit={(event) => {
                event.preventDefault();
                if (newTopic.trim()) void savePreference({ type: 'follow', topic: newTopic.trim() });
              }}>
                <input aria-label="Topic to follow" placeholder="e.g. Football transfers" value={newTopic}
                  maxLength={70} pattern="[^,;،]+" required dir="auto" onChange={(event) => setNewTopic(event.target.value)} />
                <button type="submit" className="discover-primary" disabled={saving || !newTopic.trim()}>Follow</button>
              </form>
              <button type="button" className="discover-link" onClick={onManageInterests}>Manage interests</button>
            </details>
          </div>
          {suggestion && source === 'all' && !selectedTopic && !search && !newOnly && (
            <section className="discover-suggestion" aria-label="Suggested interest">
              <Sparkles size={21} aria-hidden="true" />
              <h2>Interested in <bdi>{suggestion}</bdi>?</h2>
              <div>
                <button type="button" className="discover-primary" disabled={saving}
                  onClick={() => void savePreference({ type: 'follow', topic: suggestion, suggested: true })}>Follow topic</button>
                <button type="button" className="discover-link" disabled={saving}
                  onClick={() => void savePreference({ type: 'skip', topic: suggestion })}>Skip</button>
              </div>
            </section>
          )}
          {failed && <p className="discover-note" role="status">Some sources could not be loaded. Refresh to try again.</p>}
          {!failed && feedNote && <p className="discover-note" role="status">{feedNote}</p>}
          {filtered.length ? (
            <>
              <div className="discover-grid">
                {filtered.slice(0, visibleCount).map((item) =>
                  <BrowseCard key={item.url} item={item} onOpen={openItem} feedback={itemFeedback(item)} />)}
              </div>
              {filtered.length > visibleCount && (
                <button type="button" className="discover-primary discover-load-more"
                  onClick={() => setLimit({ scope, count: visibleCount + 18 })}>Show more</button>
              )}
            </>
          ) : <p className="discover-empty" role="status">{loading ? 'Finding recent items…' : search ? 'No items match your search.' : 'No recent items for this source.'}</p>}
        </>
      )}
    </div>
  );
}

function BrowseCard({ item, onOpen, feedback }: {
  item: DiscoverItem; onOpen: (item: DiscoverItem) => void; feedback?: React.ReactNode;
}) {
  const text = excerpt(item);
  return (
    <article className="discover-browse-card">
      <Art item={item} />
      <div className="discover-browse-copy">
        <ItemMeta item={item} />
        <h2 dir="auto">{item.title}</h2>
        {text && <p className="discover-teaser" dir="auto">{text}</p>}
        <button type="button" className="discover-card-action" aria-label={`View details: ${item.title}`} onClick={() => onOpen(item)}>View details <ArrowUpRight size={15} aria-hidden="true" /></button>
      </div>
      {feedback}
    </article>
  );
}

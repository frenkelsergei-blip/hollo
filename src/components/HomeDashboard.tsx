import { requestInboxTab } from '../utils/inboxTab';
import { useI18n } from '../i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BUILTIN_PLUGINS, pluginHiddenWidgets } from '../../electron/engine/plugins';
import { DndButton } from './DndButton';
import { isBriefRequest, isEveningNow, localDay, playTodayBrief, todaysBrief } from '../utils/brief';
import { DEFAULT_QUICK, parseQuickActions } from '../utils/quickActions';
import {
  Sparkles,
  Sun,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudLightning,
  CloudFog,
  Wind,
  Wand2,
  Droplets,
  CalendarDays,
  Newspaper,
  Trophy,
  TrendingUp,
  DollarSign,
  Coins,
  HardDrive,
  MemoryStick,
  Zap,
  Bot,
  Cpu,
  MessageSquare,
  BookOpen,
  Plug,
  Clock,
  Settings2,
  X,
  Plus,
  RefreshCw,
  GripVertical,
  Play,
  Check,
  LayoutGrid,
  Loader2,
  Bell,
  Pencil,
  Search,
  SlidersHorizontal,
  UserRound,
  ArrowUpRight,
  ChevronRight,
  Rss,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Figure, GlanceBody, Glyph, IconBtn, Loading, Muted, Row, SubHead, SW, TextLink, timeAgo, useWidgetData, type Tone } from './dashboard/kit';
import { extensionWidgets, extensionPlugins } from '../extensions';
import {
  ConnectorSummary,
  HomeLayout,
  HomeWidget,
  NavView,
  HolloAppState,
  WidgetType,
} from '../types/hollo';
import ReactGridLayout, { useContainerWidth } from 'react-grid-layout';
import { ForYou, ForYouGlance } from './ForYou';
import { PrivateInboxCard, isHebrewText, pendingInbox } from './PrivateInboxCard';
import type { Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { Button, Page, PageHeader, StatusBadge, TextInput, describeCron } from './ui';
import { assistantNameOf, useAssistantName } from '../utils/assistantName';

type SendPrompt = (text: string, opts?: { voiceMode?: boolean }) => Promise<void>;

interface DashboardProps {
  state: HolloAppState;
  connectors: ConnectorSummary[];
  onSendPrompt: SendPrompt;
  onNavigate: (view: NavView) => void;
}

/** Studio glyph tones (rose = accent, sage, sand, lilac); other themes fall back to soft tints. */

// ---------- Catalog ----------

/** Fills the assistant's chosen name into catalog copy ("{assistant}"). */
const withName = (text: string, name: string) => text.split('{assistant}').join(name);

type CoreWidgetType = Exclude<WidgetType, `ext:${string}`>;
type WidgetMeta = { title: string; description: string; icon: LucideIcon; tone: Tone; defaultSize: HomeWidget['size']; config?: Array<{ key: string; label: string; placeholder?: string; options?: Array<{ id: string; label: string }> }> };

const CATALOG: Record<CoreWidgetType, WidgetMeta> = {
  briefing: { title: 'Today', description: 'Date, weather, calendar, tasks and briefings', icon: CalendarDays, tone: 'rose', defaultSize: 'l' },
  discover: { title: 'Discover', description: 'Recent recommendations across video, posts, podcasts and news', icon: Rss, tone: 'rose', defaultSize: 'l' },
  foryou: { title: 'For you today', description: 'Suggestions from your interests, teams and today’s news', icon: Sparkles, tone: 'rose', defaultSize: 'm' },
  inbox: { title: 'Inbox', description: 'Who’s waiting for your reply, group events and channel picks (WhatsApp & Telegram)', icon: Bell, tone: 'sage', defaultSize: 'm' },
  weather: { title: 'Weather', description: 'Now and the next days', icon: Sun, tone: 'sand', defaultSize: 's', config: [{ key: 'city', label: 'City for this card (empty = your profile city)', placeholder: 'e.g. Tel Aviv, London' }] },
  news: {
    title: 'News headlines',
    description: 'Headlines — top stories or a topic',
    icon: Newspaper,
    tone: 'lilac',
    defaultSize: 'm',
    config: [
      { key: 'topic', label: 'Topic for this card (empty = top stories)', placeholder: 'e.g. AI, Haifa, NBA' },
      { key: 'lang', label: 'Edition (empty = your profile)', options: [{ id: 'he', label: 'Israel (Hebrew)' }, { id: 'en', label: 'International (English)' }] },
    ],
  },
  feeds: { title: 'YouTube, X & Podcasts', description: 'Fresh videos, posts and episodes from your YouTube, X, and Podcasts', icon: Rss, tone: 'rose', defaultSize: 'm' },
  sports: { title: 'My teams', description: 'Next matches and headlines for every team you follow', icon: Trophy, tone: 'lilac', defaultSize: 's' },
  markets: { title: 'Markets', description: 'Shekel rates, crypto and the stocks you follow', icon: TrendingUp, tone: 'sage', defaultSize: 's' },
  quick_actions: {
    title: 'Quick actions',
    description: 'Your one-tap requests',
    icon: Zap,
    tone: 'sand',
    defaultSize: 's',
    config: [{ key: 'actions', label: 'One per line: Label | what to ask {assistant}', placeholder: 'Plan my week | Help me plan my week' }],
  },
  automations: { title: 'Automations', description: 'Scheduled routines and last results', icon: Zap, tone: 'sand', defaultSize: 's' },
  system: { title: 'This computer', description: 'CPU, memory, disk, local AI', icon: Cpu, tone: 'sage', defaultSize: 's' },
  conversations: { title: 'Recent chats', description: 'Jump back into a conversation', icon: MessageSquare, tone: 'rose', defaultSize: 's' },
  memory: { title: 'Memory', description: 'Pinned notes {assistant} keeps in mind', icon: BookOpen, tone: 'lilac', defaultSize: 's' },
  connections: { title: 'Connections', description: 'What {assistant} is connected to', icon: Plug, tone: 'sage', defaultSize: 's' },
  calendar: { title: 'Coming up', description: 'Your calendars together: the next events from every calendar you connected', icon: CalendarDays, tone: 'rose', defaultSize: 'm' },
  clock: { title: 'World clock', description: 'Local time and other cities', icon: Clock, tone: 'sand', defaultSize: 's', config: [{ key: 'zones', label: 'Cities (time zones, comma separated)', placeholder: 'America/New_York, Europe/London' }] },
};

/** A card's catalog entry: built-in, or brought by an extension (undefined when that is not installed). */
const metaOf = (type: WidgetType): WidgetMeta | undefined => (CATALOG as Record<string, WidgetMeta>)[type] || extensionWidgets()[type];

// The list itself lives in utils/quickActions.ts (Home's chips use the same one)

// ---------- Widgets ----------

interface WeatherData {
  location: string;
  unit: string;
  current: { temperature: number; feelsLike: number; condition: string; humidity: number; windKmh: number };
  daily: Array<{ date: string; condition: string; high: number; low: number; rainChance: number }>;
}

/**
 * The weather card and the day banner ask for the same forecast: identical params give one
 * cache key, so it's fetched once (they used {} and {city:''} and fetched it twice).
 */
function weatherParams(city?: string): Record<string, string> {
  const c = city?.trim();
  return c ? { city: c } : {};
}

function weatherIconOf(condition = ''): LucideIcon {
  const c = condition.toLowerCase();
  if (/rain|drizzle|shower|storm|thunder/.test(c)) return CloudRain;
  if (/snow|sleet|hail|ice/.test(c)) return CloudSnow;
  if (/partly|mostly|few|scattered/.test(c)) return CloudSun;
  if (/cloud|overcast|fog|mist|haze/.test(c)) return Cloud;
  if (/wind|breeze|gale/.test(c)) return Wind;
  return Sun;
}

const WeatherWidget: React.FC<{ w: HomeWidget; glance?: boolean }> = ({ w, glance }) => {
  const { data, error, loading } = useWidgetData<WeatherData>('weather', weatherParams(w.config?.city), 10 * 60_000);
  if (!data) return <Loading error={error} loading={loading} />;
  const days = ['Today', 'Tomorrow', 'After'];
  const HeroIcon = weatherIconOf(data.current.condition);
  const today = data.daily[0];
  if (glance)
    return (
      <GlanceBody
        accent
        value={`${Math.round(data.current.temperature)}°`}
        detail={`${data.current.condition} · ${data.location.split(',')[0]}`}
        data={data.daily.slice(0, 3).map((d, i) => (
          <>
            {days[i]} {Math.round(d.high)}° / {Math.round(d.low)}°{d.rainChance >= 40 ? ` · ${d.rainChance}% rain` : ''}
          </>
        ))}
      />
    );
  return (
    <div className="dash-stack dash-weather">
      <div className="dash-weather__hero">
        <strong className="dash-figure__value" data-accent="true">
          {Math.round(data.current.temperature)}°
        </strong>
        <div className="dash-weather__meta">
          <strong dir="auto">{data.current.condition}</strong>
          <span dir="auto">{data.location.split(',')[0]}</span>
          {today && (
            <span className="dash-weather__range">
              H {Math.round(today.high)}° · L {Math.round(today.low)}°
            </span>
          )}
        </div>
        <span className="dash-weather__orb" aria-hidden="true">
          <HeroIcon strokeWidth={1.6} />
        </span>
      </div>
      <div className="dash-weather__pills">
        <span>Feels {Math.round(data.current.feelsLike)}°</span>
        <span>
          <Droplets size={12} strokeWidth={1.9} /> {data.current.humidity}%
        </span>
        <span>
          <Wind size={12} strokeWidth={1.9} /> {Math.round(data.current.windKmh)} km/h
        </span>
      </div>
      <div className="dash-weather__days">
        {data.daily.slice(0, 3).map((d, i) => {
          const DayIcon = weatherIconOf(d.condition);
          return (
            <div key={d.date} className="dash-weather__day" title={d.condition}>
              <div className="dash-weather__day-top">
                <span className="dash-weather__day-name">{days[i]}</span>
                <DayIcon size={13} strokeWidth={1.8} />
              </div>
              <strong className="dash-weather__temps">
                {Math.round(d.high)}° <span>/ {Math.round(d.low)}°</span>
              </strong>
              <span className="dash-weather__rain" data-wet={d.rainChance >= 40 ? 'true' : undefined}>
                {d.rainChance >= 20 ? `${d.rainChance}% rain` : d.condition.split(' ')[0]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface Headline {
  title: string;
  url: string;
  published?: string;
}

const NewsWidget: React.FC<{ w: HomeWidget; onSendPrompt: SendPrompt; glance?: boolean }> = ({ w, onSendPrompt, glance }) => {
  const { data, error, loading } = useWidgetData<Headline[]>('news', w.config, 15 * 60_000);
  if (!data) return <Loading error={error} loading={loading} />;
  const max = w.size === 's' ? 4 : 6;
  const latest = data.find((h) => h.published)?.published;
  if (glance)
    return (
      <GlanceBody
        value={w.config?.topic || 'Top stories'}
        detail={`${data.length} headline${data.length === 1 ? '' : 's'}${latest ? ` · ${timeAgo(latest)} ago` : ''}`}
        data={data.slice(0, 2).map((h) => h.title)}
        lines
      />
    );
  return (
    <div className="dash-stack">
      <div className="dash-news-bar">
        <span className="dash-news-bar__topic" dir="auto">{w.config?.topic || 'Top stories'}</span>
        <span className="dash-news-bar__meta">
          {data.length} stories{latest ? ` · ${timeAgo(latest)} ago` : ''}
        </span>
      </div>
      <div className="dash-list dash-list--flush">
        {data.slice(0, max).map((h) => {
          const rtl = isHebrewText(h.title);
          return (
            <a key={h.url} href={h.url} target="_blank" rel="noreferrer" className="dash-row dash-row--link" dir={rtl ? 'rtl' : 'ltr'}>
              <span className="dash-row__icon" aria-hidden="true">
                <Newspaper strokeWidth={SW} />
              </span>
              <span className="dash-row__text dash-row__text--wrap">{h.title}</span>
              <span className="dash-row__meta" dir="ltr">
                {timeAgo(h.published)}
              </span>
            </a>
          );
        })}
      </div>
      <div className="dash-actions-row">
        <TextLink onClick={() => void onSendPrompt(`Summarize the most important ${w.config?.topic ? `news about ${w.config.topic}` : 'news today'} in a few sentences.`, { voiceMode: true })}>
          Summarize for me
        </TextLink>
      </div>
    </div>
  );
};

interface FeedItem {
  source: 'youtube' | 'x' | 'rss';
  title: string;
  author?: string;
  url: string;
  published?: string;
  thumb?: string;
  duration?: string;
  accountFeed?: boolean;
}

interface FeedsData {
  enabled: boolean;
  youtubeSignedIn: boolean;
  xSignedIn: boolean;
  applePodcastsSynced?: boolean;
  applePodcastsError?: string;
  /** "3 podcast feeds didn't load…" */
  failedNote?: string;
  items: FeedItem[];
}

const feedDateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const FeedsWidget: React.FC<{ onSendPrompt: SendPrompt; onNavigate: (v: NavView) => void; glance?: boolean }> = ({ onSendPrompt, onNavigate, glance }) => {
  const { data, error, loading, reload } = useWidgetData<FeedsData>('feeds', {}, 15 * 60_000);
  const [tab, setTab] = useState<'all' | 'youtube' | 'x' | 'rss'>('all');
  const [podNote, setPodNote] = useState<string | null>(null);
  const [syncingPod, setSyncingPod] = useState(false);
  const [showMore, setShowMore] = useState(false);

  if (!data) return <Loading error={error} loading={loading} />;
  const items = data.items || [];
  const ytCount = items.filter((i) => i.source === 'youtube').length;
  const xCount = items.filter((i) => i.source === 'x').length;
  const podCount = items.filter((i) => i.source === 'rss').length;
  const filtered = tab === 'all' ? items : items.filter((i) => i.source === tab);

  if (glance) {
    return items[0] ? (
      <GlanceBody value={items[0].title} detail={`${items[0].source === 'rss' ? 'PODCAST' : items[0].source.toUpperCase()}${items[0].author ? ` · ${items[0].author}` : ''}`} />
    ) : (
      <GlanceBody value="YouTube, X & Podcasts" detail="Follow channels or profiles to see their latest posts" />
    );
  }

  const importApplePodcasts = async () => {
    setSyncingPod(true);
    setPodNote(null);
    try {
      const res = await window.hollo?.executeConnector('feeds', 'sync_apple_podcasts', {});
      setPodNote(res?.summary || 'Checked Apple Podcasts.');
      void reload();
    } catch (error) {
      setPodNote(error instanceof Error ? error.message : 'Could not check Apple Podcasts.');
    } finally {
      setSyncingPod(false);
    }
  };

  const sources: Array<{ id: 'all' | 'youtube' | 'x' | 'rss'; label: string }> = [
    { id: 'all', label: items.length ? `All (${items.length})` : 'All' },
    { id: 'youtube', label: ytCount ? `YouTube (${ytCount})` : 'YouTube' },
    { id: 'x', label: xCount ? `X (${xCount})` : 'X' },
    { id: 'rss', label: podCount ? `Podcasts (${podCount})` : 'Podcasts' },
  ];

  return (
    <div className="dash-stack">
      <div className="dash-chips">
        {sources.map((s) => (
          <button key={s.id} type="button" className="dash-chip" aria-pressed={tab === s.id} onClick={() => { setTab(s.id); setShowMore(false); }}>
            {s.label}
          </button>
        ))}
        <IconBtn title="Refresh feeds" onClick={() => void reload()}>
          <RefreshCw className={loading ? 'animate-spin' : ''} strokeWidth={SW} />
        </IconBtn>
      </div>

      {tab === 'rss' && <Muted>Episodes published in the last 30 days</Muted>}
      {tab === 'x' && <Muted>Posts published in the last 7 days</Muted>}
      {tab === 'youtube' && data.youtubeSignedIn && !items.some((item) => item.source === 'youtube' && item.accountFeed) && (
        <Muted>Subscriptions could not be loaded. Check the YouTube account under Connections.</Muted>
      )}
      {tab === 'x' && data.xSignedIn && !items.some((item) => item.source === 'x' && item.accountFeed) && (
        <Muted>No recent posts from your Following timeline. Posts from profiles you watch in Hollo may still appear below.</Muted>
      )}
      {data.failedNote && <Muted>{data.failedNote}</Muted>}
      {tab === 'rss' && (podNote || data.applePodcastsError) && (
        <div className="dash-callout" role="status">{podNote || data.applePodcastsError}</div>
      )}
      {filtered.length === 0 ? (
        <div className="dash-stack dash-gap">
          <Muted>
            {tab === 'rss'
              ? data.applePodcastsSynced ? 'No recent episodes found in your followed shows.' : 'Sync your Apple Podcasts library or add a show in Connections.'
              : tab === 'youtube'
                ? 'Connect YouTube for subscriptions, or add a channel by @handle in chat.'
                : tab === 'x'
                  ? data.xSignedIn ? 'No recent posts found in your sources.' : 'Connect X for your Following timeline, or add a profile to watch in chat.'
                  : 'This feed shows the channels, profiles, and podcasts you choose to follow.'}
          </Muted>
          <div className="dash-actions-row">
            <TextLink onClick={() => onNavigate('connections')}>
              {tab === 'rss' ? 'Search podcasts in Connections' : 'Manage in Connections'}
            </TextLink>
          </div>
        </div>
      ) : (
        <>
          <div className="dash-list dash-list--flush">
            {filtered.slice(0, showMore ? filtered.length : 6).map((item) => {
              const rtl = isHebrewText(item.title);
              const sub = [item.author, item.duration, item.accountFeed ? (item.source === 'x' ? 'Following' : 'Subscriptions') : undefined].filter(Boolean).join(' · ');
              const timestamp = Date.parse(item.published || '');
              const date = Number.isFinite(timestamp) ? feedDateFormat.format(timestamp) : undefined;
              return (
                <a key={item.url} href={item.url} target="_blank" rel="noreferrer" className="dash-row dash-row--link dash-feed-row" dir={rtl ? 'rtl' : 'ltr'}>
                  {item.thumb ? (
                    <img
                      src={item.thumb}
                      alt=""
                      className={`dash-feed-thumb ${item.source === 'rss' ? 'dash-feed-thumb--sq' : ''}`}
                      loading="lazy"
                    />
                  ) : (
                    <span className="dash-feed-badge" data-src={item.source}>
                      {item.source === 'youtube' ? 'YT' : item.source === 'x' ? 'X' : 'POD'}
                    </span>
                  )}
                  <span className="dash-row__text dash-row__text--wrap">
                    {item.title}
                    {(sub || date) && (
                      <span className="dash-row__sub" dir="auto">
                        {sub}
                        {sub && date && ' · '}
                        {date && <time dateTime={item.published}>{date}</time>}
                      </span>
                    )}
                  </span>
                </a>
              );
            })}
          </div>
          <div className="dash-actions-row">
            {filtered.length > 6 && <TextLink onClick={() => setShowMore((value) => !value)}>{showMore ? 'Show fewer' : `Show all ${filtered.length}`}</TextLink>}
            <TextLink onClick={() => void onSendPrompt('Show recent items from my YouTube subscriptions, X Following, and podcasts, including sources I follow in Hollo.', { voiceMode: true })}>
              Show followed sources in chat
            </TextLink>
          </div>
        </>
      )}
      {tab === 'rss' && (
        <button type="button" className="dash-inline-btn" data-accent="true" disabled={syncingPod} onClick={() => void importApplePodcasts()}>
          {syncingPod ? 'Syncing…' : 'Sync Apple Podcasts'}
        </button>
      )}
    </div>
  );
};

interface SportsData {
  team: string;
  found?: boolean;
  badge?: string;
  league?: string;
  next: Array<{ title: string; when: string; league?: string }>;
  headlines: Headline[];
}

type Team = { name: string; nameHe?: string };

/** Add/remove the teams you follow — or simply ask Hollo in chat. */
const TeamsEditor: React.FC<{ teams: Team[]; onDone: () => void }> = ({ teams, onDone }) => {
  const name = useAssistantName();
  const [teamName, setTeamName] = useState('');
  const [nameHe, setNameHe] = useState('');
  const save = (next: Team[]) => void window.hollo?.updateProfile({ teams: next });
  const add = () => {
    const n = teamName.trim();
    if (!n || teams.some((t) => t.name.toLowerCase() === n.toLowerCase())) return;
    save([...teams, { name: n, nameHe: nameHe.trim() || undefined }]);
    setTeamName('');
    setNameHe('');
  };
  return (
    <div className="dash-stack dash-gap">
      {teams.length > 0 && (
        <div className="dash-list">
          {teams.map((t, i) => (
            <Row key={`${t.name}-${i}`}>
              <span className="dash-row__text" dir="auto">
                {t.name}
                {t.nameHe ? <span className="dash-row__meta"> · {t.nameHe}</span> : null}
              </span>
              <IconBtn title="Stop following" danger onClick={() => save(teams.filter((_, j) => j !== i))}>
                <X strokeWidth={SW} />
              </IconBtn>
            </Row>
          ))}
        </div>
      )}
      <form
        className="grid grid-cols-[1fr_1fr_auto] gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <TextInput value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Team (English)" />
        <TextInput value={nameHe} onChange={(e) => setNameHe(e.target.value)} placeholder="בעברית (optional)" />
        <Button size="sm" variant="soft" icon={<Plus className="w-3.5 h-3.5" strokeWidth={SW} />} disabled={!teamName.trim()}>
          Add
        </Button>
      </form>
      <div className="flex justify-between items-center gap-2">
        <Muted>Or just tell {name} in chat: “follow Real Madrid”.</Muted>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
};

const SportsWidget: React.FC<{ w: HomeWidget; state: HolloAppState; onSendPrompt: SendPrompt; glance?: boolean }> = ({ w, state, onSendPrompt, glance }) => {
  const name = assistantNameOf(state);
  const teams: Team[] = state.profile?.teams || [];
  // Older cards could pin one team in the card settings — keep it first
  const pinned = w.config?.team ? { name: w.config.team, nameHe: w.config.teamHe } : null;
  const list = pinned ? [pinned, ...teams.filter((t) => t.name.toLowerCase() !== pinned.name.toLowerCase())] : teams;
  const [idx, setIdx] = useState(0);
  const [edit, setEdit] = useState(false);
  const safeIdx = Math.min(idx, Math.max(0, list.length - 1));
  const cur = list[safeIdx];
  const cfg: Record<string, string> = cur ? { team: cur.name, teamHe: cur.nameHe || '' } : { team: '' };
  const { data, error, loading } = useWidgetData<SportsData>('sports', cfg, 20 * 60_000);
  if (glance) {
    if (list.length === 0) return <GlanceBody value="Your teams" detail={`Ask ${name} in chat to follow a team`} />;
    if (!data) return <Loading error={error} loading={loading} />;
    const n = data.next[0];
    const d = n ? new Date(n.when.endsWith('Z') || n.when.includes('+') ? n.when : `${n.when}Z`) : null;
    return n && d ? (
      <GlanceBody
        value={`${d.toLocaleDateString(undefined, { weekday: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`}
        detail={n.title}
        data={[d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), n.league || data.league]}
      />
    ) : (
      <GlanceBody value={data.team} detail={data.found === false ? 'Team not found — check the name' : 'No upcoming match listed'} data={[data.league]} />
    );
  }
  if (edit || list.length === 0)
    return (
      <div className="dash-stack dash-gap">
        {list.length === 0 && <Muted>Tell {name} in chat which teams to follow — or add them here.</Muted>}
        <TeamsEditor teams={teams} onDone={() => setEdit(false)} />
      </div>
    );
  const parse = (iso: string) => new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`);
  const fresh = data;
  const next = fresh?.next[0];
  const when = next ? parse(next.when) : null;
  return (
    <div className="dash-stack">
      <div className="dash-chips">
        {list.map((t, i) => (
          <button
            key={t.name}
            type="button"
            onClick={(e) => {
              setIdx(i);
              if (e.detail > 0) e.currentTarget.blur();
            }}
            className="dash-chip"
            aria-pressed={i === safeIdx}
          >
            {i === safeIdx && fresh?.badge && <img src={fresh.badge} alt="" />}
            {t.name}
          </button>
        ))}
        <IconBtn title="Edit teams" onClick={() => setEdit(true)}>
          <Pencil strokeWidth={SW} />
        </IconBtn>
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin dash-spinner" />}
      </div>
      {!fresh ? (
        <Loading error={error} loading={loading} />
      ) : (
        <>
          {next && when ? (
            <Figure
              value={`${when.toLocaleDateString(undefined, { weekday: 'short' })}, ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`}
              detail={next.title}
            />
          ) : (
            <Figure value={fresh.team} detail={fresh.found !== false ? `${fresh.league ? `${fresh.league} · ` : ''}No upcoming match listed` : fresh.league} />
          )}
          {fresh.found === false && (
            <div className="dash-callout">
              Couldn’t find “{fresh.team}” in the sports database, so there are no fixtures — check the spelling (e.g. “Portland Trail Blazers”).{' '}
              <button type="button" className="dash-inline-btn" onClick={() => setEdit(true)}>
                Fix
              </button>
            </div>
          )}
          {next && when && (
            <div className="dash-data dash-data--inline">
              <span>{when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
              {(next.league || fresh.league) && <span>{next.league || fresh.league}</span>}
            </div>
          )}
          {fresh.headlines.length > 0 && (
            <div className="dash-list">
              {fresh.headlines.slice(0, 2).map((h) => {
                const rtl = isHebrewText(h.title);
                return (
                  <a key={h.url} href={h.url} target="_blank" rel="noreferrer" className="dash-row dash-row--link" dir={rtl ? 'rtl' : 'ltr'}>
                    <span className="dash-row__icon" aria-hidden="true">
                      <Newspaper strokeWidth={SW} />
                    </span>
                    <span className="dash-row__text dash-row__text--wrap">{h.title}</span>
                  </a>
                );
              })}
            </div>
          )}
          <div className="dash-actions-row">
            <TextLink onClick={() => void onSendPrompt(`What was the result of ${fresh.team}'s most recent match? Include the date and score.`, { voiceMode: true })}>Last result? Ask {name}</TextLink>
          </div>
        </>
      )}
    </div>
  );
};

interface MarketRow {
  label: string;
  value: string;
  change?: number;
  group?: 'fx' | 'crypto' | 'stock';
  symbol?: string;
  name?: string;
}

const Change: React.FC<{ v?: number }> = ({ v }) =>
  typeof v === 'number' ? (
    <span className="dash-change" data-dir={v >= 0 ? 'up' : 'down'}>
      {v >= 0 ? '+' : '−'}
      {Math.abs(v).toFixed(1)}%
    </span>
  ) : (
    <span className="dash-change" />
  );

/** Search a stock by name or symbol and add it to your watchlist (profile). */
const StockAdder: React.FC<{ stocks: string[] }> = ({ stocks }) => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Array<{ symbol: string; name: string; exchange: string; type: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const needle = q.trim();
    if (needle.length < 2) {
      setResults(null);
      return;
    }
    const t = window.setTimeout(async () => {
      setBusy(true);
      const res = await window.hollo?.widgetData('stock_search', { q: needle }).catch(() => null);
      setResults(res?.ok ? (res.data as typeof results) || [] : []);
      setBusy(false);
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);
  const add = (symbol: string) => {
    if (!stocks.includes(symbol)) void window.hollo?.updateProfile({ stocks: [...stocks, symbol] });
    setQ('');
    setResults(null);
  };
  return (
    <div className="dash-stack dash-gap">
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none dash-spinner" strokeWidth={SW} />
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a stock — name or symbol (e.g. Nvidia, TEVA.TA)" className="pl-8" style={{ paddingLeft: 32 }} />
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin absolute right-3 top-1/2 -translate-y-1/2 dash-spinner" />}
      </div>
      {results && (
        <div className="dash-results">
          {results.length === 0 && !busy && <Muted className="px-3 py-2">Nothing found for “{q}”.</Muted>}
          {results.map((r) => (
            <button key={r.symbol} type="button" onClick={() => add(r.symbol)} className="dash-results__item">
              <b>{r.symbol}</b>
              <span className="dash-row__text">{r.name}</span>
              <span className="dash-row__meta">{r.exchange}</span>
              <Plus strokeWidth={SW} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const MarketsWidget: React.FC<{ state: HolloAppState; glance?: boolean }> = ({ state, glance }) => {
  const stocks = state.profile?.stocks || [];
  const [edit, setEdit] = useState(false);
  const { data, error, loading } = useWidgetData<{ rows: MarketRow[]; fxDate?: string }>('markets', { stocks: stocks.join(',') }, 10 * 60_000);
  const rows = data?.rows || [];
  const fx = rows.filter((r) => r.group === 'fx' || (!r.group && r.label.includes('→')));
  const crypto = rows.filter((r) => r.group === 'crypto' || (!r.group && /bitcoin|ethereum/i.test(r.label)));
  const mine = rows.filter((r) => r.group === 'stock');
  const line = (r: MarketRow, removable = false) => {
    const MIcon = r.group === 'crypto' ? Coins : r.group === 'stock' ? TrendingUp : DollarSign;
    const tone = r.group === 'crypto' ? 'sand' : r.group === 'stock' ? 'lilac' : 'sage';
    return (
      <div key={r.label} className="dash-row" title={r.name}>
        <span className="dash-row__icon" data-tone={tone} aria-hidden="true">
          <MIcon strokeWidth={SW} />
        </span>
        <span className="dash-row__text">
          <span className={r.group === 'stock' ? 'dash-row__strong' : ''}>{r.label}</span>
          {r.name && r.name !== r.label && <span className="dash-row__meta"> {r.name}</span>}
        </span>
        <span className="dash-row__value">{r.value}</span>
        <Change v={r.change} />
        {removable && (
          <IconBtn title="Stop following" danger onClick={() => void window.hollo?.updateProfile({ stocks: stocks.filter((x) => x !== (r.symbol || r.label)) })}>
            <X strokeWidth={SW} />
          </IconBtn>
        )}
      </div>
    );
  };
  if (!data) return <Loading error={error} loading={loading} />;
  // Rate rows read "USD → ₪": the first currency, then the symbol of the one it is priced in
  const [first, second] = fx;
  const priced = (r: MarketRow) => `${r.label.split('→')[1]?.trim() ?? ''}${r.value}`;
  const code = (r: MarketRow) => r.label.split(' ')[0];
  const lead = first || crypto[0] || mine[0];
  const pct = (r?: MarketRow) => (r && typeof r.change === 'number' ? ` ${r.change >= 0 ? '+' : '−'}${Math.abs(r.change).toFixed(1)}%` : '');
  if (glance)
    return lead ? (
      <GlanceBody
        value={first ? priced(first) : lead.value}
        detail={first ? `1 ${code(first)}` : lead.label}
        data={[second ? `${code(second)} ${priced(second)}` : '', ...crypto.slice(0, 1).map((r) => `${r.label.replace(/\s*\(.*\)/, '')} ${r.value}${pct(r)}`), ...mine.slice(0, 2).map((r) => `${r.label}${pct(r)}`)]}
      />
    ) : (
      <Muted>No rates yet.</Muted>
    );
  return (
    <div className="dash-stack">
      {lead && (
        <Figure
          value={first ? priced(first) : lead.value}
          detail={first ? `1 ${code(first)}${second ? ` · 1 ${code(second)} ${priced(second)}` : ''}${data.fxDate ? ` · ECB ${data.fxDate}` : ''}` : lead.label}
        />
      )}
      {fx.length > 0 && (
        <div className="dash-list">
          <SubHead>Currency</SubHead>
          {fx.map((r) => line(r))}
        </div>
      )}
      {crypto.length > 0 && (
        <div className="dash-list">
          <SubHead>Crypto · 24h</SubHead>
          {crypto.map((r) => line(r))}
        </div>
      )}
      <div className="dash-list">
        <SubHead
          extra={
            <button type="button" className="dash-inline-btn" data-accent="true" onClick={() => setEdit((v) => !v)}>
              {edit ? 'Done' : stocks.length ? 'Edit' : '+ Add'}
            </button>
          }
        >
          Your stocks
        </SubHead>
        {mine.map((r) => line(r, edit))}
        {stocks.length === 0 && !edit && <Muted className="dash-row-pad">Follow any stock or ETF — tap “+ Add”.</Muted>}
      </div>
      {edit && <StockAdder stocks={stocks} />}
      {data.fxDate && <Muted className="dash-fineprint">Rates: ECB {data.fxDate} · stocks: Yahoo Finance (may be delayed)</Muted>}
    </div>
  );
};

const SystemWidget: React.FC<{ glance?: boolean }> = ({ glance }) => {
  const { data } = useWidgetData<{ cpuPercent: number; ramPercent: number; diskPercent: number; ramUsedGb: number; ramTotalGb: number; ollamaRunning: boolean; hostname: string }>('system', undefined, 20_000);
  if (!data) return <Loading />;
  const metrics: Array<{ label: string; value: number; sub: string; icon: LucideIcon; tone: Tone }> = [
    { label: 'CPU', value: data.cpuPercent, sub: 'Processor', icon: Cpu, tone: 'rose' },
    { label: 'Memory', value: data.ramPercent, sub: `${data.ramUsedGb}/${data.ramTotalGb} GB`, icon: MemoryStick, tone: 'lilac' },
    { label: 'Disk', value: data.diskPercent, sub: 'Storage', icon: HardDrive, tone: 'sand' },
  ];
  if (glance)
    return <GlanceBody value={`${Math.round(data.cpuPercent)}%`} detail={`CPU · ${data.hostname}`} data={[`Memory ${Math.round(data.ramPercent)}%`, `Disk ${Math.round(data.diskPercent)}%`]} />;
  return (
    <div className="dash-stack dash-sys">
      <div className="dash-sys__head">
        <div className="dash-sys__host">
          <strong>{data.hostname}</strong>
          <span>{data.ramUsedGb} / {data.ramTotalGb} GB unified memory</span>
        </div>
        <StatusBadge tone={data.ollamaRunning ? 'ok' : 'off'}>
          {data.ollamaRunning ? 'Ollama live' : 'Ollama idle'}
        </StatusBadge>
      </div>
      <div className="dash-sys__grid">
        {metrics.map((m) => {
          const Icon = m.icon;
          const hot = m.value > 88;
          return (
            <div key={m.label} className="dash-sys__tile" data-hot={hot ? 'true' : undefined}>
              <div className="dash-sys__tile-top">
                <span className="dash-row__icon" data-tone={m.tone} aria-hidden="true">
                  <Icon strokeWidth={SW} />
                </span>
                <span className="dash-sys__label">{m.label}</span>
              </div>
              <strong className="dash-sys__val">{Math.round(m.value)}%</strong>
              <span className="dash-sys__sub">{m.sub}</span>
              <div className="dash-bar__track">
                <i style={{ width: `${Math.min(100, m.value)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const QuickActionsWidget: React.FC<{ w: HomeWidget; onSendPrompt: SendPrompt }> = ({ w, onSendPrompt }) => {
  const items = parseQuickActions(w.config?.actions);
  return (
    <div className="dash-quick">
      {items.slice(0, 8).map((it) => (
        <button key={it.label} type="button" onClick={() => void (isBriefRequest(it.prompt) ? playTodayBrief() : onSendPrompt(it.prompt, { voiceMode: true }))} className="dash-quick__item" dir="auto" title={isBriefRequest(it.prompt) ? "Play today’s brief" : it.prompt}>
          <span>{it.label}</span>
          <ArrowUpRight strokeWidth={SW} />
        </button>
      ))}
    </div>
  );
};

const AutomationsWidget: React.FC<{ state: HolloAppState; onNavigate: (v: NavView) => void; glance?: boolean }> = ({ state, onNavigate, glance }) => {
  const [running, setRunning] = useState<string | null>(null);
  const list = state.automations.slice(0, 4);
  if (state.automations.length === 0) return <Muted>No automations yet.</Muted>;
  const on = state.automations.filter((a) => a.enabled).length;
  const last = [...state.automations].filter((a) => a.lastRunAt).sort((a, b) => (b.lastRunAt || 0) - (a.lastRunAt || 0))[0];
  if (glance)
    return (
      <GlanceBody
        value={`${on} active`}
        detail={last?.lastRunAt ? `${last.name} · ran ${timeAgo(new Date(last.lastRunAt).toISOString())} ago` : `${state.automations.length} routine${state.automations.length === 1 ? '' : 's'}`}
      />
    );
  return (
    <div className="dash-stack">
      <Figure
        value={`${on} active`}
        detail={last?.lastRunAt ? `Last run · ${last.name} · ${timeAgo(new Date(last.lastRunAt).toISOString())} ago` : `${state.automations.length} routine${state.automations.length === 1 ? '' : 's'}`}
      />
      <div className="dash-list">
        {list.map((a) => (
          <Row key={a.id} title={a.lastResult}>
            <span className="dash-dot" data-on={a.enabled ? 'true' : undefined} />
            <span className="dash-row__text">
              <span className="block truncate" dir="auto">
                {a.name}
              </span>
              <span className="dash-row__sub">
                {a.trigger === 'schedule' && a.schedule ? describeCron(a.schedule) : 'Manual'}
                {a.lastRunAt ? ` · ran ${timeAgo(new Date(a.lastRunAt).toISOString())} ago` : ''}
              </span>
            </span>
            <IconBtn
              title="Run now"
              onClick={async () => {
                setRunning(a.id);
                await window.hollo?.runAutomation(a.id).finally(() => setRunning(null));
              }}
            >
              {running === a.id ? <Loader2 className="animate-spin" /> : <Play strokeWidth={SW} />}
            </IconBtn>
          </Row>
        ))}
      </div>
      <div className="dash-actions-row">
        <TextLink onClick={() => onNavigate('automations')}>Manage</TextLink>
      </div>
    </div>
  );
};

const ConversationsWidget: React.FC<{ state: HolloAppState; onOpenConversation: (id: string) => void; glance?: boolean }> = ({ state, onOpenConversation, glance }) => {
  const chats = state.conversations.filter((thread) => thread.messages.length > 0 && thread.id !== 'conv-briefings');
  const list = chats.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4);
  if (list.length === 0) return <Muted>No conversations yet.</Muted>;
  if (glance)
    return (
      <GlanceBody
        value={`${chats.length} chat${chats.length === 1 ? '' : 's'}`}
        detail={`Latest · ${list[0].title}`}
        data={[`${timeAgo(new Date(list[0].updatedAt).toISOString())} ago`]}
      />
    );
  return (
    <div className="dash-list dash-list--flush">
      {list.map((c) => {
        const rtl = isHebrewText(c.title);
        return (
          <button
            key={c.id}
            type="button"
            dir={rtl ? 'rtl' : 'ltr'}
            className="dash-row dash-row--button"
            onClick={() => onOpenConversation(c.id)}
          >
            <span className="dash-row__icon" data-tone="lilac" aria-hidden="true">
              <MessageSquare strokeWidth={SW} />
            </span>
            <span className="dash-row__text">{c.title}</span>
            <span className="dash-row__meta" dir="ltr">
              {timeAgo(new Date(c.updatedAt).toISOString())}
            </span>
            <ChevronRight className={`dash-row__chev ${rtl ? 'rotate-180' : ''}`} strokeWidth={SW} />
          </button>
        );
      })}
    </div>
  );
};

const MemoryWidget: React.FC<{ state: HolloAppState; onNavigate: (v: NavView) => void; glance?: boolean }> = ({ state, onNavigate, glance }) => {
  const name = assistantNameOf(state);
  const [text, setText] = useState('');
  const all = state.memories.filter((m) => m.pinned);
  const pinned = all.slice(0, 3);
  if (glance) return <GlanceBody value={`${all.length} pinned`} detail={pinned[0]?.title || `Notes ${name} keeps in mind`} />;
  return (
    <div className="dash-stack">
      <Figure value={`${all.length} pinned`} detail={`Notes ${name} keeps in mind`} />
      {pinned.length > 0 && (
        <div className="dash-list">
          {pinned.map((m) => (
            <Row key={m.id} title={m.content}>
              <span className="dash-row__text" dir="auto">
                {m.title}
              </span>
            </Row>
          ))}
        </div>
      )}
      <form
        className="dash-inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await window.hollo?.addMemory({ title: text.trim().slice(0, 48), content: text.trim(), tags: ['quick'], pinned: true });
          setText('');
        }}
      >
        <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Remember that…" />
      </form>
      <div className="dash-actions-row">
        <TextLink onClick={() => onNavigate('knowledge')}>All memories</TextLink>
      </div>
    </div>
  );
};

const ConnectionsWidget: React.FC<{ connectors: ConnectorSummary[]; state: HolloAppState; onNavigate: (v: NavView) => void; glance?: boolean }> = ({ connectors, state, onNavigate, glance }) => {
  const total = connectors.length + state.mcpServers.length;
  const online = connectors.filter((c) => c.enabled && c.status === 'online').length + state.mcpServers.filter((s) => s.status === 'connected').length;
  if (glance) return <GlanceBody value={`${online} of ${total}`} detail="Connected right now" />;
  return (
    <div className="dash-stack">
      <Figure value={`${online} of ${total}`} detail="Connected right now" />
      <div className="dash-badges">
        {connectors.map((c) => (
          <StatusBadge key={c.id} tone={!c.enabled ? 'off' : c.status === 'online' ? 'ok' : c.status === 'error' ? 'error' : 'warn'} title={c.statusDetail}>
            {c.name.replace(/\s*\(.*\)/, '')}
          </StatusBadge>
        ))}
        {state.mcpServers.map((s) => (
          <StatusBadge key={s.id} tone={s.status === 'connected' ? 'ok' : 'off'}>
            {s.name}
          </StatusBadge>
        ))}
      </div>
      <div className="dash-actions-row">
        <TextLink onClick={() => onNavigate('connections')}>Manage connections</TextLink>
      </div>
    </div>
  );
};

const ClockWidget: React.FC<{ w: HomeWidget; glance?: boolean }> = ({ w, glance }) => {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  const zones = (w.config?.zones || 'America/New_York, Europe/London')
    .split(',')
    .map((z) => z.trim())
    .filter(Boolean)
    .slice(0, 4);
  const fmt = (tz?: string) => {
    try {
      return now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: tz });
    } catch {
      return '—';
    }
  };
  if (glance)
    return (
      <GlanceBody
        value={fmt()}
        detail={now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
        data={zones.slice(0, 2).map((z) => `${z.split('/').pop()?.replace(/_/g, ' ')} ${fmt(z)}`)}
      />
    );
  return (
    <div className="dash-stack">
      <Figure value={fmt()} detail={now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} />
      <div className="dash-list">
        {zones.map((z) => (
          <Row key={z}>
            <span className="dash-row__text">{z.split('/').pop()?.replace(/_/g, ' ')}</span>
            <span className="dash-row__value">{fmt(z)}</span>
          </Row>
        ))}
      </div>
    </div>
  );
};

/** Phone glance for the private inbox: who is waiting, and the newest item. */
const InboxGlance: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const items = pendingInbox(state);
  // The three most urgent (replies and group events come before picks), each one line
  return (
    <div className="dash-inbox-glance">
      <strong className="dash-inbox-glance__count">{items.length ? `${items.length} waiting` : 'All caught up'}</strong>
      {items.length ? (
        <ul>
          {items.slice(0, 3).map((i) => (
            <li key={i.id}>
              <bdi>{i.title}</bdi>
              <small dir="auto">{i.source === 'telegram' ? 'Telegram' : 'WhatsApp'} · {i.chatName}</small>
            </li>
          ))}
        </ul>
      ) : (
        <span className="dash-muted">New replies, group events and picks appear here</span>
      )}
    </div>
  );
};

/** Today's calendar as the Mac sends it ('day' widget data; see DayAgenda in electron/extensions.ts) */
interface DayAgenda {
  source: string;
  live: boolean;
  events: Array<{ date?: string; time?: string; title: string }>;
  tasks: Array<{ title: string }>;
  view?: string;
}

/** "Your day" — the concept's dashboard banner: date, "Today in <city>", the facts and one-tap briefings. */
const DayBanner: React.FC<{ state: HolloAppState; onSendPrompt: SendPrompt; weatherCity?: string; onNavigate: DashboardProps['onNavigate'] }> = ({ state, onSendPrompt, weatherCity, onNavigate }) => {
  const weatherRes = useWidgetData<WeatherData>('weather', weatherParams(weatherCity), 10 * 60_000);
  const weather = weatherRes.data;
  // Today's calendar comes from whichever extension brings one (none: the banner leaves it out)
  const dayRes = useWidgetData<DayAgenda | null>('day', undefined, 5 * 60_000);
  const day = dayRes.data;
  const todayKey = localDay();
  const todayEvents = (day?.events || []).filter((e) => !e.date || e.date === todayKey);
  const updatedAt = Math.max(weatherRes.at || 0, day ? dayRes.at || 0 : 0);
  const [open, setOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [briefBusy, setBriefBusy] = useState(false);
  const d = new Date();
  // In the evening the brief button plays (and shows) the evening summary
  const evening = isEveningNow(state);
  const todayBrief = evening ? todaysBrief(state.eveningSummary) : todaysBrief(state.dailyBrief);
  const briefLabel = evening ? 'Evening summary' : 'Brief me';
  const facts: string[] = [];
  if (weather) facts.push(`${Math.round(weather.current.temperature)}° and ${weather.current.condition.toLowerCase()}`);
  if (day) facts.push(todayEvents.length ? `${todayEvents.length} event${todayEvents.length === 1 ? '' : 's'}` : 'a clear calendar');
  if (day?.tasks.length) facts.push(`${day.tasks.length} open task${day.tasks.length === 1 ? '' : 's'}`);
  const city = (weather?.location || weatherCity || state.profile?.city || '').split(',')[0];
  const briefText = todayBrief?.text;
  // One brief button: plays today's brief (writing it first if needed) and shows its text
  const brief = async () => {
    setOpen(true);
    setBriefBusy(!todayBrief);
    try {
      await playTodayBrief();
    } finally {
      setBriefBusy(false);
    }
  };
  return (
    <section className="dash-banner" aria-label="Today’s overview">
      <div className="dash-banner__row">
        <div className="dash-banner__main">
          <Glyph icon={CalendarDays} tone="rose" large />
          <div className="min-w-0">
            <span className="dash-eyebrow">{d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            {city && <strong>{city}</strong>}
            <span className="dash-banner__facts">{facts.length ? `${facts.join(' · ')}` : 'Getting your day together…'}</span>
          </div>
        </div>
        {updatedAt > 0 && (
          <span className="dash-banner__updated">Updated {new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
        )}
        <div className="dash-banner__side">
          {open && briefText && (
            <button type="button" className="dash-inline-btn" onClick={() => setOpen(false)} aria-expanded>
              Hide
            </button>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={briefBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={SW} /> : <Sparkles className="w-3.5 h-3.5" strokeWidth={SW} />}
            disabled={briefBusy}
            onClick={() => void brief()}
          >
            {briefBusy ? 'Writing…' : briefLabel}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void onSendPrompt('What should I focus on next?', { voiceMode: true })}>
            What’s next?
          </Button>
          <DndButton state={state} />
        </div>
      </div>
      {day && (
        <div className="dash-today-plan">
          <ul aria-label="Today’s events">
            {todayEvents.slice(0, 3).map((event, i) => <li key={`${event.time}-${i}`}><time>{event.time}</time><bdi>{event.title}</bdi></li>)}
            {!todayEvents.length && <li>No events today</li>}
          </ul>
          {day.view && <button type="button" className="dash-inline-btn" onClick={() => onNavigate(day.view as NavView)}>Calendar & tasks</button>}
        </div>
      )}
      <details className="dash-today-suggestions" onToggle={(event) => setSuggestionsOpen(event.currentTarget.open)}>
        <summary>Suggested for today</summary>
        {suggestionsOpen && <ForYou bare activitiesOnly onSendPrompt={(prompt) => void onSendPrompt(prompt)} />}
      </details>
      {open && briefText && (
        <p className="dash-banner__brief" dir="auto">
          {briefText}
        </p>
      )}
    </section>
  );
};

/**
 * The side panel's Today, as in the Companion concept: the date, "Today in <city>" with the weather,
 * the brief buttons, then "Coming up" as a quiet timeline. Replaces the page title and the Today card there.
 */
/** The colour of the weather in the Today header: a small tinted badge, the rest stays quiet text. */
function weatherToneOf(condition = ''): { tone: string; icon: LucideIcon } {
  const c = condition.toLowerCase();
  if (/thunder|storm/.test(c)) return { tone: 'storm', icon: CloudLightning };
  if (/snow|sleet|hail|ice/.test(c)) return { tone: 'snow', icon: CloudSnow };
  if (/rain|drizzle|shower/.test(c)) return { tone: 'rain', icon: CloudRain };
  if (/fog|mist|haze/.test(c)) return { tone: 'fog', icon: CloudFog };
  if (/partly|mostly|few|scattered|mainly/.test(c)) return { tone: 'partly', icon: CloudSun };
  if (/cloud|overcast/.test(c)) return { tone: 'cloud', icon: Cloud };
  if (/wind|breeze|gale/.test(c)) return { tone: 'wind', icon: Wind };
  return { tone: 'sun', icon: Sun };
}

/** "10° · partly cloudy · feels 8°", with the weather's own colour and a quick switch for the weather around Hollo. */
const TodayWeather: React.FC<{ state: HolloAppState; weather: WeatherData }> = ({ state, weather }) => {
  const { tone, icon: Icon } = weatherToneOf(weather.current.condition);
  const mode = state.appearance?.weather || 'moments';
  const on = mode !== 'off';
  const toggle = () => {
    // off remembers how it was shown, so on brings back the same
    if (on) { try { localStorage.setItem('hollo.weatherMode', mode); } catch { /* private mode */ } }
    const back = (() => { try { return localStorage.getItem('hollo.weatherMode'); } catch { return null; } })();
    void window.hollo?.updateAppearance({ weather: on ? 'off' : back === 'always' || back === 'still' ? back : 'moments' });
  };
  return (
    <p className="today-head__weather" data-tone={tone}>
      <span className="today-wx__badge" aria-hidden><Icon size={17} strokeWidth={1.9} /></span>
      <strong>{Math.round(weather.current.temperature)}°</strong>
      <span>{weather.current.condition.toLowerCase()}</span>
      <span className="today-wx__dot" aria-hidden>·</span>
      <span>feels {Math.round(weather.current.feelsLike)}°</span>
      <button type="button" className="today-wx__fx" aria-pressed={on} onClick={toggle}
        title={on ? 'Weather around Hollo is on. Click to turn it off' : 'Weather around Hollo is off. Click to turn it on'}
        aria-label={on ? 'Turn off the weather around Hollo' : 'Turn on the weather around Hollo'}>
        <Wand2 size={14} strokeWidth={1.8} />
      </button>
    </p>
  );
};

const TodayHead: React.FC<{ state: HolloAppState; onSendPrompt: SendPrompt; weatherCity?: string; onNavigate: DashboardProps['onNavigate']; tools: React.ReactNode }> = ({ state, onSendPrompt, weatherCity, onNavigate, tools }) => {
  const weather = useWidgetData<WeatherData>('weather', weatherParams(weatherCity), 10 * 60_000).data;
  const [open, setOpen] = useState(false);
  const [briefBusy, setBriefBusy] = useState(false);
  // In the evening the brief button plays (and shows) the evening summary
  const evening = isEveningNow(state);
  const todayBrief = evening ? todaysBrief(state.eveningSummary) : todaysBrief(state.dailyBrief);
  const briefLabel = evening ? 'Evening summary' : 'Brief me';
  const city = (weather?.location || weatherCity || state.profile?.city || '').split(',')[0];
  const brief = async () => {
    setOpen(true);
    setBriefBusy(!todayBrief);
    try {
      await playTodayBrief();
    } finally {
      setBriefBusy(false);
    }
  };
  return (
    <>
      <header className="today-head">
        <div className="today-head__top">
          <span className="dash-eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <div className="today-head__tools">{tools}</div>
        </div>
        <h1 className="today-head__title">{city ? <>Today in <bdi>{city}</bdi></> : 'Today'}</h1>
        {weather && <TodayWeather state={state} weather={weather} />}
        <div className="today-head__actions">
          <Button
            size="sm"
            variant="primary"
            icon={briefBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={SW} /> : <Sparkles className="w-3.5 h-3.5" strokeWidth={SW} />}
            disabled={briefBusy}
            onClick={() => (open && todayBrief?.text ? setOpen(false) : void brief())}
          >
            {briefBusy ? 'Writing…' : open && todayBrief?.text ? 'Hide' : briefLabel}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void onSendPrompt('What should I focus on next?', { voiceMode: true })}>
            What’s next?
          </Button>
          <DndButton state={state} />
        </div>
        {open && todayBrief?.text && <p className="today-head__brief" dir="auto">{todayBrief.text}</p>}
      </header>
    </>
  );
};

/** Coming up: the next events from every connected calendar, as a quiet timeline (a card you can hide). */
const ComingUp: React.FC<{ onNavigate: DashboardProps['onNavigate']; bare?: boolean }> = ({ onNavigate, bare }) => {
  const day = useWidgetData<DayAgenda | null>('day', undefined, 5 * 60_000).data;
  const todayKey = localDay();
  const upcoming = (day?.events || []).filter((e) => !e.date || e.date >= todayKey).slice(0, 4);
  const dayLabel = (date?: string) => {
    if (!date || date === todayKey) return 'Today';
    const d = new Date(`${date}T12:00:00`);
    return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  };
  return (
    <>
      {!day && (
        <section className={`today-sec${bare ? ' today-sec--bare' : ''}`} aria-label="Coming up">
          <div className="today-sec__head">
            <Glyph icon={CalendarDays} tone="rose" />
            <h2>Coming up</h2>
          </div>
          <p className="today-empty">
            Your calendar shows here.{' '}
            <button type="button" className="today-sec__link" onClick={() => onNavigate('connections')}>Connect a calendar</button>
          </p>
        </section>
      )}
      {day && (
        <section className={`today-sec${bare ? ' today-sec--bare' : ''}`} aria-label="Coming up">
          <div className="today-sec__head">
            <Glyph icon={CalendarDays} tone="rose" />
            <h2>Coming up</h2>
            {day.view && <button type="button" className="today-sec__link" onClick={() => onNavigate(day.view as NavView)}>Calendar</button>}
          </div>
          {upcoming.length ? (
            <ol className="today-timeline">
              {upcoming.map((event, i) => (
                <li key={`${event.date}-${event.time}-${i}`}>
                  <time>{event.time || 'All day'}</time>
                  <span><bdi>{event.title}</bdi><small>{dayLabel(event.date)}</small></span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="today-empty">Your calendar is clear.</p>
          )}
        </section>
      )}
    </>
  );
};

// ---------- Frame & board ----------

const WidgetConfigEditor: React.FC<{ w: HomeWidget; onSave: (config: Record<string, string>) => void; onClose: () => void }> = ({ w, onSave, onClose }) => {
  const name = useAssistantName();
  const fields = metaOf(w.type)?.config || [];
  const [draft, setDraft] = useState<Record<string, string>>({ ...(w.type === 'quick_actions' ? { actions: DEFAULT_QUICK } : {}), ...(w.config || {}) });
  return (
    <div className="dash-stack dash-gap">
      {fields.map((f) => (
        <div key={f.key}>
          <div className="dash-field-label">{withName(f.label, name)}</div>
          {f.options ? (
            <div className="dash-segmented">
              {f.options.map((o) => (
                <button key={o.id} type="button" aria-pressed={(draft[f.key] || f.options![0].id) === o.id} onClick={() => setDraft({ ...draft, [f.key]: o.id })}>
                  {o.label}
                </button>
              ))}
            </div>
          ) : f.key === 'actions' ? (
            <textarea dir="auto" value={draft[f.key] || ''} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} rows={5} className="orion-input dash-textarea" />
          ) : (
            <TextInput value={draft[f.key] || ''} placeholder={f.placeholder} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
          )}
        </div>
      ))}
      <div className="flex gap-2 justify-end">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" icon={<Check className="w-3.5 h-3.5" strokeWidth={SW} />} onClick={() => onSave(draft)}>
          Save
        </Button>
      </div>
    </div>
  );
};

/** Where a widget's data comes from — shown at the foot of the card so nothing is a mystery. */
function sourceLine(w: HomeWidget, state: HolloAppState): { text: string; fromProfile: boolean } | null {
  const p = state.profile;
  switch (w.type) {
    case 'weather':
      if (w.config?.city) return { text: `${w.config.city} · Open-Meteo`, fromProfile: false };
      return p?.city ? { text: `${p.city} · from your profile`, fromProfile: true } : { text: 'Location auto-detected — set your city in your profile', fromProfile: true };
    case 'news': {
      const edition = (w.config?.lang || p?.newsEdition || 'en') === 'he' ? 'Israel edition' : 'International edition';
      return { text: `${w.config?.topic ? `Topic: ${w.config.topic}` : 'Top stories'} · ${edition} · Google News`, fromProfile: !w.config?.lang };
    }
    case 'feeds':
      return { text: 'YouTube, X & RSS · read locally on this computer', fromProfile: false };
    case 'sports':
      return p?.teams?.length
        ? { text: `${p.teams.length} team${p.teams.length === 1 ? '' : 's'} · Ask in chat to follow or unfollow`, fromProfile: false }
        : { text: 'Ask in chat to follow any team', fromProfile: false };
    case 'inbox':
      return { text: 'WhatsApp & Telegram · read on this computer by your local model', fromProfile: false };
    case 'foryou':
      return { text: 'From your teams, interests and today’s news', fromProfile: true };
    case 'markets':
      return { text: `ECB rates · CoinGecko${p?.stocks?.length ? ` · ${p.stocks.length} stock${p.stocks.length === 1 ? '' : 's'} you follow` : ''}`, fromProfile: false };
    default: {
      const ext = extensionWidgets()[w.type]?.source?.(state);
      return ext ? { text: ext, fromProfile: false } : null;
    }
  }
}

const CORE_H: Record<CoreWidgetType, number> = {
  briefing: 4, discover: 7, foryou: 6, inbox: 4, weather: 5, news: 6, feeds: 6, sports: 6, markets: 6, quick_actions: 5, automations: 5,
  system: 5, conversations: 5, memory: 5, connections: 5, clock: 5, calendar: 5,
};
const DEFAULT_H = new Proxy({} as Record<string, number>, {
  get: (_t, type: string) => (CORE_H as Record<string, number>)[type] ?? extensionWidgets()[type]?.height ?? 5,
});
const SIZE_W: Record<HomeWidget['size'], number> = { s: 4, m: 8, l: 12 };

const DEFAULT_W: Partial<Record<WidgetType, number>> = {
  briefing: 12,
  discover: 12,
  foryou: 6,
  inbox: 6,
  feeds: 8,
  news: 4,
};

/** Pack widgets into flush 12-column rows where every card in a row shares the same height and no holes remain. */
function packRows(widgets: HomeWidget[]): HomeWidget[] {
  const idealW = (w: HomeWidget) => {
    const preferred = DEFAULT_W[w.type];
    if (preferred) return preferred;
    return Math.min(12, Math.max(4, w.grid?.w || SIZE_W[w.size] || 4));
  };

  const rows: HomeWidget[][] = [];
  let current: HomeWidget[] = [];
  let rowW = 0;
  for (const w of widgets) {
    const gw = idealW(w);
    if (rowW + gw > 12 && current.length > 0) {
      rows.push(current);
      current = [];
      rowW = 0;
    }
    current.push(w);
    rowW += gw;
  }
  if (current.length > 0) rows.push(current);

  const out: HomeWidget[] = [];
  let y = 0;
  for (const row of rows) {
    const baseWidths = row.map(idealW);
    const total = baseWidths.reduce((a, b) => a + b, 0);
    if (total < 12) {
      let extra = 12 - total;
      let i = 0;
      while (extra > 0) {
        baseWidths[i % baseWidths.length] += 1;
        extra -= 1;
        i += 1;
      }
    }
    const rowH = Math.max(...row.map((w) => DEFAULT_H[w.type] || 5));
    let x = 0;
    row.forEach((w, i) => {
      const gw = baseWidths[i];
      out.push({ ...w, grid: { x, y, w: gw, h: rowH } });
      x += gw;
    });
    y += rowH;
  }
  return out;
}

/** Give every widget a grid position (older layouts only had s/m/l sizes). */
function withGrid(widgets: HomeWidget[]): HomeWidget[] {
  if (widgets.every((w) => w.grid)) return widgets;
  const unpositioned = widgets.filter((w) => !w.grid);
  if (unpositioned.length === widgets.length) return packRows(widgets);
  let x = 0;
  let y = widgets.reduce((m, w) => Math.max(m, w.grid ? w.grid.y + w.grid.h : 0), 0);
  let rowH = 0;
  return widgets.map((w) => {
    if (w.grid) return w;
    const gw = SIZE_W[w.size] || 4;
    const gh = DEFAULT_H[w.type] || 5;
    if (x + gw > 12) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    const grid = { x, y, w: gw, h: gh };
    x += gw;
    rowH = Math.max(rowH, gh);
    return { ...w, grid };
  });
}

function dashboardWidgets(layout: HomeLayout): HomeWidget[] {
  // Coming up shows by default until you edit the dashboard (then it stays only if you kept it)
  if (!layout.calendarChosen && !layout.widgets.some((w) => w.type === 'calendar')) {
    layout = { ...layout, widgets: [{ id: 'w-calendar', type: 'calendar', size: 'm', grid: { x: 0, y: 0, w: 8, h: 5 } }, ...layout.widgets.map((w) => (w.grid ? { ...w, grid: { ...w.grid, y: w.grid.y + 5 } } : w))] };
  }
  if (layout.dashboardVersion === 1) return withGrid(layout.widgets);
  const ordered = withGrid(layout.widgets).sort((a, b) => a.grid!.y - b.grid!.y || a.grid!.x - b.grid!.x);
  const today = ordered.find((widget) => widget.type === 'briefing') || { id: 'w-briefing', type: 'briefing', size: 'l' } as const;
  const inbox = ordered.find((widget) => widget.type === 'inbox');
  const discover = ordered.find((widget) => widget.type === 'discover') || { id: 'w-discover', type: 'discover', size: 'l' } as const;
  const remaining = ordered.filter((widget) =>
    !['briefing', 'ext:agenda', 'foryou', 'feeds', 'discover'].includes(widget.type)
    && widget.id !== inbox?.id
    && (widget.type !== 'news' || Boolean(widget.config?.topic?.trim() || widget.config?.lang?.trim())));
  return packRows([today, ...(inbox ? [inbox] : []), discover, ...remaining]);
}


/** The concept's .modal (shares the app's Studio dialog styling). Opens without focusing a field, so the
 *  phone keyboard stays down when you only want to read the widget. */
const DashDialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) {
      d.showModal();
      d.focus();
    }
    const handle = () => closeRef.current();
    d.addEventListener('close', handle);
    return () => d.removeEventListener('close', handle);
  }, []);
  return (
    <dialog
      ref={ref}
      className="cx-dialog dash-dialog"
      tabIndex={-1}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="cx-dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="cx-icon-btn" onClick={() => ref.current?.close()} aria-label="Close dialog" title="Close">
            <X size={19} strokeWidth={SW} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
};

/** On the phone the dashboard is the concept's two-column glance grid; these cards take the full row. */
/** Cards that have a whole screen of their own open it, instead of a pop-up copy of the card */
const OWN_SCREEN: Partial<Record<WidgetType, NavView>> = { inbox: 'needs', automations: 'automations', conversations: 'conversations', memory: 'knowledge', connections: 'connections', discover: 'discover', foryou: 'discover' };
const WIDE_ON_PHONE = new Set<WidgetType>(['briefing', 'discover', 'weather', 'quick_actions', 'inbox', 'foryou']);
const wideOnPhone = (w: HomeWidget) => w.config?.phoneWidth ? w.config.phoneWidth === 'wide' : WIDE_ON_PHONE.has(w.type) || Boolean(extensionWidgets()[w.type]?.wideOnPhone);

export const DashboardView: React.FC<DashboardProps & { onOpenProfile: () => void; onOpenConversation: (id: string) => void; discovery?: React.ReactNode; discoveryList?: React.ReactNode }> = ({ state, connectors, onSendPrompt, onNavigate, onOpenProfile, onOpenConversation, discovery, discoveryList }) => {
  const { t } = useI18n();
  const name = assistantNameOf(state);
  const layout: HomeLayout = state.home;
  const widgets = useMemo(() => dashboardWidgets(layout), [layout]);
  // Cards of plugins that are off or waiting for their source stay in the layout, just not shown
  const hiddenTypes = pluginHiddenWidgets(state, [...BUILTIN_PLUGINS, ...extensionPlugins()]);
  const hiddenKey = hiddenTypes.join(',');
  const shownWidgets = useMemo(() => widgets.filter((w) => !hiddenTypes.includes(w.type) && metaOf(w.type)), [widgets, hiddenKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const ordered = useMemo(() => [...shownWidgets].sort((a, b) => a.grid!.y - b.grid!.y || a.grid!.x - b.grid!.x), [shownWidgets]);
  const phoneOrder = new Map(layout.phoneOrder?.map((id, index) => [id, index]));
  const phoneWidgets = phoneOrder.size
    ? [...ordered].sort((a, b) => (phoneOrder.get(a.id) ?? Infinity) - (phoneOrder.get(b.id) ?? Infinity))
    : ordered;
  const [editing, setEditing] = useState(false);
  const [configuring, setConfiguring] = useState<string | null>(null);
  /** Phone: the widget opened from its glance card */
  const [detail, setDetail] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const { width, containerRef, mounted } = useContainerWidth();
  const addRef = useRef<HTMLDivElement>(null);

  const save = useCallback((next: HomeWidget[]) => window.hollo?.updateHome({ ...layout, dashboardVersion: 1, calendarChosen: true, widgets: next }), [layout]);
  const update = (id: string, patch: Partial<HomeWidget>) => save(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const move = (id: string, direction: number) => {
    const index = phoneWidgets.findIndex((widget) => widget.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= phoneWidgets.length) return;
    const next = [...phoneWidgets];
    [next[index], next[target]] = [next[target], next[index]];
    void window.hollo?.updateHome({ ...layout, dashboardVersion: 1, calendarChosen: true, widgets, phoneOrder: [...next.map((widget) => widget.id), ...(layout.phoneOrder || []).filter((id) => !next.some((w) => w.id === id))] });
  };
  const remove = (id: string) => save(widgets.filter((w) => w.id !== id));
  const add = (type: WidgetType) => {
    const bottom = widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
    save([...widgets, { id: `w-${type}-${Date.now()}`, type, size: metaOf(type)!.defaultSize, grid: { x: 0, y: bottom, w: SIZE_W[metaOf(type)!.defaultSize], h: DEFAULT_H[type] }, config: {} }]);
  };
  const onLayoutChange = (next: Layout) => {
    if (!editing || (width > 0 && width < 1100)) return;
    const byId = new Map(next.map((l) => [l.i, l]));
    const changed = widgets.some((w) => {
      const l = byId.get(w.id);
      return l && (!w.grid || l.x !== w.grid.x || l.y !== w.grid.y || l.w !== w.grid.w || l.h !== w.grid.h);
    });
    if (!changed) return;
    save(widgets.map((w) => {
      const l = byId.get(w.id);
      return l ? { ...w, grid: { x: l.x, y: l.y, w: l.w, h: l.h } } : w;
    }));
  };
  const weatherCity = useMemo(() => widgets.find((w) => w.type === 'weather')?.config?.city, [widgets]);

  const renderBody = (w: HomeWidget, glance = false) => {
    switch (w.type) {
      case 'briefing':
        return <DayBanner state={state} onSendPrompt={onSendPrompt} weatherCity={weatherCity} onNavigate={onNavigate} />;
      case 'discover':
        return discovery;
      case 'calendar':
        return <ComingUp onNavigate={onNavigate} bare />;
      case 'foryou':
        return glance ? <ForYouGlance /> : <ForYou bare onSendPrompt={(p) => void onSendPrompt(p)} onEditInterests={onOpenProfile} />;
      case 'inbox':
        return glance ? (
          <InboxGlance state={state} />
        ) : (
          <PrivateInboxCard
            bare
            state={state}
            limit={w.grid && w.grid.h >= 7 ? 12 : 8}
            onOpenSettings={() => { requestInboxTab('following'); onNavigate('needs'); }}
            onOpenAll={() => onNavigate('needs')}
          />
        );
      case 'weather':
        return <WeatherWidget w={w} glance={glance} />;
      case 'news':
        return <NewsWidget w={w} onSendPrompt={onSendPrompt} glance={glance} />;
      case 'feeds':
        return <FeedsWidget onSendPrompt={onSendPrompt} onNavigate={onNavigate} glance={glance} />;
      case 'sports':
        return <SportsWidget w={w} state={state} onSendPrompt={onSendPrompt} glance={glance} />;
      case 'markets':
        return <MarketsWidget state={state} glance={glance} />;
      case 'quick_actions':
        return <QuickActionsWidget w={w} onSendPrompt={onSendPrompt} />;
      case 'automations':
        return <AutomationsWidget state={state} onNavigate={onNavigate} glance={glance} />;
      case 'system':
        return <SystemWidget glance={glance} />;
      case 'conversations':
        return <ConversationsWidget state={state} onOpenConversation={onOpenConversation} glance={glance} />;
      case 'memory':
        return <MemoryWidget state={state} onNavigate={onNavigate} glance={glance} />;
      case 'connections':
        return <ConnectionsWidget connectors={connectors} state={state} onNavigate={onNavigate} glance={glance} />;
      case 'clock':
        return <ClockWidget w={w} glance={glance} />;
      default: {
        const Ext = extensionWidgets()[w.type]?.Component;
        return Ext ? <Ext state={state} widget={w} glance={glance} onNavigate={onNavigate} /> : null;
      }
    }
  };

  const extensionTypes = Object.entries(extensionWidgets()).filter(([, x]) => x.addable).map(([t]) => t as WidgetType);
  const available = [...(Object.keys(CATALOG) as WidgetType[]), ...extensionTypes].filter((t) => {
    if (['foryou', 'feeds'].includes(t)) return false;
    if (hiddenTypes.includes(t)) return false;
    return t === 'quick_actions' || t === 'news' || t === 'clock' || !widgets.some((w) => w.type === t);
  });

  /** The card body or its settings form, plus the "where this comes from" line. */
  const bodyAndSource = (w: HomeWidget, auto: boolean) => {
    const src = sourceLine(w, state);
    return (
      <>
        <div className={`dash-card__body ${auto ? '' : 'orion-scroll'}`}>
          {configuring === w.id ? (
            <WidgetConfigEditor
              w={w}
              onClose={() => setConfiguring(null)}
              onSave={(config) => {
                update(w.id, { config });
                setConfiguring(null);
              }}
            />
          ) : (
            renderBody(w)
          )}
        </div>
        {src &&
          (w.type === 'sports' ? (
            <div className="dash-card__source dash-card__source--static">{src.text}</div>
          ) : (
            <button
              type="button"
              onClick={w.type === 'inbox' ? () => { requestInboxTab('following'); onNavigate('needs'); } : w.type === 'feeds' ? () => onNavigate('connections') : src.fromProfile ? onOpenProfile : () => setConfiguring(w.id)}
              className="dash-card__source"
              title={w.type === 'feeds' ? 'Manage YouTube & X in Connections' : src.fromProfile ? 'Change in your profile' : 'Change this card'}
            >
              {src.text}
            </button>
          ))}
      </>
    );
  };

  const phoneTools = (w: HomeWidget) => {
    const index = phoneWidgets.indexOf(w);
    const title = metaOf(w.type)?.title || 'Card';
    return (
      <div className="dash-phone-tools" role="group" aria-label={`Arrange ${title}`}>
        <button type="button" className="dash-inline-btn" aria-label={`Move ${title} earlier`} disabled={index === 0} onClick={() => move(w.id, -1)}>↑</button>
        <button type="button" className="dash-inline-btn" aria-label={`Move ${title} later`} disabled={index === phoneWidgets.length - 1} onClick={() => move(w.id, 1)}>↓</button>
        <button type="button" className="dash-inline-btn" onClick={() => update(w.id, { config: { ...w.config, phoneWidth: wideOnPhone(w) ? 'half' : 'wide' } })}>
          {wideOnPhone(w) ? 'Half width' : 'Full width'}
        </button>
      </div>
    );
  };

  const renderCard = (w: HomeWidget, auto = false) => {
    const meta = metaOf(w.type);
    if (!meta) return <div key={w.id} />;
    return (
      <div
        key={w.id}
        className="dash-card"
        data-type={w.type}
        data-editing={editing ? 'true' : undefined}
        data-auto={auto ? 'true' : undefined}
        data-wide={auto && wideOnPhone(w) ? 'true' : undefined}
      >
        <div className={`dash-card__label ${editing && !auto ? 'orion-drag-handle' : ''}`}>
          {editing && !auto && <GripVertical className="dash-card__grip" strokeWidth={SW} />}
          <Glyph icon={meta.icon} tone={meta.tone} />
          <span className="dash-card__title">{t(meta.title)}</span>
          <span className="dash-card__tools">
            {meta.config && (
              <IconBtn title={t('Card settings')} onClick={() => setConfiguring(configuring === w.id ? null : w.id)}>
                <Settings2 strokeWidth={SW} />
              </IconBtn>
            )}
            {editing && (
              <IconBtn title={t('Hide {title}', { title: t(meta.title) })} danger onClick={() => remove(w.id)}>
                <X strokeWidth={SW} />
              </IconBtn>
            )}
          </span>
        </div>
        {editing && auto && phoneTools(w)}
        {bodyAndSource(w, auto)}
      </div>
    );
  };

  /** Phone: the concept's glance card — label, serif figure, detail and data footer. Tap opens the full widget. */
  const renderGlance = (w: HomeWidget) => {
    const meta = metaOf(w.type);
    if (!meta) return <div key={w.id} />;
    if (w.type === 'quick_actions' || w.type === 'briefing' || w.type === 'discover' || editing) return renderCard(w, true);
    const screen = OWN_SCREEN[w.type] || extensionWidgets()[w.type]?.screen;
    const open = editing ? undefined : screen ? () => onNavigate(screen as NavView) : () => setDetail(w.id);
    return (
      <div
        key={w.id}
        className="dash-card dash-card--glance"
        data-type={w.type}
        data-editing={editing ? 'true' : undefined}
        data-wide={wideOnPhone(w) ? 'true' : undefined}
        role={open ? 'button' : undefined}
        tabIndex={open ? 0 : undefined}
        aria-label={open ? `${meta.title} — open` : undefined}
        onClick={open}
        onKeyDown={
          open
            ? (e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  open();
                }
              }
            : undefined
        }
      >
        <div className="dash-card__label">
          <Glyph icon={meta.icon} tone={meta.tone} />
          <span className="dash-card__title">{t(meta.title)}</span>
        </div>
        {renderBody(w, true)}
        {editing && (
          <span className="dash-card__hide">
            <IconBtn title={`Hide ${meta.title}`} danger onClick={() => remove(w.id)}>
              <X strokeWidth={SW} />
            </IconBtn>
          </span>
        )}
      </div>
    );
  };

  // Narrow screens (phone): two-column glance grid in reading order, no dragging
  // the phone app (same breakpoint as App's isPhone); a narrow panel on the computer is not the phone
  const onPhone = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
  const phone = mounted && width > 0 && (onPhone || width < 420);
  // The side panel (desktop): the concept's Today head, "For you" as rows, then the other cards as glance cards
  // The phone uses the same Today as the panel on the computer (one design on both)
  const compact = mounted && width > 0 && (phone || width < 1100);
  const stacked = phone || compact;
  const headTypes: WidgetType[] = compact ? ['briefing', 'discover', 'foryou', 'weather', 'calendar'] : [];
  const glanceWidgets = editing ? phoneWidgets : phoneWidgets.filter((w) => !headTypes.includes(w.type));
  const gridLayout: Layout = shownWidgets.map((w) => ({ i: w.id, x: w.grid!.x, y: w.grid!.y, w: w.grid!.w, h: w.grid!.h, minW: 3, minH: 2 }));
  const detailWidget = stacked && detail ? widgets.find((w) => w.id === detail) : undefined;

  return (
    <Page wide className="dash-page">
      {compact && !editing ? (
        <>
          <TodayHead
            state={state}
            onSendPrompt={onSendPrompt}
            weatherCity={weatherCity}
            onNavigate={onNavigate}
            tools={
              <>
                <IconBtn title="Profile & interests" onClick={onOpenProfile}><UserRound strokeWidth={SW} /></IconBtn>
                <IconBtn title="Refresh all" onClick={() => setRefreshKey((k) => k + 1)}><RefreshCw strokeWidth={SW} /></IconBtn>
                <IconBtn title="Customize" onClick={() => { setEditing(true); setConfiguring(null); }}><SlidersHorizontal strokeWidth={SW} /></IconBtn>
              </>
            }
          />
          {shownWidgets.some((w) => w.type === 'calendar') && <ComingUp onNavigate={onNavigate} />}
          {/* For you: the Discover carousel (swipe or arrows through picks, with pictures) */}
          {(discovery || discoveryList) && shownWidgets.some((w) => w.type === 'discover') && (
            <section className="today-sec today-sec--foryou" aria-label="For you today">{discovery || discoveryList}</section>
          )}
        </>
      ) : (
      <PageHeader
        title={t('Your dashboard')}
        subtitle={
          editing
            ? stacked
              ? t('Use the arrows to rearrange cards, or choose their width.')
              : t('Drag a card by its label, resize it from the corner, or add one below.')
            : t('Your day, updates that need attention, and the stories you follow.')
        }
        actions={
          <div className="dash-head-actions">
            {editing ? (
              <>
                {!stacked && (
                  <Button
                    variant="ghost"
                    title={t('Align all cards into even rows with no empty gaps')}
                    icon={<LayoutGrid className="w-4 h-4" strokeWidth={SW} />}
                    onClick={() => void save(packRows(ordered))}
                  >
                    {t('Align cards')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  icon={<Plus className="w-4 h-4" strokeWidth={SW} />}
                  onClick={() => {
                    addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    addRef.current?.querySelector('button')?.focus({ preventScroll: true });
                  }}
                >
                  {t('Add widget')}
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" className="dash-profile-btn" title={t('Profile & interests')} icon={<UserRound className="w-4 h-4" strokeWidth={SW} />} onClick={onOpenProfile}>
                  <span>{t('Profile & interests')}</span>
                </Button>
                <Button variant="ghost" title={t('Refresh all')} aria-label={t('Refresh all')} className="dash-square-btn" icon={<RefreshCw className="w-4 h-4" strokeWidth={SW} />} onClick={() => setRefreshKey((k) => k + 1)} />
              </>
            )}
            <Button
              variant={editing ? 'primary' : 'ghost'}
              icon={editing ? <Check className="w-4 h-4" strokeWidth={SW} /> : <SlidersHorizontal className="w-4 h-4" strokeWidth={SW} />}
              onClick={() => {
                setEditing((v) => !v);
                setConfiguring(null);
              }}
            >
              {editing ? t('Done') : t('Customize')}
            </Button>
          </div>
        }
      />
      )}

      {compact && !editing && glanceWidgets.length > 0 && <h2 className="today-more">On your dashboard</h2>}
      <div ref={containerRef} key={refreshKey} className={`dash-grid ${editing ? 'orion-grid-editing' : ''}`}>
        {stacked && <div className={`dash-phone-grid ${compact ? 'dash-phone-grid--panel' : ''}`}>{glanceWidgets.map((w) => renderGlance(w))}</div>}
        {mounted && !stacked && (
          <ReactGridLayout
            layout={gridLayout}
            width={width}
            gridConfig={{ cols: 12, rowHeight: 58, margin: [13, 13], containerPadding: [0, 0] }}
            dragConfig={{ enabled: editing, handle: '.orion-drag-handle', cancel: 'button, input, textarea, a' }}
            resizeConfig={{ enabled: editing, handles: ['se', 'e', 's'] }}
            onDragStop={onLayoutChange}
            onResizeStop={onLayoutChange}
          >
            {shownWidgets.map((w) => renderCard(w))}
          </ReactGridLayout>
        )}
      </div>
      {widgets.length === 0 && (
        <div className="dash-empty">
          <Glyph icon={LayoutGrid} tone="sage" large />
          <strong>Your dashboard is clear</strong>
          <span>{editing ? 'Add a widget below to get started.' : 'Choose Customize to add widgets.'}</span>
        </div>
      )}

      {/* Customize: the widgets you can add, as the concept's row of "+ Widget" buttons under the grid */}
      {editing && available.length > 0 && (
        <div ref={addRef} className="dash-add" role="group" aria-label="Add a widget">
          {available.map((t) => {
            const meta = metaOf(t)!;
            return (
              <Button key={t} variant="ghost" title={withName(meta.description, name)} icon={<Plus className="w-4 h-4" strokeWidth={SW} />} onClick={() => add(t)}>
                {meta.title}
              </Button>
            );
          })}
        </div>
      )}

      {detailWidget && (
        <DashDialog
          title={metaOf(detailWidget.type)?.title || ''}
          onClose={() => {
            setDetail(null);
            setConfiguring(null);
          }}
        >
          <div className="dash-detail" data-type={detailWidget.type}>
            {metaOf(detailWidget.type)?.config && configuring !== detailWidget.id && (
              <button type="button" className="dash-link dash-detail__settings" onClick={() => setConfiguring(detailWidget.id)}>
                <Settings2 strokeWidth={SW} /> Card settings
              </button>
            )}
            {bodyAndSource(detailWidget, true)}
          </div>
        </DashDialog>
      )}
    </Page>
  );
};

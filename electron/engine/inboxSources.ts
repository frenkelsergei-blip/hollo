/**
 * Generic Core Inbox Source Registry & Unified Feed Builder.
 *
 * Designed like Calendar's multi-source layers:
 * - Zero hardcoded app names in Inbox UI headings or filter bars.
 * - Any messaging app (WhatsApp, Telegram, or future Signal, Viber, Slack, iMessage),
 *   any mail provider (Apple Mail, Gmail, Outlook), any social/feed watcher (X, YouTube,
 *   Podcasts, RSS, or future Threads), and automation alerts all register dynamically as
 *   InboxSourceDescriptors.
 * - Each source can be toggled ON/OFF in Inbox via `privacy.hiddenSources` (like Calendar layers).
 *
 * Pure module (no Electron/fs): safe to import from backend, renderer, and unit tests.
 */

import type { AutomationRule, HolloAppState, InboxItem } from '../types';
import { xHandlesOf } from './automationSettings';
import { cleanInboxText } from './inboxFormat';

export type InboxSourceCategory = 'messages' | 'mail' | 'feeds' | 'automations';

export interface InboxSourceDescriptor {
  /** Stable source id (e.g. 'whatsapp', 'telegram', 'mail', 'x', 'youtube', 'podcasts', 'rss', 'automations', or any future id like 'signal', 'viber', 'threads') */
  id: string;
  label: string;
  labelHe: string;
  category: InboxSourceCategory;
  color: string;
  connected: boolean;
  /** Whether this source currently surfaces items inside Inbox → For you */
  shownInInbox: boolean;
  /** Count of followed targets (chats, handles, feeds, rules) */
  followedCount: number;
  /** Short status / summary line */
  detail?: string;
  detailHe?: string;
}

export interface KnownSourceMeta {
  label: string;
  labelHe: string;
  category: InboxSourceCategory;
  color: string;
}

/**
 * Extensible metadata table for known source ids. Any unknown future source id
 * (e.g. 'signal', 'viber', 'threads', 'slack', 'discord', or a custom MCP source)
 * automatically gets a clean capitalized label and accent color without UI edits.
 */
export const KNOWN_INBOX_SOURCES: Record<string, KnownSourceMeta> = {
  whatsapp: { label: 'WhatsApp', labelHe: 'WhatsApp', category: 'messages', color: '#16794c' },
  telegram: { label: 'Telegram', labelHe: 'Telegram', category: 'messages', color: '#0284c7' },
  signal: { label: 'Signal', labelHe: 'Signal', category: 'messages', color: '#3a76f0' },
  viber: { label: 'Viber', labelHe: 'Viber', category: 'messages', color: '#7360f2' },
  slack: { label: 'Slack', labelHe: 'Slack', category: 'messages', color: '#611f69' },
  imessage: { label: 'Messages', labelHe: 'הודעות', category: 'messages', color: '#24a148' },
  mail: { label: 'Email', labelHe: 'מייל', category: 'mail', color: '#c24b2c' },
  x: { label: 'X', labelHe: 'X', category: 'feeds', color: '#1d9bf0' },
  threads: { label: 'Threads', labelHe: 'Threads', category: 'feeds', color: '#111111' },
  youtube: { label: 'YouTube', labelHe: 'YouTube', category: 'feeds', color: '#dc2626' },
  podcasts: { label: 'Podcasts', labelHe: 'פודקאסטים', category: 'feeds', color: '#8b5cf6' },
  rss: { label: 'News & RSS', labelHe: 'חדשות ו-RSS', category: 'feeds', color: '#d97706' },
  automations: { label: 'Routines', labelHe: 'שגרות', category: 'automations', color: '#5f7a52' },
};

const FALLBACK_COLORS = ['#6d5bd0', '#0e7490', '#b45309', '#be185d', '#3f6212'];

export type InboxStateSlice = Pick<HolloAppState, 'privacy' | 'inbox' | 'mailInbox' | 'automations' | 'connectorEnabled' | 'connectorConfigs'>;

/**
 * Pluggable Inbox provider interface so extensions, future messaging connectors (Signal, Viber,
 * Slack, Threads), or custom integrations can register themselves into Inbox without editing core.
 */
export interface InboxProvider {
  id: string;
  label: string;
  labelHe?: string;
  category: InboxSourceCategory;
  color?: string;
  isConnected: (state: InboxStateSlice) => boolean;
  followedCount?: (state: InboxStateSlice) => number;
  detail?: (state: InboxStateSlice, lang: 'en' | 'he') => string | undefined;
  poll?: (state: HolloAppState) => Promise<{ items?: InboxItem[] }>;
}

const registeredProviders = new Map<string, InboxProvider>();

export function registerInboxProvider(provider: InboxProvider): void {
  const key = provider.id.trim().toLowerCase();
  if (!key) return;
  registeredProviders.set(key, { ...provider, id: key });
}

export function unregisterInboxProvider(id: string): void {
  registeredProviders.delete(id.trim().toLowerCase());
}

export function listInboxProviders(): InboxProvider[] {
  return [...registeredProviders.values()];
}

export function sourceMetaFor(id: string): KnownSourceMeta {
  const key = id.toLowerCase();
  const custom = registeredProviders.get(key);
  if (custom) {
    return {
      label: custom.label,
      labelHe: custom.labelHe || custom.label,
      category: custom.category,
      color: custom.color || FALLBACK_COLORS[0],
    };
  }
  if (KNOWN_INBOX_SOURCES[key]) return KNOWN_INBOX_SOURCES[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  const nice = id
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    label: nice,
    labelHe: nice,
    category: 'feeds',
    color: FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length],
  };
}

export function categoryLabel(cat: InboxSourceCategory, lang: 'en' | 'he' = 'en'): string {
  if (lang === 'he') {
    switch (cat) {
      case 'messages': return 'הודעות';
      case 'mail': return 'מייל';
      case 'feeds': return 'מעקבים ופידים';
      case 'automations': return 'אוטומציות';
    }
  }
  switch (cat) {
    case 'messages': return 'Messages';
    case 'mail': return 'Email';
    case 'feeds': return 'Feeds & watches';
    case 'automations': return 'Automations';
  }
}

function splitList(raw: unknown): string[] {
  return String(raw || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Dynamically discovers every Inbox source from the user's current state
 * (connected messaging apps, mail, X/social watches, YouTube, Podcasts, RSS, Routines,
 * plus any future messaging source present in `inbox.chats`).
 */
export function discoverInboxSources(state: InboxStateSlice): InboxSourceDescriptor[] {
  const hidden = new Set((state.privacy?.hiddenSources || []).map((s) => s.toLowerCase()));
  const shown = (id: string) => !hidden.has(id.toLowerCase());
  const sources: InboxSourceDescriptor[] = [];
  const seen = new Set<string>();

  const push = (desc: InboxSourceDescriptor) => {
    const k = desc.id.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    sources.push(desc);
  };

  // 0. Dynamically registered pluggable Inbox providers (extensions, custom connectors, future sources)
  for (const p of registeredProviders.values()) {
    const connected = Boolean(p.isConnected(state));
    const count = p.followedCount ? p.followedCount(state) : 0;
    const meta = sourceMetaFor(p.id);
    push({
      id: p.id,
      label: meta.label,
      labelHe: meta.labelHe,
      category: meta.category,
      color: meta.color,
      connected,
      shownInInbox: shown(p.id),
      followedCount: count,
      detail: p.detail ? p.detail(state, 'en') : connected ? 'Connected' : 'Off',
      detailHe: p.detail ? p.detail(state, 'he') : connected ? 'מחובר' : 'כבוי',
    });
  }

  // 1. Messaging sources (WhatsApp, Telegram, plus any future chat source in inbox.chats)
  const chats = state.inbox?.chats || [];
  const followedIds = new Set([
    ...(state.privacy?.importantChats || []),
    ...(state.privacy?.watchedGroups || []),
    ...(state.privacy?.pickChannels || []),
  ]);
  const msgSourceIds = new Set<string>();
  if (state.privacy?.whatsappEnabled) msgSourceIds.add('whatsapp');
  if (state.privacy?.telegramEnabled) msgSourceIds.add('telegram');
  for (const c of chats) if (c.source) msgSourceIds.add(c.source);
  for (const it of state.inbox?.items || []) if (it.source) msgSourceIds.add(it.source);

  for (const id of msgSourceIds) {
    const connected = id === 'whatsapp'
      ? Boolean(state.privacy?.whatsappEnabled)
      : id === 'telegram'
        ? Boolean(state.privacy?.telegramEnabled)
        : true;
    const meta = sourceMetaFor(id);
    const followedCount = chats.filter((c) => (c.source || 'whatsapp') === id && followedIds.has(c.id)).length;
    push({
      id,
      label: meta.label,
      labelHe: meta.labelHe,
      category: 'messages',
      color: meta.color,
      connected,
      shownInInbox: shown(id),
      followedCount,
      detail: connected ? `${followedCount} followed chats` : 'Off',
      detailHe: connected ? `${followedCount} שיחות במעקב` : 'כבוי',
    });
  }

  // 2. Email source (Apple Mail / Gmail / Outlook)
  const mailOn = Boolean(state.privacy?.mailInbox);
  const mailAccounts = Object.keys(state.mailInbox?.accounts || {}).length;
  push({
    id: 'mail',
    label: KNOWN_INBOX_SOURCES.mail.label,
    labelHe: KNOWN_INBOX_SOURCES.mail.labelHe,
    category: 'mail',
    color: KNOWN_INBOX_SOURCES.mail.color,
    connected: mailOn,
    shownInInbox: mailOn && shown('mail'),
    followedCount: mailAccounts,
    detail: mailOn ? 'Smart email triage active' : 'Turn on to surface important emails',
    detailHe: mailOn ? 'סינון מיילים חשובים פעיל' : 'הפעל כדי להציג מיילים שמחכים לתשובה',
  });

  // 3. Tracked Social & Feeds (X, YouTube, Podcasts, News/RSS)
  const feeds = (state.connectorConfigs?.feeds || {}) as Record<string, unknown>;
  const xHandles = new Set<string>();
  for (const r of state.automations || []) {
    for (const h of xHandlesOf(r.xProfile)) xHandles.add(h.toLowerCase());
  }
  const xConnected = Boolean(state.connectorEnabled?.feeds && feeds.useSignedInX) || xHandles.size > 0;
  if (xConnected) {
    push({
      id: 'x',
      label: KNOWN_INBOX_SOURCES.x.label,
      labelHe: KNOWN_INBOX_SOURCES.x.labelHe,
      category: 'feeds',
      color: KNOWN_INBOX_SOURCES.x.color,
      connected: Boolean(state.connectorEnabled?.feeds && feeds.useSignedInX),
      shownInInbox: shown('x'),
      followedCount: xHandles.size,
      detail: `${xHandles.size} watched profiles`,
      detailHe: `${xHandles.size} חשבונות במעקב`,
    });
  }

  const ytCount = splitList(feeds.youtubeChannels).length;
  if (ytCount > 0 || Boolean(feeds.useSignedInYouTube)) {
    push({
      id: 'youtube',
      label: KNOWN_INBOX_SOURCES.youtube.label,
      labelHe: KNOWN_INBOX_SOURCES.youtube.labelHe,
      category: 'feeds',
      color: KNOWN_INBOX_SOURCES.youtube.color,
      connected: Boolean(state.connectorEnabled?.feeds),
      shownInInbox: shown('youtube'),
      followedCount: ytCount,
      detail: `${ytCount} channels`,
      detailHe: `${ytCount} ערוצים`,
    });
  }

  const applePods = Array.isArray(feeds.applePodcastShows)
    ? (feeds.applePodcastShows as Array<{ feedUrl?: string }>).filter((s) => Boolean(s.feedUrl)).length
    : splitList(feeds.applePodcastFeeds).length;
  const podCount = splitList(feeds.podcastFeeds).length + applePods;
  if (podCount > 0) {
    push({
      id: 'podcasts',
      label: KNOWN_INBOX_SOURCES.podcasts.label,
      labelHe: KNOWN_INBOX_SOURCES.podcasts.labelHe,
      category: 'feeds',
      color: KNOWN_INBOX_SOURCES.podcasts.color,
      connected: Boolean(state.connectorEnabled?.feeds),
      shownInInbox: shown('podcasts'),
      followedCount: podCount,
      detail: `${podCount} shows`,
      detailHe: `${podCount} פודקאסטים`,
    });
  }

  const rssCount = new Set([...splitList(feeds.newsFeeds), ...splitList(feeds.rssFeeds)]).size;
  if (rssCount > 0) {
    push({
      id: 'rss',
      label: KNOWN_INBOX_SOURCES.rss.label,
      labelHe: KNOWN_INBOX_SOURCES.rss.labelHe,
      category: 'feeds',
      color: KNOWN_INBOX_SOURCES.rss.color,
      connected: Boolean(state.connectorEnabled?.feeds),
      shownInInbox: shown('rss'),
      followedCount: rssCount,
      detail: `${rssCount} feeds`,
      detailHe: `${rssCount} פידים`,
    });
  }

  // 4. Automations / Routines updates
  const activeAutomations = (state.automations || []).filter((r) => r.enabled && !r.xProfile).length;
  if (activeAutomations > 0) {
    push({
      id: 'automations',
      label: KNOWN_INBOX_SOURCES.automations.label,
      labelHe: KNOWN_INBOX_SOURCES.automations.labelHe,
      category: 'automations',
      color: KNOWN_INBOX_SOURCES.automations.color,
      connected: true,
      shownInInbox: shown('automations'),
      followedCount: activeAutomations,
      detail: `${activeAutomations} active routines`,
      detailHe: `${activeAutomations} שגרות פעילות`,
    });
  }

  return sources;
}

export interface TrackedFeedEntry {
  id: string;
  sourceId: string;
  sourceLabel: string;
  sourceColor: string;
  category: 'feeds' | 'automations';
  from: string;
  title: string;
  detail?: string;
  sourceText?: string;
  at: number;
  link?: string;
  ruleId?: string;
}

/**
 * Surfaces recent tracked posts from social/X watches (last 48h) and recent non-brief routine runs (last 24h)
 * into the generic Inbox feed, respecting the user's Inbox layer toggles (`hiddenSources`).
 */
export function collectTrackedInboxEntries(
  state: Pick<HolloAppState, 'privacy' | 'automations'>,
  now = Date.now(),
): TrackedFeedEntry[] {
  const hidden = new Set((state.privacy?.hiddenSources || []).map((s) => s.toLowerCase()));
  const entries: TrackedFeedEntry[] = [];
  const seenUrls = new Set<string>();

  // 1. Fresh posts from watched X profiles (within 48h)
  if (!hidden.has('x')) {
    const meta = sourceMetaFor('x');
    const cutoff = now - 48 * 3600_000;
    for (const rule of (state.automations || []) as AutomationRule[]) {
      if (!rule.enabled || !rule.xProfile?.items?.length) continue;
      for (const post of rule.xProfile.items.slice(0, 6)) {
        const at = post.published ? Date.parse(post.published) : 0;
        if (!at || !Number.isFinite(at) || at < cutoff) continue;
        if (post.url && seenUrls.has(post.url)) continue;
        if (post.url) seenUrls.add(post.url);
        const body = cleanInboxText(post.excerpt || post.title || '');
        if (!body) continue;
        const who = post.author || `@${rule.xProfile.handle}`;
        entries.push({
          id: `xpost-${post.url || `${rule.id}-${at}`}`,
          sourceId: 'x',
          sourceLabel: meta.label,
          sourceColor: meta.color,
          category: 'feeds',
          from: who,
          title: body.length > 110 ? `${body.slice(0, 108)}…` : body,
          detail: body.length > 110 ? body : undefined,
          sourceText: (post.excerpt || post.title || '').trim(),
          at,
          link: post.url,
          ruleId: rule.id,
        });
      }
    }
  }

  // 2. Recent automation reports (non-brief, within 24h)
  if (!hidden.has('automations')) {
    const meta = sourceMetaFor('automations');
    const cutoff = now - 24 * 3600_000;
    for (const rule of (state.automations || []) as AutomationRule[]) {
      if (!rule.enabled || rule.xProfile || rule.kind === 'morning_brief' || rule.id === 'auto-1') continue;
      const latest = rule.runs?.[0];
      if (!latest || !latest.ok || !latest.output || latest.at < cutoff) continue;
      const cleaned = cleanInboxText(latest.output);
      if (!cleaned) continue;
      entries.push({
        id: `auto-${rule.id}-${latest.at}`,
        sourceId: 'automations',
        sourceLabel: meta.label,
        sourceColor: meta.color,
        category: 'automations',
        from: rule.name,
        title: cleaned.length > 110 ? `${cleaned.slice(0, 108)}…` : cleaned,
        detail: cleaned.length > 110 ? cleaned.slice(0, 220) : undefined,
        sourceText: latest.output,
        at: latest.at,
        ruleId: rule.id,
      });
    }
  }

  return entries.sort((a, b) => b.at - a.at).slice(0, 20);
}

/** Filters messaging InboxItems against the user's Inbox layer toggles (`hiddenSources`). */
export function filterByInboxLayers<T extends { source?: string; chatId?: string }>(
  items: T[],
  hiddenSources?: string[],
): T[] {
  if (!hiddenSources || hiddenSources.length === 0) return items;
  const hidden = new Set(hiddenSources.map((s) => s.toLowerCase()));
  return items.filter((i) => {
    const src = (i.source || (i.chatId?.startsWith('tg:') ? 'telegram' : 'whatsapp')).toLowerCase();
    return !hidden.has(src);
  });
}

/** Dynamic header kicker summarizing active categories (zero hardcoded brand names). */
export function inboxCategoriesKicker(sources: InboxSourceDescriptor[], lang: 'en' | 'he' = 'en'): string {
  const cats = new Set<InboxSourceCategory>();
  for (const s of sources) {
    if (s.connected && s.shownInInbox) cats.add(s.category);
  }
  const order: InboxSourceCategory[] = ['messages', 'mail', 'feeds', 'automations'];
  const labels = order.filter((c) => cats.has(c)).map((c) => categoryLabel(c, lang));
  if (!labels.length) return lang === 'he' ? 'מרכז הודעות ומעקבים' : 'Unified Inbox';
  return labels.join(' · ');
}

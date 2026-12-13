/**
 * The Connections page sorts accounts and sources into a few groups people recognise, so the page
 * stays easy to scan as the list grows. Setup's "What do you use?" step uses the same groups.
 * A connector not named here lands in "From your apps" (or "Built in" for core ones).
 */
export interface ConnectionGroup {
  key: string;
  title: string;
  hint: string;
  ids: string[];
}

export const CONNECTION_GROUPS: ConnectionGroup[] = [
  { key: 'messages', title: 'Messages', hint: 'Chats read on this computer, only the ones you pick.', ids: ['whatsapp', 'whatsapp_self', 'whatsapp_line', 'telegram'] },
  { key: 'mail', title: 'Mail & calendar', hint: 'Your inbox, calendar and to-dos.', ids: ['google_workspace', 'microsoft365', 'email'] },
  { key: 'music', title: 'Music', hint: 'Your listening, playlists and playing on this computer.', ids: ['music', 'youtube_music', 'spotify', 'apple_music'] },
  { key: 'watch', title: 'Movies & TV', hint: 'What you watched and what’s new on your services.', ids: ['netflix', 'streaming_guide'] },
  { key: 'news', title: 'News & feeds', hint: 'Channels, accounts and podcasts you follow.', ids: ['feeds'] },
  { key: 'home', title: 'Home', hint: 'Lights and devices at home.', ids: ['home_assistant'] },
];

export const groupOf = (connectorId: string): ConnectionGroup | undefined => CONNECTION_GROUPS.find((g) => g.ids.includes(connectorId));
export const GROUPED_IDS = CONNECTION_GROUPS.flatMap((g) => g.ids);

/* ---------- Connections page: tiles in three groups (plus Advanced, folded) ---------- */
/** Parts of one connector shown as connections of their own (Feeds is YouTube, X, Podcasts and News) */
export type Part = 'youtube' | 'x' | 'podcasts' | 'news';
export type TileGroup = 'mail' | 'media' | 'home';

export interface Tile {
  /** connector id, or "<connector>:<part>" */
  key: string;
  connectorId: string;
  part?: Part;
  group: TileGroup;
  title?: string;
  /** One line on the tile */
  short?: string;
  /** The dialog's lead, when it differs from the connector's description */
  lead?: string;
  /** Always on, part of Hollo: shown with its group, never under Connected */
  basic?: boolean;
}

export const TILE_GROUPS: Array<{ key: TileGroup; title: string }> = [
  { key: 'mail', title: 'Mail, calendar & messages' },
  { key: 'media', title: 'Music, TV & feeds' },
  { key: 'home', title: 'Home & this computer' },
];

export const TILES: Tile[] = [
  { key: 'google_workspace', connectorId: 'google_workspace', group: 'mail', title: 'Google account', short: 'Gmail and Google Calendar directly, even when the computer is off.' },
  { key: 'microsoft365', connectorId: 'microsoft365', group: 'mail', short: 'Outlook mail, calendar and To Do. Best on Windows.' },
  { key: 'whatsapp_self', connectorId: 'whatsapp_self', group: 'mail', title: 'Talk to Hollo in WhatsApp', short: 'Write “Hollo, …” in your Message-yourself chat.' },
  { key: 'whatsapp_line', connectorId: 'whatsapp_line', group: 'mail', title: 'WhatsApp line', short: 'Your own Business number: forward group messages to Hollo. Mac and Windows.' },
  { key: 'telegram', connectorId: 'telegram', group: 'mail', title: 'Telegram bot', short: 'Chat with Hollo or receive alerts through your own Telegram bot.' },
  { key: 'email', connectorId: 'email', group: 'mail', title: 'Send email (SMTP)', short: 'Send from Hollo with an app password.' },
  { key: 'music', connectorId: 'music', group: 'media', short: 'Plays and controls music on this computer.' },
  { key: 'youtube_music', connectorId: 'youtube_music', group: 'media', short: 'History, likes and playlists.' },
  { key: 'spotify', connectorId: 'spotify', group: 'media', short: 'Your listening and playing. Needs Premium.' },
  { key: 'apple_music', connectorId: 'apple_music', group: 'media', short: 'The Music app on this Mac.' },
  { key: 'netflix', connectorId: 'netflix', group: 'media', short: 'Viewing activity and My List.' },
  { key: 'streaming_guide', connectorId: 'streaming_guide', group: 'media', title: 'What’s new to watch', short: 'New on your services, and where to watch.' },
  { key: 'feeds:youtube', connectorId: 'feeds', part: 'youtube', group: 'media', title: 'YouTube', short: 'Your subscriptions and channels you add.', lead: 'New videos from your YouTube subscriptions and the channels you add, for Discover and chat.' },
  { key: 'feeds:x', connectorId: 'feeds', part: 'x', group: 'media', title: 'X', short: 'Accounts you follow, or a List.', lead: 'Posts from the accounts you follow on X, a List or profiles you add.' },
  { key: 'feeds:podcasts', connectorId: 'feeds', part: 'podcasts', group: 'media', title: 'Podcasts', short: 'Apple Podcasts, RSS shows & priority picks.', lead: 'Follow podcasts from your Apple Podcasts library, by show name, or via RSS link.' },
  { key: 'feeds:news', connectorId: 'feeds', part: 'news', group: 'media', title: 'News & blogs', short: 'News sites, blogs and Substacks (RSS).', lead: 'Follow news sites, blogs and Substack publications via their RSS feed URLs.' },
  { key: 'home_assistant', connectorId: 'home_assistant', group: 'home', short: 'Lights, devices and scenes.' },
  { key: 'mac_system', connectorId: 'mac_system', group: 'home', title: 'This computer', short: 'Open apps, timers, volume and system controls.' },
  { key: 'web_search', connectorId: 'web_search', group: 'home', title: 'Web search', short: 'Live answers with sources.', basic: true },
  { key: 'weather', connectorId: 'weather', group: 'home', title: 'Weather', short: 'Forecast for your city.', basic: true },
];

/** Which settings and which "Try it" belong to each part */
export const PART_KEYS: Record<Part, string[]> = {
  youtube: ['useSignedInYouTube', 'youtubeChannels'],
  x: ['useSignedInX', 'xFeedUrl'],
  podcasts: ['podcastFeeds', 'preferredPodcastShows', 'applePodcastFeeds'],
  news: ['newsFeeds', 'rssFeeds'],
};
export const PART_TEST: Record<Part, string> = {
  youtube: 'fetch_youtube',
  x: 'fetch_x',
  podcasts: 'fetch_podcasts',
  news: 'fetch_news',
};

/**
 * Sources (electron/engine/capabilities.ts SOURCES) and your own chats: each is a tile of its own,
 * whatever way in reads it, so nothing is read that the page doesn't show.
 */
export const SOURCE_TILES: Array<{ key: string; group: TileGroup }> = [
  { key: 'source:mail', group: 'mail' },
  { key: 'source:calendar', group: 'mail' },
  { key: 'source:contacts', group: 'mail' },
  { key: 'source:notes', group: 'mail' },
  { key: 'msg:whatsapp', group: 'mail' },
  { key: 'msg:telegram', group: 'mail' },
  { key: 'source:files', group: 'home' },
];

const splitEntries = (v: unknown) =>
  String(v || '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** A part is "connected" once something of it is set up. Pure, for tests. */
export function partIsSet(part: Part, config: Record<string, unknown>): boolean {
  if (part === 'x') {
    const url = String(config.xFeedUrl || '').trim();
    const curated = Boolean(url && !/^https?:\/\/(www\.)?(x|twitter)\.com\/home\/?$/i.test(url));
    return Boolean(config.useSignedInX) || curated;
  }
  const has = (k: string) => Boolean(config[k] && String(config[k]).trim());
  return PART_KEYS[part].some(has);
}

/** Focused status line for a single split tile (never leaks YouTube/X status into Podcasts or News). */
export function partStatusDetail(part: Part, config: Record<string, unknown>): string {
  if (part === 'youtube') {
    const parts: string[] = [];
    if (config.useSignedInYouTube) parts.push('Signed-in YouTube account');
    const ch = splitEntries(config.youtubeChannels).length;
    if (ch) parts.push(`${ch} channel${ch === 1 ? '' : 's'}`);
    return parts.join(' · ') || 'Not set up yet';
  }
  if (part === 'x') {
    const parts: string[] = [];
    if (config.useSignedInX) parts.push('Signed-in X account');
    const url = String(config.xFeedUrl || '').trim();
    if (url && !/^https?:\/\/(www\.)?(x|twitter)\.com\/home\/?$/i.test(url)) parts.push('Curated List / URL');
    return parts.join(' · ') || 'Not set up yet';
  }
  if (part === 'podcasts') {
    const apple = splitEntries(config.applePodcastFeeds).length;
    const manual = splitEntries(config.podcastFeeds).length;
    const prio = splitEntries(config.preferredPodcastShows).length;
    const parts: string[] = [];
    if (apple) parts.push(`${apple} from Apple Podcasts`);
    if (manual) parts.push(`${manual} added via RSS`);
    if (prio) parts.push(`${prio} priority`);
    return parts.join(' · ') || 'No podcasts followed yet';
  }
  const news = new Set([...splitEntries(config.newsFeeds), ...splitEntries(config.rssFeeds)]).size;
  return news ? `${news} feed${news === 1 ? '' : 's'} active` : 'No news or blog feeds yet';
}

/** Patch config to disconnect only one part of `feeds` without turning off the others. */
export function clearPartConfig(part: Part, config: Record<string, unknown>): Record<string, unknown> {
  const next = { ...config };
  if (part === 'youtube') {
    next.useSignedInYouTube = false;
    next.youtubeChannels = '';
  } else if (part === 'x') {
    next.useSignedInX = false;
    next.xFeedUrl = '';
  } else if (part === 'podcasts') {
    next.podcastFeeds = '';
    next.preferredPodcastShows = '';
    next.applePodcastFeeds = '';
    next.applePodcastShows = [];
    next.applePriorityFeeds = '';
    next.applePodcastsSyncedAt = 0;
  } else if (part === 'news') {
    next.newsFeeds = '';
    next.rssFeeds = '';
  }
  return next;
}

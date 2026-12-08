/**
 * The plugin store: ready-made plugins you can add (Settings → Plugins → Plugin store). Installing
 * one writes it to ~/.hollo/plugins like any plugin you add, so it can be turned off or uninstalled.
 * More come as pull requests: add an entry here (docs/PLUGINS.md). Pure data, shared by the Mac and
 * the windows; every entry is checked by the tests.
 */
export interface CatalogEntry {
  /** Suggested to you ("Because you follow AI in Discover") when you follow one of these Discover
   *  topics or have one of these connections on */
  suggestFor?: { topics?: string[]; connectors?: string[] };
  manifest: Record<string, unknown>;
}

export const PLUGIN_CATALOG: CatalogEntry[] = [
  {
    suggestFor: { topics: ['Tech', 'AI', 'Coding', 'Startups', 'Programming', 'Open-source AI', 'AI agents'] },
    manifest: {
      apiVersion: 1,
      id: 'hacker-news',
      name: 'Hacker News',
      icon: 'newspaper',
      description: 'Search Hacker News from chat, and add startup and programming stories to Discover.',
      version: '1.0.0',
      discoverTopics: [
        'Startups',
        { label: 'Programming', query: 'programming language release OR open source project', terms: ['programming', 'rust', 'python', 'typescript', 'open source'] },
      ],
      http: {
        baseUrl: 'https://hn.algolia.com/api/v1',
        healthEndpoint: '/search?query=test&hitsPerPage=1',
        actions: [
          { name: 'search', description: 'Search Hacker News stories by words; returns titles, links, points and comment counts', method: 'GET', path: '/search', paramsSchema: { query: 'string', tags: 'string? (story, comment, ask_hn, show_hn)' } },
          { name: 'front_page', description: 'The stories on the Hacker News front page right now', method: 'GET', path: '/search?tags=front_page' },
        ],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'wikipedia',
      name: 'Wikipedia',
      icon: 'book',
      description: 'Look things up on Wikipedia from chat: search articles and read their summaries.',
      version: '1.0.0',
      http: {
        baseUrl: 'https://en.wikipedia.org',
        healthEndpoint: '/w/api.php?action=query&meta=siteinfo&format=json',
        actions: [
          { name: 'search', description: 'Search English Wikipedia; returns article titles and snippets', method: 'GET', path: '/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=5', paramsSchema: { srsearch: 'string (the words to search)' } },
          { name: 'summary', description: 'The opening summary of one article', method: 'GET', path: '/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&format=json', paramsSchema: { titles: 'string (the article title)' } },
        ],
      },
    },
  },
];

export const catalogEntry = (id: string) => PLUGIN_CATALOG.find((e) => e.manifest.id === id);

/**
 * The Discover topic packs (Tech news, Sports news, World news, Science news) are gone: following a
 * topic is part of Discover itself (Discover → Follow a topic), so a topic never shows up both as
 * "in Discover" and as something to install. Kept here so an installed pack can be carried over
 * once: its topics become topics you follow, and its file moves to ~/.hollo/plugins-retired.
 */
export const RETIRED_TOPIC_PACKS: Array<{ id: string; name: string; topics: string[] }> = [
  { id: 'discover-tech', name: 'Tech news', topics: ['Tech', 'AI', 'Coding', 'Gaming'] },
  { id: 'discover-sports', name: 'Sports news', topics: ['Sports', 'Champions League', 'Football transfers'] },
  { id: 'discover-world', name: 'World news', topics: ['World news', 'International relations', 'Space technology'] },
  { id: 'discover-science', name: 'Science news', topics: ['Science', 'Health research', 'Climate'] },
];


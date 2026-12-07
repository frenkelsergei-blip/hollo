/**
 * Ready-made plugins that ship with Hollo as templates (Settings → Plugins → Available). Installing
 * one writes it to ~/.hollo/plugins like any plugin you add, so it can be turned off, edited or
 * uninstalled. Pure data, shared by the Mac and the windows; every entry is checked by the tests.
 */
export interface CatalogEntry {
  /** Shown in "Choose your features" during setup */
  setup?: boolean;
  manifest: Record<string, unknown>;
}

export const PLUGIN_CATALOG: CatalogEntry[] = [
  {
    setup: true,
    manifest: {
      apiVersion: 1,
      id: 'discover-tech',
      name: 'Discover: tech',
      description: 'Adds tech, AI, coding and gaming stories to Discover.',
      version: '1.0.0',
      discoverTopics: ['Tech', 'AI', 'Coding', 'Gaming'],
    },
  },
  {
    setup: true,
    manifest: {
      apiVersion: 1,
      id: 'discover-sports',
      name: 'Discover: sports',
      description: 'Adds sports headlines, the Champions League and transfer news to Discover, beyond the teams you follow.',
      version: '1.0.0',
      discoverTopics: ['Sports', 'Champions League', 'Football transfers'],
    },
  },
  {
    setup: true,
    manifest: {
      apiVersion: 1,
      id: 'discover-world',
      name: 'Discover: world',
      description: 'Adds world news, international relations and space to Discover.',
      version: '1.0.0',
      discoverTopics: ['World news', 'International relations', 'Space technology'],
    },
  },
  {
    setup: true,
    manifest: {
      apiVersion: 1,
      id: 'discover-science',
      name: 'Discover: science',
      description: 'Adds science, health research and climate stories to Discover.',
      version: '1.0.0',
      discoverTopics: [
        { label: 'Science', query: 'science discovery research study', terms: ['science', 'study', 'research', 'scientists', 'מדע', 'מחקר'] },
        { label: 'Health research', query: 'medical research breakthrough', terms: ['medical', 'health', 'disease', 'treatment', 'רפואה', 'בריאות'] },
        { label: 'Climate', query: 'climate change energy', terms: ['climate', 'emissions', 'renewable', 'אקלים'] },
      ],
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'hacker-news',
      name: 'Hacker News',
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

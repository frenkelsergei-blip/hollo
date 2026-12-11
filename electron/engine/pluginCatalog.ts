/**
 * The plugin store: ready-made apps you can add (Apps → Gallery). Installing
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
  {
    manifest: {
      apiVersion: 1,
      id: 'habits',
      name: 'Habit Tracker',
      icon: 'star',
      description: 'Track daily habits with a simple checklist and weekly check-ins, from its screen or in chat.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'habits',
            label: 'Habits',
            fields: [
              { name: 'date', type: 'date', default: 'today' },
              { name: 'habit', type: 'text', required: true },
              { name: 'done', type: 'bool', default: true },
              { name: 'notes', type: 'text' },
            ],
          },
        ],
      },
      screen: {
        label: 'Habits',
        template: 'tracker',
        views: [
          { type: 'checklist', collection: 'habits' },
          { type: 'table', collection: 'habits' },
        ],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'expenses',
      name: 'Expense Log',
      icon: 'wallet',
      description: 'Log everyday expenses by category, see weekly totals, and ask Hollo how much you spent.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'expenses',
            label: 'Expenses',
            fields: [
              { name: 'date', type: 'date', default: 'today' },
              { name: 'item', type: 'text', required: true },
              { name: 'amount', type: 'number', required: true },
              { name: 'category', type: 'choice', options: ['food', 'home', 'transport', 'shopping', 'bills', 'other'], default: 'other' },
              { name: 'notes', type: 'text' },
            ],
          },
        ],
      },
      screen: {
        label: 'Expenses',
        template: 'tracker',
        views: [
          { type: 'stat', collection: 'expenses', field: 'amount', agg: 'sum', label: 'Total logged' },
          { type: 'chart', collection: 'expenses', field: 'amount', agg: 'sum', by: 'week' },
          { type: 'table', collection: 'expenses' },
        ],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'groceries',
      name: 'Grocery List',
      icon: 'shopping',
      description: 'A private grocery checklist you can add to by voice or chat and check off from your phone.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'items',
            label: 'Groceries',
            fields: [
              { name: 'item', type: 'text', required: true },
              { name: 'qty', type: 'text' },
              { name: 'aisle', type: 'choice', options: ['produce', 'dairy', 'bakery', 'pantry', 'frozen', 'household', 'other'], default: 'other' },
              { name: 'done', type: 'bool', default: false },
            ],
          },
        ],
      },
      screen: {
        label: 'Groceries',
        template: 'tracker',
        views: [
          { type: 'checklist', collection: 'items' },
          { type: 'table', collection: 'items' },
        ],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'workouts',
      name: 'Workout Log',
      icon: 'dumbbell',
      description: 'Log runs, gym sessions and stretches with duration and weekly minutes charts, privately on this computer.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'sessions',
            label: 'Workouts',
            fields: [
              { name: 'date', type: 'date', default: 'today' },
              { name: 'activity', type: 'text', required: true },
              { name: 'minutes', type: 'number', unit: 'min', required: true },
              { name: 'feeling', type: 'choice', options: ['great', 'ok', 'tired'], default: 'ok' },
              { name: 'notes', type: 'text' },
            ],
          },
        ],
      },
      screen: {
        label: 'Workouts',
        template: 'tracker',
        views: [
          { type: 'stat', collection: 'sessions', field: 'minutes', agg: 'sum', label: 'Total minutes' },
          { type: 'chart', collection: 'sessions', field: 'minutes', agg: 'sum', by: 'week' },
          { type: 'table', collection: 'sessions' },
        ],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'reading-list',
      name: 'Reading List',
      icon: 'leaf',
      description: 'Save books and articles to read, track what you are reading now, and keep short takeaways.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'reads',
            label: 'Reading list',
            fields: [
              { name: 'title', type: 'text', required: true },
              { name: 'author', type: 'text' },
              { name: 'kind', type: 'choice', options: ['book', 'article', 'paper'], default: 'book' },
              { name: 'status', type: 'choice', options: ['want', 'reading', 'done'], default: 'want' },
              { name: 'notes', type: 'text' },
            ],
          },
        ],
      },
      screen: {
        label: 'Reading',
        template: 'tracker',
        views: [{ type: 'table', collection: 'reads' }],
      },
    },
  },
  {
    manifest: {
      apiVersion: 1,
      id: 'travel-trips',
      name: 'Trip Packing',
      icon: 'plane',
      description: 'Packing checklists and essentials for upcoming trips — ask Hollo to add items before you fly.',
      version: '1.0.0',
      data: {
        collections: [
          {
            name: 'packing',
            label: 'Packing list',
            fields: [
              { name: 'trip', type: 'text', required: true },
              { name: 'item', type: 'text', required: true },
              { name: 'category', type: 'choice', options: ['clothes', 'tech', 'documents', 'toiletries', 'other'], default: 'other' },
              { name: 'done', type: 'bool', default: false },
            ],
          },
        ],
      },
      screen: {
        label: 'Trips',
        template: 'tracker',
        views: [
          { type: 'checklist', collection: 'packing' },
          { type: 'table', collection: 'packing' },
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


import { applyAutomationSettings } from '../../electron/engine/automationSettings';
import { BUILTIN_PLUGINS, pluginStatuses } from '../../electron/engine/plugins';
import { extensionPlugins } from '../extensions';
import { SAMPLE_DATA, SAMPLE_MANIFEST, SAMPLE_SCREEN, samplePlugin } from './samplePlugin';
import type { AutomationRule, AutomationSettings } from '../types/hollo';
/**
 * Dev-only stand-in for the Electron bridge so the UI can be previewed in a plain browser
 * (`npm run dev:vite`, then open http://localhost:5173). Uses sample data from mockData.json —
 * no real keys, conversations or services. Never loaded in the packaged app.
 */
import publicMock from './mockData.json';

// This build's own sample data, when a personal folder is here
const personalMock = Object.values(import.meta.glob('../personal/mockData.json', { eager: true, import: 'default' }))[0] as
  | { connectors?: unknown[]; state?: Record<string, unknown>; widgets?: Record<string, unknown> }
  | undefined;
const mock = {
  ...publicMock,
  connectors: [...(personalMock?.connectors || []), ...publicMock.connectors] as typeof publicMock.connectors,
  state: { ...publicMock.state, ...(personalMock?.state || {}) } as typeof publicMock.state,
  widgets: { ...publicMock.widgets, ...(personalMock?.widgets || {}) } as typeof publicMock.widgets,
};
import type { ChatMessage, Conversation, EnglishPracticeSession, EnglishTracker, ModelRoutingMode, RoutingPolicy } from '../types/hollo';
import { modelModeReply, parseModelModeCommand } from '../../electron/engine/modelMode';
import { parseHelpAnswer, pickSections, splitGuide } from '../../electron/engine/helpCenter';
import userGuide from '../../docs/USER_GUIDE.md?raw';
import pluginsGuide from '../../docs/PLUGINS.md?raw';

type Listener = (state: unknown) => void;

const mockWake = { chunks: 0, listeners: new Set<(ev: { phrase: string }) => void>() };

export function installMockBridge(): void {
  if ((window as unknown as { hollo?: unknown }).hollo) return;
  let state = structuredClone(mock.state) as Record<string, any>;
  state.modelRoutingMode ??= 'auto';
  state.remote = state.remote || { enabled: true, port: 4321, openAtLogin: true };
  const mockRemote = () => ({
    enabled: Boolean(state.remote.enabled),
    running: Boolean(state.remote.enabled),
    port: 4321,
    pin: '482913',
    urls: [
      { label: 'Anywhere, with voice (Tailscale HTTPS)', url: 'https://mac-mini.tail1234.ts.net', kind: 'tailscale_https' },
      { label: 'Home Wi-Fi', url: 'http://192.168.1.24:4321', kind: 'lan' },
    ],
    tailscale: 'running',
    pairedDevices: 1,
  });
  state.brain = state.brain || { folder: '/Users/you/Documents/Hollo Brain', projectsFolder: '/Users/you/Projects', autoLearn: true, interviewDone: [] };
  state.appearance = state.appearance || { font: 'rubik', textScale: 1, density: 'comfortable', radius: 18, glass: 0.78, background: 'aurora', motion: 'full', glow: 0.6 };
  state.memories = [
    { id: 'm1', title: 'Residence', content: 'Lives in Lisbon (fictional preview data).', category: 'routine', source: 'conversation', pinned: false, tags: [], createdAt: Date.now() },
    { id: 'm2', title: 'Family', content: 'Married with two children.', category: 'family', source: 'conversation', pinned: true, tags: [], createdAt: Date.now() },
    { id: 'm3', title: 'Fitness goal', content: 'Training for a half marathon in March.', category: 'goals', source: 'conversation', pinned: false, tags: [], createdAt: Date.now() },
    { id: 'm4', title: 'Project: rift-arena', content: 'A tactical top-down 3v3 arena shooter with several game modes.', category: 'projects', source: 'projects', pinned: false, tags: [], createdAt: Date.now() },
    ...(state.memories || []),
    // A fuller (fictional) brain so the Graph preview looks like a lived-in one
    ...([
      ['Partner', 'Partner Sam works in design.', 'family'],
      ['Kids schedule', 'Kindergarten pickup at 16:30 on weekdays.', 'family'],
      ['Grandparents', 'Sunday lunch with the grandparents most weeks.', 'family'],
      ['Day job', 'Frontend lead at a small travel startup.', 'work'],
      ['Team standup', 'Daily standup at 9:30.', 'work'],
      ['Stack', 'TypeScript, React, Electron, a bit of Python.', 'work'],
      ['Project: home dashboard', 'An offline-first family dashboard on a wall tablet.', 'projects'],
      ['Project: plant watering', 'Small ESP32 sensor that pings when the plants are dry.', 'projects'],
      ['Project: recipe box', 'A tiny app for the family recipes.', 'projects'],
      ['Morning run', 'Runs 5 km three mornings a week.', 'health'],
      ['Sleep', 'Tries to sleep before 23:30.', 'health'],
      ['Coffee', 'Flat white, no sugar.', 'preferences'],
      ['Short answers', 'Prefers short, direct answers.', 'preferences'],
      ['Football', 'Supports Harbor City FC.', 'interests'],
      ['Sci-fi books', 'Reading a lot of sci-fi lately.', 'interests'],
      ['Board games', 'Friday board-game night with friends.', 'interests'],
      ['Learn Portuguese', 'Wants to hold a conversation in Portuguese by summer.', 'goals'],
      ['Grocery day', 'Big grocery run on Thursdays.', 'routine'],
      ['Gym', 'Gym is 10 minutes from home.', 'routine'],
    ] as const).map(([title, content, category], i) => ({ id: `mx${i}`, title, content, category, source: 'conversation', pinned: i === 3, tags: [], createdAt: Date.now() - i * 86400000 })),
  ];
  state.profile = state.profile || { city: 'Lisbon', teams: [{ name: 'Harbor City FC' }], newsEdition: 'en', interests: 'AI, football' };
  // Preview look from the URL (?canvas=rose&mode=dark), used for the website screenshots.
  if (typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search);
    const canvas = q.get('canvas'); const mode = q.get('look') || q.get('mode');
    if (canvas) state.appearance = { ...state.appearance, canvas };
    if (mode === 'dark' || mode === 'light') state.appearance = { ...state.appearance, mode };
    if (q.get('sample') === 'plugin') state.plugins = { ...(state.plugins || {}), 'league-table': true };
  }
  // Preview counts as set up unless the URL asks for the first-run flow (?onboarding=1).
  const wantsSetup = typeof location !== 'undefined' && new URLSearchParams(location.search).has('onboarding');
  (state as { setupCompletedAt?: number }).setupCompletedAt = wantsSetup ? undefined : Date.now();
  const hr = 3600_000;
  state.privacy = state.privacy || { whatsappEnabled: true, telegramEnabled: true, pickChannels: [], pickInterests: '', replyNudgeHours: 3, importantChats: [], watchedGroups: ['g1@g.us'], notify: true, quietFrom: '22:30', quietTo: '07:30' };
  state.inbox = state.inbox || {
    whatsapp: { status: 'ok', detail: 'Reading 4 chats on this Mac (read-only)', checkedAt: Date.now() },
    telegram: { status: 'off', detail: '', checkedAt: 0 },
    chats: [
      { id: 'mom@s.whatsapp.net', name: 'Mom', source: 'whatsapp', isGroup: false, unread: 2, lastAt: Date.now() - 3.2 * hr, lastFromMe: false },
      { id: 'g1@g.us', name: 'Kindergarten parents', isGroup: true, unread: 14, lastAt: Date.now() - 0.5 * hr, lastFromMe: false },
      { id: 'dan@s.whatsapp.net', name: 'Dan', isGroup: false, unread: 0, lastAt: Date.now() - 5 * hr, lastFromMe: true },
      { id: 'g2@g.us', name: 'Family', isGroup: true, unread: 3, lastAt: Date.now() - 26 * hr, lastFromMe: false },
    ],
    items: [
      { id: 'n1', source: 'whatsapp', kind: 'reply_nudge', chatId: 'mom@s.whatsapp.net', chatName: 'Mom', title: 'Mom has been waiting for your reply for 3 hours', detail: 'Are you coming for lunch on Saturday?', at: Date.now() - 3.2 * hr, status: 'new', createdAt: Date.now() },
      { id: 'n2', source: 'telegram', kind: 'reply_nudge', chatId: 'tg:5550001', chatName: 'Noa Levi', title: 'Noa Levi waits', detail: 'Can you send me the slides from yesterday before 5?', at: Date.now() - 26 * hr, status: 'new', createdAt: Date.now() },
      { id: 'n3', source: 'whatsapp', kind: 'reply_nudge', chatId: '972501234567@s.whatsapp.net', chatName: 'Yossi (plumber)', title: 'Yossi waits', at: Date.now() - 4.5 * 24 * hr, status: 'new', createdAt: Date.now() },
      { id: 'e1', source: 'whatsapp', kind: 'group_event', chatId: 'g1@g.us', chatName: 'Kindergarten parents', title: 'Holiday party at the kindergarten', detail: 'Friday at 11:00, bring something sweet', at: Date.now() - hr, event: { title: 'Holiday party at the kindergarten', date: '2026-12-04', time: '11:00' }, status: 'new', createdAt: Date.now() },
      { id: 'p1', source: 'telegram', kind: 'pick', chatId: 'tg:-1001', chatName: 'Hot deals', title: 'Noise-cancelling headphones, 30% off', detail: 'You asked for noise-cancelling headphones', at: Date.now() - 2 * hr, link: 'https://t.me/example/123', status: 'new', createdAt: Date.now() },
      { id: 'q1', source: 'whatsapp', kind: 'group_note', chatId: 'g1@g.us', chatName: 'Kindergarten parents', title: 'Pay the class fund by Wednesday', at: Date.now() - hr, status: 'new', createdAt: Date.now() },
    ],
    groupCursor: {},
  };
  state.packages = state.packages || [
    { number: 'LP00712345678901', label: 'AliExpress · earbuds', addedAt: Date.now() - 5 * 24 * hr, checkedAt: Date.now(), status: 'Arrived at destination country', lastEventAt: Date.now() - 7 * hr, delivered: false, events: [] },
    { number: 'RS123456789NL', addedAt: Date.now() - 9 * 24 * hr, checkedAt: Date.now(), status: 'Delivered', lastEventAt: Date.now() - 30 * hr, delivered: true, events: [] },
  ];
  state.watches = state.watches || [
    { id: 'w1', title: 'Flights Tel Aviv → Rome in February under $300', goal: 'Tell me when a round trip to Rome in February drops under $300', condition: 'A round trip TLV–FCO in February under $300', query: 'Tel Aviv Rome February round trip price', everyMinutes: 360, untilHit: true, status: 'active', lang: 'en', createdAt: Date.now() - 3 * 24 * hr, lastCheckedAt: Date.now() - 2 * hr, lastValue: '$341 · Wizz Air · 12–16 Feb', lastSummary: 'Cheapest round trip found is $341; still above $300.',
      checks: [
        { at: Date.now() - 2 * hr, met: false, value: '$341 · Wizz Air · 12–16 Feb', summary: 'Cheapest round trip found is $341; still above $300.', sources: [{ title: 'Google Flights', url: 'https://www.google.com/travel/flights' }] },
        { at: Date.now() - 8 * hr, met: false, value: '$356 · ITA', summary: 'Lowest fare $356.' },
      ] },
    { id: 'w2', title: 'Coldplay tickets in Tel Aviv', goal: 'Let me know when Coldplay tickets for Tel Aviv go on sale', condition: 'Tickets for a Coldplay show in Tel Aviv are on sale', query: 'Coldplay Tel Aviv tickets on sale', everyMinutes: 720, untilHit: true, status: 'paused', lang: 'en', createdAt: Date.now() - 6 * 24 * hr, lastCheckedAt: Date.now() - 30 * hr, lastSummary: 'No Israel date announced yet.', checks: [] },
    { id: 'w3', title: 'Sony WH-1000XM6 under $300', goal: 'Tell me when the Sony XM6 is under $300', condition: 'Price under $300 at a major store', query: 'Sony WH-1000XM6 price', everyMinutes: 1440, untilHit: true, status: 'done', doneReason: 'hit', lang: 'en', createdAt: Date.now() - 12 * 24 * hr, lastCheckedAt: Date.now() - 26 * hr, lastValue: '$289 at Amazon', lastSummary: 'Amazon lists it at $289 (holiday deal).', alertedAt: Date.now() - 26 * hr, alertedValue: '$289 at Amazon',
      checks: [{ at: Date.now() - 26 * hr, met: true, alerted: true, value: '$289 at Amazon', summary: 'Amazon lists it at $289 (holiday deal).' }] },
  ];
  const listeners = new Set<Listener>();
  const emit = () => listeners.forEach((l) => l(state));
  const patch = (key: string) => async (p: Record<string, unknown>) => {
    state = { ...state, [key]: { ...state[key], ...p } };
    emit();
    return state[key];
  };

  const sampleTracker: EnglishTracker = { notes: '', sessions: [] };
  state.englishTracker = sampleTracker;
  const findThread = (id: string): Conversation | undefined => state.conversations.find((item: Conversation) => item.id === id);
  const makeMessage = (id: string, role: ChatMessage['role'], content: string, kind: 'turn' | 'saved' = 'turn'): ChatMessage => ({
    id: crypto.randomUUID(), timestamp: Date.now(), role, content, englishPractice: { sessionId: id, kind },
  });
  const changed = () => { state = { ...state, conversations: [...state.conversations], englishTracker: { ...sampleTracker } }; emit(); };
  const api: Record<string, unknown> = {
    // Settings → Plugins: no list from disk here (the page falls back to the plugins it knows), and the topics Discover follows
    listPlugins: async () => {
      const sample = new URLSearchParams(location.search).get('sample') === 'plugin' ? samplePlugin() : null;
      return { plugins: sample ? pluginStatuses(state, [...BUILTIN_PLUGINS, ...extensionPlugins(), sample]) : undefined, errors: [], folder: '~/.hollo/plugins', discoverTopics: ['Sports', 'AI', 'Tech', 'Claude', 'Coding', 'World news'] };
    },
    pluginScreen: async (id: string) => (id === SAMPLE_MANIFEST.id ? SAMPLE_SCREEN : null),
    runPluginAction: async (id: string, action: string) => (id === SAMPLE_MANIFEST.id && action === 'table' ? { ok: true, summary: 'League table · table', data: SAMPLE_DATA } : { ok: false, summary: 'Not in the preview' }),
    addAutomation: async (settings: AutomationSettings) => {
      state = { ...state, automations: [{ ...applyAutomationSettings(settings), id: crypto.randomUUID() }, ...state.automations] };
      emit();
      return state.automations;
    },
    updateAutomation: async (id: string, settings: AutomationSettings) => {
      const current: AutomationRule | undefined = state.automations.find((rule: AutomationRule) => rule.id === id);
      if (!current) throw new Error('This automation is no longer available.');
      const updated = { ...applyAutomationSettings(settings, current), id };
      state = { ...state, automations: state.automations.map((rule: AutomationRule) => rule.id === id ? updated : rule) };
      emit();
      return state.automations;
    },
    toggleAutomation: async (id: string) => {
      state = { ...state, automations: state.automations.map((rule: AutomationRule) => rule.id === id ? { ...rule, enabled: !rule.enabled } : rule) };
      emit();
      return state.automations;
    },
    createConversation: async (title = 'New Conversation') => {
      const now = Date.now();
      const thread: Conversation = { id: crypto.randomUUID(), title, createdAt: now, updatedAt: now, messages: [] };
      state = { ...state, conversations: [thread, ...state.conversations], activeConversationId: thread.id };
      emit();
      return thread;
    },
    selectConversation: async (id: string) => {
      if (!findThread(id)) throw new Error('This chat is no longer available.');
      state = { ...state, activeConversationId: id };
      emit();
      return state;
    },
    renameConversation: async (id: string, title: string) => {
      const thread = findThread(id);
      if (!thread) throw new Error('This chat is no longer available.');
      thread.title = title.trim();
      changed();
      return state;
    },
    deleteConversation: async (id: string) => {
      const conversations: Conversation[] = state.conversations.filter((thread: Conversation) => thread.id !== id);
      state = { ...state, conversations, activeConversationId: state.activeConversationId === id ? conversations[0]?.id : state.activeConversationId };
      emit();
      return state;
    },
    beginEnglishPractice: async (threadId: string, topic?: string) => {
      const thread = findThread(threadId);
      if (!thread) throw new Error('Open a conversation before starting practice.');
      let session = sampleTracker.sessions.find((item) => item.conversationId === threadId && !item.endedAt);
      const opening = makeMessage(session?.id ?? crypto.randomUUID(), 'assistant', 'Let’s practise English. Tell me about one thing you did today.');
      if (!session) {
        session = { id: opening.englishPractice!.sessionId, conversationId: threadId, startedAt: Date.now(), topic: topic || 'Everyday conversation', turns: 0, spokenTurns: 0 };
        sampleTracker.sessions.unshift(session);
        thread.messages.push(opening);
        changed();
      }
      return { session, opening };
    },
    englishPracticeTurn: async (id: string, text: string, spoken: boolean) => {
      const session = sampleTracker.sessions.find((item) => item.id === id);
      if (!session || session.endedAt) throw new Error('This practice has ended.');
      const thread = findThread(session.conversationId);
      session.turns += 1;
      if (spoken) session.spokenTurns += 1;
      const reply = makeMessage(id, 'assistant', 'Thanks for sharing. What was the most interesting part?');
      thread?.messages.push(makeMessage(id, 'user', text), reply);
      changed();
      return reply;
    },
    finishEnglishPractice: async (id: string) => {
      const session = sampleTracker.sessions.find((item) => item.id === id);
      if (!session) throw new Error('Practice not found.');
      if (!session.endedAt) {
        session.endedAt = Date.now();
        if (session.turns) {
          session.review = { recap: 'You described an event and added detail.', focus: 'Use one transition to connect two ideas.', corrections: [], vocabulary: [{ word: 'afterwards', meaning: 'At a later time.' }] };
          findThread(session.conversationId)?.messages.push(makeMessage(id, 'assistant', 'I saved this practice in your English tracker.', 'saved'));
        }
        changed();
      }
      return session;
    },
    saveEnglishNotes: async (notes: string) => { sampleTracker.notes = notes.trim(); changed(); },
    getState: async () => state,
    getProviderHealth: async () => mock.health,
    listConnectors: async () => mock.connectors,
    // Help: the helper finds the real guide sections; the answer itself is a sample
    helpInfo: async () => ({ platform: 'darwin', codingAgents: ['claude', 'codex'], workshop: '~/.hollo/plugin-workshop' }),
    helpAsk: async (question: string) => {
      await new Promise((r) => setTimeout(r, 900));
      const sections = pickSections(question, [...splitGuide(userGuide, 'user guide'), ...splitGuide(pluginsGuide, 'plugin guide')]).map((x) => ({ ...x, text: x.text.slice(0, 4000) }));
      const he = /[\u0590-\u05FF]/.test(question);
      const answer = he
        ? 'אפשר לחבר את טלגרם בשלוש דקות:\n1. פתחו את **@BotFather** בטלגרם ושלחו `/newbot`.\n2. העתיקו את הטוקן ל-**Connections → Telegram Bot** ולחצו Test.\n3. שלחו לבוט את הקוד `/pair` שמופיע שם.\n\nטלגרם עדיין **כבוי** אצלך.\n[[open:connections]]\n[[try:What can you do on Telegram?]]'
        : 'Hollo has three ready-made plugins you haven’t installed yet, and you can make your own:\n1. **Install a ready-made one**: Help → Plugins & connections → Install. It starts off; turn it on after the review.\n2. **Describe a new one**: Build a plugin → Write it. The AI on this computer writes it.\n3. **Need code?** Build it with Claude Code, which is installed here.\n[[install:wikipedia]]\n[[build]]\n[[open:settings:plugins]]';
      const parsed = parseHelpAnswer(answer, ['wikipedia', 'hacker-news']);
      return { ok: true, ...parsed, sections };
    },
    setBuiltinInstalled: async (id: string, installed: boolean) => {
      const removed = new Set(state.pluginsRemoved || []);
      if (installed) removed.delete(id); else removed.add(id);
      state.pluginsRemoved = [...removed];
      if (installed) state.plugins = { ...(state.plugins || {}), [id]: true };
      changed();
      return state;
    },
    setPluginIcon: async (id: string, icon: string | null) => {
      const next = { ...(state.pluginIcons || {}) };
      if (icon) next[id] = icon;
      else delete next[id];
      state.pluginIcons = next;
      changed();
      return state;
    },
    setPluginSuggests: async (id: string, on: boolean) => {
      state.pluginSuggestions = { ...(state.pluginSuggestions || {}), [id]: on };
      changed();
      return state;
    },
    buildPlugin: async (description: string, tool = 'claude') => {
      const now = Date.now();
      const job = { id: `job-${now}`, tool, project: 'Plugin workshop', projectPath: '~/.hollo/plugin-workshop', workdir: '~/.hollo/worktrees/plugin-workshop', branch: 'orion/premier-league-1207-1930', task: description, status: 'running', startedAt: now, updatedAt: now, turns: 1,
        steps: [{ at: now, kind: 'info', text: 'Working on branch orion/premier-league-1207-1930' }, { at: now, kind: 'tool', text: 'Reading WORKSHOP.md' }] };
      state.codingJobs = [job, ...(state.codingJobs || [])];
      changed();
      setTimeout(() => {
        Object.assign(job, { status: 'done', endedAt: Date.now(), summary: 'Made a **plugin manifest** in `plugins/premier-league/plugin.json`: three Discover topics (results, table, transfers) and two actions on TheSportsDB’s free API. No key needed.', changes: '2 files changed, 48 insertions(+)\nplugins/premier-league/plugin.json\nplugins/premier-league/README.md' });
        job.steps.push({ at: Date.now(), kind: 'tool', text: 'Wrote plugins/premier-league/plugin.json' }, { at: Date.now(), kind: 'tool', text: 'Ran curl on the API to check it answers' });
        state.codingJobs = [...state.codingJobs];
        changed();
      }, 1500);
      return { ok: true, summary: 'Started Claude Code on Plugin workshop.', jobId: job.id };
    },
    pluginBuildResults: async () => ({
      plugins: [{ id: 'premier-league', json: JSON.stringify({ apiVersion: 1, id: 'premier-league', name: 'Premier League', description: 'Premier League results, table and transfers in Discover, and fixtures from chat.', version: '1.0.0', discoverTopics: ['Premier League', { label: 'Transfers', query: 'Premier League transfer news', terms: ['transfer', 'signs', 'deal'] }], http: { baseUrl: 'https://www.thesportsdb.com/api/v1/json/3', actions: [{ name: 'next_fixtures', description: 'The next Premier League fixtures', method: 'GET', path: '/eventsnextleague.php?id=4328' }] } }, null, 2) }],
      servers: [], problems: [],
    }),
    installBuiltServer: async () => ({ ok: true, needsKeys: [] }),
    getTelemetry: async () => ({
      hostname: 'Mac mini', platform: 'darwin', arch: 'arm64', cpuPercent: 14, ramPercent: 48, ramUsedGb: 11.5,
      ramTotalGb: 24, diskPercent: 36, uptimeHours: 31.2, ollamaRunning: true, ollamaModels: ['qwen2.5-coder:14b'], tailscaleConnected: false,
    }),
    updateVoice: patch('voice'),
    // One daily brief, as electron/engine/morning.ts keeps it
    morningBrief: async () => {
      const d = new Date();
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (state.dailyBrief?.date !== date) {
        state = { ...state, dailyBrief: { date, at: Date.now(), text: 'Good morning. 18° and clear. Two events today: school pickup at 16:00 and dinner with Dana at 19:30.' } };
        emit();
      }
      return { due: false, brief: state.dailyBrief };
    },
    markBriefSpoken: async () => true,
    updatePersona: patch('persona'),
    updateProfile: patch('profile'),
    updateDiscover: async (action: import('../types/hollo').DiscoverAction) => {
      const profile = { ...state.profile };
      const discover: import('../types/hollo').DiscoverPreferences = { ...profile.discover };
      profile.discover = discover;
      if ('url' in action) {
        discover.feedback = [...(discover.feedback || []).filter(({ url }) => url !== action.url),
          { url: action.url, topic: action.topic, author: action.author, vote: action.type }];
      } else {
        if (action.type === 'follow') profile.interests = [profile.interests, action.topic].filter(Boolean).join(', ');
        if (action.type === 'skip' || action.suggested) discover.lastTopicPromptAt = Date.now();
      }
      state.profile = profile;
      changed();
      return profile;
    },
    updateAppearance: patch('appearance'),
    updateBrain: patch('brain'),
    updatePrivacy: patch('privacy'),
    updateMessagePreferences: patch('privacy'),
    setPrivateChatMode: async (id: string, mode: string) => {
      if (!state.inbox.chats.some((chat: { id: string }) => chat.id === id)) return { ok: false, summary: 'Chat not found.' };
      const choices = { reply: 'importantChats', dates: 'watchedGroups', deals: 'pickChannels' };
      const changes = Object.fromEntries(Object.entries(choices).map(([choice, key]) => {
        const remaining = state.privacy[key].filter((chatId: string) => chatId !== id);
        return [key, mode === choice ? [...remaining, id] : remaining];
      }));
      const off = (state.privacy.offChats || []).filter((chatId: string) => chatId !== id);
      const privacy = await patch('privacy')({ ...changes, offChats: mode === 'never' ? [...off, id] : off });
      return { ok: true, summary: 'Saved.', privacy };
    },
    inboxScan: async () => (window as unknown as { __mockState?: { inbox: unknown } }).__mockState?.inbox,
    inboxAction: async () => ({ ok: true, summary: 'Done (preview)' }),
    telegramSendCode: async () => ({ ok: true, detail: 'Telegram sent you a login code — check the Telegram app.' }),
    telegramSignIn: async () => ({ ok: false, needPassword: true, detail: 'Your account has a two-step password — enter it to finish.' }),
    telegramSignOut: async () => ({ ok: true }),
    packagesRefresh: async () => state.packages,
    packageAdd: async () => state.packages,
    packageRemove: async () => state.packages,
    remoteStatus: async () => mockRemote(),
    updateRemote: async (patch: Record<string, unknown>) => {
      Object.assign(state.remote, patch);
      return mockRemote();
    },
    rotateRemotePin: async () => mockRemote(),
    brainImport: async () => ({ ok: true, added: 3, updated: 1, sources: 0, detail: 'Learned 3 new things and refreshed 1.' }),
    macInfo: async () => ({
      model: 'Mac18,5', chip: 'Apple M6', macos: 'macOS 27.2', hostname: 'Mac', uptimeHours: 52.4,
      network: { wifi: 'Home-5G', localIp: '192.168.1.24', online: true },
      storage: { totalGb: 994, usedGb: 612, freeGb: 382, percent: 62 },
      memory: { totalGb: 24, usedGb: 17.8, percent: 74 },
      cpu: { percent: 23, cores: 10, load: [2.1, 2.4, 2.6] },
      topProcesses: [ { name: 'LM Studio', cpu: 38.2, memMb: 7420 }, { name: 'Electron', cpu: 12.1, memMb: 512 }, { name: 'Safari', cpu: 6.4, memMb: 880 }, { name: 'WindowServer', cpu: 4.9, memMb: 210 } ],
      localAi: { lmstudio: { running: true, loaded: ['google/gemma-4-12b'], available: 6 }, ollama: { running: true, models: ['qwen2.5-coder:14b', 'qwen3-vl:8b'] } },
      permissions: { microphone: 'not-determined', notifications: true },
      orion: { dataMb: 4.2, ttsCacheMb: 0.6, dataFolder: '~/Library/Application Support/orion-personal-assistant' },
    }),
    personaPreview: async (q: string) => {
      await new Promise((r) => setTimeout(r, 900));
      return { text: `(Preview) Good afternoon, Alex. You asked: “${q}”. Everything is in order — and I took the liberty of checking the weather.`, model: 'Gemma 4 12B (LM Studio)' };
    },
    brainSaveFacts: async (facts: Array<{ title: string; content: string; category?: string }>, source?: string, pinned?: boolean) => {
      const items = facts.map((f, i) => ({ id: `mem-p-${Date.now()}-${i}`, title: f.title, content: f.content, category: f.category || 'other', source: source || 'manual', pinned: Boolean(pinned), tags: [], createdAt: Date.now() }));
      state = { ...state, memories: [...items, ...state.memories] };
      emit();
      return { added: items.length, updated: 0 };
    },
    brainGraph: async () => {
      const mems = (state.memories || []) as Array<{ id: string; title: string; content: string; category?: string; source?: string; pinned?: boolean; createdAt: number }>;
      const labels: Record<string, string> = { identity: 'Who you are', family: 'Family & people', work: 'Work', projects: 'Projects', routine: 'Routine & places', preferences: 'Preferences', health: 'Health & fitness', interests: 'Interests & hobbies', goals: 'Goals', other: 'Other' };
      const cats = Array.from(new Set(mems.map((m) => m.category || 'other')));
      const nodes = [
        { id: 'me', label: state.userName, type: 'me' },
        ...cats.map((c) => ({ id: `cat:${c}`, label: labels[c] || c, type: 'category', category: c })),
        ...mems.map((m) => ({ id: m.id, label: m.title, type: 'memory', category: m.category || 'other', content: m.content, source: m.source, pinned: m.pinned, createdAt: m.createdAt })),
      ];
      const links = [
        ...cats.map((c) => ({ source: 'me', target: `cat:${c}`, kind: 'category' })),
        ...mems.map((m) => ({ source: `cat:${m.category || 'other'}`, target: m.id, kind: 'category' })),
        ...(() => {
          // Deterministic "similar meaning" links: mostly inside a topic, a few across topics
          const out: Array<{ source: string; target: string; kind: 'related'; strength: number }> = [];
          const seen = new Set<string>();
          const h = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return (x >>> 0) / 4294967296; };
          mems.forEach((a, i) => {
            mems.forEach((b, j) => {
              if (j <= i) return;
              const same = (a.category || 'other') === (b.category || 'other');
              const r = h(`${a.id}|${b.id}`);
              if ((same && r < 0.55) || (!same && r < 0.07)) {
                const k = `${a.id}|${b.id}`;
                if (!seen.has(k)) { seen.add(k); out.push({ source: a.id, target: b.id, kind: 'related', strength: 0.4 + r }); }
              }
            });
          });
          return out;
        })(),
      ];
      return { nodes, links };
    },
    brainTend: async () => {
      await new Promise((r) => setTimeout(r, 1200));
      const entry = { date: new Date().toISOString().slice(0, 10), learned: 3, linked: 11, summary: 'You are a busy parent and developer balancing creative projects with a half-marathon goal.' };
      state = { ...state, brain: { ...state.brain, lastTendedAt: Date.now(), journal: [entry, ...(state.brain.journal || [])] } };
      emit();
      return entry;
    },
    brainPortrait: async () => {
      await new Promise((r) => setTimeout(r, 1200));
      const portrait = { text: 'You are a dedicated developer and father who balances work in cyber security with a passion for building games and family apps.', gaps: ['What does a perfect weekend look like for you?', 'What is your main goal for the half marathon?'], at: Date.now() };
      state = { ...state, profile: { ...state.profile, portrait } };
      emit();
      return portrait;
    },
    updateMemory: async (id: string, p: Record<string, unknown>) => {
      state = { ...state, memories: state.memories.map((m: { id: string }) => (m.id === id ? { ...m, ...p } : m)) };
      emit();
      return state.memories;
    },
    updateCredentials: patch('credentials'),
    setAccent: async (accent: unknown) => { state = { ...state, accent }; emit(); return state; },
    setUserName: async (name: string) => { state = { ...state, userName: String(name).trim() || state.userName }; emit(); return state; },
    setAssistantName: async (name: string) => {
      const clean = Array.from(String(name ?? '').replace(/\s+/g, ' ').trim()).slice(0, 24).join('').trim();
      state = { ...state, assistantName: clean || 'Hollo' };
      emit();
      return state;
    },
    // Offline voice models and "Hey Hollo": the mock "hears" the phrase after ~3 s of audio
    localModelsStatus: async () => ({ kokoro: { id: 'kokoro', installed: false, sizeMb: 334 }, wakeword: { id: 'wakeword', installed: true, sizeMb: 17 } }),
    localModelDownload: async (id: 'kokoro' | 'wakeword') => ({ id, installed: true, sizeMb: id === 'kokoro' ? 334 : 17 }),
    localModelRemove: async (id: 'kokoro' | 'wakeword') => ({ id, installed: false, sizeMb: id === 'kokoro' ? 334 : 17 }),
    onLocalModelProgress: () => () => undefined,
    wakeStart: async () => ({ ok: true, phrases: ['Hey Hollo'] }),
    wakeReset: async () => { mockWake.chunks = 0; },
    wakeStop: async () => undefined,
    wakeAudio: () => {
      mockWake.chunks += 1;
      if (mockWake.chunks === 30) mockWake.listeners.forEach((cb) => cb({ phrase: 'Hey Hollo' }));
    },
    onWakeHeard: (cb: (ev: { phrase: string }) => void) => {
      mockWake.listeners.add(cb);
      return () => mockWake.listeners.delete(cb);
    },
    completeSetup: async () => { state = { ...state, setupCompletedAt: Date.now() }; emit(); return state; },
    toggleModel: async (modelId: string, enabled: boolean) => {
      state = { ...state, models: (state.models || []).map((m: { id: string }) => (m.id === modelId ? { ...m, enabled } : m)) };
      emit();
      return state;
    },
    updateRoutingPolicy: async (routingPolicy: RoutingPolicy) => {
      state = { ...state, routingPolicy };
      emit();
      return state;
    },
    setModelRoutingMode: async (modelRoutingMode: ModelRoutingMode) => {
      state = { ...state, modelRoutingMode };
      emit();
      return modelRoutingMode;
    },
    sendMessage: async (p: { prompt: string; conversationId?: string }) => {
      const thread = findThread(p.conversationId ?? state.activeConversationId);
      if (!thread) throw new Error('This chat is no longer available.');
      const mode = parseModelModeCommand(p.prompt, state.assistantName);
      const timestamp = Date.now();
      const reply: ChatMessage = {
        id: crypto.randomUUID(), role: 'assistant', timestamp,
        content: mode ? modelModeReply(mode, /[\u05D0-\u05EA]/.test(p.prompt)) : `(Preview mode) You said: ${p.prompt}`,
      };
      if (thread.title === 'New Conversation') thread.title = p.prompt.replace(/\s+/g, ' ').slice(0, 64);
      // preview: a stand-in for the topics the Mac names with its local model
      thread.messages.push({ id: crypto.randomUUID(), role: 'user', timestamp, content: p.prompt, topic: /blazers|game|score/i.test(p.prompt) ? 'Blazers game' : /week|plan/i.test(p.prompt) ? 'Weekly plan' : 'Dinner ideas' }, reply);
      thread.updatedAt = timestamp;
      if (mode) state = { ...state, modelRoutingMode: mode };
      changed();
      return reply;
    },
    widgetData: async (type: string, config?: Record<string, unknown>) => {
      if (type === 'discoverInsights') {
        return { ok: true, at: Date.now(), data: { additional: [], suggestion: 'AI agents' } };
      }
      if (type === 'discoverNews') {
        return { ok: true, at: Date.now(), data: [
          { title: 'How local assistants are changing the smart home', url: 'https://example.com/news/smart-home', topic: 'Home automation', author: 'Preview news',
            excerpt: 'Local voice recognition can keep common household controls responsive even when an internet connection drops. The biggest change is that automations can combine sensor events with short spoken requests.', published: new Date().toISOString() },
        ] };
      }
      if (type === 'feeds' || type === 'discoverFeeds') {
        return { ok: true, at: Date.now(), data: { enabled: true, youtubeSignedIn: true, xSignedIn: true, items: [
          { source: 'youtube', title: 'Making a home dashboard that works offline', url: 'https://example.com/video/dashboard', author: 'Preview video',
            excerpt: 'A walkthrough of building a fast dashboard with local sensor history and controls that keep working during network outages.', accountFeed: true },
          { source: 'x', title: 'A quicker way to capture what needs your attention', url: 'https://example.com/post/attention', author: 'Preview post',
            excerpt: 'A quicker way to capture what needs your attention is to turn follow-up messages into a short inbox you can clear at the end of the day.', published: new Date().toISOString(), accountFeed: true },
          { source: 'rss', title: 'What makes a tool worth keeping?', url: 'https://example.com/podcast/tools', author: 'Preview podcast',
            excerpt: 'The hosts compare three ways of deciding when to keep, replace, or retire a tool. The discussion covers how much time a tool saves and what it costs to maintain.', published: new Date().toISOString() },
        ] } };
      }
      if (type === 'foryou') {
        return {
          ok: true,
          at: Date.now(),
          data: {
            lang: 'he',
            at: Date.now(),
            items: [
              { kind: 'watch', title: 'Harbor City vs Riverside tonight at 20:30', why: 'Your team plays today, worth keeping the evening free.', prompt: 'What are our chances tonight?' },
              { kind: 'do', title: 'An easy run before sunset', why: '23° and clear, and you are training for a half marathon.', prompt: 'Suggest a 5 km running route' },
              { kind: 'read', title: 'A new Claude Code release', why: 'You are building an assistant, and one feature is relevant to you.', url: 'https://example.com' },
              { kind: 'plan', title: 'A free window from 17:00 to 18:30', why: 'After pickup and before dinner.' },
            ],
          },
        };
      }
      if (type === 'sports_next') {
        const soon = (h: number) => new Date(Date.now() + h * 3600_000).toISOString().slice(0, 19);
        return {
          ok: true,
          at: Date.now(),
          data: [
            { team: 'Harbor City FC', title: 'Harbor City FC vs Riverside United', when: soon(28), league: 'Example League' },
            { team: 'Real Madrid', title: 'Real Madrid vs Girona', when: soon(52), league: 'La Liga' },
          ],
        };
      }
      if (type === 'stock_search') {
        return {
          ok: true,
          at: Date.now(),
          data: [
            { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', type: 'Equity' },
            { symbol: 'TEVA.TA', name: 'Teva Pharmaceutical', exchange: 'Tel Aviv', type: 'Equity' },
          ],
        };
      }
      if (type === 'markets') {
        const base = (mock as unknown as { widgets: Record<string, { data: { rows: Array<Record<string, unknown>>; fxDate?: string } }> }).widgets['markets:{}'];
        const stocks: string[] = state.profile?.stocks || [];
        const rows: Array<Record<string, unknown>> = base.data.rows.map((r) => ({ ...r, group: String(r.label).includes('→') ? 'fx' : 'crypto' }));
        stocks.forEach((sym, i) => rows.push({ label: sym, symbol: sym, name: sym === 'NVDA' ? 'NVIDIA Corporation' : sym, value: `$${(150.66 + i * 31).toFixed(2)}`, change: i % 2 ? 1.2 : -3.7, group: 'stock' }));
        return { ok: true, at: Date.now(), data: { ...base.data, rows } };
      }
      const widgets = (mock as unknown as { widgets?: Record<string, unknown> }).widgets || {};
      const exact =widgets[`${type}:${JSON.stringify(config || {})}`];
      const anyOfType = Object.entries(widgets).find(([k]) => k.startsWith(`${type}:`))?.[1];
      return exact || anyOfType || { ok: false, error: 'No sample data', at: Date.now() };
    },
    updateHome: async (home: unknown) => {
      state = { ...state, home };
      emit();
      return home;
    },
    ttsSynthesize: async () => ({ ok: false, lang: 'en', error: 'preview' }),
    ttsSignature: async () => ({ ok: false, lang: 'en', error: 'preview' }),
    onStateChanged: (cb: Listener) => { listeners.add(cb); return () => listeners.delete(cb); },
    onMissionUpdate: () => () => undefined,
    // Preview only: window.__go('needs') switches screens (used by the screenshot scripts, also at phone size).
    onNavigate: (cb: (view: string) => void) => {
      (window as unknown as { __go?: (v: string) => void }).__go = cb;
      return () => undefined;
    },
  };

  (window as unknown as { hollo: unknown }).hollo = new Proxy(api, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      // event subscriptions return an unsubscribe function; everything else is a no-op call
      if (prop.startsWith('on')) return () => () => undefined;
      return async () => state;
    },
  });
}

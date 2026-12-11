import { cleanCharacter, cleanWardrobeItem, slugId, type UserCharacter, type WardrobeItem } from '../../electron/engine/characterData';
import { sampleChats } from './sampleChats';
import { applyAutomationSettings } from '../../electron/engine/automationSettings';
import { BECAME_APPS, BUILTIN_PLUGINS, pluginStatuses } from '../../electron/engine/plugins';
import { addRendererExtensions, extensionPlugins } from '../extensions';
import { SAMPLE_DATA, SAMPLE_MANIFEST, SAMPLE_SCREEN, SAMPLE_SPACE, samplePlugin, sampleRuns, sampleSpace } from './samplePlugin';
import { applyRecordsOp, parseRecordsOp, type RecordsStore } from '../../electron/engine/pluginRecords';
import { spaceScreenHtml } from '../../electron/engine/spaceScreen';

let spaceRecords: RecordsStore = { runs: sampleRuns() as RecordsStore['runs'] };
import type { AutomationRule, AutomationSettings, ChatThread, HolloAppState } from '../types/hollo';
/**
 * Dev-only stand-in for the Electron bridge so the UI can be previewed in a plain browser
 * (`npm run dev:vite`, then open http://localhost:5173). Uses sample data from mockData.json —
 * no real keys, conversations or services. Never loaded in the packaged app.
 */
import publicMock from './mockData.json';
import { sampleUsageEvents } from './sampleUsage';
import { sampleCalendar, sampleCalendarBridge } from './sampleCalendar';
import { buildUsageReport, usageCsv } from '../../electron/engine/usageStats';

// This build's own sample data, when a personal folder is here
const personalMock = Object.values(import.meta.glob('../personal/mockData.json', { eager: true, import: 'default' }))[0] as
  | { connectors?: unknown[]; state?: Record<string, unknown>; widgets?: Record<string, unknown> }
  | undefined;
const mockCharacters: { characters: UserCharacter[]; wardrobe: WardrobeItem[] } = {
  characters: [
    { id: 'biscuit', name: 'Biscuit', personality: 'Warm and a bit sleepy.', look: { shape: 'round', color: '#c98f32', ears: 'lop', material: 'plush', markings: 'belly', iris: 'brown', head: 'beanie', face: 'none', neck: 'none', shirt: 'none' } },
  ],
  wardrobe: [],
};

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

const MOCK_DAY = 86_400_000;
const MOCK_MEETINGS = [
  {
    id: 'mtg-demo-1', title: 'Launch planning', source: 'live', status: 'done', startedAt: Date.now() - 2 * 3600_000, duration: 2460, transcribed: 2460, lang: 'en', engine: 'local Whisper',
    summary: {
      title: 'Launch planning',
      summary: 'The team reviewed the launch plan. Onboarding design needs one more week, so the launch moves to March 3. Pricing stays as proposed, with a yearly plan added.',
      decisions: ['Launch moves to March 3', 'Keep the proposed prices; add a yearly plan'],
      actionItems: [{ text: 'Send the updated timeline to the team', owner: 'you', due: 'Friday' }, { text: 'Finish the onboarding screens', owner: 'Maya' }, { text: 'Draft the yearly plan page', added: true }],
      people: ['Maya', 'Leo'], facts: [],
    },
  },
  {
    id: 'mtg-demo-2', title: 'שיחה עם רואת החשבון', source: 'folder', status: 'done', startedAt: Date.now() - MOCK_DAY, duration: 780, transcribed: 780, lang: 'he', engine: 'local Whisper',
    summary: { title: 'שיחה עם רואת החשבון', summary: 'עברנו על הדוח השנתי. חסרות שתי קבלות מנובמבר, ואחרי שיגיעו היא מגישה עד סוף החודש.', decisions: ['ההגשה עד סוף החודש'], actionItems: [{ text: 'לשלוח את שתי הקבלות מנובמבר', due: 'עד יום חמישי' }], people: ['רינה'], facts: [] },
  },
  { id: 'mtg-demo-3', title: 'Call with the landlord', source: 'call-note', status: 'needs-audio', startedAt: Date.now() - 3 * MOCK_DAY, duration: 0, transcribed: 0, error: 'This call note has the recording but no transcript (Apple doesn’t transcribe this language). Share the recording to your watched folder, or drop it here, and Hollo will transcribe it.' },
  { id: 'mtg-demo-4', title: 'Weekly design review', source: 'import', status: 'transcribing', startedAt: Date.now() - 20 * 60_000, duration: 1900, transcribed: 1120, pending: 2 },
];
const mockWake = { chunks: 0, listeners: new Set<(ev: { phrase: string }) => void>() };

export function installMockBridge(): void {
  if ((window as unknown as { hollo?: unknown }).hollo) return;
  let state = structuredClone(mock.state) as Record<string, any>;
  state.calendar ??= sampleCalendar();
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
  // ?brain=big: a much fuller (made-up) brain, to preview how the Graph sphere looks with ~160 notes
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('brain') === 'big') {
    const cats = ['family', 'work', 'projects', 'routine', 'preferences', 'health', 'interests', 'goals', 'other'];
    const weights = [14, 30, 38, 14, 12, 10, 18, 8, 6];
    let k = 0;
    cats.forEach((category, ci) => {
      for (let i = 0; i < weights[ci]; i++) {
        state.memories.push({ id: `mb${k}`, title: `${category[0].toUpperCase()}${category.slice(1)} note ${i + 1}`, content: `Sample ${category} note ${i + 1}.`, category, source: 'conversation', pinned: false, tags: [], createdAt: Date.now() - k * 3600000 });
        k++;
      }
    });
  }
  state.profile = state.profile || { city: 'Lisbon', teams: [{ name: 'Harbor City FC' }], newsEdition: 'en', interests: 'AI, football' };
  // Preview look from the URL (?canvas=rose&mode=dark), used for the website screenshots.
  if (typeof location !== 'undefined') {
    const q = new URLSearchParams(location.search);
    const canvas = q.get('canvas'); const mode = q.get('look') || q.get('mode');
    if (canvas) state.appearance = { ...state.appearance, canvas };
    if (mode === 'dark' || mode === 'light') state.appearance = { ...state.appearance, mode };
    if (q.get('sample') === 'plugin') state.plugins = { ...(state.plugins || {}), 'league-table': true };
    if (q.get('sample') === 'space') state.plugins = { ...(state.plugins || {}), 'half-marathon': true };
    if (q.get('sample') === 'spaces') state.plugins = { ...(state.plugins || {}), 'league-table': true, 'half-marathon': true };
  }
  // A finished plugin build, with its card in chat (?build=done), for the install-from-chat screenshots
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('build') === 'done') {
    const t = Date.now() - 60_000;
    const job = { id: 'job-built', tool: 'claude', project: 'Plugin workshop', projectPath: '~/.hollo/plugin-workshop', workdir: '~/.hollo/worktrees/plugin-workshop', branch: 'orion/premier-league-1207-1930', task: 'Premier League results and table', status: 'done', startedAt: t - 90_000, updatedAt: t, endedAt: t, turns: 6,
      summary: 'Made a **plugin manifest** in `plugins/premier-league/plugin.json` with Discover topics and fixtures from TheSportsDB. No key needed.', changes: '2 files changed, 48 insertions(+)',
      steps: [{ at: t - 90_000, kind: 'tool', text: 'Reading WORKSHOP.md' }, { at: t, kind: 'tool', text: 'Wrote plugins/premier-league/plugin.json' }] } as unknown as import('../types/hollo').CodingJob;
    state.codingJobs = [job];
    const conv = state.conversations?.[0];
    if (conv) conv.messages = [...conv.messages, { id: 'built-msg', role: 'assistant', content: 'Claude Code built your plugin. Install it right here below.', createdAt: t, codingJob: job } as unknown as typeof conv.messages[number]];
  }
  // Preview counts as set up unless the URL asks for the first-run flow (?onboarding=1).
  const wantsSetup = typeof location !== 'undefined' && new URLSearchParams(location.search).has('onboarding');
  (state as { setupCompletedAt?: number }).setupCompletedAt = wantsSetup ? undefined : Date.now();
  // The preview is someone who added every app; ?fresh=1 shows a new install, with none
  state.pluginsAdded = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fresh') ? [] : [...BECAME_APPS];
  const hr = 3600_000;
  state.privacy = state.privacy || { whatsappEnabled: true, telegramEnabled: true, pickChannels: [], pickInterests: '', replyNudgeHours: 3, importantChats: ['mom@s.whatsapp.net'], watchedGroups: ['g1@g.us', 'g4@g.us'], notify: true, quietFrom: '22:30', quietTo: '07:30' };
  state.inbox = state.inbox || {
    whatsapp: { status: 'ok', detail: 'Reading 4 chats on this Mac (read-only)', checkedAt: Date.now() },
    telegram: { status: 'off', detail: '', checkedAt: 0 },
    chats: [
      { id: 'mom@s.whatsapp.net', name: 'Mom', source: 'whatsapp', isGroup: false, unread: 2, lastAt: Date.now() - 3.2 * hr, lastFromMe: false },
      { id: 'g1@g.us', name: 'Kindergarten parents', isGroup: true, unread: 14, lastAt: Date.now() - 0.5 * hr, lastFromMe: false },
      { id: 'dan@s.whatsapp.net', name: 'Dan', isGroup: false, unread: 0, lastAt: Date.now() - 5 * hr, lastFromMe: true },
      { id: 'g2@g.us', name: 'Family', isGroup: true, unread: 3, lastAt: Date.now() - 26 * hr, lastFromMe: false },
      { id: 'g4@g.us', name: 'School parents', isGroup: true, unread: 6, lastAt: Date.now() - 2 * hr, lastFromMe: false },
      { id: 'g3@g.us', name: 'ועד בית הרצל 12', isGroup: true, unread: 41, lastAt: Date.now() - 1 * hr, lastFromMe: false },
      { id: 'tg:t1', name: 'Tom (landlord)', source: 'telegram', isGroup: false, unread: 1, lastAt: Date.now() - 5 * hr, lastFromMe: false },
      { id: 'tg:-1001', name: 'Hot deals', source: 'telegram', isGroup: true, isChannel: true, unread: 120, lastAt: Date.now() - 2 * hr, lastFromMe: false },
    ],
    items: [
      { id: 'n1', source: 'whatsapp', kind: 'reply_nudge', chatId: 'mom@s.whatsapp.net', chatName: 'Mom', title: 'Mom has been waiting for your reply for 3 hours', detail: 'Are you coming for lunch on Saturday?', at: Date.now() - 3.2 * hr, status: 'new', createdAt: Date.now() },
      { id: 'n2', source: 'telegram', kind: 'reply_nudge', chatId: 'tg:5550001', chatName: 'Noa Levi', title: 'Noa Levi waits', detail: 'Can you send me the slides from yesterday before 5?', at: Date.now() - 26 * hr, status: 'new', createdAt: Date.now() },
      { id: 'n3', source: 'whatsapp', kind: 'reply_nudge', chatId: '972501234567@s.whatsapp.net', chatName: 'Yossi (plumber)', title: 'Yossi waits', at: Date.now() - 4.5 * 24 * hr, status: 'new', createdAt: Date.now() },
      { id: 'e1', source: 'whatsapp', kind: 'group_event', chatId: 'g1@g.us', chatName: 'Kindergarten parents', title: 'Holiday party at the kindergarten', detail: 'Tomorrow at 11:00, bring something sweet', at: Date.now() - hr, event: { title: 'Holiday party at the kindergarten', date: new Date(Date.now() + 86400_000).toLocaleDateString('en-CA'), time: '11:00' }, status: 'new', createdAt: Date.now() },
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
  // Helpers: Zip hunts flights (a web watch), Moss keeps an eye on the kindergarten news, Pixel is paused
  state.helpers = state.helpers || [
    { id: 'h-zip', name: 'Zip', role: 'Flight hunter', job: 'Hunt for a round trip Tel Aviv to Athens in June under $250', look: 'Zip', modelId: 'lmstudio:gemma-4-12b', sources: ['web'], reportStyle: 'found', status: 'active', lang: 'en', createdAt: Date.now() - 6 * 24 * hr,
      notes: [
        { at: Date.now() - 12 * 60_000, text: 'Dropped to $236 (Wizz Air, 14–18 June): under the target' },
        { at: Date.now() - 6 * hr, text: '$268 Aegean, 12–19 June' },
        { at: Date.now() - 2 * 24 * hr, text: '$312 cheapest, prices falling since Sunday' },
      ],
      lastReport: { at: Date.now() - 12 * 60_000, jobId: 'w-zip', jobTitle: 'Athens in June under $250', value: '$236 · Wizz Air · 14–18 June', summary: 'Round trip Tel Aviv–Athens, down from $312 last week. First time under your $250.', sources: [{ title: 'Google Flights', url: 'https://www.google.com/travel/flights' }] } },
    { id: 'h-moss', name: 'מוס', role: 'חדשות הגן והעירייה', job: 'תעקוב אחרי עדכונים של העירייה על גני ילדים בשכונה ותגיד לי על ימי חופש ושינויים בשעות', look: 'Moss', sources: ['web'], reportStyle: 'every', status: 'active', lang: 'he', createdAt: Date.now() - 3 * 24 * hr,
      notes: [{ at: Date.now() - 2 * hr, text: 'יום חופש בגנים ב־24.12, הודעה באתר העירייה' }],
      lastReport: { at: Date.now() - 2 * hr, jobId: 'w-moss', jobTitle: 'עדכוני גנים בשכונה', value: 'יום חופש ב־24.12', summary: 'העירייה פרסמה שהגנים סגורים ב־24.12 בגלל יום היערכות.' } },
    { id: 'h-nori', name: 'נורי', role: 'קבוצת ההורים', job: 'תקרא את קבוצת ההורים של הגן ותגיד לי רק על טיולים, תשלומים ודברים להביא', look: 'Nori', localOnly: true, sources: ['chats'], reportStyle: 'found', status: 'active', lang: 'he', createdAt: Date.now() - 2 * 24 * hr,
      notes: [{ at: Date.now() - 40 * 60_000, text: 'טיול ליער ביום חמישי, להביא כובע ו־20 ש״ח' }],
      lastReport: { at: Date.now() - 40 * 60_000, jobId: 'w-nori', jobTitle: 'קבוצת ההורים', value: 'טיול ביום חמישי', summary: 'המורה כתבה שביום חמישי יוצאים לטיול ביער: כובע, בקבוק מים ו־20 ש״ח.' } },
    { id: 'h-pixel', name: 'Pixel', role: 'AI news & code', job: 'Tell me about new open models I can run on my Mac', look: 'Pixel', modelId: 'claude:sonnet', sources: ['web', 'code'], reportStyle: 'brief', status: 'paused', lang: 'en', createdAt: Date.now() - 9 * 24 * hr, notes: [] },
  ];
  // Website screenshots (?site=1): the whole team in English
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('site')) {
    const [zip, moss, nori, pixel] = state.helpers;
    state.helpers = [zip,
      { ...moss, name: 'Moss', role: 'School news', job: 'Follow the school and city updates and tell me about days off and changed hours', lang: 'en',
        notes: [{ at: Date.now() - 2 * hr, text: 'No school on 24.12, posted on the city website' }],
        lastReport: { ...moss.lastReport, jobTitle: 'School updates', value: 'No school on 24.12', summary: 'The city posted that schools are closed on 24.12 for a staff day.' } },
      { ...nori, name: 'Nori', role: 'Class group', job: 'Read the class parents group and tell me only about trips, payments and things to bring', lang: 'en',
        notes: [{ at: Date.now() - 40 * 60_000, text: 'Forest trip on Thursday: hat and $5' }],
        lastReport: { ...nori.lastReport, jobTitle: 'Class parents group', value: 'Trip on Thursday', summary: 'The teacher wrote that Thursday is a forest trip: a hat, a water bottle and $5.' } },
      pixel];
  }
  state.watches = [
    ...state.watches,
    { id: 'w-zip', helperId: 'h-zip', title: 'Athens in June under $250', goal: 'Hunt for a round trip Tel Aviv to Athens in June under $250', condition: 'A round trip TLV–ATH in June under $250', query: 'Tel Aviv Athens June round trip price', everyMinutes: 360, untilHit: false, status: 'active', lang: 'en', createdAt: Date.now() - 6 * 24 * hr, lastCheckedAt: Date.now() - 12 * 60_000, lastValue: '$236 · Wizz Air', checks: [] },
    { id: 'w-moss', helperId: 'h-moss', title: 'עדכוני גנים בשכונה', goal: 'עדכונים של העירייה על גני ילדים', condition: 'יום חופש או שינוי בשעות', query: 'עירייה גני ילדים הודעה', everyMinutes: 720, untilHit: false, status: 'active', lang: 'he', createdAt: Date.now() - 3 * 24 * hr, lastCheckedAt: Date.now() - 2 * hr, checks: [] },
    { id: 'w-nori', helperId: 'h-nori', title: 'קבוצת ההורים', goal: 'טיולים, תשלומים ודברים להביא', condition: 'הודעה על טיול, תשלום או משהו להביא', query: '', chats: ['g1@g.us'], chatCursor: { 'g1@g.us': Date.now() - 40 * 60_000 }, everyMinutes: 30, untilHit: false, status: 'active', lang: 'he', createdAt: Date.now() - 2 * 24 * hr, lastCheckedAt: Date.now() - 20 * 60_000, checks: [] },
    { id: 'w-pixel', helperId: 'h-pixel', title: 'New open models for Mac', goal: 'New open models I can run on my Mac', condition: 'A new open model that runs on a Mac', query: 'new open weights model MLX', everyMinutes: 1440, untilHit: false, status: 'active', lang: 'en', createdAt: Date.now() - 9 * 24 * hr, lastCheckedAt: Date.now() - 3 * 24 * hr, checks: [] },
  ];
  // The chat shows Zip's report, as Hollo passes it on
  {
    const zip = state.helpers[0];
    const welcome = state.conversations.find((c: Conversation) => c.id === state.activeConversationId) || state.conversations[0];
    if (welcome && !welcome.messages.some((m: ChatMessage) => m.helperReport)) {
      welcome.messages.push({ id: 'msg-helper-demo', role: 'assistant', timestamp: Date.now() - 3000,
        content: 'Zip just reported: a round trip to Athens for $236, under the $250 you asked for. Want the link?',
        helperReport: { ...zip.lastReport, helperId: zip.id, name: zip.name, role: zip.role, look: zip.look, status: 'reported' } });
    }
  }
  // Reminders preview (?sample=reminders): one set in the chat, one that came due, two upcoming in Routines
  if (new URLSearchParams(location.search).get('sample') === 'reminders') {
    const main = state.conversations.find((c: Conversation) => c.id === state.activeConversationId) || state.conversations[0];
    const t = new Date();
    const tomorrow = (h: number, m: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, h, m).getTime();
    state.reminders = [
      { id: 'rem-game', text: 'Arsenal vs Real Madrid', at: tomorrow(21, 30), eventAt: tomorrow(22, 0), createdAt: Date.now() - 60_000, conversationId: main?.id, lang: 'en', status: 'scheduled' },
      { id: 'rem-mom', text: 'להתקשר לאמא', at: tomorrow(18, 0), createdAt: Date.now() - 60_000, lang: 'he', status: 'scheduled' },
    ];
    if (main) {
      main.messages = [
        ...main.messages,
        { id: 'msg-rem-ask', role: 'user', timestamp: Date.now() - 120_000, content: 'Remind me half an hour before Arsenal vs Real Madrid (tomorrow at 22:00)' },
        { id: 'msg-rem-set', role: 'assistant', timestamp: Date.now() - 110_000, content: "Done. I'll remind you tomorrow at 21:30, half an hour before kick-off, here and as a notification.",
          reminder: { id: 'rem-game', text: 'Arsenal vs Real Madrid', at: tomorrow(21, 30), eventAt: tomorrow(22, 0), status: 'set' } },
        { id: 'msg-rem-due', role: 'assistant', timestamp: Date.now() - 1000, content: 'It’s time ⏰',
          reminder: { id: 'rem-old', text: 'Take the laundry out', at: Date.now() - 1000, status: 'due' } },
      ];
    }
  }
  // Smart inbox + evening preview (?sample=inbox): mail that needs you, and tonight's summary not heard yet
  if (new URLSearchParams(location.search).get('sample') === 'inbox') {
    const d = new Date();
    state.privacy = { ...state.privacy, mailInbox: true };
    state.eveningSummary = { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, at: Date.now(), lang: 'en', text: 'Good evening. Two tasks are still open, and Dana is waiting for your reply about Tuesday. Tomorrow starts at 09:30 with the dentist. Anything you want me to remind you about tomorrow?' };
    window.setTimeout(() => void (window as unknown as { hollo?: { mailScan?: () => Promise<unknown> } }).hollo?.mailScan?.(), 50);
  }
  // Suggestions preview (?sample=suggestions): a plugin that lists its own kinds and sent one, and a few
  // things Hollo learned, so Settings → Suggestions and the "…" menu have something to show
  if (new URLSearchParams(location.search).get('sample') === 'suggestions') {
    addRendererExtensions([{ id: 'sample-family', plugins: [{
      apiVersion: 1, id: 'family-hub', name: 'Family hub', description: 'The family calendar, pickups and the shopping list.', version: '1.0.0', icon: 'home', defaultEnabled: true,
      suggestions: [
        { id: 'pickup', label: 'Pickups & kids’ schedule', example: 'Ido’s practice ends in 30 min', importance: 'high', words: ['pickup', 'pickups', 'איסוף'] },
        { id: 'chores', label: 'Chores & shopping list', detail: 'When something runs out', words: ['chores', 'shopping', 'קניות'] },
      ],
    }] }]);
    const now = Date.now();
    state.pluginSuggestionInbox = [{ id: 'fh-1', plugin: 'family-hub', kind: 'pickup', source: 'Ido', text: 'Ido’s football practice ends at 18:00. Leave in 20 minutes to be there on time?', title: 'Football practice · Ido', sub: 'Ends 18:00 · Sports center', importance: 'high', actions: [{ label: 'Remind me at 17:40', prompt: 'Remind me at 17:40 to leave for Ido’s practice.' }], at: now - 60_000, expires: now + 3 * 3600_000 }];
    state.suggestionPrefs = {
      level: 'balanced',
      kinds: { 'needs-you:deal': 'less', 'hollo:coming-up': 'always' },
      rules: [
        { id: 'r1', effect: 'never', kind: 'needs-you:post', source: 'Tech news', by: 'you', at: now - 86400_000, label: 'No channel posts from Tech news' },
        { id: 'r2', effect: 'less', kind: 'needs-you:deal', by: 'learned', at: now - 2 * 86400_000, label: 'Fewer deals', why: 'Skipped 6 in a row' },
        { id: 'r3', effect: 'more', kind: 'hollo:games', by: 'learned', at: now - 3 * 86400_000, label: 'More games of your teams', why: 'Said yes to 4 in a row' },
        { id: 'r4', effect: 'important', window: { from: '19:00', to: '23:59' }, by: 'chat', at: now - 4 * 86400_000, label: 'After 19:00: only important' },
      ],
    };
    try { localStorage.removeItem('orion.nudges'); } catch { /* preview */ }
  }
  // Chats preview (?sample=chats): two weeks of talk, its stories, two tidied messages
  if (new URLSearchParams(location.search).get('sample') === 'chats') {
    const sc = sampleChats();
    const main = state.conversations.find((c: Conversation) => c.id === state.activeConversationId) || state.conversations[0];
    if (main) main.messages = [...sc.messages, ...main.messages.filter((x: ChatMessage) => x.timestamp > Date.now() - 3600_000)];
    state.conversations = [...state.conversations, sc.side];
    state.chatThreads = sc.threads.map((t) => ({ ...t, refs: t.refs.map((r) => (r.convId === 'MAIN' ? { ...r, convId: main?.id || r.convId } : r)) }));
  }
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
  // Settings → Updates preview: ?update=available | downloading | ready | up-to-date | error, &updmode=assisted
  const q = new URLSearchParams(location.search);
  let upd: Record<string, unknown> = {
    mode: q.get('updmode') || 'auto', current: '1.0.0', phase: q.get('update') || 'available', prefs: { auto: true, channel: 'stable' },
    version: '1.1.0', percent: 42, previous: '0.9.0', backups: 3, checkedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    notes: 'Plugin store updates in place\nSettings → Updates with Go back\nFaster wake word on Windows',
    error: 'Could not reach GitHub. Check the internet connection.',
  };
  const updListeners = new Set<(s: unknown) => void>();
  const setUpd = (p: Record<string, unknown>) => { upd = { ...upd, ...p }; updListeners.forEach((cb) => cb(upd)); return upd; };
  const api: Record<string, unknown> = {
    updates: {
      status: async () => upd,
      check: async () => setUpd({ phase: 'up-to-date', checkedAt: new Date().toISOString() }),
      download: async () => setUpd({ phase: 'ready', percent: 100 }),
      install: async () => upd,
      rollback: async () => setUpd({ phase: 'downloading', version: upd.previous, downgrade: true, percent: 10 }),
      setPrefs: async (p: Record<string, unknown>) => setUpd({ prefs: { ...(upd.prefs as object), ...p } }),
      openBackups: async () => undefined,
      onStatus: (cb: (s: unknown) => void) => { updListeners.add(cb); return () => updListeners.delete(cb); },
    },
    // Settings → Plugins: no list from disk here (the page falls back to the plugins it knows), and the topics Discover follows
    // The community Gallery (?gallery=1 lists a sample app someone shared; ?gallery=update offers an update)
    galleryList: async () => {
      const q = new URLSearchParams(location.search);
      if (!q.get('gallery')) return { ok: true, apps: [], installed: {} };
      const tide = { id: 'tide-times', name: 'Tide times', description: 'High and low tide for your beach this week, and a nudge before the afternoon low tide.', icon: 'sun', version: '1.1.0', author: 'sea-lover', category: 'Travel', sites: ['api.tides.example'], capabilities: ['notify'], screen: true, records: false };
      const books = { id: 'reading-log', name: 'Reading log', description: 'The books you read, with pages per day and a yearly goal.', icon: 'book', version: '2.0.0', author: 'pagecount', category: 'Learning', sites: [], capabilities: [], screen: true, records: true };
      return { ok: true, apps: [tide, books], installed: q.get('gallery') === 'update' ? { 'reading-log': '1.4.0' } : {} };
    },
    galleryGet: async (id: string) => ({ ok: true, version: '1.1.0', text: JSON.stringify({ holloPlugin: 1, plugin: { apiVersion: 1, id, name: 'Tide times', version: '1.1.0', description: 'High and low tide for your beach this week.', icon: 'sun', screen: { label: 'Tides' }, http: { baseUrl: 'https://api.tides.example', actions: [{ name: 'week', description: 'Tides this week', method: 'GET', path: '/week' }] } }, screen: '<h1 class="h-title">Tides</h1>' }) }),
    listPlugins: async () => {
      const which = new URLSearchParams(location.search).get('sample');
      const samples = which === 'plugin' ? [samplePlugin()] : which === 'space' ? [sampleSpace()] : which === 'spaces' ? [samplePlugin(), sampleSpace()] : [];
      return { plugins: samples.length ? pluginStatuses(state, [...BUILTIN_PLUGINS, ...extensionPlugins(), ...samples.filter((x): x is NonNullable<typeof x> => Boolean(x))]) : undefined, errors: [], folder: '~/.hollo/plugins', discoverTopics: ['Sports', 'AI', 'Tech', 'Claude', 'Coding', 'World news'] };
    },
    pluginScreen: async (id: string) => {
      if (id === SAMPLE_MANIFEST.id) return SAMPLE_SCREEN;
      const space = id === SAMPLE_SPACE.id ? sampleSpace() : null;
      return space?.data && space.screen ? spaceScreenHtml({ name: space.name, description: space.description, data: space.data, views: space.screen.views || [] }, 'Hollo') : null;
    },
    // The sample Space's records, in memory
    pluginRecords: async (id: string, request: unknown) => {
      const space = id === SAMPLE_SPACE.id ? sampleSpace() : null;
      if (!space?.data) return { ok: false, error: 'Not in the preview' };
      const op = parseRecordsOp(request, space.data);
      if ('error' in op) return { ok: false, error: op.error };
      const { result, next } = applyRecordsOp(spaceRecords, space.data, op);
      if (next) spaceRecords = next;
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error };
    },
    onPluginDataChanged: () => () => undefined,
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
    executeConnector: async (connectorId: string, action: string, params: Record<string, unknown> = {}) => {
      if (connectorId === 'reminders' && action === 'cancel_reminder') {
        const r = (state.reminders || []).find((x: { id: string }) => x.id === params.id);
        if (!r || r.status !== 'scheduled') return { ok: false, summary: 'No upcoming reminder like that.' };
        state = { ...state, reminders: state.reminders.map((x: { id: string }) => (x.id === r.id ? { ...x, status: 'cancelled', cancelledAt: Date.now() } : x)) };
        emit();
        return { ok: true, summary: `Cancelled the reminder: ${r.text}` };
      }
      // Connections preview: signed in to YouTube (Feeds), YouTube Music not allowed yet
      if (connectorId === 'youtube_music' && action === 'sign_in_options') return { ok: true, summary: '', data: { signedIn: false, youtube: true } };
      if (connectorId === 'projects') return (api.projectsPreview as (c: string, a: string) => Promise<unknown>)(connectorId, action);
      return { ok: false, summary: 'Not in the preview' };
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
    chatsContinue: async (threadId: string) => {
      const t = (state.chatThreads || []).find((x: ChatThread) => x.id === threadId);
      if (!t) throw new Error('This chat is no longer available.');
      const last = t.refs[t.refs.length - 1];
      const conv = findThread(last?.convId) || findThread(state.activeConversationId);
      if (!conv) return state;
      const open = (t.open || []).filter((o: { done?: boolean }) => !o.done).length;
      conv.messages = [...conv.messages.filter((m: ChatMessage) => !(m.resume && m === conv.messages[conv.messages.length - 1])), {
        id: `msg-resume-${Date.now()}`, role: 'system', content: `Back to: ${t.title}`, timestamp: Date.now(),
        resume: { threadId: t.id, title: t.title, summary: t.summary, chips: [...t.people.slice(0, 2), open ? `${open} thing${open > 1 ? 's' : ''} open` : ''].filter(Boolean), lastAt: last?.at },
      }];
      conv.threadId = t.id;
      state = { ...state, activeConversationId: conv.id };
      changed();
      return state;
    },
    chatsLeave: async (convId: string) => { const c = findThread(convId); if (c) delete c.threadId; changed(); return state; },
    chatsSetDone: async (threadId: string, done: boolean) => {
      state = { ...state, chatThreads: (state.chatThreads || []).map((t: ChatThread) => (t.id === threadId ? { ...t, done: done || undefined } : t)) };
      emit(); return state;
    },
    chatsToggleItem: async (threadId: string, itemId: string) => {
      state = { ...state, chatThreads: (state.chatThreads || []).map((t: ChatThread) => (t.id === threadId ? { ...t, open: (t.open || []).map((o) => (o.id === itemId ? { ...o, done: !o.done || undefined } : o)) } : t)) };
      emit(); return state;
    },
    chatsRestore: async (ids: string[]) => {
      for (const c of state.conversations as Conversation[]) c.messages = c.messages.map((m) => (ids.includes(m.id) && m.noise ? { ...m, noise: undefined, keep: true } : m));
      changed(); return state;
    },
    chatsTend: async () => state,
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
    updateConnector: async (id: string, enabled: boolean, config: Record<string, unknown> = {}) => {
      const hit = (mock.connectors as Array<{ id: string; enabled: boolean; config?: unknown }>).find((c) => c.id === id);
      if (hit) Object.assign(hit, { enabled, config });
      changed();
      return state;
    },
    // Characters and clothes you made: kept in memory; ?design=fail makes the model step fail
    characterLibrary: async () => ({ characters: mockCharacters.characters, wardrobe: mockCharacters.wardrobe, folder: '~/.hollo/characters' }),
    saveCharacter: async (c: UserCharacter) => {
      const clean = cleanCharacter(c);
      if (!clean) return { ok: false, error: 'A character needs a name and a look.' };
      const known = mockCharacters.characters.some((o) => o.id === c.id);
      if (!known) clean.id = slugId(clean.name, mockCharacters.characters.map((o) => o.id));
      mockCharacters.characters = [...mockCharacters.characters.filter((o) => o.id !== clean.id), clean];
      return { ok: true, character: clean };
    },
    saveWear: async (w: WardrobeItem) => {
      const clean = cleanWardrobeItem(w);
      if (!clean) return { ok: false, error: 'Pick a tee, a jersey or a cap.' };
      const known = mockCharacters.wardrobe.some((o) => o.id === w.id);
      if (!known) clean.id = slugId(clean.name, mockCharacters.wardrobe.map((o) => o.id));
      mockCharacters.wardrobe = [...mockCharacters.wardrobe.filter((o) => o.id !== clean.id), clean];
      return { ok: true, item: clean };
    },
    deleteCharacterItem: async (kind: 'character' | 'wear', id: string) => {
      if (kind === 'wear') mockCharacters.wardrobe = mockCharacters.wardrobe.filter((o) => o.id !== id);
      else mockCharacters.characters = mockCharacters.characters.filter((o) => o.id !== id);
      return { ok: true };
    },
    openCharactersFolder: async () => '~/.hollo/characters',
    designCharacter: async (kind: 'character' | 'wear', description: string) => {
      await new Promise((r) => setTimeout(r, 1200));
      if (new URLSearchParams(location.search).get('design') === 'fail') return { ok: false, error: 'No AI model answered. This works best with a cloud model (Claude, ChatGPT or Gemini) in Settings → AI models.' };
      if (kind === 'wear') {
        return { ok: true, kind, result: cleanWardrobeItem({ name: 'Rocket tee', style: 'tee', color: '#9ccbe8', print: [{ type: 'logo', value: 'emoji:🚀', y: 0.05, size: 0.22 }, { type: 'text', value: description.split(/\s+/).slice(0, 2).join(' ').toUpperCase() || 'TO THE MOON', y: -0.15, size: 0.07, font: 'rounded' }] }) };
      }
      return { ok: true, kind, result: cleanCharacter({ name: 'Juniper', personality: 'Calm and a little dreamy.', look: { shape: 'drop', color: '#4d9e8e', ears: 'cat', material: 'clay', markings: 'spots', iris: 'amber', head: 'none', face: 'none', neck: 'scarf', shirt: 'none' } }) };
    },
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
      const added = new Set(state.pluginsAdded || []);
      if (installed) added.add(id); else added.delete(id);
      state.pluginsAdded = [...added];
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
    // Projects (sample repositories with long descriptions and commit lines, to check wrapping on the phone);
    // called from executeConnector above
    projectsPreview: async (connector: string, action: string) => {
      if (connector !== 'projects' || action !== 'list_projects') return { ok: false, summary: 'Not in the preview.' };
      const h = 3600_000;
      const mk = (id: string, name: string, summary: string, extra: Record<string, unknown>) => ({ id, name, folder: id, path: `~/git/${id}`, summary, isGit: true, changedFiles: 0, ahead: 0, behind: 0, jobs: [], ...extra });
      return { ok: true, summary: '', data: {
        tools: { claude: true, codex: true },
        projects: [
          mk('home-hub', 'Home hub', 'A family home management application designed for multilingual households (English/Hebrew) and private deployment. It lets families keep lists, bills and chores in one place.',
            { branch: 'main', changedFiles: 1, lastCommitAt: Date.now() - 5 * h, lastCommit: 'Home hub 1.149.0: a filter per Expenses tab, clearer filter panel and faster search', github: { fullName: 'you/home-hub', url: 'https://github.com', private: true, openIssues: 16 } }),
          mk('hollo', 'Hollo', 'Hollo is a local-first personal AI companion for macOS, Windows and phone. It features voice interaction, multi-model routing, and a private knowledge graph.',
            { branch: 'HEAD', lastCommitAt: Date.now() - 8 * h, lastCommit: "Merge remote-tracking branch 'origin/usage-stats' into HEAD", github: { fullName: 'you/hollo', url: 'https://github.com', private: false, openIssues: 0 } }),
          mk('rift-arena', 'Rift Arena', 'A small browser arena game prototype.', { branch: 'feature/very-long-branch-name-for-matchmaking', ahead: 2, behind: 1, lastCommitAt: Date.now() - 30 * h, lastCommit: 'Matchmaking queue' }),
        ],
        githubOnly: [mk('notes-site', 'notes-site', 'Personal notes published as a static site with a long description that should not push the row wider', { path: '', github: { fullName: 'you/notes-site', url: 'https://github.com', private: true, openIssues: 0 }, lastCommitAt: Date.now() - 90 * h })],
      } };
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
    eveningSummary: async () => {
      const d = new Date();
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (state.eveningSummary?.date !== date) {
        state = { ...state, eveningSummary: { date, at: Date.now(), lang: 'en', text: 'Good evening. You got through the school pickup and dinner with Dana. Two tasks are still open, and Mom is still waiting for your reply. Tomorrow starts at 09:30 with the dentist, and it will be 16° with some rain. Anything you want me to remind you about tomorrow?' } };
        emit();
      }
      return { summary: state.eveningSummary };
    },
    ...sampleCalendarBridge(() => state.calendar, (c) => { state = { ...state, calendar: c }; emit(); }),
    updateSuggestions: async (next: { prefs?: HolloAppState['suggestionPrefs']; stats?: HolloAppState['suggestionStats']; doneIds?: string[] }) => {
      state = { ...state,
        suggestionPrefs: next.prefs ?? state.suggestionPrefs,
        suggestionStats: next.stats ?? state.suggestionStats,
        pluginSuggestionInbox: next.doneIds ? (state.pluginSuggestionInbox || []).filter((x: { id: string }) => !next.doneIds!.includes(x.id)) : state.pluginSuggestionInbox };
      emit();
      return { prefs: state.suggestionPrefs || {}, stats: state.suggestionStats || {} };
    },
    setDnd: async (opts: { minutes?: number; until?: number; off?: boolean }) => {
      state = { ...state, dnd: opts.off ? undefined : { until: opts.until || Date.now() + (opts.minutes || 60) * 60_000, startedAt: Date.now(), held: state.dnd?.held || [{ kind: 'routine', title: 'Weekly plan', body: '', at: Date.now() }] } };
      emit();
      return state.dnd || null;
    },
    mailScan: async () => {
      const now = Date.now();
      const base = { account: 'apple' as const, status: 'new' as const, createdAt: now };
      state = {
        ...state,
        mailInbox: {
          accounts: { apple: { status: 'ok', detail: '30 messages in the inbox', checkedAt: now } },
          seen: [],
          skipped: { date: new Date().toISOString().slice(0, 10), counts: { newsletter: 14, promo: 6, code: 2, receipt: 1 } },
          items: [
            { ...base, id: 'm1', from: 'Dana Levi', subject: 'Tuesday?', why: 'Asks if Tuesday 10:00 works for the review', verdict: 'reply', category: 'work', at: now - 40 * 60_000 },
            { ...base, id: 'm2', from: 'Israel Electric', subject: 'Invoice due 15.12', why: 'Bill of ₪412 due on 15 Dec', verdict: 'important', category: 'bill', at: now - 3 * 3600_000, due: undefined },
            { ...base, id: 'm3', from: 'Amazon', subject: 'Your package was delivered', verdict: 'fyi', category: 'delivery', at: now - 5 * 3600_000 },
          ],
        },
      };
      emit();
      return state.mailInbox;
    },
    mailAction: async (id: string, action: 'done' | 'dismiss') => {
      if (state.mailInbox) state = { ...state, mailInbox: { ...state.mailInbox, items: state.mailInbox.items.map((i: import('../../electron/engine/mailTriage').MailItem) => (i.id === id ? { ...i, status: action === 'done' ? 'done' : 'dismissed' } : i)) } };
      emit();
      return { ok: true, summary: 'Done' };
    },
    markEveningSpoken: async () => {
      if (state.eveningSummary) state = { ...state, eveningSummary: { ...state.eveningSummary, spokenAt: Date.now() } };
      emit();
      return true;
    },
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
    updateCapabilities: async (next: Record<string, unknown>) => { state = { ...state, capabilities: next }; emit(); return next; },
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
              if ((same && r < Math.min(0.55, 5 / mems.filter((m) => (m.category || 'other') === (a.category || 'other')).length)) || (!same && r < Math.min(0.07, 1.5 / mems.length))) {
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
    localModelsStatus: async () => ({ kokoro: { id: 'kokoro', installed: false, sizeMb: 334 }, wakeword: { id: 'wakeword', installed: true, sizeMb: 17 }, whisper: { id: 'whisper', installed: false, sizeMb: 538 } }),
    localModelDownload: async (id: 'kokoro' | 'wakeword' | 'whisper') => ({ id, installed: true, sizeMb: id === 'kokoro' ? 334 : 17 }),
    localModelRemove: async (id: 'kokoro' | 'wakeword' | 'whisper') => ({ id, installed: false, sizeMb: id === 'kokoro' ? 334 : 17 }),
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
    sendMessage: async (p: { prompt: string; conversationId?: string; images?: Array<{ thumb?: string }>; files?: Array<{ name: string }> }) => {
      const thread = findThread(p.conversationId ?? state.activeConversationId);
      if (!thread) throw new Error('This chat is no longer available.');
      if (p.images?.length || p.files?.length) {
        // preview: a picture answer, read "on this computer"
        const at = Date.now();
        const he = /[\u05D0-\u05EA]/.test(p.prompt);
        const ids = (p.images || []).map(() => `img-${crypto.randomUUID()}.jpg`);
        const reply: ChatMessage = {
          id: crypto.randomUUID(), role: 'assistant', timestamp: at + 1,
          content: he ? 'זו קבלה מהסופר: 14 פריטים, סה״כ 312.40 ₪. הפריט היקר ביותר הוא שמן זית (42.90 ₪).'
            : 'It’s a grocery receipt: 14 items, 312.40 in total. The priciest line is olive oil at 42.90.',
          vision: { label: 'gemma-4-12b', local: true, imageIds: ids },
        };
        thread.messages.push({ id: crypto.randomUUID(), role: 'user', timestamp: at, content: p.prompt, images: (p.images || []).map((img, i) => ({ id: ids[i], thumb: img.thumb || '' })), files: (p.files || []).map((f, i) => ({ id: `file-${i}`, name: f.name, kind: /xlsx|csv/i.test(f.name) ? 'sheet' : 'pdf' })) }, reply);
        thread.updatedAt = at;
        changed();
        await new Promise((r) => setTimeout(r, 400));
        return reply;
      }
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
    // Usage screen: made-up calls (?usage=empty shows the first-run state)
    usageReport: async (opts: { range: 'day' | 'week' | 'month'; offset?: number; weekStart?: number; locale?: string }) =>
      buildUsageReport(new URLSearchParams(location.search).get('usage') === 'empty' ? [] : sampleUsageEvents(), { ...opts, connected: ['lmstudio', 'ollama', 'gemini', 'claude', 'codex', 'openrouter', 'azure'] }),
    usageCsv: async () => usageCsv(sampleUsageEvents()),
    // Inbox → Files: made-up items (?chatfiles=empty for nothing waiting, ?chatfiles=off for files not turned on)
    chatFiles: async (op: string, arg?: unknown) => {
      const now = Date.now();
      const h = 3600000;
      const q = new URLSearchParams(location.search);
      if (!state.chatFiles) {
        const empty = q.get('chatfiles') === 'empty';
        const it = (source: string, chatId: string, chatName: string, msgId: number, ago: number, sender: string, kind: string, extra: Record<string, unknown> = {}) =>
          ({ key: `${source}:${chatId}:${msgId}`, source, chatId, chatName, msgId, at: now - ago * h, sender, kind, size: 0, status: 'new', ...extra });
        const saved = (n: number) => ({ ...it('whatsapp', 'g1@g.us', 'Kindergarten parents', 100 + n, 1 + n * 0.1, 'Teacher Rina', 'photo', { size: 1_800_000, localFile: '/k.jpg' }), status: 'kept', auto: true, savedTo: `/Users/you/Hollo Chat Files/WhatsApp/Kindergarten parents/Photo ${n}.jpg`, decidedAt: now - h });
        state.chatFiles = {
          cursors: {},
          lastScan: now - 2 * h,
          items: empty ? [] : [
            ...[1, 2, 3, 4, 5, 6].map(saved),
            it('whatsapp', 'g2@g.us', 'Family', 11, 1, 'Maya', 'photo', { size: 2_400_000, caption: 'Grandma’s birthday', localFile: '/x.jpg' }),
            it('whatsapp', 'g2@g.us', 'Family', 12, 1.1, 'Maya', 'photo', { size: 2_100_000, localFile: '/y.jpg' }),
            it('whatsapp', 'g2@g.us', 'Family', 13, 3, 'Dad', 'document', { size: 380_000, name: 'Insurance renewal 2027.pdf' }),
            it('whatsapp', 'g4@g.us', 'School parents', 21, 2, 'Dana', 'document', { size: 120_000, name: 'Trip permission form.docx', localFile: '/z.docx' }),
            it('whatsapp', 'g3@g.us', 'ועד בית הרצל 12', 31, 1, 'Avi', 'document', { size: 220_000, name: 'טופס חניה 2027.pdf', localFile: '/p.pdf', noticed: 'A document that says "טופס"' }),
            it('telegram', 'tg:t1', 'Tom (landlord)', 5, 5, 'Tom', 'document', { size: 640_000, name: 'Rental contract signed.pdf', noticed: 'A document that says "contract"' }),
            { ...it('telegram', 'tg:t1', 'Tom (landlord)', 2, 70, 'Tom', 'document', { size: 210_000, name: 'Meter reading.pdf' }), status: 'kept', savedTo: '/Users/you/Hollo Chat Files/Telegram/Tom (landlord)/2026-12-06 Tom - Meter reading.pdf', decidedAt: now - 60 * h },
          ],
        };
        state.connectorConfigs = { ...(state.connectorConfigs || {}), chat_files: state.connectorConfigs?.chat_files || { on: q.get('chatfiles') !== 'off', perChat: { 'g1@g.us': 'auto', 'g2@g.us': 'ask', 'tg:-1001': 'off' } } };
      }
      const cfgRaw = (state.connectorConfigs?.chat_files || {}) as Record<string, any>;
      const config = { autoScan: cfgRaw.autoScan !== false, everyHours: cfgRaw.everyHours || 3, kinds: cfgRaw.kinds || ['photo', 'document'], channels: Boolean(cfgRaw.channels), autoKeepDocuments: Boolean(cfgRaw.autoKeepDocuments), on: cfgRaw.on === true, perChat: cfgRaw.perChat || {}, perChatKinds: cfgRaw.perChatKinds || {}, others: cfgRaw.others === 'off' ? 'off' : 'important' };
      const view = (extra: Record<string, unknown> = {}) => ({ ...state.chatFiles, folder: '~/Hollo Chat Files', config, active: config.on, inboxOn: true, whatsappHere: q.get('care') !== 'win', ...extra });
      const pick = (k: string) => arg === 'all' || (Array.isArray(arg) && arg.includes(k));
      if (op === 'keep' || op === 'skip') {
        let n = 0;
        state.chatFiles.items = state.chatFiles.items.map((i: any) => {
          if (i.status !== 'new' || !pick(i.key)) return i;
          if (op === 'keep' && i.source === 'whatsapp' && !i.localFile) return i;
          n += 1;
          return op === 'keep' ? { ...i, status: 'kept', savedTo: `/Users/you/Hollo Chat Files/${i.source === 'whatsapp' ? 'WhatsApp' : 'Telegram'}/${i.chatName}/${i.name || 'Photo.jpg'}`, decidedAt: now } : { ...i, status: 'skipped', decidedAt: now };
        });
        changed();
        return view({ result: op === 'keep' ? `Kept ${n} in ~/Hollo Chat Files` : `Skipped ${n}.` });
      }
      if (op === 'setConfig' && arg && typeof arg === 'object') {
        state.connectorConfigs.chat_files = { ...cfgRaw, ...(arg as object) };
        changed();
        return (await (api as any).chatFiles('state'));
      }
      if (op === 'setChatMode' && arg && typeof arg === 'object') {
        const a = arg as { chatId: string; mode: string | null };
        const perChat = { ...(cfgRaw.perChat || {}) };
        if (a.mode) perChat[a.chatId] = a.mode; else delete perChat[a.chatId];
        state.connectorConfigs.chat_files = { ...cfgRaw, perChat };
        if (a.mode === 'off') state.chatFiles.items = state.chatFiles.items.map((i: any) => (i.chatId === a.chatId && i.status === 'new' ? { ...i, status: 'skipped' } : i));
        changed();
        return (await (api as any).chatFiles('state'));
      }
      if (op === 'thumb') {
        // A made-up picture: a soft gradient per photo
        const hues = [24, 150, 42, 265, 340, 200];
        const n = [...String(arg)].reduce((a, c) => a + c.charCodeAt(0), 0);
        const h1 = hues[n % hues.length];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},70%,78%)"/><stop offset="1" stop-color="hsl(${h1 + 20},55%,52%)"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="40" cy="44" r="12" fill="rgba(255,255,255,.55)"/><path d="M0 100 L40 66 L70 90 L92 72 L120 96 V120 H0Z" fill="rgba(255,255,255,.35)"/></svg>`;
        return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
      }
      return view();
    },
    // Computer care: a made-up Mac (?care=win for a PC)
    care: async (op: string) => {
      const win = new URLSearchParams(location.search).get('care') === 'win';
      const GB = 1e9;
      const day = 86400000;
      const now = Date.now();
      if (op === 'report') {
        return {
          platform: win ? 'windows' : 'mac', computer: win ? 'PC' : 'Mac', at: now,
          disk: { total: 494 * GB, free: 61.4 * GB, used: 432.6 * GB },
          folders: [
            { name: win ? 'AppData' : 'Library', path: '/u/Library', bytes: 118 * GB },
            { name: 'Pictures', path: '/u/Pictures', bytes: 96.2 * GB },
            { name: 'git repos', path: '/u/git', bytes: 41.7 * GB },
            { name: 'Downloads', path: '/u/Downloads', bytes: 28.3 * GB },
            { name: 'Movies', path: '/u/Movies', bytes: 19.9 * GB },
            { name: 'Documents', path: '/u/Documents', bytes: 9.4 * GB },
            { name: 'Desktop', path: '/u/Desktop', bytes: 2.1 * GB },
          ],
          cleanup: win
            ? [
                { id: 'downloads_old', label: 'Old downloads', detail: 'In Downloads, not opened for 90 days.', bytes: 14.2 * GB, count: 212, how: 'trash' },
                { id: 'temp', label: 'Temporary files', detail: 'Your Temp folder: files apps left behind.', bytes: 6.8 * GB, count: 1430, how: 'trash' },
                { id: 'installers', label: 'Installers', detail: '.exe and .msi files in Downloads, usually not needed after installing.', bytes: 3.1 * GB, count: 17, how: 'trash' },
                { id: 'trash', label: 'Recycle Bin', detail: 'Files you already deleted. Emptying it frees the space for good.', bytes: 2.4 * GB, count: 88, how: 'empty' },
              ]
            : [
                { id: 'downloads_old', label: 'Old downloads', detail: 'In Downloads, not opened for 90 days.', bytes: 14.2 * GB, count: 212, how: 'trash' },
                { id: 'caches', label: 'App caches', detail: 'Temporary files apps keep in Library/Caches. Apps rebuild them when needed.', bytes: 9.6 * GB, count: 164, how: 'trash' },
                { id: 'installers', label: 'Installers', detail: '.dmg and .pkg files in Downloads, usually not needed after installing.', bytes: 5.3 * GB, count: 11, how: 'trash' },
                { id: 'trash', label: 'Trash', detail: 'Files you already deleted. Emptying it frees the space for good.', bytes: 2.4 * GB, count: 88, how: 'empty' },
                { id: 'xcode', label: 'Xcode build files', detail: 'DerivedData: Xcode makes it again on the next build.', bytes: 1.2 * GB, count: 6, how: 'trash' },
              ],
        };
      }
      if (op === 'apps') {
        return win
          ? [
              { name: 'Microsoft Office', bytes: 3.9 * GB, installed: now - 400 * day, publisher: 'Microsoft Corporation' },
              { name: 'Adobe Photoshop 2026', bytes: 3.4 * GB, installed: now - 220 * day, publisher: 'Adobe' },
              { name: 'Steam', bytes: 1.1 * GB, installed: now - 600 * day, publisher: 'Valve' },
              { name: 'Spotify', bytes: 0.38 * GB, installed: now - 90 * day, publisher: 'Spotify AB' },
            ]
          : [
              { name: 'Xcode', path: '/Applications/Xcode.app', bytes: 12.8 * GB, lastUsed: now - 3 * day },
              { name: 'Adobe Photoshop 2026', path: '/Applications/Adobe Photoshop 2026/Adobe Photoshop 2026.app', bytes: 3.4 * GB, lastUsed: now - 240 * day },
              { name: 'GarageBand', path: '/Applications/GarageBand.app', bytes: 2.1 * GB, lastUsed: now - 700 * day },
              { name: 'LM Studio', path: '/Applications/LM Studio.app', bytes: 1.4 * GB, lastUsed: now - 0.2 * day },
              { name: 'Zoom', path: '/Applications/zoom.us.app', bytes: 0.31 * GB, lastUsed: now - 130 * day },
              { name: 'WhatsApp', path: '/Applications/WhatsApp.app', bytes: 0.29 * GB, lastUsed: now - 0.1 * day },
            ];
      }
      if (op === 'bigFiles') {
        return [
          { path: '/u/Movies/Wedding 2024.mov', name: 'Wedding 2024.mov', folder: '~/Movies', bytes: 8.4 * GB, modified: now - 500 * day },
          { path: '/u/Downloads/ubuntu-24.04.iso', name: 'ubuntu-24.04.iso', folder: '~/Downloads', bytes: 6.1 * GB, modified: now - 300 * day },
          { path: '/u/git/models/gemma-4-12b.gguf', name: 'gemma-4-12b.gguf', folder: '~/git/models', bytes: 7.2 * GB, modified: now - 20 * day },
        ];
      }
      if (op === 'clean' || op === 'trash_file' || op === 'remove_app') return { ok: true, summary: 'Moved to the Trash (sample)' };
      return { ok: true };
    },
    actionLog: async (opts: { from?: number; to?: number }) => {
      const now = Date.now();
      const sample = [
        { min: 25, connector: 'whatsapp', action: 'send_message', permission: 'send', ok: true, summary: 'Sent a WhatsApp message to Dani (+972 50-123-4567)' },
        { min: 90, connector: 'mac_system', action: 'add_event', permission: 'write', ok: true, summary: 'Added "Dentist" to Apple Calendar: Thu 10 Dec 09:30' },
        { min: 140, connector: 'reminders', action: 'remind_at', permission: 'write', ok: true, summary: 'If Dani hasn\'t replied by today 18:00, I\'ll remind you: the contract' },
        { min: 26 * 60, connector: 'mac_system', action: 'cancel_event', permission: 'destructive', ok: true, summary: 'Deleted "Yoga" (Wed 9 Dec 19:00) from Apple Calendar' },
        { min: 27 * 60, connector: 'email', action: 'send_email', permission: 'send', ok: false, summary: 'Could not send the email: the mail account is not connected' },
        { min: 50 * 60, connector: 'mac_system', action: 'create_reminder', permission: 'write', ok: true, summary: 'Added "Pay electricity" to Reminders, due Sun 13 Dec' },
      ].map((x, i) => ({ id: `a${i}`, at: now - x.min * 60_000, connector: x.connector, action: x.action, permission: x.permission, ok: x.ok, summary: x.summary }));
      return sample.filter((e) => e.at >= (opts.from || 0) && e.at < (opts.to || now + 1));
    },
    // Meetings plugin: fictional sample meetings
    platform: 'darwin',
    // Website screenshots (?site=1): English only
    meetingsList: async () => (new URLSearchParams(location.search).has('site') ? MOCK_MEETINGS.filter((m) => (m as { lang?: string }).lang !== 'he') : MOCK_MEETINGS),
    meetingsGet: async (id: string) => {
      const meeting = MOCK_MEETINGS.find((m) => m.id === id);
      return meeting ? { meeting, transcript: '[00:04] OK, let\'s start with the launch date.\n[00:12] Design needs one more week for the onboarding screens.\n[00:31] Then we move the launch to March 3.' } : null;
    },
    meetingsSettings: async () => ({ systemAudio: true, consentAcknowledgedAt: Date.now(), watchFolder: '/Users/you/Library/Mobile Documents/com~apple~CloudDocs/Hollo Recordings' }),
    meetingsPendingFiles: async () => [],
    ttsSynthesize: async () => ({ ok: false, lang: 'en', error: 'preview' }),
    ttsSignature: async () => ({ ok: false, lang: 'en', error: 'preview' }),
    onStateChanged: (cb: Listener) => { listeners.add(cb); return () => listeners.delete(cb); },
    onMissionUpdate: () => () => undefined,
    // A plugin with its own code, from a file: the preview pretends it installed
    installExtensionFile: async (text: string) => {
      const v = JSON.parse(text) as { extension?: { id?: string; name?: string; version?: string } };
      return { ok: true, id: v.extension?.id, name: v.extension?.name, version: v.extension?.version, replaced: '1.0.0' };
    },
    // Preview only: window.__go('needs') switches screens (used by the screenshot scripts, also at phone size).
    onNavigate: (cb: (view: string) => void) => {
      (window as unknown as { __go?: (v: string) => void }).__go = cb;
      // ?view=meetings opens a screen straight away (screenshots without a script)
      const view = new URLSearchParams(location.search).get('view');
      if (view) setTimeout(() => cb(view), 300);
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

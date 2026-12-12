'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  cleanInboxText,
  extractDealUrl,
  nativePostUrl,
  formatInboxDateTime,
  formatDueDate,
} = require('../dist-electron/engine/inboxFormat.js');

const {
  splitBriefMatches,
  selectBriefGroupItems,
  selectBriefMeetingActions,
  selectBriefCodingJobs,
} = require('../dist-electron/engine/briefFacts.js');
const {
  pluginBlockingAction,
} = require('../dist-electron/engine/plugins.js');
const {
  parseXHandleList,
  applyAutomationSettings,
  xHandlesOf,
} = require('../dist-electron/engine/automationSettings.js');
const {
  discoverInboxSources,
  sourceMetaFor,
  filterByInboxLayers,
  collectTrackedInboxEntries,
  inboxCategoriesKicker,
  registerInboxProvider,
  unregisterInboxProvider,
} = require('../dist-electron/engine/inboxSources.js');
const {
  parseUserPlugin,
  pluginAuthHeader,
} = require('../dist-electron/engine/userPluginManifest.js');
const {
  brainAllowsCloudFallback,
} = require('../dist-electron/engine/brain.js');
const {
  resolveRoutineConnectors,
} = require('../dist-electron/engine/routineContext.js');

describe('generic Core Inbox Source Registry', () => {
  it('supports future messaging and social sources (Signal, Viber, Threads, custom) without UI hardcoding', () => {
    assert.equal(sourceMetaFor('signal').label, 'Signal');
    assert.equal(sourceMetaFor('viber').label, 'Viber');
    assert.equal(sourceMetaFor('threads').label, 'Threads');
    assert.equal(sourceMetaFor('my_custom_feed').label, 'My Custom Feed');
  });

  it('dynamically discovers connected sources, respects Inbox layer toggles, and builds generic category kickers', () => {
    const now = Date.now();
    const state = {
      privacy: {
        whatsappEnabled: true,
        telegramEnabled: false,
        mailInbox: true,
        importantChats: ['c1'],
        watchedGroups: [],
        pickChannels: [],
        hiddenSources: ['automations'],
      },
      inbox: {
        chats: [
          { id: 'c1', source: 'whatsapp', name: 'Mom', lastAt: now, lastFromMe: false },
          { id: 'sig-1', source: 'signal', name: 'Work Signal', lastAt: now, lastFromMe: false },
        ],
        items: [],
      },
      mailInbox: { accounts: { gmail: { status: 'ok', detail: '', checkedAt: now } }, items: [] },
      connectorEnabled: { feeds: true },
      connectorConfigs: { feeds: { useSignedInX: true, youtubeChannels: '@MKBHD', podcastFeeds: 'https://feeds.example.com/pod' } },
      automations: [
        {
          id: 'x1',
          name: 'AI Leaders',
          enabled: true,
          xProfile: {
            handle: 'sama',
            handles: ['sama', 'karpathy'],
            since: now - 3600_000,
            hebrew: false,
            items: [{ title: 'Big launch today', url: 'https://x.com/sama/status/1', author: '@sama', published: new Date(now - 1000).toISOString() }],
          },
        },
        {
          id: 'a2',
          name: 'Daily Digest',
          enabled: true,
          runs: [{ at: now - 1000, ok: true, output: 'Summary text' }],
        },
      ],
    };

    const sources = discoverInboxSources(state);
    const ids = sources.map((s) => s.id);
    assert.ok(ids.includes('whatsapp'));
    assert.ok(ids.includes('signal'));
    assert.ok(ids.includes('mail'));
    assert.ok(ids.includes('x'));
    assert.ok(ids.includes('youtube'));
    assert.ok(ids.includes('podcasts'));
    assert.ok(ids.includes('automations'));
    assert.equal(sources.find((s) => s.id === 'automations').shownInInbox, false);

    // Kicker has NO hardcoded app names (only generic categories)
    const kickerEn = inboxCategoriesKicker(sources, 'en');
    assert.equal(kickerEn, 'Messages · Email · Feeds & watches');
    assert.ok(!kickerEn.includes('WhatsApp'));

    // Tracked entries include X post (visible) and exclude hidden 'automations' layer
    const tracked = collectTrackedInboxEntries(state, now);
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].sourceId, 'x');

    // Layer filtering hides items from toggled-off sources
    const msgItems = [
      { id: '1', source: 'whatsapp' },
      { id: '2', source: 'signal' },
    ];
    assert.equal(filterByInboxLayers(msgItems, ['signal']).length, 1);
  });
});

describe('multi-handle X watch rules', () => {
  it('parses multiple handles from arrays, commas, newlines, and profile URLs without duplicates', () => {
    const parsed = parseXHandleList(['@thsottiaux, @sama', 'https://x.com/karpathy\n@SAMA']);
    assert.deepEqual(parsed, ['thsottiaux', 'sama', 'karpathy']);
  });

  it('stores multiple X handles in one automation rule and preserves per-handle watermarks on edit', () => {
    const first = applyAutomationSettings({
      name: 'AI Leaders on X',
      description: 'Track posts',
      trigger: 'schedule',
      schedule: '0 */2 * * *',
      connectorIds: ['feeds'],
      promptTemplate: '',
      enabled: true,
      xHandles: ['@thsottiaux', '@sama'],
    });
    assert.equal(first.xProfile.handle, 'thsottiaux');
    assert.deepEqual(first.xProfile.handles, ['thsottiaux', 'sama']);

    const existing = {
      ...first,
      id: 'auto-x1',
      xProfile: {
        ...first.xProfile,
        latestPostId: '100',
        latestPostIds: { thsottiaux: '100', sama: '200' },
      },
    };
    const updated = applyAutomationSettings(
      {
        name: 'AI Leaders on X',
        description: 'Track posts',
        trigger: 'schedule',
        schedule: '0 */2 * * *',
        connectorIds: ['feeds'],
        promptTemplate: '',
        enabled: true,
        xHandles: ['@thsottiaux', '@sama', '@karpathy'],
      },
      existing,
    );
    assert.deepEqual(xHandlesOf(updated.xProfile), ['thsottiaux', 'sama', 'karpathy']);
    assert.equal(updated.xProfile.latestPostIds.thsottiaux, '100');
    assert.equal(updated.xProfile.latestPostIds.sama, '200');
  });
});

describe('briefFacts', () => {
  it('separates tomorrow sports fixtures from today so a Saturday game is never called today on Friday', () => {
    const friMorning = new Date(2026, 11, 11, 8, 0).getTime(); // Fri 11 Dec 2026 08:00
    const satGameIso = new Date(2026, 11, 12, 17, 30).toISOString();
    const friGameIso = new Date(2026, 11, 11, 20, 0).toISOString();
    const sunGameIso = new Date(2026, 11, 13, 19, 0).toISOString();

    const { todayList, tomorrowList } = splitBriefMatches(
      [
        { team: 'Maccabi Haifa', title: 'Maccabi Haifa at Hapoel Ramat Gan', when: satGameIso },
        { team: 'Portland', title: 'Blazers vs Lakers', when: friGameIso },
        { team: 'Real Madrid', title: 'Real Madrid vs Sevilla', when: sunGameIso },
      ],
      friMorning
    );
    assert.equal(todayList.length, 1);
    assert.equal(todayList[0].title, 'Blazers vs Lakers');
    assert.equal(tomorrowList.length, 1);
    assert.equal(tomorrowList[0].title, 'Maccabi Haifa at Hapoel Ramat Gan');
    assert.equal(tomorrowList[0].weekday, 'Saturday');
  });

  it('drops stale undated group notes older than 24h and tags dated items with TODAY or TOMORROW', () => {
    const now = new Date(2026, 11, 11, 8, 0).getTime();
    const items = [
      { kind: 'group_note', title: 'להביא ירקות לילדים', chatName: 'גן אלה הורים 2027', at: now - 48 * 3600_000 },
      { kind: 'group_note', title: 'מסיבת חנוכה: להביא יין', chatName: 'גן אלה הורים 2027', at: now - 4 * 3600_000 },
      { kind: 'group_event', title: 'מסיבת חנוכה', chatName: 'גן אלה הורים 2027', at: now - 72 * 3600_000, event: { date: '2026-12-12', time: '16:30' } },
      { kind: 'group_event', title: 'אירוע ישן', chatName: 'גן אלה הורים 2027', at: now - 96 * 3600_000, event: { date: '2026-12-10' } },
    ];
    const selected = selectBriefGroupItems(items, now);
    assert.equal(selected.length, 2);
    assert.ok(selected[0].includes('מסיבת חנוכה: להביא יין'));
    assert.ok(selected[0].includes('posted today'));
    assert.ok(selected[1].includes('מסיבת חנוכה'));
    assert.ok(selected[1].includes('TOMORROW'));
  });

  it('surfaces recent meeting action items (last 48h) and ignores older or incomplete meetings', () => {
    const now = new Date(2026, 11, 11, 8, 0).getTime();
    const actions = selectBriefMeetingActions(
      [
        {
          title: 'Product Sync',
          startedAt: now - 12 * 3600_000,
          status: 'done',
          summary: { actionItems: [{ text: 'Send launch checklist', owner: 'Sergei', due: 'Friday' }] },
        },
        {
          title: 'Old Retro',
          startedAt: now - 72 * 3600_000,
          status: 'done',
          summary: { actionItems: [{ text: 'Stale item' }] },
        },
        {
          title: 'In Progress Call',
          startedAt: now - 1 * 3600_000,
          status: 'recording',
          summary: { actionItems: [{ text: 'Not done yet' }] },
        },
      ],
      now,
    );
    assert.equal(actions.length, 1);
    assert.ok(actions[0].includes('Send launch checklist'));
    assert.ok(actions[0].includes('Sergei, Friday'));
    assert.ok(actions[0].includes('Product Sync'));
  });

  it('surfaces running and recently finished coding jobs (last 24h) and skips older ones', () => {
    const now = new Date(2026, 11, 11, 8, 0).getTime();
    const notes = selectBriefCodingJobs(
      [
        { project: 'hollo', tool: 'claude', status: 'running', task: 'Fix gallery layout', startedAt: now - 36 * 3600_000 },
        { project: 'bayit', tool: 'codex', status: 'done', task: 'Add widget tests', startedAt: now - 6 * 3600_000, finishedAt: now - 5 * 3600_000 },
        { project: 'old-app', tool: 'codex', status: 'done', task: 'Ancient refactor', startedAt: now - 48 * 3600_000, finishedAt: now - 47 * 3600_000 },
      ],
      now,
    );
    assert.equal(notes.length, 2);
    assert.ok(notes[0].includes('hollo (claude, running)'));
    assert.ok(notes[1].includes('bayit (codex, done)'));
  });

  it('gates discover chat actions behind the Discover app', () => {
    assert.ok(pluginBlockingAction({ pluginsAdded: [] }, 'discover', 'get_stories'));
    assert.equal(pluginBlockingAction({ pluginsAdded: ['discover'] }, 'discover', 'get_stories'), null);
  });

  it('supports custom API-key headers for HTTP plugins while keeping Bearer as default', () => {
    assert.deepEqual(pluginAuthHeader({}, 'abc123'), { Authorization: 'Bearer abc123' });
    assert.deepEqual(pluginAuthHeader({ authHeader: 'X-API-Key' }, 'abc123'), { 'X-API-Key': 'abc123' });
    assert.deepEqual(pluginAuthHeader({ authHeader: 'X-Token', authPrefix: 'Token ' }, 'abc123'), { 'X-Token': 'Token abc123' });
    const ok = parseUserPlugin({
      apiVersion: 1,
      id: 'api-key-demo',
      name: 'API Key Demo',
      http: { baseUrl: 'https://api.example.com', authHeader: 'X-API-Key', actions: [{ name: 'ping', description: 'Ping', method: 'GET', path: '/ping' }] },
    }, 'f');
    assert.ok(ok.plugin);
    assert.equal(ok.plugin.http.authHeader, 'X-API-Key');
    const bad = parseUserPlugin({
      apiVersion: 1,
      id: 'bad-header-demo',
      name: 'Bad Header',
      http: { baseUrl: 'https://api.example.com', authHeader: 'Cookie', actions: [{ name: 'ping', description: 'Ping', method: 'GET', path: '/ping' }] },
    }, 'f');
    assert.ok(bad.error);
  });

  it('registers external Inbox providers dynamically without editing core', () => {
    registerInboxProvider({
      id: 'signal-custom',
      label: 'Signal Custom',
      labelHe: 'סיגנל',
      category: 'messages',
      color: '#3a76f0',
      isConnected: () => true,
      followedCount: () => 2,
    });
    try {
      const meta = sourceMetaFor('signal-custom');
      assert.equal(meta.label, 'Signal Custom');
      const discovered = discoverInboxSources({ privacy: {}, inbox: { chats: [], items: [] }, automations: [] });
      const found = discovered.find((s) => s.id === 'signal-custom');
      assert.ok(found);
      assert.equal(found.connected, true);
      assert.equal(found.followedCount, 2);
    } finally {
      unregisterInboxProvider('signal-custom');
    }
  });

  it('respects Brain learningMode privacy rules for cloud fallback', () => {
    assert.equal(brainAllowsCloudFallback({ brain: { autoLearn: true, learningMode: 'local_only' }, modelRoutingMode: 'auto' }), false);
    assert.equal(brainAllowsCloudFallback({ brain: { autoLearn: true, learningMode: 'local_first' }, modelRoutingMode: 'auto' }), true);
    assert.equal(brainAllowsCloudFallback({ brain: { autoLearn: true, learningMode: 'local_first' }, modelRoutingMode: 'local_only' }), false);
  });
});

describe('inboxFormat', () => {
  it('strips noisy URLs, broken short links, WhatsApp invites, and Hebrew promo footers', () => {
    const news = '...הצליח להשיב על חלק מהשאלות. צילום: רויטרס *לעוד חדשות הצטרפו* chat.whatsapp.com/DoHf92a';
    const cleaned = cleanInboxText(news);
    assert.ok(!cleaned.includes('chat.whatsapp.com'));
    assert.ok(!cleaned.includes('לעוד חדשות'));
    assert.ok(!cleaned.includes('*'));
    assert.ok(cleaned.includes('הצליח להשיב על חלק מהשאלות'));

    const deal = 'אוזניות Sony WH-1000XM5 ב-899 ש"ח ps://s.flylinking.com/g/abc123 *להצטרפות לערוץ הטלגרם* t.me/hotdeals_il';
    const cleanedDeal = cleanInboxText(deal);
    assert.ok(!cleanedDeal.includes('flylinking'));
    assert.ok(!cleanedDeal.includes('t.me'));
    assert.ok(!cleanedDeal.includes('להצטרפות לערוץ'));
    assert.ok(cleanedDeal.includes('אוזניות Sony WH-1000XM5 ב-899 ש"ח'));
  });

  it('extracts real external deal/article URLs while ignoring WhatsApp/Telegram invite links', () => {
    const post = 'מבצע מטורף! https://chat.whatsapp.com/Abc123 לפרטים: https://www.amazon.com/dp/B09XS7JWHH?tag=foo) להצטרפות https://t.me/deals';
    assert.equal(extractDealUrl(post), 'https://www.amazon.com/dp/B09XS7JWHH?tag=foo');
    assert.equal(extractDealUrl('רק ערוץ https://t.me/amitsegal/1234'), undefined);
  });

  it('converts Telegram web links to native tg:// deep links', () => {
    assert.equal(
      nativePostUrl('https://t.me/amitsegal/55123'),
      'tg://resolve?domain=amitsegal&post=55123'
    );
    assert.equal(
      nativePostUrl('https://t.me/c/1234567890/42'),
      'tg://privatepost?channel=1234567890&post=42'
    );
    assert.equal(
      nativePostUrl('https://t.me/amitsegal'),
      'tg://resolve?domain=amitsegal'
    );
    assert.equal(
      nativePostUrl('tg://resolve?domain=amitsegal&post=1'),
      'tg://resolve?domain=amitsegal&post=1'
    );
    assert.equal(
      nativePostUrl('https://example.com/article'),
      'https://example.com/article'
    );
  });

  it('formats posted date & time clearly for Today, Yesterday, and older dates', () => {
    const now = new Date(2026, 11, 11, 15, 30).getTime(); // 11 Dec 2026 15:30
    const today = new Date(2026, 11, 11, 9, 14).getTime();
    const yesterday = new Date(2026, 11, 10, 19, 5).getTime();
    const older = new Date(2026, 11, 7, 14, 30).getTime();

    assert.equal(formatInboxDateTime(today, now), 'Today · 09:14');
    assert.equal(formatInboxDateTime(yesterday, now), 'Yesterday · 19:05');
    assert.match(formatInboxDateTime(older, now), /7 Dec · 14:30/);
    assert.equal(formatInboxDateTime(today, now, 'he'), 'היום · 09:14');
    assert.equal(formatInboxDateTime(yesterday, now, 'he'), 'אתמול · 19:05');
  });

  it('formats due dates cleanly in English and Hebrew', () => {
    const now = new Date(2026, 11, 11, 10, 0).getTime(); // Fri 11 Dec 2026
    assert.equal(formatDueDate('2026-12-11', now), 'Today');
    assert.equal(formatDueDate('2026-12-12', now), 'Tomorrow');
    assert.equal(formatDueDate('2026-12-11', now, 'he'), 'היום');
    assert.equal(formatDueDate('2026-12-12', now, 'he'), 'מחר');
    assert.match(formatDueDate('2026-12-15', now), /15 Dec/);
  });
});

describe('AI-first Routines Auto source resolution', () => {
  const all = ['weather', 'calendar', 'meetings', 'projects', 'discover', 'sports', 'feeds', 'web_search', 'data-expenses', 'data-habits'];
  const labels = { 'data-expenses': 'Expenses', 'data-habits': 'Habits' };

  it('automatically infers calendar, weather, meetings, projects, discover, and installed Space apps from the prompt', () => {
    const morning = resolveRoutineConnectors('Summarize tomorrow’s calendar, weather, and open action items from recent meetings', [], all, labels);
    assert.ok(morning.includes('calendar'));
    assert.ok(morning.includes('weather'));
    assert.ok(morning.includes('meetings'));
    assert.ok(!morning.includes('sports'));

    const weekly = resolveRoutineConnectors('Weekly project pulse: check active repos and summarize my expenses and habit streaks', [], all, labels);
    assert.ok(weekly.includes('projects'));
    assert.ok(weekly.includes('data-expenses'));
    assert.ok(weekly.includes('data-habits'));

    const hebrew = resolveRoutineConnectors('סכם לי את היומן למחר, מזג אוויר וחדשות טכנולוגיה', [], all, labels);
    assert.ok(hebrew.includes('calendar'));
    assert.ok(hebrew.includes('weather'));
    assert.ok(hebrew.includes('discover'));
    assert.ok(hebrew.includes('web_search'));
  });

  it('respects available connectors and honors explicit pinned overrides', () => {
    const limited = resolveRoutineConnectors('Check my GitHub repos and active projects', [], ['calendar', 'weather'], {});
    assert.deepEqual(limited, []);

    const calendarFallback = resolveRoutineConnectors('Check my meetings', [], ['calendar', 'weather'], {});
    assert.deepEqual(calendarFallback, ['calendar']);

    const pinned = resolveRoutineConnectors('Check my meetings and active projects', ['projects'], all, labels);
    assert.deepEqual(pinned, ['projects']);
  });
});

const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');

const calls = [];
const probes = [];
let respond = () => 'A normal answer.';
const providersPath = require.resolve('../dist-electron/engine/providers');
const brainPath = require.resolve('../dist-electron/engine/brain');

require.cache[providersPath] = { exports: {
  checkProviderHealth: async (provider) => {
    probes.push(provider);
    return {
      provider,
      status: 'online',
      discoveredModels: provider === 'ollama' ? ['test-local', 'another-installed-model', 'alias-to-cloud'] : [],
      remoteModels: provider === 'ollama' ? ['alias-to-cloud'] : [],
    };
  },
  invokeModel: async (model, messages, credentials, installed) => {
    calls.push({ model, installed });
    return { text: await respond(model, credentials), modelUsed: model.modelName, latencyMs: 1 };
  },
} };
require.cache[brainPath] = { exports: { recallMemories: async () => [] } };

const { planRoute, routeAndExecute, quickComplete, quickLocalComplete, clearRecentModelFailures } = require('../dist-electron/engine/modelRouter');

// A model that failed is tried last for a while; each test starts without that history
beforeEach(() => clearRecentModelFailures());
const { parseModelModeCommand } = require('../dist-electron/engine/modelMode');

const local = { id: 'ollama:test-local', modelName: 'test-local', provider: 'ollama', tier: 'local', enabled: true };
const cloud = { id: 'codex:test-cloud', modelName: 'test-cloud', provider: 'codex', tier: 'coding', enabled: true, useCli: true };
const haiku = { id: 'claude:haiku', modelName: 'haiku', provider: 'claude', tier: 'fast', enabled: true };
const state = (modelRoutingMode, models = [local, cloud, haiku]) => ({
  modelRoutingMode,
  routingPolicy: 'balanced',
  credentials: { ollamaUrl: 'http://127.0.0.1:11434', lmstudioUrl: 'http://127.0.0.1:1234' },
  models,
  routingRules: [{ category: 'quick_chat', primaryModelId: local.id, fallbackModelIds: [cloud.id, haiku.id], allowCloud: true }],
  memories: [],
  userName: 'Test user',
  persona: { addressAsEn: '', addressAsHe: '' },
  voice: { voiceHe: 'he-IL-AvriNeural' },
});

const prompt = 'Tell me something useful for the day.';

test('standalone Hebrew and English commands change modes, questions do not', () => {
  for (const [text, expected] of [
    ['הולו, תתחיל לעבוד על רק מודלים פנימיים', 'local_only'],
    ['תעבוד רק עם מודלים לוקאליים', 'local_only'],
    ['רק מודלים מקומיים', 'local_only'],
    ['תעבור למצב של קלאוד', 'cloud_only'],
    ['תעבוד רק עם מודלים בענן', 'cloud_only'],
    ['תעבור לענן בלבד', 'cloud_only'],
    ['תחזור למצב אוטומטי', 'auto'],
    ['Use local models only.', 'local_only'],
    ['Switch to cloud only.', 'cloud_only'],
    ['Switch back to automatic.', 'auto'],
    ['Explain how to use cloud models.', null],
    ['Switch to cloud only?', null],
    ['מה קורה אם תעבור למצב אוטומטי?', null],
  ]) {
    assert.equal(parseModelModeCommand(text), expected, text);
  }
});

test('Auto preserves task order and uses a cloud fallback after local failure', async () => {
  calls.length = 0;
  respond = (model) => {
    if (model.provider === 'ollama') throw new Error('Local unavailable');
    return 'Answered by the cloud fallback.';
  };
  const result = await routeAndExecute(prompt, [], state('auto'));
  assert.deepEqual(calls.map(({ model }) => model.provider), ['ollama', 'codex']);
  assert.equal(result.routing.selectedModel.id, cloud.id);
});

test('Local only ignores a cloud pin and filters cloud aliases before any inference', async () => {
  calls.length = 0;
  probes.length = 0;
  respond = () => 'I cannot access current information.';
  const settings = state('local_only');
  const result = await routeAndExecute(prompt, [], settings, { overrideProvider: 'codex', cloudFirst: true });
  assert.equal(result.routing.selectedModel.provider, 'ollama');
  assert.ok(probes.length > 0 && probes.every((p) => ['ollama', 'lmstudio'].includes(p)));
  assert.ok(calls.every(({ model }) => model.provider === 'ollama'));
  assert.ok(!result.routing.candidateChain.includes('ollama:alias-to-cloud'));
  assert.deepEqual(calls[0].installed, ['test-local', 'another-installed-model']);
  assert.equal(planRoute(prompt, { ...settings, credentials: { ...settings.credentials, ollamaUrl: 'https://remote.example' } }).selectedModel, null);
});

test('Local only uses an engine-discovered model and never fails over to cloud', async () => {
  calls.length = 0;
  respond = () => { throw new Error('Local unavailable'); };
  const settings = state('local_only', [cloud]);
  const result = await routeAndExecute(prompt, [], settings);
  assert.ok(result.usedOfflineFallback);
  assert.equal(result.routing.selectedModel, null);
  assert.ok(calls.some(({ model }) => model.modelName === 'another-installed-model'));
  assert.ok(calls.every(({ model }) => model.provider === 'ollama'));
  calls.length = 0;
  assert.equal(await quickComplete(settings, 'System', prompt, 100, 'cloud'), null);
  assert.ok(calls.every(({ model }) => model.provider === 'ollama'));
});

test('Cloud only uses configured cloud models, with no local or private fallback', async () => {
  const settings = state('cloud_only', [local, cloud]);
  calls.length = 0;
  probes.length = 0;
  respond = () => { throw new Error('Cloud unavailable'); };
  const normal = await routeAndExecute(prompt, [], settings, { overrideModelId: local.id });
  assert.ok(normal.usedOfflineFallback);
  assert.equal(normal.routing.selectedModel, null);
  assert.deepEqual(calls.map(({ model }) => model.provider), ['codex']);
  assert.ok(probes.every((p) => !['ollama', 'lmstudio'].includes(p)));

  calls.length = 0;
  respond = () => 'Answered by configured Codex.';
  assert.equal(await quickComplete(settings, 'System', prompt), 'Answered by configured Codex.');
  assert.deepEqual(calls.map(({ model }) => model.provider), ['codex']);
  calls.length = 0;
  assert.equal(await quickLocalComplete(settings, 'System', prompt), null);
  assert.equal((await routeAndExecute(prompt, [], settings, { privateData: true })).routing.selectedModel, null);
  assert.equal((await routeAndExecute('Handle this confidential message.', [], settings)).routing.selectedModel, null);
  assert.equal(calls.length, 0);
});

test('private context and a task rule that disables cloud cannot fall back to cloud in Auto', async () => {
  const settings = state('auto');
  calls.length = 0;
  respond = () => { throw new Error('Local unavailable'); };
  await routeAndExecute(prompt, [], settings, { privateData: true, overrideModelId: cloud.id, cloudFirst: true });
  assert.ok(calls.length > 0 && calls.every(({ model }) => model.provider === 'ollama'));
  calls.length = 0;
  settings.routingRules[0].allowCloud = false;
  await routeAndExecute(prompt, [], settings, { overrideModelId: cloud.id, cloudFirst: true });
  assert.ok(calls.length > 0 && calls.every(({ model }) => model.provider === 'ollama'));
});

test('a mode switch prevents a disallowed fallback from starting mid-request', async () => {
  calls.length = 0;
  const settings = state('auto');
  respond = ({ provider }) => {
    if (provider === 'ollama') {
      settings.modelRoutingMode = 'local_only';
      throw new Error('Local model changed or dropped the request');
    }
    return 'Unexpected cloud response.';
  };
  await routeAndExecute(prompt, [], settings);
  assert.ok(calls.length > 0 && calls.every(({ model }) => model.provider === 'ollama'));
});

test('a model that just failed is tried after the others on the next message', async () => {
  const settings = state('auto');
  respond = ({ provider }) => {
    if (provider === 'ollama') throw new Error('Local server is down');
    return 'Cloud answer.';
  };
  calls.length = 0;
  await routeAndExecute(prompt, [], settings);
  assert.equal(calls[0].model.provider, 'ollama');
  calls.length = 0;
  const second = await routeAndExecute(prompt, [], settings);
  assert.notEqual(calls[0].model.provider, 'ollama');
  assert.equal(second.text, 'Cloud answer.');
});

test('Hebrew requests reach their task rules', () => {
  const { classifyTask } = require('../dist-electron/engine/taskClassifier');
  assert.equal(classifyTask('תכתוב לי פונקציה').category, 'coding');
  assert.equal(classifyTask('תסכם לי את המיילים').category, 'messaging');
  assert.equal(classifyTask('תוסיף חלב לרשימת הקניות').category, 'home_family');
  assert.equal(classifyTask('Debug the game loop code').category, 'coding');
  assert.notEqual(classifyTask('Tell me about the mission of SpaceX').category, 'mission_delegation');
  assert.ok(classifyTask('מה קורה בבורסה היום').suggestedConnectors.includes('web_search'));
  assert.ok(!classifyTask('מה הסטטוס של הפרויקט שלי?').suggestedConnectors.includes('web_search'));
});

test('only explicit requests or real secrets force local models', () => {
  const { scanPromptPrivacy } = require('../dist-electron/engine/privacyGuard');
  assert.equal(scanPromptPrivacy('Is LM Studio offline?', false).forceLocal, false);
  assert.equal(scanPromptPrivacy('my private repo on GitHub', false).forceLocal, false);
  assert.equal(scanPromptPrivacy('order number 1234567890123456', false).forceLocal, false);
  assert.equal(scanPromptPrivacy('card 4111 1111 1111 1111', false).forceLocal, true);
  assert.equal(scanPromptPrivacy('keep this local please', false).forceLocal, true);
  assert.equal(scanPromptPrivacy('זה פרטי, אל תשלח לענן', false).forceLocal, true);
});

test('a voice call shows one status, in the order that matters to the caller', () => {
  const { callStatusOf } = require('../dist-electron/engine/callStatus');
  const base = { inCall: true, error: false, speaking: false, transcribing: false, thinking: false, muted: false, paused: false, userSpeaking: false, listening: false };
  assert.equal(callStatusOf({ ...base, inCall: false, speaking: true }), 'idle');
  assert.equal(callStatusOf(base), 'starting');
  assert.equal(callStatusOf({ ...base, listening: true }), 'listening');
  assert.equal(callStatusOf({ ...base, listening: true, userSpeaking: true }), 'userSpeaking');
  // Muting while a turn is transcribed still shows the turn being handled
  assert.equal(callStatusOf({ ...base, muted: true, transcribing: true }), 'transcribing');
  assert.equal(callStatusOf({ ...base, muted: true, thinking: true }), 'thinking');
  assert.equal(callStatusOf({ ...base, muted: true }), 'muted');
  assert.equal(callStatusOf({ ...base, paused: true }), 'paused');
  assert.equal(callStatusOf({ ...base, paused: true, error: true }), 'error');
  assert.equal(callStatusOf({ ...base, speaking: true, thinking: true }), 'speaking');

  // The call's own state is one value, changed only through the reducer
  const { callReducer, initialCallState } = require('../dist-electron/engine/callStatus');
  const owner = { conversationId: 'c1' };
  let s = initialCallState();
  s = callReducer(s, { type: 'begin', call: owner });
  assert.deepEqual(s, { call: owner, phase: null, paused: false, muted: false, waitingForVoice: false, error: '' });
  assert.equal(callReducer(s, { type: 'waiting', waiting: false }), s, 'no change → same object, no re-render');
  s = callReducer(callReducer(s, { type: 'waiting', waiting: true }), { type: 'mute' });
  assert.equal(s.muted, true);
  assert.equal(s.waitingForVoice, false, 'muting stops waiting for the mic');
  s = callReducer(callReducer(s, { type: 'phase', phase: 'answering' }), { type: 'fail', error: 'Model offline' });
  assert.equal(s.paused && s.error === 'Model offline' && s.phase === 'answering', true);
  // Talking over Hollo reopens the mic but keeps the error shown; Resume clears everything
  assert.equal(callReducer(s, { type: 'unpause' }).error, 'Model offline');
  s = callReducer(s, { type: 'resume' });
  assert.deepEqual([s.paused, s.muted, s.error], [false, false, '']);
  s = callReducer(s, { type: 'end' });
  assert.equal(s.call, null);
  assert.equal(callStatusOf({ ...base, inCall: Boolean(s.call), muted: s.muted, paused: s.paused }), 'idle');
});

test('tool loop: search → read → act, stops at an action that needs your OK, at most 4 rounds', async () => {
  const { continueWithTools } = require('../dist-electron/engine/toolLoop');
  const tag = (connector, action, params = {}) => `[[ACT ${JSON.stringify({ connector, action, params })}]]`;
  const extract = (raw) => {
    const actions = [...raw.matchAll(/\[\[ACT (.*?)\]\]/g)].map((m) => JSON.parse(m[1]));
    return { cleanText: raw.replace(/\[\[ACT .*?\]\]/g, '').trim(), actions };
  };
  const base = {
    extract,
    prepare: (actions) => ({ ready: actions, notes: [] }),
    needsConfirmation: (a) => a.connector === 'email',
    execute: async (actions) => actions.map((a) => ({ connectorId: a.connector, action: a.action, status: 'ok', summary: `${a.action} done`, data: { n: 1 } })),
  };
  const first = [{ connector: 'web_search', action: 'search', params: { q: 'x' } }];
  const firstResults = [{ connectorId: 'web_search', action: 'search', status: 'ok', summary: 'found' }];

  // Read a result, then answer
  const script = [tag('web', 'fetch_url', { url: 'a' }), 'The answer.'];
  const seen = [];
  const out = await continueWithTools(first, firstResults, { ...base, followUp: async (results, canAct) => { seen.push([results.length, canAct]); return script.shift(); } });
  assert.equal(out.text, 'The answer.');
  assert.equal(out.rounds, 2);
  assert.deepEqual(seen, [[1, true], [2, true]]);

  // An action that needs your OK stops the loop and is returned, not run
  const ran = [];
  const stop = await continueWithTools(first, firstResults, {
    ...base,
    execute: async (a) => { ran.push(a); return base.execute(a); },
    followUp: async () => `Sending it. ${tag('email', 'send', { to: 'a@b' })}`,
  });
  assert.equal(stop.pending.length, 1);
  assert.equal(ran.length, 0);
  assert.equal(stop.text, 'Sending it.');

  // A model that keeps asking is cut off at 4 rounds and must answer
  let n = 0;
  const capped = await continueWithTools(first, firstResults, {
    ...base,
    followUp: async (_r, canAct) => (canAct ? tag('web', 'fetch_url', { url: String(++n) }) : 'Final.'),
  });
  assert.equal(capped.rounds, 4);
  assert.equal(capped.text, 'Final.');

  // Asking for the same call again ends the loop instead of repeating it
  const repeat = await continueWithTools(first, firstResults, { ...base, followUp: async () => `Done. ${tag('web_search', 'search', { q: 'x' })}` });
  assert.equal(repeat.rounds, 1);
  assert.equal(repeat.text, 'Done.');
});

test('brain projects: README names, one page per repository, chat facts survive a scan', () => {
  const { productNameFromReadme, normalizeRemote, distinctRepos, withConversationFacts, conversationSection } = require('../dist-electron/engine/projectNames');
  assert.equal(productNameFromReadme('# Hollo — personal assistant\n\nText', 'home-helper'), 'Hollo — personal assistant');
  assert.equal(productNameFromReadme('[![CI](x.svg)](y)\n# [PantryPal](https://b.example) ![badge](z.svg)', 'family-app'), 'PantryPal');
  assert.equal(productNameFromReadme('# README', 'tools'), 'tools');
  assert.equal(productNameFromReadme('', 'tools'), 'tools');

  assert.equal(normalizeRemote('git@github.com:me/orion.git'), normalizeRemote('https://github.com/me/orion'));
  assert.equal(normalizeRemote('https://user@github.com/Me/Orion.git/'), 'github.com/me/orion');
  const dirs = [
    { name: 'orion-copy', remote: 'github.com/me/orion' },
    { name: 'orion', remote: 'github.com/me/orion' },
    { name: 'notes', remote: '' },
    { name: 'scratch', remote: '' },
  ];
  const { keep, skipped } = distinctRepos(dirs, (n) => n === 'orion');
  assert.deepEqual(keep.map((d) => d.name), ['orion', 'notes', 'scratch']);
  assert.deepEqual(skipped, [{ name: 'orion-copy', sameAs: 'orion' }]);

  let page = 'Summary.\n\n## Status\n- active';
  page = withConversationFacts(page, ['Wants a phone app', 'Wants a phone app']);
  page = withConversationFacts(page, ['Demo on Friday']);
  assert.deepEqual(conversationSection(page), ['- Wants a phone app', '- Demo on Friday']);
  assert.match(page, /## Status\n- active/);
});

test('no made-up user name: prompts say "the user" until a name is given', () => {
  const { userNameOf, userLabel, addressName } = require('../dist-electron/engine/persona');
  const blank = { userName: '  ', persona: { addressAsEn: '', addressAsHe: '' } };
  assert.equal(userNameOf(blank), '');
  assert.equal(userLabel(blank), 'the user');
  assert.equal(addressName(blank, 'he'), '');
  const named = { userName: ' Dana Cohen ', persona: { addressAsEn: '', addressAsHe: '' } };
  assert.equal(userLabel(named), 'Dana Cohen');
  // A Hebrew form of the name is used only when the user entered one
  assert.equal(addressName(named, 'he'), 'Dana Cohen');
  assert.equal(addressName({ ...named, persona: { addressAsEn: '', addressAsHe: 'דנה' } }, 'he'), 'דנה');
});

test('connector permissions: send and destructive always ask, read never, write only from the phone or after web/MCP content', async () => {
  const { resolvePermission, permissionNeedsConfirmation, defaultPermission, isUntrustedSource } = require('../dist-electron/engine/permissions');
  const ask = (connector, action, declared, ctx) => permissionNeedsConfirmation(resolvePermission(connector, action, declared), ctx);
  const mac = { origin: 'mac', untrustedContent: false };
  const phone = { origin: 'phone', untrustedContent: false };
  const afterWeb = { origin: 'mac', untrustedContent: true };

  // Defaults by name
  assert.equal(defaultPermission('get_weather'), 'read');
  assert.equal(defaultPermission('list_tasks'), 'read');
  assert.equal(defaultPermission('search'), 'read');
  assert.equal(defaultPermission('add_task'), 'write');
  assert.equal(defaultPermission('getaway'), 'write', 'a prefix must be a whole word');

  for (const ctx of [mac, phone, afterWeb]) {
    assert.equal(ask('telegram', 'send_message', 'send', ctx), true);
    assert.equal(ask('home_assistant', 'control_device', 'destructive', ctx), true);
    assert.equal(ask('weather', 'get_weather', 'read', ctx), false);
    assert.equal(ask('messages', 'follow_chat', undefined, ctx), true, 'following a chat is always your call');
    // Third-party code always asks, even for a "read"; an MCP tool is a read only by its name
    assert.equal(ask('custom-crm-1', 'get_contacts', 'read', ctx), true);
    assert.equal(ask('local-notes', 'list', 'read', ctx), true);
    assert.equal(ask('mcp:fs', 'read_file', undefined, ctx), false);
    assert.equal(ask('mcp:fs', 'write_file', 'read', ctx), true);
  }
  // A calendar task from your own chat on this computer runs as before
  assert.equal(ask('google_workspace', 'create_event', 'write', mac), false);
  assert.equal(ask('profile', 'follow_team', undefined, mac), false);
  // The same write asks when it came from the phone or after the model read a web page
  assert.equal(ask('google_workspace', 'create_event', 'write', phone), true);
  assert.equal(ask('mac_system', 'open_url', 'write', afterWeb), true);
  assert.equal(isUntrustedSource('web_search') && isUntrustedSource('mcp:My server') && isUntrustedSource('feeds'), true);
  assert.equal(isUntrustedSource('weather'), false);

  // Every built-in connector declares a level on every action
  for (const f of ['email', 'feeds', 'googleWorkspace', 'homeAssistant', 'macSystem', 'music', 'telegram', 'weather', 'webSearch', 'whatsapp']) {
    const c = Object.values(require(`../dist-electron/connectors/builtin/${f}`)).find((v) => v && Array.isArray(v.actions));
    for (const a of c.actions) assert.ok(['read', 'write', 'send', 'destructive'].includes(a.permission), `${c.id}.${a.name}`);
  }

  // In the tool loop, a write the model asks for after reading web results waits for your OK
  const { continueWithTools } = require('../dist-electron/engine/toolLoop');
  const replies = ['[[ORION_ACTION:{"connector":"mac_system","action":"open_url","params":{"url":"https://x"}}]]'];
  const out = await continueWithTools(
    [{ connector: 'web_search', action: 'search', params: { query: 'q' } }],
    [{ connectorId: 'web_search', action: 'search', status: 'ok', summary: '3 results' }],
    {
      followUp: async () => replies.shift() || 'done',
      extract: (raw) => ({ cleanText: raw.startsWith('[[') ? '' : raw, actions: raw.startsWith('[[') ? [JSON.parse(raw.slice(15, -2))] : [] }),
      prepare: (actions) => ({ ready: actions, notes: [] }),
      needsConfirmation: (a, results) => permissionNeedsConfirmation(resolvePermission(a.connector, a.action, 'write'), {
        origin: 'mac', untrustedContent: results.some((r) => isUntrustedSource(r.connectorId)),
      }),
      execute: async () => { throw new Error('must not run'); },
    }
  );
  assert.equal(out.pending.length, 1);
  assert.equal(out.pending[0].action, 'open_url');
});

test('brain vault: project page files are the truth, Notes/Topics are written file by file and archived, never deleted', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const v = require('../dist-electron/engine/vaultPages');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-vault-'));
  try {
    // A scan writes the page; the memory is what the page says
    const file = path.join(root, 'Projects', 'Hollo.md');
    const input = { name: 'Hollo', folderName: 'orion-app', folderPath: '/tmp/orion-app', summary: 'A desktop assistant.', status: 'active', last: '2026-12-01', stack: ['Electron', 'React'], topics: ['voice'], highlights: ['Voice calls'], related: [], learned: '2026-12-06' };
    // The memory knew a chat fact from before the file was the source of truth
    let out = v.writeProjectPage(file, input, 'Old body\n\n## From conversations\n- Wants a phone app');
    assert.equal(out.changed, true);
    const text = fs.readFileSync(file, 'utf-8');
    assert.match(text, /^---\ntype: project\naliases: \[orion-app\]/);
    assert.equal(out.body, v.pageBody(text));
    assert.match(out.body, /^A desktop assistant\.\n\n## Status\n- active · last commit 2026-12-01/);
    assert.deepEqual(require('../dist-electron/engine/projectNames').conversationSection(text), ['- Wants a phone app']);
    // Same scan again: nothing written
    assert.equal(v.writeProjectPage(file, input, null).changed, false);
    // Chat facts go into the file; a rescan keeps them
    const body = v.addChatFactsToProjectFile(file, ['Demo on Friday', 'Wants a phone app']);
    assert.match(body, /- Wants a phone app\n- Demo on Friday/);
    out = v.writeProjectPage(file, { ...input, status: 'paused' }, null);
    assert.match(out.body, /## Status\n- paused/);
    assert.match(out.body, /- Demo on Friday/);
    assert.equal(v.addChatFactsToProjectFile(path.join(root, 'Projects', 'Missing.md'), ['x']), null);
    // An edit in Obsidian is read back as the memory; facts only the memory had are added to the file
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').replace('A desktop assistant.', 'A personal assistant for the Mac.'));
    const [page] = v.readProjectPages(path.join(root, 'Projects'));
    assert.equal(page.title, 'Project: Hollo');
    assert.match(page.body, /^A personal assistant for the Mac\./);
    assert.deepEqual(v.missingChatFacts(page.body, '## From conversations\n- Demo on Friday\n- Ships in March'), ['Ships in March']);
    fs.writeFileSync(path.join(root, 'Projects', 'scratch.md'), '# Not a project page');
    assert.equal(v.readProjectPages(path.join(root, 'Projects')).length, 1);

    // Notes: only changed files are written, removed ones move to Archive/
    const notes = path.join(root, 'Notes');
    const archive = path.join(root, 'Archive', 'Notes');
    let plan = v.syncOwnedFolder(notes, archive, new Map([['A.md', 'a'], ['B.md', 'b']]), '2026-12-06');
    assert.deepEqual([plan.write.sort(), plan.archive, plan.same], [['A.md', 'B.md'], [], 0]);
    const old = new Date('2026-01-01');
    fs.utimesSync(path.join(notes, 'A.md'), old, old);
    fs.writeFileSync(path.join(notes, 'Mine.md'), 'a note I put here');
    plan = v.syncOwnedFolder(notes, archive, new Map([['A.md', 'a'], ['B.md', 'b2']]), '2026-12-06');
    assert.deepEqual([plan.write, plan.archive, plan.same], [['B.md'], ['Mine.md'], 1]);
    assert.equal(fs.statSync(path.join(notes, 'A.md')).mtime.getFullYear(), 2026, 'unchanged file untouched');
    assert.equal(fs.statSync(path.join(notes, 'A.md')).mtime.getMonth(), 0);
    assert.equal(fs.readFileSync(path.join(notes, 'B.md'), 'utf-8'), 'b2');
    assert.equal(fs.readFileSync(path.join(archive, 'Mine.md'), 'utf-8'), 'a note I put here');
    assert.equal(fs.existsSync(path.join(notes, 'Mine.md')), false);
    // Archiving the same name again keeps the earlier copy
    fs.writeFileSync(path.join(notes, 'Mine.md'), 'second');
    v.syncOwnedFolder(notes, archive, new Map([['A.md', 'a'], ['B.md', 'b2']]), '2026-12-06');
    assert.equal(fs.readFileSync(path.join(archive, 'Mine.md'), 'utf-8'), 'a note I put here');
    assert.equal(fs.readFileSync(path.join(archive, 'Mine (2026-12-06).md'), 'utf-8'), 'second');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('brain vault: editing, renaming, adding or deleting a project memory in the app writes the page file first', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const v = require('../dist-electron/engine/vaultPages');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-vault-'));
  try {
    const projects = path.join(root, 'Projects');
    const archive = path.join(root, 'Archive', 'Projects');
    const fileOf = (name) => path.join(projects, `${name}.md`);
    // A page a scan wrote
    v.writeProjectPage(fileOf('Hollo'), { name: 'Hollo', folderName: 'orion', folderPath: '/tmp/orion', summary: 'A desktop assistant.', learned: '2026-12-06' }, null);
    const page = { id: 'p1', title: 'Project: Hollo', source: 'wiki', content: v.pageBody(fs.readFileSync(fileOf('Hollo'), 'utf-8')) };
    const note = { id: 'n1', title: 'Coffee', source: 'manual', content: 'Black.' };

    // Edit in the app → the file says the same, so the next sync from the vault keeps the edit
    const edited = { ...page, content: 'My own summary.\n\n## Status\n- shipping' };
    assert.deepEqual(v.mirrorProjectMemories([page, note], [edited, note], fileOf, archive, '2026-12-06'), [fileOf('Hollo')]);
    const text = fs.readFileSync(fileOf('Hollo'), 'utf-8');
    assert.match(text, /^---\ntype: project\n/, 'frontmatter kept');
    assert.equal(v.pageBody(text), edited.content);
    assert.equal(v.readProjectPages(projects)[0].body, edited.content);
    // Nothing changed / a plain note changed: no file touched
    assert.deepEqual(v.mirrorProjectMemories([edited, note], [edited, { ...note, content: 'With milk.' }], fileOf, archive), []);

    // Rename → the file moves with it
    const renamed = { ...edited, title: 'Project: Hollo Studio' };
    v.mirrorProjectMemories([edited], [renamed], fileOf, archive);
    assert.equal(fs.existsSync(fileOf('Hollo')), false);
    assert.match(fs.readFileSync(fileOf('Hollo Studio'), 'utf-8'), /# Hollo Studio\n\nMy own summary\./);

    // Added in the app → a new page file
    const added = { id: 'p2', title: 'Project: Garden', source: 'wiki', content: 'Raised beds.' };
    v.mirrorProjectMemories([renamed], [renamed, added], fileOf, archive);
    assert.equal(v.readProjectPages(projects).length, 2);

    // Deleted in the app → the file moves to Archive/, not deleted, and is not read back
    v.mirrorProjectMemories([renamed, added], [renamed], fileOf, archive, '2026-12-06');
    assert.equal(fs.existsSync(fileOf('Garden')), false);
    assert.match(fs.readFileSync(path.join(archive, 'Garden.md'), 'utf-8'), /Raised beds\./);
    assert.deepEqual(v.readProjectPages(projects).map((p) => p.title), ['Project: Hollo Studio']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a pinned model that fails falls back through the normal chain; a CLI that is not signed in is skipped after one failure', async () => {
  calls.length = 0;
  respond = (model) => {
    if (model.id === haiku.id) throw new Error('Model unavailable');
    return `Answered by ${model.id}`;
  };
  // An automation pinned to Haiku still gets an answer
  const pinned = await routeAndExecute(prompt, [], state('auto'), { overrideModelId: haiku.id });
  assert.equal(calls[0].model.id, haiku.id);
  assert.equal(pinned.usedOfflineFallback, false);
  assert.equal(pinned.routing.selectedModel.id, local.id);
  assert.deepEqual(planRoute(prompt, state('auto'), undefined, haiku.id).candidateChain.slice(0, 3), [haiku.id, local.id, cloud.id]);

  // Codex CLI answers `--version` but isn't signed in: after one failed call it counts as not configured
  const { noteProviderResult, withProviderFailures } = require('../dist-electron/engine/modelRouter');
  calls.length = 0;
  respond = (model) => {
    if (model.provider === 'ollama') throw new Error('Local unavailable');
    if (model.provider === 'codex') throw new Error('Error: Not logged in. Run codex login.');
    return 'Haiku answered.';
  };
  await routeAndExecute(prompt, [], state('auto'));
  assert.deepEqual(calls.map(({ model }) => model.provider).filter((p) => p !== 'ollama'), ['codex', 'claude']);
  clearRecentModelFailures();
  noteProviderResult('codex', 'Error: Not logged in. Run codex login.');
  calls.length = 0;
  const next = await routeAndExecute(prompt, [], state('auto'));
  assert.ok(!calls.some(({ model }) => model.provider === 'codex'), 'not tried again while it is not signed in');
  // It is moved behind the providers that work (and its health says why)
  assert.ok(next.routing.candidateChain.indexOf(cloud.id) > next.routing.candidateChain.indexOf(haiku.id));
  assert.match(withProviderFailures({ provider: 'codex', status: 'online', discoveredModels: [], detail: 'ready', mode: 'cli' }).detail, /Last call failed: .*Not logged in/);
  // A plain timeout is not a setup problem; a success clears the mark; local engines are never marked
  const online = { provider: 'codex', status: 'online', discoveredModels: [], detail: 'ready', mode: 'cli' };
  noteProviderResult('codex');
  noteProviderResult('codex', 'Command timed out after 90000ms');
  assert.equal(withProviderFailures(online).status, 'online');
  noteProviderResult('ollama', 'unauthorized');
  assert.equal(withProviderFailures({ ...online, provider: 'ollama' }).status, 'online');
});

test('automations: next run, missed slots, at most every 5 minutes for model rules, a history of 10 runs', () => {
  const { nextRun, minIntervalMinutes, missedSlot, recordRun, CATCH_UP_MINUTES } = require('../dist-electron/engine/automationSchedule');
  const { applyAutomationSettings } = require('../dist-electron/engine/automationSettings');
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
  assert.equal(nextRun('0 21 * * *', new Date(at(6, 9))), at(6, 21));
  assert.equal(nextRun('0 21 * * *', new Date(at(6, 21))), at(7, 21), 'the slot that is now is not "next"');
  assert.equal(nextRun('0 8 * * 5', new Date(at(6, 9))), at(11, 8)); // 6 Dec 2026 is a Sunday
  assert.equal(minIntervalMinutes('* * * * *'), 1);
  assert.equal(minIntervalMinutes('*/15 * * * *'), 15);
  assert.equal(minIntervalMinutes('0 8 * * *'), 1440);

  const daily = { enabled: true, trigger: 'schedule', schedule: '0 8 * * *', startsAt: at(1, 0), lastRunAt: at(4, 8, 1) };
  // Ran yesterday at 08:00, now it's 07:00: nothing missed
  assert.equal(missedSlot({ ...daily, lastRunAt: at(5, 8, 1) }, new Date(at(6, 7))), null);
  // Today's 08:00 can still be caught up until 11:00; after that it is missed (and so was yesterday's)
  assert.equal(missedSlot({ ...daily, lastRunAt: at(5, 8, 1) }, new Date(at(6, 8 + CATCH_UP_MINUTES / 60 - 1))), null);
  assert.equal(missedSlot({ ...daily, lastRunAt: at(5, 8, 1) }, new Date(at(6, 12))), at(6, 8));
  assert.equal(missedSlot({ ...daily, lastRunAt: at(4, 8, 1) }, new Date(at(6, 7))), at(5, 8));
  assert.equal(missedSlot({ ...daily, enabled: false }, new Date(at(6, 12))), null);
  assert.equal(missedSlot({ ...daily, startsAt: at(6, 9), lastRunAt: undefined }, new Date(at(6, 12))), null, 'not before it started');

  const base = { name: 'Digest', description: '', trigger: 'schedule', connectorIds: [], promptTemplate: 'Summarize.', enabled: true };
  assert.throws(() => applyAutomationSettings({ ...base, schedule: '* * * * *' }), /at most every 5 minutes/);
  assert.throws(() => applyAutomationSettings({ ...base, schedule: '*/2 * * * *' }), /at most every 5 minutes/);
  assert.equal(applyAutomationSettings({ ...base, schedule: '*/5 * * * *' }).schedule, '*/5 * * * *');
  // An X check asks no model, so it may run more often
  assert.equal(applyAutomationSettings({ ...base, schedule: '* * * * *', xHandle: '@someone' }).schedule, '* * * * *');
  // "When something happens" can't be chosen for a new rule
  assert.throws(() => applyAutomationSettings({ ...base, trigger: 'event' }), /supported trigger/);
  // The model can be chosen and cleared; history is kept on edit
  const runs = [{ at: 1, ok: true, output: 'x' }];
  const existing = { ...base, id: 'r1', schedule: '0 8 * * *', preferredModelId: 'claude:haiku', runs };
  assert.equal(applyAutomationSettings({ ...base, schedule: '0 8 * * *' }, existing).preferredModelId, 'claude:haiku');
  assert.equal(applyAutomationSettings({ ...base, schedule: '0 8 * * *', preferredModelId: 'claude:sonnet' }, existing).preferredModelId, 'claude:sonnet');
  assert.equal(applyAutomationSettings({ ...base, schedule: '0 8 * * *', preferredModelId: '' }, existing).preferredModelId, undefined);
  assert.equal(applyAutomationSettings({ ...base, schedule: '0 8 * * *' }, existing).runs, runs);

  const rule = {};
  for (let i = 0; i < 12; i++) recordRun(rule, { at: i, ok: i % 2 === 0, output: 'y'.repeat(3000) });
  assert.equal(rule.runs.length, 10);
  assert.equal(rule.runs[0].at, 11, 'newest first');
  assert.equal(rule.runs[0].output.length, 2000);
});

test('reply reminders: only people you chose, unless an app is explicitly set to Everyone; unchosen reminders are dropped', () => {
  const { replyReminderAllowed, replyModeFor, pruneUnchosenNudges } = require('../dist-electron/engine/replyRules');
  const none = { importantChats: [] };
  // Default is Only chosen: nobody chosen means no reminders in either app
  assert.equal(replyModeFor(none, 'whatsapp'), 'chosen');
  assert.equal(replyReminderAllowed(none, { id: 'a', source: 'whatsapp' }), false);
  assert.equal(replyReminderAllowed(none, { id: 'b', source: 'telegram' }), false);
  const p = { importantChats: ['mom'], offChats: ['spam'], replyReminders: { telegram: 'everyone' } };
  assert.equal(replyReminderAllowed(p, { id: 'mom', source: 'whatsapp' }), true);
  assert.equal(replyReminderAllowed(p, { id: 'colleague', source: 'whatsapp' }), false);
  // Everyone is per app, and Off still wins
  assert.equal(replyReminderAllowed(p, { id: 'friend', source: 'telegram' }), true);
  assert.equal(replyReminderAllowed(p, { id: 'spam', source: 'telegram' }), false);
  const items = [
    { id: '1', kind: 'reply_nudge', chatId: 'mom', source: 'whatsapp' },
    { id: '2', kind: 'reply_nudge', chatId: 'colleague', source: 'whatsapp' },
    { id: '3', kind: 'reply_nudge', chatId: 'friend', source: 'telegram' },
    { id: '4', kind: 'group_event', chatId: 'school', source: 'whatsapp' },
  ];
  assert.deepEqual(pruneUnchosenNudges(items, p).map((i) => i.id), ['1', '3', '4']);
  assert.deepEqual(pruneUnchosenNudges(items, none).map((i) => i.id), ['4']);
});

test('needs you: a reminder opens the chat itself when its id says who it is', () => {
  const { chatOpenUrl } = require('../dist-electron/engine/replyRules');
  assert.equal(chatOpenUrl('972501234567@s.whatsapp.net', 'whatsapp'), 'whatsapp://send?phone=972501234567');
  assert.equal(chatOpenUrl('972501234567@s.whatsapp.net', 'whatsapp', true), 'https://wa.me/972501234567');
  assert.equal(chatOpenUrl('120363@g.us', 'whatsapp'), null);
  assert.equal(chatOpenUrl('tg:5550001', 'telegram'), 'tg://openmessage?user_id=5550001');
  assert.equal(chatOpenUrl('tg:-1001', 'telegram'), null);
});

test('inbox: a full batch moves the cursor only past what was read, so no message is lost', () => {
  const { fitBatch } = require('../dist-electron/engine/inboxBatch');
  const msgs = Array.from({ length: 10 }, (_, i) => ({ at: 100 + i, text: 'x'.repeat(99) }));
  // 100 chars each, 450 budget: 4 fit, the cursor stops at the 4th, the rest is next scan's
  const a = fitBatch(msgs, msgs, 50, (m) => m.text.length, 450);
  assert.deepEqual([a.batch.length, a.cursor, a.more], [4, 103, true]);
  const b = fitBatch(msgs.filter((m) => m.at > a.cursor), msgs.filter((m) => m.at > a.cursor), a.cursor, (m) => m.text.length, 10_000);
  assert.deepEqual([b.batch.length, b.cursor, b.more], [6, 109, false]);
  // Everything fits: the cursor moves past messages the scan skips too (your own, at 120)
  const read = [...msgs.slice(0, 2), { at: 120 }];
  assert.equal(fitBatch(msgs.slice(0, 2), read, 50, () => 1, 100).cursor, 120);
  // One long message never blocks the chat; a count limit works on its own
  assert.equal(fitBatch([{ at: 1 }], [{ at: 1 }], 0, () => 50_000, 100).batch.length, 1);
  assert.deepEqual(fitBatch(msgs, msgs, 0, () => 0, Infinity, 3).cursor, 102);
});

test('brain digest: private conversations never reach the folder as text', () => {
  const { splitForDigest, cleanPrivateSummary } = require('../dist-electron/engine/digestRules');
  const convs = [
    { title: 'Trip', messages: [{ role: 'user', content: 'Plan Eilat', timestamp: 10 }, { role: 'user', content: 'old', timestamp: 1 }] },
    { title: 'WhatsApp catch-up', private: true, messages: [{ role: 'user', content: 'What did Dana write?', timestamp: 12 }] },
    { title: 'Empty today', private: true, messages: [{ role: 'user', content: 'x', timestamp: 2 }] },
  ];
  const { open, secret } = splitForDigest(convs, 5);
  assert.deepEqual(open.map((m) => m.text), ['Plan Eilat']);
  assert.deepEqual(secret.map((s) => s.title), ['WhatsApp catch-up']);
  assert.equal(cleanPrivateSummary('He wrote "see you at 5"  and more'), 'He wrote see you at 5 and more');
  assert.equal(cleanPrivateSummary(''), null);
  assert.equal(cleanPrivateSummary('x'.repeat(900)).length, 400);
});

test('speech: the language you have been speaking is the hint for recognizing the next turn', () => {
  const { recentLanguage, recentUserTexts } = require('../dist-electron/engine/sttPrior');
  assert.equal(recentLanguage([]), '');
  assert.equal(recentLanguage(['מה הלו"ז שלי להיום', 'ok', 'תודה']), 'he');
  assert.equal(recentLanguage(['what is on today', 'thanks']), 'en');
  assert.equal(recentLanguage(['what is on today', 'thanks', 'and tomorrow?', 'כן']), '');
  const now = 1_000_000_000;
  const convs = [
    { messages: [{ role: 'user', content: 'old english', timestamp: now - 3_600_000 }, { role: 'assistant', content: 'Sure', timestamp: now - 60_000 }] },
    { messages: [{ role: 'user', content: 'שלום', timestamp: now - 120_000 }] },
  ];
  assert.deepEqual(recentUserTexts(convs, now), ['שלום']);
});

test('speech: an answer to an English reply is heard as English, not written out in Hebrew letters', () => {
  const { speakingLanguage, pickAzure, textLanguage } = require('../dist-electron/engine/sttPrior');
  const now = 1_000_000_000;
  assert.equal(textLanguage('Good morning, Sergei. It is 18 degrees'), 'en');
  assert.equal(textLanguage('בוקר טוב, היום 18 מעלות'), 'he');
  // You wrote Hebrew earlier, then Hollo gave an English brief a minute ago: you're answering in English
  const briefed = [{ messages: [
    { role: 'user', content: 'תן לי בריף', timestamp: now - 5 * 60_000 },
    { role: 'user', content: 'מה יש היום', timestamp: now - 4 * 60_000 },
    { role: 'assistant', content: 'Good morning! Want me to remind you to light the candles?', timestamp: now - 60_000 },
  ] }];
  assert.equal(speakingLanguage(briefed, now), 'en');
  // Long after the reply, your own messages decide again
  assert.equal(speakingLanguage(briefed, now + 10 * 60_000), 'he');
  // Hollo answered in Hebrew: Hebrew
  assert.equal(speakingLanguage([{ messages: [{ role: 'assistant', content: 'בטח, הוספתי', timestamp: now - 30_000 }] }], now), 'he');
  // What happened on the phone: English speech; the Hebrew recognizer wrote it out in Hebrew letters
  const he = { ok: true, text: 'רי מיינדנטר לי את סיקסים האף.', confidence: 0.62 };
  const en = { ok: true, text: 'Remind me to light the candles at half past.', confidence: 0.6 };
  assert.equal(pickAzure(he, en, 'en').text, en.text);
  assert.equal(pickAzure(he, en, '').text, he.text, 'no hint: Hebrew keeps its head start, as before');
  // A Hebrew talk still needs English to be clearly better
  assert.equal(pickAzure({ ok: true, text: 'תזכיר לי להדליק נרות', confidence: 0.8 }, { ok: true, text: 'Tasker lee le-hadlik', confidence: 0.9 }, 'he').text, 'תזכיר לי להדליק נרות');
});

test('calendar questions reach the calendar in every spelling, and the model is told what is connected', () => {
  const { classifyTask } = require('../dist-electron/engine/taskClassifier');
  for (const q of ['מה הלו"ז שלי להיום', 'מה הלו״ז שלי להיום?', 'מה הלוז היום', 'מה יש לי היום', 'מה יש ביומן מחר', 'יש לי פגישות היום?', "what's on today", 'What do I have tomorrow?', 'what is on my calendar', 'am I free at 5']) {
    const c = classifyTask(q);
    assert.ok(c.suggestedConnectors.includes('calendar'), q);
    assert.ok(!c.suggestedConnectors.includes('web_search'), q);
  }
  assert.ok(!classifyTask('מה המצב').suggestedConnectors.includes('web_search'));
  const { connectedSourcesNote } = require('../dist-electron/engine/connectedSources');
  const on = connectedSourcesNote({ google_workspace: true }, { messages: ['WhatsApp'] });
  assert.match(on, /Google Calendar/);
  assert.match(on, /Never say you have no access to their calendar/);
  assert.match(on, /WhatsApp/);
  assert.match(connectedSourcesNote({ google_workspace: false }), /No calendar is connected/);
});

test('voice phrases: no repeats in a row, the name at most once in four, no second greeting within 30 minutes', () => {
  const { choosePhrase, newPhraseHistory, withoutName, GREETING_GAP_MS } = require('../dist-electron/engine/phraseRotation');
  assert.equal(withoutName('Yes, {name}?'), 'Yes?');
  assert.equal(withoutName('רק רגע, {name}.'), 'רק רגע.');
  assert.equal(withoutName('{name}, one sec.'), 'one sec.');
  const h = newPhraseHistory();
  const set = ['A, {name}.', 'B.', 'C, {name}?', 'D.', 'E.', 'F, {name}.'];
  let seq = 0;
  const rand = () => ((seq++ * 0.37) % 1);
  const out = [];
  for (let i = 0; i < 40; i++) out.push(choosePhrase('ack', set, 'Alex', h, i * 1000, rand));
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].replace(', Alex', ''), out[i - 1].replace(', Alex', ''));
  const named = out.map((t) => t.includes('Alex'));
  for (let i = 0; i + 4 <= named.length; i++) assert.ok(named.slice(i, i + 4).filter(Boolean).length <= 1, `window at ${i}`);
  // Greetings: one, then silence for 30 minutes, then another
  const g = newPhraseHistory();
  assert.ok(choosePhrase('greeting_morning', ['Morning.'], '', g, 0));
  assert.equal(choosePhrase('call_open', ['Hi.'], '', g, GREETING_GAP_MS - 1), null);
  assert.ok(choosePhrase('call_open', ['Hi.'], '', g, GREETING_GAP_MS + 1));
  // An empty name never leaves "{name}" behind
  assert.equal(choosePhrase('wake', ['Yes, {name}?'], '', newPhraseHistory(), 0), 'Yes?');
});

test('persona: Companion is the default for new installs and reads as a person, not a butler', () => {
  const { buildPersonaPrompt } = require('../dist-electron/engine/persona');
  const state = { userName: 'Dana', assistantName: 'Hollo', voice: { voiceHe: 'he-IL-AvriNeural' }, persona: { style: 'companion', addressAsEn: '', addressAsHe: '', hebrewAddressForm: 'feminine', humor: 'light', replyLength: 'brief', greetOnLaunch: true, thinkingAcks: true } };
  const p = buildPersonaPrompt(state, { voiceMode: true });
  assert.match(p, /warm, quick-witted companion/);
  assert.match(p, /follow-up question/);
  assert.match(p, /Don't open with a greeting/);
  assert.doesNotMatch(p, /butler/i);
  assert.match(buildPersonaPrompt({ ...state, persona: { ...state.persona, style: 'jarvis' } }, { voiceMode: false }), /butler/);
});

test('voices: Gemini PCM becomes a playable WAV, and a local ElevenLabs-compatible address is normalized', () => {
  const { pcmToWav, elevenBase, toneInstruction } = require('../dist-electron/voice/ttsFormats');
  const wav = pcmToWav(Buffer.alloc(480), 24000);
  assert.equal(wav.length, 44 + 480);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), 480);
  assert.equal(elevenBase('', 'http://127.0.0.1:3900/elevenlabs'), 'http://127.0.0.1:3900/elevenlabs');
  assert.equal(elevenBase('http://localhost:3900/elevenlabs/', 'x'), 'http://localhost:3900/elevenlabs');
  assert.match(toneInstruction('he'), /Israeli Hebrew/);
  const { voiceStudioBase } = require('../dist-electron/voice/ttsFormats');
  assert.equal(voiceStudioBase(''), 'http://127.0.0.1:3900');
  // Addresses saved from the old ElevenLabs-style hint keep working
  assert.equal(voiceStudioBase('http://127.0.0.1:3900/elevenlabs/'), 'http://127.0.0.1:3900');
});

test('discover: news edition follows the language and the place, failed feeds are named, X authors are clean', () => {
  const { countryFromTimeZone, googleNewsLocale } = require('../dist-electron/engine/newsLocale');
  assert.equal(countryFromTimeZone('Asia/Jerusalem'), 'IL');
  assert.match(googleNewsLocale('he', 'US'), /hl=he.*gl=IL/);
  assert.match(googleNewsLocale('en', 'IL'), /gl=IL/);
  const { feedFailureNote, cleanXAuthor } = require('../dist-electron/engine/feedHealth');
  assert.equal(feedFailureNote({}), undefined);
  assert.match(feedFailureNote({ rss: 3 }), /3 .*feeds didn't load/);
  assert.equal(cleanXAuthor('Tibo@thsottiaux'), 'Tibo (@thsottiaux)');
});

test('discover: "stop following" finds the source, and leaves chats and ordinary "remove" alone', () => {
  const { parseUnfollowIntent, withoutChannel } = require('../dist-electron/engine/unfollowIntent');
  assert.deepEqual(parseUnfollowIntent('Hollo, unfollow @mkbhd on YouTube'), { platform: 'youtube', target: '@mkbhd' });
  assert.deepEqual(parseUnfollowIntent('stop following https://x.com/SamA'), { platform: 'x', target: 'sama' });
  assert.ok(parseUnfollowIntent('תפסיק לעקוב אחרי @mkbhd ביוטיוב'));
  assert.equal(parseUnfollowIntent('remove the milk from the list'), null);
  assert.equal(parseUnfollowIntent('stop following Dana on WhatsApp'), null);
  assert.deepEqual(withoutChannel(['@MKBHD', 'https://www.youtube.com/@veritasium'], 'https://youtube.com/@mkbhd').channels, ['https://www.youtube.com/@veritasium']);
});

test('discover: topics come from what the Brain learned, never from skipped ones', () => {
  const { brainTopics } = require('../dist-electron/engine/discoverTopics');
  const mem = [
    { title: 'Interested in Formula 1', category: 'interests' },
    { title: 'Learning Rust', category: 'goals' },
    { title: 'Dentist on Tuesday', category: 'events' },
    { title: 'Likes sourdough', category: 'interests' },
  ];
  const labels = brainTopics(mem, '', ['sourdough']).map((t) => t.label);
  assert.ok(labels.includes('Formula 1') || labels.some((l) => /formula/i.test(l)));
  assert.ok(labels.some((l) => /rust/i.test(l)));
  assert.ok(!labels.some((l) => /dentist|sourdough/i.test(l)));
  assert.ok(brainTopics(mem.concat(Array.from({ length: 20 }, (_, i) => ({ title: `Topic ${i}`, category: 'interests' }))), '').length <= 8);
});

test('mcp: env and header lines, back-off, and replies that come as JSON or as server-sent events', () => {
  const { parseKeyValueLines, reconnectDelay, splitLines, readHttpReply, stderrTail } = require('../dist-electron/engine/mcpProtocol');
  assert.deepEqual(parseKeyValueLines('# token\nGITHUB_TOKEN=ab=c\n\nbad line\n1X=no', '='), { GITHUB_TOKEN: 'ab=c' });
  assert.deepEqual(parseKeyValueLines('Authorization: Bearer x:y\nBad Header: no', ':'), { Authorization: 'Bearer x:y' });
  assert.deepEqual([0, 1, 2, 3, 10].map(reconnectDelay), [0, 1000, 2000, 4000, 60000]);
  assert.deepEqual(splitLines('{"a"', ':1}\nlog\n{"b'), { lines: ['{"a":1}', 'log'], rest: '{"b' });
  assert.deepEqual(readHttpReply('{"jsonrpc":"2.0","id":3,"result":{"ok":1}}', 'application/json', 3), { jsonrpc: '2.0', id: 3, result: { ok: 1 } });
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"tools":[]}}\n\n';
  assert.deepEqual(readHttpReply(sse, 'text/event-stream', 7).result, { tools: [] });
  assert.equal(readHttpReply(sse, 'text/event-stream', 8), null);
  assert.equal(stderrTail('a\nb\nc\nd\n'), 'b · c · d');
});

test('mcp: a stdio server that dies is started again, and a missing command is an error, not a crash', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-mcp-'));
  const script = path.join(dir, 'srv.js');
  fs.writeFileSync(script, `
    const rl = require('readline').createInterface({ input: process.stdin });
    rl.on('line', (l) => {
      const m = JSON.parse(l);
      if (m.id === undefined) return;
      if (m.method === 'tools/call' && m.params.name === 'die') process.exit(3);
      const result = m.method === 'tools/list' ? { tools: [{ name: 'echo' }] } : m.method === 'tools/call' ? { pid: process.pid } : {};
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
    });`);
  const { mcpBridge } = require('../dist-electron/connectors/builtin/mcpBridge');
  const srv = { id: 't1', name: 'Test', transport: 'stdio', command: process.execPath, args: [script], enabled: true };
  try {
    assert.deepEqual(await mcpBridge.discoverTools(srv), [{ name: 'echo' }]);
    const first = await mcpBridge.callTool(srv, 'echo', {});
    await assert.rejects(mcpBridge.callTool(srv, 'die', {}), /exited/);
    // Right after a crash it waits a second before starting again
    await assert.rejects(mcpBridge.callTool(srv, 'echo', {}), /trying again/);
    await new Promise((r) => setTimeout(r, 1100));
    const second = await mcpBridge.callTool(srv, 'echo', {});
    assert.notEqual(second.pid, first.pid);
    await assert.rejects(mcpBridge.discoverTools({ ...srv, id: 't2', command: path.join(dir, 'no-such-command') }), /Could not start/);
  } finally {
    mcpBridge.disposeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('brain: links point at the page where a memory really lives, and old journal links are repaired', () => {
  const { linkTargets, wikiLink, repairLinks, pageExists, describePageChange } = require('../dist-electron/engine/wikiLinks');
  const safeName = (s) => s.replace(/[\\/:*?"<>|#^[\]]/g, '-').trim();
  const mems = [
    { id: 'p1', title: 'Project: Hollo', source: 'wiki', category: 'projects' },
    { id: 'n1', title: 'Family', source: 'wiki', category: 'family' },
  ];
  const { byId, byOldName } = linkTargets(mems, safeName, new Map([['n1', 'Family']]));
  assert.equal(byId.get('p1'), 'Projects/Hollo');
  assert.equal(wikiLink(byId.get('p1'), 'Project: Hollo'), '[[Projects/Hollo|Project: Hollo]]');
  assert.equal(wikiLink('Family', 'Family'), '[[Family]]');
  const exists = pageExists(['Projects/Hollo.md', 'Notes/Family.md', 'About me.md']);
  const r = repairLinks('- [[Project- Hollo]] — x\n- [[Family]]\n- [[Gone page]]\n- [[About me]]', exists, byOldName);
  assert.equal(r.fixed, 1);
  assert.equal(r.broken, 1);
  assert.match(r.text, /\[\[Projects\/Hollo\|Project: Hollo\]\]/);
  assert.match(repairLinks('[[Hollo- Multi-model router]]', exists, byOldName).text, /\[\[Projects\/Hollo\|Hollo- Multi-model router\]\]/);
  const lost = repairLinks('- [[Sports]] — likes football', exists, byOldName, true);
  assert.deepEqual([lost.text, lost.fixed, lost.broken], ['- Sports — likes football', 1, 0]);
  assert.equal(describePageChange('- a\n- b', '- a\n-   b'), null);
  assert.equal(describePageChange('## X\n- a\n- b\n- a too', '## X\n- a\n- b\n## Y\n- c'), '1 reworded, 1 → 2 sections');
  assert.match(describePageChange('- a\n- b\n- c', '- a and c\n- b'), /3 → 2 bullets, 1 merged/);
});

test('brain: without fresh embeddings, index.md and Hebrew-aware words still find the page; Hebrew facts stay Hebrew', () => {
  const { parseIndex, indexScore, wordScore, lostLanguage } = require('../dist-electron/engine/brainRecall');
  const entries = parseIndex('# Index\n\n## Family & people\n\n- [[Family]] — Wife Dana, two kids\n- [[Projects/Hollo|Project: Hollo]] — Personal assistant\n');
  assert.deepEqual(entries[0], { title: 'Family', topic: 'Family & people', summary: 'Wife Dana, two kids' });
  assert.equal(entries[1].title, 'Project: Hollo');
  // "family" is only in the index's topic, not in the page
  assert.ok(indexScore('what do you know about my family', { title: 'Home', content: 'Lives with Dana' }, { title: 'Home', topic: 'Family & people', summary: '' }) > 0.3);
  // ובבית matches בית
  assert.equal(wordScore('ובבית', 'הבית שלנו בבית ספר'), 1);
  assert.equal(lostLanguage('אני עובד בתור מפתח בחברת סייבר בתל אביב', [{ content: 'Works as a developer in Tel Aviv' }]), true);
  assert.equal(lostLanguage('אני עובד בתור מפתח', [{ content: 'עובד כמפתח' }]), false);
  assert.equal(lostLanguage('I work as a developer', [{ content: 'Works as a developer' }]), false);
});

test('character: a tap on the home screen always does something, and frees a stuck reply', () => {
  const { characterTapAction, STUCK_REPLY_MS } = require('../dist-electron/engine/callStatus');
  const base = { inCall: false, paused: false, muted: false, error: false, speaking: false, listening: false, answeringForMs: 0 };
  assert.equal(characterTapAction(base), 'start');
  // A call left running after Chat → Home, with the mic closed: the tap listens again
  assert.equal(characterTapAction({ ...base, inCall: true }), 'interrupt');
  assert.equal(characterTapAction({ ...base, inCall: true, paused: true }), 'resume');
  assert.equal(characterTapAction({ ...base, inCall: true, error: true }), 'resume');
  assert.equal(characterTapAction({ ...base, speaking: true }), 'interrupt');
  assert.equal(characterTapAction({ ...base, listening: true }), 'send');
  // Thinking can always be cancelled, at once
  assert.equal(characterTapAction({ ...base, answeringForMs: 2000 }), 'cancel');
  assert.equal(characterTapAction({ ...base, inCall: true, answeringForMs: STUCK_REPLY_MS + 1 }), 'interrupt');
});

test('turn-taking: one state, one obvious button action, labels in your language, no "so" sent', () => {
  const t = require('../dist-electron/engine/turnTaking');
  assert.equal(t.turnStateOf({ listening: false, speaking: false, thinking: false }), 'idle');
  assert.equal(t.turnStateOf({ listening: true, speaking: true, thinking: true }), 'listening');
  assert.equal(t.turnStateOf({ listening: false, speaking: true, thinking: true }), 'speaking');
  assert.equal(t.turnStateOf({ listening: false, speaking: false, thinking: false, transcribing: true }), 'thinking');
  assert.deepEqual(['idle', 'listening', 'thinking', 'speaking'].map(t.mainButtonAction), ['listen', 'send', 'cancel', 'stop']);
  assert.equal(t.listenAfterStop({ inCall: false }), false);
  assert.equal(t.listenAfterStop({ inCall: true }), true);
  assert.deepEqual(t.turnLabel('thinking', 'he', 'אוריון'), { status: 'אוריון חושב', hint: 'הקש כדי לבטל' });
  assert.equal(t.turnLabel('speaking', 'en', 'Hollo').hint, 'Tap to stop');
  for (const f of ['so', 'So.', 'um', 'Thank you.', 'אממ', 'you']) assert.equal(t.isFillerTranscript(f), true, f);
  for (const r of ['yes', 'no', 'stop', 'כן', 'לא', 'so what is on today?']) assert.equal(t.isFillerTranscript(r), false, r);
  const last = { text: 'What time is it?', at: 1000 };
  assert.equal(t.isDuplicateSubmission('what time is it', last, 2500), true);
  assert.equal(t.isDuplicateSubmission('what time is it', last, 1000 + t.DUPLICATE_WINDOW_MS + 1), false);
  assert.equal(t.isDuplicateSubmission('what day is it', last, 1500), false);
});

test('needs you: a tab shows only when something can fill it, and says why it is empty', () => {
  const { needsTabsFor } = require('../dist-electron/engine/replyRules');
  assert.deepEqual(needsTabsFor({ importantChats: [] }), []);
  const tabs = needsTabsFor({ importantChats: ['tg:1', 'tg:2'], watchedGroups: ['g1'], pickChannels: ['c1', 'c2'] });
  assert.deepEqual(tabs.map((t) => t.tab), ['Replies', 'From groups', 'Picked for you']);
  assert.match(tabs[0].empty, /2 people you chose/);
  assert.match(tabs[1].empty, /1 group you follow/);
  assert.equal(needsTabsFor({ importantChats: [], replyReminders: { telegram: 'everyone' } })[0].tab, 'Replies');
});

test('a tap on the character always answers; a silent mic is said out loud, naming it', () => {
  const { spokenKind, newPhraseHistory, choosePhrase, GREETING_GAP_MS } = require('../dist-electron/engine/phraseRotation');
  const h = newPhraseHistory();
  assert.equal(spokenKind('call_open', h, 0), 'call_open');
  choosePhrase('call_open', ['Hi.'], '', h, 1000);
  assert.equal(spokenKind('call_open', h, 2000), 'wake');
  assert.equal(spokenKind('greeting_morning', h, 2000), 'greeting_morning');
  assert.equal(spokenKind('call_open', h, 1000 + GREETING_GAP_MS + 1), 'call_open');
  const { silentMicMessage } = require('../dist-electron/engine/turnTaking');
  const en = silentMicMessage('Studio USB Headset (0ecb:20ed)', 'en');
  assert.match(en.spoken, /can't hear you\. The Studio USB Headset microphone/);
  assert.ok(!en.spoken.includes('0ecb'));
  assert.match(silentMicMessage('Default - Studio USB Headset (0ecb:20ed)', 'en').screen, /\(Studio USB Headset\)/);
  assert.match(silentMicMessage('', 'he').spoken, /^אני לא שומע אותך\. המיקרופון שולח שקט/);
});

test('brain wiki: entities are named by the model, found by name in pages, and get a page with backlinks', () => {
  const { parseEntities, mergeEntities, entityMentions, entityPage, nameMatcher } = require('../dist-electron/engine/wikiEntities');
  const raw = 'Sure: {"entities":[{"name":"PantryPal","kind":"product","aliases":["Pantry Pal","PantryPal"]},{"name":"Work","kind":"thing"},{"name":"Real Madrid","kind":"organization","about":"Football club"},{"name":"pantrypal","kind":"product"},{"name":"רוני","kind":"weird"}]}';
  const ents = parseEntities(raw);
  assert.deepEqual(ents.map((e) => e.name), ['PantryPal', 'Real Madrid', 'רוני']);
  assert.deepEqual(ents[0].aliases, ['Pantry Pal']);
  assert.equal(ents[2].kind, 'thing');
  assert.deepEqual(parseEntities('not json'), []);
  const merged = mergeEntities(ents, [{ name: 'Pantry Pal', kind: 'product', aliases: ['Pantry'] }, { name: 'Mac mini', kind: 'thing', aliases: [] }]);
  assert.equal(merged.length, 4);
  assert.deepEqual(merged[0].aliases, ['Pantry Pal', 'Pantry']);
  // whole words only, Hebrew prefixes allowed
  assert.ok(nameMatcher('PantryPal').test('Runs PantryPal at home'));
  assert.ok(!nameMatcher('Pantry').test('pantrypal'));
  assert.ok(nameMatcher('רוני').test('הלכתי עם ולרוני לגן'));
  assert.ok(!nameMatcher('רוני').test('ברונית'));
  const pages = [
    { id: 'a', title: 'Routines', content: '- Checks PantryPal every morning\n- Walks the dog' },
    { id: 'b', title: 'Project: pantry', content: 'Pantry Pal is the family app.' },
    { id: 'c', title: 'Sports', content: 'Follows Real Madrid.' },
  ];
  const m = entityMentions(merged, pages);
  assert.deepEqual(m.get('PantryPal').map((h) => h.page.id).sort(), ['a', 'b']);
  assert.ok(!m.has('Mac mini'));
  const page = entityPage(merged[0], m.get('PantryPal'), (p) => `[[${p.title}]]`);
  assert.match(page, /^---\ntype: entity\nkind: product\naliases: \["Pantry Pal", "Pantry"\]/);
  assert.match(page, /- Checks PantryPal every morning \(\[\[Routines\]\]\)/);
  assert.match(page, /## Mentioned in\n\n- \[\[/);
});

test('phone: an allowlist, and every bridge method is placed on purpose', () => {
  const { PHONE_METHODS, MAC_ONLY_METHODS, phoneMayCall } = require('../dist-electron/engine/phoneAccess');
  const fs = require('fs');
  const path = require('path');
  const preload = fs.readFileSync(path.join(__dirname, '../electron/preload.ts'), 'utf-8');
  const methods = [...preload.matchAll(/^\s+([a-zA-Z]+): \(/gm)].map((m) => m[1]);
  assert.ok(methods.length > 80);
  const unplaced = methods.filter((m) => !PHONE_METHODS.has(m) && !MAC_ONLY_METHODS.has(m));
  assert.deepEqual(unplaced, [], 'new bridge methods must be added to PHONE_METHODS or MAC_ONLY_METHODS');
  for (const m of PHONE_METHODS) assert.ok(!MAC_ONLY_METHODS.has(m), m);
  for (const m of ['callMcpTool', 'runAutomation', 'invokeExtension', 'updateRemote', 'updatePrivacy', 'addMcpServer', 'updateBrain', 'someNewMethod']) assert.equal(phoneMayCall(m), false, m);
  for (const m of ['getState', 'sendMessage', 'resolveAction', 'sttTranscribe']) assert.equal(phoneMayCall(m), true, m);
});

test('brain wiki: the compact entity answer (one line each) is read too', () => {
  const { parseEntities } = require('../dist-electron/engine/wikiEntities');
  const ents = parseEntities('name | kind | aliases | about\n- PantryPal | product | Pantry Pal; pantry | family home app\n2. Maccabi Haifa | organization |  | Israeli football club\nnot a line\n| | |');
  assert.deepEqual(ents.map((e) => [e.name, e.kind, e.aliases, e.about]), [
    ['PantryPal', 'product', ['Pantry Pal', 'pantry'], 'family home app'],
    ['Maccabi Haifa', 'organization', [], 'Israeli football club'],
  ]);
});

test('brain wiki: kinds the model invents are mapped, and projects get no second page', () => {
  const { parseEntities, withoutOwnPages } = require('../dist-electron/engine/wikiEntities');
  const ents = parseEntities('Real Madrid | team | | club\nRamat Yishai | city | |\nrift-arena | product | |');
  assert.deepEqual(ents.map((e) => e.kind), ['organization', 'place', 'product']);
  assert.deepEqual(withoutOwnPages(ents, ['Project: rift-arena']).map((e) => e.name), ['Real Madrid', 'Ramat Yishai']);
});

test('brain wiki: a project is matched by its product name too', () => {
  const { withoutOwnPages, leadingName } = require('../dist-electron/engine/wikiEntities');
  assert.equal(leadingName('Simora is a software project that simulates residents'), 'Simora');
  assert.equal(leadingName('Violet Dial is a custom watch face'), 'Violet Dial');
  assert.equal(leadingName('Builds most projects with TypeScript'), null);
  const ents = [{ name: 'Rift Arena', kind: 'product', aliases: [] }, { name: 'Simora', kind: 'product', aliases: [] }, { name: 'Real Madrid', kind: 'organization', aliases: [] }];
  assert.deepEqual(withoutOwnPages(ents, ['Project: rift-arena', 'Simora']).map((e) => e.name), ['Real Madrid']);
});

test('apple apps: repeating calendar events are expanded into the window, and inputs cannot break the scripts', () => {
  const { expandRecurring, dayWindow, parseScriptJson, appleErrorMessage, notesSearchScript, contactsScript, formatEvents } = require('../dist-electron/engine/appleData');
  const at = (s) => new Date(s);
  const from = at('2026-12-07T00:00:00'); // a Monday
  const to = at('2026-12-14T00:00:00');
  const ev = (o) => ({ calendar: 'Home', allDay: false, ...o });
  const out = expandRecurring([
    ev({ title: 'Gym', start: '2026-11-02T07:00:00', end: '2026-11-02T08:00:00', recurrence: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE' }),
    ev({ title: 'Standup', start: '2026-12-01T09:00:00', end: '2026-12-01T09:15:00', recurrence: 'FREQ=DAILY;COUNT=8' }),
    ev({ title: 'Rent', start: '2026-01-10T10:00:00', end: '2026-01-10T10:30:00', recurrence: 'FREQ=MONTHLY' }),
    ev({ title: 'Old weekly', start: '2026-01-05T10:00:00', end: '2026-01-05T11:00:00', recurrence: 'FREQ=WEEKLY;UNTIL=20260301T000000Z' }),
    ev({ title: 'Dentist', start: '2026-12-08T15:00:00', end: '2026-12-08T16:00:00' }),
    ev({ title: 'Skipped gym', start: '2026-11-02T07:00:00', end: '2026-11-02T08:00:00', recurrence: 'FREQ=WEEKLY', excluded: [new Date('2026-12-07T07:00:00').toISOString()] }),
  ], from, to);
  const titles = out.map((e) => `${e.title}@${new Date(e.start).getDate()}`);
  assert.deepEqual(titles.filter((t) => t.startsWith('Gym')), ['Gym@7', 'Gym@9']);
  assert.deepEqual(titles.filter((t) => t.startsWith('Standup')), ['Standup@7', 'Standup@8']); // 8 days from Dec 1: up to Dec 8
  assert.deepEqual(titles.filter((t) => t.startsWith('Rent')), ['Rent@10']);
  assert.ok(!titles.some((t) => t.startsWith('Old weekly')));
  assert.ok(titles.includes('Dentist@8'));
  assert.ok(!titles.some((t) => t.startsWith('Skipped gym')));
  assert.equal(new Date(out.find((e) => e.title === 'Gym').start).getHours(), 7);
  assert.match(formatEvents(out.slice(0, 1)), /07:00–08:00 · Gym \(Home\)/);
  const w = dayWindow({ day: 'tomorrow' }, at('2026-12-06T15:00:00'));
  assert.equal(w.from.getDate(), 7);
  assert.equal(dayWindow({ days: 3 }, at('2026-12-06T15:00:00')).label, 'the next 3 days');
  assert.deepEqual(parseScriptJson('oops'), []);
  assert.match(appleErrorMessage('Calendar', new Error('execution error: Not authorized to send Apple events to Calendar. (-1743)')), /Privacy & Security → Automation/);
  // A quote in the input stays inside the string literal
  assert.ok(notesSearchScript('a"); evil("', 5).includes('const q = "a\\"); evil(\\"";'));
  assert.ok(contactsScript("O'Brien", 5).includes('"O\'Brien"'));
});

test('plugins: a plugin shows only when it is on and its source is connected', () => {
  const { BUILTIN_PLUGINS, manifestProblem, pluginAvailable, pluginHiddenViews, pluginHiddenWidgets, pluginStatuses, PLUGIN_API_VERSION } = require('../dist-electron/engine/plugins');
  const { PHONE_METHODS } = require('../dist-electron/engine/phoneAccess');
  for (const m of BUILTIN_PLUGINS) {
    assert.equal(manifestProblem(m), null, m.id);
    for (const method of m.phoneMethods || []) assert.ok(PHONE_METHODS.has(method), `${m.id}: ${method} is not on the phone allowlist`);
  }
  const needs = BUILTIN_PLUGINS.find((m) => m.id === 'needs-you');
  // Added but nothing connected: hidden, nothing turned off
  const { BECAME_APPS: added } = require('../dist-electron/engine/plugins');
  const bare = { connectorEnabled: {}, privacy: {}, pluginsAdded: added };
  // Chat files is Inbox → Files now: one screen
  assert.deepEqual(pluginHiddenViews(bare).sort(), ['needs']);
  assert.deepEqual(pluginHiddenWidgets(bare).sort(), ['inbox']);
  assert.ok(pluginStatuses(bare).filter((p) => p.id === 'needs-you').every((p) => p.enabled && !p.available && /Shows when/.test(p.note)));
  // Telegram alone is enough for Needs you
  assert.ok(pluginAvailable({ privacy: { telegramEnabled: true } }, needs));
  const connected = { connectorEnabled: {}, privacy: { whatsappEnabled: true }, pluginsAdded: added };
  assert.deepEqual(pluginHiddenViews(connected), []);
  assert.deepEqual(pluginHiddenWidgets(connected), []);
  // Turned off: hidden even though connected
  const off = { ...connected, plugins: { 'needs-you': false } };
  assert.deepEqual(pluginHiddenViews(off).sort(), ['needs']);
  assert.match(pluginStatuses(off).find((p) => p.id === 'needs-you').note, /Nothing is deleted/);
  // Manifests from a newer core, a too-old one, or with a bad id are refused with a reason
  assert.match(manifestProblem({ ...needs, apiVersion: PLUGIN_API_VERSION + 1 }), /Needs plugin API/);
  assert.match(manifestProblem({ ...needs, apiVersion: PLUGIN_API_VERSION - 2 }), /no longer supports/);
  assert.match(manifestProblem({ ...needs, id: 'Bad Id' }), /lowercase/);
});

test('plugins step 2: actions and Discover topics come and go with their plugin', () => {
  const { pluginBlockingAction, pluginDiscoverTopics, pluginStatuses } = require('../dist-electron/engine/plugins');
  const { discoverTopics } = require('../dist-electron/engine/discoverTopics');
  const on = { connectorEnabled: { mac_system: true }, privacy: {}, pluginsAdded: ['mac-apps'] };
  assert.equal(pluginBlockingAction(on, 'mac_system', 'calendar_events'), null);
  assert.equal(pluginBlockingAction(on, 'mac_system', 'open_app'), null, 'actions no plugin owns are never blocked');
  assert.equal(pluginBlockingAction({ ...on, plugins: { 'mac-apps': false } }, 'mac_system', 'read_mail').id, 'mac-apps');
  // Packs are off until you turn one on, so Discover is unchanged
  assert.deepEqual(pluginDiscoverTopics(on), []);
  const profile = { interests: 'Cooking', teams: [] };
  const labels = (packs) => discoverTopics(profile, [], packs).map((t) => t.label);
  assert.deepEqual(labels([]), ['Cooking']);
  const { PLUGIN_CATALOG } = require('../dist-electron/engine/pluginCatalog');
  const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
  const hnPlugin = parseUserPlugin(PLUGIN_CATALOG.find((e) => e.manifest.id === 'hacker-news').manifest, 'f').plugin;
  const withHn = pluginDiscoverTopics({ ...on, plugins: { 'hacker-news': true } }, [hnPlugin]);
  assert.ok(labels(withHn).includes('Startups') && labels(withHn).includes('Cooking'));
  // A pack's own topic, and a topic you already typed isn't doubled
  assert.deepEqual(labels(['Cooking', { label: 'Gardening', query: 'gardening tips' }]), ['Cooking', 'Gardening']);
  assert.match(pluginStatuses({ ...on, plugins: { 'hacker-news': true } }, [hnPlugin])[0].note, /2 Discover topics/);
  // Topic packs left the store (following a topic is part of Discover); none of their ids is offered
  const { RETIRED_TOPIC_PACKS } = require('../dist-electron/engine/pluginCatalog');
  for (const pack of RETIRED_TOPIC_PACKS) assert.ok(!PLUGIN_CATALOG.some((e) => e.manifest.id === pack.id), pack.id);
});

test('plugins that come with Hollo can be removed (back to the store); your own can have a screen', () => {
  const { BUILTIN_PLUGINS, pluginStatuses, pluginHiddenViews, removedBuiltins } = require('../dist-electron/engine/plugins');
  const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
  const { reviewPlugin } = require('../dist-electron/engine/pluginWizard');
  const { BECAME_APPS } = require('../dist-electron/engine/plugins');
  const st = { connectorEnabled: {}, privacy: { whatsappEnabled: true }, pluginsAdded: BECAME_APPS, pluginsRemoved: ['projects'] };
  assert.ok(!pluginStatuses(st).some((p) => p.id === 'projects'));
  // Chat files is part of Inbox now: nothing else waits in the store
  assert.deepEqual(removedBuiltins(st).map((m) => m.id), ['projects']);
  assert.ok(pluginHiddenViews(st).includes('projects'));
  const shot = parseUserPlugin({ apiVersion: 1, id: 'league', name: 'League', screen: { label: 'League' }, http: { baseUrl: 'https://x.test', actions: [{ name: 'table', method: 'GET', path: '/t' }] } }, 'f').plugin;
  assert.deepEqual(shot.screen, { label: 'League', file: 'screen.html' });
  assert.deepEqual(shot.nav, [{ view: 'plugin:league', label: 'League' }]);
  assert.equal(pluginStatuses({ plugins: { league: true } }, [shot])[0].screenView, 'plugin:league');
  assert.ok(reviewPlugin(shot).adds.some((a) => /screen of its own/.test(a)));
  // A screen alone is enough; a page outside the plugin's folder is refused
  assert.ok(parseUserPlugin({ apiVersion: 1, id: 'notes', name: 'Notes', screen: { label: 'Notes' } }, 'f').plugin);
  assert.match(parseUserPlugin({ apiVersion: 1, id: 'bad', name: 'Bad', screen: { file: '../x.html' } }, 'f').error, /\.html file next to plugin\.json/);
});

test('a lean start: the apps wait until you add them, and whoever had them keeps them', () => {
  const { BUILTIN_PLUGINS, BECAME_APPS, keptApps, pluginStatuses, removedBuiltins, pluginHiddenViews, pluginBlockingAction } = require('../dist-electron/engine/plugins');
  const fresh = { connectorEnabled: {}, privacy: {} };
  // New install: every built-in app is in the store, none on screen, none in chat
  assert.deepEqual(pluginStatuses(fresh), []);
  assert.deepEqual(removedBuiltins(fresh).map((m) => m.id), BUILTIN_PLUGINS.map((m) => m.id));
  for (const view of ['needs', 'projects', 'meetings', 'discover', 'computer']) assert.ok(pluginHiddenViews(fresh).includes(view), view);
  assert.equal(pluginBlockingAction(fresh, 'sports', 'league_results').id, 'sports');
  // Someone who updates keeps them all, except what they had removed
  assert.deepEqual(keptApps({}), BECAME_APPS);
  const kept = keptApps({ pluginsRemoved: ['projects'], pluginsAdded: ['x'] });
  assert.ok(kept.includes('x') && kept.includes('discover') && !kept.includes('projects'));
});

test('plugin icons and the Personal tag', () => {
  const { BUILTIN_PLUGINS, pluginIcon, pluginStatuses } = require('../dist-electron/engine/plugins');
  const { PLUGIN_ICON_NAMES } = require('../dist-electron/engine/pluginIcons');
  const { PLUGIN_CATALOG } = require('../dist-electron/engine/pluginCatalog');
  const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
  // Every built-in and store plugin has an icon of its own, and they differ
  const icons = [...BUILTIN_PLUGINS.map((m) => m.icon), ...PLUGIN_CATALOG.map((e) => e.manifest.icon)];
  assert.ok(icons.every((i) => PLUGIN_ICON_NAMES.includes(i)), icons.join());
  assert.equal(new Set(icons).size, icons.length);
  // The one you pick wins; a name Hollo doesn't know is ignored
  const needs = BUILTIN_PLUGINS.find((m) => m.id === 'needs-you');
  assert.equal(pluginIcon({}, needs), 'inbox');
  assert.equal(pluginIcon({ pluginIcons: { 'needs-you': 'heart' } }, needs), 'heart');
  assert.equal(pluginIcon({ pluginIcons: { 'needs-you': 'nope' } }, needs), 'inbox');
  // A manifest's icon is kept; an unknown one is left out (puzzle piece) and said so
  const mine = parseUserPlugin({ apiVersion: 1, id: 'garden', name: 'Garden', icon: 'leaf', discoverTopics: ['Gardening'] }, 'f').plugin;
  assert.equal(mine.icon, 'leaf');
  const odd = parseUserPlugin({ apiVersion: 1, id: 'garden', name: 'Garden', icon: 'tractor', discoverTopics: ['Gardening'] }, 'f').plugin;
  assert.equal(odd.icon, undefined);
  assert.ok(odd.ignored.some((x) => /icon/.test(x)));
  // Personal: one you made or added from a file; a store plugin and a built-in are not
  const store = parseUserPlugin(PLUGIN_CATALOG.find((e) => e.manifest.id === 'wikipedia').manifest, 'f').plugin;
  const st = pluginStatuses({ pluginsAdded: ['needs-you'] }, [...BUILTIN_PLUGINS, mine, store, { ...needs, id: 'family-hub', source: 'personal' }]);
  const by = (id) => st.find((p) => p.id === id);
  assert.equal(by('garden').personal, true);
  assert.equal(by('family-hub').personal, true);
  assert.equal(by('wikipedia').personal, false);
  assert.equal(by('needs-you').personal, false);
  assert.equal(by('wikipedia').icon, 'book');
});

test('plugins you add: checked manifests, off by default, one site only', () => {
  const { parseUserPlugin, pluginActionUrl } = require('../dist-electron/engine/userPluginManifest');
  const { pluginBlockingAction, pluginDiscoverTopics, BUILTIN_PLUGINS } = require('../dist-electron/engine/plugins');
  const example = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../docs/examples/plugins/hacker-news/plugin.json'), 'utf-8'));
  const ok = parseUserPlugin(example, 'x/plugin.json');
  assert.ok(ok.plugin, ok.error);
  const p = ok.plugin;
  assert.equal(p.defaultEnabled, false);
  assert.deepEqual(p.connectors, ['local-hacker-news']);
  const all = [...BUILTIN_PLUGINS, p];
  // Off until you turn it on: its actions are refused and it adds no topics
  assert.equal(pluginBlockingAction({}, 'local-hacker-news', 'search', all).id, 'hacker-news');
  assert.deepEqual(pluginDiscoverTopics({ connectorEnabled: {} }, all), []);
  const on = { plugins: { 'hacker-news': true }, connectorEnabled: {} };
  assert.equal(pluginBlockingAction(on, 'local-hacker-news', 'search', all), null);
  assert.equal(pluginDiscoverTopics(on, all).length, 2);
  // GET params go in the query; the address stays on the plugin's site
  const search = p.http.actions[0];
  assert.equal(pluginActionUrl(p.http, search, 'https://evil.example', { query: 'local llm' }), 'https://hn.algolia.com/api/v1/search?query=local+llm');
  const bad = (m) => parseUserPlugin({ apiVersion: 1, id: 'x-plugin', name: 'X', ...m }, 'f').error;
  assert.match(bad({}), /adds nothing/);
  assert.match(bad({ http: { baseUrl: 'https://a.example', actions: [{ name: 'go', path: 'https://b.example/x' }] } }), /path on the plugin/);
  assert.match(bad({ http: { baseUrl: 'https://a.example', actions: [{ name: 'go', path: '/../x' }] } }), /path on the plugin/);
  assert.match(bad({ http: { baseUrl: 'https://a.example', headers: { Authorization: 'Bearer s' }, actions: [{ name: 'go' }] } }), /secret/);
  assert.match(bad({ connectors: ['mac_system'], discoverTopics: ['AI'] }), /only use its own/);
  assert.match(bad({ apiVersion: 9, discoverTopics: ['AI'] }), /Needs plugin API/);
  assert.match(parseUserPlugin({ apiVersion: 1, id: 'needs-you', name: 'N', discoverTopics: ['AI'] }, 'f').error, /built-in/);
  // Screens and phone methods are left out, and said so
  assert.ok(parseUserPlugin({ apiVersion: 1, id: 'x-plugin', name: 'X', discoverTopics: ['AI'], nav: [], phoneMethods: ['sendMessage'] }, 'f').plugin.ignored.length === 2);
  // The older connector-only format still loads, under the same connector id as before
  const legacy = parseUserPlugin({ id: 'my-tool', name: 'My tool', baseUrl: 'http://localhost:9000', actions: [{ name: 'run', description: 'Run', method: 'POST', path: '/run' }] }, 'f').plugin;
  assert.deepEqual(legacy.connectors, ['local-my-tool']);
  assert.equal(pluginActionUrl(legacy.http, legacy.http.actions[0], undefined), 'http://localhost:9000/run');
});

test('Add plugin wizard: the answer is read, checked and reviewed before anything is installed', () => {
  const { extractManifest, reviewPlugin, PLUGIN_WIZARD_SYSTEM } = require('../dist-electron/engine/pluginWizard');
  const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
  assert.match(PLUGIN_WIZARD_SYSTEM, /Never put keys/);
  const answer = 'Sure! Here it is:\n```json\n{"apiVersion":1,"id":"premier-league","name":"Premier League","description":"PL news","version":"1.0.0","discoverTopics":[{"label":"Premier League","query":"Premier League results","terms":["premier league","{braces}"]}]}\n```\nEnjoy.';
  const m = extractManifest(answer);
  assert.equal(m.id, 'premier-league');
  assert.equal(extractManifest('no json here'), null);
  assert.equal(extractManifest('{"broken": '), null);
  const topicsOnly = reviewPlugin(parseUserPlugin(m, '').plugin);
  assert.match(topicsOnly.adds[0], /Discover topics: Premier League/);
  assert.ok(topicsOnly.access.some((l) => /Calls nothing/.test(l)));
  assert.ok(topicsOnly.access.some((l) => /turned off/.test(l)));
  const withHttp = reviewPlugin(parseUserPlugin(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../docs/examples/plugins/hacker-news/plugin.json'), 'utf-8')), '').plugin);
  assert.ok(withHttp.access.some((l) => /hn\.algolia\.com only/.test(l) && /GET \/search/.test(l)));
  assert.ok(withHttp.access.some((l) => /waits for your OK/.test(l)));
});

test('plugin catalog: every ready-made plugin loads, starts off, and stays on its site', () => {
  const { PLUGIN_CATALOG } = require('../dist-electron/engine/pluginCatalog');
  const { parseUserPlugin, pluginActionUrl } = require('../dist-electron/engine/userPluginManifest');
  const { BUILTIN_PLUGINS, pluginStatuses } = require('../dist-electron/engine/plugins');
  const ids = new Set();
  for (const e of PLUGIN_CATALOG) {
    const r = parseUserPlugin(e.manifest, 'f');
    assert.ok(r.plugin, `${e.manifest.id}: ${r.error}`);
    assert.equal(r.plugin.defaultEnabled, false);
    assert.ok(!ids.has(r.plugin.id) && !BUILTIN_PLUGINS.some((b) => b.id === r.plugin.id), `duplicate id ${r.plugin.id}`);
    ids.add(r.plugin.id);
    for (const a of r.plugin.http?.actions || []) {
      const url = pluginActionUrl(r.plugin.http, a, undefined, { q: 'x' });
      assert.equal(new URL(url).origin, new URL(r.plugin.http.baseUrl).origin);
    }
  }
  // The query in a path stays, and GET parameters are added to it
  const wiki = parseUserPlugin(PLUGIN_CATALOG.find((e) => e.manifest.id === 'wikipedia').manifest, 'f').plugin;
  assert.match(pluginActionUrl(wiki.http, wiki.http.actions[0], undefined, { srsearch: 'Haifa' }), /list=search.*srsearch=Haifa/);
  // Status chip text names the source a built-in plugin waits for
  assert.equal(pluginStatuses({ connectorEnabled: {}, privacy: {}, pluginsAdded: ['needs-you'] }).find((p) => p.id === 'needs-you').waitingShort, 'WhatsApp or Telegram');
  const hn = pluginStatuses({}, [parseUserPlugin(PLUGIN_CATALOG.find((e) => e.manifest.id === 'hacker-news').manifest, '~/.hollo/plugins/hacker-news/plugin.json').plugin])[0];
  assert.equal(hn.site, 'hn.algolia.com');
  assert.deepEqual(hn.actions, ['search (GET /search)', 'front_page (GET /search)']);
  assert.equal(hn.source, 'user');
});

test('the assistant answers to its own name, its spellings and Hollo', () => {
  const { assistantNames, isAssistantName, hebrewNameOf, registerAssistantAliases } = require('../dist-electron/engine/assistantNames');
  assert.deepEqual(assistantNames('Nova'), ['nova', 'hollo', 'הולו']);
  assert.ok(isAssistantName('Hollo', 'Nova'));
  assert.ok(!isAssistantName('Orion', 'Nova'));
  registerAssistantAliases({ nova: ['נובה'] });
  assert.ok(isAssistantName('נובה', 'Nova'));
  assert.ok(!isAssistantName('נובה', 'Hollo'));
  assert.equal(hebrewNameOf('Nova'), 'נובה');
  assert.equal(hebrewNameOf('Hollo'), 'הולו');
  const { buildSearchQuery } = require('../dist-electron/connectors/builtin/webSearch');
  assert.ok(!/nova/i.test(buildSearchQuery('Nova, weather in Paris', 'Nova')));
});

test('plugins: "suggest in chat" is on by default, off when you say so, and never for an inactive plugin', () => {
  const { BUILTIN_PLUGINS, pluginSuggests, pluginStatuses } = require('../dist-electron/engine/plugins');
  const needs = BUILTIN_PLUGINS.find((p) => p.id === 'needs-you');
  const on = { privacy: { whatsappEnabled: true }, pluginsAdded: ['needs-you'] };
  assert.equal(pluginSuggests(on, needs), true);
  assert.equal(pluginSuggests({ ...on, pluginSuggestions: { 'needs-you': false } }, needs), false);
  assert.equal(pluginSuggests({ ...on, plugins: { 'needs-you': false } }, needs), false);
  assert.equal(pluginSuggests({}, needs), false, 'waiting for WhatsApp/Telegram: nothing to suggest');
  const projects = BUILTIN_PLUGINS.find((p) => p.id === 'projects');
  assert.equal(pluginSuggests({}, projects), false, 'a plugin that suggests nothing has no switch');
  const st = pluginStatuses({ ...on, pluginSuggestions: { 'needs-you': false } }).find((p) => p.id === 'needs-you');
  assert.equal(st.suggestOn, false);
  assert.ok(st.suggests);
});

test('"best local model" routes are skipped when the runner has no chat model', () => {
  const best = { id: 'ollama:local', modelName: 'local-model', provider: 'ollama', tier: 'local', enabled: true };
  const s = state('auto', [best, haiku]);
  s.routingRules = [{ category: 'quick_chat', primaryModelId: best.id, fallbackModelIds: [haiku.id], allowCloud: true }];
  const health = (names) => ({ ollama: { provider: 'ollama', status: 'online', discoveredModels: names }, claude: { provider: 'claude', status: 'online' } });
  assert.equal(planRoute('hi there', s, health(['gemma3:12b'])).selectedModel?.id, best.id);
  assert.equal(planRoute('hi there', s, health(['nomic-embed-text:latest'])).selectedModel?.id, haiku.id);
});

test('a lead-in like "let me check…" is never the whole answer after a tool ran', () => {
  const { looksLikePreamble, needsToolFollowup } = require('../dist-electron/engine/toolLoop');
  // Seen on the Mac with claude:haiku: the reply stopped after this line though the calendar returned 3 events
  assert.equal(looksLikePreamble('בוא אבדוק מה יש לך היום…'), true);
  assert.equal(looksLikePreamble('רגע, אני בודק'), true);
  assert.equal(looksLikePreamble('Let me check your calendar.'), true);
  assert.equal(looksLikePreamble('Here is your day:'), true);
  assert.equal(looksLikePreamble(''), true);
  assert.equal(looksLikePreamble('היום יש לך שלושה אירועים: חנוכה בבית הספר ב-10:00, אסיפת הורים ב-18:00 ומשחק כדורסל ב-20:00.'), false);
  assert.equal(looksLikePreamble('You have 3 events today: dentist at 10, school meeting at 6 pm and the game at 8.'), false);

  const read = /^(get|list|read)/i;
  const events = [{ connectorId: 'family-calendar', action: 'get_events', status: 'ok', summary: '3 events', data: [1, 2, 3] }];
  // The extension's data was already in the prompt: a real answer can stand, a lead-in cannot
  const inPrompt = { readAction: read, dataAlreadyInPrompt: () => true };
  assert.equal(needsToolFollowup(events, 'בוא אבדוק מה יש לך היום…', inPrompt), true);
  assert.equal(needsToolFollowup(events, 'היום יש לך שלושה אירועים: חנוכה בבית הספר ב-10:00, אסיפת הורים ב-18:00 ומשחק ב-20:00.', inPrompt), false);
  // Its data was not in the prompt this turn (the classifier did not suggest it): the model must see it
  assert.equal(needsToolFollowup(events, 'היום יש לך שלושה אירועים, הנה הם בקצרה ובסדר לפי השעות שלהם במהלך היום.', { readAction: read, dataAlreadyInPrompt: () => false }), true);
  assert.equal(needsToolFollowup([{ connectorId: 'web_search', action: 'search', status: 'ok', summary: 'x' }], 'Done, here is what I found about the topic you asked about earlier today.', { readAction: /^nothing$/, alwaysFollow: (r) => r.connectorId === 'web_search' }), true);
  assert.equal(needsToolFollowup([{ connectorId: 'mac_system', action: 'set_timer', status: 'ok', summary: 'Timer set' }], 'קבעתי טיימר ל-10 דקות לפסטה, אודיע לך כשהוא נגמר.', { readAction: read }), false);
});

test('exchange rates are priced in the currency of where you are', () => {
  const { homeRates } = require('../dist-electron/engine/newsLocale');
  assert.deepEqual(homeRates('IL'), { currency: 'ILS', symbol: '₪', from: ['USD', 'EUR'] });
  assert.deepEqual(homeRates('US'), { currency: 'USD', symbol: '$', from: ['EUR', 'GBP'] });
  assert.deepEqual(homeRates('DE'), { currency: 'EUR', symbol: '€', from: ['USD', 'GBP'] });
  assert.equal(homeRates('RU').currency, 'USD');
});

test('problem reports carry the version and error, without personal details', () => {
  const { problemReportUrl } = require('../dist-electron/engine/reportProblem.js');
  const url = problemReportUrl({
    version: '9.9.9',
    system: 'MacIntel',
    error: 'TypeError at /Users/dana/Library/x.js C:\\Users\\Dana\\x.js mail dana@example.com key sk-abcdefghijklmnop call +972 50 123 4567',
  });
  const body = decodeURIComponent(url.split('?body=')[1]);
  assert.match(body, /Hollo 9\.9\.9 · MacIntel/);
  assert.match(body, /TypeError/);
  assert.doesNotMatch(body, /dana|abcdefghijklmnop|123 4567/i);
});

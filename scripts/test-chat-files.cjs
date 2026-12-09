const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const cf = require('../dist-electron/engine/chatFiles');
const plugins = require('../dist-electron/engine/plugins');

const base = { source: 'whatsapp', chatId: 'c1', chatName: 'Family', msgId: 1, at: Date.parse('2026-12-08T09:05:00'), sender: 'Maya', kind: 'photo', size: 1000 };

test('settings: safe defaults, bad values ignored', () => {
  const d = cf.readConfig(undefined);
  assert.deepEqual(d.kinds, ['photo', 'document']);
  assert.equal(d.autoScan, true);
  assert.equal(d.everyHours, 3);
  assert.equal(d.channels, false);
  assert.equal(d.autoKeepDocuments, false);
  const c = cf.readConfig({ kinds: ['video', 'evil'], everyHours: 500, folder: '  /x  ', autoScan: false });
  assert.deepEqual(c.kinds, ['video']);
  assert.equal(c.everyHours, 48);
  assert.equal(c.folder, '/x');
  assert.equal(c.autoScan, false);
  assert.deepEqual(cf.readConfig({ kinds: [] }).kinds, ['photo', 'document']);
});

test('merge: new items wait; decided ones stay decided; a later download is picked up', () => {
  let st = cf.emptyChatFiles();
  let r = cf.mergeFound(st, [base, { ...base, msgId: 2, kind: 'document', name: 'a.pdf' }]);
  assert.equal(r.added.length, 2);
  assert.equal(cf.pending(r.state).length, 2);
  st = { ...r.state, items: r.state.items.map((i) => (i.msgId === 1 ? { ...i, status: 'skipped', decidedAt: Date.now() } : i)) };
  r = cf.mergeFound(st, [base, { ...base, msgId: 2, kind: 'document', name: 'a.pdf', localFile: '/wa/a.pdf' }]);
  assert.equal(r.added.length, 0, 'nothing is asked twice');
  assert.equal(r.state.items.find((i) => i.msgId === 1).status, 'skipped');
  assert.equal(r.state.items.find((i) => i.msgId === 2).localFile, '/wa/a.pdf');
});

test('merge: decided items are forgotten after a while, waiting ones never', () => {
  const now = Date.now();
  const old = now - 60 * 86400000;
  const st = { cursors: {}, items: [
    { ...base, key: 'k1', status: 'kept', at: old, decidedAt: old },
    { ...base, key: 'k2', msgId: 2, status: 'new', at: old },
  ] };
  const r = cf.mergeFound(st, [], now);
  assert.deepEqual(r.state.items.map((i) => i.key), ['k2']);
});

test('where a kept file goes: app / chat / date sender - name, safe on Windows', () => {
  const p = cf.savePathFor({ ...base, key: 'k', status: 'new', kind: 'document', name: 'Contract: final?.PDF', chatName: 'Tom/Landlord' }, '/home/u/Hollo Chat Files', undefined, path.posix);
  assert.equal(p, '/home/u/Hollo Chat Files/WhatsApp/Tom Landlord/2026-12-08 Maya - Contract final.pdf');
  const photo = cf.savePathFor({ ...base, key: 'k', status: 'new', source: 'telegram', mime: 'image/png' }, '/b', undefined, path.posix);
  assert.equal(photo, '/b/Telegram/Family/2026-12-08 Maya - Photo 09.05.png');
  const wa = cf.savePathFor({ ...base, key: 'k', status: 'new' }, '/b', 'heic', path.posix);
  assert.ok(wa.endsWith('.heic'));
  assert.equal(cf.safeName('  ..con<>:"|?* '), 'con');
  assert.equal(cf.safeName(''), 'file');
});

test('a name already taken gets (2), (3)…', () => {
  const taken = new Set(['/a/x.pdf', '/a/x (2).pdf']);
  assert.equal(cf.freeName('/a/x.pdf', (p) => taken.has(p)), '/a/x (3).pdf');
  assert.equal(cf.freeName('/a/y.pdf', (p) => taken.has(p)), '/a/y.pdf');
});

test('WhatsApp files only on the phone wait; Telegram can always be downloaded', () => {
  assert.equal(cf.keepable({ ...base, key: 'k', status: 'new' }), false);
  assert.equal(cf.keepable({ ...base, key: 'k', status: 'new', localFile: '/f.jpg' }), true);
  assert.equal(cf.keepable({ ...base, key: 'k', status: 'new', source: 'telegram' }), true);
});

test('when to look again', () => {
  const now = Date.now();
  assert.equal(cf.shouldScan(undefined, 3, now), true);
  assert.equal(cf.shouldScan(now - 2 * 3600000, 3, now), false);
  assert.equal(cf.shouldScan(now - 3 * 3600000, 3, now), true);
});

test('summary and model lines', () => {
  const items = [
    { ...base, key: 'a', status: 'new' },
    { ...base, key: 'b', status: 'new', msgId: 2 },
    { ...base, key: 'c', status: 'new', kind: 'document', name: 'x.pdf', chatName: 'Dana', source: 'telegram' },
  ];
  assert.equal(cf.summaryText(items), '2 photos and 1 document from Family, Dana');
  const lines = cf.itemsForModel(items);
  assert.match(lines, /key c: document "x\.pdf" from Maya in Dana \(telegram\)/);
  assert.match(lines, /only on the phone so far/);
});

test('the plugin comes with Hollo but waits in the store until you add it', () => {
  const m = plugins.BUILTIN_PLUGINS.find((p) => p.id === 'chat-files');
  assert.ok(m && m.inStore);
  const on = { privacy: { telegramEnabled: true }, hostPlatform: 'win32' };
  assert.equal(plugins.pluginRemoved(on, m), true);
  assert.equal(plugins.pluginActive(on, m), false);
  assert.ok(plugins.removedBuiltins(on).some((p) => p.id === 'chat-files'), 'offered in the store');
  assert.ok(!plugins.pluginStatuses(on).some((p) => p.id === 'chat-files'), 'not under Installed');
  assert.ok(plugins.pluginHiddenViews(on).includes('chatfiles'));
  assert.ok(plugins.pluginBlockingAction(on, 'chat_files', 'list'), 'its tools are off until added');
  const added = { ...on, pluginsAdded: ['chat-files'] };
  assert.equal(plugins.pluginActive(added, m), true);
  assert.equal(plugins.pluginBlockingAction(added, 'chat_files', 'list'), null);
  assert.ok(plugins.pluginStatuses(added).some((p) => p.id === 'chat-files'));
  // Added, then removed again: back in the store
  assert.equal(plugins.pluginRemoved({ ...added, pluginsRemoved: ['chat-files'] }, m), true);
  // Needs WhatsApp or Telegram
  assert.equal(plugins.pluginAvailable({ pluginsAdded: ['chat-files'], privacy: {} }, m), false);
  // Other plugins that come with Hollo are still installed by default
  assert.equal(plugins.pluginRemoved({}, plugins.BUILTIN_PLUGINS.find((p) => p.id === 'projects')), false);
});

test('asking about files from the chats goes to Chat files, on this computer', () => {
  const { classifyTask } = require('../dist-electron/engine/taskClassifier');
  for (const q of ['What files did I get on WhatsApp this week?', 'keep the photos Maya sent me', 'אילו מסמכים שלחו לי בוואטסאפ?', 'תשמור את הקובץ שדנה שלחה לי']) {
    const c = classifyTask(q);
    assert.ok(c.suggestedConnectors.includes('chat_files'), q);
    assert.ok(!c.suggestedConnectors.includes('web_search'), q);
  }
  assert.ok(!classifyTask('find my rental contract PDF').suggestedConnectors.includes('chat_files'));
});

test('"what files did I get on WhatsApp?" is answered from the list, in code', () => {
  const ask = cf.parseChatFilesAsk;
  assert.deepEqual(ask('What files did I get on WhatsApp?'), { source: 'whatsapp' });
  assert.deepEqual(ask('what files did I get on Telegram?'), { source: 'telegram' });
  assert.deepEqual(ask('Which photos did people send me this week?'), { kind: 'photo' });
  assert.deepEqual(ask('אילו מסמכים שלחו לי בוואטסאפ?'), { source: 'whatsapp', kind: 'document' });
  assert.deepEqual(ask('יש קבצים חדשים בטלגרם?'), { source: 'telegram' });
  assert.deepEqual(ask('מה התמונות שקיבלתי בוואטסאפ'), { source: 'whatsapp', kind: 'photo' });
  assert.equal(ask('find my rental contract PDF'), null, 'files on the computer are the Files tool');
  assert.equal(ask('send the photo to Dana on WhatsApp'), null);
  assert.equal(ask('what did Dana write on WhatsApp?'), null);
  const items = [
    { ...base, key: 'a', status: 'new' },
    { ...base, key: 'b', status: 'new', source: 'telegram', kind: 'document', name: 'x.pdf', chatName: 'Tom' },
  ];
  assert.deepEqual(cf.itemsForAsk(items, { source: 'telegram' }).map((i) => i.key), ['b']);
  assert.deepEqual(cf.itemsForAsk(items, { kind: 'photo' }).map((i) => i.key), ['a']);
  const block = cf.chatFilesContextBlock(cf.itemsForAsk(items, {}), {}, false);
  assert.match(block, /1 photo and 1 document/);
  assert.match(block, /By chat: Family \(1\), Tom \(1\)/);
  assert.match(block, /Do not keep or skip anything on your own/);
  assert.match(cf.chatFilesContextBlock([], { source: 'whatsapp' }, true), /nothing from WhatsApp is waiting/);
});

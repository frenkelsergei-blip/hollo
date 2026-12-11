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

test('Chat files is part of Inbox: one plugin, files off until you turn them on', () => {
  assert.ok(!plugins.BUILTIN_PLUGINS.some((p) => p.id === 'chat-files'), 'no separate plugin');
  const m = plugins.BUILTIN_PLUGINS.find((p) => p.id === 'needs-you');
  assert.equal(m.name, 'Inbox');
  assert.ok(m.connectors.includes('chat_files'));
  assert.ok(m.phoneMethods.includes('chatFiles'));
  const on = { privacy: { telegramEnabled: true }, hostPlatform: 'win32', pluginsAdded: ['needs-you'] };
  assert.equal(plugins.pluginActive(on, m), true);
  assert.equal(plugins.pluginBlockingAction(on, 'chat_files', 'list'), null);
  assert.ok(plugins.pluginBlockingAction({ ...on, pluginsRemoved: ['needs-you'] }, 'chat_files', 'list'), 'Inbox removed: its file tools are off too');
  assert.equal(cf.readConfig(undefined).on, false, 'files start off');
  assert.equal(cf.readConfig({ on: true }).on, true);
});

test('each chat: your choice wins; followed chats ask; others only important; never-read and channels off', () => {
  const cfg = cf.readConfig({ perChat: { a: 'auto', b: 'off', bad: 'evil' }, perChatKinds: { a: ['video', 'x'] } });
  assert.deepEqual(cfg.perChat, { a: 'auto', b: 'off' });
  assert.deepEqual(cfg.perChatKinds, { a: ['video'] });
  assert.equal(cf.filesModeFor(cfg, { id: 'a' }, false, false), 'auto');
  assert.equal(cf.filesModeFor(cfg, { id: 'a' }, true, true), 'off', 'a chat you turned Off is never read');
  assert.equal(cf.filesModeFor(cfg, { id: 'b' }, true, false), 'off');
  assert.equal(cf.filesModeFor(cfg, { id: 'c' }, true, false), 'ask');
  assert.equal(cf.filesModeFor(cfg, { id: 'c' }, false, false), 'important');
  assert.equal(cf.filesModeFor(cfg, { id: 'ch', isChannel: true }, true, false), 'off', 'channels only by your own choice');
  assert.equal(cf.filesModeFor(cf.readConfig({ others: 'off' }), { id: 'c' }, false, false), 'off');
  assert.deepEqual(cf.kindsFor(cfg, 'a'), ['video']);
  assert.deepEqual(cf.kindsFor(cfg, 'c'), ['photo', 'document']);
});

test('chats you don\'t follow: only what looks important, never ads; more as the level rises', () => {
  const doc = (name, caption) => ({ kind: 'document', name, caption, size: 1 });
  assert.match(cf.noticeWhy(doc('טופס חניה 2027.pdf'), 'important'), /טופס/);
  assert.match(cf.noticeWhy(doc('Boarding pass LY315.pdf'), 'important'), /boarding/i);
  assert.equal(cf.noticeWhy(doc('menu.pdf'), 'important'), null, 'a plain document needs Balanced');
  assert.ok(cf.noticeWhy(doc('menu.pdf'), 'balanced'));
  assert.equal(cf.noticeWhy(doc('Black Friday sale coupon.pdf'), 'lots'), null, 'ads never');
  assert.equal(cf.noticeWhy(doc('מבצע הנחה.pdf'), 'lots'), null);
  assert.equal(cf.noticeWhy({ kind: 'photo', caption: 'בוקר טוב' }, 'lots'), null, 'greetings never');
  assert.equal(cf.noticeWhy({ kind: 'photo', caption: 'the receipt' }, 'important'), null, 'photos need Balanced');
  assert.ok(cf.noticeWhy({ kind: 'photo', caption: 'the receipt' }, 'balanced'));
  assert.equal(cf.noticeWhy({ kind: 'photo' }, 'balanced'), null);
  assert.ok(cf.noticeWhy({ kind: 'photo' }, 'lots'));
  assert.equal(cf.noticeWhy(doc('Invoice.pdf'), 'off'), null, 'suggestions off: nothing');
});

test('sorting what was found: auto-save, ask, noticed, dropped', () => {
  const f = (chatId, kind, name) => ({ chatId, kind, name, size: 1 });
  const modes = { a: 'auto', k: 'ask', o: 'off', i: 'important' };
  const r = cf.sortFound(
    [f('a', 'photo'), f('a', 'video'), f('k', 'photo'), f('k', 'document', 'x.pdf'), f('o', 'document', 'Invoice.pdf'), f('i', 'document', 'Invoice.pdf'), f('i', 'photo')],
    (id) => modes[id], () => ['photo', 'document'], 'important',
  );
  assert.deepEqual(r.auto.map((x) => x.chatId), ['a'], 'videos weren\'t picked');
  assert.deepEqual(r.ask.map((x) => [x.chatId, Boolean(x.noticed)]), [['k', false], ['k', false], ['i', true]]);
  const docs = cf.sortFound([f('k', 'document', 'x.pdf'), f('k', 'photo')], () => 'ask', () => ['photo', 'document'], 'important', true);
  assert.equal(docs.auto.length, 1, 'documents without asking, in Ask me chats');
  assert.equal(docs.ask.length, 1);
});

test('one check for reading your chats: Allow, Ask (only when you start it), Never', () => {
  const ia = require('../dist-electron/engine/inboxAccess');
  assert.equal(ia.inboxMayRead(undefined, false).ok, true, 'Allow by default');
  const ask = { permissions: { 'messages.read': 'ask' } };
  assert.equal(ia.inboxMayRead(ask, false).ok, false, 'no background reads');
  assert.equal(ia.inboxMayRead(ask, true).ok, true, 'your own Look now');
  const never = { permissions: { 'messages.read': 'never' } };
  const r = ia.inboxMayRead(never, true);
  assert.equal(r.ok, false);
  assert.match(ia.inboxRefusalForPrompt(r), /Permissions → Read your messages/);
  assert.deepEqual([...ia.INBOX_PRIVATE_CONNECTORS], ['chat_files', 'whatsapp', 'whatsapp_self', 'messages']);
});

test('moving from the old Chat files plugin keeps what you had', () => {
  const { migrateChatFilesPlugin } = require('../dist-electron/engine/inboxAccess');
  assert.equal(migrateChatFilesPlugin({ pluginsAdded: [], pinnedTabs: ['needs'] }), null);
  const m = migrateChatFilesPlugin({ pluginsAdded: ['chat-files', 'x'], pluginsRemoved: ['needs-you'], pinnedTabs: ['dashboard', 'chatfiles', 'needs'], chatFilesConfig: { everyHours: 6 } });
  assert.deepEqual(m.pluginsAdded, ['x']);
  assert.deepEqual(m.pluginsRemoved, [], 'Inbox comes back: you were using its files');
  assert.deepEqual(m.pinnedTabs, ['dashboard', 'needs']);
  assert.deepEqual(m.chatFilesConfig, { everyHours: 6, on: true });
  const pinOnly = migrateChatFilesPlugin({ pinnedTabs: ['chatfiles'], chatFilesConfig: {} });
  assert.deepEqual(pinOnly.chatFilesConfig, {}, 'a pin alone does not turn files on');
});

test('asking about files from the chats goes to Inbox files, on this computer', () => {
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

test('dropUnwanted: only chats that want files keep what waits', () => {
  const mk = (chatId, extra = {}) => ({ ...base, chatId, msgId: Math.random(), key: `whatsapp:${chatId}:${Math.random()}`, status: 'new', ...extra });
  const st = { ...cf.emptyChatFiles(), items: [mk('ask'), mk('auto'), mk('off'), mk('quiet'), mk('quiet', { noticed: 'A form' }), mk('off', { status: 'kept' })] };
  const modes = { ask: 'ask', auto: 'auto', off: 'off', quiet: 'important' };
  const r = cf.dropUnwanted(st, (id) => modes[id], 5);
  assert.equal(r.dropped, 2);
  const by = (id) => r.state.items.filter((i) => i.chatId === id).map((i) => i.status);
  assert.deepEqual(by('ask'), ['new']);
  assert.deepEqual(by('auto'), ['new']);
  assert.deepEqual(by('off'), ['skipped', 'kept']);
  assert.deepEqual(by('quiet').sort(), ['new', 'skipped']);
  assert.equal(cf.dropUnwanted(r.state, (id) => modes[id]).dropped, 0);
});

test('noticeWhy and dropUnwanted reject AliExpress/coupon deal spam even when caption says הזמנה', () => {
  assert.equal(
    cf.noticeWhy({ kind: 'photo', size: 24_000, chatName: 'מלך הקופונים - קטלוג המותגים', caption: 'נעליים מחיר: $31.91 להזמנה לחצו' }, 'balanced'),
    null,
  );
  assert.equal(
    cf.noticeWhy({ kind: 'photo', size: 24_000, chatName: 'קנייה שווה - אליאקספרס אמזון', caption: 'הזמנה' }, 'balanced'),
    null,
  );
  const st = {
    ...cf.emptyChatFiles(),
    items: [
      { ...base, key: 'spam', chatId: 'c1', chatName: 'מלך הקופונים', caption: 'מחיר: $31.91 הזמנה', status: 'new', noticed: 'The caption says "הזמנה"' },
      { ...base, key: 'real', chatId: 'c2', chatName: 'Mom', name: 'flight-ticket.pdf', kind: 'document', status: 'new', noticed: 'A document that says "ticket"' },
    ],
  };
  const r = cf.dropUnwanted(st, () => 'important', 10);
  assert.equal(r.dropped, 1);
  assert.equal(r.state.items.find((i) => i.key === 'spam').status, 'skipped');
  assert.equal(r.state.items.find((i) => i.key === 'real').status, 'new');
});

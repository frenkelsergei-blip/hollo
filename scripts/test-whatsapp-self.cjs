const assert = require('node:assert/strict');
const { test, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-wa-test-'));
const temp = path.join(root, 'temp');
fs.mkdirSync(temp);
const DB = path.join(root, 'ChatStorage.sqlite');
process.env.ORION_WA_DB = DB; // read when private/whatsapp loads
const settings = { connectorConfigs: {}, conversations: [], privacy: { whatsappEnabled: true } };
const mock = (p, exports) => { require.cache[require.resolve(p)] = { exports }; };
mock('electron', { app: { getPath: () => temp, getName: () => 'Hollo', isPackaged: true } });
mock('../dist-electron/store', { getStore: () => ({ getState: () => settings, updateState: (fn) => fn(settings) }) });
mock('../dist-electron/engine/codingJobs', { onJobFinished: () => undefined });
mock('../dist-electron/engine/telegramChat', { jobReport: () => '', toPlainText: (s) => s });
const { normalizeNumber, findSelfChat, requestOf, approvalOf, poll, syncWhatsappSelf, whatsappSelfStatus } = require('../dist-electron/engine/whatsappSelf');

test('numbers: Israeli local form becomes international', () => {
  assert.equal(normalizeNumber('050-123 4567'), '972501234567');
  assert.equal(normalizeNumber('+972 50 123 4567'), '972501234567');
});

test('the self chat: by number, else the chat WhatsApp marks (You)', () => {
  const chats = [{ id: '972501111111@s.whatsapp.net', name: 'Dana' }, { id: '123@lid', name: 'Alex (You)' }, { id: 'x@g.us', name: 'Family', isGroup: true }];
  assert.equal(findSelfChat(chats, '050-1111111').name, 'Dana');
  assert.equal(findSelfChat(chats, '').id, '123@lid');
  assert.equal(findSelfChat(chats, '0529999999').id, '123@lid');
});

test('only messages that call Hollo are requests; its own answers never are', () => {
  const names = ['Orion', 'אוריון'];
  assert.equal(requestOf('אוריון, מה יש מחר ביומן?', names), 'מה יש מחר ביומן?');
  assert.equal(requestOf('היי אוריון תבנה לי X בפרויקט Y', names), 'תבנה לי X בפרויקט Y');
  assert.equal(requestOf('orion: weather?', names), 'weather?');
  assert.equal(requestOf('לקנות חלב', names), null);
  assert.equal(requestOf('אוריונה זה שם יפה', names), null);
  assert.equal(requestOf('🤖 אוריון: הנה התשובה', names), null);
});

test('yes / no for a waiting approval', () => {
  assert.equal(approvalOf('כן'), true);
  assert.equal(approvalOf('הולו, כן!'), true);
  assert.equal(approvalOf('no'), false);
  assert.equal(approvalOf('כן אבל קודם תבדוק'), null);
});

// ---------- Reading WhatsApp's files only when they changed ----------

const ME = '972500000001';
const APPLE = 978307200;
// Another connection keeps the database open, like WhatsApp: new messages stay in the -wal
const live = new DatabaseSync(DB);
live.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
  CREATE TABLE ZWACHATSESSION (Z_PK INTEGER PRIMARY KEY, ZCONTACTJID TEXT, ZPARTNERNAME TEXT);
  CREATE TABLE ZWAMESSAGE (Z_PK INTEGER PRIMARY KEY, ZCHATSESSION INTEGER, ZISFROMME INTEGER, ZMESSAGEDATE REAL, ZTEXT TEXT, ZMESSAGETYPE INTEGER);
  INSERT INTO ZWACHATSESSION VALUES (1, '${ME}@s.whatsapp.net', 'Me'), (2, '972500000002@s.whatsapp.net', 'Dana');
  INSERT INTO ZWAMESSAGE VALUES (1, 1, 1, 1000, 'old note', 0), (2, 2, 0, 1000, 'hi', 0);
  PRAGMA wal_checkpoint(TRUNCATE);`);

let clock = Date.now() + 60_000; // newer than the moment Hollo started looking
const write = (text, chat = 1) => live.prepare('INSERT INTO ZWAMESSAGE (ZCHATSESSION, ZISFROMME, ZMESSAGEDATE, ZTEXT, ZMESSAGETYPE) VALUES (?, 1, ?, ?, 0)')
  .run(chat, (clock += 1000) / 1000 - APPLE, text);

// Every copy starts with its own folder and ends with removing it: count them, and act in between
const real = { mkdtempSync: fs.mkdtempSync, rmSync: fs.rmSync, platform: Object.getOwnPropertyDescriptor(process, 'platform') };
let copies = 0;
let beforeCopy = null;
let afterRead = null;
const once = (get, set) => { const fn = get(); set(null); fn?.(); };
fs.mkdtempSync = (prefix, ...a) => {
  if (String(prefix).includes('orion-wa-')) { copies++; once(() => beforeCopy, (v) => { beforeCopy = v; }); }
  return real.mkdtempSync(prefix, ...a);
};
fs.rmSync = (p, ...a) => {
  const out = real.rmSync(p, ...a);
  if (String(p).includes('orion-wa-')) once(() => afterRead, (v) => { afterRead = v; });
  return out;
};
Object.defineProperty(process, 'platform', { ...real.platform, value: 'darwin' }); // the feature is Mac only; CI is not

let asked = [];
const handlers = new Map([['orion:sendMessage', async (_e, { prompt }) => { asked.push(prompt); }]]); // no answer: nothing is typed into WhatsApp
beforeEach(async () => {
  settings.privacy.whatsappEnabled = true;
  settings.connectorEnabled = { whatsapp_self: true };
  settings.connectorConfigs = { whatsapp_self: { selfNumber: ME, wakeWords: 'Hollo' } };
  syncWhatsappSelf({ handlers, onChange: () => undefined });
  while (copies === 0 || fs.readdirSync(temp).length) await new Promise((r) => setTimeout(r, 5)); // its first look
  await new Promise((r) => setTimeout(r, 20));
  copies = 0;
  asked = [];
});
after(() => {
  settings.connectorEnabled = {};
  syncWhatsappSelf();
  Object.assign(fs, { mkdtempSync: real.mkdtempSync, rmSync: real.rmSync });
  Object.defineProperty(process, 'platform', real.platform);
  live.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('nothing new in WhatsApp: its database is not copied at all', async () => {
  for (let i = 0; i < 5; i++) await poll();
  assert.equal(copies, 0);
  assert.equal(whatsappSelfStatus().error, undefined);
});

test('a new message that is only in the -wal is found, with one copy, once', async () => {
  const main = fs.statSync(DB, { bigint: true }).mtimeNs;
  write('Hollo, what is on tomorrow?');
  assert.equal(fs.statSync(DB, { bigint: true }).mtimeNs, main, 'the main file did not change');
  await poll();
  assert.deepEqual(asked, ['what is on tomorrow?']);
  assert.equal(copies, 1, 'the chat list and the messages come from the same copy');
  await poll();
  assert.equal(copies, 1);
  assert.equal(asked.length, 1);
  assert.deepEqual(fs.readdirSync(temp), [], 'no copy is left behind');
});

test('a message that WhatsApp moved into the main file is found', async () => {
  write('Hollo, moved');
  live.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  await poll();
  assert.deepEqual(asked, ['moved']);
});

test('messages that arrive just before and just after the copy are both answered, once', async () => {
  write('Hollo, one');
  beforeCopy = () => write('Hollo, two');
  afterRead = () => write('Hollo, three');
  await poll();
  assert.deepEqual(asked, ['one', 'two']);
  await poll();
  await poll();
  assert.deepEqual(asked, ['one', 'two', 'three']);
});

test('a read that failed is tried again although the files stay the same', async () => {
  write('Hollo, again');
  beforeCopy = () => { throw new Error('disk busy'); };
  await poll();
  assert.equal(whatsappSelfStatus().error, 'disk busy');
  assert.deepEqual(asked, []);
  await poll();
  assert.deepEqual(asked, ['again']);
  assert.equal(whatsappSelfStatus().error, undefined);
});

test('more messages than one read takes are all answered', async () => {
  for (let i = 1; i <= 45; i++) write(`Hollo, n${i}`);
  for (let i = 0; i < 4; i++) await poll();
  assert.equal(asked.length, 45);
  assert.equal(asked[44], 'n45');
  copies = 0;
  await poll();
  assert.equal(copies, 0);
});

test('a changed number, or reading turned off and on, is looked at without a new message', async () => {
  settings.connectorConfigs.whatsapp_self.selfNumber = '972599999999';
  await poll();
  assert.match(whatsappSelfStatus().error, /Message yourself/);
  await poll();
  assert.equal(copies, 1);
  assert.match(whatsappSelfStatus().error, /Message yourself/, 'the reason stays while nothing changes');
  settings.connectorConfigs.whatsapp_self.selfNumber = ME;
  await poll();
  assert.equal(whatsappSelfStatus().error, undefined);
  settings.privacy.whatsappEnabled = false;
  await poll();
  assert.match(whatsappSelfStatus().error, /reading is off/);
  settings.privacy.whatsappEnabled = true;
  await poll();
  assert.equal(whatsappSelfStatus().error, undefined);
});

test('the owner closes the database between the two copies: nothing is lost', () => {
  const { cloneSqliteSync } = require('../dist-electron/engine/cloneFile');
  const from = path.join(root, 'closing.sqlite');
  const owner = new DatabaseSync(from);
  owner.exec('PRAGMA journal_mode=WAL; CREATE TABLE t (v TEXT); INSERT INTO t VALUES (\'kept\');');
  const exists = fs.existsSync;
  fs.existsSync = (p) => {
    const yes = exists(p);
    if (p === `${from}-wal` && yes) owner.close(); // moves the -wal into the main file and deletes it
    return yes;
  };
  try { cloneSqliteSync(from, `${from}.copy`); } finally { fs.existsSync = exists; }
  const copy = new DatabaseSync(`${from}.copy`);
  assert.deepEqual(copy.prepare('SELECT v FROM t').all().map((r) => r.v), ['kept']);
  copy.close();
});

test('on a Mac a copy is a clone: it takes no space', { skip: real.platform.value !== 'darwin' }, () => {
  const { cloneFileSync } = require('../dist-electron/engine/cloneFile');
  const from = path.join(root, 'big');
  const fd = fs.openSync(from, 'w');
  fs.writeSync(fd, require('node:crypto').randomBytes(64 << 20));
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  const free = () => { const s = fs.statfsSync(root); return s.bfree * s.bsize; };
  // Other programs write too: the smallest of three
  const used = Math.min(...[1, 2, 3].map((i) => { const b = free(); cloneFileSync(from, `${from}${i}`); return b - free(); }));
  assert.ok(used < 16 << 20, `used ${used} bytes`);
  assert.ok(fs.readFileSync(from).equals(fs.readFileSync(`${from}1`)));
  assert.throws(() => cloneFileSync(path.join(root, 'missing'), path.join(root, 'x')), { code: 'ENOENT' });
});

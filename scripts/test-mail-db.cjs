const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');
const { readMailDb, isInboxUrl, mailIndexFile } = require('../dist-electron/engine/mailDb');
const { appleErrorMessage, mailScript } = require('../dist-electron/engine/appleData');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-test-'));
const T = 1797100000; // seconds, as Mail stores them
fs.mkdirSync(path.join(root, 'V9', 'MailData'), { recursive: true });
fs.writeFileSync(path.join(root, 'V9', 'MailData', 'Envelope Index'), 'old');
fs.mkdirSync(path.join(root, 'V10', 'MailData'), { recursive: true });
const live = new DatabaseSync(path.join(root, 'V10', 'MailData', 'Envelope Index'));
live.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE mailboxes (url TEXT);
  CREATE TABLE addresses (address TEXT, comment TEXT);
  CREATE TABLE subjects (subject TEXT);
  CREATE TABLE summaries (summary TEXT);
  CREATE TABLE labels (message_id INTEGER, mailbox_id INTEGER);
  CREATE TABLE messages (sender INTEGER, subject_prefix TEXT, subject INTEGER, summary INTEGER, date_received INTEGER, mailbox INTEGER, read INTEGER, deleted INTEGER);
  INSERT INTO mailboxes VALUES ('imap://A/INBOX'), ('imap://G/INBOX'), ('imap://G/%5BGmail%5D/All%20Mail'), ('imap://A/INBOX/Receipts');
  INSERT INTO addresses VALUES ('dana@example.com', 'Dana Levi'), ('info@example.com', '');
  INSERT INTO subjects VALUES ('Tuesday?'), ('ישיבה'), ('Archived');
  INSERT INTO summaries VALUES ('Does  Tuesday' || char(10) || 'work?');
  INSERT INTO messages VALUES (1,'Re: ',1,1,${T},1,0,0), (2,'',2,NULL,${T + 60},3,1,0), (2,'',3,NULL,${T + 90},3,0,0), (2,'',3,NULL,${T + 95},4,0,0), (1,'',3,NULL,${T + 99},1,0,1);
  INSERT INTO labels VALUES (2, 2);`);

test('newest inbox mail across accounts: Gmail labels count, archive, folders and deleted do not', () => {
  assert.match(mailIndexFile(root), /V10/);
  const mail = readMailDb(10, false, root);
  assert.deepEqual(mail.map((m) => m.subject), ['ישיבה', 'Re: Tuesday?']);
  assert.deepEqual(mail[1], { from: 'Dana Levi <dana@example.com>', subject: 'Re: Tuesday?', date: new Date(T * 1000).toISOString(), unread: true, preview: 'Does Tuesday work?' });
  assert.equal(mail[0].from, 'info@example.com');
  assert.deepEqual(readMailDb(10, true, root).map((m) => m.subject), ['Re: Tuesday?']);
  assert.equal(readMailDb(1, false, root).length, 1);
});

test('no Mail here → null; a layout Hollo does not know → throws, so the Mail app is asked', () => {
  assert.equal(readMailDb(5, false, path.join(root, 'nothing')), null);
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-test-'));
  fs.mkdirSync(path.join(other, 'V12', 'MailData'), { recursive: true });
  const db = new DatabaseSync(path.join(other, 'V12', 'MailData', 'Envelope Index'));
  db.exec('CREATE TABLE messages (x)');
  db.close();
  assert.throws(() => readMailDb(5, false, other), /messages\.sender/);
});

test('inbox addresses', () => {
  assert.ok(isInboxUrl('ews://B/Inbox') && isInboxUrl('imap://A/INBOX/'));
  assert.ok(!isInboxUrl('imap://A/INBOX/Receipts') && !isInboxUrl('imap://A/Sent'));
});

test('a slow Mail app is called slow, not blocked', () => {
  const msg = appleErrorMessage('Mail', Object.assign(new Error('Command failed'), { killed: true }));
  assert.match(msg, /slow/);
  assert.doesNotMatch(msg, /Automation/);
  assert.match(appleErrorMessage('Mail', new Error('Not authorized to send Apple events to Mail. (-1743)')), /Automation/);
});

test('the Mail app script returns what it has, also past the end of the mailbox', () => {
  const one = { readStatus: () => false, sender: () => 'a@example.com', subject: () => 'Hi', dateReceived: () => new Date(T * 1000), content: () => 'a  b' };
  const out = JSON.parse(vm.runInNewContext(mailScript(5, false), { Application: () => ({ inbox: { messages: [one] } }) }));
  assert.deepEqual(out, [{ from: 'a@example.com', subject: 'Hi', date: new Date(T * 1000).toISOString(), unread: true, preview: 'a b' }]);
  assert.throws(() => vm.runInNewContext(mailScript(5, false), { Application: () => ({ inbox: { messages: [{ readStatus: () => { throw new Error('Not authorized (-1743)'); } }] } }) }), /1743/);
});

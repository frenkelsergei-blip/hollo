const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { findContactsInDb } = require('../dist-electron/engine/contactsDb');
const { hostAppName } = require('../dist-electron/hostApp');

/** A tiny address book with Apple's table layout. */
function makeBook(file, people) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE ZABCDRECORD (Z_PK INTEGER PRIMARY KEY, ZFIRSTNAME TEXT, ZLASTNAME TEXT, ZNICKNAME TEXT, ZORGANIZATION TEXT, ZBIRTHDAY REAL);
    CREATE TABLE ZABCDPHONENUMBER (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZFULLNUMBER TEXT, ZLABEL TEXT, ZORDERINGINDEX INTEGER);
    CREATE TABLE ZABCDEMAILADDRESS (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZADDRESS TEXT, ZLABEL TEXT, ZORDERINGINDEX INTEGER);`);
  people.forEach((p, i) => {
    const id = i + 1;
    db.prepare('INSERT INTO ZABCDRECORD VALUES (?,?,?,?,?,?)').run(id, p.first ?? null, p.last ?? null, p.nick ?? null, p.org ?? null, p.bday ?? null);
    (p.phones || []).forEach((v, j) => db.prepare('INSERT INTO ZABCDPHONENUMBER (ZOWNER,ZFULLNUMBER,ZLABEL,ZORDERINGINDEX) VALUES (?,?,?,?)').run(id, v, '_$!<Mobile>!$_', j));
    (p.emails || []).forEach((v, j) => db.prepare('INSERT INTO ZABCDEMAILADDRESS (ZOWNER,ZADDRESS,ZLABEL,ZORDERINGINDEX) VALUES (?,?,?,?)').run(id, v, '_$!<Home>!$_', j));
  });
  db.close();
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-test-'));
makeBook(path.join(root, 'AddressBook-v22.abcddb'), [{ org: 'Local Bakery', phones: ['+1 555 0100'] }]);
makeBook(path.join(root, 'Sources', 'ICLOUD', 'AddressBook-v22.abcddb'), [
  { first: 'Dana', last: 'Levi', nick: 'Dad', emails: ['dana@example.com'], phones: ['+972 50 000 0000'], bday: 0 },
  { first: 'אבא', emails: ['abba@example.com'] },
  { first: 'Dani', last: 'Cohen' },
]);
// the same person synced twice shows once
makeBook(path.join(root, 'Sources', 'GOOGLE', 'AddressBook-v22.abcddb'), [{ first: 'Dana', last: 'Levi', emails: ['dana@example.com'], phones: ['+972 50 000 0000'] }]);

test('finds a person by nickname across accounts, with clean labels', () => {
  const found = findContactsInDb('dad', 5, root);
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'Dana Levi');
  assert.deepEqual(found[0].emails, [{ label: 'Home', value: 'dana@example.com' }]);
  assert.equal(found[0].phones[0].label, 'Mobile');
  assert.equal(found[0].birthday, '2001-01-01');
});

test('finds by first name, Hebrew name and company; duplicates merge', () => {
  assert.deepEqual(findContactsInDb('dan', 5, root).map((p) => p.name).sort(), ['Dana Levi', 'Dani Cohen']);
  assert.deepEqual(findContactsInDb('אבא', 5, root).map((p) => p.emails[0].value), ['abba@example.com']);
  assert.equal(findContactsInDb('bakery', 5, root)[0].name, 'Local Bakery');
  assert.equal(findContactsInDb('levi dana', 5, root).length, 1);
  assert.equal(findContactsInDb('100%', 5, root).length, 0);
});

test('no address book at all → null (fall back to the Contacts app)', () => {
  assert.equal(findContactsInDb('dad', 5, path.join(root, 'nope')), null);
});

test('app name for privacy lists: Hollo when built, Electron from source', () => {
  assert.equal(hostAppName('/Applications/Hollo.app/Contents/MacOS/Hollo'), 'Hollo');
  assert.equal(hostAppName('/x/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), 'Electron');
  assert.equal(hostAppName('C:\\Program Files\\Hollo\\Hollo.exe'), 'Hollo');
});

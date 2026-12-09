const assert = require('node:assert/strict');
const { test } = require('node:test');
const fa = require('../dist-electron/engine/fileAccess');
const path = require('path');

const home = '/Users/sam';
const id = (p) => p;

test('files Hollo may read: in the home folder, never keys or sign-ins', () => {
  assert.deepEqual(fa.readablePath('~/Documents/contract.pdf', home, id, path.posix), { path: '/Users/sam/Documents/contract.pdf' });
  assert.deepEqual(fa.readablePath('Documents/a.txt', home, id, path.posix), { path: '/Users/sam/Documents/a.txt' });
  assert.match(fa.readablePath('/etc/passwd', home, id, path.posix).error, /home folder only/);
  assert.match(fa.readablePath('~/../other/x.txt', home, id, path.posix).error, /home folder only/);
  assert.match(fa.readablePath('~', home, id, path.posix).error, /home folder only/);
  for (const p of ['~/.ssh/config', '~/.aws/credentials', '~/project/.env', '~/project/.env.local', '~/keys/server.pem', '~/Library/Keychains/login.keychain-db', '~/.config/gh/hosts.yml']) {
    assert.match(fa.readablePath(p, home, id, path.posix).error, /keys or sign-ins/, p);
  }
  // a link that leads out of the home folder is judged by where it leads
  assert.match(fa.readablePath('~/link.txt', home, () => '/private/etc/hosts', path.posix).error, /home folder only/);
  assert.match(fa.readablePath('~/gone.txt', home, () => { throw new Error('ENOENT'); }, path.posix).error, /does not exist/);
  assert.match(fa.readablePath('', home, id, path.posix).error, /Which file/);
});

test('the same on Windows', () => {
  const winHome = 'C:\\Users\\sam';
  assert.deepEqual(fa.readablePath('~\\Documents\\contract.pdf', winHome, id, path.win32), { path: 'C:\\Users\\sam\\Documents\\contract.pdf' });
  assert.match(fa.readablePath('D:\\other\\x.txt', winHome, id, path.win32).error, /home folder only/);
  assert.match(fa.readablePath('~\\.ssh\\id_ed25519', winHome, id, path.win32).error, /keys or sign-ins/);
  assert.match(fa.readablePath('~\\AppData\\Roaming\\Microsoft\\Credentials\\x', winHome, id, path.win32).error, /keys or sign-ins/);
});

test('a note file name Windows accepts', () => {
  assert.equal(fa.noteFileName('Gift ideas: mom/dad?'), 'Gift ideas mom dad.md');
  assert.equal(fa.noteFileName('רעיונות למתנה'), 'רעיונות למתנה.md');
  assert.equal(fa.noteFileName('', new Date(2026, 11, 9, 8, 5)), 'Note 2026-12-09 08.05.md');
  assert.equal(fa.noteFileName('trailing dots...'), 'trailing dots.md');
});

test('an email draft link: addresses checked, text encoded, nothing sent', () => {
  assert.equal(fa.mailtoUrl({ to: 'dani@example.com', subject: 'Meeting', body: 'Hi Dani,\nCan we move it?' }), 'mailto:dani%40example.com?subject=Meeting&body=Hi%20Dani%2C%0D%0ACan%20we%20move%20it%3F');
  assert.match(fa.mailtoUrl({ to: 'Dani', body: 'x' }).error, /not an email address/);
  assert.equal(fa.mailtoUrl({ body: 'just text' }), 'mailto:?body=just%20text');
  assert.match(fa.mailtoUrl({ to: 'a@b.co' }).error, /What should the email say/);
  assert.equal(fa.mailtoUrl({ to: 'a@b.co; c@d.co', cc: ['e@f.co'], subject: 'שלום' }), `mailto:a%40b.co,c%40d.co?cc=e%40f.co&subject=${encodeURIComponent('שלום')}`);
});

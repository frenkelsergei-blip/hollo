const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  readFileQuery, readKind, spotlightQuery, windowsSearchSql, skipPath, nameMatches, checkUserFile, searchFiles, filesForModel,
} = require('../dist-electron/engine/fileSearch');
const { classifyTask } = require('../dist-electron/engine/taskClassifier');

test('params: words, kinds in English and Hebrew, days, empty asks', () => {
  assert.deepEqual(readFileQuery({ query: 'rental "contract"*', kind: 'PDF', days: '30' }), { query: 'rental contract', kind: 'pdf', days: 30, limit: 12 });
  assert.equal(readKind('צילומי מסך'), 'screenshot');
  assert.equal(readKind('מסמכים'), 'document');
  assert.equal(readKind('excel'), 'spreadsheet');
  assert.equal(readKind('whatever'), 'any');
  assert.ok('error' in readFileQuery({ query: 'a' }));
  assert.deepEqual(readFileQuery({ kind: 'screenshot', days: 1 }), { query: '', kind: 'screenshot', days: 1, limit: 12 });
  assert.equal(readFileQuery({ query: 'x y', limit: 500 }).limit, 30);
});

test('Spotlight query: name or text for every word, kind and date', () => {
  const q = spotlightQuery({ query: 'חוזה שכירות', kind: 'pdf', days: 7, limit: 12 });
  assert.match(q, /kMDItemFSName == "\*חוזה\*"cd \|\| kMDItemTextContent == "חוזה\*"cdw/);
  assert.match(q, /שכירות/);
  assert.match(q, /kMDItemFSName == "\*\.pdf"c/);
  assert.match(q, /kMDItemFSContentChangeDate >= \$time\.today\(-7\)/);
  assert.equal(spotlightQuery({ query: '', kind: 'screenshot', limit: 12 }), 'kMDItemIsScreenCapture == 1');
  assert.doesNotMatch(spotlightQuery({ query: 'a"b\\c', kind: 'any', limit: 12 }), /"b|\\/);
});

test('Windows Search SQL: scoped to home, quotes escaped, kind and date', () => {
  const sql = windowsSearchSql({ query: "o'neil invoice", kind: 'spreadsheet', days: 10, limit: 12 }, 'C:\\Users\\dana_k', new Date('2026-12-09T10:00:00Z'));
  assert.match(sql, /SCOPE='file:C:\/Users\/dana_k'/);
  assert.match(sql, /System\.FileName LIKE '%o''neil%' OR CONTAINS\(\*, '"o''neil\*"'\)/);
  assert.match(sql, /System\.FileExtension IN \('\.xls', '\.xlsx'/);
  assert.match(sql, /System\.DateModified >= '2026-11-29'/);
  assert.match(sql, /ORDER BY System\.DateModified DESC$/);
});

test('never returns hidden, app or dependency folders, or anything outside home', () => {
  const home = '/Users/dana';
  assert.equal(skipPath('/Users/dana/Documents/a.pdf', home), false);
  assert.equal(skipPath('/Users/dana/Library/Caches/a.pdf', home), true);
  assert.equal(skipPath('/Users/dana/.ssh/id_rsa', home), true);
  assert.equal(skipPath('/Users/dana/code/node_modules/x/readme.md', home), true);
  assert.equal(skipPath('/etc/passwd', home), true);
  assert.equal(nameMatches('Screenshot 2026-12-08 at 10.00.png', { query: '', kind: 'screenshot', limit: 1 }), true);
  assert.equal(nameMatches('Invoice March.xlsx', { query: 'invoice', kind: 'pdf', limit: 1 }), false);
});

test('search by name in a real folder (the walk), newest first; read/open only safe files', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-files-'));
  fs.mkdirSync(path.join(home, 'Documents', 'Bank'), { recursive: true });
  fs.mkdirSync(path.join(home, '.secret'));
  fs.mkdirSync(path.join(home, 'node_modules'));
  const old = path.join(home, 'Documents', 'Bank', 'Statement October.pdf');
  const recent = path.join(home, 'Documents', 'statement november.pdf');
  fs.writeFileSync(old, 'x');
  fs.writeFileSync(recent, 'x');
  fs.writeFileSync(path.join(home, 'Documents', 'statement.xlsx'), 'x');
  fs.writeFileSync(path.join(home, '.secret', 'statement.pdf'), 'x');
  fs.writeFileSync(path.join(home, 'node_modules', 'statement.pdf'), 'x');
  const past = Date.now() / 1000 - 40 * 86400;
  fs.utimesSync(old, past, past);

  const all = await searchFiles({ query: 'statement', kind: 'pdf', limit: 12 }, home);
  if (all.via === 'walk') {
    assert.deepEqual(all.files.map((f) => f.name), ['statement november.pdf', 'Statement October.pdf']);
    const lastMonth = await searchFiles({ query: 'statement', kind: 'pdf', days: 30, limit: 12 }, home);
    assert.deepEqual(lastMonth.files.map((f) => f.name), ['statement november.pdf']);
    assert.match(filesForModel(all.files), /path: .*statement november\.pdf/);
  }

  assert.equal(checkUserFile(recent, home).ok, true);
  assert.equal(checkUserFile('~/Documents/statement november.pdf', home).ok, true);
  assert.equal(checkUserFile(path.join(home, '.secret', 'statement.pdf'), home).ok, false);
  assert.equal(checkUserFile('/etc/hosts', home).ok, false);
  assert.equal(checkUserFile('Documents/x.pdf', home).ok, false);
  assert.equal(checkUserFile(path.join(home, 'Documents'), home).ok, false);
  fs.symlinkSync('/etc/hosts', path.join(home, 'Documents', 'link.txt'));
  assert.equal(checkUserFile(path.join(home, 'Documents', 'link.txt'), home).ok, false, 'a link out of home is refused');
  fs.rmSync(home, { recursive: true, force: true });
});

test('asking for your own files never goes to the web', () => {
  for (const ask of ['תמצא לי את החוזה שכירות', 'איפה שמרתי את הקבלה של הביטוח?', 'find my rental contract pdf', 'where is the invoice from the bank', 'תחפש במחשב את המצגת של הכנס']) {
    const c = classifyTask(ask);
    assert.ok(c.suggestedConnectors.includes('files'), ask);
    assert.ok(!c.suggestedConnectors.includes('web_search'), ask);
  }
  assert.ok(!classifyTask('מה מזג האוויר מחר').suggestedConnectors.includes('files'));
});

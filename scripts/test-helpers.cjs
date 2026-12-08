const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  parseHelperIntent, addressedHelper, newHelper, pickLook, pickName, personaLines, addNote, shouldReport, reportLine,
  helperStatusText, helpersListText, briefFacts, parseHelperPlan, fallbackRole, understandHelper,
} = require('../dist-electron/engine/helpers');
const { judgeSystem, parseVerdict, newWatch, parseWatchIntent, parseEvery } = require('../dist-electron/engine/watches');

test('asking for a helper is understood, with its name and job, in Hebrew and English', () => {
  assert.deepEqual(parseHelperIntent('תיצור לי עוזר בשם זיפ שיעקוב אחרי טיסות לאתונה ביוני מתחת ל־900 ש״ח'),
    { action: 'create', name: 'זיפ', job: 'יעקוב אחרי טיסות לאתונה ביוני מתחת ל־900 ש״ח' });
  assert.deepEqual(parseHelperIntent('Hollo, create a helper called Zip to hunt flights to Athens in June under $250'),
    { action: 'create', name: 'Zip', job: 'hunt flights to Athens in June under $250' });
  assert.deepEqual(parseHelperIntent('make me an agent that watches the price of the Sony XM6'),
    { action: 'create', name: undefined, job: 'watches the price of the Sony XM6' });
  assert.equal(parseHelperIntent('תוסיף לי אג׳נט שיעקוב אחרי דירות בפלורנטין')?.job, 'יעקוב אחרי דירות בפלורנטין');
  assert.equal(parseHelperIntent('תיצור לי עוזר')?.job, '');
  assert.deepEqual(parseHelperIntent('אילו עוזרים יש לי?'), { action: 'list' });
  assert.deepEqual(parseHelperIntent('show my helpers'), { action: 'list' });
  for (const s of ['מה מזג האוויר מחר?', 'help me write an email', 'תעזור לי עם זה', 'create a new note', 'תגיד לי כשטיסה לרומא יורדת מתחת ל-300 דולר']) {
    assert.equal(parseHelperIntent(s), null, s);
  }
  // A helper request is not taken for a plain watch first: main.ts checks helpers before watches,
  // and a watch request is still a watch
  assert.equal(parseWatchIntent('תגיד לי כשטיסה לרומא יורדת מתחת ל-300 דולר')?.action, 'create');
});

test('a helper gets the character of its name, or the next free one, and a name', () => {
  assert.equal(pickLook('Zip', []), 'Zip');
  assert.equal(pickLook('זיפ', []), 'Zip');
  assert.equal(pickLook(undefined, ['Zip']), 'Moss');
  assert.equal(pickLook('Rex', ['Zip', 'Moss']), 'Pixel');
  assert.equal(pickName(undefined, 'Moss', true, []), 'מוס');
  assert.equal(pickName(undefined, 'Moss', false, ['Moss']), 'Moss 2');
  const h = newHelper({ job: 'יעקוב אחרי טיסות לאתונה', now: 1000, id: 'h1' });
  assert.equal(h.name, 'זיפ');
  assert.equal(h.look, 'Zip');
  assert.equal(h.lang, 'he');
  assert.equal(h.reportStyle, 'found');
  assert.equal(h.status, 'active');
  assert.deepEqual(h.sources, ['web']);
  const none = newHelper({ job: 'watch podcasts', name: 'Rex', look: null, taken: [h] });
  assert.equal(none.look, undefined);
  assert.equal(none.name, 'Rex');
  assert.equal(fallbackRole('hunt flights to Athens in June'), 'hunt flights to Athens');
  assert.deepEqual(parseHelperPlan('```json\n{"role":"Flight hunter"}\n```'), { role: 'Flight hunter' });
  assert.equal(parseHelperPlan('no json'), null);
});

test('a helper message addresses it by name ("Zip, what did you find?")', () => {
  const zip = newHelper({ job: 'flights', name: 'Zip', id: 'z' });
  const moss = newHelper({ job: 'גן', name: 'מוס', look: 'Moss', id: 'm', taken: [zip] });
  assert.equal(addressedHelper('Zip, what did you find?', [zip, moss])?.id, 'z');
  assert.equal(addressedHelper('זיפ, מה מצאת?', [zip, moss])?.id, 'z');
  assert.equal(addressedHelper('מוס: יש משהו חדש בגן?', [zip, moss])?.id, 'm');
  assert.equal(addressedHelper('zip the file please', [zip, moss]), null);
  assert.equal(addressedHelper('Hollo, what is the weather', [zip, moss]), null);
});

test('a check runs as the helper: its job and notebook go into the prompt, and its note comes back', () => {
  const h = newHelper({ job: 'hunt flights to Athens under $250', name: 'Zip', role: 'Flight hunter', id: 'z' });
  addNote(h, '$320 Wizz, 14 Jun', 1000);
  const w = newWatch('flights to Athens under $250', { title: 'Athens', condition: 'under $250', query: 'flights athens' });
  const sys = judgeSystem(w, personaLines(h, 'Hollo'));
  assert.match(sys, /You are Zip, a helper \(Flight hunter\) that works for Hollo/);
  assert.match(sys, /\$320 Wizz/);
  assert.match(sys, /"note"/);
  assert.doesNotMatch(judgeSystem(w), /note/);
  assert.equal(parseVerdict('{"met":false,"value":"$298","summary":"still above","note":"dropped from 320 to 298"}').note, 'dropped from 320 to 298');
});

test('the notebook keeps new lines only, newest first, at most 30', () => {
  const h = newHelper({ job: 'x', name: 'Zip', id: 'z' });
  assert.equal(addNote(h, '$320', 1), true);
  assert.equal(addNote(h, ' $320 ', 2), false);
  assert.equal(addNote(h, '', 3), false);
  assert.equal(addNote(h, '$298', 4), true);
  assert.equal(h.notes[0].text, '$298');
  for (let i = 0; i < 40; i++) addNote(h, `n${i}`, 10 + i);
  assert.equal(h.notes.length, 30);
});

test('when a helper reports, and how Hollo passes it on', () => {
  const h = newHelper({ job: 'x', name: 'Zip', id: 'z' });
  assert.equal(shouldReport(h, true, true), true);
  assert.equal(shouldReport(h, false, true), false);
  assert.equal(shouldReport({ ...h, reportStyle: 'every' }, false, true), true);
  assert.equal(shouldReport({ ...h, reportStyle: 'every' }, false, false), false);
  assert.equal(shouldReport({ ...h, reportStyle: 'brief' }, true, true), false);
  assert.equal(reportLine(h, { value: '$240', summary: 'Wizz Air, 14-18 June' }, true), 'Zip just reported: $240. Wizz Air, 14-18 June');
  const he = newHelper({ job: 'טיסות', name: 'זיפ', id: 'zh' });
  assert.equal(reportLine(he, { value: '₪870', summary: 'Wizz Air ב־₪870' }, true), 'זיפ דיווח לי עכשיו: Wizz Air ב־₪870');
  assert.match(reportLine(he, { summary: 'עדיין מעל' }, false), /^עדכון מזיפ/);
});

test('lists, status and the morning brief', () => {
  const h = newHelper({ job: 'x', name: 'Zip', role: 'Flight hunter', id: 'z' });
  assert.match(helpersListText([], false), /No helpers yet/);
  assert.match(helpersListText([h], false), /Zip, Flight hunter \(working\)/);
  assert.match(helperStatusText(h, []), /Nothing yet/);
  const now = Date.now();
  h.lastReport = { at: now - 3600_000, value: '$240', summary: 'found it' };
  assert.deepEqual(briefFacts([h], now), ['Zip (Flight hunter) reported: $240. found it']);
  assert.deepEqual(briefFacts([{ ...h, status: 'paused' }], now), []);
  const quiet = newHelper({ job: 'y', name: 'Moss', role: 'Group', id: 'm', reportStyle: 'brief' });
  addNote(quiet, 'kindergarten closes at 12:30', now - 1000);
  assert.deepEqual(briefFacts([quiet], now), ['Moss (Group) noted: kindergarten closes at 12:30']);
});

test('a price the model called a hit but that is over the limit is caught', () => {
  const { overLimit, priceLimit, pricesIn } = require('../dist-electron/engine/watches');
  assert.deepEqual(priceLimit('a round trip under 900 ILS'), { amount: 900, currency: 'ILS', inclusive: false });
  assert.deepEqual(priceLimit('טיסה הלוך חזור מתחת ל-900 ש״ח'), { amount: 900, currency: 'ILS', inclusive: false });
  assert.deepEqual(priceLimit('up to $300'), { amount: 300, currency: 'USD', inclusive: true });
  assert.equal(priceLimit('when the band announces a tour'), null);
  assert.deepEqual(pricesIn('USD 256 (approx. 947 ILS)'), [{ amount: 256, currency: 'USD' }, { amount: 947, currency: 'ILS' }]);
  // The live test's slip: $256 ≈ 947 ILS was called "well below 900"
  assert.ok(overLimit('a round trip under 900 ILS', 'USD 256 (approx. 947 ILS)'));
  assert.ok(overLimit('under 900 ILS', '900 ₪'));
  assert.equal(overLimit('up to 900 ILS', '900 ₪'), null);
  assert.equal(overLimit('under 900 ILS', '₪812 Israir 14 Jun'), null);
  // Another currency only, no rate: not trusted (the second live test: met=true with "USD 285")
  assert.ok(overLimit('a round trip under 900 ILS', 'USD 285'));
  // The model's own summary says it is not under the limit
  assert.ok(overLimit('under 900 ILS', '850 ILS', 'USD 256 is approx 947 ILS; no result for June is under 900 ILS'));
  assert.ok(overLimit('מתחת ל-900 ש״ח', '880 ש״ח', 'המחיר עדיין מעל הגבול'));
  assert.equal(overLimit('under 900 ILS', '₪812', 'Israir has a round trip for 812 ILS, under your 900 ILS.'), null);
  assert.equal(overLimit('when tickets go on sale', 'On sale now'), null);
});

test('the judge is told about teaser prices and currencies, and chat jobs read messages', () => {
  const w = newWatch('flights', { title: 'Flights', condition: 'under 900 ILS', query: 'flights', everyMinutes: 360, untilHit: false, deep: false });
  const sys = judgeSystem(w);
  assert.match(sys, /"from \$X"/);
  assert.match(sys, /Currencies/);
  const chatWatch = { ...w, chats: ['123@g.us'] };
  assert.match(judgeSystem(chatWatch), /own chats/);
  assert.doesNotMatch(judgeSystem(chatWatch), /search results/);
});

test('a helper for your groups finds the chats it names and only thinks locally', () => {
  const { matchChats, wantsChats, privateReportLine } = require('../dist-electron/engine/helpers');
  const chats = [{ id: 'a', name: 'הורים כיתה ב' }, { id: 'b', name: 'הורים' }, { id: 'c', name: 'Dev deals' }, { id: 'd', name: 'אב' }];
  assert.deepEqual(matchChats('תעקוב אחרי קבוצת הורים כיתה ב ותגיד לי על טיולים', chats).map((c) => c.id), ['a']);
  assert.deepEqual(matchChats('watch the Dev Deals channel for laptops', chats).map((c) => c.id), ['c']);
  assert.deepEqual(matchChats('flights to Athens', chats), []);
  assert.ok(wantsChats('תקרא את הקבוצה של הגן'));
  assert.ok(wantsChats('watch my Telegram channel'));
  assert.ok(!wantsChats('flights to Athens under 900'));
  const h = newHelper({ job: 'קבוצת הורים', sources: ['chats'], taken: [] });
  assert.equal(h.localOnly, true);
  assert.deepEqual(h.sources, ['chats']);
  assert.equal(newHelper({ job: 'flights', taken: [] }).localOnly, undefined);
  // Off this computer it only says that it found something
  assert.doesNotMatch(privateReportLine({ ...h, name: 'מוס' }), /טיול/);
  assert.match(privateReportLine({ ...h, name: 'מוס' }), /מוס/);
  // Brief and lists (which a cloud model may read) don't carry what it read
  const reported = { ...h, name: 'Moss', lastReport: { at: Date.now(), summary: 'trip on Friday, bring 20 NIS' } };
  assert.doesNotMatch(briefFacts([reported]).join(' '), /Friday/);
  assert.doesNotMatch(helpersListText([reported], false), /Friday/);
  assert.match(helpersListText([reported], false, true), /Friday/);
});

test('"Pixel, fix the login bug in hollo" is a coding job for the helper', () => {
  const { parseCodeTask, codeReportLine } = require('../dist-electron/engine/helpers');
  const projects = ['hollo', 'orion-assistant', 'Hollo site'];
  assert.deepEqual(parseCodeTask('Pixel, fix the login bug in hollo', 'Pixel', projects), { project: 'hollo', task: 'fix the login bug in hollo' });
  assert.deepEqual(parseCodeTask('פיקסל, תתקן את הבדיקות שנכשלות ב-orion-assistant', 'פיקסל', projects), { project: 'orion-assistant', task: 'תתקן את הבדיקות שנכשלות ב-orion-assistant' });
  assert.equal(parseCodeTask('Pixel, what did you find in hollo?', 'Pixel', projects), null);
  assert.equal(parseCodeTask('Pixel, fix the login bug', 'Pixel', projects), null);
  // a project name inside another word is not the project
  assert.equal(parseCodeTask('Pixel, fix the holloween banner', 'Pixel', ['hollo']), null);
  const h = newHelper({ job: 'code', name: 'Pixel', taken: [] });
  assert.match(codeReportLine(h, { project: 'hollo', status: 'done', summary: 'Fixed it.', branch: 'orion/fix-1208' }), /Pixel finished on hollo \(branch orion\/fix-1208\)\. Fixed it\./);
  assert.match(codeReportLine(h, { project: 'hollo', status: 'error', summary: '' }), /got stuck/);
});

test('a watch plan is written in the language of the request', () => {
  const { planSystem, planInLanguage } = require('../dist-electron/engine/watches');
  assert.match(planSystem('track flights Tel Aviv to Athens in June under 900 ILS'), /in English: write title and condition in English/);
  assert.match(planSystem('תעקוב אחרי טיסות לאתונה'), /in Hebrew/);
  const en = 'track flights Tel Aviv to Athens in June under 900 ILS';
  assert.equal(planInLanguage({ title: 'טיסות לאתונה ביוני', condition: 'מתחת ל-900 ש״ח', query: 'x' }, en), false);
  assert.equal(planInLanguage({ title: 'Flights TLV–Athens in June', condition: 'Round trip under 900 ILS', query: 'x' }, en), true);
  assert.equal(planInLanguage({ title: 'טיסות לאתונה', condition: 'מתחת ל-900 ש״ח', query: 'flights' }, 'תעקוב אחרי טיסות לאתונה'), true);
});

test('the New helper box understands one sentence: name, character, chats, how often, how it reports', () => {
  const a = understandHelper('Create a helper called Zip to hunt flights to Athens in June under $250, every 3 hours, only when it finds one', parseEvery);
  assert.equal(a.name, 'Zip');
  assert.equal(a.look, 'Zip');
  assert.equal(a.everyMinutes, 180);
  assert.equal(a.reportStyle, 'found');
  assert.equal(a.wantsChats, false);
  assert.match(a.job, /^hunt flights to Athens/);
  const b = understandHelper('עוזר בשם מוס שיקרא את קבוצת ההורים ויעדכן אותי בסיכום הבוקר', parseEvery);
  assert.equal(b.name, 'מוס');
  assert.equal(b.look, 'Moss');
  assert.equal(b.wantsChats, true);
  assert.equal(b.reportStyle, 'brief');
  const c = understandHelper('Plum, watch the price of the Sony XM6 every day', parseEvery);
  assert.equal(c.name, 'Plum');
  assert.equal(c.job, 'watch the price of the Sony XM6 every day');
  assert.equal(c.everyMinutes, 1440);
  const d = understandHelper('Tell me when a new episode of my favourite podcast is out', parseEvery);
  assert.equal(d.name, undefined);
  assert.equal(d.look, undefined);
  assert.equal(d.everyMinutes, undefined);
  assert.equal(d.reportStyle, 'found');
});

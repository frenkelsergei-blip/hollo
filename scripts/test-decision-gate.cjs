const assert = require('node:assert/strict');
const { test } = require('node:test');
const http = require('node:http');
const { alreadyOver, asksToBring, gateState, gateDate, isAdOrSale, shadowLine, spontaneousInvite, scoreMessages, pickForCheck, ownWords, checkPrompt, itemsFromChecks } = require('../dist-electron/engine/decisionGate');
const { bringList } = require('../dist-electron/engine/groupItems');

const at = (h, m = 0) => new Date(2026, 11, 9, h, m).getTime();
const msg = (text, h, sender = 'הורה') => ({ text, sender, at: at(h) });

test('the decision model reads the target with the messages before it', () => {
  const s = gateState('גן הדס', [msg('מסיבת חנוכה ביום רביעי בגן', 8), msg('מעולה', 9)], msg('נתחיל ב-11', 10));
  assert.match(s, /Group chat: "גן הדס"/);
  assert.match(s, /Earlier messages[\s\S]*מסיבת חנוכה/);
  assert.match(s, /TARGET message \[2026-12-09 10:00\] הורה:\nנתחיל ב-11$/);
  assert.doesNotMatch(gateState('גן הדס', [msg('א', 8)], msg('ב', 9), 0), /Earlier/);
});

test('ads and sale posts never reach the chat model', () => {
  assert.equal(isAdOrSale('גן הדס', 'אוזניות ב-99 ₪ https://example.com/x'), true);
  assert.equal(isAdOrSale('דילים סודיים', 'משהו'), true);
  assert.equal(isAdOrSale('גן הדס', 'מחר טיול, להביא כובע'), false);
  assert.equal(isAdOrSale('גן הדס', 'התמונות מהטיול https://example.com/p'), false);
});

test('a message goes to the check when either probability reaches the threshold', () => {
  const ms = [msg('א', 8), msg('ב', 9), msg('ג 50 ₪ https://x.y', 10)];
  assert.deepEqual(pickForCheck('גן', ms, [{ act: 0.1, bring: 0.05 }, { act: 0.2, bring: 0.35 }, { act: 0.99, bring: 0 }], 0.3), [false, true, false]);
});

test('the day the model quotes must be the message\'s own', () => {
  assert.equal(ownWords('מחר (יום שני, 2026-12-07)', 'אבקש לשלוח מחר מגפים'), true);
  assert.equal(ownWords('ביום חמישי ב-17:00', 'מעולה, תודה רבה'), false);
  assert.equal(ownWords('', 'כל דבר'), true);
});

test('checks become items only for marked messages answered yes, with their own words', () => {
  const part = [msg('מחר טיול, להביא כובע', 8), msg('תודה', 9), msg('אני יכולה להביא יין', 10)];
  const { items, missing } = itemsFromChecks(
    [
      { msg: 1, task: true, title: 'טיול', said: 'מחר', bring: ['כובע'] },
      { msg: 2, task: true, title: 'לא סומן' },
      { msg: 3, task: false },
      { msg: 7, task: true, title: 'מחוץ לטווח' },
    ],
    part,
    [true, false, true]
  );
  assert.deepEqual(items.map((i) => i.msg), [1]);
  assert.deepEqual(missing, []);
  assert.deepEqual(itemsFromChecks([], part, [true, false, true]).missing, [1, 3]);
  assert.deepEqual(itemsFromChecks([{ msg: 1, task: true, title: 'טיול', said: 'ביום שישי' }], part, [true, false, false]).items, []);
});

test('the check prompt names the group and asks for one answer per marked message', () => {
  const p = checkPrompt('WhatsApp', 'גן הדס', 'Wednesday 2026-12-09 = TODAY');
  assert.match(p, /WhatsApp group \("גן הדס"\)/);
  assert.match(p, /CHECK/);
  assert.match(p, /"checks"/);
  assert.match(p, /2026-12-09 = TODAY/);
});

test('no decision server: null, so the scan reads the usual way', async () => {
  const got = await scoreMessages({ enabled: true, url: 'http://127.0.0.1:9' }, 'גן', [], [msg('א', 8)], undefined, 2000);
  assert.equal(got, null);
});

test('scores from a System One server, one call per message, with earlier messages as context', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      const b = JSON.parse(body);
      seen.push(b);
      const yes = /טיול/.test(b.state.split('TARGET message')[1]);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ answers: { act: { noul: yes ? 0.9 : 0.1 }, bring: { noul: yes ? 0.8 : 0.05 } } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const got = await scoreMessages({ enabled: true, url }, 'גן', [msg('בוקר טוב', 7)], [msg('מחר טיול', 8), msg('תודה', 9)]);
    assert.deepEqual(got, [{ act: 0.9, bring: 0.8 }, { act: 0.1, bring: 0.05 }]);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].model, 'd3');
    assert.deepEqual(Object.keys(seen[0].questions), ['act', 'bring']);
    assert.match(seen[1].state, /Earlier messages[\s\S]*בוקר טוב[\s\S]*מחר טיול/);
  } finally {
    server.close();
  }
});

test('"להביא לידיעתכם" is not a list of things to bring', () => {
  assert.deepEqual(bringList('ברצוננו להביא לידיעתכם כי מחר בין 09:00 ל-15:00 יתבצעו בדיקות'), []);
  assert.deepEqual(bringList('מחר טיול. נא להביא: כובע, בקבוק מים'), ['כובע', 'בקבוק מים']);
});

test('the model\'s bring list counts only when the message asks to bring something', () => {
  assert.equal(asksToBring('ניפגש ב-10:30 לכיבוד קל וסופגניות'), false);
  assert.equal(asksToBring('ברצוננו להביא לידיעתכם שמחר יש בדיקות'), false);
  assert.equal(asksToBring('יש להגיע לגן עד 08:15, עם:\n- מגפיים'), true);
  assert.equal(asksToBring('תרשמו פה מה כל משפחה מביאה'), true);
  assert.equal(asksToBring('נא לשלוח מחר מגפיים'), true);
});

test('the side-by-side log line has both results and the message each came from', () => {
  const { shadowLine } = require('../dist-electron/engine/decisionGate');
  const m = msg('מחר טיול, להביא כובע', 8);
  const line = JSON.parse(shadowLine('גן הדס', [m, msg('תודה', 9)], [{ act: 0.9, bring: 0.8 }, { act: 0.1, bring: 0 }],
    [{ title: 'טיול', date: '2026-12-10', things: ['כובע'], src: m }], [], Date.UTC(2026, 11, 9)));
  assert.equal(line.group, 'גן הדס');
  assert.equal(line.messages, 2);
  assert.equal(line.flagged, 1);
  assert.deepEqual(line.gate[0].bring, ['כובע']);
  assert.match(line.gate[0].said, /מחר טיול/);
  assert.deepEqual(line.usual, []);
  assert.equal(JSON.parse(shadowLine('גן', [m], null, [], null)).usual, null);
});

// Invented: a farm-visit letter on Sunday names the day; the details sent the evening before name none
const sun = new Date(2026, 11, 13, 18, 30).getTime();
const wedEve = new Date(2026, 11, 16, 18, 30).getTime();
const letter = { text: 'הורים יקרים, ביום חמישי 17/12 נצא לביקור בחווה. להגיע עד 08:15 עם מגפיים', at: sun };
const details = 'לקראת הביקור בחווה, כמה דגשים: יש להגיע לגן עד 08:15, נעליים סגורות ומטריה';

test('a message that names no day takes the day of an earlier message about the same thing, never the day it was sent', () => {
  // The model put it on the day the message was sent (Wednesday)
  assert.equal(gateDate('2026-12-16', details, wedEve, [letter]), '2026-12-17');
  // The earlier letter is no longer in the window, but Hollo already made a card for it
  assert.equal(gateDate('2026-12-16', details, wedEve, [{ text: 'ביקור בחווה. להביא: מגפיים', date: '2026-12-17' }]), '2026-12-17');
  // Nothing earlier about it: no day rather than the wrong one
  assert.equal(gateDate('2026-12-16', details, wedEve, []), '');
  assert.equal(gateDate('2026-12-16', details, wedEve, [{ text: 'מסיבת חנוכה ביום שני 14/12', at: sun }]), '');
  // The card this very message made before (read again), with the wrong day, doesn't count
  assert.equal(gateDate('2026-12-16', details, wedEve, [{ text: `ביקור בחווה\n${details}`, date: '2026-12-16' }, { text: 'ביקור בחווה', date: '2026-12-16' }]), '');
  // A later card about it (the visit moved) counts when it is read again
  assert.equal(gateDate('', details, wedEve, [letter, { text: 'הביקור בחווה נדחה', date: '2026-12-23' }]), '2026-12-23');
  // An earlier mention whose day already passed doesn't count
  assert.equal(gateDate('', details, wedEve, [{ text: 'ביקור בחווה ב-10/12', at: new Date(2026, 11, 6).getTime() }]), '');
});

test('a message that names its own day keeps the model\'s date', () => {
  assert.equal(gateDate('2026-12-17', 'מחר ביקור בחווה, להגיע עד 08:15', wedEve, []), '2026-12-17');
  assert.equal(gateDate('2026-12-16', 'הערב מסיבה בגן', wedEve, []), '2026-12-16');
  assert.equal(gateDate('2026-12-23', 'הביקור בחווה נדחה ליום רביעי 23/12', wedEve, [letter]), '2026-12-23');
});

test('"the same thing" goes by what it is, not by words every letter has', () => {
  const { sameThing } = require('../dist-electron/engine/decisionGate');
  assert.ok(sameThing('לקראת הביקור בחווה, להגיע עד 08:15', 'ביום חמישי נצא לביקור בחווה'));
  assert.ok(!sameThing('לקראת הביקור בחווה, להגיע עד 08:15', 'מסיבת חנוכה, להגיע עד 08:15 עם כל הילדים'));
});

test('a spontaneous "join us" from one person is not a task; a planned event with its day is', () => {
  const sat = new Date(2026, 11, 19, 12, 55).getTime();
  assert.ok(spontaneousInvite('הולכים למגרש אם מישהו רוצה להצטרף', sat));
  assert.ok(spontaneousInvite('אנחנו בגינה עכשיו, מי שרוצה מוזמן לבוא', sat));
  assert.ok(spontaneousInvite('היום אחה"צ בפארק, מוזמנים להצטרף', sat));
  assert.ok(!spontaneousInvite('ביום שישי טיול משפחות, מי שרוצה להצטרף שירשם פה', sat));
  assert.ok(!spontaneousInvite('טיול ב-25/12, מוזמנים להצטרף', sat));
  assert.ok(!spontaneousInvite('מי שרוצה להזמין חולצה שישלם עד מחר', sat));
  assert.ok(!spontaneousInvite('נא להביא כובע מחר', sat));
});

test('already over when read: an earlier day, or today at a time that passed; no day is never over', () => {
  const now = new Date(2026, 11, 20, 9, 6);
  assert.ok(alreadyOver('2026-12-19', '', now));
  assert.ok(alreadyOver('2026-12-20', '08:15', now));
  assert.ok(!alreadyOver('2026-12-20', '12:45', now));
  assert.ok(!alreadyOver('2026-12-20', '', now));
  assert.ok(!alreadyOver('2026-12-23', '08:15', now));
  assert.ok(!alreadyOver('', '', now));
});

test('the check prompt says what time it is, and that spontaneous invitations are not tasks', () => {
  const p = checkPrompt('WhatsApp', 'גן הדס', 'Sun 2026-12-20', new Date(2026, 11, 20, 9, 6));
  assert.match(p, /now is 2026-12-20 09:06/);
  assert.match(p, /spontaneous invitation/);
});

test('the decision model\'s probabilities go in the trial log only when turned on', () => {
  const msgs = [{ text: 'א', sender: 'x', at: 0 }, { text: 'ב', sender: 'x', at: 1 }];
  const scores = [{ act: 0.91234, bring: 0.1 }, { act: 0.02, bring: 0.004 }];
  assert.equal(JSON.parse(shadowLine('g', msgs, scores, [], [], 0)).p, undefined);
  assert.deepEqual(JSON.parse(shadowLine('g', msgs, scores, [], [], 0, true)).p, [[0.912, 0.1], [0.02, 0.004]]);
});

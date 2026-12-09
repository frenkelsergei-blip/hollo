const assert = require('node:assert/strict');
const { test } = require('node:test');
const t = require('../dist-electron/engine/mailTriage');

const mail = (from, subject, preview = '', account = 'apple') => ({ from, subject, preview, account, date: '2026-12-09T08:00:00Z' });

test('noise is decided by rules: newsletters, deals, social, codes', () => {
  const cases = [
    mail('The Hustle <news@thehustle.co>', 'This week in tech', 'Unsubscribe | View in browser'),
    mail('ZARA <info@e.zara.com>', '40% off everything', 'Shop now'),
    mail('LinkedIn <messages-noreply@linkedin.com>', 'Dana viewed your profile'),
    mail('Google <no-reply@accounts.google.com>', 'Your verification code is 482913'),
    mail('שופרסל <deals@shufersal.co.il>', 'מבצע רק היום: משלוח חינם', 'להסרה מרשימת התפוצה'),
  ];
  for (const m of cases) {
    const r = t.ruleVerdict(m);
    assert.equal(r.verdict, 'noise', m.subject);
    assert.equal(r.sure, true, m.subject);
  }
});

test('important by rules: security alerts and failed payments', () => {
  assert.deepEqual(t.ruleVerdict(mail('Google <no-reply@accounts.google.com>', 'Security alert: new sign-in on Windows')), { verdict: 'important', category: 'security', sure: true });
  assert.equal(t.ruleVerdict(mail('Netflix <info@account.netflix.com>', 'Your payment failed — update your card')).verdict, 'important');
  assert.equal(t.ruleVerdict(mail('חברת החשמל <noreply@iec.co.il>', 'חשבונית לתשלום עד 15.12')).verdict, 'important');
});

test('a person asking something is a reply candidate for the model; a company never waits for your reply', () => {
  const dana = t.ruleVerdict(mail('Dana Levi <dana.levi@gmail.com>', 'Tuesday?', 'Hi, are you free Tuesday at 10?'));
  assert.equal(dana.verdict, 'reply');
  assert.equal(dana.sure, false);
  const fyi = t.ruleVerdict(mail('Dana Levi <dana.levi@gmail.com>', 'Photos from the trip', 'Here they are'));
  assert.equal(fyi.verdict, 'fyi');
  const shop = t.ruleVerdict(mail('Amazon <shipment-tracking@amazon.com>', 'Your package was delivered'));
  assert.equal(shop.verdict, 'fyi');
  assert.equal(shop.category, 'delivery');
});

test('people who always matter: a question from them is a reply, never noise', () => {
  const r = t.ruleVerdict(mail('Boss <boss@work.com>', 'Can you send the deck?', ''), { vips: ['boss@work.com'] });
  assert.deepEqual(r, { verdict: 'reply', category: 'personal', sure: true });
  assert.equal(t.ruleVerdict(mail('Boss <boss@work.com>', 'Weekly newsletter', 'unsubscribe'), { vips: ['Boss'] }).verdict, 'important');
});

test('the model answer is read safely', () => {
  const raw = 'Sure!\n```json\n{"mails":[{"n":1,"verdict":"reply","category":"work","why":"Asks if \\"Tuesday\\" 10:00 works","due":"2026-12-15"},{"n":2,"verdict":"maybe"},{"n":9,"verdict":"noise"},{"n":3,"verdict":"NOISE","category":"weird","due":"soon"}]}\n```';
  const v = t.parseModelVerdicts(raw, 3);
  assert.deepEqual(v, [
    { n: 1, verdict: 'reply', category: 'work', why: 'Asks if Tuesday 10:00 works', due: '2026-12-15' },
    { n: 3, verdict: 'noise', category: undefined, why: undefined, due: undefined },
  ]);
  assert.equal(t.parseModelVerdicts('no json here', 3), null);
  assert.equal(t.parseModelVerdicts(null, 3), null);
});

test('ids are stable, items keep no mail text', () => {
  const m = mail('Dana Levi <dana.levi@gmail.com>', 'Tuesday?', 'Hi, are you free Tuesday at 10? My number is 050…');
  assert.equal(t.mailId(m), t.mailId({ ...m }));
  assert.equal(t.mailId({ ...m, id: 'abc', account: 'gmail' }), 'gmail:abc');
  const item = t.toItem(m, 'reply', 'personal', { why: 'Asks about Tuesday' }, 1);
  assert.equal(item.from, 'Dana Levi');
  assert.equal(item.fromAddress, 'dana.levi@gmail.com');
  assert.equal(JSON.stringify(item).includes('050'), false, 'the preview is not stored');
});

test('what needs you: replies first, then important; old or past-due drops out', () => {
  const now = new Date(2026, 11, 9, 12).getTime();
  const base = { account: 'apple', from: 'x', subject: 's', category: 'personal', status: 'new', createdAt: now };
  const items = [
    { ...base, id: 'a', verdict: 'important', at: now - 3600_000 },
    { ...base, id: 'b', verdict: 'reply', at: now - 7200_000 },
    { ...base, id: 'c', verdict: 'fyi', at: now },
    { ...base, id: 'd', verdict: 'reply', at: now - 6 * 86400_000 },
    { ...base, id: 'e', verdict: 'important', at: now, due: '2026-12-08' },
    { ...base, id: 'f', verdict: 'reply', at: now, status: 'done' },
  ];
  assert.deepEqual(t.mailNeedsYou(items, now).map((i) => i.id), ['b', 'a']);
});

test('the skipped line', () => {
  assert.equal(t.skippedLine({ newsletter: 14, promo: 6, code: 1 }, false), 'Skipped today: 14 newsletters, 6 deals and ads, 1 sign-in code.');
  assert.equal(t.skippedLine({ newsletter: 3, code: 1 }, true), 'סיננתי היום: 3 ניוזלטרים, קוד אימות.');
  assert.equal(t.skippedLine({}, false), '');
});

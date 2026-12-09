const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  parseWatchIntent, parseEvery, parsePlan, parseVerdict, newWatch, applyCheck, shouldAlert, isDue, expireWatches,
  fallbackPlan, everyText, alertText, MIN_EVERY_MINUTES, DEFAULT_EVERY_MINUTES,
} = require('../dist-electron/engine/watches');

test('requests to be told later become watches; ordinary questions do not', () => {
  for (const s of [
    'תגיד לי כשטיסה לרומא בפברואר יורדת מתחת ל-300 דולר',
    'תעדכן אותי כשיוצאים כרטיסים להופעה של עומר אדם',
    'תעקוב אחרי מחירי הטיסות לאתונה',
    'Hollo, tell me when the Sony XM6 drops below $300',
    'Let me know when tickets for Coldplay in Tel Aviv go on sale',
    'keep an eye on the price of the iPhone 18 Pro',
    'צור מעקב על דירות 3 חדרים בפלורנטין עד 7000 ש"ח',
  ]) assert.equal(parseWatchIntent(s, 'Hollo')?.action, 'create', s);
  for (const s of [
    'מה מזג האוויר מחר?',
    'what is the price of bitcoin',
    'track LP00123456789012',
    'תעקוב אחרי',
    'tell me a joke',
    'tell me when the Maccabi game starts',
    'tell me if it will rain tomorrow',
    'תגיד לי אם יש לי פגישות מחר',
    'תגיד לי מתי המשחק',
  ]) assert.equal(parseWatchIntent(s, 'Hollo'), null, s);
  assert.deepEqual(parseWatchIntent('אילו מעקבים פעילים?'), { action: 'list' });
  assert.deepEqual(parseWatchIntent('what are you watching for me'), { action: 'list' });
});

test('intervals in words, clamped so a watch never hammers the search', () => {
  assert.equal(parseEvery('תבדוק כל שעה'), 60);
  assert.equal(parseEvery('every 3 hours'), 180);
  assert.equal(parseEvery('פעם ביום'), 1440);
  assert.equal(parseEvery('כל 5 דקות'), MIN_EVERY_MINUTES);
  assert.equal(parseEvery('no interval here'), null);
  assert.equal(everyText(360, true), 'כל 6 שעות');
  assert.equal(everyText(1440, false), 'daily');
});

test('the model plan is read strictly, with a plain fallback', () => {
  const p = parsePlan('```json\n{"title":"Rome flights","condition":"round trip under $300","query":"TLV FCO February flights price","everyMinutes":5,"untilHit":false}\n```');
  assert.equal(p.title, 'Rome flights');
  assert.equal(p.everyMinutes, MIN_EVERY_MINUTES);
  assert.equal(p.untilHit, false);
  assert.equal(parsePlan('not json'), null);
  assert.equal(parsePlan('{"title":"x"}'), null);
  const f = fallbackPlan('tell me when the Pixel 11 is released');
  assert.match(f.query, /Pixel 11/);
  assert.doesNotMatch(f.query, /^tell me/i);
});

test('a met condition alerts once, then the watch ends (or keeps going on new values)', () => {
  const w = newWatch('tell me when flights to Rome drop under $300', { title: 'Rome', condition: 'under $300', query: 'q' }, { now: 1000 });
  assert.equal(w.everyMinutes, DEFAULT_EVERY_MINUTES);
  assert.equal(w.lang, 'en');
  assert.equal(isDue(w, 2000), true);

  assert.equal(applyCheck(w, { at: 2000, met: false, value: '$340', summary: 'cheapest $340' }, { met: false, value: '$340', summary: '' }), false);
  assert.equal(w.lastValue, '$340');
  assert.equal(isDue(w, 2000 + 60_000), false);
  assert.equal(isDue(w, 2000 + DEFAULT_EVERY_MINUTES * 60_000), true);

  const keep = { ...w, untilHit: false, checks: [...w.checks] };
  assert.equal(applyCheck(keep, { at: 3000, met: true, value: '$280' }, { met: true, value: '$280', summary: '' }), true);
  assert.equal(keep.status, 'active');
  assert.equal(shouldAlert(keep, { met: true, value: '$280', summary: '' }), false, 'same value never alerts twice');
  assert.equal(shouldAlert(keep, { met: true, value: '$265', summary: '' }), false, 'a threshold still met does not alert on every new price');
  applyCheck(keep, { at: 3500, met: false, value: '$310' }, { met: false, value: '$310', summary: '' });
  assert.equal(shouldAlert(keep, { met: true, value: '$265', summary: '' }), true, 'met again after it was not');
  const ep = newWatch('tell me about each new episode', { title: 'Show', condition: 'a new episode is out', query: 'q', untilHit: false }, { now: 1 });
  applyCheck(ep, { at: 2, met: true, value: 'S2E1' }, { met: true, value: 'S2E1', summary: '' });
  assert.equal(shouldAlert(ep, { met: true, value: 'S2E1', summary: '' }), false);
  assert.equal(shouldAlert(ep, { met: true, value: 'S2E2', summary: '' }), true);

  assert.equal(applyCheck(w, { at: 3000, met: true, value: '$280' }, { met: true, value: '$280', summary: '' }), true);
  assert.equal(w.status, 'done');
  assert.equal(w.doneReason, 'hit');
  assert.equal(w.checks[0].alerted, true);
  assert.equal(isDue(w, 10 ** 12), false);
  assert.match(alertText(w, w.checks[0]), /\$280/);
});

test('failed checks retry soon, then back off; watches end after their lifetime', () => {
  const w = newWatch('x', { title: 't', condition: 'c', query: 'q' }, { now: 0, everyMinutes: 1440 });
  applyCheck(w, { at: 1, met: false, error: 'offline' });
  assert.equal(w.lastError, 'offline');
  assert.equal(isDue(w, 31 * 60_000), true);
  applyCheck(w, { at: 1, met: false, error: 'offline' });
  applyCheck(w, { at: 1, met: false, error: 'offline' });
  assert.equal(isDue(w, 1441 * 60_000), false);
  assert.equal(isDue(w, 2881 * 60_000), true);
  assert.equal(expireWatches([w], w.expiresAt + 1).length, 1);
  assert.equal(w.doneReason, 'expired');
});

test('verdicts must say met true or false', () => {
  assert.deepEqual(parseVerdict('{"met":true,"value":"$280","summary":"Wizz Air"}'), { met: true, value: '$280', summary: 'Wizz Air' });
  assert.equal(parseVerdict('{"met":"yes"}'), null);
  assert.equal(parseVerdict('I think yes'), null);
});

test('"let me know if X doesn\'t reply" is not a web watch', () => {
  assert.equal(parseWatchIntent("let me know if Dani doesn't reply by tonight"), null);
  assert.equal(parseWatchIntent('תודיע לי אם דני לא עונה עד הערב'), null);
});

// Group messages a small model turned into tasks: cancellations, "no need to bring", the past, offers, ads
const assert = require('node:assert/strict');
const { test } = require('node:test');
const S = require('../dist-electron/engine/groupSense');

const at = (s) => new Date(s.replace(' ', 'T') + ':00').getTime();

test('a later message cancels a related plan only', () => {
  const plan = { at: at('2026-12-14 17:00'), text: 'ביום שישי פיקניק בפארק ב-10:00, כל משפחה מביאה משהו לאכול' };
  const swim = { at: at('2026-12-14 17:30'), text: 'אימון שחייה מחר ב-17:00' };
  const off = { at: at('2026-12-14 20:30'), text: 'הפיקניק של שישי מבוטל בגלל הגשם, נעדכן על מועד חדש' };
  const map = S.cancelledBy([plan, swim, off]);
  assert.equal(map.get(plan), off);
  assert.equal(map.has(swim), false);
  assert.ok(S.related('Update: the museum trip is cancelled', 'class trip to the science museum on Thursday'));
  assert.ok(S.related('חברים, ערב המשחקים מבוטל', 'ערב משחקים כיתתי ביום רביעי'));
});

test('the cancelled card says so, without the list', () => {
  assert.equal(S.cancelTitle('מסיבה בכיתה. להביא: עוגות', 'המסיבה בוטלה'), 'מסיבה בכיתה: בוטל');
  assert.equal(S.cancelTitle('Class trip to the museum. Bring: lunch', 'the trip is cancelled'), 'Class trip to the museum: cancelled');
  assert.equal(S.cancelTitle('מסיבת סוף חודש', 'המסיבה נדחית לחודש הבא'), 'מסיבת סוף חודש: נדחה');
});

test('things the message says are not needed are dropped', () => {
  const t = 'ביום חמישי נבקר במוזיאון הילדים. כל ילד מגיע עם תיק קטן ומעיל. אין צורך בספרים או במחברות, ואת האוכל אנחנו מספקים. בלי צעצועים בבקשה.';
  assert.deepEqual(S.dropNegated(['תיק קטן', 'מעיל', 'ספרים', 'מחברות', 'צעצועים'], t), ['תיק קטן', 'מעיל']);
  assert.deepEqual(S.dropNegated(['עיפרון', 'מחק', 'מחשבון'], 'ביום ראשון מבחן. לא צריך מחשבון, רק עיפרון ומחק'), ['עיפרון', 'מחק']);
  assert.deepEqual(S.dropNegated(['כובע', 'מים'], 'לא לשכוח להביא כובע ומים'), ['כובע', 'מים']);
  assert.deepEqual(S.dropNegated(['packed lunch', 'phone'], 'Bring a packed lunch. No need to bring a phone.'), ['packed lunch']);
});

test('ads, offers and thank-yous are not tasks; requests are', () => {
  const sent = at('2026-12-16 13:30');
  assert.equal(S.notForYou('🔥 מבצע חנוכה בחנות הצעצועים! 20% הנחה עד יום שישי. לפרטים: 050-1234567', sent), 'ad');
  assert.equal(S.notForYou('מוכרת אופניים לילדים, 250 ש"ח, מי שמעוניין בפרטי', sent), 'ad');
  assert.equal(S.notForYou('אני יכולה להביא יין', sent), 'offer');
  assert.equal(S.notForYou('אני מביאה עוגת גבינה', sent), 'offer');
  assert.equal(S.notForYou('אצלנו! אביא', sent), 'offer');
  assert.equal(S.notForYou('תודה לכל מי שהביא פירות לחג היום! הילדים נהנו מאוד', sent), 'done');
  assert.equal(S.notForYou('איזה יום! הילדים הביאו פירות מהבית כמו שביקשנו. כל הכבוד להורים שזכרו לשלוח', sent), 'done');
  assert.equal(S.notForYou('ביום שישי מסיבת חנוכה, כל אחד מביא משהו קטן לשולחן', sent), null);
  assert.equal(S.notForYou('תשלום לגן החיות, 48 ש"ח, עד ה-3/1 בקישור של הוועד', sent), null);
  assert.equal(S.notForYou('תודה על הטיול! ביום ראשון להביא את הטופס חתום', sent), null);
  assert.equal(S.notForYou('אני אביא את הדפים, ואתם תביאו מספריים מחר', sent), null);
});

test('the line of a cancellation', () => {
  assert.equal(S.cancelLine('חברים, לצערי ערב המשחקים מבוטל בגלל מזג האוויר 😕'), 'ערב המשחקים מבוטל בגלל מזג האוויר');
  assert.equal(S.cancelLine('עדכון: המסיבה בוטלה, לא צריך להביא כלום. נעדכן על מועד אחר'), 'המסיבה בוטלה');
});

test('moved to a new day is not a cancellation', () => {
  assert.equal(S.isCancel('עקב מחלה אסיפת ההורים נדחית ליום שני 28/12'), false);
  assert.equal(S.isCancel('The meeting is postponed to Monday'), false);
  assert.equal(S.isCancel('המסיבה נדחית, נעדכן על מועד חדש'), true);
  assert.equal(S.isCancel('המסיבה בוטלה'), true);
});

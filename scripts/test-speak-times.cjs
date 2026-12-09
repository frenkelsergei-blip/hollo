// Clock times and dates are said the way people say them, in Hebrew and English.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { speakableTimes: say } = require('../dist-electron/engine/speakTimes');

test('24-hour times get the part of the day (Hebrew)', () => {
  assert.equal(say('הפגישה ב-20:00', 'he'), 'הפגישה בשמונה בערב');
  assert.equal(say('תזכורת בשעה 08:00', 'he'), 'תזכורת בשעה שמונה בבוקר');
  assert.equal(say('ב־13:30 יש ארוחה', 'he'), 'באחת וחצי בצהריים יש ארוחה');
  assert.equal(say('עד 16:15', 'he'), 'עד ארבע ורבע אחר הצהריים');
  assert.equal(say('ב-20:45', 'he'), 'ברבע לתשע בערב');
  assert.equal(say('ב-22:10', 'he'), 'בעשר ועשרה בלילה');
  assert.equal(say('ב-07:05', 'he'), 'בשבע וחמישה בבוקר');
  assert.equal(say('ב-19:37', 'he'), 'בשבע ושלושים ושבע בערב');
  assert.equal(say('ב-00:00', 'he'), 'בחצות');
  assert.equal(say('ב-00:30', 'he'), 'בשתים עשרה וחצי בלילה');
});

test('24-hour times get the part of the day (English)', () => {
  assert.equal(say('The meeting is at 20:00.', 'en'), 'The meeting is at eight in the evening.');
  assert.equal(say('Wake up at 06:30', 'en'), 'Wake up at six thirty in the morning');
  assert.equal(say('at 14:05', 'en'), 'at two oh five in the afternoon');
  assert.equal(say('at 23:45', 'en'), 'at eleven forty-five at night');
  assert.equal(say('at 12:00', 'en'), 'at noon');
  assert.equal(say('at 00:00', 'en'), 'at midnight');
});

test('a dot works as the separator on round times, not on decimals', () => {
  assert.equal(say('ב-20.00', 'he'), 'בשמונה בערב');
  assert.equal(say('at 20.30', 'en'), 'at eight thirty in the evening');
  assert.equal(say('It costs 3.50 dollars', 'en'), 'It costs 3.50 dollars');
  assert.equal(say('הטמפרטורה 20.5 מעלות', 'he'), 'הטמפרטורה 20.5 מעלות');
  assert.equal(say('it grew 4.20 percent', 'en'), 'it grew 4.20 percent');
  assert.equal(say('$20.00', 'en'), '20.00 dollars', 'a price, not a time');
});

test('ambiguous 12-hour times are said without guessing the part of the day', () => {
  assert.equal(say('ב-8:00', 'he'), 'בשמונה');
  assert.equal(say('at 8:30', 'en'), 'at eight thirty');
  assert.equal(say('at 8:00', 'en'), "at eight o'clock");
});

test('am/pm and words already there are respected', () => {
  assert.equal(say('at 8pm', 'en'), 'at eight in the evening');
  assert.equal(say('at 7:15 AM', 'en'), 'at seven fifteen in the morning');
  assert.equal(say('at 8:00 in the evening', 'en'), 'at eight in the evening');
  assert.equal(say('ב-8:00 בערב', 'he'), 'בשמונה בערב');
  assert.equal(say('ב-20:00 בערב', 'he'), 'בשמונה בערב');
});

test('ranges', () => {
  assert.equal(say('מ-20:00 עד 22:00', 'he'), 'משמונה בערב עד עשר בלילה');
  assert.equal(say('בין 18:00-20:00', 'he'), 'בין שש עד שמונה בערב');
  assert.equal(say('from 9:00–17:00', 'en'), 'from nine to five in the afternoon');
  assert.equal(say('open 8-10pm', 'en'), 'open eight in the evening to ten at night');
});

test('durations, scores, ratios and plain numbers stay as they are', () => {
  assert.equal(say('זה לוקח 1:30 שעות', 'he'), 'זה לוקח שעה ו-30 דקות', 'a duration, not a time');
  assert.equal(say('took 1:30 hours', 'en'), 'took 1 hour 30 minutes');
  assert.equal(say('10:15:30', 'en'), '10:15:30');
  assert.equal(say('2-3 minutes', 'en'), '2-3 minutes');
  assert.equal(say('Highs of 23 today', 'en'), 'Highs of 23 today');
  assert.equal(say('25:00', 'en'), '25:00');
});

test('dates', () => {
  assert.equal(say('ב-9.12.2026', 'he'), 'ב-9 בדצמבר 2026');
  assert.equal(say('עד 15/1/27', 'he'), 'עד 15 בינואר 2027');
  assert.equal(say('on 2026-12-09', 'en'), 'on December 9, 2026');
  assert.equal(say('ב-2026-03-01', 'he'), 'ב-1 במרץ 2026');
  assert.equal(say('on 9.12.2026', 'en'), 'on December 9, 2026');
  assert.equal(say('on 12/9/2026', 'en'), 'on 12/9/2026', 'American or not: left alone');
  assert.equal(say('version 1.2.1', 'en'), 'version 1 point 2 point 1', 'not a date');
});

test('text without numbers is untouched', () => {
  assert.equal(say('שלום, מה שלומך?', 'he'), 'שלום, מה שלומך?');
});

test('dates without a year, only where a date is meant', () => {
  assert.equal(say('עד יום חמישי ה-12.12', 'he'), 'עד יום חמישי ה-12 בדצמבר');
  assert.equal(say('לתשלום עד 15/12', 'he'), 'לתשלום עד 15 בדצמבר');
  assert.equal(say('נקבע ל-10.12', 'he'), 'נקבע ל-10 בדצמבר');
  assert.equal(say('ירד ל-1.5 אחוז', 'he'), 'ירד ל-1.5 אחוז');
  assert.equal(say('due 15/12', 'en'), 'due December 15');
  assert.equal(say('1/2 cup', 'en'), 'one half cup', 'a fraction, not a date');
});

test('degrees and ranges of degrees', () => {
  assert.equal(say('בחיפה 18°-24°', 'he'), 'בחיפה 18 עד 24 מעלות');
  assert.equal(say('18°–24°C today', 'en'), '18 to 24 degrees today');
  assert.equal(say('עכשיו 21°', 'he'), 'עכשיו 21 מעלות');
});

test('money: the number is kept and the currency said as a word', () => {
  assert.equal(say('עלתה ל-$142.50', 'he'), 'עלתה ל-142.50 דולר');
  assert.equal(say('החשבון: ₪1,245.30', 'he'), 'החשבון: 1,245.30 שקלים');
  assert.equal(say('שער הדולר 3.62 ₪', 'he'), 'שער הדולר 3.62 שקלים');
  assert.equal(say('rose to $142.50', 'en'), 'rose to 142.50 dollars');
});

test('scores and durations are not read with "colon"', () => {
  assert.equal(say('ניצחה 2:1', 'he'), 'ניצחה 2-1');
  assert.equal(say('זמן נסיעה 1:25 שעות', 'he'), 'זמן נסיעה שעה ו-25 דקות');
  assert.equal(say('drive 2:05 hours', 'en'), 'drive 2 hours 5 minutes');
});

test('Hebrew counts agree with the noun', () => {
  assert.equal(say('יש לך 3 משימות ו-2 פגישות היום', 'he'), 'יש לך שלוש משימות ושתי פגישות היום');
  assert.equal(say('נשארו 2 ימים', 'he'), 'נשארו שני ימים');
  assert.equal(say('יש לך 1 פגישה', 'he'), 'יש לך פגישה אחת');
  assert.equal(say('עוד 3 פעמים', 'he'), 'עוד שלוש פעמים');
  assert.equal(say('עומס בכביש 2 ובכביש 6', 'he'), 'עומס בכביש 2 ובכביש 6', 'a road number is a label');
  assert.equal(say('21 הודעות', 'he'), '21 הודעות', 'bigger numbers the voice reads right');
});

test('fractions, versions, phone numbers, emails', () => {
  assert.equal(say('ב-1/2 מהמקרים', 'he'), 'בחצי מהמקרים');
  assert.equal(say('הגרסה 1.2.9', 'he'), 'הגרסה 1 נקודה 2 נקודה 9');
  assert.equal(say('054-1234567', 'he'), '0 5 4, 1 2 3, 4 5 6 7');
  assert.equal(say('כתבתי ל-yael@gmail.com', 'he'), 'כתבתי לכתובת המייל', 'a Hebrew voice cannot say it; it is on screen');
  assert.equal(say('write to dan.c@mail.co', 'en'), 'write to dan dot c at mail dot co');
});

test('English abbreviations the voices spell out', () => {
  assert.equal(say('wind 15 km/h', 'en'), 'wind 15 kilometers per hour');
  assert.equal(say('Open Mon–Fri', 'en'), 'Open Monday to Friday');
  assert.equal(say('soon, i.e. today', 'en'), 'soon, that is, today');
  assert.equal(say('1h 25m', 'en'), '1 hour 25 minutes');
});

test('Latin words a Hebrew voice can say in Hebrew letters', () => {
  assert.equal(say('קבעתי פגישה ב-Zoom', 'he'), 'קבעתי פגישה בזום');
  assert.equal(say('שלחתי ב-WhatsApp', 'he'), 'שלחתי בוואטסאפ');
});

test('Hebrew ordinals agree with the noun', () => {
  assert.equal(say('בקומה ה-3, דירה 12', 'he'), 'בקומה השלישית, דירה 12');
  assert.equal(say('ביום ה-2', 'he'), 'ביום השני');
  assert.equal(say('בפעם ה-5', 'he'), 'בפעם החמישית');
  assert.equal(say('בדקה ה-34', 'he'), 'בדקה ה-34', 'the voice reads big ones right');
  assert.equal(say('עד ה-5 לחודש', 'he'), 'עד ה-5 לחודש');
});

test('English names and pairs', () => {
  assert.equal(say('USD/ILS is 3.62', 'en'), 'the dollar against the shekel is 3.62');
});

// What is said aloud: symbols, brackets, list lines and stray English labels in Hebrew replies.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeSpeechPunctuation: speak, prepareSpokenText, repairMixedScript } = require('../dist-electron/engine/speechText');
const { stripThinking } = require('../dist-electron/engine/providers');

test('a colon after a heading or a label is a pause, not a word', () => {
  assert.equal(speak('אירועים ולו"ז:\n16:53: הדלקת נרות'), 'אירועים ולו"ז. 16:53, הדלקת נרות');
  assert.equal(speak('הנה מה שרשום אצלך היום:'), 'הנה מה שרשום אצלך היום.');
  assert.equal(speak('Today: sunny'), 'Today, sunny');
  assert.equal(speak('at 16:53 sharp'), 'at 16:53 sharp', 'times keep their colon for the time reader');
});

test('English labels in brackets are not read in a Hebrew reply', () => {
  assert.equal(speak('להתקשר לאון גל - טיפול יונדאי (Overdue)'), 'להתקשר לאון גל, טיפול יונדאי');
  assert.equal(speak('לדבר עם יעל (Overdue).'), 'לדבר עם יעל.');
  assert.equal(speak('Call Gal (overdue).'), 'Call Gal, overdue.', 'in English it is part of the sentence');
});

test('an aside in brackets is said between pauses', () => {
  assert.equal(speak('חוג ים (עבורך, עבור שני ועבור ים).'), 'חוג ים, עבורך, עבור שני ועבור ים.');
  assert.equal(speak('ששתי המשימות שלך (השיחה עם גל) כבר עברו'), 'ששתי המשימות שלך, השיחה עם גל, כבר עברו');
});

test('Hebrew acronyms keep their gershayim; quotes go', () => {
  assert.equal(speak('הלו"ז של צה״ל'), 'הלו"ז של צה"ל', 'a plain quote: the Hebrew ״ made מנכ״ל sound like מנחלה');
  assert.equal(speak('הוא אמר "שלום" לכולם'), 'הוא אמר שלום לכולם');
});

test('a Latin letter inside a Hebrew word becomes Hebrew (on screen too)', () => {
  assert.equal(repairMixedScript('מה כדאי לfוקס?'), 'מה כדאי לפוקס?');
  assert.equal(repairMixedScript('פגישה ב-Zoom עם iPhone'), 'פגישה ב-Zoom עם iPhone', 'real English words stay');
  assert.equal(stripThinking('מה כדאי לfוקס?'), 'מה כדאי לפוקס?');
});

test('list lines end with a stop when read in one go', () => {
  const said = speak(prepareSpokenText('**משימות:**\n- להתקשר לגל\n- לדבר עם יעל').text);
  assert.equal(said, 'משימות. להתקשר לגל, לדבר עם יעל');
  assert.equal(speak('שורה אחת\nשורה שתיים'), 'שורה אחת. שורה שתיים');
});

test('Hebrew abbreviations are said in full', () => {
  assert.equal(speak('ד"ר כהן ועו״ד לוי'), 'דוקטור כהן ועורך דין לוי');
  assert.equal(speak('רוח 15 קמ"ש, 45 ק"מ, עיכוב של 20 דק\'.'), 'רוח 15 קילומטר לשעה, 45 קילומטר, עיכוב של 20 דקות.');
  assert.equal(speak('להביא ת.ז. ורישיון'), 'להביא תעודת זהות ורישיון');
  assert.equal(speak('הטמפ\' עכשיו 21'), 'הטמפרטורה עכשיו 21');
  assert.equal(speak('מנכ"ל וצה"ל'), 'מנכ"ל וצה"ל', 'words read as a word stay');
});

test('days of the week written as letters', () => {
  assert.equal(speak('עד יום ה׳ בערב'), 'עד יום חמישי בערב');
  assert.equal(speak('פתוח א׳-ה׳ 9:00-17:00, ו׳ 9:00-13:00'), 'פתוח ראשון עד חמישי 9:00-17:00, שישי 9:00-13:00');
});

test('links leave no stray words behind', () => {
  assert.equal(speak(prepareSpokenText('More at https://ynet.co.il/news/123 today.').text), 'More at the link today.');
});

test('a dash glued to one word only is still a pause', () => {
  assert.equal(speak('חוג גילה ים- צל אורנים'), 'חוג גילה ים, צל אורנים');
});

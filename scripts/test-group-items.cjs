const assert = require('node:assert/strict');
const { test } = require('node:test');
const { bringList, checkedBring, titleWithBring, dropInventedDates, isVague, mergeCards, relatedChats, shareBring, bringDay, excerptFrom, lineAbout, withoutDay } = require('../dist-electron/engine/groupItems');

const LETTER = `הורים יקרים, שבוע טוב

השבוע נכיר את הדבורים ונשיר "דבורה קטנה". ב-21/12 נתחיל נושא חדש.

ביום רביעי, 16/12, נצא לטיול לפארק 🌳

נא להביא:
- כובע
- בקבוק מים
- בגדים להחלפה בשקית עם שם

תודה, הצוות`;
const card = (o) => ({ id: o.id || o.title, kind: 'group_note', chatId: 'a', chatName: 'גן הדס תשפז', status: 'new', at: 1000, due: '2026-12-16', ...o });

test('the list of what to bring, in its three usual shapes', () => {
  assert.deepEqual(bringList(LETTER), ['כובע', 'בקבוק מים', 'בגדים להחלפה בשקית עם שם']);
  assert.deepEqual(bringList('ציוד לטיול:\n\nמגפיים\nמעיל\n\nנתראה מחר בבוקר בשער הגן, אל תאחרו!'), ['מגפיים', 'מעיל']);
  assert.deepEqual(bringList('*נא להגיע עם* כובע, מים ונעליים סגורות. תודה'), ['כובע', 'מים', 'נעליים סגורות']);
  assert.deepEqual(bringList('Please bring: a hat, water'), ['a hat', 'water']);
  assert.deepEqual(bringList('היה טיול מקסים, תודה לכולם'), []);
  assert.deepEqual(bringList('המסיבה בוטלה, לא צריך להביא כלום'), []);
  assert.deepEqual(bringList('אין צורך להביא אוכל'), []);
  assert.deepEqual(bringList('לא לשכוח להביא כובע'), ['כובע']);
});

test('nothing the message does not say gets in, and a list cut short is completed', () => {
  assert.deepEqual(checkedBring(['כובע', 'קרם הגנה'], 'להביא כובע ביום רביעי'), ['כובע']);
  assert.equal(checkedBring(['כובע'], LETTER).length, 3);
});

test('in a letter with several things, the list goes only to the trip', () => {
  const lists = shareBring([{ date: '2026-12-21', bring: [] }, { date: '2026-12-16', bring: ['כובע'] }], LETTER);
  assert.deepEqual(lists.map((l) => l.length), [0, 3]);
  // also when the model put it on the wrong one
  assert.deepEqual(shareBring([{ date: '2026-12-21', bring: ['כובע'] }, { date: '2026-12-16' }], LETTER, '2026-12-16').map((l) => l.length), [0, 3]);
  assert.equal(bringDay(LETTER, new Date(2026, 11, 13).getTime()), '2026-12-16');
  assert.deepEqual(shareBring([{ date: '2026-12-21' }, { date: '2026-12-16' }], LETTER, '2026-12-16').map((l) => l.length), [0, 3]);
});

test('the title says what it is and what to bring', () => {
  assert.equal(titleWithBring('טיול לפארק', ['כובע', 'מים']), 'טיול לפארק. להביא: כובע, מים');
  assert.equal(titleWithBring('טיול לפארק: להביא כובע', ['כובע', 'מים']), 'טיול לפארק. להביא: כובע, מים');
  assert.match(titleWithBring('טיול לפארק', Array(12).fill('בגדים להחלפה')), / ועוד \d+$/);
  assert.equal(titleWithBring('אסיפת הורים', []), 'אסיפת הורים');
});

test('a date the model made up is taken out, a real one stays', () => {
  assert.equal(dropInventedDates('טיול ביום רביעי (18.12).', LETTER), 'טיול ביום רביעי.');
  assert.equal(dropInventedDates('טיול ב-16.12', LETTER), 'טיול ב-16.12');
});

test('two groups about the same day: one card, the one that says what', () => {
  const full = card({ title: 'טיול לפארק. להביא: כובע', bring: ['כובע'] });
  const vague = card({ id: 'v', title: 'תזכורת לגבי יום רביעי הקרוב', chatId: 'b', chatName: 'הורי גן הדס 2026' });
  assert.ok(isVague(vague) && !isVague(full) && relatedChats(full, vague));
  assert.deepEqual(mergeCards([], [vague, full]).add, [full]);
  assert.deepEqual(mergeCards([], [full, vague]).add, [full]);
  assert.deepEqual(mergeCards([vague], [full]), { add: [full], remove: ['v'] });
  assert.deepEqual(mergeCards([full], [vague]), { add: [], remove: [] });
  // Another, unrelated group keeps its own card
  assert.equal(mergeCards([full], [{ ...vague, chatName: 'כדורסל שלישי' }]).add.length, 1);
  assert.equal(mergeCards([full], [card({ title: 'תשלום לוועד', chatId: 'b' })]).add.length, 1);
});

test('a message read again replaces its card; one you acted on returns only with a list it lacked', () => {
  const old = card({ id: 'old', title: 'נצא לטיול' });
  const better = card({ id: 'new', title: 'ביקור בפארק. להביא: כובע', bring: ['כובע'] });
  assert.deepEqual(mergeCards([old], [better]), { add: [better], remove: ['old'] });
  assert.deepEqual(mergeCards([{ ...old, status: 'done' }], [better]), { add: [better], remove: [] });
  assert.deepEqual(mergeCards([{ ...better, id: 'x', status: 'dismissed' }], [better]), { add: [], remove: [] });
});

test('a long message is shown from the part that matters', () => {
  const long = `${'א '.repeat(500)}תזכורת: כובע`;
  assert.match(excerptFrom(long, 'תזכורת', 100), /תזכורת: כובע$/);
});

test('the day in the title is left to the card, and the detail is the line that names it', () => {
  assert.equal(withoutDay('טיול בפארק ביום שלישי'), 'טיול בפארק');
  assert.equal(withoutDay('טיול בפארק: יום רביעי 16/12'), 'טיול בפארק');
  assert.equal(withoutDay('טיול בפארק (יום רביעי 16/12)'), 'טיול בפארק');
  assert.equal(withoutDay('תזכורת ליום רביעי'), 'תזכורת ליום רביעי');
  assert.match(lineAbout(LETTER, '2026-12-16', new Date(2026, 11, 13).getTime()), /^ביום רביעי, 16\/12, נצא לטיול/);
  assert.equal(lineAbout(LETTER, '2026-12-18', new Date(2026, 11, 13).getTime()), '');
});

test('the same message posted in two groups: one card, also with no day', () => {
  const text = 'מחפשים מתנדבים לסדר את חצר הגן, מי שיכול לכתוב פה';
  const a = card({ id: 'a1', title: 'מתנדבים לסידור החצר', due: undefined, sourceText: `+AbC=: ${text}`, at: 1000 });
  const b = card({ id: 'b1', title: 'סידור חצר הגן', due: undefined, chatId: 'b', chatName: 'כדורגל ילדים', sourceText: `דנה:  ${text}`, at: 1000 + 18_000 });
  assert.deepEqual(mergeCards([], [a, b]).add.length, 1);
  // Already dealt with in the first group: the second group's copy doesn't come back
  assert.deepEqual(mergeCards([{ ...a, status: 'dismissed' }], [b]).add, []);
  // A different message, or the same words a week later, stays its own card
  assert.equal(mergeCards([a], [{ ...b, sourceText: 'דנה: משהו אחר לגמרי בגן היום' }]).add.length, 1);
  assert.equal(mergeCards([a], [{ ...b, at: a.at + 7 * 86400_000 }]).add.length, 1);
});

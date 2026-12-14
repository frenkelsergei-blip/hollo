'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { strayAlphabet, cleanLine, openingWords } = require('../dist-electron/engine/scriptGuard.js');
const { checkedBring, bringList } = require('../dist-electron/engine/groupItems.js');
const { pruneUnchosen } = require('../dist-electron/engine/replyRules.js');

describe('words in an alphabet the message does not use', () => {
  it('finds Arabic, Russian and Chinese words in a Hebrew line', () => {
    assert.ok(strayAlphabet('רחפן שشبه ציפור', 'רחפן שמתחזה לציפור'));
    assert.ok(strayAlphabet('מבצע на סוודר', 'מבצע על סוודר'));
    assert.ok(strayAlphabet('טיול 明天', 'טיול מחר'));
  });
  it('leaves Hebrew, English, prices, vowel marks and emoji alone', () => {
    for (const line of ['סוודר Zeagoo ב-14.99$ 🤩', 'שָׁלוֹם', 'Trip to the farm', 'מחיר 50₪ – היום', 'café à 5€']) assert.equal(strayAlphabet(line, ''), false, line);
  });
  it('keeps an alphabet the message itself uses', () => {
    assert.equal(strayAlphabet('הודעה: завтра в 10', 'Встреча завтра в 10'), false);
    assert.ok(strayAlphabet('הודעה: غدا', 'Встреча завтра в 10'));
  });
  it('uses the message instead, and nothing when nothing is right', () => {
    const post = '\n🤩\nרחפן שמתחזה לציפור\nעוד טקסט';
    assert.equal(cleanLine('רחפן שشبه', post, openingWords(post)), 'רחפן שמתחזה לציפור');
    assert.equal(cleanLine('أخبار', 'חדשות'), '');
    assert.ok(openingWords('מילה '.repeat(60)).length <= 120);
  });
});

describe('what to bring is things only', () => {
  it('drops attendance', () => {
    const text = 'מפגש הורים בזום. נשמח להשתתפות שלכם בזום';
    assert.deepEqual(checkedBring(['השתתפות בזום'], text), []);
    assert.deepEqual(checkedBring(['כובע', 'השתתפות'], 'להביא כובע. השתתפות חובה'), ['כובע']);
    assert.deepEqual(bringList('להביא: מים, כובע'), ['מים', 'כובע']);
  });
});

describe('a chat you stopped following', () => {
  const p = { replyReminders: {}, importantChats: [], watchedGroups: ['a'], pickChannels: ['c'] };
  const item = (kind, chatId, status = 'new') => ({ kind, chatId, status, source: 'whatsapp' });
  it('takes its waiting cards with it and keeps the rest', () => {
    const items = [item('group_note', 'a'), item('group_event', 'b'), item('pick', 'c'), item('pick', 'd'), item('group_note', 'b', 'done')];
    assert.deepEqual(pruneUnchosen(items, p), [items[0], items[2], items[4]]);
  });
});

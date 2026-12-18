'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { suggestRemindAt, localStamp, parseStamp, offerEvent, offerNotes, canOffer, shouldAlertAccessLost } = require('../dist-electron/engine/inboxOffer.js');

const at = (s) => parseStamp(s);
const note = (due) => ({ kind: 'group_note', title: 'להביא מגפים', chatName: 'Class', source: 'whatsapp', due });
const event = (date, time) => ({ kind: 'group_event', title: 'Party', chatName: 'Class', source: 'whatsapp', event: { title: 'Party', date, time } });
const when = (item, now) => localStamp(suggestRemindAt(item, at(now)));

describe('what Hollo offers for a group item', () => {
  it('reminds the evening before, for an event and for a request with a day', () => {
    assert.equal(when(note('2026-12-17'), '2026-12-13 21:00'), '2026-12-16 19:00');
    assert.equal(when(event('2026-12-17', '11:00'), '2026-12-13 21:00'), '2026-12-16 19:00');
  });
  it('moves closer when the evening before has gone by', () => {
    assert.equal(when(event('2026-12-17', '11:00'), '2026-12-16 21:00'), '2026-12-17 10:00');
    assert.equal(when(event('2026-12-17', '9:30'), '2026-12-16 21:00'), '2026-12-17 08:30');
    assert.equal(when(note('2026-12-17'), '2026-12-16 21:00'), '2026-12-17 08:00');
    assert.equal(when(note('2026-12-17'), '2026-12-17 12:00'), '2026-12-17 13:00');
  });
  it('with no day: this evening, or tomorrow morning', () => {
    assert.equal(when(note(), '2026-12-13 12:00'), '2026-12-13 19:00');
    assert.equal(when(note(), '2026-12-13 21:00'), '2026-12-14 08:00');
  });
  it('never suggests a time that has passed', () => {
    for (const i of [note(), note('2026-12-13'), event('2026-12-13', '20:00'), event('2026-12-13', '23:59')]) {
      const now = at('2026-12-13 23:58');
      assert.ok(suggestRemindAt(i, now) > now);
    }
  });
  it('reads only real times', () => {
    assert.equal(parseStamp('2026-02-31 10:00'), null);
    assert.equal(parseStamp('tomorrow'), null);
    assert.equal(parseStamp('2026-12-17T19:00'), at('2026-12-17 19:00'));
  });
  it('offers the calendar only when there is a day', () => {
    assert.equal(offerEvent(note()), null);
    assert.deepEqual(offerEvent(note('2026-12-17')), { title: 'להביא מגפים', date: '2026-12-17', time: undefined });
    assert.equal(canOffer({ kind: 'pick' }), false);
    assert.equal(offerNotes({ ...note(), detail: 'x' }, 'WhatsApp'), 'x\nWhatsApp · Class');
  });
});

describe('WhatsApp access lost', () => {
  const base = { status: 'needs_access', hadChats: true, notify: true, quiet: false };
  it('alerts once, only when it could read before, and waits for quiet hours to end', () => {
    assert.equal(shouldAlertAccessLost(base), true);
    assert.equal(shouldAlertAccessLost({ ...base, alertedAt: 1 }), false);
    assert.equal(shouldAlertAccessLost({ ...base, hadChats: false }), false);
    assert.equal(shouldAlertAccessLost({ ...base, quiet: true }), false);
    assert.equal(shouldAlertAccessLost({ ...base, status: 'ok' }), false);
  });
});

describe('an event put on a calendar from chat', () => {
  const { addedEvent, remindAtForEvent } = require('../dist-electron/engine/inboxOffer.js');
  it('is read back from each calendar tool', () => {
    assert.deepEqual(addedEvent('calendar', 'add_event', { title: 'Dentist', start: '2026-12-23 17:15' }), { title: 'Dentist', date: '2026-12-23', time: '17:15' });
    assert.deepEqual(addedEvent('bayitos', 'add_event', { title: 'חווה', date: '2026-12-23', allDay: true }), { title: 'חווה', date: '2026-12-23' });
    assert.deepEqual(addedEvent('bayitos', 'add_event', { title: 'חוג', date: '2026-12-23', time: '9:30' }), { title: 'חוג', date: '2026-12-23', time: '09:30' });
    assert.deepEqual(addedEvent('google_workspace', 'create_event', { title: 'Call', start: '2026-12-23T10:00' }), { title: 'Call', date: '2026-12-23', time: '10:00' });
    assert.equal(addedEvent('reminders', 'remind_at', { text: 'x', at: '2026-12-23 10:00' }), null);
    assert.equal(addedEvent('calendar', 'add_event', { title: '', start: '2026-12-23' }), null);
  });
  it('gets its reminder at the same time a group card would pick', () => {
    assert.equal(localStamp(remindAtForEvent('2026-12-23', '17:15', at('2026-12-16 21:00'))), '2026-12-22 19:00');
    assert.equal(localStamp(remindAtForEvent('2026-12-17', '11:00', at('2026-12-16 21:00'))), '2026-12-17 10:00');
    assert.equal(localStamp(remindAtForEvent('2026-12-17', undefined, at('2026-12-16 21:00'))), '2026-12-17 08:00');
  });
});

it('a second message about the same event is seen as the same event', () => {
  const { likelySameEvent } = require('../dist-electron/engine/inboxOffer.js');
  assert.strictEqual(likelySameEvent('עדכון ילדים על שינוי מועד הפעילות בחווה', 'ביקור בחווה החקלאית בנהלל. להביא: מטריה, שם הילד/ה (כתיבה)'), true);
  assert.strictEqual(likelySameEvent('פעילות בחווה', 'ביקור בחווה. להביא: מגפיים'), true);
  assert.strictEqual(likelySameEvent('מסיבת חנוכה', 'ביקור בחווה. להביא: מגפיים'), false);
  assert.strictEqual(likelySameEvent('עדכון ילדים', 'עדכון ילדים על שינוי'), false);
  assert.strictEqual(likelySameEvent('Swim class party', 'Party at the pool'), true);
  assert.strictEqual(likelySameEvent('Bring: boots', 'Bring: boots'), false);
});

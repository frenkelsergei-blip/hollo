const assert = require('node:assert/strict');
const { test } = require('node:test');
const { staleReason, isRelevant, isPast, onCalendar, localYmd } = require('../dist-electron/engine/relevance');

// A fixed "now": 8 Dec 2026, 09:15 local time
const now = new Date(2026, 11, 8, 9, 15).getTime();
const H = 3600_000;
const ev = (date, time, extra = {}) => ({ kind: 'group_event', status: 'new', at: now - 20 * H, title: 'Football practice', event: { title: 'Football practice', date, time }, ...extra });

test('an event from yesterday is not offered any more', () => {
  assert.equal(staleReason(ev('2026-12-07', '17:00'), now), 'past');
  assert.equal(staleReason(ev('2026-12-07'), now), 'past');
});

test('today and later events stay, until an hour after they start', () => {
  assert.equal(isRelevant(ev('2026-12-08', '17:00'), now), true);
  assert.equal(isRelevant(ev('2026-12-08'), now), true); // no time: all day
  assert.equal(isRelevant(ev('2026-12-08', '08:30'), now), true); // started 45 min ago
  assert.equal(staleReason(ev('2026-12-08', '07:00'), now), 'past');
  assert.equal(isRelevant(ev('2026-12-20', '10:00'), now), true);
});

test('an event already on the calendar that day is handled', () => {
  const cal = [{ title: 'Football practice (rain plan)', date: '2026-12-09' }, { title: 'Dentist', date: '2026-12-10' }];
  assert.equal(staleReason(ev('2026-12-09', '17:00'), now, cal), 'on_calendar');
  assert.equal(isRelevant(ev('2026-12-10', '17:00'), now, cal), true);
  assert.equal(onCalendar({ title: 'Dentist', date: '2026-12-11' }, cal), false);
  assert.equal(onCalendar({ title: 'אימון חלופי', date: '2026-12-09' }, [{ title: 'אימון חלופי (בגלל גשם)', date: '2026-12-09' }]), true);
});

test('dismissed or done items are handled', () => {
  assert.equal(staleReason(ev('2026-12-20', '10:00', { status: 'dismissed' }), now), 'handled');
});

test('notes, posts and reply reminders age out', () => {
  assert.equal(isRelevant({ kind: 'group_note', status: 'new', at: now - 2 * 24 * H, title: 'Bring a coat' }, now), true);
  assert.equal(staleReason({ kind: 'group_note', status: 'new', at: now - 6 * 24 * H, title: 'Bring a coat' }, now), 'old');
  assert.equal(staleReason({ kind: 'group_note', status: 'new', at: now - H, title: 'Pay for the trip', due: '2026-12-07' }, now), 'past');
  assert.equal(isRelevant({ kind: 'group_note', status: 'new', at: now - 6 * 24 * H, title: 'Pay', due: '2026-12-15' }, now), true);
  assert.equal(staleReason({ kind: 'pick', status: 'new', at: now - 50 * H, title: 'A deal' }, now), 'old');
  assert.equal(isRelevant({ kind: 'pick', status: 'new', at: now - 5 * H, title: 'A deal' }, now), true);
  assert.equal(isRelevant({ kind: 'reply_nudge', status: 'new', at: now - 2 * 24 * H, title: 'Waiting' }, now), true);
  assert.equal(staleReason({ kind: 'reply_nudge', status: 'new', at: now - 8 * 24 * H, title: 'Waiting' }, now), 'old');
});

test('isPast and localYmd', () => {
  assert.equal(localYmd(now), '2026-12-08');
  assert.equal(isPast(undefined, undefined, now), false);
  assert.equal(isPast('2026-12-09', '00:00', now), false);
});

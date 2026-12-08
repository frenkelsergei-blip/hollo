const assert = require('node:assert/strict');
const { test } = require('node:test');
const { findNoise, expiredNoise, buildThreads, parseThreadNotes, applyNotes, sittings, needsNotes, threadContextBlock, resumeChips, NOISE_KEEP_MS } = require('../dist-electron/engine/chatThreads');
const { parseChatQuery, searchChats } = require('../dist-electron/engine/chatSearch');

// 8 Dec 2026, 16:00 local
const now = new Date(2026, 11, 8, 16, 0).getTime();
const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;
let n = 0;
const u = (content, at, extra = {}) => ({ id: `u${++n}`, role: 'user', content, timestamp: at, ...extra });
const a = (content, at, extra = {}) => ({ id: `a${++n}`, role: 'assistant', content, timestamp: at, ...extra });
const conv = (id, messages, extra = {}) => ({ id, title: 'New Conversation', createdAt: messages[0]?.timestamp || now, updatedAt: now, messages, ...extra });

test('a stopped message nobody answered is noise, an answered one never is', () => {
  const stopped = u('what was the name of', now - H, { stopped: true });
  const answeredStop = u('plan the trip', now - H, { stopped: true });
  const c = conv('c1', [stopped, u('what was the name of that hotel in Athens', now - H + MIN), a('Hotel Plaka.', now - H + 2 * MIN), answeredStop, a('Sure.', now - H + 3 * MIN)]);
  const found = findNoise([c], now);
  assert.deepEqual(found.map((f) => [f.msgId, f.why]), [[stopped.id, 'stopped']]);
});

test('the same message sent twice: the unanswered first copy goes', () => {
  const first = u('book a table for 8 at 20:00', now - 2 * H);
  const second = u('book a table for 8 at 20:00', now - 2 * H + 30_000);
  const c = conv('c2', [first, second, a('Done.', now - 2 * H + MIN)]);
  assert.deepEqual(findNoise([c], now).map((f) => [f.msgId, f.why]), [[first.id, 'sent_twice']]);
});

test('"test" and its answer are noise; fresh messages and pictures are left alone', () => {
  const t = u('test', now - H);
  const r = a('I hear you!', now - H + 5000);
  const fresh = u('test', now - 2 * MIN);
  const pic = u('', now - H, { images: [{ id: 'p', thumb: '' }] });
  const found = findNoise([conv('c3', [t, r, pic, fresh])], now);
  assert.deepEqual(found.map((f) => [f.msgId, f.why]), [[t.id, 'test'], [r.id, 'test_reply']]);
});

test('messages you restored (keep) are never tidied again; tidied ones expire after 30 days', () => {
  const kept = u('test', now - H, { keep: true });
  assert.equal(findNoise([conv('c4', [kept])], now).length, 0);
  const old = u('x', now - 40 * D, { noise: { at: now - NOISE_KEEP_MS - D, why: 'stray' } });
  const recent = u('y', now - 2 * D, { noise: { at: now - 2 * D, why: 'stray' } });
  assert.deepEqual(expiredNoise([conv('c5', [old, recent])], now).map((x) => x.msgId), [old.id]);
});

test('questions are gathered into stories by topic, across chats and days', () => {
  const c1 = conv('main', [
    u('we want to go to Athens in June', now - 9 * D, { topic: 'Athens Trip' }), a('Nice!', now - 9 * D + MIN),
    u('how much are flights?', now - 9 * D + 2 * MIN), a('About $300.', now - 9 * D + 3 * MIN), // no topic: carries the last one
    u('what to cook for the party', now - 3 * D, { topic: 'Holiday Party' }), a('Pasta salad.', now - 3 * D + MIN),
    u('stopped', now - 2 * D, { noise: { at: now, why: 'stopped' } }),
  ]);
  const c2 = conv('side', [u('Plaka or Koukaki?', now - 5 * D, { topic: 'athens trip' }), a('Koukaki is quieter.', now - 5 * D + MIN)]);
  const threads = buildThreads([c1, c2], [], now);
  assert.equal(threads.length, 2);
  const athens = threads.find((t) => /athens/i.test(t.title));
  assert.equal(athens.refs.length, 3);
  assert.equal(sittings(athens), 2);
  assert.equal(threads[0].title, 'Holiday Party'); // newest first
  // a second pass keeps ids and notes
  const noted = threads.map((t) => (t.id === athens.id ? { ...t, title: 'Athens trip in June', summary: '14–18 June' } : t));
  const again = buildThreads([c1, c2], noted, now);
  const same = again.find((t) => t.id === athens.id);
  assert.equal(same.title, 'Athens trip in June');
  assert.equal(same.summary, '14–18 June');
});

test('a message you sent while continuing a story joins it, whatever its topic', () => {
  const c1 = conv('main', [u('trip to Athens', now - 9 * D, { topic: 'Athens Trip' })]);
  const [t] = buildThreads([c1], [], now);
  c1.messages.push(u('did Zip find anything?', now - H, { topic: 'Flights', threadId: t.id }));
  const threads = buildThreads([c1], [t], now);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].refs.length, 2);
});

test('stories that share a person are linked; the model\'s notes are parsed and merged', () => {
  const c = conv('main', [u('Athens', now - 4 * D, { topic: 'Athens' }), u('gift for Dana', now - 3 * D, { topic: 'Birthday' }), u('passport', now - 2 * D, { topic: 'Passport' })]);
  let threads = buildThreads([c], [], now);
  threads = threads.map((t) => (t.title === 'Athens' ? { ...t, people: ['Dana'] } : t.title === 'Birthday' ? { ...t, people: ['dana'] } : t));
  threads = buildThreads([c], threads, now);
  const athens = threads.find((t) => t.title === 'Athens');
  const bday = threads.find((t) => t.title === 'Birthday');
  assert.deepEqual(athens.links, [{ threadId: bday.id, why: 'also with dana' }]);
  assert.equal(threads.find((t) => t.title === 'Passport').links.length, 0);

  const notes = parseThreadNotes('<think>hm</think> Sure: {"title":"Athens trip in June","summary":"14–18 June, under $250.","people":["Dana"],"tags":["#Travel"],"open":[{"text":"Book the flight","why":"Zip found $236"}],"done":[]}');
  assert.equal(notes.title, 'Athens trip in June');
  assert.deepEqual(notes.tags, ['travel']);
  let t = applyNotes(athens, notes, now);
  assert.equal(t.open.length, 1);
  assert.equal(t.summarizedRefs, t.refs.length);
  // the same open thing is not added twice; one the model says is done gets ticked
  t = applyNotes(t, { ...notes, open: [{ text: 'book the flight' }], done: ['Book the flight'] }, now);
  assert.equal(t.open.length, 1);
  assert.equal(t.open[0].done, true);
  assert.equal(parseThreadNotes('no json here'), null);
  assert.equal(parseThreadNotes('{"title": 5}').title, undefined);
});

test('notes are written only for stories that grew and have gone quiet', () => {
  const c = conv('main', [u('a', now - 2 * H, { topic: 'A' }), u('b', now - 5 * MIN, { topic: 'B' })]);
  const threads = buildThreads([c], [], now);
  assert.deepEqual(needsNotes(threads, now).map((t) => t.title), ['A']);
  const done = threads.map((t) => ({ ...t, summarizedRefs: t.refs.length }));
  assert.equal(needsNotes(done, now).length, 0);
});

test('continuing a story gives the model its notes and the earlier exchanges', () => {
  const c = conv('main', [u('Plaka or Koukaki?', now - 5 * D, { topic: 'Athens' }), a('Koukaki is quieter.', now - 5 * D + MIN)]);
  const [t0] = buildThreads([c], [], now);
  const t = { ...t0, summary: 'Leaning to Koukaki.', people: ['Dana'], open: [{ id: 'o', text: 'Book the flight', at: now }] };
  const block = threadContextBlock(t, [c]);
  assert.match(block, /Leaning to Koukaki/);
  assert.match(block, /User: Plaka or Koukaki\?/);
  assert.match(block, /Assistant: Koukaki is quieter/);
  assert.match(block, /- Book the flight/);
  assert.deepEqual(resumeChips(t), ['Dana', '1 thing open', '1 chat']);
});

test('search: words, people and dates together', () => {
  const q = parseChatQuery('Dana last week', now);
  assert.deepEqual(q.words, ['dana']);
  assert.equal(q.when, 'last week');
  assert.ok(q.from < q.to && q.to <= now);
  assert.equal(parseChatQuery('מה דיברנו אתמול על הטיסה', now).when, 'yesterday');

  const lastWeek = q.from + D;
  const c = conv('main', [
    u('party plan: you bring pasta', lastWeek, { topic: 'Party' }), a('Noted, Dana takes the kids at 11.', lastWeek + MIN),
    u('flights to Athens', now - H, { topic: 'Athens' }), a('Zip found $236.', now - H + MIN),
  ]);
  let threads = buildThreads([c], [], now);
  threads = threads.map((t) => (t.title === 'Party' ? { ...t, people: ['Dana'] } : t));
  const r = searchChats(threads, [c], q);
  assert.deepEqual(r.people, ['Dana']);
  // the question (in a Dana story) and the answer that names Dana, both last week; nothing from today
  assert.equal(r.hits.length, 2);
  assert.ok(r.hits.every((h) => h.at < q.to));
  assert.equal(searchChats(threads, [c], parseChatQuery('athens', now)).hits.length, 1);
  assert.equal(searchChats(threads, [c], parseChatQuery('', now)).hits.length, 0);
});

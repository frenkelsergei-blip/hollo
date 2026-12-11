// Meetings plugin: the pure parts (electron/engine/meetingNotes.ts). Run: npm run test:meetings
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../dist-electron/engine/meetingNotes');
const { BUILTIN_PLUGINS, pluginHiddenViews, pluginBlockingAction } = require('../dist-electron/engine/plugins');
const { PHONE_METHODS, MAC_ONLY_METHODS } = require('../dist-electron/engine/phoneAccess');

const RATE = 16000;
const tone = (sec, amp = 0.3) => Int16Array.from({ length: Math.round(sec * RATE) }, (_, i) => Math.round(Math.sin(i / 7) * amp * 32767));
const join = (...parts) => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

test('wav header: 16 kHz mono 16-bit, sizes right', () => {
  const pcm = tone(1);
  const wav = m.wavFromPcm(pcm);
  assert.equal(wav.length, 44 + pcm.length * 2);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), pcm.length * 2);
});

test('a piece is cut at the quiet moment, not mid-word', () => {
  // 22 s of speech, 0.6 s of silence, then more speech
  const pcm = join(tone(22), new Int16Array(0.6 * RATE), tone(10));
  const cut = m.findCut(pcm, 18, 28);
  assert.ok(cut > 22 * RATE && cut < 22.6 * RATE, `cut at ${cut / RATE}s`);
  assert.equal(m.findCut(tone(10), 18, 28), -1, 'too short: wait for more');
});

test('an import is split into pieces that cover it all, none longer than the max', () => {
  const pcm = join(tone(20), new Int16Array(RATE / 2), tone(25), new Int16Array(RATE / 2), tone(30));
  const chunks = m.planChunks(pcm.length, pcm, 18, 28);
  assert.equal(chunks[0][0], 0);
  assert.equal(chunks.at(-1)[1], pcm.length);
  for (let i = 1; i < chunks.length; i++) assert.equal(chunks[i][0], chunks[i - 1][1]);
  for (const [a, b] of chunks) assert.ok(b - a <= 28 * RATE);
});

test('silence is not sent to speech recognition', () => {
  assert.ok(m.isSilent(new Int16Array(RATE)));
  assert.ok(!m.isSilent(tone(1)));
});

test('transcript lines carry a clock and keep time order', () => {
  const t = m.transcriptText([{ at: 65, text: 'second' }, { at: 3, text: 'first ' }, { at: 3700, text: 'late' }, { at: 10, text: '  ' }]);
  assert.equal(t, '[00:03] first\n[01:05] second\n[1:01:40] late');
});

test('main language: Hebrew vs English', () => {
  assert.equal(m.mainLanguage('סיכמנו שדנה שולחת את ההצעה עד יום חמישי'), 'he');
  assert.equal(m.mainLanguage('We agreed Dana sends the proposal by Thursday'), 'en');
  assert.equal(m.mainLanguage('דיברנו על ה-API של Stripe ועל ה-deploy'), 'he');
});

test('long transcripts are split at line ends', () => {
  const text = Array.from({ length: 400 }, (_, i) => `[00:${String(i % 60).padStart(2, '0')}] line number ${i} with some words`).join('\n');
  const parts = m.splitForSummary(text, 3000);
  assert.ok(parts.length > 3);
  assert.ok(parts.every((p) => p.length <= 3000));
  assert.equal(parts.join('\n'), text);
});

test('parseSummary: fenced JSON, trailing commas, string items, junk', () => {
  const raw = 'Sure! ```json\n{"title":"Pricing sync","summary":"We set prices.","decisions":["Keep $10 plan",],"actionItems":["Send deck",{"text":"Call Dana","owner":"Sergei","due":"Thursday"},{"text":""}],"people":["Dana"],"facts":["Dana leads sales"],}\n```';
  const s = m.parseSummary(raw);
  assert.equal(s.title, 'Pricing sync');
  assert.deepEqual(s.decisions, ['Keep $10 plan']);
  assert.deepEqual(s.actionItems, [{ text: 'Send deck' }, { text: 'Call Dana', owner: 'Sergei', due: 'Thursday' }]);
  assert.equal(m.parseSummary('no json here'), null);
  assert.equal(m.parseSummary('{"title":"x","summary":""}'), null, 'no summary = no notes');
  assert.equal(m.parseSummary(null), null);
});

test('reminder titles carry owner and due date', () => {
  assert.equal(m.reminderTitle({ text: 'Send the deck' }), 'Send the deck');
  assert.equal(m.reminderTitle({ text: 'Call Dana', owner: 'Sergei', due: 'Thu' }), 'Call Dana (Sergei, Thu)');
});

test('note file names are safe on Windows and macOS', () => {
  const at = new Date(2026, 11, 7, 14, 5).getTime();
  assert.equal(m.meetingFileName({ startedAt: at, title: 'Q1: plan / budget?' }), '2026-12-07 1405 Q1 plan budget.md');
  assert.equal(m.meetingFileName({ startedAt: at, title: 'פגישה עם דנה' }), '2026-12-07 1405 פגישה עם דנה.md');
  assert.equal(m.meetingFileName({ startedAt: at, title: '  ...  ' }), '2026-12-07 1405 Meeting.md');
});

test('the note: frontmatter, sections in the meeting language, tasks as checkboxes, transcript last', () => {
  const rec = {
    id: 'mtg-a', title: 'סנכרון', source: 'live', status: 'done', startedAt: Date.UTC(2026, 11, 7, 12), duration: 1800, transcribed: 1800, lang: 'he',
    summary: { title: 'סנכרון', summary: 'דיברנו על המחירים.', decisions: ['להשאיר מחיר'], actionItems: [{ text: 'לשלוח מצגת', added: true }, { text: 'להתקשר לדנה', owner: 'סרגיי' }], people: ['דנה'], facts: [] },
  };
  const note = m.renderMeetingNote(rec, '[00:01] שלום');
  assert.match(note, /^---\ntype: meeting\n/);
  assert.match(note, /duration_min: 30/);
  assert.match(note, /## סיכום\n\nדיברנו על המחירים\./);
  assert.match(note, /- \[x\] לשלוח מצגת/);
  assert.match(note, /- \[ \] להתקשר לדנה \(סרגיי\)/);
  assert.match(note, /\[\[דנה\]\]/);
  assert.ok(note.indexOf('## תמלול') > note.indexOf('## משימות'));
});

test('brain facts: the meeting itself plus its lasting facts, short enough for a memory', () => {
  const rec = { id: 'x', title: 'Sync', source: 'live', status: 'done', startedAt: Date.UTC(2026, 11, 7), duration: 60, transcribed: 60,
    summary: { title: 'Sync', summary: 'S'.repeat(700), decisions: ['A'], actionItems: [], people: [], facts: ['Dana leads sales', 'Launch is March 3'] } };
  const facts = m.brainFacts(rec);
  assert.equal(facts.length, 3);
  assert.match(facts[0].title, /^Meeting 2026-12-07: Sync/);
  assert.ok(facts.every((f) => f.content.length <= 600 && f.title.length <= 80));
  assert.deepEqual(m.brainFacts({ ...rec, summary: undefined }), []);
});

test('imports: audio files, files still syncing, titles from file names', () => {
  assert.ok(m.isAudioFile('Call with Dana.M4A'));
  assert.ok(!m.isAudioFile('notes.txt'));
  assert.ok(m.isPartialFile('.Recording.m4a.icloud'));
  assert.ok(m.isPartialFile('meeting.m4a.part'));
  assert.ok(!m.isPartialFile('meeting.m4a'));
  assert.equal(m.titleFromFile('2026-12-07 14-30 call with Dana.m4a'), 'call with Dana');
  assert.equal(m.titleFromFile('20261207_143000_weekly_sync.mp3'), 'weekly sync');
  assert.equal(m.titleFromFile('New Recording 12.m4a'), 'New Recording 12');
});

test('iPhone call notes: a transcript is used, an audio-only note is not', () => {
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
  assert.equal(m.callNoteTranscript('Call with Dana', `Call with Dana\n￼\n${words}`), words);
  assert.equal(m.callNoteTranscript('Call with Dana', 'Call with Dana\n￼\n'), null);
});

test('settings default to private: nothing to the cloud, audio not kept', () => {
  const s = m.meetingSettings(undefined);
  assert.equal(s.allowCloudTranscription, false);
  assert.equal(s.allowCloudSummary, false);
  assert.equal(s.keepAudio, false);
  assert.equal(s.systemAudio, true);
  assert.equal(m.meetingSettings({ keepAudio: true }).keepAudio, true);
});

test('the plugin: its screen hides when off, its chat actions are blocked, its phone methods are allowed', () => {
  const p = BUILTIN_PLUGINS.find((x) => x.id === 'meetings');
  assert.ok(p, 'meetings plugin is built in');
  assert.deepEqual(pluginHiddenViews({ plugins: { meetings: false }, pluginsAdded: ['meetings'] }, BUILTIN_PLUGINS).includes('meetings'), true);
  assert.equal(pluginHiddenViews({ plugins: {}, pluginsAdded: ['meetings'] }, BUILTIN_PLUGINS).includes('meetings'), false);
  assert.equal(pluginBlockingAction({ plugins: { meetings: false }, pluginsAdded: ['meetings'] }, 'meetings', 'search_meetings', BUILTIN_PLUGINS)?.id, 'meetings');
  for (const method of p.phoneMethods) assert.ok(PHONE_METHODS.has(method), method);
  for (const method of ['meetingsSettings', 'meetingsReadFile', 'meetingsPickFiles', 'meetingsDelete', 'meetingsAddTasks']) assert.ok(MAC_ONLY_METHODS.has(method), method);
});

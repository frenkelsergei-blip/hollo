const assert = require('node:assert/strict');
const { test } = require('node:test');

const mock = (p, exports) => { require.cache[require.resolve(p)] = { exports }; };
mock('../dist-electron/store', { getStore: () => ({ getState: () => ({ connectorConfigs: {}, conversations: [] }), updateState: () => undefined }) });
mock('../dist-electron/engine/providers', { buildExecEnv: () => process.env, resolveCliBinary: () => null });
mock('../dist-electron/engine/codingJobs', { onJobFinished: () => undefined });
mock('../dist-electron/voice/stt', { transcribeSpeech: async () => ({ ok: false }) });
const { pairCodeOf, toPlainText, chunkText, jobReport } = require('../dist-electron/engine/telegramChat');

test('pairing accepts /pair and the /start deep link, nothing else', () => {
  assert.equal(pairCodeOf('/pair 123456'), '123456');
  assert.equal(pairCodeOf('/start@HolloBot 654321'), '654321');
  assert.equal(pairCodeOf('/pair 12345'), null);
  assert.equal(pairCodeOf('hello 123456'), null);
});

test('chat Markdown becomes clean Telegram text', () => {
  assert.equal(toPlainText('**Hi** see [docs](https://x.y/z)\n- one\n## Title'), 'Hi see docs (https://x.y/z)\n• one\nTitle');
});

test('long replies split under the limit, at line breaks', () => {
  const text = Array.from({ length: 300 }, (_, i) => `line ${i} ${'x'.repeat(20)}`).join('\n');
  const parts = chunkText(text, 1000);
  assert.ok(parts.length > 5);
  assert.ok(parts.every((p) => p.length <= 1000));
  assert.equal(parts.join('\n'), text);
});

test('a finished job reports branch, summary and changes', () => {
  const r = jobReport({ status: 'done', project: 'Hollo', task: 'תוסיף כפתור', branch: 'orion/x-1207-0900', summary: '**הוספתי** כפתור', changes: '1 file changed', steps: [] });
  assert.match(r, /^✅ סיים: Hollo/);
  assert.match(r, /orion\/x-1207-0900/);
  assert.match(r, /הוספתי כפתור/);
  assert.match(r, /1 file changed/);
});

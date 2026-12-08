const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const stats = require('../dist-electron/engine/usageStats');
const log = require('../dist-electron/engine/usageLog');
const { absorbUsage, invokeModel } = require('../dist-electron/engine/providers');

const DAY = 86_400_000;
const ev = (o) => ({ at: Date.now(), provider: 'lmstudio', model: 'google/gemma-4-12b', feature: 'chat', kind: 'text', tokensIn: 1000, tokensOut: 100, latencyMs: 1000, ok: true, costUsd: 0, ...o });

test('prices: local and free models are $0, subscriptions show what the API would cost', () => {
  assert.deepEqual(stats.priceCall(ev({})), { costUsd: 0 });
  assert.equal(stats.priceCall(ev({ provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' })).costUsd, 0);
  // Sonnet: $2 in / $10 out per million
  const sonnet = stats.priceCall(ev({ provider: 'claude', model: 'sonnet', tokensIn: 1e6, tokensOut: 1e5 }));
  assert.equal(sonnet.costUsd.toFixed(2), '3.00');
  const plan = stats.priceCall(ev({ provider: 'claude', model: 'claude-cli', tokensIn: 1e6, tokensOut: 0, viaPlan: true }));
  assert.equal(plan.costUsd, 0);
  assert.ok(plan.apiCostUsd > 0);
  assert.equal(stats.priceCall(ev({ provider: 'gemini', model: 'gemini-2.5-flash', tokensIn: 1e6, tokensOut: 1e6 })).costUsd.toFixed(2), '2.80');
  // unknown cloud model: unpriced, never guessed
  assert.equal(stats.priceCall(ev({ provider: 'codex', model: 'some-new-model' })).costUsd, 0);
  // speech
  assert.equal(stats.priceCall(ev({ provider: 'azure', kind: 'tts', chars: 1e6, tokensIn: 0, tokensOut: 0 })).costUsd, 15);
  assert.equal(stats.priceCall(ev({ provider: 'whisper', kind: 'stt', audioSec: 3600, tokensIn: 0, tokensOut: 0 })).costUsd, 0);
});

test('token estimate counts Hebrew denser than English', () => {
  assert.equal(stats.estimateTokens(''), 0);
  assert.equal(stats.estimateTokens('a'.repeat(400)), 100);
  assert.equal(stats.estimateTokens('ש'.repeat(250)), 100);
});

test('model names read nicely', () => {
  assert.equal(stats.modelLabel('google/gemma-4-12b'), 'Gemma 4 12B');
  assert.equal(stats.modelLabel('claude-sonnet-5-5'), 'Claude Sonnet 5.5');
  assert.equal(stats.modelLabel('sonnet'), 'Claude Sonnet');
  assert.equal(stats.modelLabel('gemini-2.5-flash'), 'Gemini 2.5 Flash');
  assert.equal(stats.modelLabel('gpt-4.1-mini'), 'GPT-4.1 Mini');
  assert.equal(stats.modelLabel('claude-cli'), 'Claude Code');
  assert.equal(stats.displayModel({ provider: 'azure', model: 'he-IL-HilaNeural', kind: 'tts' }), 'Azure voices');
});

test('token counts are read from every provider shape', () => {
  const m1 = {}; absorbUsage(m1, { message: { content: 'x' }, prompt_eval_count: 120, eval_count: 30, done: true });
  assert.deepEqual(m1, { in: 120, out: 30 });
  const m2 = {}; absorbUsage(m2, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 7 } });
  assert.deepEqual(m2, { in: 50, out: 7 });
  // Anthropic stream: message_start then message_delta (input stays)
  const m3 = {};
  absorbUsage(m3, { type: 'message_start', message: { usage: { input_tokens: 900, cache_read_input_tokens: 100, output_tokens: 1 } } });
  absorbUsage(m3, { type: 'message_delta', usage: { output_tokens: 44 } });
  assert.deepEqual(m3, { in: 1000, out: 44 });
  const m4 = {}; absorbUsage(m4, { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2 } });
  assert.deepEqual(m4, { in: 10, out: 7 });
  // Codex agent closing line
  const m5 = {}; absorbUsage(m5, { type: 'turn.completed', usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 300 } });
  assert.deepEqual(m5, { in: 2000, out: 300 });
});

test('week / month bounds and the comparison with the period before', () => {
  const now = new Date(2026, 11, 9, 15, 0).getTime(); // Wed 9 Dec 2026
  const sun = stats.periodBounds('week', now, 0, 0);
  assert.equal(new Date(sun.start).getDay(), 0);
  assert.equal(new Date(sun.start).getDate(), 6);
  assert.equal(new Date(stats.periodBounds('week', now, 0, 1).start).getDate(), 7);
  const month = stats.periodBounds('month', now, 1);
  assert.equal(new Date(month.start).getMonth(), 10);
  assert.equal(new Date(month.end).getMonth(), 11);
  const day = stats.periodBounds('day', now, 0);
  assert.equal(day.end - day.start, DAY);
});

test('the report: shares by model, feature and route, local share and steps', () => {
  const now = new Date(2026, 11, 9, 15, 0).getTime();
  const at = now - 3600_000;
  const events = [
    ev({ at }), ev({ at }), ev({ at, feature: 'watches' }),
    ev({ at, provider: 'claude', model: 'sonnet', tokensIn: 10000, tokensOut: 1000, step: 'escalation', route: 'research', costUsd: 0.03 }),
    ev({ at: at - 7 * DAY }), // last week, same time
    ev({ at: at - 40 * DAY }), // outside both
  ];
  const r = stats.buildUsageReport(events, { range: 'week', now, weekStart: 0 });
  assert.equal(r.label, 'This week');
  assert.equal(r.totals.calls, 4);
  assert.equal(r.previous.calls, 1);
  assert.equal(r.totals.localCalls, 3);
  assert.equal(r.models[0].label, 'Gemma 4 12B');
  assert.equal(r.models[0].share, 0.75);
  assert.equal(r.features.find((f) => f.key === 'chat').calls, 3);
  assert.equal(r.routes[0].featureLabel, 'Chat');
  assert.equal(r.steps.escalation, 1);
  assert.equal(r.categories[0].key, 'research');
  assert.ok(r.totals.localSavedUsd > 0);
  assert.equal(r.buckets.length, 7);
  assert.equal(r.buckets.reduce((s, b) => s + b.calls, 0), 4);
  const dayReport = stats.buildUsageReport(events, { range: 'day', now });
  assert.equal(dayReport.buckets.length, 24);
  assert.equal(dayReport.buckets[14].calls, 4);
  assert.match(stats.usageCsv(events).split('\n')[0], /^time,provider,model,feature/);
});

test('the log: tags from withUsage, file per month, nothing from the conversation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-usage-'));
  log.initUsageLog(dir);
  await log.withUsage({ feature: 'brief' }, async () => {
    await new Promise((r) => setTimeout(r, 5));
    log.recordModelCall({ provider: 'gemini', model: 'gemini-2.5-flash', inputText: 'my secret question', outputText: 'a private answer', usage: { in: 40, out: 12 }, latencyMs: 800, ok: true });
  });
  log.withUsage({ feature: 'watches' }, () => log.withUsage({ step: 'fallback' }, () =>
    log.recordModelCall({ provider: 'lmstudio', model: 'google/gemma-4-12b', inputText: 'x'.repeat(400), outputText: 'y'.repeat(40), latencyMs: 300, ok: true })));
  log.flushUsageLog();
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1);
  assert.match(files[0], /^\d{4}-\d{2}\.jsonl$/);
  const raw = fs.readFileSync(path.join(dir, files[0]), 'utf8');
  assert.ok(!raw.includes('secret') && !raw.includes('private'));
  const rows = log.readUsage(0);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].feature, 'brief');
  assert.equal(rows[0].tokensIn, 40);
  assert.ok(!rows[0].estimated);
  assert.ok(rows[0].costUsd > 0);
  assert.equal(rows[1].feature, 'watches');
  assert.equal(rows[1].step, 'fallback');
  assert.equal(rows[1].tokensIn, 100);
  assert.equal(rows[1].estimated, true);
  const report = log.usageReport({ range: 'day' });
  assert.equal(report.totals.calls, 2);
  assert.equal(report.empty, false);
});

test('a real call through invokeModel lands in the log with the tokens the model reported', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-usage-'));
  log.initUsageLog(dir);
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (JSON.parse(body).model === 'broken') { res.statusCode = 500; return res.end('{"error":"boom"}'); }
      res.end(JSON.stringify({ message: { content: 'Hi there' }, prompt_eval_count: 321, eval_count: 9, done: true }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const creds = { ollamaUrl: url };
  try {
    const out = await log.withUsage({ feature: 'helpers' }, () =>
      invokeModel({ id: 'ollama:qwen', provider: 'ollama', modelName: 'qwen3.5:9b', displayName: 'Qwen' }, [{ role: 'user', content: 'hello' }], creds));
    assert.equal(out.text, 'Hi there');
    await assert.rejects(() => invokeModel({ id: 'ollama:broken', provider: 'ollama', modelName: 'broken', displayName: 'B' }, [{ role: 'user', content: 'hello' }], creds));
  } finally {
    server.close();
  }
  log.flushUsageLog();
  const rows = log.readUsage(0);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].provider, rows[0].feature, rows[0].tokensIn, rows[0].tokensOut, rows[0].costUsd, rows[0].ok], ['ollama', 'helpers', 321, 9, 0, true]);
  assert.equal(rows[1].ok, false);
  assert.match(rows[1].error, /HTTP 500/);
});

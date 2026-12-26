// LM Studio refuses to load the best model (another model holds the memory): the loaded one answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { invokeModel, clearLmStudioLoadFailures, onMemoryRefusal, setMemoryRetryWaits } = require('../dist-electron/engine/providers');
setMemoryRetryWaits([5, 10, 15]);

function fakeLmStudio({ loaded = ['google/gemma-4-12b'] } = {}) {
  const asked = [];
  const loads = [];
  const loadedSet = new Set(loaded);
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'qwen/qwen3.5-9b' }, { id: 'google/gemma-4-12b' }, { id: 'text-embedding-nomic' }] }));
      if (req.url === '/api/v0/models') {
        return res.end(JSON.stringify({
          data: ['openai/gpt-oss-20b', 'qwen/qwen3.5-9b', 'google/gemma-4-12b'].map((id) => ({
            id,
            state: loadedSet.has(id) ? 'loaded' : 'not-loaded',
          })),
        }));
      }
      const { model } = JSON.parse(body);
      // Hollo loads a model to keep it loaded: refused like a chat request that would load it
      if (req.url === '/api/v1/models/load') {
        loads.push(model);
        if (model === 'qwen/qwen3.5-9b') {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: { message: 'Failed to load model "qwen/qwen3.5-9b". Error: Model loading was stopped due to insufficient system resources.' } }));
        }
        loadedSet.add(model);
        return res.end(JSON.stringify({ instance_id: model, status: 'loaded' }));
      }
      asked.push(model);
      if (model === 'qwen/qwen3.5-9b') {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: 'Failed to load model "qwen/qwen3.5-9b". Error: Model loading was stopped due to insufficient system resources.' } }));
      }
      res.end(JSON.stringify({ choices: [{ message: { content: `hello from ${model}` } }] }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, asked, loads, url: `http://127.0.0.1:${server.address().port}` })));
}

const best = { id: 'lmstudio:local', provider: 'lmstudio', modelName: 'local-model', tier: 'local', enabled: true };
const msgs = [{ role: 'user', content: 'hi' }];

test('an already-loaded chat model answers directly without forcing a memory-failing swap', async () => {
  clearLmStudioLoadFailures();
  const { server, asked, url } = await fakeLmStudio({ loaded: ['google/gemma-4-12b'] });
  try {
    const first = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(first.text, 'hello from google/gemma-4-12b');
    assert.deepEqual(asked, ['google/gemma-4-12b']);
  } finally {
    server.close();
  }
});

test('when nothing is loaded and the best model cannot load, no other model is loaded in its place', async () => {
  clearLmStudioLoadFailures();
  const { server, asked, loads, url } = await fakeLmStudio({ loaded: [] });
  try {
    await assert.rejects(invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low'), /Failed to load model/);
    assert.deepEqual(asked, ['qwen/qwen3.5-9b'], 'gpt-oss is not loaded at its full context instead');
    assert.deepEqual(loads, ['qwen/qwen3.5-9b'], 'asked to load once, not loaded in its place either');
  } finally {
    server.close();
  }
});

test('a model that cannot load gives way to one already in memory', () => {
  assert.deepEqual(onMemoryRefusal('qwen/qwen3.5-9b', new Set(['google/gemma-4-12b']), 0, 'google/gemma-4-12b'), { switchTo: 'google/gemma-4-12b' });
  assert.deepEqual(onMemoryRefusal('qwen/qwen3.5-9b', new Set(), 0, 'openai/gpt-oss-20b'), {});
  assert.deepEqual(onMemoryRefusal('qwen/qwen3.5-9b', null, 0, 'openai/gpt-oss-20b'), {});
});

test('a loaded model that refuses a prompt for memory is asked again, three times, never swapped', () => {
  const loaded = new Set(['qwen/qwen3.5-9b']);
  assert.deepEqual([0, 1, 2, 3].map((t) => onMemoryRefusal('qwen/qwen3.5-9b', loaded, t, 'openai/gpt-oss-20b')), [{ retryAfterMs: 5 }, { retryAfterMs: 10 }, { retryAfterMs: 15 }, {}]);
});

test('a model named by the user is not swapped', async () => {
  clearLmStudioLoadFailures();
  const { server, url } = await fakeLmStudio();
  try {
    const named = { ...best, id: 'lmstudio:qwen3.5-9b', modelName: 'qwen/qwen3.5-9b' };
    await assert.rejects(invokeModel(named, msgs, { lmstudioUrl: url }, [], 'low'), /Failed to load model/);
  } finally {
    server.close();
  }
});

// Memory is tight for a moment (another local model is starting): the loaded model refuses the prompt, then answers
function tightLmStudio({ streamed, refusals }) {
  const log = [];
  let left = refusals;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const ids = ['openai/gpt-oss-20b', 'qwen/qwen3.5-9b', 'google/gemma-4-12b'];
      const json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url === '/v1/models') return json({ data: ids.map((id) => ({ id })) });
      if (req.url === '/api/v0/models') return json({ data: ids.map((id) => ({ id, state: id === 'qwen/qwen3.5-9b' ? 'loaded' : 'not-loaded', capabilities: ['tool_use'] })) });
      if (req.url === '/api/v1/models/unload') { log.push('unload'); return json({}); }
      const { model } = JSON.parse(body);
      log.push(model);
      const refuse = 'oMLX prefill memory guard rejected this prompt: Prefill would require ~6.62 GB peak';
      if (left-- > 0) {
        if (streamed) return res.end(`event: error\ndata: ${JSON.stringify({ error: { message: refuse } })}\n\n`);
        res.statusCode = 400;
        return json({ error: refuse });
      }
      if (streamed) return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `hello from ${model}` } }] })}\n\ndata: [DONE]\n\n`);
      json({ choices: [{ message: { content: `hello from ${model}` } }] });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, log, url: `http://127.0.0.1:${server.address().port}` })));
}

for (const streamed of [false, true]) {
  test(`a loaded model that refuses a prompt for memory answers after a wait, and stays (${streamed ? 'streamed' : 'whole'})`, async () => {
    clearLmStudioLoadFailures();
    const { server, log, url } = await tightLmStudio({ streamed, refusals: 2 });
    try {
      const r = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low', streamed ? () => {} : undefined);
      assert.equal(r.text, 'hello from qwen/qwen3.5-9b');
      assert.deepEqual(log, ['qwen/qwen3.5-9b', 'qwen/qwen3.5-9b', 'qwen/qwen3.5-9b'], 'no unload, no other model');
    } finally {
      server.close();
    }
  });
}

test('a loaded model that keeps refusing: the error comes through after three more tries, nothing else loaded', async () => {
  clearLmStudioLoadFailures();
  const { server, log, url } = await tightLmStudio({ streamed: false, refusals: 99 });
  try {
    await assert.rejects(invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low'), /memory guard/);
    assert.deepEqual(log, Array(4).fill('qwen/qwen3.5-9b'));
    // Not skipped afterwards: the next message asks it again
    const again = await tightLmStudio({ streamed: false, refusals: 0 });
    try {
      assert.equal((await invokeModel(best, msgs, { lmstudioUrl: again.url }, [], 'low')).modelUsed, 'qwen/qwen3.5-9b');
    } finally {
      again.server.close();
    }
  } finally {
    server.close();
  }
});

test('when every model is refused the error comes through, and no other is loaded in its place', async () => {
  clearLmStudioLoadFailures();
  const tried = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'qwen/qwen3.5-9b' }] }));
      if (req.url === '/api/v0/models') return res.end(JSON.stringify({ data: [] }));
      // (Hollo's load to keep it loaded is refused the same way; only answers are counted here)
      if (req.url === '/v1/chat/completions') tried.push(JSON.parse(body).model);
      res.statusCode = 400;
      res.end('Failed to load model');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(invokeModel(best, msgs, { lmstudioUrl: `http://127.0.0.1:${server.address().port}` }, [], 'low'), /Failed to load model/);
    assert.deepEqual(tried, ['qwen/qwen3.5-9b']);
  } finally {
    server.close();
  }
});

test('a loaded test model or retrained copy is not used: the best known model is', async () => {
  const { pickBestLmStudioModel } = require('../dist-electron/engine/providers');
  clearLmStudioLoadFailures();
  const ids = ['qwen/qwen3.5-9b', 'someone-qwen3.5-9b-tool-calling-mlx', 'bench-gguf-q4', 'google/gemma-4-12b'];
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['someone-qwen3.5-9b-tool-calling-mlx'])), 'qwen/qwen3.5-9b');
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['bench-gguf-q4'])), 'qwen/qwen3.5-9b');
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['google/gemma-4-12b', 'someone-qwen3.5-9b-tool-calling-mlx'])), 'google/gemma-4-12b');
});

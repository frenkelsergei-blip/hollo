// LM Studio refuses to load the best model (another model holds the memory): the loaded one answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { invokeModel, clearLmStudioLoadFailures } = require('../dist-electron/engine/providers');

function fakeLmStudio({ loaded = ['google/gemma-4-12b'] } = {}) {
  const asked = [];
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
      asked.push(model);
      if (model === 'qwen/qwen3.5-9b') {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: 'Failed to load model "qwen/qwen3.5-9b". Error: Model loading was stopped due to insufficient system resources.' } }));
      }
      res.end(JSON.stringify({ choices: [{ message: { content: `hello from ${model}` } }] }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, asked, url: `http://127.0.0.1:${server.address().port}` })));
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

test('when nothing is loaded, a refused load falls to the next model and is skipped afterwards', async () => {
  clearLmStudioLoadFailures();
  const { server, asked, url } = await fakeLmStudio({ loaded: [] });
  try {
    const first = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(first.text, 'hello from openai/gpt-oss-20b');
    assert.deepEqual(asked, ['qwen/qwen3.5-9b', 'openai/gpt-oss-20b']);
    const second = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(second.text, 'hello from openai/gpt-oss-20b');
    assert.deepEqual(asked.slice(2), ['openai/gpt-oss-20b'], 'no second try of the refused model');
  } finally {
    server.close();
  }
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

// Gemma 4 on a full 24 GB Mac: it loads, then refuses Hollo's long prompt, and no other model fits beside it
function stuckLmStudio({ streamed }) {
  const log = [];
  let loaded = 'google/gemma-4-12b';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const ids = ['openai/gpt-oss-20b', 'qwen/qwen3.5-9b', 'google/gemma-4-12b'];
      const json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.url === '/v1/models') return json({ data: ids.map((id) => ({ id })) });
      if (req.url === '/api/v0/models') return json({ data: ids.map((id) => ({ id, state: id === loaded ? 'loaded' : 'not-loaded', capabilities: ['tool_use'] })) });
      if (req.url === '/api/v1/models/unload') { loaded = null; log.push(`unload ${JSON.parse(body).instance_id}`); return json({}); }
      const { model } = JSON.parse(body);
      log.push(model);
      const refuse = 'oMLX prefill memory guard rejected this prompt: Prefill would require ~8.19 GB peak';
      if (model === 'google/gemma-4-12b') {
        if (streamed) return res.end(`event: error\ndata: ${JSON.stringify({ error: { message: refuse } })}\n\n`);
        res.statusCode = 400;
        return json({ error: refuse });
      }
      if (model === 'openai/gpt-oss-20b' || loaded) { res.statusCode = 400; return json({ error: { message: `Failed to load model "${model}". Error: Failed to load model.` } }); }
      if (streamed) return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'hello from qwen' } }] })}\n\ndata: [DONE]\n\n`);
      json({ choices: [{ message: { content: 'hello from qwen' } }] });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, log, url: `http://127.0.0.1:${server.address().port}` })));
}

for (const streamed of [false, true]) {
  test(`a loaded model that refuses the prompt makes room for one that can answer (${streamed ? 'streamed' : 'whole'})`, async () => {
    clearLmStudioLoadFailures();
    const { server, log, url } = await stuckLmStudio({ streamed });
    try {
      const r = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low', streamed ? () => {} : undefined);
      assert.equal(r.text, 'hello from qwen');
      assert.equal(r.modelUsed, 'qwen/qwen3.5-9b');
      assert.deepEqual(log, ['google/gemma-4-12b', 'unload google/gemma-4-12b', 'qwen/qwen3.5-9b']);
    } finally {
      server.close();
    }
  });
}

test('when every model is refused the error comes through, after one try each', async () => {
  clearLmStudioLoadFailures();
  const tried = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'qwen/qwen3.5-9b' }] }));
      if (req.url === '/api/v0/models') return res.end(JSON.stringify({ data: [] }));
      tried.push(JSON.parse(body).model);
      res.statusCode = 400;
      res.end('Failed to load model');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(invokeModel(best, msgs, { lmstudioUrl: `http://127.0.0.1:${server.address().port}` }, [], 'low'), /Failed to load model/);
    assert.deepEqual(tried, ['qwen/qwen3.5-9b', 'openai/gpt-oss-20b']);
  } finally {
    server.close();
  }
});

test('a loaded test model or retrained copy is not used: the best known model is', async () => {
  const { pickBestLmStudioModel } = require('../dist-electron/engine/providers');
  clearLmStudioLoadFailures();
  const ids = ['qwen/qwen3.5-9b', 'icecee-qwen3.5-9b-tool-calling-mlx', 'bench-gguf-q4', 'google/gemma-4-12b'];
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['icecee-qwen3.5-9b-tool-calling-mlx'])), 'qwen/qwen3.5-9b');
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['bench-gguf-q4'])), 'qwen/qwen3.5-9b');
  assert.equal(await pickBestLmStudioModel('http://127.0.0.1:9', ids, new Set(['google/gemma-4-12b', 'icecee-qwen3.5-9b-tool-calling-mlx'])), 'google/gemma-4-12b');
});

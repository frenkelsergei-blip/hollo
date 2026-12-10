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
      if (model === 'openai/gpt-oss-20b') {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: 'Failed to load model "openai/gpt-oss-20b". Error: Model loading was stopped due to insufficient system resources.' } }));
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
    assert.equal(first.text, 'hello from qwen/qwen3.5-9b');
    assert.deepEqual(asked, ['openai/gpt-oss-20b', 'qwen/qwen3.5-9b']);
    const second = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(second.text, 'hello from qwen/qwen3.5-9b');
    assert.deepEqual(asked.slice(2), ['qwen/qwen3.5-9b'], 'no second try of the refused model');
  } finally {
    server.close();
  }
});

test('a model named by the user is not swapped', async () => {
  clearLmStudioLoadFailures();
  const { server, url } = await fakeLmStudio();
  try {
    const named = { ...best, id: 'lmstudio:gpt-oss-20b', modelName: 'openai/gpt-oss-20b' };
    await assert.rejects(invokeModel(named, msgs, { lmstudioUrl: url }, [], 'low'), /insufficient system resources/);
  } finally {
    server.close();
  }
});

// LM Studio refuses to load the best model (another model holds the memory): the loaded one answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { invokeModel, clearLmStudioLoadFailures } = require('../dist-electron/engine/providers');

function fakeLmStudio() {
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'qwen/qwen3.5-9b' }, { id: 'google/gemma-4-12b' }, { id: 'text-embedding-nomic' }] }));
      if (req.url === '/api/v0/models') return res.end(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b', state: 'not-loaded' }, { id: 'qwen/qwen3.5-9b', state: 'not-loaded' }, { id: 'google/gemma-4-12b', state: 'loaded' }] }));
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

test('a refused load falls to the loaded model, and is skipped afterwards', async () => {
  clearLmStudioLoadFailures();
  const { server, asked, url } = await fakeLmStudio();
  try {
    const first = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(first.text, 'hello from google/gemma-4-12b');
    assert.deepEqual(asked, ['openai/gpt-oss-20b', 'google/gemma-4-12b']);
    const second = await invokeModel(best, msgs, { lmstudioUrl: url }, [], 'low');
    assert.equal(second.text, 'hello from google/gemma-4-12b');
    assert.deepEqual(asked.slice(2), ['google/gemma-4-12b'], 'no second try of the refused model, and Qwen is not loaded next to Gemma');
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

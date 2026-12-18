// The models Hollo uses stay loaded in LM Studio, so a reply does not wait for one to load again.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { keepLoaded, keepsAnyLoaded, releaseLoaded, residentModels, unloadIdle, IDLE_MS } = require('../dist-electron/engine/lmStudioResident.js');

/** A pretend LM Studio: lists models, loads and unloads them, can refuse to load */
async function fakeServer({ loaded = [], refuse = [] } = {}) {
  const state = { loaded: new Set(loaded), loads: [], unloads: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url === '/api/v0/models') return send(200, { data: ['chat-a', 'embed-b'].map((id) => ({ id, state: state.loaded.has(id) ? 'loaded' : 'not-loaded' })) });
      const { model, instance_id } = JSON.parse(body || '{}');
      if (req.url === '/api/v1/models/load') {
        state.loads.push(model);
        if (refuse.includes(model)) return send(400, { error: { message: 'insufficient system resources' } });
        await new Promise((r) => setTimeout(r, 30));
        state.loaded.add(model);
        return send(200, { instance_id: model, status: 'loaded' });
      }
      if (req.url === '/api/v1/models/unload') {
        state.unloads.push(instance_id);
        state.loaded.delete(instance_id);
        return send(200, { instance_id });
      }
      send(404, {});
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  state.url = `http://127.0.0.1:${server.address().port}`;
  state.close = () => new Promise((r) => server.close(r));
  return state;
}

test('a model that is not in memory is loaded once, also when two requests ask at the same time', async () => {
  const s = await fakeServer();
  const [a, b] = await Promise.all([keepLoaded(s.url, 'chat-a'), keepLoaded(s.url, 'chat-a')]);
  assert.equal(a, 'loaded');
  assert.equal(b, 'loaded');
  assert.deepEqual(s.loads, ['chat-a']);
  assert.equal(await keepLoaded(s.url, 'chat-a'), 'loaded');
  assert.deepEqual(s.loads, ['chat-a'], 'already kept: not loaded again');
  assert.deepEqual(residentModels(s.url), ['chat-a']);
  await releaseLoaded();
  assert.deepEqual(s.unloads, ['chat-a']);
  assert.equal(keepsAnyLoaded(), false);
  await s.close();
});

test('a model LM Studio already has in memory is left as it is', async () => {
  const s = await fakeServer({ loaded: ['chat-a'] });
  assert.equal(await keepLoaded(s.url, 'chat-a'), 'loaded');
  assert.deepEqual(s.loads, []);
  assert.equal(keepsAnyLoaded(), false, 'Hollo did not load it, so Hollo does not unload it');
  await s.close();
});

test('a model someone unloaded in LM Studio is loaded again', async () => {
  const s = await fakeServer();
  await keepLoaded(s.url, 'embed-b');
  s.loaded.delete('embed-b');
  assert.equal(await keepLoaded(s.url, 'embed-b'), 'loaded');
  assert.deepEqual(s.loads, ['embed-b', 'embed-b']);
  await releaseLoaded();
  await s.close();
});

test('a model LM Studio will not load is not asked again for a while; the request goes on as before', async () => {
  const s = await fakeServer({ refuse: ['chat-a'] });
  assert.equal(await keepLoaded(s.url, 'chat-a'), 'refused');
  assert.equal(await keepLoaded(s.url, 'chat-a'), 'unknown');
  assert.deepEqual(s.loads, ['chat-a']);
  await s.close();
});

test('no LM Studio answering: unknown, nothing thrown', async () => {
  assert.equal(await keepLoaded('http://127.0.0.1:9', 'chat-a'), 'unknown');
});

test('a model Hollo has not used for a while is unloaded, so the memory is free; one in use stays', async () => {
  const s = await fakeServer();
  await keepLoaded(s.url, 'chat-a');
  await keepLoaded(s.url, 'embed-b');
  assert.deepEqual(await unloadIdle(Date.now() + 60_000), [], 'used a minute ago: stays');
  assert.deepEqual(await unloadIdle(Date.now() + IDLE_MS + 1000), ['chat-a', 'embed-b']);
  assert.deepEqual(s.unloads, ['chat-a', 'embed-b']);
  assert.equal(keepsAnyLoaded(), false);
  // Asked again later: loaded again
  assert.equal(await keepLoaded(s.url, 'chat-a'), 'loaded');
  assert.deepEqual(s.loads, ['chat-a', 'embed-b', 'chat-a']);
  await releaseLoaded();
  await s.close();
});

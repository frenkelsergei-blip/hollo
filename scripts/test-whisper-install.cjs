// Settings → Voice → Download: local Whisper's Python environment and models. No network, no Python.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { installWhisper, WHISPER_MODELS } = require('../dist-electron/voice/whisperInstall');

const weights = Buffer.from('pretend model weights');
const model = (dir) => ({ dir, repo: `test/${dir}`, revision: 'abc', weights: { size: weights.length, sha256: createHash('sha256').update(weights).digest('hex') } });

function setup({ body = weights, pythons = ['/fake/python3'], run } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-whisper-'));
  const commands = [];
  const urls = [];
  const venvPython = path.join(home, '.venv', 'bin', 'python');
  const deps = {
    home,
    pythons,
    models: [model('turbo'), model('ivrit-turbo')],
    run: run || (async (file, args) => {
      commands.push([file, ...args].join(' '));
      if (args[1] === 'venv') {
        fs.mkdirSync(path.dirname(venvPython), { recursive: true });
        fs.writeFileSync(venvPython, '');
      }
    }),
    fetcher: async (url) => {
      urls.push(url);
      return new Response(url.endsWith('config.json') ? '{}' : body);
    },
  };
  return { home, deps, commands, urls };
}

test('a fresh install sets up Python, then downloads both models where the server looks', async () => {
  const { home, deps, commands, urls } = setup();
  const steps = [];
  await installWhisper(deps, (p) => steps.push(p.step));
  assert.ok(commands.some((c) => c.startsWith('/fake/python3 -m venv')));
  assert.ok(commands.some((c) => c.endsWith('-m pip install mlx-whisper numpy')));
  for (const dir of ['turbo', 'ivrit-turbo']) {
    assert.deepEqual(fs.readFileSync(path.join(home, 'models', dir, 'weights.safetensors')), weights);
    assert.ok(fs.existsSync(path.join(home, 'models', dir, 'config.json')));
  }
  assert.ok(urls.includes('https://huggingface.co/test/turbo/resolve/abc/weights.safetensors'));
  assert.equal(steps[0], 'python');
  assert.equal(steps.at(-1), 'models');
});

test('running it again downloads nothing', async () => {
  const { deps, urls } = setup();
  await installWhisper(deps, () => {});
  urls.length = 0;
  await installWhisper(deps, () => {});
  assert.deepEqual(urls, []);
});

test('a damaged download is refused and leaves no model behind', async () => {
  const { home, deps } = setup({ body: Buffer.from('pretend model weighty') });
  await assert.rejects(installWhisper(deps, () => {}), /damaged/);
  assert.deepEqual(fs.readdirSync(path.join(home, 'models', 'turbo')), ['config.json']);
});

test('without Python it says what to install, and downloads nothing', async () => {
  const { deps, urls } = setup({ run: async () => { throw new Error('not found'); } });
  await assert.rejects(installWhisper(deps, () => {}), /python\.org/);
  assert.deepEqual(urls, []);
});

test('the real models are the two folders the speech server reads, pinned to a revision', () => {
  assert.deepEqual(WHISPER_MODELS.map((m) => m.dir), ['turbo', 'ivrit-turbo']);
  for (const m of WHISPER_MODELS) {
    assert.match(m.revision, /^[0-9a-f]{40}$/);
    assert.match(m.weights.sha256, /^[0-9a-f]{64}$/);
  }
});

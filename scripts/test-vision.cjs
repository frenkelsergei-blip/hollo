const assert = require('node:assert/strict');
const { test } = require('node:test');
const { cleanImages, looksVisionCapable, openAiMessages, findVisionTargets, MAX_IMAGES } = require('../dist-electron/engine/vision');

const png = { mime: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' };

test('only well-formed pictures are kept, at most four', () => {
  assert.deepEqual(cleanImages(null), []);
  assert.deepEqual(cleanImages([{ mime: 'text/html', data: 'aGk=' }, { mime: 'image/png', data: '<script>' }]), []);
  assert.equal(cleanImages(Array(9).fill(png)).length, MAX_IMAGES);
  assert.deepEqual(cleanImages([{ ...png, thumb: 'x', extra: 1 }]), [png]);
});

test('local model names that can see pictures', () => {
  for (const n of ['google/gemma-4-12b', 'gemma3:12b', 'qwen2.5-vl-7b-instruct', 'llava:13b', 'minicpm-v', 'llama3.2-vision']) assert.ok(looksVisionCapable(n), n);
  for (const n of ['qwen3-coder-30b', 'text-embedding-nomic-embed-text-v1.5', 'gemma-3-1b-it', 'mistral-7b']) assert.ok(!looksVisionCapable(n), n);
});

test('the picture goes with the newest question in the OpenAI format', () => {
  const msgs = openAiMessages('sys', [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }], '', [png]);
  const last = msgs.at(-1);
  assert.equal(msgs[0].role, 'system');
  assert.equal(last.content[0].type, 'text');
  assert.match(last.content[0].text, /picture/);
  assert.equal(last.content[1].image_url.url, `data:image/png;base64,${png.data}`);
});

const base = { modelRoutingMode: 'auto', credentials: { lmstudioUrl: 'http://127.0.0.1:9', ollamaUrl: 'http://127.0.0.1:9', geminiApiKey: 'k', anthropicApiKey: '', openaiApiKey: '', openrouterApiKey: '', claudeCliPath: '/nope/claude-x', codexCliPath: '/nope/codex-x' } };

test('a private chat or "local only" never sends a picture to the cloud', async () => {
  assert.ok((await findVisionTargets(base)).some((t) => t.kind === 'gemini'));
  assert.ok((await findVisionTargets(base, { privateOnly: true })).every((t) => t.local));
  assert.ok((await findVisionTargets({ ...base, modelRoutingMode: 'local_only' })).every((t) => t.local));
});

const { readFiles, cleanFiles, kindOf } = require('../dist-electron/engine/attachments');

test('files: which kinds are read, and junk is dropped', () => {
  assert.equal(kindOf('a.PDF'), 'pdf');
  assert.equal(kindOf('b.xlsx'), 'sheet');
  assert.equal(kindOf('c.docx'), 'doc');
  assert.equal(kindOf('d.exe'), null);
  assert.deepEqual(cleanFiles([{ name: 'x.exe', mime: '', data: 'aGk=' }, { name: 'n.txt', mime: 'text/plain', data: 'aGk=' }]).map((f) => f.name), ['n.txt']);
});

test('a CSV and a text file are read into text', async () => {
  const [csv, txt] = await readFiles([
    { name: 'b.csv', mime: 'text/csv', data: Buffer.from('Item,Amount\nRent,6200\n').toString('base64') },
    { name: 'n.txt', mime: 'text/plain', data: Buffer.from('שלום').toString('base64') },
  ]);
  assert.match(csv.text, /Rent,6200/);
  assert.equal(txt.text, 'שלום');
});

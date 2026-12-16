// "The best local model": Hollo takes the best chat model a person has, whatever it is.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rankLocalChatModels, bestLocalChatModel } = require('../dist-electron/engine/localPick');

test('takes the best chat model of what is installed', () => {
  assert.equal(bestLocalChatModel(['google/gemma-4-12b', 'openai/gpt-oss-20b', 'qwen/qwen3.5-9b']), 'qwen/qwen3.5-9b');
  assert.equal(bestLocalChatModel(['google/gemma-4-12b', 'openai/gpt-oss-20b']), 'openai/gpt-oss-20b');
  assert.equal(bestLocalChatModel(['gemma3:12b', 'llama3.2:3b']), 'gemma3:12b');
});

test('an unknown model is used when it is the only chat model', () => {
  assert.equal(bestLocalChatModel(['text-embedding-nomic-embed-text-v1.5', 'some-new-model-7b']), 'some-new-model-7b');
});

test('coding and vision models only when nothing else is there', () => {
  assert.deepEqual(rankLocalChatModels(['qwen2.5-coder-14b', 'qwen3-vl-8b', 'mimo-v2.6-distill-qwen-9b']), ['mimo-v2.6-distill-qwen-9b', 'qwen2.5-coder-14b', 'qwen3-vl-8b']);
  assert.equal(bestLocalChatModel(['qwen2.5-coder:14b']), 'qwen2.5-coder:14b');
});

test('no chat model: none', () => {
  assert.equal(bestLocalChatModel([]), null);
  assert.equal(bestLocalChatModel(undefined), null);
  assert.equal(bestLocalChatModel(['nomic-embed-text:latest', 'whisper-large', 'gpt-oss:120b-cloud']), null);
});

test('a retrained copy of a family model ranks after every family', () => {
  const listed = ['icecee-qwen3.5-9b-tool-calling-mlx', 'qwen3.5-9b-mlx@8bit', 'qwen/qwen3.5-9b', 'google/gemma-4-12b', 'qwen3.5-9b-tool-calling', 'bench-icecee'];
  assert.deepEqual(rankLocalChatModels(listed), ['qwen3.5-9b-mlx@8bit', 'qwen/qwen3.5-9b', 'google/gemma-4-12b', 'icecee-qwen3.5-9b-tool-calling-mlx', 'qwen3.5-9b-tool-calling', 'bench-icecee']);
  assert.equal(bestLocalChatModel(['icecee-qwen3.5-9b-tool-calling-mlx', 'google/gemma-4-12b']), 'google/gemma-4-12b');
  assert.equal(bestLocalChatModel(['lmstudio-community/gemma-4-12b-it-GGUF', 'mlx-community/Qwen3.5-9B-MLX-4bit']), 'mlx-community/Qwen3.5-9B-MLX-4bit');
});

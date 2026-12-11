// Offline voice: wake-phrase tokens, transcript cleanup and each character's Kokoro voice.
// With the models downloaded (~/.hollo/models, Settings → Voice), also runs them for real.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const tokens = require('../dist-electron/voice/wakeTokens');
const { CHARACTER_VOICES, KOKORO_VOICES, characterVoice } = require('../dist-electron/voice/kokoroVoices');

// A tiny unigram vocabulary: whole pieces score higher than their letters
const vocab = {
  scores: new Map([
    ['▁', -4], ['H', -6], ['E', -5], ['Y', -5], ['O', -5], ['L', -5], ['R', -5], ['I', -5], ['N', -5], ['W', -5],
    ['▁HE', -7], ['▁HO', -7], ['LL', -6], ['▁OR', -7], ['ION', -7],
  ]),
};

test('wake phrases become the spotter\'s word pieces', () => {
  assert.deepEqual(tokens.spEncode('HEY HOLLO', vocab), ['▁HE', 'Y', '▁HO', 'LL', 'O']);
  assert.deepEqual(tokens.spEncode('HEY ORION', vocab), ['▁HE', 'Y', '▁OR', 'ION']);
  assert.equal(tokens.spEncode('HEY ZED', vocab), null, 'letters the model lacks are refused');
});

test('phrase lists: normalized, too-short phrases refused', () => {
  const { lines, rejected } = tokens.keywordLines('Hey Hollo! ; hi, Hey Orion', vocab);
  assert.deepEqual(lines, ['▁HE Y ▁HO LL O @HEY_HOLLO', '▁HE Y ▁OR ION @HEY_ORION']);
  assert.deepEqual(rejected, ['hi']);
  assert.equal(tokens.normalizeWakePhrase('  Héy   hollo!! '), 'HEY HOLLO');
});

test('the default phrase follows the assistant name, English letters only', () => {
  assert.equal(tokens.defaultWakePhrase('Orion'), 'Hey Orion');
  assert.equal(tokens.defaultWakePhrase('Hollo'), 'Hey Hollo');
  assert.equal(tokens.defaultWakePhrase('אוריון'), 'Hey Hollo');
});

test('the wake phrase is dropped from the request', () => {
  assert.equal(tokens.stripWakePhrase("Hey Hollo, what's the weather?", ['Hey Hollo']), "What's the weather?");
  assert.equal(tokens.stripWakePhrase("llo, what's the weather?", ['Hey Hollo']), "What's the weather?");
  assert.equal(tokens.stripWakePhrase('Hey, Hollo.', ['Hey Hollo']), '');
  assert.equal(tokens.stripWakePhrase('Turn on the lights', ['Hey Hollo']), 'Turn on the lights');
  assert.equal(tokens.stripWakePhrase('hey orion remind me at 5', ['Hey Hollo', 'Hey Orion']), 'Remind me at 5');
});

test('every character has a real Kokoro voice', () => {
  const ids = new Set(KOKORO_VOICES.map((v) => v.id));
  assert.equal(KOKORO_VOICES.length, 28);
  for (const [name, v] of Object.entries(CHARACTER_VOICES)) assert.ok(ids.has(v.voice), `${name}: ${v.voice}`);
  assert.equal(characterVoice('Professor').voice, 'bm_george');
  assert.equal(characterVoice('Unknown').voice, CHARACTER_VOICES.Hollo.voice);
  assert.deepEqual(characterVoice('Zip', 'bm_lewis'), { voice: 'bm_lewis', lift: 0 });
  assert.deepEqual(characterVoice('Zip', 'not-a-voice'), CHARACTER_VOICES.Zip);
});

// ---------- With the real models (skipped when they aren't downloaded) ----------
const models = path.join(os.homedir(), '.hollo', 'models');
const kwsDir = path.join(models, 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01');
const kokoroDir = path.join(models, 'kokoro-multi-lang-v1_0');

test('real tokenizer matches SentencePiece', { skip: !fs.existsSync(kwsDir) }, () => {
  const real = tokens.parseSentencePieceModel(fs.readFileSync(path.join(kwsDir, 'bpe.model')));
  // Expected values from sentencepiece (Python) with the same bpe.model
  const expected = {
    'HEY HOLLO': '▁HE Y ▁HO LL O',
    'HELLO WORLD': '▁HE LL O ▁WORLD',
    'HI PROFESSOR': '▁HI ▁PRO F ES S OR',
    'HEY NORI': '▁HE Y ▁NO RI',
    "HEY MAX'S FRIEND": "▁HE Y ▁MA X ' S ▁FRIEND",
  };
  for (const [phrase, want] of Object.entries(expected)) assert.equal(tokens.spEncode(phrase, real).join(' '), want);
});

test('Kokoro speaks with the character\'s voice', { skip: !fs.existsSync(kokoroDir) }, async () => {
  const { synthKokoro } = require('../dist-electron/voice/kokoro');
  const out = await synthKokoro("Hi, I'm Hollo! It's 23 degrees.", { preset: 'Hollo' });
  assert.equal(out.mime, 'audio/wav');
  assert.equal(out.voice, 'kokoro:af_heart');
  assert.equal(out.audio.toString('ascii', 0, 4), 'RIFF');
  // Lifted two semitones: the WAV is labelled faster than Kokoro's 24 kHz
  assert.equal(out.audio.readUInt32LE(24), Math.round(24000 * 2 ** (2 / 12)));
  assert.ok(out.audio.length > 24000 * 2, 'at least a second of audio');
});

test('long audio is heard in pieces, each followed by silence', () => {
  const { wavPieces } = require('../dist-electron/voice/sherpaWhisper');
  const wav = Buffer.alloc(44 + 60 * 16000 * 2); // a minute
  assert.deepEqual(wavPieces(wav).map((p) => p.length / 16000), [30, 30, 15]);
  assert.deepEqual(wavPieces(Buffer.alloc(44)), []);
});

const whisperDir = path.join(models, 'sherpa-onnx-whisper-turbo');

test('Whisper on the CPU hears a sentence', { skip: !fs.existsSync(whisperDir) }, async () => {
  const { transcribeSherpa } = require('../dist-electron/voice/sherpaWhisper');
  // A recording that comes with the model
  const out = await transcribeSherpa(fs.readFileSync(path.join(whisperDir, 'test_wavs', '0.wav')), 'auto');
  assert.equal(out.ok, true, out.error);
  assert.equal(out.lang, 'en-US');
  assert.match(out.text, /yellow lamps/i);
});

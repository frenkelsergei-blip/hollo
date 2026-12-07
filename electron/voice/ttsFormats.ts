/**
 * Small pure helpers for the cloud voices. No Electron here, so they can be tested.
 */

/** Raw 16-bit little-endian mono PCM (what Gemini returns, 24 kHz) wrapped as a WAV file */
export function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** How the voice should sound, for engines that take a style instruction (OpenAI, Gemini) */
export function toneInstruction(lang: 'he' | 'en'): string {
  return lang === 'he'
    ? 'Speak natural, fluent modern Israeli Hebrew, warm and relaxed, like a friend talking — conversational pace, natural intonation, not a newsreader.'
    : 'Speak warmly and naturally, like a friend in conversation: relaxed pace, natural intonation, a hint of a smile, not a newsreader.';
}

/**
 * VoiceStudio's address: no trailing slash, and without the "/elevenlabs" an earlier version of
 * these settings suggested (VoiceStudio serves an OpenAI-compatible /v1/audio/speech instead).
 */
export function voiceStudioBase(url: string | undefined): string {
  return elevenBase(url, 'http://127.0.0.1:3900').replace(/\/elevenlabs$/i, '');
}

/** An ElevenLabs-compatible server's base URL: no trailing slash */
export function elevenBase(url: string | undefined, fallback: string): string {
  const u = (url || '').trim() || fallback;
  return u.replace(/\/+$/, '');
}

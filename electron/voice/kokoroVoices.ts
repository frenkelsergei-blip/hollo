/**
 * Kokoro's English voices and each companion character's voice. Pure data, shared by the main
 * process (electron/voice/kokoro.ts) and Settings.
 */

export interface KokoroVoice {
  id: string;
  label: string;
}

/** Kokoro's English voices (speaker ids 0-27 of the v1.0 model, in this order). */
export const KOKORO_VOICES: KokoroVoice[] = [
  { id: 'af_alloy', label: 'Alloy (US female)' },
  { id: 'af_aoede', label: 'Aoede (US female)' },
  { id: 'af_bella', label: 'Bella (US female, bright)' },
  { id: 'af_heart', label: 'Heart (US female, warm)' },
  { id: 'af_jessica', label: 'Jessica (US female)' },
  { id: 'af_kore', label: 'Kore (US female)' },
  { id: 'af_nicole', label: 'Nicole (US female, soft)' },
  { id: 'af_nova', label: 'Nova (US female)' },
  { id: 'af_river', label: 'River (US female)' },
  { id: 'af_sarah', label: 'Sarah (US female)' },
  { id: 'af_sky', label: 'Sky (US female)' },
  { id: 'am_adam', label: 'Adam (US male)' },
  { id: 'am_echo', label: 'Echo (US male)' },
  { id: 'am_eric', label: 'Eric (US male)' },
  { id: 'am_fenrir', label: 'Fenrir (US male)' },
  { id: 'am_liam', label: 'Liam (US male)' },
  { id: 'am_michael', label: 'Michael (US male)' },
  { id: 'am_onyx', label: 'Onyx (US male, deep)' },
  { id: 'am_puck', label: 'Puck (US male, playful)' },
  { id: 'am_santa', label: 'Santa (US male)' },
  { id: 'bf_alice', label: 'Alice (UK female)' },
  { id: 'bf_emma', label: 'Emma (UK female)' },
  { id: 'bf_isabella', label: 'Isabella (UK female)' },
  { id: 'bf_lily', label: 'Lily (UK female)' },
  { id: 'bm_daniel', label: 'Daniel (UK male)' },
  { id: 'bm_fable', label: 'Fable (UK male, storyteller)' },
  { id: 'bm_george', label: 'George (UK male, classic)' },
  { id: 'bm_lewis', label: 'Lewis (UK male)' },
];

export interface CharacterVoice {
  voice: string;
  /** Semitones higher than the plain voice: the characters are small, plush and a little squeaky */
  lift: number;
}

/**
 * Each character's voice, matched to the clips on the website (docs/assets/voices) by comparing the
 * recordings with every Kokoro voice.
 */
export const CHARACTER_VOICES: Record<string, CharacterVoice> = {
  Hollo: { voice: 'af_heart', lift: 2 },
  Moss: { voice: 'bm_fable', lift: 1 },
  Nori: { voice: 'af_bella', lift: 2 },
  Pixel: { voice: 'am_fenrir', lift: 2 },
  Plum: { voice: 'bf_lily', lift: 2 },
  Professor: { voice: 'bm_george', lift: 0 },
  Zip: { voice: 'am_puck', lift: 2 },
};

export function characterVoice(preset: string | undefined, override?: string): CharacterVoice {
  const base = (preset && CHARACTER_VOICES[preset]) || CHARACTER_VOICES.Hollo;
  if (override && KOKORO_VOICES.some((v) => v.id === override)) return { voice: override, lift: override === base.voice ? base.lift : 0 };
  return base;
}

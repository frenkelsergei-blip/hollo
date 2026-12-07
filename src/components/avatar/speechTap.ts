/**
 * A tap on Hollo's spoken voice for the avatar. useVoice routes the TTS audio through an analyser
 * and registers it here; the companion reads it to shape its mouth (open "a", wide "e/i",
 * round "o/u", "s"). When the voice plays through the backup <audio> element there is no tap,
 * and the avatar falls back to the plain level meter.
 */
let speechAnalyser: AnalyserNode | null = null;

export function setSpeechAnalyser(node: AnalyserNode | null): void {
  speechAnalyser = node;
}

export function getSpeechAnalyser(): AnalyserNode | null {
  return speechAnalyser;
}

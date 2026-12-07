/**
 * Who has the floor, in one place for the floating widget and the main window: you (Listening),
 * Hollo working on it (Thinking), Hollo talking (Speaking), or nobody (Idle). One label for each,
 * in your language, and one obvious thing the main button does in each. Pure, so it is tested.
 */

export type TurnState = 'idle' | 'listening' | 'thinking' | 'speaking';

export function turnStateOf(s: { listening: boolean; speaking: boolean; thinking: boolean; transcribing?: boolean }): TurnState {
  // Listening wins: the mic is open, so you must see it. Transcribing is part of Hollo's turn.
  if (s.listening) return 'listening';
  if (s.speaking) return 'speaking';
  if (s.thinking || s.transcribing) return 'thinking';
  return 'idle';
}

/** What a tap on the main button (or the character) does in each state. */
export type TurnAction = 'listen' | 'send' | 'cancel' | 'stop';

export function mainButtonAction(state: TurnState): TurnAction {
  return ({ idle: 'listen', listening: 'send', thinking: 'cancel', speaking: 'stop' } as const)[state];
}

/** After you stop Hollo talking: listen again only in a call (or when you asked for it). */
export const listenAfterStop = (opts: { inCall: boolean; listenAfterAnswer?: boolean }) => opts.inCall || Boolean(opts.listenAfterAnswer);

const LABELS = {
  en: {
    idle: { status: 'Ready', hint: 'Tap to talk' },
    listening: { status: 'Listening to you', hint: 'Tap to send' },
    thinking: { status: '{name} is thinking', hint: 'Tap to cancel' },
    speaking: { status: '{name} is speaking', hint: 'Tap to stop' },
  },
  he: {
    idle: { status: 'מוכן', hint: 'הקש כדי לדבר' },
    listening: { status: 'מקשיב לך', hint: 'הקש כדי לשלוח' },
    thinking: { status: '{name} חושב', hint: 'הקש כדי לבטל' },
    speaking: { status: '{name} מדבר', hint: 'הקש כדי לעצור' },
  },
} as const;

/** The status line and the button hint for a state, in Hebrew or English. */
export function turnLabel(state: TurnState, lang: 'he' | 'en', name: string): { status: string; hint: string } {
  const l = LABELS[lang === 'he' ? 'he' : 'en'][state];
  return { status: l.status.replace('{name}', name), hint: l.hint };
}

// What a microphone hears in a quiet room, or Whisper makes up from noise: never a request
const FILLER = new Set([
  'so', 'um', 'umm', 'uh', 'uhm', 'hmm', 'hm', 'mm', 'mhm', 'ah', 'oh', 'eh', 'er', 'erm', 'the', 'and', 'you', 'i',
  'thank you', 'thanks', 'thanks for watching', 'thank you for watching', 'bye', 'okay so', 'so so',
  'אה', 'אמ', 'אממ', 'אממם', 'הממ', 'מממ', 'אז', 'כאילו', 'תודה', 'תודה רבה', 'ביי',
]);

/**
 * A transcript that is only a filler word or a known Whisper hallucination is dropped (it would
 * otherwise be sent, and answered with "I'm here and ready to assist"). Real one-word answers
 * ("yes", "no", "stop", "כן", "לא") always pass.
 */
export function isFillerTranscript(text: string): boolean {
  const t = text.toLowerCase().replace(/[.,!?…"'“”״]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  return FILLER.has(t);
}

/** The same words sent twice within this window are one request (a double tap, a re-sent turn). */
export const DUPLICATE_WINDOW_MS = 3000;

export function isDuplicateSubmission(text: string, last: { text: string; at: number } | null, now: number): boolean {
  if (!last) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return now - last.at < DUPLICATE_WINDOW_MS && norm(text) === norm(last.text);
}

/**
 * When the microphone sends only silence (muted, off, asleep, or the wrong input), Hollo says so
 * out loud and on screen, in your language, naming the microphone. Without this a tap looked like
 * the character had gone mute.
 */
export function silentMicMessage(label: string, lang: 'he' | 'en'): { spoken: string; screen: string } {
  const mic = label.replace(/^Default\s*-\s*/i, '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (lang === 'he') {
    return {
      spoken: `אני לא שומע אותך. המיקרופון${mic ? ` ${mic}` : ''} שולח שקט. תבדוק שהוא דלוק ולא מושתק.`,
      screen: `אני לא שומע אותך: המיקרופון${mic ? ` (${mic})` : ''} שולח שקט. בדוק שהוא דלוק ולא מושתק, או בחר מיקרופון אחר בהגדרות המערכת ← צליל.`,
    };
  }
  return {
    spoken: `I can't hear you. ${mic ? `The ${mic} microphone` : 'Your microphone'} is sending silence. Check that it's on and not muted.`,
    screen: `I can't hear you: ${mic ? `the microphone (${mic})` : 'the microphone'} is sending silence. Check that it's on and not muted, or choose another input in System Settings → Sound.`,
  };
}

/** Say the silent-mic message out loud at most this often (a call retrying shouldn't nag). */
export const SILENT_MIC_SPEAK_GAP_MS = 60_000;

/** A call in which nobody has said anything for this long goes back to Idle (the mic closes). */
export const CALL_SILENCE_END_MS = 90_000;

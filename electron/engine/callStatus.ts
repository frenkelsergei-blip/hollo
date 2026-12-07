/**
 * Where a call is, as one value. The dialog used to work this out from six flags of its own
 * (listening, speaking, paused, muted, phase, waiting) and could show "Listening" while a turn
 * was being transcribed. Order matters: what you hear wins, then what Hollo is doing with your turn.
 */
export type CallStatus =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'userSpeaking'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'muted'
  | 'paused'
  | 'error';

export function callStatusOf(s: {
  inCall: boolean;
  error: boolean;
  speaking: boolean;
  transcribing: boolean;
  thinking: boolean;
  muted: boolean;
  paused: boolean;
  userSpeaking: boolean;
  listening: boolean;
}): CallStatus {
  if (!s.inCall) return 'idle';
  if (s.error) return 'error';
  if (s.speaking) return 'speaking';
  if (s.transcribing) return 'transcribing';
  if (s.thinking) return 'thinking';
  if (s.muted) return 'muted';
  if (s.paused) return 'paused';
  if (s.userSpeaking) return 'userSpeaking';
  if (s.listening) return 'listening';
  return 'starting';
}

/**
 * The call's own state, kept as one value (it used to be separate paused / muted / phase /
 * waiting flags that had to be kept in step by hand). The voice engine's live flags (speaking,
 * listening, transcribing) stay in useVoice; callStatusOf combines the two.
 */
export type CallPhase = 'starting' | 'answering';

export interface CallState<C> {
  /** The call in progress, or null */
  call: C | null;
  /** A practice session being started, or a turn being answered */
  phase: CallPhase | null;
  /** The mic was closed by the app (an error, a stuck turn, the tracker opened) */
  paused: boolean;
  /** The mic was closed by you */
  muted: boolean;
  /** Waiting for Hollo to finish speaking before the mic opens */
  waitingForVoice: boolean;
  error: string;
}

export type CallEvent<C> =
  | { type: 'begin'; call: C }
  | { type: 'end' }
  | { type: 'pause' }
  /** Something failed: the call pauses and says why */
  | { type: 'fail'; error: string }
  /** An error outside a call (starting or finishing a practice) */
  | { type: 'error'; error: string }
  | { type: 'clearError' }
  /** You resumed or unmuted: the mic may open again */
  | { type: 'resume' }
  /** The mic may open again (talking over Hollo); an error stays shown */
  | { type: 'unpause' }
  | { type: 'mute' }
  | { type: 'phase'; phase: CallPhase | null }
  | { type: 'waiting'; waiting: boolean };

export function initialCallState<C>(): CallState<C> {
  return { call: null, phase: null, paused: false, muted: false, waitingForVoice: false, error: '' };
}

/** Pure; returns the same object when nothing changes, so no re-render is triggered. */
export function callReducer<C>(s: CallState<C>, e: CallEvent<C>): CallState<C> {
  const next = ((): Partial<CallState<C>> => {
    switch (e.type) {
      case 'begin': return { call: e.call, paused: false, muted: false, waitingForVoice: false, error: '' };
      case 'end': return { call: null, paused: false, muted: false, waitingForVoice: false };
      case 'pause': return { paused: true };
      case 'fail': return { paused: true, error: e.error };
      case 'error': return { error: e.error };
      case 'clearError': return { error: '' };
      case 'resume': return { paused: false, muted: false, error: '' };
      case 'unpause': return { paused: false };
      case 'mute': return { muted: true, waitingForVoice: false };
      case 'phase': return { phase: e.phase };
      case 'waiting': return { waitingForVoice: e.waiting };
    }
  })();
  const changed = (Object.keys(next) as Array<keyof CallState<C>>).some((k) => next[k] !== s[k]);
  return changed ? { ...s, ...next } : s;
}

/** An answer still "in progress" after this long is stuck (a lost stream, a hung model) */
export const STUCK_REPLY_MS = 45_000;

export type CharacterTapAction = 'start' | 'resume' | 'interrupt' | 'send' | 'cancel';

/**
 * What a tap on the character on the home screen does. It always does something you can hear or
 * see: a tap that was silently ignored (a call left running when you went to Chat and back, a
 * reply that never finished) is what made the character look mute for good.
 */
export function characterTapAction(s: {
  inCall: boolean;
  paused: boolean;
  muted: boolean;
  error: boolean;
  speaking: boolean;
  listening: boolean;
  /** An answer is being written; how long ago it started (0 when none) */
  answeringForMs: number;
}): CharacterTapAction {
  if (s.inCall && (s.paused || s.muted || s.error)) return 'resume';
  if (s.speaking) return 'interrupt';
  if (s.listening) return 'send';
  // Hollo is working on an answer: a tap cancels it at once (in a call, and you're heard next)
  if (s.answeringForMs > 0) return s.inCall ? 'interrupt' : 'cancel';
  // In a call but nobody has the floor (the mic closed while you were away): listen again
  if (s.inCall) return 'interrupt';
  return 'start';
}

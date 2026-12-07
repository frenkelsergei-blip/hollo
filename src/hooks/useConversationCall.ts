import { useCallback, useEffect, useRef, useState } from 'react';
import type { EnglishPracticeSession } from '../types/hollo';
import { primeVoiceAudio, useVoice } from './useVoice';
import { startCallVad } from './sileroVad';
import { CALL_SILENCE_END_MS } from '../../electron/engine/turnTaking';
import { parseModelModeCommand } from '../../electron/engine/modelMode';
import { parseYouTubeTrackingIntent } from '../../electron/engine/youtubeTrackingIntent';
import { parseXTrackingIntent } from '../../electron/engine/xTrackingIntent';
import { callReducer, callStatusOf, initialCallState, type CallEvent, type CallState } from '../../electron/engine/callStatus';
import { isAssistantName } from '../../electron/engine/assistantNames';
export type { CallStatus } from '../../electron/engine/callStatus';

export function englishPracticeIntent(text: string, assistant?: string) {
  let phrase = text.trim();
  const wakeName = phrase.match(/^([^,:]+)[,:]\s*(.+)$/);
  if (wakeName && isAssistantName(wakeName[1], assistant)) phrase = wakeName[2];
  phrase = phrase.replace(/[.!?]+$/, '').trim();
  if (/^(?:please\s+)?(?:update|save)\s+(?:(?:my|the)\s+)?english (?:practice )?tracker(?:\s+please)?$/i.test(phrase)
    || /^(?:תעדכן|עדכן|תעדכני)\s+(?:את\s+)?מעקב (?:ה)?אנגלית(?: שלי)?$/.test(phrase)) {
    return { action: 'update' as const };
  }
  if (/^(?:please\s+)?(?:open|show(?: me)?|create)\s+(?:(?:my|the|an)\s+)?english (?:practice )?tracker(?:\s+please)?$/i.test(phrase)
    || /^(?:תראה לי|תפתח|פתח|תיצור|תבנה)\s+(?:את\s+)?(?:לי\s+)?מעקב (?:ה)?אנגלית(?: שלי)?$/.test(phrase)) {
    return { action: 'open' as const };
  }
  if (/^(?:please\s+)?(?:end|finish|save|stop)\s+(?:(?:my|the|this|english)\s+)*(?:practice|practice session|session)(?:\s+please)?$/i.test(phrase)
    || /^(?:תסיים|סיים|תשמור|שמור|בוא נסיים)\s+(?:את\s+)?(?:ה)?תרגול(?: באנגלית)?$/.test(phrase)) {
    return { action: 'finish' as const };
  }
  const start = phrase.match(/^(?:(?:let['’]?s|can we|please|i (?:want|would like) to)\s+)?p(?:ractice|ractise) (?:my |some )?english(?:\s+(?:about|on|for)\s+(.+))?$/i)
    ?? phrase.match(/^start (?:an? )?english practice(?: session)?(?:\s+about\s+(.+))?$/i)
    ?? phrase.match(/^(?:(?:בוא|בואו)\s+)?(?:נתרגל|לתרגל|תרגול|תתחיל תרגול)\s+אנגלית(?:\s+(?:על|בנושא)\s+(.+))?$/);
  return start ? { action: 'start' as const, topic: start[1] } : null;
}

interface Call {
  conversationId: string;
  practiceId?: string;
}

type Voice = ReturnType<typeof useVoice>;


interface CallOptions {
  voice: Voice;
  conversationId?: string;
  draft?: EnglishPracticeSession;
  assistant: string;
  inConversations: boolean;
  navigate: () => void;
  generalBusy: () => boolean;
  /** Stop the reply being written for this call (talking over it) */
  cancelGeneral?: () => void;
  sendGeneral: (text: string, id: string, canSpeak: () => boolean) => Promise<void>;
  /** Talking over Hollo in a call interrupts it (voice setting, off by default) */
  bargeIn?: boolean;
}

export function useConversationCall(options: CallOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // The whole call state is one value. The ref holds the latest one so async code (a listen that
  // ends, a reply that arrives) reads it as it is now, not as it was when that code started.
  const [state, setState] = useState<CallState<Call>>(initialCallState);
  const stateRef = useRef(state);
  const dispatch = useCallback((event: CallEvent<Call>) => {
    const next = callReducer(stateRef.current, event);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
  }, []);
  const now = () => stateRef.current;
  const listenAttempt = useRef(0);
  /** Failed listens in a row (mic or transcription errors); a few are retried before pausing. */
  const listenErrors = useRef(0);
  /** When you last said something in this call: a long silence ends it, so the mic closes */
  const lastHeardAt = useRef(0);

  const [trackerOpen, setTrackerOpen] = useState(false);
  const reviews = useRef(new Set<string>());
  const [reviewing, setReviewing] = useState(false);
  const audioGeneration = useRef(0);
  const speakRequest = useRef<{ id: string; generation: number; streaming: boolean } | null>(null);
  const onSpoken = useRef<(text: string, owner: Call) => void>(() => undefined);
  const [lastSpoken, setLastSpoken] = useState('');

  const setBusy = (phase: CallState<Call>['phase']) => dispatch({ type: 'phase', phase });

  const stopAudio = useCallback(() => {
    audioGeneration.current += 1;
    optionsRef.current.voice.stopListening();
    optionsRef.current.voice.stopSpeaking();
    dispatch({ type: 'waiting', waiting: false });
  }, [dispatch]);

  const endCall = useCallback(() => {
    if (!stateRef.current.call) return;
    dispatch({ type: 'end' });
    stopAudio();
  }, [dispatch, stopAudio]);

  const pauseCall = () => {
    stopAudio();
    dispatch({ type: 'pause' });
  };

  useEffect(() => {
    if (stateRef.current.call && options.conversationId !== stateRef.current.call.conversationId) endCall();
  }, [options.conversationId, endCall]);

  // On the phone a hidden page loses its audio, so the call ends there. On the computer a call keeps
  // going when the window is covered or minimized.
  const remote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  useEffect(() => {
    if (!remote) return undefined;
    const onHidden = () => { if (document.hidden) endCall(); };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [endCall, remote]);

  const currentAudio = (owner: Call, generation: number) => now().call === owner && audioGeneration.current === generation && !(remote && document.hidden);

  const nextTurn = async (owner: Call, generation: number, afterReply = false) => {
    const attempt = ++listenAttempt.current;
    const canListen = () => currentAudio(owner, generation) && !now().muted && listenAttempt.current === attempt;
    const { voice } = optionsRef.current;
    const busy = () => voice.isSpeakingNow() || voice.isListeningNow() || voice.isTranscribingNow() ||
      now().phase === 'answering' || optionsRef.current.generalBusy();
    const deadline = Date.now() + 90_000;
    while (canListen() && busy() && Date.now() < deadline) {
      dispatch({ type: 'waiting', waiting: voice.isSpeakingNow() });
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    if (!canListen()) return;
    dispatch({ type: 'waiting', waiting: false });
    if (busy()) {
      dispatch({ type: 'pause' });
      return;
    }
    if (afterReply) {
      // Give the speaker and room echo time to decay before reopening the mic.
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      if (!canListen()) return;
      // Something started in the meantime (e.g. a late reply): wait for it again instead of
      // stopping here with the mic closed and the call stuck on "Starting audio".
      if (busy()) {
        void nextTurn(owner, generation, true);
        return;
      }
    }
    await voice.startListening({
      call: true,
      auto: true,
      language: owner.practiceId ? 'en-US' : undefined,
      onTranscript: (text) => {
        listenErrors.current = 0;
        lastHeardAt.current = Date.now();
        if (currentAudio(owner, generation)) onSpoken.current(text, owner);
      },
      // In a call, silence is normal: keep listening. Only repeated failures pause the call.
      onIdle: (reason) => {
        if (!currentAudio(owner, generation) || now().muted || listenAttempt.current !== attempt) return;
        // A microphone that sends only silence won't get better by listening again: pause, show why
        if (reason === 'mic') {
          listenErrors.current = 0;
          dispatch({ type: 'pause' });
          return;
        }
        if (reason === 'error') listenErrors.current += 1;
        else listenErrors.current = 0;
        // Nobody has spoken for a while: the call ends and the microphone turns off
        if (reason === 'silence' && Date.now() - lastHeardAt.current > CALL_SILENCE_END_MS) {
          endCall();
          return;
        }
        if (listenErrors.current >= 3) {
          listenErrors.current = 0;
          dispatch({ type: 'pause' });
          return;
        }
        window.setTimeout(() => { if (canListen()) void nextTurn(owner, generation); }, reason === 'error' ? 600 : 0);
      },
    });
  };

  const beginCall = (owner: Call, greeting?: string) => {
    primeVoiceAudio();
    stopAudio();
    listenErrors.current = 0;
    lastHeardAt.current = Date.now();
    dispatch({ type: 'begin', call: owner });
    setLastSpoken('');
    if (owner.practiceId) optionsRef.current.navigate();
    const generation = audioGeneration.current;
    void (async () => {
      if (greeting) await optionsRef.current.voice.speak(greeting, { force: true });
      if (currentAudio(owner, generation)) void nextTurn(owner, generation, Boolean(greeting));
    })();
  };

  const startCall = (greeting?: string, conversationId = optionsRef.current.conversationId) => {
    const { generalBusy, draft } = optionsRef.current;
    if (!conversationId || now().phase || generalBusy() || now().call) return;
    const practiceId = draft?.conversationId === conversationId ? draft.id : undefined;
    beginCall({ conversationId, practiceId }, practiceId ? undefined : greeting);
  };

  const startPractice = async (topic?: string, conversationId = optionsRef.current.conversationId) => {
    const { generalBusy, inConversations } = optionsRef.current;
    const bridge = window.hollo;
    if (!bridge || !conversationId || now().phase || generalBusy()) return;
    primeVoiceAudio();
    endCall();
    const generation = audioGeneration.current;
    dispatch({ type: 'clearError' });
    setBusy('starting');
    try {
      const result = await bridge.beginEnglishPractice(conversationId, topic);
      if (optionsRef.current.conversationId === conversationId && (!inConversations || optionsRef.current.inConversations) && audioGeneration.current === generation && !document.hidden) {
        beginCall({ conversationId, practiceId: result.session.id }, result.opening.content);
      }
    } catch (error) {
      optionsRef.current.navigate();
      dispatch({ type: 'error', error: error instanceof Error ? error.message : 'Could not start English practice.' });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => window.hollo?.onStream?.((event) => {
    const current = speakRequest.current;
    if (!current || event.streamId !== current.id || event.done || current.generation !== audioGeneration.current) return;
    const { voice } = optionsRef.current;
    if (!event.text) {
      voice.stopSpeaking();
      current.streaming = false;
      return;
    }
    if (!current.streaming) current.streaming = voice.beginSpeechStream(true);
    if (current.streaming) voice.pushSpeechStream(event.text);
  }), []);

  const openTracker = () => {
    if (now().call) pauseCall();
    optionsRef.current.navigate();
    setTrackerOpen(true);
  };

  const finishPractice = async (id: string) => {
    const bridge = window.hollo;
    if (!bridge || now().phase === 'starting' || reviews.current.has(id)) return;
    endCall();
    dispatch({ type: 'clearError' });
    reviews.current.add(id);
    setReviewing(true);
    openTracker();
    try {
      await bridge.finishEnglishPractice(id);
    } catch (error) {
      dispatch({ type: 'error', error: error instanceof Error ? error.message : 'Could not finish the practice review.' });
    } finally {
      reviews.current.delete(id);
      setReviewing(reviews.current.size > 0);
    }
  };

  const sendPractice = async (practiceId: string, text: string, spoken: boolean, owner = now().paused ? null : now().call) => {
    const bridge = window.hollo;
    if (!bridge || now().phase) return;
    const { voice } = optionsRef.current;
    const generation = audioGeneration.current;
    const request = { id: `practice-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`, generation, streaming: false };
    const canSpeak = () => owner
      ? currentAudio(owner, generation)
      : spoken && audioGeneration.current === generation && optionsRef.current.inConversations && optionsRef.current.draft?.id === practiceId;
    if (canSpeak()) {
      voice.stopListening();
      voice.stopSpeaking();
      speakRequest.current = request;
    }
    setBusy('answering');
    dispatch({ type: 'clearError' });
    let next = false;
    try {
      const reply = await bridge.englishPracticeTurn(practiceId, text, spoken, request.id);
      if (reply.englishPractice?.kind === 'unavailable') {
        if (canSpeak()) voice.stopSpeaking();
        dispatch({ type: 'pause' });
      } else if (canSpeak()) {
        if (request.streaming && voice.hasSpeechStream()) voice.pushSpeechStream(reply.content, true);
        else await voice.speak(reply.content, { force: true });
        next = Boolean(owner);
      }
    } catch (error) {
      if (canSpeak()) voice.stopSpeaking();
      dispatch({ type: 'fail', error: error instanceof Error ? error.message : 'Could not process this practice turn.' });
    } finally {
      speakRequest.current = null;
      if (now().phase === 'answering') setBusy(null);
    }
    if (next && owner) void nextTurn(owner, generation, true);
  };

  onSpoken.current = (text, owner) => {
    const intent = englishPracticeIntent(text, optionsRef.current.assistant);
    if (/^(?:please )?(?:hang up|(?:end|stop) (?:this |the )?call)[.!?]*$/i.test(text.trim()) || /^(?:נתק|תנתק|(?:תסיים|סיים) (?:את )?השיחה)[.!?]*$/.test(text.trim())) {
      if (owner.practiceId) void finishPractice(owner.practiceId);
      else endCall();
      return;
    }
    if (owner.practiceId && (intent?.action === 'finish' || intent?.action === 'update')) {
      void finishPractice(owner.practiceId);
      return;
    }
    if (intent?.action === 'open' || intent?.action === 'update') {
      openTracker();
      return;
    }
    if (!owner.practiceId && intent?.action === 'start') {
      void startPractice(intent.topic);
      return;
    }
    setLastSpoken(text);
    if (owner.practiceId && !parseModelModeCommand(text, optionsRef.current.assistant) && !parseXTrackingIntent(text, optionsRef.current.assistant) && !parseYouTubeTrackingIntent(text, optionsRef.current.assistant)) {
      void sendPractice(owner.practiceId, text, true, owner);
      return;
    }
    if (now().phase) return;
    const generation = audioGeneration.current;
    setBusy('answering');
    dispatch({ type: 'clearError' });
    void optionsRef.current.sendGeneral(text, owner.conversationId, () => currentAudio(owner, generation))
      .then(() => {
        if (audioGeneration.current !== generation) return; // interrupted: the new turn owns the call
        setBusy(null);
        if (currentAudio(owner, generation) && !now().muted) void nextTurn(owner, generation, true);
      }, (error) => {
        if (audioGeneration.current !== generation) return;
        setBusy(null);
        if (!currentAudio(owner, generation)) return;
        dispatch({ type: 'fail', error: error instanceof Error ? error.message : 'Could not answer this call turn.' });
      });
  };

  const toggleMic = () => {
    const owner = now().call;
    if (!owner) return;
    const { voice } = optionsRef.current;
    if (now().muted || now().paused || now().error) {
      primeVoiceAudio();
      dispatch({ type: 'resume' });
      // A submitted turn will reopen the mic after its own reply.
      if (!now().phase && !voice.isTranscribingNow()) void nextTurn(owner, audioGeneration.current, voice.isSpeakingNow());
      return;
    }
    dispatch({ type: 'mute' });
    listenAttempt.current += 1;
    // Muting mid-sentence sends what was already said instead of dropping it; a turn that is
    // being transcribed finishes on its own and is answered (the mic stays closed after)
    if (voice.hasHeardSpeechNow()) voice.finishListening();
    else if (voice.isListeningNow()) voice.stopListening();
  };

  const sendVoiceTurn = () => optionsRef.current.voice.finishListening();

  const interruptAndListen = () => {
    const owner = now().call;
    if (!owner || now().muted) return;
    primeVoiceAudio();
    // Stop the answer that is still being written too, not only its audio, so the mic opens now
    // instead of after the whole reply was generated
    if (!owner.practiceId) optionsRef.current.cancelGeneral?.();
    stopAudio();
    if (now().phase === 'answering' && !owner.practiceId) setBusy(null);
    dispatch({ type: 'unpause' });
    void nextTurn(owner, audioGeneration.current, true);
  };

  const end = () => {
    const id = now().call?.practiceId;
    if (id) void finishPractice(id);
    else endCall();
  };

  // Barge-in: while Hollo talks (or writes a reply), a second VAD listens on an echo-cancelled
  // mic and interrupts only after 400 ms of confident speech, so a cough or Hollo's own echo
  // through the speakers doesn't cut it off. Same path as the Interrupt button.
  const { call, phase, paused, muted, error } = state;
  const orionHasTheFloor = Boolean(call) && !muted && !paused && !error &&
    (options.voice.isSpeaking || (phase === 'answering' && !call?.practiceId));
  const interruptRef = useRef<() => void>(() => undefined);
  interruptRef.current = interruptAndListen;
  useEffect(() => {
    if (!options.bargeIn || !orionHasTheFloor) return undefined;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let vad: { destroy: () => void } | null = null;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
        if (cancelled) return;
        vad = await startCallVad(stream, {
          onSpeech: () => { if (!cancelled) interruptRef.current(); },
          onSpeechEnd: () => undefined,
        }, { minSpeechMs: 400, positiveSpeechThreshold: 0.7 });
        if (cancelled) vad.destroy();
      } catch (err) {
        console.warn('[Hollo voice] barge-in unavailable:', err instanceof Error ? err.message : err);
      }
    })();
    return () => {
      cancelled = true;
      vad?.destroy();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [options.bargeIn, orionHasTheFloor]);

  const v = options.voice;
  const status = callStatusOf({
    inCall: Boolean(call),
    // A paused call with a mic error is an error you can resume from, not a plain pause
    error: Boolean(error) || (paused && Boolean(v.sttError)),
    speaking: v.isSpeaking,
    transcribing: v.isTranscribing,
    thinking: phase === 'answering',
    muted,
    paused,
    userSpeaking: v.userSpeaking,
    listening: v.isListening,
  });

  return {
    status,
    /** The call's state as one value (call, phase, paused, muted, waitingForVoice, error) */
    state,
    call, phase, paused, error, trackerOpen, reviewing, lastSpoken,
    startCall, toggleMic, sendVoiceTurn, pauseCall, interruptAndListen, end, endCall,
    startPractice, finishPractice, sendPractice, openTracker,
    closeTracker: () => setTrackerOpen(false),
  };
}

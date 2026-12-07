import { useLayoutEffect, useRef } from 'react';
import { AudioLines, Mic, MicOff, PhoneOff, Send } from 'lucide-react';
import type { useConversationCall } from '../hooks/useConversationCall';
import type { ModelRoutingMode } from '../types/hollo';
import { MicErrorText } from './MicErrorText';
import { ModelModeSwitch } from './ModelModeSwitch';
import { HolloMark } from './HolloMark';
import { VoiceWaveform } from './VoiceWaveform';

interface VoiceCallDialogProps {
  assistant: string;
  call: ReturnType<typeof useConversationCall>;
  level: number;
  interim: string;
  micError: string | null;
  modelMode: ModelRoutingMode;
}

export function VoiceCallDialog({ assistant, call, level, interim, micError, modelMode }: VoiceCallDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const practice = Boolean(call.call?.practiceId);
  const { status } = call;
  const title = practice ? 'English practice' : `Voice call with ${assistant}`;
  const STATUS_TEXT: Record<typeof status, string> = {
    idle: '',
    starting: call.state.waitingForVoice ? 'Preparing audio' : 'Starting audio',
    listening: 'Listening',
    userSpeaking: 'Listening to you',
    // The moment after you stop: your turn was caught and is on its way
    transcribing: 'Got it',
    thinking: `${assistant} is thinking`,
    speaking: `${assistant} is speaking`,
    muted: 'Microphone muted',
    paused: 'Microphone paused',
    error: 'Something went wrong',
  };
  const mode = status === 'speaking' ? 'speaking'
    : status === 'listening' || status === 'userSpeaking' ? 'listening'
      : status === 'muted' || status === 'paused' || status === 'error' ? 'paused' : 'waiting';
  // "Opening the mic…" / "Reconnecting the mic…" from the recorder say more than "Listening"
  const statusText = status === 'listening' && interim && !/^Transcribing/.test(interim) ? interim : STATUS_TEXT[status];
  const stopped = status === 'muted' || status === 'paused' || status === 'error';
  const micLabel = status === 'muted' ? 'Unmute microphone' : status === 'error' ? 'Resume' : status === 'paused' ? 'Resume microphone' : 'Mute microphone';
  const hint = status === 'muted' ? 'Microphone muted' : status === 'paused' ? 'Resume when you’re ready to speak.'
    : status === 'listening' || status === 'userSpeaking' ? 'Pause briefly or tap Send to submit your message.' : '';
  const caption = status === 'thinking' || status === 'speaking' || status === 'transcribing' ? call.lastSpoken : '';
  const MicIcon = stopped ? MicOff : Mic;

  return (
    <dialog ref={ref} className="cx-dialog voice-call" aria-labelledby="voice-call-title"
      onCancel={(event) => { event.preventDefault(); call.end(); }}>
      <div className="voice-call__body" data-mode={mode}>
        <div className="voice-call__avatar" aria-hidden="true"><HolloMark size={38} /></div>
        <h2 ref={heading} id="voice-call-title" tabIndex={-1}>{title}</h2>
        <ModelModeSwitch mode={modelMode} />
        <div className="voice-call__status" role="status" data-status={status}><i aria-hidden="true" />{statusText}</div>
        <div className="voice-call__wave" aria-hidden="true">
          <VoiceWaveform active={mode === 'listening' || mode === 'speaking'} level={level} bars={11} />
        </div>
        <div className="voice-call__caption">
          {call.error ? <span role="alert">{call.error}</span>
            : micError && status === 'error' ? <MicErrorText error={micError} />
              : <span dir="auto">{caption || hint}</span>}
        </div>
        <div className="voice-call__actions">
          <button type="button" className="voice-call__button" onClick={call.toggleMic}>
            <MicIcon size={19} aria-hidden="true" /> {micLabel}
          </button>
          {(status === 'listening' || status === 'userSpeaking') && (!interim || status === 'userSpeaking') && (
            <button type="button" className="voice-call__button voice-call__button--turn" onClick={call.sendVoiceTurn}>
              <Send size={19} aria-hidden="true" /> Send
            </button>
          )}
          {(status === 'speaking' || (status === 'thinking' && !practice)) && !call.state.muted && (
            <button type="button" className="voice-call__button voice-call__button--turn" onClick={call.interruptAndListen}>
              <AudioLines size={19} aria-hidden="true" /> Interrupt
            </button>
          )}
          <button type="button" className="voice-call__button voice-call__button--end" onClick={call.end}>
            <PhoneOff size={19} aria-hidden="true" /> {practice ? 'Finish practice' : 'End call'}
          </button>
        </div>
      </div>
    </dialog>
  );
}

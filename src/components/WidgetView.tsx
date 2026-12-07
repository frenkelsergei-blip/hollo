import React, { useEffect, useRef, useState } from 'react';
import { MOD_KEY, SHIFT_KEY } from '../utils/platform';
import { BUILTIN_PLUGINS, pluginHiddenViews } from '../../electron/engine/plugins';
import { extensionPlugins, extensionScreens } from '../extensions';

const ALL_PLUGINS = [...BUILTIN_PLUGINS, ...extensionPlugins()];
import { assistantNameOf } from '../utils/assistantName';
import {
  Mic,
  ArrowUp,
  Volume2,
  VolumeX,
  Square,
  MessageSquare,
  Cpu,
  Plug,
  Maximize2,
  Pin,
  PinOff,
  X,
  Check,
  AlertCircle,
  ChevronRight,
} from 'lucide-react';
import { Character } from './Character';
import { HolloMark } from './HolloMark';
import { VoiceWaveform } from './VoiceWaveform';
import { MarkdownText } from './MarkdownText';
import { MicErrorText } from './MicErrorText';
import { PendingActionCards } from './PendingActionCards';
import { ModelModeSwitch } from './ModelModeSwitch';
import { OrbStatus, HolloAppState } from '../types/hollo';
import { mainButtonAction, turnLabel, turnStateOf } from '../../electron/engine/turnTaking';

interface WidgetViewProps {
  state: HolloAppState;
  orbStatus: OrbStatus;
  audioLevel: number;
  isListening: boolean;
  isSpeaking: boolean;
  interimTranscript: string;
  /** The sentence being spoken now (caption) */
  spokenLine?: { text: string; lang: 'he' | 'en' } | null;
  sttError: string | null;
  onToggleListen: () => void;
  onToggleTts: () => void;
  onStopSpeaking: () => void;
  onSendPrompt: (text: string) => Promise<void>;
  streamingText?: string;
}


const QUICK_JUMPS = [
  { label: 'Conversations', icon: MessageSquare, view: 'conversations' },
  { label: 'Model router', icon: Cpu, view: 'router' },
  { label: 'Connections', icon: Plug, view: 'connections' },
];

const ICON_STROKE = 1.6;

export const WidgetView: React.FC<WidgetViewProps> = ({
  state,
  orbStatus,
  audioLevel,
  isListening,
  isSpeaking,
  interimTranscript,
  spokenLine,
  sttError,
  onToggleListen,
  onToggleTts,
  onStopSpeaking,
  onSendPrompt,
  streamingText,
}) => {
  const name = assistantNameOf(state);
  const [input, setInput] = useState('');
  const [pinned, setPinned] = useState(true);
  useEffect(() => {
    void window.hollo?.isWidgetPinned?.().then((v) => setPinned(Boolean(v)));
  }, []);
  const [sending, setSending] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const activeConv =
    state.conversations.find((c) => c.id === state.activeConversationId) || state.conversations[0];
  const recentMessages = (activeConv?.messages || []).slice(-12);
  const lastAssistantIdx = (() => {
    for (let i = recentMessages.length - 1; i >= 0; i--) if (recentMessages[i].role === 'assistant') return i;
    return -1;
  })();
  const busy = Boolean(streamingText) || sending;

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [recentMessages.length, sending, streamingText]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setSending(true);
    try {
      await onSendPrompt(text);
    } finally {
      setSending(false);
    }
  };

  // Who has the floor, the same way the main window decides it
  const tone = turnStateOf({ listening: isListening, speaking: isSpeaking, thinking: orbStatus === 'thinking' || orbStatus === 'delegating' || sending });
  const lastUser = [...recentMessages].reverse().find((m) => m.role === 'user')?.content || '';
  const lang = /[\u0590-\u05FF]/.test(lastUser) ? 'he' : 'en';
  const label = turnLabel(tone, lang, name);
  const action = mainButtonAction(tone);
  const ActionIcon = action === 'send' ? ArrowUp : action === 'cancel' ? X : action === 'stop' ? Square : Mic;

  return (
    <div className="orion-widget">
      <article className="orion-widget__card">
        {/* Title bar — drag handle */}
        <header className="orion-widget__head orion-drag">
          <div className="orion-widget__brand">
            <span className="orion-widget__mark">
              <HolloMark size={22} />
            </span>
            <strong>{name}</strong>
          </div>
          <div className="orion-widget__tools orion-no-drag">
            <ModelModeSwitch mode={state.modelRoutingMode} />
            <button
              type="button"
              onClick={onToggleTts}
              className="orion-widget__icon-btn"
              data-on={state.voice.ttsEnabled}
              title={state.voice.ttsEnabled ? 'Voice replies on — click to mute' : 'Voice replies muted'}
              aria-label={state.voice.ttsEnabled ? 'Mute voice replies' : 'Turn on voice replies'}
            >
              {state.voice.ttsEnabled ? <Volume2 size={18} strokeWidth={ICON_STROKE} /> : <VolumeX size={18} strokeWidth={ICON_STROKE} />}
            </button>
            <button
              type="button"
              onClick={() => void window.hollo?.setWidgetPinned?.(!pinned).then((v) => setPinned(Boolean(v)))}
              className="orion-widget__icon-btn"
              data-on={pinned}
              title={pinned ? 'Pinned on top — click to unpin' : 'Pin on top of other windows'}
              aria-label={pinned ? 'Unpin widget' : 'Pin widget on top'}
            >
              {pinned ? <Pin size={17} strokeWidth={ICON_STROKE} /> : <PinOff size={17} strokeWidth={ICON_STROKE} />}
            </button>
            <button
              type="button"
              onClick={() => window.hollo?.openMainWindow('conversations')}
              className="orion-widget__icon-btn"
              title="Open the full Hollo window"
              aria-label="Open the full Hollo window"
            >
              <Maximize2 size={16} strokeWidth={ICON_STROKE} />
            </button>
            <button
              type="button"
              onClick={() => window.hollo?.hideWidget()}
              className="orion-widget__icon-btn"
              title={`Hide widget (${MOD_KEY}${SHIFT_KEY}Space)`}
              aria-label="Hide widget"
            >
              <X size={19} strokeWidth={ICON_STROKE} />
            </button>
          </div>
        </header>

        {/* Voice stage — companion + turn line + mic */}
        <div className="orion-widget__voice">
          <div className="orion-widget__buddy" title={`Tap to talk to ${name}`}>
            <Character
              status={orbStatus}
              audioLevel={audioLevel}
              onClick={onToggleListen}
              className="w-full h-full"
            />
          </div>
          <div className="orion-widget__voice-side">
            <span className="orion-widget__status" data-tone={tone} aria-live="polite">
              <i />
              <span dir="auto">{label.status}</span>
              <small className="orion-widget__hint" dir="auto">· {label.hint}</small>
            </span>
            <div className="orion-widget__voice-row">
              <button
                type="button"
                onClick={onToggleListen}
                className="orion-widget__mic"
                data-on={isListening}
                data-action={action}
                title={label.hint}
                aria-label={label.hint}
                aria-pressed={isListening}
              >
                <ActionIcon size={action === 'stop' ? 13 : 19} strokeWidth={ICON_STROKE} fill={action === 'stop' ? 'currentColor' : 'none'} />
              </button>
              {(isListening || isSpeaking) && (
                <VoiceWaveform active level={audioLevel} bars={9} className="orion-widget__wave" />
              )}
            </div>
            {isListening && interimTranscript && (
              <p className="orion-widget__interim" dir="auto">
                “{interimTranscript}”
              </p>
            )}
            {!isListening && isSpeaking && spokenLine && (
              <p key={spokenLine.text} className="orion-widget__interim orion-caption" dir={spokenLine.lang === 'he' ? 'rtl' : 'ltr'} lang={spokenLine.lang} aria-live="polite">
                {spokenLine.text}
              </p>
            )}
            {sttError && (
              <div className="orion-widget__error">
                <MicErrorText error={sttError} />
              </div>
            )}
          </div>
        </div>

        {/* Conversation — the latest reply reads like the concept's single line; earlier turns sit above it */}
        <div className="orion-widget__thread orion-scroll select-text">
          {recentMessages.length === 0 && !busy ? (
            <div className="orion-widget__empty">
              <p className="orion-widget__empty-title">
                What can I do <em>for you?</em>
              </p>
              <p>Ask me to search the web, check your day, add a reminder, or answer any question.</p>
            </div>
          ) : (
            recentMessages.map((msg, idx) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="orion-widget__user" dir="auto">
                    {msg.content}
                  </div>
                );
              }
              const latest = idx === lastAssistantIdx && !busy;
              return (
                <div key={msg.id} className="orion-widget__reply" data-latest={latest} dir="auto">
                  <MarkdownText content={msg.content} />
                  <PendingActionCards message={msg} conversationId={state.activeConversationId} />
                  {msg.toolTrace && msg.toolTrace.length > 0 && (
                    <div className="orion-widget__trace">
                      {msg.toolTrace.map((t, i) => (
                        <span key={i} data-status={t.status}>
                          {t.status === 'ok' ? (
                            <Check size={12} strokeWidth={2} />
                          ) : (
                            <AlertCircle size={12} strokeWidth={ICON_STROKE} />
                          )}
                          {t.connectorId}.{t.action}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {streamingText ? (
            <div className="orion-widget__reply" data-latest="true" dir="auto">
              <MarkdownText content={streamingText} />
            </div>
          ) : (
            sending && (
              <div className="orion-widget__thinking">
                <i />
                <i />
                <i />
                <span>{name} is thinking</span>
              </div>
            )
          )}
          <div ref={chatBottomRef} />
        </div>

        {/* Composer */}
        <form onSubmit={handleSubmit} className="orion-widget__compose">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message ${name}…`}
            aria-label={`Message ${name}`}
            dir="auto"
          />
          <button type="submit" disabled={sending} className="orion-widget__send" aria-label="Send message">
            <ArrowUp size={19} strokeWidth={1.7} />
          </button>
        </form>

        {/* Footer — open Hollo + quick jumps */}
        <footer className="orion-widget__foot">
          <button type="button" className="orion-widget__open" onClick={() => window.hollo?.openMainWindow('home')}>
            Open Hollo
            <ChevronRight size={15} strokeWidth={ICON_STROKE} />
          </button>
          <nav className="orion-widget__jumps" aria-label="Jump to">
            {[...QUICK_JUMPS, ...extensionScreens().map((x) => ({ label: x.label, icon: x.icon, view: x.view }))].filter((item) => !pluginHiddenViews(state, ALL_PLUGINS).includes(item.view)).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => window.hollo?.openMainWindow(item.view)}
                  className="orion-widget__icon-btn"
                  title={item.label}
                  aria-label={item.label}
                >
                  <Icon size={16} strokeWidth={ICON_STROKE} />
                </button>
              );
            })}
          </nav>
        </footer>
      </article>
    </div>
  );
};

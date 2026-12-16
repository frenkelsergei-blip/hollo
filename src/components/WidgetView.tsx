import React, { useEffect, useRef, useState } from 'react';
import { MOD_KEY, SHIFT_KEY } from '../utils/platform';
import { BUILTIN_PLUGINS, pluginHiddenViews } from '../../electron/engine/plugins';
import { extensionPlugins, extensionScreens } from '../extensions';

const allPlugins = () => [...BUILTIN_PLUGINS, ...extensionPlugins()];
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
  Check,
  AlertCircle,
  Loader2,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import { FAILED, NUDGE_ICON, resultState, useNudges } from './companion/Nudges';
import type { Nudge, NudgeAction } from '../utils/nudges';
import { paletteStyle } from './companion/palettes';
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


export const QUICK_JUMPS = [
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
  // Hollo's own suggestions, the same ones (and the same pacing log) as the main window's chat
  const suggestionsOn = state.appearance.widget?.suggestions !== false;
  const shortcutsChosen = state.appearance.widget?.shortcuts;
  const lastAt = recentMessages.length ? recentMessages[recentMessages.length - 1].timestamp : 0;
  // the talk going on now (last 20 minutes): suggestions then stay on its topic, as in the main window
  const talk = lastAt && Date.now() - lastAt < 20 * 60_000 ? recentMessages.slice(-2).map((m) => m.content).join('\n') : '';
  const nudges = useNudges(state, !suggestionsOn || busy || isListening || Boolean(input.trim()), (prompt) => void onSendPrompt(prompt), talk);
  const shownNudges = suggestionsOn ? nudges.shown.filter((x) => x.at >= lastAt || !recentMessages.length) : [];

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [recentMessages.length, sending, streamingText, shownNudges.length]);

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
  // Direction: the widget follows the language you last wrote in (Hebrew → right to left), like its
  // status line and suggestion chips; each message keeps its own direction (dir="auto")
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const action = mainButtonAction(tone);
  // night as in the main window: your choice, else the computer's light/dark
  const night = state.appearance.mode === 'dark' ? true : state.appearance.mode === 'light' ? false
    : typeof document !== 'undefined' && document.documentElement.dataset.mode === 'dark';
  const ActionIcon = action === 'send' ? ArrowUp : action === 'cancel' ? X : action === 'stop' ? Square : Mic;

  return (
    <div className="orion-widget">
      {/* The same Companion look as the main window: your background's gradient behind the companion
          (Lantern at night, with the lantern in its hand), and the conversation on a paper sheet below */}
      <article className="orion-widget__card cmp-app cmp-widget" data-night={night ? 'true' : undefined} style={paletteStyle(state.appearance.canvas, night)}>
        {/* Title bar — drag handle */}
        <header className="orion-widget__head orion-drag">
          <div className="orion-widget__brand">
            {/* the app is always Hollo (the companion's own name is on the stage and in "Message …") */}
            <span className="orion-widget__mark">
              <HolloMark size={22} color="currentColor" />
            </span>
            <span className="cmp-word orion-widget__word">Hollo<i>.</i></span>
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

        {/* Stage: the companion in the middle (tap it to talk), one quiet line under it */}
        <div className="orion-widget__voice orion-widget__stage">
          <div className="orion-widget__buddy cmp-buddy" title={`Tap to talk to ${name}`}>
            <Character
              status={orbStatus}
              audioLevel={audioLevel}
              onClick={onToggleListen}
              className="w-full h-full"
            />
          </div>
          <span className="orion-widget__status" data-tone={tone} aria-live="polite" dir={dir} lang={lang}>
            <i />
            <span>{label.status}</span>
            <small className="orion-widget__hint">· {label.hint}</small>
            {(isListening || isSpeaking) && <VoiceWaveform active level={audioLevel} bars={7} className="orion-widget__wave" />}
          </span>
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

        <div className="orion-widget__sheet">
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
                </div>
              );
            })
          )}
          {/* Suggestions that came after the last message, as small cards with their buttons */}
          {!busy && shownNudges.map((x) => (
            <WidgetNudge key={x.nudge.key} nudge={x.nudge} result={nudges.done[x.nudge.key]} onAction={(n, a) => void nudges.run(n, a)} />
          ))}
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

        {/* The next suggestions, one tap each */}
        {suggestionsOn && !busy && nudges.chips.length > 0 && (
          <div className="orion-widget__chips" dir={dir}>
            {nudges.chips.map((n) => {
              const Icon = NUDGE_ICON[n.icon];
              return (
                <button key={n.key} type="button" dir="auto" title={n.chipSub ? `${n.chip} · ${n.chipSub}` : n.chip} onClick={() => nudges.reveal(n.key)}>
                  <Icon size={14} strokeWidth={1.8} />
                  <span>{n.chip}{n.chipSub && <small> · {n.chipSub}</small>}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Composer: type, or talk (the same pill as the main window: mic, and send once you type) */}
        <form onSubmit={handleSubmit} className="orion-widget__compose">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message ${name}…`}
            aria-label={`Message ${name}`}
            dir="auto"
          />
          {input.trim() ? (
            <button type="submit" disabled={sending} className="orion-widget__send" aria-label="Send message">
              <ArrowUp size={18} strokeWidth={1.8} />
            </button>
          ) : (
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
              <ActionIcon size={action === 'stop' ? 12 : 18} strokeWidth={1.7} fill={action === 'stop' ? 'currentColor' : 'none'} />
            </button>
          )}
        </form>

        {/* Footer: quick jumps into the main window, and the main window itself */}
        <footer className="orion-widget__foot">
          <nav className="orion-widget__jumps" aria-label="Jump to">
            {[...QUICK_JUMPS, ...extensionScreens().map((x) => ({ label: x.label, icon: x.icon, view: x.view }))].filter((item) => !pluginHiddenViews(state, allPlugins()).includes(item.view) && (!shortcutsChosen || shortcutsChosen.includes(item.view))).map((item) => {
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
          <button type="button" className="orion-widget__open" onClick={() => window.hollo?.openMainWindow('home')}>
            <HolloMark size={14} color="currentColor" />
            Open {name}
          </button>
        </footer>
        </div>
      </article>
    </div>
  );
};

/** A suggestion in the widget: what it is, and its buttons (the main thing and "not now"). */
const WidgetNudge: React.FC<{ nudge: Nudge; result?: string; onAction: (n: Nudge, a: NudgeAction) => void }> = ({ nudge, result, onAction }) => {
  const Icon = NUDGE_ICON[nudge.icon];
  const main = nudge.actions.find((a) => 'primary' in a && a.primary) ?? nudge.actions[0];
  const no = nudge.actions.find((a) => a !== main && (a.kind === 'dismiss' || (a.kind === 'inbox' && a.action === 'dismiss')));
  return (
    <div className="orion-widget__nudge" dir={nudge.rtl ? 'rtl' : 'ltr'}>
      <p dir="auto">{nudge.text}</p>
      <div className="orion-widget__nudge-card">
        <span className="orion-widget__nudge-icon"><Icon size={15} strokeWidth={1.8} /></span>
        <div>
          <small dir="auto">{nudge.eyebrow}</small>
          {nudge.card && <strong dir="auto">{nudge.card.title}</strong>}
          {nudge.card?.sub && <span dir="auto">{nudge.card.sub}</span>}
          {result ? (
            <em role="status">{resultState(result) === 'busy' ? <Loader2 size={13} strokeWidth={2} className="animate-spin" /> : resultState(result) === 'error' ? <AlertCircle size={13} strokeWidth={2} /> : <Check size={13} strokeWidth={2} />} {result.replace(FAILED, '')}</em>
          ) : (
            <div className="orion-widget__nudge-actions">
              {main && <button type="button" data-primary="true" onClick={() => onAction(nudge, main)}>{main.label}</button>}
              {no && <button type="button" onClick={() => onAction(nudge, no)}>{no.label}</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

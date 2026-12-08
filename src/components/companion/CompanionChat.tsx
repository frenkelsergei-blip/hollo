import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Plus, Sun, Sparkles, CalendarDays, Square, User } from 'lucide-react';
import { Character } from '../Character';
import { MarkdownText } from '../MarkdownText';
import { PendingActionCards } from '../PendingActionCards';
import { MicErrorText } from '../MicErrorText';
import { HolloMark } from '../HolloMark';
import { stamp } from '../../utils/stamp';
import { NUDGE_ICON, NudgeLine, useNudges } from './Nudges';
import { quickActionsOf } from '../../utils/quickActions';
import { isBriefRequest, playTodayBrief } from '../../utils/brief';
import type { ChatMessage, Conversation, OrbStatus, HolloAppState } from '../../types/hollo';

/** How many turns stay fully visible; older ones fade back (they are still there when you scroll up). */
const FRESH_MESSAGES = 2;
/** How much history the always-on chat keeps on screen. */
const SHOWN_MESSAGES = 24;

export interface CompanionChatProps {
  state: HolloAppState;
  name: string;
  conversation?: Conversation;
  streamingText?: string;
  busy: boolean;
  delegating: boolean;
  orbStatus: OrbStatus;
  audioLevel: number;
  isListening: boolean;
  /** The mic button is a Stop button: listening, speaking, or in a call */
  voiceActive?: boolean;
  interimTranscript: string;
  sttError?: string | null;
  notice?: string | null;
  sendError?: string;
  night: boolean;
  panelOpen: boolean;
  onSend: (text: string) => Promise<void>;
  onCancel: () => void;
  onToggleListen: () => void;
  onNewChat: () => void;
  onToggleNight: () => void;
  onEverything: () => void;
  /** Names on the phone's sheet handle ("Today · Discover · Routines") */
  sheetNames?: string;
}

/** Text that opens in Hebrew or Arabic reads right to left. */
const RTL = /^[^A-Za-z\u0590-\u05FF\u0600-\u06FF]*[\u0590-\u05FF\u0600-\u06FF]/;

const Spinner: React.FC = () => (
  <span className="cmp-spin" aria-hidden>
    {Array.from({ length: 8 }, (_, i) => <i key={i} />)}
  </span>
);

const HolloLine: React.FC<{ msg?: ChatMessage; text?: string; conversationId?: string; old?: boolean }> = ({ msg, text, conversationId, old }) => (
  // A short answer is said big, in the serif; a long one (a list, a plan) reads as calmer text
  <div className="cmp-msg cmp-msg--orion" data-mid-id={msg?.id} dir={/^[^A-Za-z\u0590-\u05FF\u0600-\u06FF]*[\u0590-\u05FF\u0600-\u06FF]/.test(msg?.content ?? text ?? '') ? 'rtl' : 'ltr'} data-old={old ? 'true' : undefined}
    data-long={(msg?.content ?? text ?? '').length > 260 || /\n\s*([-*•]|\d+\.)\s/.test(msg?.content ?? text ?? '') ? 'true' : undefined}
    // the more there is to say, the smaller it is said: short = big serif, a few sentences = medium
    data-mid={(msg?.content ?? text ?? '').length > 90 ? 'true' : undefined}>
    <span className="cmp-msg__mark" aria-hidden><HolloMark size={22} color="currentColor" /></span>
    <div className="cmp-msg__body" dir="auto">
      <MarkdownText content={msg?.content ?? text ?? ''} />
      {/* no sources or tool names under answers: the chat is questions and answers (ask for the source if you want it) */}
      {msg && conversationId && <PendingActionCards message={msg} conversationId={conversationId} />}
      {msg?.timestamp ? <time className="cmp-time" dateTime={new Date(msg.timestamp).toISOString()}>{stamp(msg.timestamp, RTL.test(msg.content))}</time> : null}
    </div>
  </div>
);

/**
 * The conversation that never leaves the screen (v3 Companion). Older turns fade back, the newest is big
 * and clear, suggestions sit just above the input, and the companion stands next to the input.
 */
export const CompanionChat: React.FC<CompanionChatProps> = ({
  state, name, conversation, streamingText, busy, delegating, orbStatus, audioLevel, isListening, voiceActive, interimTranscript,
  sttError, notice, sendError, night, panelOpen, onSend, onCancel, onToggleListen, onNewChat, onToggleNight, onEverything, sheetNames = 'Today · Discover · Routines',
}) => {
  const [draft, setDraft] = useState('');
  const threadRef = useRef<HTMLDivElement>(null);
  // History → a topic: show the chat from that moment on (it can be far back) and bring it into view
  const [jumpId, setJumpId] = useState<string | null>(null);
  useEffect(() => {
    const onJump = (e: Event) => setJumpId(String((e as CustomEvent).detail || '') || null);
    window.addEventListener('orion:jump', onJump);
    return () => window.removeEventListener('orion:jump', onJump);
  }, []);
  useEffect(() => setJumpId(null), [conversation?.id]);
  const all = (conversation?.messages ?? []).filter((m) => m.role === 'user' || m.role === 'assistant');
  const jumpAt = jumpId ? all.findIndex((m) => m.id === jumpId) : -1;
  const recent = Math.max(0, all.length - SHOWN_MESSAGES);
  const messages = all.slice(jumpAt >= 0 ? Math.min(Math.max(0, jumpAt - 1), recent) : recent);
  const last = messages[messages.length - 1];

  // Keep the newest line in view as it is written, and when the layout changes (fonts load, the panel
  // opens) — unless you scrolled up to read something older.
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
  }, [messages.length, conversation?.id]);
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [streamingText, busy]);
  useLayoutEffect(() => {
    const el = threadRef.current;
    const target = jumpId ? el?.querySelector<HTMLElement>(`[data-mid-id="${jumpId}"]`) : null;
    if (!el || !target) return;
    stick.current = false;
    el.scrollTop = Math.max(0, target.offsetTop - el.offsetTop - 24);
    target.dataset.jump = 'true';
    const t = window.setTimeout(() => { delete target.dataset.jump; }, 2600);
    return () => window.clearTimeout(t);
  }, [jumpId]);
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => ro.disconnect();
  }, [messages.length, streamingText ? 1 : 0]);

  // Phone keyboard: iOS pans the whole page up to show the input, which pushed the header under the
  // status bar. Instead the layout shrinks to the space above the keyboard and the page never scrolls.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !document.querySelector('.cmp-app--phone')) return;
    const root = document.documentElement;
    const apply = () => {
      // Only while the keyboard is up: iOS (home-screen app especially) can report a visual viewport a
      // status bar shorter than the screen otherwise, which left an empty strip under the app
      const kb = vv.height < window.innerHeight * 0.8;
      if (kb) root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      else root.style.removeProperty('--vvh');
      root.toggleAttribute('data-kb', kb); // the keyboard is up
      if (window.scrollY || vv.offsetTop) window.scrollTo(0, 0);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      root.style.removeProperty('--vvh');
      root.removeAttribute('data-kb');
    };
  }, []);

  const submit = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setDraft('');
    try {
      await onSend(clean);
    } catch {
      setDraft((current) => current || clean);
    }
  };

  // Hollo's own suggestions during the day: in the chat as lines with buttons, the next ones as chips
  const nudges = useNudges(state, busy || isListening || Boolean(draft.trim()), (prompt) => void submit(prompt));
  // a new suggestion (or its result) comes into view like a new message, unless you are reading back
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [nudges.shown.length, Object.keys(nudges.done).length]);
  const nudgeChips = nudges.chips.map((n) => {
    const a = n.actions[0];
    return { label: n.chip, icon: NUDGE_ICON[n.icon], run: () => void nudges.run(n, a) };
  });
  const chips = [...nudgeChips, ...quickActionsOf(state).map((q) => ({
    label: q.label,
    icon: isBriefRequest(q.prompt) ? Sun : /today|week|plan|schedule|היום|שבוע/i.test(`${q.label} ${q.prompt}`) ? CalendarDays : Sparkles,
    run: () => (isBriefRequest(q.prompt) ? playTodayBrief() : void submit(q.prompt)),
  }))].slice(0, 2);

  // One status line: what Hollo is doing right now
  const status = isListening
    ? { text: interimTranscript || 'Listening…', live: true }
    : delegating
    ? { text: `${name} is handing this to your agents…`, live: true }
    : busy && !streamingText
    ? { text: `${name} is reading…`, live: true }
    : null;

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) { setElapsed(0); return; }
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [busy]);

  const firstName = (state.userName || '').trim().split(/\s+/)[0];

  return (
    <section className="cmp-talk" aria-label={`Conversation with ${name}`}>
      <header className="cmp-top">
        <div className="cmp-brand">
          <HolloMark size={30} color="currentColor" />
          <span className="cmp-word">Hollo<i>.</i></span>
        </div>
        <div className="cmp-top__actions">
          <button type="button" className="cmp-ghost cmp-ghost--icon" onClick={onNewChat} title="New conversation" aria-label="New conversation">
            <Plus size={19} strokeWidth={1.7} />
          </button>
          {!panelOpen && (
            <button type="button" className="cmp-ghost" onClick={onEverything}>
              <svg viewBox="0 0 24 24" aria-hidden><circle cx="8.5" cy="12" r="5.5" /><circle cx="15.5" cy="12" r="5.5" /></svg>
              <span>Everything</span>
            </button>
          )}
        </div>
      </header>

      <div className="cmp-thread" ref={threadRef} aria-live="polite"
        // Only your own scrolling (wheel, touch) unpins the newest line; layout changes never do
        onWheel={(e) => { if (e.deltaY < 0) stick.current = false; }}
        onTouchMove={() => { stick.current = false; }}
        onScroll={(e) => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) stick.current = true; }}>
        {messages.length === 0 && !streamingText && (
          <HolloLine text={`${greeting()}${firstName ? `, ${firstName}` : ''}. What's on your mind?`} />
        )}
        {messages.length === 0 && nudges.shown.map((x) => (
          <NudgeLine key={x.nudge.key} item={x} result={nudges.done[x.nudge.key]} onAction={(n, a) => void nudges.run(n, a)} />
        ))}
        {messages.map((m, i) => {
          const old = i < messages.length - FRESH_MESSAGES;
          // a quiet divider where the talk turns to a new topic
          const prevTopic = m.role === 'user' ? [...messages.slice(0, i)].reverse().find((x) => x.role === 'user' && x.topic)?.topic : undefined;
          const divider = m.role === 'user' && m.topic && m.topic !== prevTopic
            ? <div key={`t-${m.id}`} className="cmp-topic" data-old={old ? 'true' : undefined} dir="auto"><span>{m.topic}</span></div> : null;
          // suggestions Hollo brought up after this message (and before the next one)
          const nextAt = messages[i + 1]?.timestamp ?? Infinity;
          const after = nudges.shown.filter((x) => x.at >= m.timestamp && x.at < nextAt)
            .map((x) => <NudgeLine key={x.nudge.key} item={x} result={nudges.done[x.nudge.key]} old={i < messages.length - 1} onAction={(n, a) => void nudges.run(n, a)} />);
          return m.role === 'user' ? (
            <React.Fragment key={m.id}>
            {divider}
            <div className="cmp-msg cmp-msg--you" data-old={old ? 'true' : undefined} data-mid-id={m.id}
              dir={/^[^A-Za-z\u0590-\u05FF\u0600-\u06FF]*[\u0590-\u05FF\u0600-\u06FF]/.test(m.content) ? 'rtl' : 'ltr'}>
              <span className="cmp-msg__you" aria-hidden><User size={18} strokeWidth={1.7} /></span>
              <p dir="auto">{m.content}<time className="cmp-time" dateTime={new Date(m.timestamp).toISOString()}>{stamp(m.timestamp, RTL.test(m.content))}</time></p>
            </div>
            {after}
            </React.Fragment>
          ) : (
            <React.Fragment key={m.id}>
            <HolloLine msg={m} conversationId={conversation?.id} old={old} />
            {after}
            </React.Fragment>
          );
        })}
        {streamingText && <HolloLine text={streamingText} />}
      </div>

      <div className="cmp-dock">
        {(notice || (sttError && !isListening) || sendError) && (
          <p className="cmp-notice" role="alert" dir="auto">
            {sttError && !isListening ? <MicErrorText error={sttError} /> : notice || sendError}
          </p>
        )}
        {status ? (
          <div className="cmp-status" aria-live="polite">
            <Spinner />
            <span dir="auto">{status.text}</span>
            {busy && elapsed > 2 && <em>{elapsed}s</em>}
            {busy && (
              <button type="button" onClick={onCancel} className="cmp-status__stop" aria-label="Stop">
                <Square size={11} fill="currentColor" />
              </button>
            )}
          </div>
        ) : (
          !last || last.role === 'assistant' ? (
            <div className="cmp-suggest" dir={last && RTL.test(last.content) ? 'rtl' : 'ltr'}>
              {chips.map((c) => {
                const Icon = c.icon;
                return (
                  <button key={c.label} type="button" className="cmp-chip" dir={RTL.test(c.label) ? 'rtl' : 'ltr'} onClick={c.run}>
                    <Icon size={17} strokeWidth={1.7} />
                    <span dir="auto">{c.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null
        )}
        <div className="cmp-ask-row">
          <div className="cmp-buddy" title={`Tap to talk to ${name}`}>
            <Character status={orbStatus} audioLevel={audioLevel} onClick={onToggleListen} className="w-full h-full" />
            {/* the companion's own name, on a small tag at its feet (the app itself is always Hollo) */}
            <span className="cmp-nametag" aria-hidden>
              <span className="cmp-nametag__name" dir="auto">{name}</span>
              <svg className="cmp-nametag__arrow" viewBox="0 0 60 44" fill="none">
                <path d="M54 6C40 4 22 10 12 30" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M6 24l6 7 8-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </div>
          <form className="cmp-ask" onSubmit={(e) => { e.preventDefault(); void submit(draft); }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Talk to ${name}…`}
              aria-label={`Talk to ${name}`}
              autoComplete="off"
              dir="auto"
            />
            {/* While Hollo listens, talks or is in a call this is a Stop button, like in other chat apps */}
            <button type="button" className="cmp-ask__mic" data-on={isListening ? 'true' : undefined} data-stop={voiceActive || isListening ? 'true' : undefined}
              onClick={onToggleListen} aria-label={voiceActive || isListening ? 'Stop' : `Talk to ${name}`} title={voiceActive || isListening ? 'Stop' : `Talk to ${name}`}>
              {voiceActive || isListening ? <Square size={20} fill="currentColor" strokeWidth={0} /> : <Mic size={27} strokeWidth={1.6} />}
            </button>
            {draft.trim() && (
              <button type="submit" className="cmp-ask__send" disabled={busy} aria-label="Send">
                <ArrowUp size={21} strokeWidth={2} />
              </button>
            )}
          </form>
        </div>
        <button type="button" className="cmp-sheet-handle" onClick={onEverything} aria-label="Open panels">
          <span className="bar" />
          <span className="names">{sheetNames}</span>
        </button>
      </div>
    </section>
  );
};

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

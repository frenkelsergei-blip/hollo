import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ChevronsRight, Maximize2, Mic, Plus, Sun, Sparkles, CalendarDays, Square, User, ImagePlus, X, Paperclip, FileText, FileSpreadsheet, Link2, CornerDownRight } from 'lucide-react';
import { HolidayBackdrop } from '../avatar/companion/HolidayBackdrop';
import { CompanionNameTag } from '../avatar/companion/CompanionNameTag';
import { hasHolidayOutfit, holidayBackgroundsOn, holidayOutfitFor, holidayOutfitModeOf, nightBackdropOf, useHolidayScene } from '../avatar/companion/holidayScenes';
import { WeatherFx, type WeatherScene } from './weather/WeatherFx';
import { Character } from '../Character';
import { MarkdownText } from '../MarkdownText';
import { PendingActionCards } from '../PendingActionCards';
import { HelperReportCard } from '../helpers/HelperReportCard';
import { HelperVisitor } from '../helpers/HelperVisitor';
import { ReminderCard } from '../reminders/ReminderCard';
import { MicErrorText } from '../MicErrorText';
import { HolloMark } from '../HolloMark';
import { stamp } from '../../utils/stamp';
import { NUDGE_ICON, NudgeLine, SuggestLevelButton, SuggestNoteLine, useNudges } from './Nudges';
import { quickActionsOf } from '../../utils/quickActions';
import { isBriefRequest, playTodayBrief } from '../../utils/brief';
import type { ChatFilePayload, ChatMessage, ChatImagePayload, Conversation, OrbStatus, HolloAppState } from '../../types/hollo';
import { FILE_ACCEPT, MAX_FILES, MAX_PICTURES, isReadableFile, readDocument, readPicture } from '../../utils/pictures';
import { useI18n } from '../../i18n';

/** A failed message that a working model would fix: no model, a missing or wrong key, a local server that's off */
const MODEL_PROBLEM = /\b(model|api key|key|ollama|lm ?studio|provider|openrouter|anthropic|openai|gemini|401|403|unauthori[sz]ed|quota|credit)/i;

/** How many turns stay fully visible; older ones fade back (they are still there when you scroll up). */
const FRESH_MESSAGES = 2;
/** a conversation counts as going on this long after its last message (suggestions then stay on its topic) */
const TALK_MS = 20 * 60_000;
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
  /** The panel takes nearly the whole window: the chat folds into a slim rail with the companion in it */
  folded?: boolean;
  /** Back from the rail to the chat beside the panel */
  onUnfold?: () => void;
  onSend: (text: string, images?: ChatImagePayload[], files?: ChatFilePayload[]) => Promise<void>;
  onCancel: () => void;
  onToggleListen: () => void;
  onNewChat: () => void;
  onToggleNight: () => void;
  onEverything: () => void;
  /** Opens Settings → Suggestions (from the "…" menu and the level button) */
  onSuggestionSettings?: () => void;
  /** Settings → AI models, offered when a message failed because no model could answer */
  onOpenModels?: () => void;
  /** Names on the phone's sheet handle ("Today · Discover · Routines") */
  sheetNames?: string;
  /** The weather around the companion right now (Settings → Appearance → Weather) */
  weather?: WeatherScene;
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
      {msg?.helperReport && <HelperReportCard report={msg.helperReport} live={!old} />}
      {msg?.reminder && <ReminderCard reminder={msg.reminder} live={!old} />}
      {msg && conversationId && <PendingActionCards message={msg} conversationId={conversationId} />}
      {/* a picture answer says who looked at it, so you always know if it left this computer */}
      {msg?.vision && (
        <span className="cmp-seen" data-cloud={msg.vision.local ? undefined : 'true'} dir={RTL.test(msg.content) ? 'rtl' : 'ltr'}>
          {RTL.test(msg.content)
            ? msg.vision.local ? `נקרא על המחשב הזה · ${msg.vision.label}` : `נשלח לענן · ${msg.vision.label}`
            : msg.vision.local ? `Read on this computer · ${msg.vision.label}` : `Sent to the cloud · ${msg.vision.label}`}
        </span>
      )}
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
  sttError, notice, sendError, night, panelOpen, folded = false, onUnfold, onSend, onCancel, onToggleListen, onNewChat, onToggleNight, onEverything, onSuggestionSettings, onOpenModels, sheetNames = 'Today · Discover · Routines', weather,
}) => {
  const { t, lang } = useI18n();
  const isHe = lang === 'he';
  const [draft, setDraft] = useState('');
  const [quickAskOpen, setQuickAskOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const modalInputRef = useRef<HTMLTextAreaElement>(null);
  // Pictures waiting to go with the next message (button, paste, drag, phone camera/gallery)
  const [pics, setPics] = useState<ChatImagePayload[]>([]);
  const [docs, setDocs] = useState<ChatFilePayload[]>([]);
  const [picNote, setPicNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const addPictures = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    const others = files.filter((f) => !images.includes(f));
    setPicNote(null);
    if (others.length) {
      const ok = others.filter(isReadableFile);
      if (ok.length < others.length) setPicNote('I can read pictures, PDF, Excel, Word, CSV and text files.');
      const room = MAX_FILES - docs.length;
      const read = await Promise.all(ok.slice(0, Math.max(0, room)).map((f) => readDocument(f).catch((err: Error) => { setPicNote(err.message); return null; })));
      if (ok.length > room) setPicNote(`Up to ${MAX_FILES} files in one message.`);
      setDocs((cur) => [...cur, ...read.filter((x): x is ChatFilePayload => Boolean(x))].slice(0, MAX_FILES));
    }
    if (!images.length) return;
    const room = MAX_PICTURES - pics.length;
    if (room <= 0) { setPicNote(`Up to ${MAX_PICTURES} pictures in one message.`); return; }
    const read = await Promise.all(images.slice(0, room).map((f) => readPicture(f).catch(() => null)));
    const ok = read.filter((x): x is ChatImagePayload => Boolean(x));
    if (ok.length < Math.min(images.length, room)) setPicNote("Couldn't open that picture. Try a JPG or PNG.");
    else if (images.length > room) setPicNote(`Up to ${MAX_PICTURES} pictures in one message.`);
    setPics((cur) => [...cur, ...ok].slice(0, MAX_PICTURES));
  };
  const threadRef = useRef<HTMLDivElement>(null);
  // History → a topic: show the chat from that moment on (it can be far back) and bring it into view
  const [jumpId, setJumpId] = useState<string | null>(null);
  useEffect(() => {
    const onJump = (e: Event) => setJumpId(String((e as CustomEvent).detail || '') || null);
    window.addEventListener('orion:jump', onJump);
    return () => window.removeEventListener('orion:jump', onJump);
  }, []);
  useEffect(() => setJumpId(null), [conversation?.id]);
  // tidied noise stays out of sight; a "Back to an earlier chat" card shows where you continued a story
  const all = (conversation?.messages ?? []).filter((m) => !m.noise && (m.role === 'user' || m.role === 'assistant' || Boolean(m.resume)));
  const story = conversation?.threadId ? state.chatThreads?.find((t) => t.id === conversation.threadId) : undefined;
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
      const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
      const kb = editing && vv.height < window.innerHeight * 0.8;
      if (kb) root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      else root.style.removeProperty('--vvh');
      root.toggleAttribute('data-kb', kb); // the keyboard is up
      if (kb && (window.scrollY || vv.offsetTop)) window.scrollTo(0, 0);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    document.addEventListener('focusin', apply);
    document.addEventListener('focusout', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      document.removeEventListener('focusin', apply);
      document.removeEventListener('focusout', apply);
      root.style.removeProperty('--vvh');
      root.removeAttribute('data-kb');
    };
  }, []);

  const submit = async (text: string) => {
    const clean = text.trim();
    const withPics = pics;
    const withDocs = docs;
    if ((!clean && !withPics.length && !withDocs.length) || busy) return;
    setDraft('');
    setQuickAskOpen(false);
    setPics([]);
    setDocs([]);
    setPicNote(null);
    try {
      await onSend(clean, withPics.length ? withPics : undefined, withDocs.length ? withDocs : undefined);
    } catch {
      setDraft((current) => current || clean);
      setPics((current) => (current.length ? current : withPics));
      setDocs((current) => (current.length ? current : withDocs));
    }
  };

  // Auto-grow the multiline dock textarea smoothly up to ~5 lines
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(132, Math.max(28, el.scrollHeight))}px`;
  }, [draft, panelOpen, folded]);

  // Cmd/Ctrl+K opens the spacious Quick Ask composer modal (especially handy in wide/full rail mode)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickAskOpen((open) => !open);
      } else if (e.key === 'Escape' && quickAskOpen) {
        setQuickAskOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickAskOpen]);

  useEffect(() => {
    if (quickAskOpen) {
      requestAnimationFrame(() => {
        const el = modalInputRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    }
  }, [quickAskOpen]);

  // Hollo's own suggestions during the day: in the chat as lines with buttons, the next ones as chips
  // The talk going on right now: the last exchange, if it was in the last 20 minutes
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const talk = last && Date.now() - last.timestamp < TALK_MS ? [lastUser?.content, last.role === 'assistant' ? last.content : ''].filter(Boolean).join('\n') : '';
  const nudges = useNudges(state, busy || isListening || Boolean(draft.trim()), (prompt) => void submit(prompt), talk);
  // a new suggestion (or its result) comes into view like a new message, unless you are reading back
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [nudges.shown.length, Object.keys(nudges.done).length]);
  /** Suggestions (and the "Got it · Undo" lines after a choice) that came up between two moments */
  const nudgeLines = (from: number, to: number, old: boolean) => [
    ...nudges.shown.filter((x) => x.at >= from && x.at < to).map((x) => ({ at: x.at, el: (
      <NudgeLine key={x.nudge.key} item={x} result={nudges.done[x.nudge.key]} old={old} onAction={(n, a) => void nudges.run(n, a)} api={nudges} onSettings={onSuggestionSettings} />
    ) })),
    ...nudges.notes.filter((x) => x.at >= from && x.at < to).map((x) => ({ at: x.at, el: (
      <SuggestNoteLine key={x.key} note={x} onUndo={nudges.undo} onSettings={onSuggestionSettings} />
    ) })),
  ].sort((a, b) => a.at - b.at).map((x) => x.el);
  // A chip says what it is and when/where from; a tap brings the whole card into the chat, it never acts blind
  const nudgeChips = nudges.chips.map((n) => ({
    label: n.chip, sub: n.chipSub, icon: NUDGE_ICON[n.icon], run: () => { stick.current = true; nudges.reveal(n.key); },
  }));
  // Your own shortcuts are for starting something, not for the middle of a conversation
  const chips = [...nudgeChips, ...(talk ? [] : quickActionsOf(state)).map((q) => ({
    sub: undefined as string | undefined,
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

  const showHolidayBackground = holidayBackgroundsOn(state.appearance);
  const outfitMode = holidayOutfitModeOf(state.appearance);
  const holiday = useHolidayScene(state.calendar, showHolidayBackground || outfitMode !== 'off');
  const holidayScene = showHolidayBackground ? holiday : undefined;
  const precipitating = weather && ['rain', 'drizzle', 'storm', 'snow'].includes(weather.kind);
  const holidayOutfit = holidayOutfitFor(holiday, state.appearance);
  const choice = state.appearance?.companionHolidayChoice;
  const asking = outfitMode === 'ask';
  const offer = holiday && asking && hasHolidayOutfit(holiday.id) && choice?.occurrence !== holiday.occurrence;
  const canRemove = holiday && asking && holidayOutfit;
  const setCostume = (wear: boolean) => {
    if (holiday) void window.hollo?.updateAppearance({ companionHolidayChoice: { occurrence: holiday.occurrence, wear } });
  };
  const backdrop = holidayScene?.id ?? (night && !weather?.sky ? nightBackdropOf(state.appearance) : undefined);
  const firstName = (state.userName || '').trim().split(/\s+/)[0];

  // While folded, a new answer (or a helper's report) puts a small dot on the companion, so nothing is missed
  const foldedAt = useRef(0);
  useEffect(() => { if (folded) foldedAt.current = Date.now(); }, [folded]);
  const unseen = folded && Boolean(last && last.role === 'assistant' && last.timestamp > foldedAt.current && foldedAt.current > 0);

  const quickAskModal = quickAskOpen ? createPortal(
    <div className="cmp-qask-scrim phone-sheet-scrim" onClick={() => setQuickAskOpen(false)}>
      <div className="cmp-qask phone-sheet" role="dialog" aria-modal="true" aria-label={`Ask ${name}`} onClick={(e) => e.stopPropagation()}>
        <header className="cmp-qask__head">
          <span className="cmp-qask__brand">
            <span className="cmp-qask__mark" aria-hidden="true"><HolloMark size={20} color="currentColor" /></span>
            <strong dir="auto">Ask {name}</strong>
          </span>
          <button type="button" className="cmp-qask__close" onClick={() => setQuickAskOpen(false)} aria-label="Close">
            <X size={17} strokeWidth={1.9} />
          </button>
        </header>
        {(pics.length > 0 || docs.length > 0) && (
          <div className="cmp-qask__files">
            {pics.map((p, i) => (
              <span key={i} className="cmp-pics__item">
                <img src={p.thumb} alt={`Picture ${i + 1}`} />
                <button type="button" aria-label="Remove picture" onClick={() => setPics((cur) => cur.filter((_, idx) => idx !== i))}><X size={13} /></button>
              </span>
            ))}
            {docs.map((d, i) => (
              <span key={`qd${i}`} className="cmp-file cmp-file--draft">
                {/\.(xlsx|xlsm|csv|tsv)$/i.test(d.name) ? <FileSpreadsheet size={15} /> : <FileText size={15} />}
                <span dir="auto">{d.name}</span>
                <button type="button" aria-label="Remove file" onClick={() => setDocs((cur) => cur.filter((_, idx) => idx !== i))}><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={modalInputRef}
          className="cmp-qask__input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData?.files || []);
            if (files.length) { e.preventDefault(); void addPictures(files); }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit(draft);
            }
          }}
          placeholder={pics.length ? 'Ask about the picture…' : docs.length ? 'Ask about the file…' : `Write to ${name}…`}
          rows={5}
          dir="auto"
        />
        {picNote && <p className="cmp-qask__note">{picNote}</p>}
        <footer className="cmp-qask__foot">
          <div className="cmp-qask__left">
            <button type="button" className="cmp-qask__tool" onClick={() => fileRef.current?.click()} disabled={busy} title="Attach a picture or file">
              <Paperclip size={16} strokeWidth={1.8} />
              <span>Attach</span>
            </button>
            <button type="button" className="cmp-qask__tool" data-on={isListening ? 'true' : undefined} onClick={() => { setQuickAskOpen(false); onToggleListen(); }} title={voiceActive || isListening ? 'Stop' : `Talk to ${name}`}>
              {voiceActive || isListening ? <Square size={14} fill="currentColor" strokeWidth={0} /> : <Mic size={16} strokeWidth={1.8} />}
              <span>{voiceActive || isListening ? 'Stop' : 'Voice'}</span>
            </button>
            {folded && onUnfold && (
              <button type="button" className="cmp-qask__tool" onClick={() => { setQuickAskOpen(false); onUnfold(); }} title="Open split chat">
                <ChevronsRight size={16} strokeWidth={1.8} />
                <span>Open chat</span>
              </button>
            )}
          </div>
          <div className="cmp-qask__right">
            <span className="cmp-qask__hint">Enter to send · Shift+Enter new line</span>
            <button type="button" className="cmp-qask__send" disabled={busy || (!draft.trim() && !pics.length && !docs.length)} onClick={() => void submit(draft)}>
              <span>Send</span>
              <ArrowUp size={16} strokeWidth={2.2} />
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  ) : null;

  if (folded) {
    return (
      <section className="cmp-talk cmp-rail" aria-label={`Conversation with ${name} (folded)`}>
        <input ref={fileRef} type="file" accept={`image/*,${FILE_ACCEPT}`} multiple hidden
          onChange={(e) => { void addPictures(Array.from(e.target.files || [])); e.target.value = ''; }} />
        <button type="button" className="cmp-rail__mark" onClick={onUnfold} aria-label="Back to the chat" title="Back to the chat">
          <HolloMark size={28} color="currentColor" />
        </button>
        <button type="button" className="cmp-rail__back" onClick={onUnfold} title="Back to the chat">
          <ChevronsRight size={20} strokeWidth={1.9} />
          <span>Chat</span>
        </button>
        <div className="cmp-rail__mid">
          <span className="cmp-rail__thread" aria-hidden="true" />
          <button type="button" className="cmp-rail__ask" onClick={() => setQuickAskOpen(true)} title={`Ask ${name} (⌘K)`} aria-label={`Ask ${name}`}>
            <span className="cmp-rail__ask-dot" aria-hidden="true" />
            <span className="cmp-rail__ask-label" dir="auto">Ask {name}</span>
          </button>
          <span className="cmp-rail__thread" aria-hidden="true" />
        </div>
        <div className="cmp-rail__buddy" title={`Ask ${name} · click to open chat`}>
          {backdrop && <HolidayBackdrop scene={{ id: backdrop }} />}
          {unseen && <i className="cmp-rail__dot" aria-label={`${name} said something new`} />}
          <Character companion={state.appearance?.companion} status={orbStatus} audioLevel={audioLevel} holidayOutfit={holidayOutfit} onClick={() => onUnfold?.()} className="w-full h-full" />
        </div>
        {quickAskModal}
      </section>
    );
  }

  return (
    <section className="cmp-talk" aria-label={`Conversation with ${name}`} data-drop={dragging ? 'true' : undefined}
      // drop a picture anywhere on the chat (desktop)
      onDragOver={(e) => { if (Array.from(e.dataTransfer.items || []).some((i) => i.kind === 'file')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void addPictures(Array.from(e.dataTransfer.files || [])); }}>
      {dragging && <div className="cmp-drop" aria-hidden><ImagePlus size={34} strokeWidth={1.5} /><span>Drop a picture or file to ask about it</span></div>}
      {backdrop && <HolidayBackdrop scene={{ id: backdrop }} showParticles={backdrop !== 'christmas' || !precipitating} />}
      <header className="cmp-top">
        <div className="cmp-brand">
          <HolloMark size={30} color="currentColor" />
          <span className="cmp-word">Hollo<i>.</i></span>
        </div>
        <div className="cmp-top__actions">
          {/* how much Hollo suggests on its own: a setting for the whole chat, so it lives up here */}
          <SuggestLevelButton level={nudges.level} onLevel={nudges.setLevel} onSettings={onSuggestionSettings} />
          <button type="button" className="cmp-ghost cmp-ghost--icon" onClick={onNewChat} title={t('New chat')} aria-label={t('New chat')}>
            <Plus size={19} strokeWidth={1.7} />
          </button>
          {!panelOpen && (
            <button type="button" className="cmp-ghost" onClick={onEverything}>
              <svg viewBox="0 0 24 24" aria-hidden><circle cx="8.5" cy="12" r="5.5" /><circle cx="15.5" cy="12" r="5.5" /></svg>
              <span>{t('Everything')}</span>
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
          <HolloLine text={isHe ? `${t(greeting())}${firstName ? `, ${firstName}` : ''}. מה על הפרק?` : `${greeting()}${firstName ? `, ${firstName}` : ''}. What's on your mind?`} />
        )}
        {messages.length === 0 && nudgeLines(0, Infinity, false)}
        {messages.map((m, i) => {
          const old = i < messages.length - FRESH_MESSAGES;
          // a quiet divider where the talk turns to a new topic
          const prevTopic = m.role === 'user' ? [...messages.slice(0, i)].reverse().find((x) => x.role === 'user' && x.topic)?.topic : undefined;
          const divider = m.role === 'user' && m.topic && m.topic !== prevTopic
            ? <div key={`t-${m.id}`} className="cmp-topic" data-old={old ? 'true' : undefined} dir="auto"><span>{m.topic}</span></div> : null;
          // suggestions Hollo brought up after this message (and before the next one)
          const nextAt = messages[i + 1]?.timestamp ?? Infinity;
          const after = nudgeLines(m.timestamp, nextAt, i < messages.length - 1);
          if (m.resume) return <ResumeCard key={m.id} r={m.resume} old={old} />;
          return m.role === 'user' ? (
            <React.Fragment key={m.id}>
            {divider}
            <div className="cmp-msg cmp-msg--you" data-old={old ? 'true' : undefined} data-mid-id={m.id}
              dir={/^[^A-Za-z\u0590-\u05FF\u0600-\u06FF]*[\u0590-\u05FF\u0600-\u06FF]/.test(m.content) ? 'rtl' : 'ltr'}>
              <span className="cmp-msg__you" aria-hidden>
                {state.profile?.avatar ? (
                  <img src={state.profile.avatar} alt="" className="cmp-msg__you-pic" />
                ) : (
                  <User size={18} strokeWidth={1.7} />
                )}
              </span>
              <p dir="auto">{m.images?.length ? (
                <span className="cmp-msg__pics">{m.images.map((img) => img.thumb
                  ? <img key={img.id} src={img.thumb} alt="Attached picture" />
                  : <span key={img.id} className="cmp-msg__pic-missing"><ImagePlus size={18} /></span>)}</span>
              ) : null}{m.files?.length ? (
                <span className="cmp-msg__files">{m.files.map((f, j) => (
                  <span key={f.id || j} className="cmp-file" data-bad={f.error ? 'true' : undefined} title={f.error || f.name}>
                    {f.kind === 'sheet' ? <FileSpreadsheet size={17} strokeWidth={1.7} /> : <FileText size={17} strokeWidth={1.7} />}
                    <span dir="auto">{f.name}</span>
                  </span>
                ))}</span>
              ) : null}{m.content}<time className="cmp-time" dateTime={new Date(m.timestamp).toISOString()}>{stamp(m.timestamp, RTL.test(m.content))}</time></p>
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
        {(pics.length > 0 || docs.length > 0 || picNote) && (
          <div className="cmp-pics" aria-label="Pictures to send">
            {pics.map((p, i) => (
              <span key={i} className="cmp-pics__item">
                <img src={p.thumb} alt={`Picture ${i + 1}`} />
                <button type="button" aria-label="Remove picture" onClick={() => setPics((cur) => cur.filter((_, j) => j !== i))}><X size={14} strokeWidth={2.4} /></button>
              </span>
            ))}
            {docs.map((d, i) => (
              <span key={`d${i}`} className="cmp-file cmp-file--draft">
                {/\.(xlsx|xlsm|csv|tsv)$/i.test(d.name) ? <FileSpreadsheet size={18} strokeWidth={1.7} /> : <FileText size={18} strokeWidth={1.7} />}
                <span dir="auto">{d.name}</span>
                <button type="button" aria-label="Remove file" onClick={() => setDocs((cur) => cur.filter((_, j) => j !== i))}><X size={13} strokeWidth={2.4} /></button>
              </span>
            ))}
            {picNote && <span className="cmp-pics__note" role="alert">{picNote}</span>}
          </div>
        )}
        {(notice || (sttError && !isListening) || sendError) && (
          <p className="cmp-notice" role="alert" dir="auto">
            {sttError && !isListening ? <MicErrorText error={sttError} /> : notice || sendError}
            {!notice && !(sttError && !isListening) && sendError && onOpenModels && MODEL_PROBLEM.test(sendError) && (
              <button type="button" className="cmp-notice__action" onClick={onOpenModels}>Connect a model</button>
            )}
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
          (!last || last.role === 'assistant') && !pics.length && !docs.length ? (
            <div className="cmp-suggest" dir={last && RTL.test(last.content) ? 'rtl' : 'ltr'}>
              {chips.map((c) => {
                const Icon = c.icon;
                return (
                  <button key={c.label} type="button" className="cmp-chip" data-two={c.sub ? 'true' : undefined} dir={RTL.test(c.label) ? 'rtl' : 'ltr'} onClick={c.run}
                    title={c.sub ? `${c.label} · ${c.sub}` : c.label}>
                    <Icon size={17} strokeWidth={1.7} />
                    {c.sub ? (
                      <span className="cmp-chip__two"><span dir="auto">{c.label}</span><small dir="auto">{c.sub}</small></span>
                    ) : <span dir="auto">{c.label}</span>}
                  </button>
                );
              })}
            </div>
          ) : null
        )}
        {story && conversation && (
          <div className="cmp-story-tag">
            <span dir="auto"><Link2 size={14} strokeWidth={2} />In: {story.title}</span>
            <button type="button" aria-label="Leave this story" title="New questions stop joining this story"
              onClick={() => void window.hollo?.chatsLeave?.(conversation.id)}><X size={13} strokeWidth={2.4} /></button>
          </div>
        )}
        {(offer || canRemove) && (
          <div className="cmp-holiday-offer">
            <span>{offer ? `Try the ${holiday.name} outfit?` : `${holiday.name} outfit`}</span>
            {offer && <button type="button" onClick={() => setCostume(true)}>Wear it</button>}
            <button type="button" onClick={() => setCostume(false)}>{offer ? 'Keep my look' : 'Restore my look'}</button>
          </div>
        )}
        <div className="cmp-ask-row">
          {weather && weather.kind !== 'none' && (
            <WeatherFx kind={weather.kind} mode={weather.mode} night={night} reduced={state.appearance?.motion === 'reduced'} />
          )}
          <div className="cmp-buddy" title={`Tap to talk to ${name}`}>
            <Character companion={state.appearance?.companion} status={orbStatus} audioLevel={audioLevel} holidayOutfit={holidayOutfit} candles={holidayScene?.candles} onClick={onToggleListen} className="w-full h-full" />
            <CompanionNameTag name={name} />
          </div>
          {/* a helper that just reported pops up for a moment: on the right, standing on the text field */}
          <HelperVisitor messages={all} />
          <form className="cmp-ask" data-multiline={draft.includes('\n') || draft.length > 36 ? 'true' : undefined} onSubmit={(e) => { e.preventDefault(); void submit(draft); }}>
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submit(draft);
                }
              }}
              // paste a screenshot or a copied picture straight into the chat
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files || []);
                if (files.length) { e.preventDefault(); void addPictures(files); }
              }}
              placeholder={
                pics.length
                  ? (isHe ? 'שאל על התמונה…' : 'Ask about the picture…')
                  : docs.length
                    ? (isHe ? 'שאל על הקובץ…' : 'Ask about the file…')
                    : (isHe ? `דבר עם ${name}…` : `Talk to ${name}…`)
              }
              aria-label={isHe ? `דבר עם ${name}` : `Talk to ${name}`}
              autoComplete="off"
              dir="auto"
            />
            {/* Attach a picture: on the phone this offers the camera and the photo library */}
            <input ref={fileRef} type="file" accept={`image/*,${FILE_ACCEPT}`} multiple hidden
              onChange={(e) => { void addPictures(Array.from(e.target.files || [])); e.target.value = ''; }} />
            <div className="cmp-ask__tools">
              {panelOpen && (
                <button type="button" className="cmp-ask__expand" onClick={() => setQuickAskOpen(true)}
                  aria-label={t('Expand composer')} title={`${t('Expand composer')} (⌘K)`}>
                  <Maximize2 size={16} strokeWidth={1.85} />
                </button>
              )}
              <button type="button" className="cmp-ask__pic" onClick={() => fileRef.current?.click()} disabled={busy}
                aria-label={t('Attach image or file')} title={t('Attach image or file')}>
                <Paperclip size={21} strokeWidth={1.7} />
              </button>
              {/* While Hollo listens, talks or is in a call this is a Stop button, like in other chat apps */}
              <button type="button" className="cmp-ask__mic" data-on={isListening ? 'true' : undefined} data-stop={voiceActive || isListening ? 'true' : undefined}
                onClick={onToggleListen} aria-label={voiceActive || isListening ? t('Stop') : t('Start voice')} title={voiceActive || isListening ? t('Stop') : t('Start voice')}>
                {voiceActive || isListening ? <Square size={19} fill="currentColor" strokeWidth={0} /> : <Mic size={24} strokeWidth={1.65} />}
              </button>
              {(draft.trim() || pics.length > 0 || docs.length > 0) && (
                <button type="submit" className="cmp-ask__send" disabled={busy} aria-label={t('Send')}>
                  <ArrowUp size={20} strokeWidth={2.1} />
                </button>
              )}
            </div>
          </form>
        </div>
        <button type="button" className="cmp-sheet-handle" onClick={onEverything} aria-label="Open panels">
          <span className="bar" />
          <span className="names">{sheetNames}</span>
        </button>
      </div>
      {quickAskModal}
    </section>
  );
};

/** Chats → Continue: where you were in that story, in a quiet card above your next message */
const ResumeCard: React.FC<{ r: NonNullable<ChatMessage['resume']>; old?: boolean }> = ({ r, old }) => (
  <div className="cmp-resume" data-old={old ? 'true' : undefined}>
    <p className="cmp-resume__k"><CornerDownRight size={14} strokeWidth={2} />Back to an earlier chat</p>
    <p className="cmp-resume__t" dir="auto">{r.title}</p>
    {r.summary && <p className="cmp-resume__s" dir="auto">{r.lastAt ? `Last time (${new Date(r.lastAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}): ` : ''}{r.summary}</p>}
    {r.chips.length > 0 && <p className="cmp-resume__chips">{r.chips.map((c) => <span key={c} dir="auto">{c}</span>)}</p>}
  </div>
);

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

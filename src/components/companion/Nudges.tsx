import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Ban, CalendarClock, CalendarPlus, Check, Clock, EyeOff, Info, ListFilter, Loader2, MessageCircle, MoreHorizontal, Newspaper, Puzzle, Settings2, Sparkles, Sun, Tag, ThumbsUp, Trophy } from 'lucide-react';
import { HolloMark } from '../HolloMark';
import { stamp } from '../../utils/stamp';
import { playTodayBrief } from '../../utils/brief';
import { buildNudges, readLog, relatedToTalk, writeLog, type Nudge, type NudgeAction, type SportsNext } from '../../utils/nudges';
import { groupsFor, kindLabel } from '../../utils/suggestionKinds';
import {
  applyFeedback, inSuggestHours, judge, learn, levelOf, LEVELS, liveRules, PACING, removeRule, whyLine,
  type Feedback, type KindMode, type SuggestionPrefs, type SuggestionStats, type SuggestLevel,
} from '../../../electron/engine/suggestions';
import { dndActive } from '../../../electron/engine/dnd';
import '../../styles/suggestions.css';
import type { HolloAppState } from '../../types/hollo';
import { featureMode } from '../../../electron/engine/capabilities';
import { HolidayIcon } from '../calendar/HolidayIcon';

export const NUDGE_ICON: Record<Nudge['icon'], React.ElementType> = {
  reply: MessageCircle, event: CalendarPlus, deal: Tag, post: Newspaper, game: Trophy, calendar: CalendarClock, brief: Sun, plugin: Puzzle,
};

export interface ShownNudge { nudge: Nudge; at: number }

/**
 * Paces Hollo's own suggestions by your level (Settings → Suggestions, engine/suggestions.ts): what
 * may come up at all (Always/Never, what you hid in the "…" menu, what Hollo learned), one at a time
 * (two on Lots), never more than a day's share, a gap between them, only in your hours, held during
 * do not disturb and while you are talking. Returns the ones on screen (with
 * when each appeared, so they sit in the chat at that moment) and the next ones as chips.
 *
 * `talk` is the conversation going on right now (empty when there is none). While you are in the
 * middle of one, Hollo doesn't break in with unrelated things: no new cards, and chips only for
 * suggestions that are about what you are talking about.
 */
/** A result that didn't work starts with this (shown with a warning mark, not a tick) */
export const FAILED = '\u26a0 ';
/** Still adding, done, or didn't work: what the mark beside a card's answer is */
export function resultState(result: string): 'busy' | 'ok' | 'error' {
  return result.startsWith(FAILED) ? 'error' : result.endsWith('…') ? 'busy' : 'ok';
}

export function useNudges(state: HolloAppState, quiet: boolean, onAsk: (prompt: string) => void, talk = '') {
  // Settings → Features → Suggestions in chat off is the same as level Off
  const legacy = state.persona?.proactive;
  const prefs = state.suggestionPrefs;
  const level: SuggestLevel = featureMode(state.capabilities, 'suggestions') === 'off' ? 'off' : levelOf(prefs, legacy);
  const groups = useMemo(() => groupsFor(state), [state.plugins, state.pluginSuggestions, state.helpers, state.connectorEnabled, state.privacy]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sports, setSports] = useState<SportsNext[]>([]);
  const [log, setLog] = useState(readLog);
  const [done, setDone] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<SuggestNote[]>([]);
  const [tick, setTick] = useState(0);
  // the newest settings and counts, also between two state broadcasts
  const prefsRef = useRef<SuggestionPrefs>(prefs || {});
  const statsRef = useRef<SuggestionStats>(state.suggestionStats || {});
  useEffect(() => { prefsRef.current = prefs || {}; }, [prefs]);
  useEffect(() => { statsRef.current = state.suggestionStats || {}; }, [state.suggestionStats]);

  const save = useCallback((next: { prefs?: SuggestionPrefs; stats?: SuggestionStats; doneIds?: string[] }) => {
    if (next.prefs) prefsRef.current = next.prefs;
    if (next.stats) statsRef.current = next.stats;
    void window.hollo?.updateSuggestions?.(next).catch(() => {});
  }, []);

  useEffect(() => {
    if (level === 'off') return;
    const load = () => window.hollo?.widgetData('sports_next', {}).then((r) => { if (r?.ok && Array.isArray(r.data)) setSports(r.data as SportsNext[]); }).catch(() => {});
    load();
    const t = window.setInterval(load, 30 * 60_000);
    return () => window.clearInterval(t);
  }, [level]);
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);

  /** What may come up at all now: your level, Always/Never, rules from the "…" menu, chat and learning */
  const all = useMemo(() => {
    if (level === 'off') return [];
    const now = new Date();
    const snoozed = new Set(liveRules(prefs, now.getTime()).filter((r) => r.effect === 'snooze' && r.source?.startsWith('#')).map((r) => r.source!.slice(1)));
    return buildNudges(state, sports).filter((n) => !snoozed.has(n.key) && judge({ kind: n.kind, source: n.source, importance: n.weight }, prefs, legacy, now).show);
  }, [state, sports, level, tick, prefs, legacy]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = all.filter((n) => !log.closed[n.key]);

  const learnFrom = useCallback((n: Nudge, outcome: 'shown' | 'acted' | 'skipped') => {
    const r = learn(statsRef.current, prefsRef.current, { kind: n.kind, source: n.source, importance: n.weight }, kindLabel(groups, n.kind), outcome);
    save(r.learned ? { prefs: r.prefs, stats: r.stats } : { stats: r.stats });
    if (r.learned && r.said) setNotes((cur) => [...cur, { key: `learned:${r.learned!.id}`, text: r.said!, at: Date.now(), ruleId: r.learned!.id, learned: true }]);
  }, [groups, save]);

  // bring up the next one when it's time
  const holdTalk = Boolean(talk.trim()) && prefs?.notWhileTalking !== false;
  const holdDnd = prefs?.holdInDnd !== false && dndActive(state.dnd);
  useEffect(() => {
    if (level === 'off' || quiet || holdTalk || holdDnd || !inSuggestHours(prefs)) return;
    const pace = PACING[level];
    const now = Date.now();
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const shownToday = Object.values(log.shown).filter((t) => t >= dayStart.getTime());
    const visible = open.filter((n) => log.shown[n.key] && now - log.shown[n.key] < 12 * 3600_000);
    const lastAt = Math.max(0, ...shownToday);
    if (shownToday.length >= pace.perDay || visible.length >= pace.visible || now - lastAt < pace.gapMin * 60_000) return;
    const next = open.find((n) => !log.shown[n.key]);
    if (!next) return;
    const nextLog = { ...log, shown: { ...log.shown, [next.key]: now } };
    writeLog(nextLog);
    setLog(nextLog);
    learnFrom(next, 'shown');
  }, [open.map((n) => n.key).join(), quiet, holdTalk, holdDnd, tick, level]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A tapped chip: bring the whole suggestion into the chat (what, when, from where, and its buttons) instead of acting blind. */
  const reveal = useCallback((key: string) => {
    setLog((cur) => {
      const next = { ...cur, shown: { ...cur.shown, [key]: Date.now() } };
      writeLog(next);
      return next;
    });
  }, []);

  const running = useRef(new Set<string>());
  const acted = useRef(new Map<string, Nudge>());
  const close = useCallback((n: Nudge, result?: string) => {
    setLog((cur) => {
      const next = { ...cur, closed: { ...cur.closed, [n.key]: Date.now() } };
      writeLog(next);
      return next;
    });
    if (result) {
      // Kept, so the answer stays on screen after what it was about is no longer pending
      acted.current.set(n.key, n);
      setDone((d) => ({ ...d, [n.key]: result }));
    }
    if (n.pluginSuggestionId) save({ doneIds: [n.pluginSuggestionId] });
  }, [save]);

  const run = useCallback(async (n: Nudge, a: NudgeAction) => {
    if (a.kind === 'ask') { close(n, a.label); learnFrom(n, 'acted'); onAsk(a.prompt); return; }
    if (a.kind === 'brief') { close(n, a.label); learnFrom(n, 'acted'); void playTodayBrief(); return; }
    if (a.kind === 'dismiss') { close(n); learnFrom(n, 'skipped'); return; }
    // One tap is enough: more while the first is still adding would add it again
    if (running.current.has(n.key)) return;
    running.current.add(n.key);
    const heL = /[\u0590-\u05FF]/.test(a.label);
    const failed = heL ? 'לא הצליח. נסה שוב.' : 'That didn’t work. Try again.';
    if (a.kind === 'remind') {
      // Set right here (not by asking the model in words): the same every time, in any chat
      acted.current.set(n.key, n);
      setDone((d) => ({ ...d, [n.key]: heL ? 'מוסיף…' : 'Adding…' }));
      const res = await window.hollo?.remindAt?.({ text: a.text, at: a.at, minutesBefore: a.minutesBefore }).catch(() => null).finally(() => running.current.delete(n.key));
      learnFrom(n, 'acted');
      close(n, !res ? `${FAILED}${failed}` : res.ok ? res.summary : `${FAILED}${res.summary}`);
      return;
    }
    // Something on screen at once: adding to a family calendar can take a few seconds
    const adds = a.action === 'remind' || a.action === 'calendar' || a.action === 'both';
    if (adds) {
      acted.current.set(n.key, n);
      setDone((d) => ({ ...d, [n.key]: heL ? 'מוסיף…' : 'Adding…' }));
    }
    const res = await window.hollo?.inboxAction(a.id, a.action).catch(() => null).finally(() => running.current.delete(n.key));
    if (a.action === 'open') { learnFrom(n, 'acted'); return; }
    learnFrom(n, a.action === 'dismiss' ? 'skipped' : 'acted');
    // Short here when it worked: the details are written in the chat under it
    close(n, !res ? `${FAILED}${failed}` : !res.ok ? `${FAILED}${res.summary}` : a.action === 'dismiss' ? undefined : a.done || res.summary || a.label);
  }, [close, onAsk, learnFrom]);

  /** One choice in the "…" menu: becomes a rule you can undo, and Hollo says it back in one line */
  const feedback = useCallback((n: Nudge, fb: Feedback) => {
    const before = prefsRef.current;
    const r = applyFeedback(before, { kind: n.kind, source: n.source, importance: n.weight, key: n.key }, kindLabel(groups, n.kind), fb);
    save({ prefs: r.prefs });
    if (fb === 'later') {
      // gone for now; it comes back by itself when the snooze ends
      setLog((cur) => {
        const shown = { ...cur.shown };
        delete shown[n.key];
        const next = { ...cur, shown };
        writeLog(next);
        return next;
      });
    } else if (fb !== 'more') {
      close(n);
    }
    setNotes((cur) => [...cur, { key: `fb:${n.key}:${fb}`, text: r.said, at: Date.now(), ruleId: r.rule?.id, neverKind: fb === 'never' ? n.kind : undefined, prevMode: before.kinds?.[n.kind] }]);
  }, [groups, save, close]);

  const undo = useCallback((note: SuggestNote) => {
    let p = prefsRef.current;
    if (note.ruleId) p = removeRule(p, note.ruleId);
    if (note.neverKind) {
      const kinds = { ...p.kinds };
      if (note.prevMode) kinds[note.neverKind] = note.prevMode; else delete kinds[note.neverKind];
      p = { ...p, kinds };
    }
    save({ prefs: p });
    setNotes((cur) => cur.map((x) => (x.key === note.key ? { ...x, undone: true } : x)));
  }, [save]);

  const why = useCallback((n: Nudge) => whyLine({ kind: n.kind, source: n.source, importance: n.weight }, kindLabel(groups, n.kind), prefsRef.current, statsRef.current, legacy), [groups, legacy]);

  const setLevel = useCallback((l: SuggestLevel) => save({ prefs: { ...prefsRef.current, level: l } }), [save]);

  const now = Date.now();
  const shown: ShownNudge[] = [...all, ...[...acted.current.values()].filter((n) => done[n.key] && !all.some((x) => x.key === n.key))]
    .filter((n) => log.shown[n.key] && now - log.shown[n.key] < 12 * 3600_000 && (!log.closed[n.key] || done[n.key]))
    .map((n) => ({ nudge: n, at: log.shown[n.key] }))
    .sort((a, b) => a.at - b.at);
  const chips = open.filter((n) => !log.shown[n.key] && (!holdTalk || relatedToTalk(n, talk))).slice(0, 2);
  return { shown, chips, done, run, reveal, feedback, undo, why, notes, level, setLevel, kindLabel: (k: string) => kindLabel(groups, k) };
}

export type NudgeApi = ReturnType<typeof useNudges>;

/** A line Hollo says after a choice in the "…" menu, or after it learned something: with Undo. */
export interface SuggestNote {
  key: string;
  text: string;
  at: number;
  ruleId?: string;
  /** "Stop …" set this kind to Never; Undo puts back what it was */
  neverKind?: string;
  prevMode?: KindMode;
  learned?: boolean;
  undone?: boolean;
}

export const SuggestNoteLine: React.FC<{ note: SuggestNote; onUndo: (n: SuggestNote) => void; onSettings?: () => void }> = ({ note, onUndo, onSettings }) => (
  <div className="cmp-sgnote" data-learned={note.learned ? 'true' : undefined} dir="auto">
    {note.learned ? <Sparkles size={15} strokeWidth={1.8} /> : <Check size={15} strokeWidth={2} />}
    <span dir="auto">{note.undone ? 'Undone.' : note.text}</span>
    {!note.undone && (note.ruleId || note.neverKind) && <button type="button" onClick={() => onUndo(note)}>{note.learned ? 'Keep them' : 'Undo'}</button>}
    {onSettings && <button type="button" onClick={onSettings}>Manage</button>}
  </div>
);

const LEVEL_SHORT: Record<SuggestLevel, string> = { off: 'Off', important: 'Important only', balanced: 'Balanced', lots: 'Lots' };

/** The small "Suggestions: Balanced" button by the text field: change the level in one tap. */
/** Hollo's doorway that fills with light as Hollo suggests more: empty (with a strike-through when off),
 *  a third, two thirds, full. Used for the top-bar button and the rows of its menu. */
const ARCH = 'M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8';
const STAR = 'M24 17.4C24 23.03 27.17 26.2 32.8 26.2C27.17 26.2 24 29.37 24 35C24 29.37 20.83 26.2 15.2 26.2C20.83 26.2 24 23.03 24 17.4Z';
export const LevelDoor: React.FC<{ level: SuggestLevel; size?: number }> = ({ level, size = 24 }) => {
  const clip = `sgdoor-${React.useId().replace(/:/g, '')}`;
  const n = Math.max(0, LEVELS.findIndex((l) => l.id === level));
  const h = [0, 9, 17, 27][n];
  return (
    <svg className="cmp-sgdoor" data-level={level} width={size} height={size} viewBox="5 4 38 40" fill="none" aria-hidden>
      <defs><clipPath id={clip}><path d={`${ARCH}Z`} /></clipPath></defs>
      {h > 0 && <rect x="10" y={40.3 - h} width="28" height={h} className="cmp-sgdoor__light" clipPath={`url(#${clip})`} />}
      <path d={ARCH} stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d={STAR} className={n >= 2 ? 'cmp-sgdoor__star--lit' : undefined} fill="currentColor" transform="translate(24 26.2) scale(0.85) translate(-24 -26.2)" />
      {n === 0 && <path d="M6 42L42 6" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />}
    </svg>
  );
};

export const SuggestLevelButton: React.FC<{ level: SuggestLevel; onLevel: (l: SuggestLevel) => void; onSettings?: () => void }> = ({ level, onLevel, onSettings }) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  useEffect(() => {
    if (!anchor) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAnchor(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [anchor]);
  const menu = () => {
    if (!anchor) return null;
    const r = anchor.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, r.right - width));
    return createPortal(
      <>
        <div className="cmp-sgmenu__scrim" onClick={close} aria-hidden />
        <div className="cmp-sgmenu cmp-sgmenu--float" role="menu" dir="ltr"
          // from the top bar it drops down; anywhere lower it opens upwards
          style={r.top < window.innerHeight / 2
            ? { position: 'fixed', left, top: r.bottom + 8, bottom: 'auto', width }
            : { position: 'fixed', left, bottom: window.innerHeight - r.top + 8, top: 'auto', width }}>
          <p className="cmp-sgmenu__title">How much Hollo suggests</p>
          {LEVELS.map((l) => (
            <button key={l.id} type="button" role="menuitemradio" aria-checked={l.id === level} className="cmp-sgmenu__row"
              onClick={() => { onLevel(l.id); close(); }}>
              <LevelDoor level={l.id} size={24} />
              <span><b>{l.label}</b><small>{l.detail}</small></span>
              {l.id === level && <Check size={16} strokeWidth={2} />}
            </button>
          ))}
          {onSettings && (
            <>
              <hr />
              <button type="button" className="cmp-sgmenu__row" onClick={() => { close(); onSettings(); }}>
                <Settings2 size={17} strokeWidth={1.7} /><span><b>More settings</b><small>What to suggest, when, and what Hollo learned</small></span>
              </button>
            </>
          )}
        </div>
      </>,
      (anchor.closest('.cmp-app') as HTMLElement | null) ?? document.body,
    );
  };
  return (
    <span className="cmp-sglevel">
      {/* a quiet icon in the top bar, like New conversation: Hollo's doorway, lit as far as the level goes */}
      <button type="button" className="cmp-ghost cmp-ghost--icon cmp-sglevel__btn" data-level={level} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
        aria-label={`Suggestions: ${LEVEL_SHORT[level]}`} title={`Suggestions: ${LEVEL_SHORT[level]}`}
        onClick={(e) => { const el = e.currentTarget; setAnchor((a) => (a ? null : el)); }}>
        <LevelDoor level={level} size={28} />
      </button>
      {menu()}
    </span>
  );
};

/** The "…" on a suggestion: like hiding a post you don't want to see more of. Drawn over the app (not
 *  inside the card, which the chat clips), next to the button; on the phone, a sheet from the bottom. */
const NudgeMenu: React.FC<{ n: Nudge; anchor: HTMLElement; label: string; why: string; onFeedback: (n: Nudge, fb: Feedback) => void; onSettings?: () => void; onClose: () => void }> = ({ n, anchor, label, why, onFeedback, onSettings, onClose }) => {
  const k = label.charAt(0).toLowerCase() + label.slice(1);
  const pick = (fb: Feedback) => { onClose(); onFeedback(n, fb); };
  const [showWhy, setShowWhy] = useState(false);
  const host = (anchor.closest('.cmp-app') as HTMLElement | null) ?? document.body;
  const r = anchor.getBoundingClientRect();
  const width = 330;
  const below = window.innerHeight - r.bottom > 420 || r.top < 420;
  const left = Math.max(12, Math.min(window.innerWidth - width - 12, r.right - width));
  const style: React.CSSProperties = below ? { position: 'fixed', top: r.bottom + 6, left, right: 'auto' } : { position: 'fixed', bottom: window.innerHeight - r.top + 6, top: 'auto', left, right: 'auto' };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return createPortal(
    <>
      <div className="cmp-sgmenu__scrim" onClick={(e) => { e.stopPropagation(); onClose(); }} aria-hidden />
      <div className="cmp-sgmenu cmp-sgmenu--float" role="menu" dir="ltr" style={style}>
        <p className="cmp-sgmenu__title">This suggestion</p>
        <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => pick('more')}><ThumbsUp size={17} strokeWidth={1.7} /><span><b>More like this</b><small>{label}: move up</small></span></button>
        <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => pick('later')}><Clock size={17} strokeWidth={1.7} /><span><b>Remind me later</b><small>{new Date().getHours() < 17 ? 'Tonight' : 'Tomorrow morning'}</small></span></button>
        <hr />
        <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => pick('less')}><ListFilter size={17} strokeWidth={1.7} /><span><b>Fewer like this</b><small>Only the ones that matter more</small></span></button>
        {n.source && <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => pick('not-source')}><EyeOff size={17} strokeWidth={1.7} /><span><b dir="auto">Nothing from {n.source}</b><small>Hide {k} from it</small></span></button>}
        <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => pick('never')}><Ban size={17} strokeWidth={1.7} /><span><b>Stop these</b><small>No more {k}</small></span></button>
        <hr />
        <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => setShowWhy((v) => !v)}><Info size={17} strokeWidth={1.7} /><span><b>Why this?</b>{showWhy && <small className="cmp-sgmenu__why" dir="auto">{why}</small>}</span></button>
        {onSettings && <button type="button" role="menuitem" className="cmp-sgmenu__row" onClick={() => { onClose(); onSettings(); }}><Settings2 size={17} strokeWidth={1.7} /><span><b>Suggestions settings</b></span></button>}
      </div>
    </>,
    host,
  );
};

/**
 * Two buttons at most, in one row, as in the concept: the main thing, and "not now". Tapping the card opens
 * it: what the message said and every choice. A tap on the card never does anything by itself (it once
 * added group dates to the calendar, which nobody could tell had happened).
 */

function compact(actions: NudgeAction[]): NudgeAction[] {
  if (actions.length <= 2) return actions;
  const main = actions.find((a) => 'primary' in a && a.primary) ?? actions[0];
  const no = actions.find((a) => a.kind === 'dismiss' || (a.kind === 'inbox' && a.action === 'dismiss'));
  // Calendar + reminder, or a reminder alone: both choices stay in sight, not behind a tap
  const adds = (a: NudgeAction) => a.kind === 'inbox' && (a.action === 'remind' || a.action === 'both' || a.action === 'calendar');
  const other = adds(main) ? actions.find((a) => a !== main && adds(a)) : undefined;
  const keep = [main, ...(other ? [other] : [])];
  return no && no !== main ? [...keep, no] : [...keep, ...actions.filter((a) => !keep.includes(a)).slice(0, 1)];
}

/** One suggestion in the chat: Hollo's line, a small card, and buttons that do it right here. */
export const NudgeLine: React.FC<{ item: ShownNudge; result?: string; old?: boolean; onAction: (n: Nudge, a: NudgeAction) => void; api?: NudgeApi; onSettings?: () => void }> = ({ item, result, old, onAction, api, onSettings }) => {
  const n = item.nudge;
  const Icon = NUDGE_ICON[n.icon];
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const shown = compact(n.actions);
  const more = Boolean(n.details) || shown.length < n.actions.length;
  return (
    <div className="cmp-msg cmp-msg--orion cmp-nudge" data-old={old ? 'true' : undefined} data-long="true" dir={n.rtl ? 'rtl' : 'ltr'}>
      <span className="cmp-msg__mark" aria-hidden><HolloMark size={22} color="currentColor" /></span>
      <div className="cmp-msg__body">
        <p className="cmp-nudge__text" dir="auto">{n.text}<time className="cmp-time" dateTime={new Date(item.at).toISOString()}>{stamp(item.at, n.rtl)}</time></p>
        <div className="cmp-nudge__card" data-tap={more && !result ? 'true' : undefined} data-open={open ? 'true' : undefined}
          role={more && !result ? 'button' : undefined} aria-expanded={more && !result ? open : undefined}
          onClick={(e) => { if (more && !result && !(e.target as HTMLElement).closest('button')) setOpen((v) => !v); }}>
          <span className="cmp-nudge__icon">{n.holiday ? <HolidayIcon icon={n.holiday.icon} hue={n.holiday.hue} size="s" /> : <Icon size={19} strokeWidth={1.7} />}</span>
          {api && !result && (
            <span className="cmp-nudge__more-wrap">
              <button type="button" className="cmp-nudge__more" data-open={menu ? 'true' : undefined} aria-label="Options for this suggestion" aria-haspopup="menu" aria-expanded={Boolean(menu)}
                onClick={(e) => { e.stopPropagation(); const el = e.currentTarget; setMenu((m) => (m ? null : el)); }}><MoreHorizontal size={18} strokeWidth={2} /></button>
              {menu && <NudgeMenu n={n} anchor={menu} label={api.kindLabel(n.kind)} why={api.why(n)} onFeedback={api.feedback} onSettings={onSettings} onClose={() => setMenu(null)} />}
            </span>
          )}
          <div className="cmp-nudge__main">
            <small dir="auto">{n.eyebrow}</small>
            {n.card && <strong dir="auto">{n.card.title}</strong>}
            {n.card?.sub && <span dir="auto">{n.card.sub}</span>}
            {open && !result && n.details && <p className="cmp-nudge__details" dir="auto">{n.details}</p>}
            {result ? (
              <em className="cmp-nudge__done" data-state={resultState(result)} role="status">
                {resultState(result) === 'busy' ? <Loader2 size={15} strokeWidth={2} className="animate-spin" /> : resultState(result) === 'error' ? <AlertCircle size={15} strokeWidth={2} /> : <Check size={15} strokeWidth={2} />} {result.replace(FAILED, '')}
              </em>
            ) : (
              <div className="cmp-nudge__actions">
                {(open ? n.actions : shown).map((a) => (
                  <button key={a.label} type="button" data-primary={'primary' in a && a.primary ? 'true' : undefined} onClick={() => onAction(n, a)}>{a.label}</button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

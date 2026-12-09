import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Check, MessageCircle, Newspaper, Sun, Tag, Trophy, CalendarClock } from 'lucide-react';
import { HolloMark } from '../HolloMark';
import { stamp } from '../../utils/stamp';
import { playTodayBrief } from '../../utils/brief';
import { buildNudges, PACE, readLog, relatedToTalk, writeLog, type Nudge, type NudgeAction, type SportsNext } from '../../utils/nudges';
import type { HolloAppState } from '../../types/hollo';
import { featureMode } from '../../../electron/engine/capabilities';

export const NUDGE_ICON: Record<Nudge['icon'], React.ElementType> = {
  reply: MessageCircle, event: CalendarPlus, deal: Tag, post: Newspaper, game: Trophy, calendar: CalendarClock, brief: Sun,
};

export interface ShownNudge { nudge: Nudge; at: number }

/**
 * Paces Hollo's own suggestions: one at a time (or two, on "Often"), never more than a day's share,
 * a gap between them, quiet at night and while you are talking. Returns the ones on screen (with
 * when each appeared, so they sit in the chat at that moment) and the next ones as chips.
 *
 * `talk` is the conversation going on right now (empty when there is none). While you are in the
 * middle of one, Hollo doesn't break in with unrelated things: no new cards, and chips only for
 * suggestions that are about what you are talking about.
 */
export function useNudges(state: HolloAppState, quiet: boolean, onAsk: (prompt: string) => void, talk = '') {
  // Settings → Features → Suggestions in chat off is the same as Personality → Suggestions off
  const mode = featureMode(state.capabilities, 'suggestions') === 'off' ? 'off' : state.persona?.proactive ?? 'often';
  const [sports, setSports] = useState<SportsNext[]>([]);
  const [log, setLog] = useState(readLog);
  const [done, setDone] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (mode === 'off') return;
    const load = () => window.hollo?.widgetData('sports_next', {}).then((r) => { if (r?.ok && Array.isArray(r.data)) setSports(r.data as SportsNext[]); }).catch(() => {});
    load();
    const t = window.setInterval(load, 30 * 60_000);
    return () => window.clearInterval(t);
  }, [mode]);
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const all = useMemo(() => (mode === 'off' ? [] : buildNudges(state, sports)), [state, sports, mode, tick]);
  const open = all.filter((n) => !log.closed[n.key]);

  // bring up the next one when it's time
  const talking = Boolean(talk.trim());
  useEffect(() => {
    if (mode === 'off' || quiet || talking) return;
    const pace = PACE[mode];
    const now = Date.now();
    const hour = new Date().getHours();
    if (hour >= 23 || hour < 7) return;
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
  }, [open.map((n) => n.key).join(), quiet, talking, tick, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A tapped chip: bring the whole suggestion into the chat (what, when, from where, and its buttons) instead of acting blind. */
  const reveal = useCallback((key: string) => {
    setLog((cur) => {
      const next = { ...cur, shown: { ...cur.shown, [key]: Date.now() } };
      writeLog(next);
      return next;
    });
  }, []);

  const close = useCallback((key: string, result?: string) => {
    setLog((cur) => {
      const next = { ...cur, closed: { ...cur.closed, [key]: Date.now() } };
      writeLog(next);
      return next;
    });
    if (result) setDone((d) => ({ ...d, [key]: result }));
  }, []);

  const run = useCallback(async (n: Nudge, a: NudgeAction) => {
    if (a.kind === 'ask') { close(n.key, a.label); onAsk(a.prompt); return; }
    if (a.kind === 'brief') { close(n.key, a.label); void playTodayBrief(); return; }
    if (a.kind === 'dismiss') { close(n.key); return; }
    const res = await window.hollo?.inboxAction(a.id, a.action).catch(() => null);
    if (a.action === 'open') return;
    close(n.key, res && !res.ok ? res.summary : a.action === 'dismiss' ? undefined : a.done || a.label);
  }, [close, onAsk]);

  const now = Date.now();
  const shown: ShownNudge[] = all
    .filter((n) => log.shown[n.key] && now - log.shown[n.key] < 12 * 3600_000 && (!log.closed[n.key] || done[n.key]))
    .map((n) => ({ nudge: n, at: log.shown[n.key] }))
    .sort((a, b) => a.at - b.at);
  const chips = open.filter((n) => !log.shown[n.key] && (!talking || relatedToTalk(n, talk))).slice(0, 2);
  return { shown, chips, done, run, reveal };
}

/** Two buttons at most, in one row, as in the concept: the main thing, and "not now". The rest stay a tap on the card. */
function openOf(n: Nudge): NudgeAction | undefined {
  const shown = compact(n.actions);
  return n.actions.find((a) => !shown.includes(a));
}

function compact(actions: NudgeAction[]): NudgeAction[] {
  if (actions.length <= 2) return actions;
  const main = actions.find((a) => 'primary' in a && a.primary) ?? actions[0];
  const no = actions.find((a) => a.kind === 'dismiss' || (a.kind === 'inbox' && a.action === 'dismiss'));
  return no && no !== main ? [main, no] : [main, ...actions.filter((a) => a !== main).slice(0, 1)];
}

/** One suggestion in the chat: Hollo's line, a small card, and buttons that do it right here. */
export const NudgeLine: React.FC<{ item: ShownNudge; result?: string; old?: boolean; onAction: (n: Nudge, a: NudgeAction) => void }> = ({ item, result, old, onAction }) => {
  const n = item.nudge;
  const Icon = NUDGE_ICON[n.icon];
  return (
    <div className="cmp-msg cmp-msg--orion cmp-nudge" data-old={old ? 'true' : undefined} data-long="true" dir={n.rtl ? 'rtl' : 'ltr'}>
      <span className="cmp-msg__mark" aria-hidden><HolloMark size={22} color="currentColor" /></span>
      <div className="cmp-msg__body">
        <p className="cmp-nudge__text" dir="auto">{n.text}<time className="cmp-time" dateTime={new Date(item.at).toISOString()}>{stamp(item.at, n.rtl)}</time></p>
        <div className="cmp-nudge__card" data-tap={openOf(n) && !result ? 'true' : undefined}
          onClick={(e) => { const o = openOf(n); if (o && !result && !(e.target as HTMLElement).closest('button')) onAction(n, o); }}>
          <span className="cmp-nudge__icon"><Icon size={19} strokeWidth={1.7} /></span>
          <div className="cmp-nudge__main">
            <small dir="auto">{n.eyebrow}</small>
            {n.card && <strong dir="auto">{n.card.title}</strong>}
            {n.card?.sub && <span dir="auto">{n.card.sub}</span>}
            {result ? (
              <em className="cmp-nudge__done"><Check size={15} strokeWidth={2} /> {result}</em>
            ) : (
              <div className="cmp-nudge__actions">
                {compact(n.actions).map((a) => (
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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, Loader2, MapPin, MoreHorizontal, Plus, RefreshCw, Repeat, Trash2, Users, X } from 'lucide-react';
import type { HolloAppState } from '../../types/hollo';
import type { CalendarSettingsPatch, CalendarView as CalendarData, EventInput } from '../../../electron/calendarHub';
import type { CalendarDef, CalendarEntry, CalendarState, HolloEvent } from '../../../electron/engine/calendar';
import { HOLIDAYS, MINE } from '../../../electron/engine/calendar';
import type { Holiday, HolidayPrefs, TraditionId } from '../../../electron/engine/holidays';
import { TRADITIONS, dayOfHoliday, holidayLine, sunset } from '../../../electron/engine/holidays';
import { HolidayIcon } from '../calendar/HolidayIcon';
import { ModalOverlay, Page } from '../ui';
import { assistantNameOf } from '../../utils/assistantName';
import '../../styles/calendar.css';

type Mode = 'month' | 'week' | 'list';
type Dialog =
  | { kind: 'day'; date: string }
  | { kind: 'event'; event?: HolloEvent; date?: string }
  | { kind: 'entry'; entry: CalendarEntry }
  | { kind: 'holiday'; h: Holiday }
  | { kind: 'holidays' }
  | { kind: 'calendar'; cal?: CalendarDef };

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);
const addDays = (iso: string, n: number) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const todayIso = () => isoOf(new Date());
const dayTitle = (iso: string) => dateOf(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const rtl = (s?: string) => (s && /[֐-׿]/.test(s) ? 'rtl' : undefined);

/** Sunday first where weeks start on Sunday (Israel, the US…), Monday elsewhere */
function weekStartsSunday(he: boolean): boolean {
  if (he) return true;
  const lang = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return /^(en-US|en-CA|he|ja|ko|zh-TW|pt-BR|es-MX|ar)/i.test(lang);
}

function gridDays(anchor: string, mode: Mode, sunday: boolean): string[] {
  const a = dateOf(anchor);
  const back = (d: Date) => (d.getDay() - (sunday ? 0 : 1) + 7) % 7;
  if (mode === 'week') {
    const first = addDays(anchor, -back(a));
    return Array.from({ length: 7 }, (_, i) => addDays(first, i));
  }
  const firstOfMonth = new Date(a.getFullYear(), a.getMonth(), 1, 12);
  const start = addDays(isoOf(firstOfMonth), -back(firstOfMonth));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

const hebrewDay = (iso: string) => {
  try { return new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric' }).format(dateOf(iso)); } catch { return ''; }
};
const hebrewMonths = (from: string, to: string) => {
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-hebrew', { month: 'long' });
    const y = new Intl.DateTimeFormat('en-u-ca-hebrew', { year: 'numeric' }).format(dateOf(to)).replace(/\D/g, '');
    const a = f.format(dateOf(from)), b = f.format(dateOf(to));
    return `${a === b ? a : `${a} – ${b}`} ${y}`;
  } catch { return ''; }
};

/** One holiday as it shows on one day: its name on the first day (and at the start of a week), "Day n" after */
function holidayOnDay(h: Holiday, iso: string, he: boolean, rowStart: boolean): { label: string; eve?: boolean } | null {
  const n = dayOfHoliday(h, iso);
  const name = he ? h.name.he : h.name.en;
  if (n) return { label: n === 1 || h.days === 1 ? name : rowStart ? `${name} ${n}` : he ? `יום ${n}` : `Day ${n}` };
  if (h.eve && addDays(h.date, -1) === iso) return { label: he ? 'ערב חג' : 'Eve', eve: true };
  return null;
}

export const CalendarView: React.FC<{ state: HolloAppState; phone?: boolean }> = ({ state, phone }) => {
  const he = (state.dailyBrief?.lang ?? 'en') === 'he';
  const sunday = weekStartsSunday(he);
  const [mode, setMode] = useState<Mode>('month');
  const [anchor, setAnchor] = useState(todayIso());
  const [selected, setSelected] = useState(todayIso());
  const [result, setResult] = useState<{ data: CalendarData; from: string; to: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const todayRef = useRef<HTMLElement | null>(null);
  const loadRequest = useRef(0);

  const days = useMemo(() => (mode === 'list' ? [] : gridDays(anchor, mode, sunday)), [anchor, mode, sunday]);
  const range = useMemo(() => {
    if (mode === 'list') {
      // The list starts today and shows the coming month: what is ahead, not what is over (late in a
      // month, "this month" would be a few days). Another month, from the arrows, is that month.
      const a = dateOf(anchor);
      const first = isoOf(new Date(a.getFullYear(), a.getMonth(), 1, 12));
      const last = isoOf(new Date(a.getFullYear(), a.getMonth() + 1, 0, 12));
      const now = todayIso();
      if (now.slice(0, 7) !== first.slice(0, 7)) return { from: first, to: last };
      const month = isoOf(new Date(dateOf(now).getTime() + 30 * 86_400_000));
      return { from: now, to: month > last ? month : last };
    }
    return { from: days[0], to: days[days.length - 1] };
  }, [anchor, mode, days]);

  const load = useCallback(async (refresh = false) => {
    if (!window.hollo?.calendarView) return;
    const request = ++loadRequest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await window.hollo.calendarView(range.from, range.to, refresh);
      if (loadRequest.current === request) setResult({ data, from: range.from, to: range.to });
    } catch (err) {
      if (loadRequest.current === request) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (loadRequest.current === request) setLoading(false);
    }
  }, [range.from, range.to]);
  // Again whenever your calendar changes (here, in chat or on the phone)
  const saved = JSON.stringify(state.calendar ?? null);
  useEffect(() => { void load(); }, [load, saved]);

  const data = result?.data;
  const rangeReady = result?.from === range.from && result.to === range.to;
  const cal: CalendarState | undefined = data?.calendar;
  const calById = useMemo(() => new Map((cal?.calendars || []).map((c) => [c.id, c])), [cal]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEntry[]>();
    for (const e of data?.entries || []) {
      const last = e.endDate || e.date;
      for (let d = e.date; d <= last; d = addDays(d, 1)) {
        if (!m.has(d)) m.set(d, []);
        m.get(d)!.push(e);
        if (d > range.to) break;
      }
    }
    return m;
  }, [data, range.to]);
  const holidaysOn = (iso: string, rowStart: boolean) =>
    (data?.holidays || []).map((h) => ({ h, show: holidayOnDay(h, iso, he, rowStart) })).filter((x): x is { h: Holiday; show: { label: string; eve?: boolean } } => Boolean(x.show));
  const jewishOn = Boolean(cal?.holidays.traditions.jewish?.on);
  const today = todayIso();
  const nowHoliday = (data?.holidays || []).find((h) => dayOfHoliday(h, today) || (h.eve && addDays(h.date, -1) === today));

  const move = (dir: number) => {
    if (mode === 'week') setAnchor(addDays(anchor, dir * 7));
    else { const a = dateOf(anchor); setAnchor(isoOf(new Date(a.getFullYear(), a.getMonth() + dir, 1, 12))); }
  };
  const goToday = () => {
    const now = todayIso();
    setAnchor(now);
    setSelected(now);
    if (phone) {
      setDialog({ kind: 'day', date: now });
    } else if (mode === 'list') {
      requestAnimationFrame(() => {
        const row = todayRef.current;
        const scroller = row?.closest('.orion-scroll');
        if (row && scroller) {
          const top = scroller.scrollTop + row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
          scroller.scrollTo({ top, behavior: 'smooth' });
        }
      });
    }
  };

  const settings = async (patch: CalendarSettingsPatch) => {
    try {
      await window.hollo?.calendarSettings?.(patch);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };
  const toggleCalendar = (id: string) => cal && void settings({ calendars: cal.calendars.map((c) => (c.id === id ? { ...c, shown: !c.shown } : c)) });
  const toggleTradition = (id: TraditionId) => {
    if (!cal) return;
    const t = cal.holidays.traditions[id] || { on: false };
    void settings({ holidays: { ...cal.holidays, traditions: { ...cal.holidays.traditions, [id]: { ...t, on: !t.on } } } });
  };

  const title = mode === 'week'
    ? `${dateOf(days[0]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${dateOf(days[6]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : dateOf(anchor).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const eyebrow = jewishOn ? hebrewMonths(range.from, range.to) : 'Your calendar';

  const openEntry = (e: CalendarEntry) => {
    const own = e.editable ? cal?.events.find((x) => x.id === e.id) : undefined;
    setDialog(own ? { kind: 'event', event: own } : { kind: 'entry', entry: e });
  };
  const openDay = (date: string) => {
    setSelected(date);
    setDialog({ kind: 'day', date });
  };

  const Item: React.FC<{ e: CalendarEntry; iso: string }> = ({ e, iso }) => {
    const c = calById.get(e.calendarId);
    const cont = e.date < iso;
    return (
      <button type="button" className="hcal-ev" data-all={e.allDay || cont ? '' : undefined} style={{ ['--c' as string]: c?.color || 'var(--cmp-accent)' }}
        onClick={(ev) => { ev.stopPropagation(); openEntry(e); }} title={`${e.time ? `${e.time} ` : ''}${e.title}${c ? ` · ${c.name}` : ''}`}>
        {!e.allDay && !cont && <i className="hcal-ev__dot" aria-hidden="true" />}
        {e.time && !cont && <span className="hcal-ev__t">{e.time}</span>}
        <span className="hcal-ev__n" dir="auto">{e.title}</span>
      </button>
    );
  };
  const HolidayPill: React.FC<{ h: Holiday; label: string; eve?: boolean }> = ({ h, label, eve }) => (
    <button type="button" className="hcal-hol" data-eve={eve ? '' : undefined} style={{ ['--hue' as string]: h.hue }}
      onClick={(ev) => { ev.stopPropagation(); setDialog({ kind: 'holiday', h }); }} title={he ? h.name.he : h.name.en}>
      <HolidayIcon icon={h.icon} hue={h.hue} size="xs" />
      <span dir={rtl(label)}>{label}</span>
    </button>
  );

  const limit = mode === 'week' ? 12 : phone ? 0 : 3;
  const grid = mode !== 'list' && (
    <div className="hcal-grid" data-mode={mode} data-phone={phone ? '' : undefined}>
      {days.slice(0, 7).map((d) => <div key={`h${d}`} className="hcal-dow">{dateOf(d).toLocaleDateString('en-GB', { weekday: phone ? 'narrow' : 'short' })}</div>)}
      {days.map((d, i) => {
        const items = byDay.get(d) || [];
        const hols = holidaysOn(d, i % 7 === 0);
        const out = mode === 'month' && dateOf(d).getMonth() !== dateOf(anchor).getMonth();
        const shown = Math.max(0, limit - hols.length);
        return (
          <div key={d} className="hcal-day" role="button" tabIndex={0} aria-label={dayTitle(d)} aria-haspopup="dialog"
            data-out={out ? '' : undefined} data-today={d === today ? '' : undefined} data-sel={d === selected ? '' : undefined}
            onClick={() => openDay(d)}
            onKeyDown={(ev) => {
              if (ev.target !== ev.currentTarget || (ev.key !== 'Enter' && ev.key !== ' ')) return;
              ev.preventDefault();
              openDay(d);
            }}>
            <div className="hcal-day__top">
              <span className="hcal-day__n">{dateOf(d).getDate()}</span>
              {jewishOn && !phone && <span className="hcal-day__h">{hebrewDay(d)}</span>}
            </div>
            {phone ? (
              <div className="hcal-dots">
                {hols.slice(0, 1).map(({ h }) => <HolidayIcon key={h.id} icon={h.icon} hue={h.hue} size="xs" />)}
                {items.slice(0, 3).map((e) => <i key={e.id} style={{ background: calById.get(e.calendarId)?.color }} />)}
              </div>
            ) : (
              <div className="hcal-day__items">
                {hols.map(({ h, show }) => <HolidayPill key={`${h.id}${h.date}`} h={h} label={show.label} eve={show.eve} />)}
                {items.slice(0, shown).map((e) => <Item key={e.id} e={e} iso={d} />)}
                {items.length > shown && <button type="button" className="hcal-more" onClick={(ev) => { ev.stopPropagation(); openDay(d); }}>+{items.length - shown} more</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const agendaDays = mode === 'list'
    ? Array.from({ length: 31 }, (_, i) => addDays(range.from, i)).filter((d) => d <= range.to && ((byDay.get(d)?.length || 0) + holidaysOn(d, true).length > 0))
    : [];
  const agenda = agendaDays.length > 0 && (
    <div className="hcal-agenda">
      {agendaDays.map((d) => {
        const items = byDay.get(d) || [];
        const hols = holidaysOn(d, true);
        const title = <>{dayTitle(d)}{jewishOn && <small>{new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long' }).format(dateOf(d))}</small>}</>;
        return (
          <section key={d} ref={d === today ? todayRef : undefined} className="hcal-agenda__day hcal-agenda__card" data-today={d === today ? '' : undefined}>
            <h4>{phone
              ? <button type="button" className="hcal-agenda__date" aria-haspopup="dialog" onClick={() => openDay(d)}>{title}<ChevronRight size={16} aria-hidden="true" /></button>
              : title}</h4>
            <div className="hcal-agenda__list">
              {hols.map(({ h, show }) => (
                <button key={`${h.id}${h.date}`} type="button" className="hcal-row" onClick={() => setDialog({ kind: 'holiday', h })}>
                  <HolidayIcon icon={h.icon} hue={h.hue} size="s" />
                  <span className="hcal-row__main"><b dir={rtl(show.label)}>{show.eve ? `${he ? h.name.he : h.name.en} · ${show.label}` : holidayLine(h, d, he ? 'he' : 'en').replace(/^Today is /, '').replace(/^היום /, '')}</b>{h.expected && <small>Expected date</small>}</span>
                </button>
              ))}
              {items.map((e) => {
                const c = calById.get(e.calendarId);
                return (
                  <button key={e.id} type="button" className="hcal-row" onClick={() => openEntry(e)}>
                    <span className="hcal-row__dot" style={{ background: c?.color || 'var(--cmp-accent)' }} />
                    <span className="hcal-row__time">{e.allDay ? 'All day' : `${e.time}${e.endTime ? `–${e.endTime}` : ''}`}</span>
                    <span className="hcal-row__main">
                      <b dir="auto">{e.title}</b>
                      <small>
                        {c?.name}
                        {e.who ? ` · ${e.who}` : ''}
                        {e.alsoIn?.length ? ` · also in ${e.alsoIn.join(', ')}` : ''}
                        {e.location ? ` · ${e.location}` : ''}
                        {e.copiedTo?.length ? ` · synced to ${e.copiedTo.join(', ')}` : ''}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );

  const groups: Array<{ label: string; kinds: CalendarDef['kind'][]; owned?: boolean }> = [
    { label: 'Mine', kinds: ['hollo'], owned: false },
    { label: 'Connected', kinds: ['account'] },
    { label: 'From apps', kinds: ['app', 'hollo'], owned: true },
  ];
  const sideRow = (c: CalendarDef) => {
    const copy = c.copyTo ? calById.get(c.copyTo)?.name || c.copyTo : null;
    const sub = c.owner ? (copy ? `Kept by the app · copies to ${copy}` : 'Kept up to date by the app') : c.kind === 'hollo' ? (copy ? `Copies to ${copy}` : 'Only in Hollo') : c.kind === 'account' ? (data?.problems[c.id] ? 'Couldn’t read it just now' : 'Read from the account') : 'Kept up to date by the app';
    return (
      <div key={c.id} className="hcal-cal" data-off={c.shown ? undefined : ''}>
        <button type="button" className="hcal-check" style={{ ['--c' as string]: c.color }} aria-pressed={c.shown} onClick={() => toggleCalendar(c.id)} aria-label={`${c.shown ? 'Hide' : 'Show'} ${c.name}`} />
        <span className="hcal-cal__main"><b>{c.name}</b><small>{c.kind === 'hollo' && copy ? <Repeat size={10} /> : null}{sub}</small></span>
        {c.kind === 'hollo' && <button type="button" className="hcal-icon-btn" onClick={() => setDialog({ kind: 'calendar', cal: c })} aria-label={`${c.name} settings`}><MoreHorizontal size={15} /></button>}
      </div>
    );
  };
  const nowCard = (where: 'side' | 'top') => nowHoliday && (
    <button type="button" className="hcal-now" data-where={where} style={{ ['--hue' as string]: nowHoliday.hue }} onClick={() => setDialog({ kind: 'holiday', h: nowHoliday })}>
      <HolidayIcon icon={nowHoliday.icon} hue={nowHoliday.hue} size="m" />
      <span>
        <span className="hcal-now__tag">{he ? 'היום' : 'Today'}</span>
        <b dir={rtl(he ? nowHoliday.name.he : undefined)}>{holidayLine(nowHoliday, today, he ? 'he' : 'en')}</b>
        <small>{nowNote(nowHoliday, today, he)}</small>
      </span>
    </button>
  );
  const sidebar = cal && (
    <aside className="hcal-side">
      {nowCard('side')}
      {groups.map((g) => {
        const list = cal.calendars.filter((c) => g.kinds.includes(c.kind) && (g.owned === undefined || (g.owned ? c.kind === 'app' || Boolean(c.owner) : !c.owner)));
        if (!list.length) return null;
        return <div key={g.label} className="hcal-group"><h5>{g.label}</h5>{list.map(sideRow)}</div>;
      })}
      <div className="hcal-group">
        <h5>Holidays
          <button type="button" className="hcal-link" onClick={() => toggleCalendar(HOLIDAYS)}>{cal.calendars.find((c) => c.id === HOLIDAYS)?.shown === false ? 'Show' : 'Hide'}</button>
        </h5>
        <div className="hcal-trads">
          {TRADITIONS.filter((t) => cal.holidays.traditions[t.id]?.on).map((t) => (
            <button key={t.id} type="button" className="hcal-trad" onClick={() => setDialog({ kind: 'holidays' })} title={t.examples.en}>
              <HolidayIcon icon={t.icon} hue={t.hue} size="xs" /><span>{he ? t.name.he : t.name.en}</span>
            </button>
          ))}
        </div>
        <button type="button" className="hcal-link" onClick={() => setDialog({ kind: 'holidays' })}>Choose holidays…</button>
      </div>
      <button type="button" className="hcal-add" onClick={() => setDialog({ kind: 'calendar' })}><Plus size={14} /> Add a calendar</button>
      {(data?.appDays ?? 0) > 0 && cal.calendars.some((c) => c.kind === 'app') && <p className="hcal-muted hcal-fine">Apps show their next {data!.appDays} days.</p>}
    </aside>
  );

  return (
    <Page wide>
      <div className="hcal" data-phone={phone ? '' : undefined}>
        <header className="hcal-head">
          <div className="hcal-title">
            <span className="hcal-kicker">{eyebrow}</span>
            <div className="hcal-title__row">
              <h2>{title}</h2>
              <span className="hcal-nav">
                <button type="button" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft size={18} /></button>
                <button type="button" onClick={() => move(1)} aria-label="Next"><ChevronRight size={18} /></button>
              </span>
            </div>
          </div>
          <div className="hcal-tools">
            <span className="hcal-seg">
              {(['week', 'month', 'list'] as Mode[]).map((m) => <button key={m} type="button" data-on={mode === m ? '' : undefined} onClick={() => { setMode(m); setAnchor(todayIso()); setSelected(todayIso()); }}>{m === 'list' ? 'List' : m === 'week' ? 'Week' : 'Month'}</button>)}
            </span>
            <button type="button" className="hcal-btn" data-on={selected === today && (mode === 'week' ? days.includes(today) : anchor.slice(0, 7) === today.slice(0, 7)) ? '' : undefined} onClick={goToday}>Today</button>
            <button type="button" className="hcal-btn hcal-btn--icon" onClick={() => void load(true)} aria-label="Refresh" disabled={loading}>{loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}</button>
            <button type="button" className="hcal-btn hcal-btn--accent" onClick={() => setDialog({ kind: 'event', date: selected || today })}><Plus size={15} /> Event</button>
          </div>
        </header>
        {error && <p className="hcal-note">{error}</p>}
        {notice && <p className="hcal-note" onClick={() => setNotice(null)}>{notice}</p>}
        {data && Object.keys(data.problems).length > 0 && (
          <p className="hcal-note">{Object.entries(data.problems).map(([id, why]) => `${calById.get(id)?.name || id}: ${why}`).join(' · ')}</p>
        )}
        <div className="hcal-body">
          {!phone && sidebar}
          <div className="hcal-main">
            {nowCard('top')}
            {grid}
            {agenda}
            {mode === 'list' && !agendaDays.length && data && <p className="hcal-muted hcal-empty">Nothing this month yet. Add an event, or ask {assistantNameOf(state)} in chat.</p>}
          </div>
          {phone && sidebar}
        </div>
      </div>
      {dialog?.kind === 'day' && (
        <DayDialog
          date={dialog.date}
          he={he}
          jewishOn={jewishOn}
          hols={rangeReady ? holidaysOn(dialog.date, true) : []}
          items={rangeReady ? byDay.get(dialog.date) || [] : []}
          loading={!rangeReady && !error}
          error={rangeReady ? null : error}
          canAdd={Boolean(cal)}
          calById={calById}
          onClose={() => setDialog(null)}
          onAdd={() => setDialog({ kind: 'event', date: dialog.date })}
          onOpenEntry={(e) => openEntry(e)}
          onOpenHoliday={(h) => setDialog({ kind: 'holiday', h })}
        />
      )}
      {dialog?.kind === 'event' && cal && <EventDialog cal={cal} event={dialog.event} date={dialog.date || (mode === 'list' ? today : selected)} onClose={() => setDialog(null)} onNotice={setNotice} />}
      {dialog?.kind === 'entry' && <EntryDialog entry={dialog.entry} cal={calById.get(dialog.entry.calendarId)} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'holiday' && cal && <HolidayDialog h={dialog.h} he={he} onClose={() => setDialog(null)} onHide={() => { toggleTradition(dialog.h.tradition); setDialog(null); }} />}
      {dialog?.kind === 'holidays' && cal && <HolidaysDialog prefs={cal.holidays} notes={cal.holidayNotes} he={he} onClose={() => setDialog(null)} onSave={(holidays, holidayNotes) => { void settings({ holidays, holidayNotes, holidaysChosen: true }); setDialog(null); }} />}
      {dialog?.kind === 'calendar' && cal && <CalendarDialog cal={cal} def={dialog.cal} writable={data?.writable || []} onClose={() => setDialog(null)} onSave={(patch) => { void settings(patch); setDialog(null); }} />}
    </Page>
  );
};

/** The small line under the current holiday: tonight's candle for Hanukkah, when it begins, or that the date is expected */
function nowNote(h: Holiday, today: string, he: boolean): string {
  const n = dayOfHoliday(h, today);
  if (h.id === 'hanukkah' && n && n < 8) {
    // The hour candles are lit (sunset), for a computer in Israel
    let s = '';
    if (/^Asia\/(Jerusalem|Tel_Aviv)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '')) try {
      const d = sunset(32.08, 34.78, today, -new Date().getTimezoneOffset() / 60);
      if (!Number.isNaN(d.getTime())) s = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch { /* no sunset */ }
    return he ? `הנר ה-${n + 1} הערב${s ? `, ${s}` : ''}` : `Candle ${n + 1} tonight${s ? `, ${s}` : ''}`;
  }
  if (!n) return he ? 'מתחיל הערב' : 'Begins this evening';
  if (h.expected) return he ? 'תאריך משוער' : 'Expected date';
  return he ? h.name.en : h.name.he;
}

// ---------- Dialogs ----------

const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; kicker?: string }> = ({ title, onClose, children, wide, kicker }) =>
  createPortal(
    <ModalOverlay className="hcal-scrim" title={title} onClose={onClose}>
      <div className="hcal-sheet phone-sheet" data-wide={wide ? '' : undefined}>
        <header>
          <div className="hcal-sheet__head">
            {kicker && <span className="hcal-kicker">{kicker}</span>}
            <h3 dir="auto">{title}</h3>
          </div>
          <button type="button" className="hcal-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        {children}
      </div>
    </ModalOverlay>,
    document.body,
  );

const DayDialog: React.FC<{
  date: string;
  he: boolean;
  jewishOn: boolean;
  hols: Array<{ h: Holiday; show: { label: string; eve?: boolean } }>;
  items: CalendarEntry[];
  loading: boolean;
  error: string | null;
  canAdd: boolean;
  calById: Map<string, CalendarDef>;
  onClose: () => void;
  onAdd: () => void;
  onOpenEntry: (e: CalendarEntry) => void;
  onOpenHoliday: (h: Holiday) => void;
}> = ({ date, he, jewishOn, hols, items, loading, error, canAdd, calById, onClose, onAdd, onOpenEntry, onOpenHoliday }) => {
  const title = dayTitle(date);
  const kicker = jewishOn ? new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' }).format(dateOf(date)) : undefined;
  return (
    <Sheet title={title} kicker={kicker} onClose={onClose}>
      <div className="hcal-day-modal">
        {hols.map(({ h, show }) => (
          <button key={`${h.id}${h.date}`} type="button" className="hcal-row" onClick={() => onOpenHoliday(h)}>
            <HolidayIcon icon={h.icon} hue={h.hue} size="s" />
            <span className="hcal-row__main">
              <b dir="auto">{show.eve ? `${he ? h.name.he : h.name.en} · ${show.label}` : holidayLine(h, date, he ? 'he' : 'en').replace(/^Today is /, '').replace(/^היום /, '')}</b>
              {h.expected && <small>Expected date</small>}
            </span>
          </button>
        ))}
        {items.map((e) => {
          const c = calById.get(e.calendarId);
          return (
            <button key={e.id} type="button" className="hcal-row" onClick={() => onOpenEntry(e)}>
              <span className="hcal-row__dot" style={{ background: c?.color || 'var(--cmp-accent)' }} />
              <span className="hcal-row__time">{e.allDay ? 'All day' : `${e.time}${e.endTime ? `–${e.endTime}` : ''}`}</span>
              <span className="hcal-row__main">
                <b dir="auto">{e.title}</b>
                <small>{c?.name}{e.who ? ` · ${e.who}` : ''}{e.alsoIn?.length ? ` · also in ${e.alsoIn.join(', ')}` : ''}{e.location ? ` · ${e.location}` : ''}{e.copiedTo?.length ? ` · synced to ${e.copiedTo.join(', ')}` : ''}</small>
              </span>
            </button>
          );
        })}
        {loading && <p className="hcal-muted" role="status">Loading this day…</p>}
        {error && <p className="hcal-muted" role="status">{error}</p>}
        {!loading && !error && !hols.length && !items.length && <p className="hcal-muted">Nothing scheduled for this day.</p>}
        <div className="hcal-form__actions">
          <span />
          <button type="button" className="hcal-btn" onClick={onClose}>Close</button>
          <button type="button" className="hcal-btn hcal-btn--accent" disabled={!canAdd} onClick={onAdd}><Plus size={14} /> New event</button>
        </div>
      </div>
    </Sheet>
  );
};

const EventDialog: React.FC<{ cal: CalendarState; event?: HolloEvent; date: string; onClose: () => void; onNotice: (s: string) => void }> = ({ cal, event, date, onClose, onNotice }) => {
  const own = cal.calendars.filter((c) => c.kind === 'hollo' && !c.owner);
  const s = event ? new Date(event.start) : null;
  const e = event ? new Date(event.allDay ? event.end - 1 : event.end) : null;
  const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const [title, setTitle] = useState(event?.title || '');
  const [day, setDay] = useState(s ? isoOf(s) : date);
  const [lastDay, setLastDay] = useState(e ? isoOf(e) : date);
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [from, setFrom] = useState(s && !event?.allDay ? hhmm(s) : '10:00');
  const [to, setTo] = useState(e && !event?.allDay ? hhmm(e) : '11:00');
  const [calendarId, setCalendarId] = useState(event?.calendarId || cal.defaultCalendar || MINE);
  const [location, setLocation] = useState(event?.location || '');
  const [notes, setNotes] = useState(event?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const target = cal.calendars.find((c) => c.id === calendarId);
  const copyName = target?.copyTo ? cal.calendars.find((c) => c.id === target.copyTo)?.name || target.copyTo : null;

  const save = async () => {
    const input: EventInput = {
      title, calendarId, location, notes,
      ...(allDay ? { start: day, end: lastDay >= day ? lastDay : day, allDay: true } : { start: `${day} ${from}`, end: `${lastDay > day ? lastDay : day} ${to}`, allDay: false }),
    };
    setBusy(true);
    try {
      const r = event ? await window.hollo?.calendarUpdate?.(event.id, input) : await window.hollo?.calendarAdd?.(input);
      if (r && 'error' in r) { setErr(r.error); return; }
      if (r && 'problem' in r && r.problem) onNotice(`Saved in Hollo. The copy to ${copyName || 'your account'} didn’t work: ${r.problem}`);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!event) return;
    setBusy(true);
    try {
      const r = await window.hollo?.calendarDelete?.(event.id);
      if (r && 'error' in r) { setErr(r.error); return; }
      if (r && 'problem' in r && r.problem) onNotice(`Deleted in Hollo. The copy may still be in your account: ${r.problem}`);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      <div className="hcal-form">
        <label>Title
          <input className="hcal-input hcal-input--title" data-autofocus="" placeholder="What is it?" value={title} dir="auto" onChange={(x) => setTitle(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter' && title.trim()) void save(); }} />
        </label>
        <div className={`hcal-form__row${allDay ? ' hcal-form__row--allday' : ''}`}>
          <label>Day<input className="hcal-input" type="date" value={day} onChange={(x) => { setDay(x.target.value); if (lastDay < x.target.value) setLastDay(x.target.value); }} /></label>
          {allDay ? <label>Until<input className="hcal-input" type="date" value={lastDay} min={day} onChange={(x) => setLastDay(x.target.value)} /></label> : (
            <>
              <label>From<input className="hcal-input" type="time" value={from} onChange={(x) => setFrom(x.target.value)} /></label>
              <label>To<input className="hcal-input" type="time" value={to} onChange={(x) => setTo(x.target.value)} /></label>
            </>
          )}
        </div>
        <label className="hcal-checkline"><input type="checkbox" checked={allDay} onChange={(x) => { setAllDay(x.target.checked); if (!x.target.checked) setLastDay(day); }} /> All day</label>
        <label>Calendar
          <select className="hcal-input" value={calendarId} onChange={(x) => setCalendarId(x.target.value)}>
            {own.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <p className="hcal-muted hcal-fine">{copyName ? <><Repeat size={11} /> Also copied to {copyName}.</> : 'Kept in Hollo only.'}</p>
        <label>Location
          <input className="hcal-input" placeholder="Where (optional)" value={location} dir="auto" onChange={(x) => setLocation(x.target.value)} />
        </label>
        <label>Notes
          <textarea className="hcal-input" rows={3} placeholder="Notes (optional)" value={notes} dir="auto" onChange={(x) => setNotes(x.target.value)} />
        </label>
        {err && <p className="hcal-note">{err}</p>}
        <div className="hcal-form__actions">
          {event && <button type="button" className="hcal-btn hcal-btn--danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14} /> Delete</button>}
          <span />
          <button type="button" className="hcal-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="hcal-btn hcal-btn--accent" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? <Loader2 size={14} className="animate-spin" /> : null}{event ? 'Save' : 'Add'}</button>
        </div>
      </div>
    </Sheet>
  );
};

const EntryDialog: React.FC<{ entry: CalendarEntry; cal?: CalendarDef; onClose: () => void }> = ({ entry, cal, onClose }) => (
  <Sheet title={entry.title} onClose={onClose}>
    <div className="hcal-entry">
      {cal && (
        <span className="hcal-cal-badge" style={{ ['--c' as string]: cal.color }}>
          <i aria-hidden="true" />
          {cal.name}
        </span>
      )}
      <div className="hcal-entry__meta">
        <div className="hcal-entry__row">
          <CalendarIcon size={15} />
          <span>{dateOf(entry.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{entry.endDate ? ` – ${dateOf(entry.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''}</span>
        </div>
        <div className="hcal-entry__row">
          <Clock size={15} />
          <span>{entry.allDay ? 'All day' : `${entry.time}${entry.endTime ? ` – ${entry.endTime}` : ''}`}</span>
        </div>
        {entry.who && (
          <div className="hcal-entry__row">
            <Users size={15} />
            <span dir="auto">{entry.who}</span>
          </div>
        )}
        {entry.location && (
          <div className="hcal-entry__row">
            <MapPin size={15} />
            <span dir="auto">{entry.location}</span>
          </div>
        )}
      </div>
      <p className="hcal-muted hcal-fine">
        From {cal?.name || 'another calendar'}{entry.alsoIn?.length ? ` (also in ${entry.alsoIn.join(', ')})` : ''}. {cal?.kind === 'app' ? 'Change it in the app.' : 'Change it there, or ask in chat.'}
      </p>
      <div className="hcal-form__actions">
        <span />
        <button type="button" className="hcal-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  </Sheet>
);

const HolidayDialog: React.FC<{ h: Holiday; he: boolean; onClose: () => void; onHide: () => void }> = ({ h, he, onClose, onHide }) => {
  const t = TRADITIONS.find((x) => x.id === h.tradition);
  const last = addDays(h.date, h.days - 1);
  const fmt = (iso: string) => dateOf(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Sheet title={he ? h.name.he : h.name.en} onClose={onClose}>
      <div className="hcal-holiday">
        <HolidayIcon icon={h.icon} hue={h.hue} size="xl" />
        <div>
          <h4 dir={rtl(he ? h.name.he : '')}>{he ? h.name.he : h.name.en}</h4>
          <p className="hcal-muted" dir={he ? undefined : 'rtl'}>{he ? h.name.en : h.name.he}</p>
          <p>{h.days > 1 ? `${fmt(h.date)} – ${fmt(last)} (${h.days} days)` : fmt(h.date)}</p>
          {h.eve && <p className="hcal-muted hcal-fine">Begins the evening before.</p>}
          {h.expected && <p className="hcal-muted hcal-fine">Expected date: it depends on the moon and can move by a day.</p>}
          <p className="hcal-muted hcal-fine">{t ? (he ? t.name.he : t.name.en) : ''} · worked out on this computer</p>
        </div>
      </div>
      <div className="hcal-form__actions"><span /><button type="button" className="hcal-btn" onClick={onHide}>Hide {t ? (he ? t.name.he : t.name.en) : 'these'} holidays</button></div>
    </Sheet>
  );
};

const COUNTRIES = [['', 'Not set'], ['IL', 'Israel'], ['US', 'United States'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['AU', 'Australia'], ['DE', 'Germany'], ['FR', 'France'], ['RU', 'Russia'], ['UA', 'Ukraine'], ['IN', 'India']];

export const HolidayChooser: React.FC<{ prefs: HolidayPrefs; he: boolean; onChange: (p: HolidayPrefs) => void }> = ({ prefs, he, onChange }) => {
  const set = (id: TraditionId, patch: Partial<NonNullable<HolidayPrefs['traditions'][TraditionId]>>) =>
    onChange({ ...prefs, traditions: { ...prefs.traditions, [id]: { on: false, ...prefs.traditions[id], ...patch } } });
  return (
    <div className="hcal-pick">
      {TRADITIONS.map((t) => {
        const p = prefs.traditions[t.id];
        return (
          <div key={t.id} className="hcal-pick__row" data-on={p?.on ? '' : undefined}>
            <button type="button" className="hcal-pick__main" aria-pressed={Boolean(p?.on)} onClick={() => set(t.id, { on: !p?.on })}>
              <HolidayIcon icon={t.icon} hue={t.hue} size="m" />
              <span><b>{he ? t.name.he : t.name.en}</b><small dir={he ? 'rtl' : undefined}>{he ? t.examples.he : t.examples.en}</small></span>
              <span className="hcal-tick" />
            </button>
            {p?.on && (
              <div className="hcal-pick__opts">
                {t.variants && (
                  <select className="hcal-input" value={p.variant || t.variants[0].id} onChange={(x) => set(t.id, { variant: x.target.value })}>
                    {t.variants.map((v) => <option key={v.id} value={v.id}>{he ? v.he : v.en}</option>)}
                  </select>
                )}
                <select className="hcal-input" value={p.level || 'main'} onChange={(x) => set(t.id, { level: x.target.value === 'all' ? 'all' : undefined })}>
                  <option value="main">{he ? 'ימים עיקריים' : 'Main days'}</option>
                  <option value="all">{he ? 'כל יום מיוחד' : 'Every day of note'}</option>
                </select>
              </div>
            )}
          </div>
        );
      })}
      <label className="hcal-pick__country">{he ? 'מדינה, לימים כמו יום האם' : 'Country, for days like Mother’s Day'}
        <select className="hcal-input" value={prefs.country || ''} onChange={(x) => onChange({ ...prefs, country: x.target.value || undefined })}>
          {COUNTRIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
  );
};

const HolidaysDialog: React.FC<{ prefs: HolidayPrefs; notes?: CalendarState['holidayNotes']; he: boolean; onClose: () => void; onSave: (p: HolidayPrefs, n: NonNullable<CalendarState['holidayNotes']>) => void }> = ({ prefs, notes, he, onClose, onSave }) => {
  const [p, setP] = useState(prefs);
  const [n, setN] = useState({ dayBefore: notes?.dayBefore !== false, onDay: notes?.onDay !== false });
  return (
    <Sheet title="Holidays you follow" onClose={onClose} wide>
      <p className="hcal-muted">Worked out on this computer, in English and Hebrew. Pick as many as you like.</p>
      <HolidayChooser prefs={p} he={he} onChange={setP} />
      <div className="hcal-notes">
        <b>A note in chat</b>
        <label className="hcal-checkline"><input type="checkbox" checked={n.dayBefore} onChange={(x) => setN({ ...n, dayBefore: x.target.checked })} /> The day before</label>
        <label className="hcal-checkline"><input type="checkbox" checked={n.onDay} onChange={(x) => setN({ ...n, onDay: x.target.checked })} /> On the day</label>
      </div>
      <p className="hcal-muted hcal-fine">Dates: Hebrew, Islamic (Umm al-Qura) and Persian calendars from the system; moon and sun from astronomy-engine (MIT). Checked against Hebcal (CC BY 4.0).</p>
      <div className="hcal-form__actions"><span /><button type="button" className="hcal-btn" onClick={onClose}>Cancel</button><button type="button" className="hcal-btn hcal-btn--accent" onClick={() => onSave(p, n)}>Save</button></div>
    </Sheet>
  );
};

const COLORS = ['#e2582a', '#7a4ae0', '#2f8a5b', '#c8102e', '#b5762a', '#d0637a', '#3f6fc4', '#1f8a80'];

const CalendarDialog: React.FC<{ cal: CalendarState; def?: CalendarDef; writable: string[]; onClose: () => void; onSave: (patch: CalendarSettingsPatch) => void }> = ({ cal, def, writable, onClose, onSave }) => {
  const [name, setName] = useState(def?.name || '');
  const [color, setColor] = useState(def?.color || COLORS[(cal.calendars.length + 1) % COLORS.length]);
  const [copyTo, setCopyTo] = useState(def?.copyTo || '');
  const accounts = cal.calendars.filter((c) => c.kind === 'account' && writable.includes(c.id));
  const save = () => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    if (def) onSave({ calendars: cal.calendars.map((c) => (c.id === def.id ? { ...c, name: clean, color, ...(copyTo ? { copyTo } : { copyTo: undefined }) } : c)) });
    else onSave({ calendars: [...cal.calendars, { id: `cal-${Date.now().toString(36)}`, name: clean, color, kind: 'hollo', shown: true, ...(copyTo ? { copyTo } : {}) }] });
  };
  return (
    <Sheet title={def ? def.name : 'Add a calendar'} onClose={onClose}>
      <div className="hcal-form">
        {def?.owner && <p className="hcal-muted">An app keeps this calendar up to date. You choose its colour, whether it shows, and where it is copied.</p>}
        {!def && <p className="hcal-muted">A calendar of your own in Hollo, like Work or Family. To read an account (Google, Microsoft 365, this computer’s calendar), connect it in Connections; it shows here on its own.</p>}
        <input className="hcal-input" data-autofocus="" placeholder="Name" value={name} dir={rtl(name)} disabled={Boolean(def?.owner)} onChange={(x) => setName(x.target.value)} />
        <div className="hcal-colors">{COLORS.map((c) => <button key={c} type="button" aria-pressed={c === color} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}</div>
        <label>Sync new events to
          <select className="hcal-input" value={copyTo} onChange={(x) => setCopyTo(x.target.value)}>
            <option value="">Hollo only (don’t copy)</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <p className="hcal-muted hcal-fine">{accounts.length ? 'When you add, edit or delete an event in this Hollo calendar, Hollo mirrors that change to the selected account too.' : 'Connect Google (with sign-in), Microsoft 365 or this computer’s calendar in Connections to mirror events there.'}</p>
        <div className="hcal-form__actions">
          {def && def.id !== MINE && <button type="button" className="hcal-btn hcal-btn--danger" onClick={() => onSave({ removeCalendar: def.id })}><Trash2 size={14} /> Delete calendar</button>}
          <span />
          <button type="button" className="hcal-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="hcal-btn hcal-btn--accent" disabled={!name.trim()} onClick={save}>{def ? 'Save' : 'Add'}</button>
        </div>
      </div>
    </Sheet>
  );
};

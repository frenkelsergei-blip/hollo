import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, AudioLines, ChevronLeft, ChevronRight, Cloud, Download, GitBranch, Laptop, LayoutDashboard, ListChecks, Loader2, Search, Server, Sparkles } from 'lucide-react';
import type { UsageRange, UsageReport, UsageSlice, UsageSource, UsageTotals } from '../../../electron/engine/usageStats';
import { Page } from '../ui';
import type { ActionLogEntry } from '../../types/hollo';
import { useI18n } from '../../i18n';
import '../../styles/usage.css';

// ---------- numbers ----------

export const fmtTokens = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(Math.round(n));
export const fmtUsd = (n: number) => (n <= 0 ? '$0' : n < 0.01 ? '<$0.01' : n < 100 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString()}`);
const fmtMs = (ms: number) => (!ms ? '–' : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);
const pct = (x: number) => (x > 0 && x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);
const fmtCount = (n: number) => n.toLocaleString();
/** Tokens, or for speech engines the minutes heard / characters spoken */
const amountOf = (r: UsageSlice) =>
  r.tokens > 0 ? `${fmtTokens(r.tokens)} tokens` : r.audioSec > 0 ? `${Math.max(1, Math.round(r.audioSec / 60))} min heard` : r.chars > 0 ? `${fmtTokens(r.chars)} characters` : '';

const RANGES: Array<{ id: UsageRange; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

type UsageTab = 'overview' | 'sources' | 'features' | 'routing' | 'actions';
const TABS: Array<{ id: UsageTab; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'sources', label: 'Sources', icon: Server },
  { id: 'features', label: 'Features', icon: Sparkles },
  { id: 'routing', label: 'Routing', icon: GitBranch },
  { id: 'actions', label: 'Actions', icon: ListChecks },
];

/** What Hollo did in this period that changed something: sent, added, moved, deleted */
const ActionsTab: React.FC<{ report: UsageReport }> = ({ report }) => {
  const [rows, setRows] = useState<ActionLogEntry[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'ok' | 'failed'>('all');
  const [page, setPage] = useState(1);
  useEffect(() => {
    setRows(null);
    setPage(1);
    void window.hollo?.actionLog?.({ from: report.start, to: report.end }).then((r) => setRows(Array.isArray(r) ? r : [])).catch(() => setRows([]));
  }, [report.start, report.end]);
  useEffect(() => { setPage(1); }, [q, status]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter((r) => {
      if (status === 'ok' && !r.ok) return false;
      if (status === 'failed' && r.ok) return false;
      if (needle && !`${r.summary || ''} ${r.connector} ${r.action}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, status]);

  if (!rows) return <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Reading…</p>;
  if (!rows.length) return <div className="usg-empty"><p className="usg-muted">Nothing changed by Hollo in this period. Messages it sends, events and reminders it adds, and things it deletes show here.</p></div>;

  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const days = new Map<string, ActionLogEntry[]>();
  for (const r of pageRows) {
    const key = new Date(r.at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(key, [...(days.get(key) || []), r]);
  }
  return (
    <section className="usg-card">
      <div className="usg-card__head">
        <h3>What Hollo did</h3>
        <span className="usg-muted">{filtered.length}{filtered.length !== rows.length ? ` of ${rows.length}` : ''} action{filtered.length === 1 ? '' : 's'}</span>
      </div>
      <div className="usg-acts__bar">
        <label className="usg-acts__search">
          <Search size={14} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter actions…" aria-label="Filter actions" dir="auto" />
        </label>
        <div className="usg-seg" role="group" aria-label="Action status">
          {([['all', 'All'], ['ok', 'Done'], ['failed', 'Failed']] as const).map(([id, label]) => (
            <button key={id} type="button" data-on={status === id ? '' : undefined} onClick={() => setStatus(id)}>{label}</button>
          ))}
        </div>
      </div>
      {pageRows.length === 0 ? (
        <p className="usg-muted" style={{ padding: '12px 0' }}>No actions match that filter.</p>
      ) : (
        [...days.entries()].map(([day, list]) => (
          <div key={day} className="usg-acts">
            <h4 className="usg-acts__day">{day}</h4>
            <ul>
              {list.map((r) => (
                <li key={r.id} className="usg-acts__row" data-failed={r.ok ? undefined : ''}>
                  <time>{new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                  <span className="usg-acts__what" dir="auto">{r.summary || `${r.connector} · ${r.action}`}</span>
                  {!r.ok && <span className="usg-acts__tag">failed</span>}
                  {r.ok && r.permission === 'destructive' && <span className="usg-acts__tag usg-acts__tag--del">deleted</span>}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {totalPages > 1 && (
        <div className="usg-pager" role="navigation" aria-label="Actions pages">
          <span className="usg-muted">Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
          <span className="usg-pager__btns">
            <button type="button" className="usg-btn usg-btn--ghost" disabled={safePage <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}><ChevronLeft size={14} /> Prev</button>
            <span className="usg-pager__num">{safePage} / {totalPages}</span>
            <button type="button" className="usg-btn usg-btn--ghost" disabled={safePage >= totalPages} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Next <ChevronRight size={14} /></button>
          </span>
        </div>
      )}
    </section>
  );
};

const costOf = (x: { costUsd: number; planApiUsd: number }) => (x.costUsd > 0 ? fmtUsd(x.costUsd) : x.planApiUsd > 0 ? 'your plan' : 'free');

const STEP_LABELS = {
  main: 'First choice answered',
  retry: 'Searched the web, then answered',
  escalation: 'Weak answer, asked a stronger model',
  fallback: 'Model failed, the next one took over',
} as const;

/** Sunday or Monday, from the computer's own settings */
function weekStartOf(): number {
  try {
    const loc = new Intl.Locale(navigator.language) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    const first = loc.getWeekInfo?.().firstDay ?? loc.weekInfo?.firstDay;
    return first ? first % 7 : 0;
  } catch {
    return 0;
  }
}

function Delta({ now, before, invert }: { now: number; before: number; invert?: boolean }) {
  if (!before || !now) return null;
  const change = (now - before) / before;
  if (Math.abs(change) < 0.03) return <span className="usg-delta">same as before</span>;
  const up = change > 0;
  const tone = up !== Boolean(invert) ? 'up' : 'down';
  return (
    <span className="usg-delta" data-tone={tone}>
      {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      {Math.round(Math.abs(change) * 100)}%
    </span>
  );
}

// ---------- pieces ----------

function Tiles({ t, prev, refModel, rangeWord }: { t: UsageTotals; prev: UsageTotals; refModel: string; rangeWord: string }) {
  const tokens = t.tokensIn + t.tokensOut;
  const localShare = t.calls ? t.localCalls / t.calls : 0;
  return (
    <div className="usg-tiles">
      <div className="usg-tile">
        <span className="usg-kicker">Calls</span>
        <strong>{fmtCount(t.calls)}</strong>
        <span className="usg-tile__sub"><Delta now={t.calls} before={prev.calls} /> {t.errors ? `${t.errors} failed` : `vs. last ${rangeWord}`}</span>
      </div>
      <div className="usg-tile">
        <span className="usg-kicker">Tokens</span>
        <strong>{fmtTokens(tokens)}</strong>
        <span className="usg-tile__sub">{fmtTokens(t.tokensIn)} in · {fmtTokens(t.tokensOut)} out</span>
      </div>
      <div className="usg-tile">
        <span className="usg-kicker">Spent</span>
        <strong>{fmtUsd(t.costUsd)}</strong>
        <span className="usg-tile__sub">
          {t.planApiUsd > 0 ? <>+ {fmtUsd(t.planApiUsd)} covered by your plans</> : <><Delta now={t.costUsd} before={prev.costUsd} invert /> pay-per-use APIs</>}
        </span>
      </div>
      <div className="usg-tile usg-tile--local">
        <span className="usg-kicker">On this computer</span>
        <strong>{pct(localShare)}</strong>
        <span className="usg-tile__sub">{t.localSavedUsd >= 0.01 ? `saved ≈ ${fmtUsd(t.localSavedUsd)} vs. ${refModel}` : `${fmtCount(t.localCalls)} calls, free and private`}</span>
      </div>
    </div>
  );
}

function TokenChart({ report }: { report: UsageReport }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...report.buckets.map((b) => b.localTokens + b.cloudTokens));
  // a round top for the scale: 1, 2 or 5 × 10^n
  const pow = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= max) || max;
  const every = report.buckets.length > 24 ? 5 : report.buckets.length > 12 ? 3 : 1;
  const h = hover !== null && report.buckets[hover]?.calls ? report.buckets[hover] : null;
  return (
    <section className="usg-card">
      <div className="usg-card__head">
        <h3>Tokens over time</h3>
        <div className="usg-legend" aria-hidden>
          <span><i data-k="local" />This computer</span>
          <span><i data-k="cloud" />Cloud</span>
        </div>
      </div>
      <div className="usg-chart" onMouseLeave={() => setHover(null)}>
        <div className="usg-chart__grid" aria-hidden>
          <span data-v={fmtTokens(top)} />
          <span data-v={fmtTokens(top / 2)} />
          <span data-v="0" />
        </div>
        <div className="usg-chart__bars" role="img" aria-label={`Tokens per ${report.range === 'day' ? 'hour' : 'day'}: ${fmtTokens(report.totals.tokensIn + report.totals.tokensOut)} in all`}>
          {report.buckets.map((b, i) => {
            const local = (b.localTokens / top) * 100;
            const cloud = (b.cloudTokens / top) * 100;
            return (
              <div key={b.start} className="usg-chart__col" data-on={hover === i ? '' : undefined} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
                <div className="usg-chart__stack">
                  {cloud > 0 && <span data-k="cloud" style={{ height: `${cloud}%` }} />}
                  {local > 0 && <span data-k="local" style={{ height: `${local}%` }} />}
                </div>
                <em>{i % every === 0 ? b.label : ''}</em>
              </div>
            );
          })}
        </div>
        {h && hover !== null && (
          <div className="usg-tip" style={{ left: `${((hover + 0.5) / report.buckets.length) * 100}%` }} data-edge={hover > report.buckets.length * 0.7 ? 'end' : hover < report.buckets.length * 0.3 ? 'start' : undefined}>
            <b>{report.range === 'day' ? `${h.label}:00` : new Date(h.start).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            <span><i data-k="local" />This computer <strong>{fmtTokens(h.localTokens)}</strong></span>
            <span><i data-k="cloud" />Cloud <strong>{fmtTokens(h.cloudTokens)}</strong></span>
            <span className="usg-tip__foot">{h.calls} call{h.calls === 1 ? '' : 's'}{h.costUsd > 0 ? ` · ${fmtUsd(h.costUsd)}` : ''}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function ShareRows({ rows, kind, limit = 7, compact }: { rows: UsageSlice[]; kind: 'model' | 'feature'; limit?: number; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  const maxShare = Math.max(...rows.map((r) => r.share), 0.0001);
  return (
    <>
      <ol className="usg-rows">
        {shown.map((r) => (
          <li key={r.key} className="usg-row">
            <div className="usg-row__top">
              {kind === 'model' && (r.local ? <Laptop size={14} className="usg-ico" data-k="local" aria-label="On this computer" /> : <Cloud size={14} className="usg-ico" data-k="cloud" aria-label="Cloud" />)}
              <span className="usg-row__name">{r.label}</span>
              {r.sub && r.sub !== r.label && <span className="usg-row__sub">{kind === 'feature' ? `mostly ${r.sub}` : r.sub}</span>}
              <span className="usg-row__pct">{pct(r.share)}</span>
            </div>
            <div className="usg-bar" aria-hidden><span data-k={kind === 'model' ? (r.local ? 'local' : 'cloud') : 'accent'} style={{ width: `${(r.share / maxShare) * 100}%` }} /></div>
            <div className="usg-row__nums">
              <span>{fmtCount(r.calls)} calls</span>
              {kind === 'feature' && !compact && <span>{pct(r.localShare)} on this computer</span>}
              <span>{amountOf(r)}</span>
              {kind === 'model' && <span>{fmtMs(r.avgLatencyMs)} avg</span>}
              <span>{r.costUsd > 0 ? fmtUsd(r.costUsd) : r.planApiUsd > 0 ? `plan (≈ ${fmtUsd(r.planApiUsd)})` : 'free'}</span>
              {r.errors > 0 && <span data-tone="warn">{r.errors} failed</span>}
            </div>
          </li>
        ))}
      </ol>
      {rows.length > limit && !compact && (
        <button type="button" className="usg-more" onClick={() => setAll((x) => !x)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>
      )}
    </>
  );
}

function RoutesCard({ report }: { report: UsageReport }) {
  return (
    <section className="usg-card">
      <div className="usg-card__head"><h3>Most common routes</h3><span className="usg-muted">feature → model</span></div>
      <ol className="usg-routes">
        {report.routes.map((r) => (
          <li key={`${r.feature}|${r.modelLabel}`}>
            <span className="usg-route__f">{r.featureLabel}</span>
            <span className="usg-route__arrow" aria-hidden>→</span>
            <span className="usg-route__m">{r.local ? <Laptop size={13} className="usg-ico" data-k="local" /> : <Cloud size={13} className="usg-ico" data-k="cloud" />}{r.modelLabel}</span>
            <span className="usg-route__pct">{pct(r.share)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RoutingTab({ report }: { report: UsageReport }) {
  const steps = report.steps;
  const total = Object.values(steps).reduce((a, b) => a + b, 0) || 1;
  // answer time of the models that think (voice engines have their own card under Sources)
  const voice = new Set(report.sources.filter((x) => x.group === 'voice').flatMap((x) => x.models.map((m) => m.label)));
  const timed = report.models.filter((m) => m.avgLatencyMs > 0 && !voice.has(m.label)).sort((a, b) => a.avgLatencyMs - b.avgLatencyMs);
  const slowest = Math.max(1, ...timed.map((m) => m.avgLatencyMs));
  const failing = report.models.filter((m) => m.errors > 0).sort((a, b) => b.errors - a.errors);
  return (
    <div className="usg-two usg-two--wide">
      <section className="usg-card">
        <div className="usg-card__head"><h3>How the router decided</h3></div>
        <div className="usg-steps usg-steps--first">
          {(Object.keys(STEP_LABELS) as Array<keyof typeof STEP_LABELS>).map((k) => (
            <div key={k} className="usg-step">
              <span>{STEP_LABELS[k]}</span>
              <b>{fmtCount(steps[k])}</b>
              <em>{pct(steps[k] / total)}</em>
            </div>
          ))}
        </div>
        {report.categories.length > 0 && (
          <>
            <span className="usg-kicker usg-kicker--gap">Kinds of requests</span>
            <ol className="usg-rows">
              {report.categories.map((c) => (
                <li key={c.key} className="usg-row">
                  <div className="usg-row__top"><span className="usg-row__name usg-cap">{c.key}</span><span className="usg-row__pct">{pct(c.share)}</span></div>
                  <div className="usg-bar" aria-hidden><span data-k="accent" style={{ width: `${c.share * 100}%` }} /></div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
      <section className="usg-card">
        <div className="usg-card__head"><h3>Answer time</h3><span className="usg-muted">average per model</span></div>
        <ol className="usg-rows">
          {timed.map((m) => (
            <li key={m.key} className="usg-row">
              <div className="usg-row__top">
                {m.local ? <Laptop size={14} className="usg-ico" data-k="local" /> : <Cloud size={14} className="usg-ico" data-k="cloud" />}
                <span className="usg-row__name">{m.label}</span>
                <span className="usg-row__pct">{fmtMs(m.avgLatencyMs)}</span>
              </div>
              <div className="usg-bar" aria-hidden><span data-k={m.local ? 'local' : 'cloud'} style={{ width: `${(m.avgLatencyMs / slowest) * 100}%` }} /></div>
            </li>
          ))}
        </ol>
        <span className="usg-kicker usg-kicker--gap">Failed calls</span>
        {failing.length ? (
          <ol className="usg-routes">
            {failing.map((m) => (
              <li key={m.key}><span className="usg-route__m">{m.label}</span><span className="usg-route__pct">{m.errors} of {m.calls}</span></li>
            ))}
          </ol>
        ) : <p className="usg-muted">None in this period.</p>}
      </section>
    </div>
  );
}

const GROUPS: Array<{ id: UsageSource['group']; title: string; note: string; icon: React.ElementType }> = [
  { id: 'local', title: 'On this computer', note: 'Free and private', icon: Laptop },
  { id: 'cloud', title: 'Cloud', note: 'By key, or through your plan', icon: Cloud },
  { id: 'voice', title: 'Voice', note: 'Listening and speaking', icon: AudioLines },
];

function SourceCard({ src }: { src: UsageSource }) {
  const used = src.calls > 0;
  const amount = src.tokens > 0 ? `${fmtTokens(src.tokens)} tokens` : src.audioSec > 0 ? `${Math.max(1, Math.round(src.audioSec / 60))} min heard` : src.chars > 0 ? `${fmtTokens(src.chars)} chars` : '–';
  return (
    <article className="usg-src" data-k={src.group === 'local' ? 'local' : src.group === 'cloud' ? 'cloud' : 'accent'} data-idle={used ? undefined : ''}>
      <div className="usg-src__top">
        <span className="usg-src__badge" aria-hidden>{src.label.slice(0, 1)}</span>
        <div className="usg-src__who">
          <h4>{src.label}</h4>
          <span>{used ? `${pct(src.share)} of all calls` : 'Connected · not used in this period'}</span>
        </div>
        <span className="usg-src__cost">{used ? costOf(src) : ''}</span>
      </div>
      {used && (
        <>
          <div className="usg-src__stats">
            <div><b>{fmtCount(src.calls)}</b><span>calls</span></div>
            <div><b>{amount.split(' ')[0]}</b><span>{amount.split(' ').slice(1).join(' ')}</span></div>
            <div><b>{fmtMs(src.avgLatencyMs)}</b><span>average</span></div>
            <div><b>{src.errors || 0}</b><span>failed</span></div>
          </div>
          {!(src.models.length === 1 && src.group === 'voice') && <ol className="usg-src__models">
            {src.models.slice(0, 5).map((m) => (
              <li key={m.key}>
                <span className="usg-row__name">{m.label}</span>
                <span className="usg-bar"><span data-k={src.group === 'local' ? 'local' : src.group === 'cloud' ? 'cloud' : 'accent'} style={{ width: `${(m.calls / src.calls) * 100}%` }} /></span>
                <em>{fmtCount(m.calls)}</em>
              </li>
            ))}
            {src.models.length > 5 && <li className="usg-muted">+{src.models.length - 5} more</li>}
          </ol>}
          {src.viaPlan && src.planApiUsd > 0 && <p className="usg-src__note">Paid by your plan. On the API this would have been ≈ {fmtUsd(src.planApiUsd)}.</p>}
        </>
      )}
    </article>
  );
}

function Sources({ report }: { report: UsageReport }) {
  const groups = GROUPS.map((g) => ({ ...g, list: report.sources.filter((x) => x.group === g.id) })).filter((g) => g.list.length);
  if (!groups.length) return <div className="usg-empty"><p className="usg-muted">No models are set up yet. Add one in Settings → AI models.</p></div>;
  return (
    <>
      {groups.map(({ id, title, note, icon: Icon, list }) => {
        const calls = list.reduce((a, x) => a + x.calls, 0);
        return (
          <section key={id} className="usg-group">
            <div className="usg-group__head">
              <Icon size={16} className="usg-ico" data-k={id === 'local' ? 'local' : id === 'cloud' ? 'cloud' : 'accent'} />
              <h3>{title}</h3>
              <span className="usg-muted">{note}{calls ? ` · ${pct(calls / (report.totals.calls || 1))} of calls` : ''}</span>
            </div>
            <div className="usg-src-grid">{list.map((src) => <SourceCard key={`${src.group}|${src.provider}`} src={src} />)}</div>
          </section>
        );
      })}
    </>
  );
}

// ---------- the screen ----------

export const UsageView: React.FC = () => {
  const [range, setRange] = useState<UsageRange>(() => {
    const asked = new URLSearchParams(location.search).get('usage');
    return asked === 'day' || asked === 'month' ? asked : 'week';
  });
  const [offset, setOffset] = useState(0);
  const [report, setReport] = useState<UsageReport | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [tab, setTab] = useState<UsageTab>(() => {
    const asked = new URLSearchParams(location.search).get('usagetab') as UsageTab | null;
    return asked && TABS.some((x) => x.id === asked) ? asked : 'overview';
  });
  const weekStart = useMemo(weekStartOf, []);

  const load = useCallback(async () => {
    if (!window.hollo?.usageReport) return setError('Usage needs the Hollo app.');
    try {
      setReport(await window.hollo.usageReport({ range, offset, weekStart, locale: navigator.language }));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [range, offset, weekStart]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  // A download, so it works the same on the computer and on the phone
  const exportCsv = async () => {
    setExporting(true);
    try {
      const csv = await window.hollo?.usageCsv();
      if (!csv) return;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `hollo-usage-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const { t: tr } = useI18n();
  const rangeWord = range === 'day' ? 'day' : range === 'week' ? 'week' : 'month';
  const t = report?.totals;
  const speech = t && (t.audioSec > 0 || t.chars > 0);

  return (
    <Page wide>
    <div className="usg">
      <header className="usg-head">
        <div>
          <span className="usg-kicker">{tr('Your models')}</span>
          <h2>{tr('Usage')}</h2>
          <p className="usg-muted">{tr('Every model Hollo used: on this computer and in the cloud, what it was for, and what it cost.')}</p>
        </div>
        <button type="button" className="usg-btn usg-btn--ghost" disabled={exporting || !report || report.empty}
          onClick={() => void exportCsv()}>
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {tr('Export CSV')}
        </button>
      </header>

      <div className="usg-bar-row">
        <div className="usg-seg" role="tablist" aria-label="Report">
          {RANGES.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={range === r.id} data-on={range === r.id ? '' : undefined} onClick={() => { setRange(r.id); setOffset(0); }}>{r.label}</button>
          ))}
        </div>
        <div className="usg-period">
          <button type="button" aria-label={`Previous ${rangeWord}`} onClick={() => setOffset((o) => o + 1)}><ChevronLeft size={16} /></button>
          <span>{report?.label ?? ' '}</span>
          <button type="button" aria-label={`Next ${rangeWord}`} disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))}><ChevronRight size={16} /></button>
        </div>
      </div>

      {error && <p className="usg-note">{error}</p>}
      {!report && !error && <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Reading the log…</p>}

      {report && report.empty && (
        <div className="usg-empty">
          <p className="usg-empty__say">Nothing yet.</p>
          <p className="usg-muted">From now on, every time Hollo asks a model something it notes which one, for what, the tokens, the time and the cost. Only here, on this computer.</p>
        </div>
      )}

      {report && !report.empty && t && (
        <>
          <div className="usg-tabs" role="tablist" aria-label="Usage">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? '' : undefined} onClick={() => setTab(id)}>
                <Icon size={15} />{label}
              </button>
            ))}
          </div>

          {tab === 'actions' ? (
            <ActionsTab report={report} />
          ) : t.calls === 0 && tab !== 'sources' ? (
            <div className="usg-empty"><p className="usg-muted">No model calls {report.label === 'Today' || report.label.startsWith('This') ? 'yet' : 'in this period'}.</p></div>
          ) : tab === 'overview' ? (
            <>
              <Tiles t={t} prev={report.previous} refModel={report.referenceModel} rangeWord={rangeWord} />
              <TokenChart report={report} />
              <div className="usg-two">
                <section className="usg-card">
                  <div className="usg-card__head"><h3>Top models</h3><button type="button" className="usg-link" onClick={() => setTab('sources')}>All sources →</button></div>
                  <ShareRows rows={report.models} kind="model" limit={4} compact />
                </section>
                <section className="usg-card">
                  <div className="usg-card__head"><h3>Top uses</h3><button type="button" className="usg-link" onClick={() => setTab('features')}>All features →</button></div>
                  <ShareRows rows={report.features} kind="feature" limit={4} compact />
                </section>
              </div>
            </>
          ) : tab === 'sources' ? (
            <Sources report={report} />
          ) : tab === 'features' ? (
            <div className="usg-two usg-two--wide">
              <section className="usg-card">
                <div className="usg-card__head"><h3>What uses your models</h3><span className="usg-muted">share of calls</span></div>
                <ShareRows rows={report.features} kind="feature" limit={20} />
              </section>
              <RoutesCard report={report} />
            </div>
          ) : (
            <RoutingTab report={report} />
          )}
          <p className="usg-foot">Kept only on this computer, never sent anywhere. Costs use list prices: local and free models count as $0, and Claude Code, Codex and Gemini CLI runs are paid by your plan (shown as what the API would have cost). Some token counts are estimated from the text when a model doesn’t report them.</p>
        </>
      )}
    </div>
    </Page>
  );
};

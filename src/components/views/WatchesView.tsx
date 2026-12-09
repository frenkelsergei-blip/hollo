import React, { useState } from 'react';
import { Bell, ChevronDown, ChevronUp, Loader2, Pause, Play, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import type { HolloAppState, Watch } from '../../types/hollo';
import { Button, EmptyState, GroupLabel, Page, PageHeader, StatusBadge, TextArea, inputClass } from '../ui';

const rtl = (s?: string) => (s && /^[^A-Za-z֐-׿]*[֐-׿]/.test(s) ? 'rtl' : 'auto');

function ago(t?: number): string {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function inTime(t: number): string {
  const m = Math.round((t - Date.now()) / 60000);
  if (m <= 1) return 'any minute';
  if (m < 60) return `in ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `in ${h} h` : `in ${Math.round(h / 24)} days`;
}

const EVERY: Array<{ label: string; minutes: number }> = [
  { label: 'Every 30 min', minutes: 30 },
  { label: 'Every hour', minutes: 60 },
  { label: 'Every 3 hours', minutes: 180 },
  { label: 'Every 6 hours', minutes: 360 },
  { label: 'Every 12 hours', minutes: 720 },
  { label: 'Daily', minutes: 1440 },
  { label: 'Weekly', minutes: 10080 },
];

const EXAMPLES = [
  'Tell me when a round trip Tel Aviv to Rome in February drops under $300',
  'תעדכן אותי כשיוצאים כרטיסים להופעה של עומר אדם בקיסריה',
  'Let me know when the Sony WH-1000XM6 is under $300 on Amazon',
];

const call = (action: string, params: Record<string, unknown>) => window.hollo?.executeConnector('watches', action, params);

const WatchCard: React.FC<{ w: Watch }> = ({ w }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const run = async (action: string, params: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      await call(action, { id: w.id, ...params });
    } finally {
      setBusy(null);
    }
  };
  const next = w.status === 'active' ? (w.lastCheckedAt || Date.now()) + w.everyMinutes * 60000 : null;
  const tone = w.status === 'active' ? (w.lastError ? 'warn' : 'ok') : w.doneReason === 'hit' ? 'info' : 'off';
  const label = w.status === 'active' ? (w.lastError ? 'Check failed' : 'Watching') : w.status === 'paused' ? 'Paused'
    : w.doneReason === 'hit' ? 'Found it' : w.doneReason === 'expired' ? 'Ended (30 days)' : 'Stopped';
  const lastAlert = w.checks.find((c) => c.alerted);

  return (
    <div className="glass-panel rounded-2xl p-4 space-y-3" data-watch={w.status}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <strong className="text-sm" dir={rtl(w.title)}>{w.title}</strong>
            <StatusBadge tone={tone}>{label}</StatusBadge>
            {w.deep && <StatusBadge tone="info"><Sparkles size={10} className="inline -mt-0.5" /> Deep research</StatusBadge>}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }} dir={rtl(w.condition)}>
            <Bell size={11} className="inline -mt-0.5 mr-1" />{w.condition}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {w.status === 'active' && (
            <Button size="sm" variant="soft" disabled={Boolean(busy)} onClick={() => void run('check_watch')}
              icon={busy === 'check_watch' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}>
              Check now
            </Button>
          )}
          {w.status === 'active'
            ? <Button size="sm" disabled={Boolean(busy)} onClick={() => void run('pause_watch')} icon={<Pause size={12} />}>Pause</Button>
            : <Button size="sm" disabled={Boolean(busy)} onClick={() => void run('resume_watch')} icon={<Play size={12} />}>{w.status === 'paused' ? 'Resume' : 'Watch again'}</Button>}
          <Button size="sm" variant="danger" disabled={Boolean(busy)} onClick={() => void run('delete_watch')} icon={<Trash2 size={12} />} aria-label="Delete" title="Delete" />
        </div>
      </div>

      {(w.lastValue || w.lastSummary || w.lastError) && (
        <div className="rounded-xl px-3 py-2 text-xs space-y-1" style={{ background: 'var(--surface-2, rgba(127,127,127,.08))' }}>
          {w.lastValue && <div dir={rtl(w.lastValue)}><strong>{lastAlert && lastAlert === w.checks[0] ? 'Found: ' : 'Now: '}</strong>{w.lastValue}</div>}
          {w.lastSummary && <div style={{ color: 'var(--text-secondary)' }} dir={rtl(w.lastSummary)}>{w.lastSummary}</div>}
          {w.lastError && <div style={{ color: 'var(--danger, #c0392b)' }}>{w.lastError}</div>}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <select
          className={`${inputClass} !w-auto !py-1`}
          value={w.everyMinutes}
          onChange={(e) => void run('update_watch', { everyMinutes: Number(e.target.value) })}
          aria-label="How often to check"
        >
          {!EVERY.some((x) => x.minutes === w.everyMinutes) && <option value={w.everyMinutes}>Every {w.everyMinutes} min</option>}
          {EVERY.map((x) => <option key={x.minutes} value={x.minutes}>{x.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={!w.untilHit} onChange={(e) => void run('update_watch', { untilHit: !e.target.checked })} />
          Keep watching after an alert
        </label>
        <span>· Checked {ago(w.lastCheckedAt)}</span>
        {next && <span>· Next {inTime(next)}</span>}
        {w.checks.length > 0 && (
          <button type="button" className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline" onClick={() => setOpen(!open)}>
            {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />} {w.checks.length} checks
          </button>
        )}
      </div>

      {open && (
        <ol className="space-y-1.5 text-xs">
          {w.checks.map((c) => (
            <li key={c.at} className="flex gap-2">
              <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {new Date(c.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="min-w-0" dir={rtl(c.summary || c.error)}>
                {c.alerted && '🔔 '}
                {c.error ? <span style={{ color: 'var(--danger, #c0392b)' }}>{c.error}</span> : <>{c.value && <strong>{c.value}. </strong>}{c.summary}</>}
                {c.sources?.slice(0, 3).map((s, i) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="ml-1 underline" title={s.title}>[{i + 1}]</a>
                ))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

/**
 * One-off watches ("tell me when…"). On its own page, or (embedded) inside Helpers, where a helper's
 * own watches already show on its card: there only the ones no helper owns are listed.
 */
export const WatchesView: React.FC<{ state: HolloAppState; embedded?: boolean }> = ({ state, embedded = false }) => {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  const watches = (state.watches || []).filter((w) => !embedded || !w.helperId);
  const live = watches.filter((w) => w.status !== 'done');
  const done = watches.filter((w) => w.status === 'done');
  const telegram = Boolean(state.connectorConfigs?.telegram?.ownerChatId || state.connectorConfigs?.telegram?.defaultChatId);

  const add = async () => {
    if (!text.trim()) return;
    setAdding(true);
    setNote('');
    try {
      const r = await call('create_watch', { request: text.trim() });
      setNote(r?.summary || '');
      if (r?.ok) setText('');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(false);
    }
  };

  const subtitle = `Things ${state.assistantName || 'Hollo'} keeps checking in the background. It stays quiet until what you asked for happens, then tells you${telegram ? ' here and on Telegram' : ' with a notification'}.`;
  const body = (
    <>
      {embedded ? (
        <div>
          <GroupLabel>Quick watches</GroupLabel>
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{subtitle} For a job that needs its own name, model and reports, make a helper.</p>
        </div>
      ) : (
        <PageHeader title="Watches" subtitle={subtitle} />
      )}

      <div className="glass-panel rounded-2xl p-4 space-y-2">
        <TextArea
          rows={2}
          value={text}
          dir="auto"
          placeholder="What should I keep an eye on? e.g. Tell me when flights to Rome in February drop under $300"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void add(); }}
        />
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {note || <>You can also just say it in the chat: “tell me when…”, “<bdi dir="rtl">תעדכן אותי כש…</bdi>”.</>}
          </span>
          <Button variant="primary" disabled={adding || !text.trim()} onClick={() => void add()}
            icon={adding ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}>
            Start watching
          </Button>
        </div>
      </div>

      {live.length === 0 ? (
        <EmptyState
          title="Nothing is being watched yet"
          hint={`For example: ${EXAMPLES.join(' · ')}`}
        />
      ) : (
        <div className="space-y-3">
          <GroupLabel>Active and paused</GroupLabel>
          {live.map((w) => <WatchCard key={w.id} w={w} />)}
        </div>
      )}

      {done.length > 0 && (
        <div className="space-y-3">
          <GroupLabel>Finished</GroupLabel>
          {done.slice(0, 20).map((w) => <WatchCard key={w.id} w={w} />)}
        </div>
      )}

      {!telegram && live.length > 0 && (
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Tip: connect your Telegram bot in Connections → Telegram to get alerts on your phone.
        </p>
      )}
    </>
  );
  // A stable wrapper either way, so typing in the box never loses its place
  return embedded ? <section className="space-y-3" aria-label="Quick watches">{body}</section> : <Page>{body}</Page>;
};

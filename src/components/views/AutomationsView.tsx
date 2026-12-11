import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  Hand,
  Home,
  Loader2,
  Moon,
  Play,
  Pencil,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AutomationRule, AutomationSettings, HolloAppState } from '../../types/hollo';
import { Page, PageHeader, Button, Field, TextInput, TextArea } from '../ui';
import { automationTimeText, MIN_LLM_INTERVAL_MINUTES, minIntervalMinutes, missedSlot, nextRun, validAutomationSchedule } from '../../../electron/engine/automationSchedule';
import { assistantNameOf } from '../../utils/assistantName';
import { repeatText, upcomingReminders, whenText } from '../../../electron/engine/reminders';

interface AutomationsViewProps {
  state: HolloAppState;
}

type Tone = 'sand' | 'rose' | 'sage' | 'lilac';

const ICON = { size: 18, strokeWidth: 1.6 } as const;

const CONNECTOR_NAMES: Record<string, string> = {
  calendar: 'Your calendar',
  web_search: 'Web search',
  weather: 'Weather',
  feeds: 'Followed media',
  sports: 'Followed sports teams',
  telegram: 'Telegram',
  email: 'Mail',
  whatsapp: 'WhatsApp',
  mac_system: 'This computer',
};

const connectorName = (id: string) =>
  CONNECTOR_NAMES[id] || id.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Pick a line icon + tint from what the rule is about (falls back to its trigger). */
function ruleLook(rule: AutomationRule): { icon: React.ReactNode; tone: Tone } {
  const text = `${rule.name} ${rule.description}`.toLowerCase();
  const hour = rule.schedule?.trim().split(/\s+/)[1];
  if (/morning|brief|sunrise|breakfast/.test(text) || (hour && /^\d+$/.test(hour) && Number(hour) < 12))
    return { icon: <Sun {...ICON} />, tone: 'sand' };
  if (/evening|night|bed|tomorrow/.test(text) || (hour && /^\d+$/.test(hour) && Number(hour) >= 18))
    return { icon: <Moon {...ICON} />, tone: 'lilac' };
  if (/remind|alert|notify|before/.test(text)) return { icon: <Bell {...ICON} />, tone: 'rose' };
  if (/qa|review|audit|check|verify/.test(text)) return { icon: <ShieldCheck {...ICON} />, tone: 'sage' };
  if (/home|family|house/.test(text)) return { icon: <Home {...ICON} />, tone: 'sage' };
  if (rule.trigger === 'manual' || !rule.schedule) return { icon: <Hand {...ICON} />, tone: 'lilac' };
  return { icon: <CalendarClock {...ICON} />, tone: 'sage' };
}

function triggerText(rule: AutomationRule): string {
  if (rule.schedule) return automationTimeText(rule.schedule);
  // Event triggers were never implemented: such a rule only runs when you start it
  return 'Runs when you start it';
}

/** "today 21:00" / "tomorrow 08:00" / "Fri 09:00" / "12 Dec 09:00" */
function formatNext(ts: number): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = (offset: number) => {
    const x = new Date();
    x.setDate(x.getDate() + offset);
    return x.toDateString();
  };
  if (d.toDateString() === day(0)) return `today ${time}`;
  if (d.toDateString() === day(1)) return `tomorrow ${time}`;
  if (ts - Date.now() < 6 * 86_400_000) return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
}

/** When a scheduled rule runs next (not before its start date), or null. */
function nextRunOf(rule: AutomationRule): number | null {
  if (!rule.enabled || rule.trigger !== 'schedule' || !rule.schedule) return null;
  const from = new Date(Math.max(Date.now(), (rule.startsAt || 0) - 60_000));
  return nextRun(rule.schedule, from, 32);
}

/** "Today, 08:00" / "Yesterday, 21:00" / "27 Nov, 09:00" */
function formatWhen(ts: number): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
}

const firstLine = (text: string) => {
  const line =
    text
      .split('\n')
      .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
      .find(Boolean) || '';
  return line.length > 90 ? `${line.slice(0, 88)}…` : line;
};

const PRESETS: Array<{ label: string; cron: string }> = [
  { label: 'Every day at 07:30', cron: '30 7 * * *' },
  { label: 'Every day at 08:00', cron: '0 8 * * *' },
  { label: 'Every day at 09:00', cron: '0 9 * * *' },
  // The Israeli work week
  { label: 'Sunday–Thursday at 08:00', cron: '0 8 * * 0-4' },
  { label: 'Monday–Friday at 08:00', cron: '0 8 * * 1-5' },
  { label: 'Every Friday at 09:00', cron: '0 9 * * 5' },
  { label: 'Every evening at 21:00', cron: '0 21 * * *' },
  { label: 'Every 15 minutes', cron: '*/15 * * * *' },
  { label: 'Every 30 minutes', cron: '*/30 * * * *' },
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Every 2 hours', cron: '0 */2 * * *' },
  { label: 'Every 6 hours', cron: '0 */6 * * *' },
  { label: 'Every 12 hours', cron: '0 */12 * * *' },
];
const MANUAL = '__manual';
const CUSTOM = '__custom';

const DATA_SOURCES = ['calendar', 'weather', 'feeds', 'sports', 'web_search'];

const IDEAS = [
  {
    name: 'Tomorrow at a glance', schedule: '0 21 * * *', connectors: ['calendar', 'weather'],
    prompt: 'Summarize tomorrow’s calendar and weather. List open tasks that need my attention, if the connection reports their status.',
  },
  {
    name: 'Weekend fixtures', schedule: '0 9 * * 5', connectors: ['sports'],
    prompt: 'Show this weekend’s upcoming matches for the teams I follow, with kickoff times. Use only the supplied fixture data.',
  },
  {
    name: 'Weekly followed-media digest', schedule: '0 9 * * 5', connectors: ['feeds'],
    prompt: 'Pick up to three recent items from the sources I follow. Prefer different creators, topics, and platforms. Include links and one line on why each is worth my time.',
  },
];

function asLocalInput(timestamp?: number): string {
  if (!timestamp) return '';
  const time = new Date(timestamp);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface RunFailure {
  at: number;
  error: string;
}

export const AutomationsView: React.FC<AutomationsViewProps> = ({ state }) => {
  const assistant = assistantNameOf(state);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [promptTemplate, setPromptTemplate] = useState('');
  const [schedule, setSchedule] = useState('0 9 * * *');
  const [when, setWhen] = useState('0 9 * * *');
  const [startsAt, setStartsAt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [xWatch, setXWatch] = useState(false);
  const [xHandle, setXHandle] = useState('');
  const [connectorIds, setConnectorIds] = useState<string[]>([]);
  const [modelId, setModelId] = useState('');
  const [helperId, setHelperId] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [editing, setEditing] = useState<AutomationRule>();
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  /** Delete takes a second click on the same button, so one stray click can't remove a rule */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, RunFailure>>({});

  const rules = state.automations;
  const reminders = upcomingReminders(state.reminders);
  const activeCount = rules.filter((r) => r.enabled).length;

  const showEditor = (rule?: AutomationRule) => {
    const timing = rule ? rule.schedule || '' : '0 9 * * *';
    setEditing(rule);
    setName(rule?.name || '');
    setDescription(rule?.description || '');
    setPromptTemplate(rule?.promptTemplate || '');
    setConnectorIds(rule?.connectorIds || []);
    setModelId(rule?.preferredModelId || '');
    setHelperId(rule?.helperId || '');
    setSchedule(timing);
    setWhen(!timing ? MANUAL : PRESETS.some((item) => item.cron === timing) ? timing : CUSTOM);
    setStartsAt(asLocalInput(rule?.startsAt));
    setEnabled(rule?.enabled ?? true);
    setXWatch(Boolean(rule?.xProfile));
    setXHandle(rule?.xProfile?.handle ? `@${rule.xProfile.handle}` : '');
    setFormError('');
    setCreating(true);
  };

  const closeCreate = () => setCreating(false);

  useEffect(() => {
    if (!creating || saving) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeCreate();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [creating, saving]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const timing = schedule.trim();
    if (when !== MANUAL && !validAutomationSchedule(timing)) {
      setFormError('Choose a timing option or enter a valid five-field cron schedule.');
      return;
    }
    if (when !== MANUAL && !xWatch && minIntervalMinutes(timing) < MIN_LLM_INTERVAL_MINUTES) {
      setFormError(`A rule that asks a model can run at most every ${MIN_LLM_INTERVAL_MINUTES} minutes.`);
      return;
    }
    const settings: AutomationSettings = {
      name: name.trim() || (xWatch ? `X · ${xHandle.trim()}` : ''),
      description: description.trim(),
      trigger: timing ? 'schedule' : 'manual',
      schedule: timing || undefined,
      startsAt: timing && startsAt ? new Date(startsAt).getTime() : undefined,
      connectorIds,
      promptTemplate,
      enabled,
      xHandle: xWatch ? xHandle.trim() : undefined,
      preferredModelId: xWatch ? undefined : modelId,
      helperId: xWatch ? undefined : helperId,
    };
    setFormError('');
    setSaving(true);
    try {
      if (editing) await window.hollo?.updateAutomation(editing.id, settings);
      else await window.hollo?.addAutomation(settings);
      closeCreate();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save the rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async (id: string) => {
    setRunningId(id);
    setFailures(({ [id]: _drop, ...rest }) => rest);
    try {
      const res = await window.hollo?.runAutomation(id);
      if (res && res.ok === false)
        setFailures((f) => ({
          ...f,
          [id]: {
            at: Date.now(),
            error: res.error || 'The run did not finish.',
          },
        }));
    } catch (err) {
      setFailures((f) => ({
        ...f,
        [id]: {
          at: Date.now(),
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    } finally {
      setRunningId(null);
    }
  };

  const pickWhen = (value: string) => {
    setWhen(value);
    if (value === MANUAL) setSchedule('');
    else if (value !== CUSTOM) setSchedule(value);
  };

  const schedulePreview = automationTimeText(schedule.trim() || undefined);

  // Recent activity: every rule's last run, plus failed runs from this session — newest first.
  const activity = (() => {
    const items: Array<{
      key: string;
      at: number;
      ok: boolean;
      title: string;
      detail: string;
      full?: string;
    }> = [];
    rules.forEach((rule) => {
      const failure = failures[rule.id] ?? (rule.lastError ? { error: rule.lastError, at: rule.lastRunAt ?? 0 } : undefined);
      if (failure)
        items.push({
          key: `${rule.id}-fail`,
          at: failure.at,
          ok: false,
          title: `${rule.name} didn’t finish`,
          detail: failure.error,
          full: failure.error,
        });
      if (!failure && (rule.lastRunAt || rule.lastResult)) {
        const at = rule.lastRunAt || 0;
        items.push({
          key: `${rule.id}-ok`,
          at,
          ok: true,
          title: `${rule.name} ran`,
          detail: [at ? formatWhen(at) : 'Just now', rule.lastResult ? firstLine(rule.lastResult) : 'Run completed']
            .filter(Boolean)
            .join(' · '),
          full: rule.lastResult,
        });
      }
    });
    return items.sort((a, b) => b.at - a.at).slice(0, 6);
  })();

  return (
    <Page wide className="auto-page">
      <PageHeader
        title="Reminders & routines"
        subtitle="Reminders you set, and jobs that run on a schedule. For something that keeps watching or works on its own, make a helper."
        actions={
          <Button variant="primary" icon={<Plus size={17} strokeWidth={1.8} />} onClick={() => showEditor()}>
            New routine
          </Button>
        }
      />

      {reminders.length > 0 && (
        <section className="auto-panel" aria-labelledby="auto-reminders-title">
          <div className="auto-head">
            <h2 id="auto-reminders-title">Upcoming reminders</h2>
            <span className="auto-chip auto-chip--rose">{reminders.length}</span>
          </div>
          <div className="auto-list">
            {reminders.map((r) => (
              <div key={r.id} className="auto-item">
                <div className="auto-row">
                  <span className="auto-row__main auto-row__main--static">
                    <span className="auto-glyph auto-glyph--rose"><Bell {...ICON} /></span>
                    <span className="auto-row__copy">
                      <strong dir="auto">{r.text}</strong>
                      <span>
                        {r.repeat ? `${repeatText(r.repeat, r.at, false)} · next ${whenText(r.at, false)}` : whenText(r.at, false)}
                        {r.eventAt && <> · {Math.round((r.eventAt - r.at) / 60000)} min before {whenText(r.eventAt, false).replace(/^.* at /, '')}</>}
                      </span>
                    </span>
                  </span>
                  <div className="auto-row__end">
                    <button
                      type="button"
                      className="auto-icon-btn"
                      aria-label={`Cancel reminder: ${r.text}`}
                      title="Cancel reminder"
                      onClick={() => void window.hollo?.executeConnector('reminders', 'cancel_reminder', { id: r.id })}
                    >
                      <Trash2 {...ICON} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="auto-panel" aria-labelledby="auto-rules-title">
        <div className="auto-head">
          <h2 id="auto-rules-title">Scheduled rules</h2>
          {rules.length > 0 && <span className="auto-chip auto-chip--sage">{activeCount} active</span>}
        </div>

        {rules.length === 0 ? (
          <div className="auto-empty">
            <span className="auto-glyph auto-glyph--sage">
              <Zap {...ICON} />
            </span>
            <strong>No rules yet</strong>
            <span>Create a routine, like a morning summary or a weekly reminder.</span>
            <Button variant="ghost" icon={<Plus size={16} strokeWidth={1.8} />} onClick={() => showEditor()}>
              New routine
            </Button>
          </div>
        ) : (
          <div className="auto-list">
            {rules.map((rule) => {
              const running = runningId === rule.id;
              const failure = failures[rule.id] ?? (rule.lastError ? { error: rule.lastError, at: rule.lastRunAt ?? 0 } : undefined);
              const open = openId === rule.id;
              const look = ruleLook(rule);
              const trigger = triggerText(rule);
              const next = nextRunOf(rule);
              const missed = missedSlot(rule, new Date());
              const rawCron = rule.schedule && trigger !== rule.schedule ? rule.schedule : null;
              const lastRun = running
                ? 'Running…'
                : failure
                  ? `${formatWhen(failure.at)} · Didn’t finish`
                  : rule.lastRunAt
                    ? `${formatWhen(rule.lastRunAt)} · ${rule.lastResult ? 'Done' : 'Ran'}`
                    : rule.lastResult
                      ? 'Last run · Done'
                      : 'Not run yet';
              return (
                <div key={rule.id} className="auto-item" data-open={open} data-enabled={rule.enabled}>
                  <div className="auto-row">
                    <button
                      type="button"
                      className="auto-row__main"
                      aria-expanded={open}
                      aria-controls={`auto-detail-${rule.id}`}
                      onClick={() => setOpenId(open ? null : rule.id)}
                      title={rule.description || undefined}
                    >
                      <span className={`auto-glyph auto-glyph--${look.tone}`}>{look.icon}</span>
                      <span className="auto-row__copy">
                        <strong dir="auto">{rule.name}</strong>
                        <span>
                          {trigger}
                          {!rule.enabled && <> · Paused</>}
                          {next && <> · Next run: {formatNext(next)}</>}
                          {missed && (
                            <span className="auto-chip auto-chip--rose auto-missed" title={`The ${formatWhen(missed)} run didn’t happen (the computer was asleep or ${assistant} was closed)`}>
                              Missed
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    <div className="auto-row__end">
                      <button type="button" className="auto-icon-btn" aria-label={`Edit ${rule.name}`} title="Edit rule" onClick={() => showEditor(rule)}>
                        <Pencil {...ICON} />
                      </button>
                      <small
                        className="auto-last-run"
                        data-state={running ? 'running' : failure ? 'failed' : undefined}
                      >
                        {lastRun}
                      </small>
                      <button
                        type="button"
                        className="auto-icon-btn"
                        onClick={() => handleRun(rule.id)}
                        disabled={running}
                        aria-label={`Run ${rule.name} now`}
                        title={running ? 'Running…' : 'Run now'}
                      >
                        {running ? (
                          <Loader2 size={18} strokeWidth={1.6} className="animate-spin" />
                        ) : (
                          <Play {...ICON} />
                        )}
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        aria-label={`${rule.name} ${rule.enabled ? 'on' : 'off'}`}
                        className="auto-switch"
                        onClick={() => window.hollo?.toggleAutomation(rule.id)}
                      >
                        <span />
                      </button>
                      <button
                        type="button"
                        className="auto-icon-btn auto-chevron"
                        aria-label={open ? 'Hide details' : 'Show details'}
                        aria-expanded={open}
                        tabIndex={-1}
                        onClick={() => setOpenId(open ? null : rule.id)}
                      >
                        <ChevronDown {...ICON} />
                      </button>
                    </div>
                  </div>

                  {open && (
                    <div className="auto-detail" id={`auto-detail-${rule.id}`}>
                      {rule.description && (
                        <p className="auto-detail__desc" dir="auto">
                          {rule.description}
                        </p>
                      )}
                      <div className="auto-detail__grid">
                        <div>
                          <span className="auto-label">What {assistant} does</span>
                          <p dir="auto">{rule.xProfile ? `Checks @${rule.xProfile.handle} on X and reports new posts.` : rule.promptTemplate}</p>
                        </div>
                        <div>
                          <span className="auto-label">When</span>
                          <p>
                            {trigger}
                            {rule.startsAt && rule.startsAt > Date.now() && <><br />Starts {formatWhen(rule.startsAt)}</>}
                            {rawCron && (
                              <code dir="ltr" className="auto-cron">
                                {rawCron}
                              </code>
                            )}
                          </p>
                        </div>
                      </div>
                      {(rule.connectorIds.length > 0 || rule.preferredModelId) && (
                        <div className="auto-chips">
                          {rule.connectorIds.map((id) => (
                            <span key={id} className="auto-chip">
                              {connectorName(id)}
                            </span>
                          ))}
                          {rule.preferredModelId && (
                            <span className="auto-chip auto-chip--lilac" title={rule.preferredModelId}>
                              {rule.preferredModelId.split(':').pop()}
                            </span>
                          )}
                        </div>
                      )}
                      {failure && (
                        <div className="auto-result auto-result--failed" role="status">
                          <span className="auto-label">Last run · {formatWhen(failure.at)}</span>
                          <p dir="auto">{failure.error}</p>
                        </div>
                      )}
                      {rule.runs && rule.runs.length > 0 ? (
                        <div className="auto-runs">
                          <span className="auto-label">Last {rule.runs.length === 1 ? 'run' : `${rule.runs.length} runs`}</span>
                          <ol>
                            {rule.runs.map((run) => (
                              <li key={run.at} data-ok={run.ok}>
                                <details>
                                  <summary>
                                    {run.ok ? <Check size={14} strokeWidth={1.8} /> : <AlertCircle size={14} strokeWidth={1.8} />}
                                    <span>{formatWhen(run.at)}</span>
                                    <span className="auto-runs__meta">
                                      {[run.manual ? 'Run by hand' : null, run.model].filter(Boolean).join(' · ')}
                                    </span>
                                    <span className="auto-runs__preview" dir="auto">{firstLine(run.ok ? run.output || 'Done' : run.error || 'Didn’t finish')}</span>
                                  </summary>
                                  <p dir="auto">{run.ok ? run.output : run.error}</p>
                                </details>
                              </li>
                            ))}
                          </ol>
                        </div>
                      ) : rule.lastResult && (
                        <div className="auto-result">
                          <span className="auto-label">
                            Last result
                            {rule.lastRunAt ? ` · ${formatWhen(rule.lastRunAt)}` : ''}
                          </span>
                          <p dir="auto" title={rule.lastResult}>
                            {rule.lastResult}
                          </p>
                        </div>
                      )}
                      <div className="auto-detail__actions">
                        <Button variant="soft" size="sm" icon={<Pencil size={15} />} onClick={() => showEditor(rule)}>Edit rule</Button>
                        <Button
                          variant="soft"
                          size="sm"
                          onClick={() => handleRun(rule.id)}
                          disabled={running}
                          icon={
                            running ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Play size={15} strokeWidth={1.8} />
                            )
                          }
                        >
                          {running ? 'Running…' : 'Run now'}
                        </Button>
                        <button
                          type="button"
                          className="auto-delete"
                          onClick={() => {
                            if (confirmDelete !== rule.id) {
                              setConfirmDelete(rule.id);
                              window.setTimeout(() => setConfirmDelete((id) => (id === rule.id ? null : id)), 4000);
                              return;
                            }
                            setConfirmDelete(null);
                            setOpenId(null);
                            window.hollo?.deleteAutomation(rule.id);
                          }}
                        >
                          <Trash2 size={15} strokeWidth={1.6} />
                          {confirmDelete === rule.id ? 'Click again to delete' : 'Delete rule'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="auto-panel" aria-labelledby="auto-ideas-title">
        <div className="auto-head"><h2 id="auto-ideas-title">Start from a template</h2></div>
        <div className="auto-ideas">
          {IDEAS.map((idea) => (
            <Button key={idea.name} variant="soft" size="sm" onClick={() => {
              showEditor();
              setName(idea.name);
              setPromptTemplate(idea.prompt);
              setConnectorIds(idea.connectors);
              pickWhen(idea.schedule);
            }}>{idea.name}</Button>
          ))}
        </div>
      </section>
      <section className="auto-panel auto-activity" aria-labelledby="auto-activity-title">
        <div className="auto-head">
          <h2 id="auto-activity-title">Recent activity</h2>
        </div>
        {activity.length === 0 ? (
          <div className="auto-empty auto-empty--quiet">
            <span className="auto-glyph auto-glyph--sage">
              <Check {...ICON} />
            </span>
            <strong>Nothing has run yet</strong>
            <span>Press play on a rule to run it now.</span>
          </div>
        ) : (
          <div className="auto-list auto-list--quiet">
            {activity.map((item) => (
              <div key={item.key} className="auto-row auto-row--static" title={item.full}>
                <span className={`auto-glyph auto-glyph--${item.ok ? 'sage' : 'rose'}`}>
                  {item.ok ? <Check {...ICON} /> : <AlertCircle {...ICON} />}
                </span>
                <span className="auto-row__copy">
                  <strong dir="auto">{item.title}</strong>
                  <span dir="auto">{item.detail}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {creating &&
        createPortal(
          <div className="auto-modal-backdrop phone-sheet-scrim" onMouseDown={(e) => e.target === e.currentTarget && closeCreate()}>
            <div className="auto-modal phone-sheet" role="dialog" aria-modal="true" aria-labelledby="auto-modal-title">
              <form onSubmit={handleSave}>
                <header>
                  <h2 id="auto-modal-title">{editing ? 'Edit automation' : 'New automation'}</h2>
                  <button type="button" className="auto-icon-btn" aria-label="Close" onClick={closeCreate}>
                    <X {...ICON} />
                  </button>
                </header>
                <div className="auto-modal__body">
                  {!editing && (
                    <Field label="Rule type">
                      <select className="auto-select" value={xWatch ? 'x' : 'task'} onChange={(e) => setXWatch(e.target.value === 'x')}>
                        <option value="task">Scheduled task or digest</option>
                        <option value="x">Watch an X profile</option>
                      </select>
                    </Field>
                  )}
                  {xWatch && <Field label="X profile">
                    <TextInput dir="ltr" value={xHandle} onChange={(e) => setXHandle(e.target.value)} placeholder="@handle or profile link" />
                  </Field>}
                  <Field label="Rule name">
                    <TextInput
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Morning inbox summary"
                      maxLength={65}
                      autoFocus
                    />
                  </Field>
                  <Field label="Description" hint="Optional">
                    <TextInput value={description} dir="auto" onChange={(e) => setDescription(e.target.value)} />
                  </Field>
                  <Field label="Run frequency" hint={schedule ? `${schedulePreview} · local time` : undefined}>
                    <select className="auto-select" value={when} onChange={(e) => pickWhen(e.target.value)}>
                      {PRESETS.map((p) => (
                        <option key={p.cron} value={p.cron}>
                          {p.label}
                        </option>
                      ))}
                      <option value={MANUAL}>Only when I run it</option>
                      <option value={CUSTOM}>Custom schedule…</option>
                    </select>
                  </Field>
                  {when === CUSTOM && (
                    <Field label="Schedule" hint={`${schedulePreview} · cron format`}>
                      <TextInput
                        value={schedule}
                        onChange={(e) => setSchedule(e.target.value)}
                        placeholder="0 9 * * *"
                        dir="ltr"
                        className="font-mono"
                      />
                    </Field>
                  )}
                  {when !== MANUAL && (
                    <Field label="Start from" hint="Optional. The rule starts at the first matching time on or after this date.">
                      <TextInput type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                    </Field>
                  )}
                  {!xWatch && (
                    <>
                      <Field label={`What should ${assistant} do?`}>
                        <TextArea value={promptTemplate} onChange={(e) => setPromptTemplate(e.target.value)} rows={3}
                          placeholder="Summarize tomorrow’s calendar and any unfinished tasks." />
                      </Field>
                      <Field label="Model" hint={modelId ? 'If this model isn’t available, the usual chain answers instead.' : 'The task rules in AI Models decide.'}>
                        <select className="auto-select" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                          <option value="">Automatic</option>
                          {[...state.models.filter((m) => m.enabled), ...state.models.filter((m) => !m.enabled && m.id === modelId)].map((m) => (
                            <option key={m.id} value={m.id}>{m.displayName || m.id}</option>
                          ))}
                        </select>
                      </Field>
                      {(state.helpers || []).length > 0 && (
                        <Field label="Run by a helper" hint={helperId ? 'Its result comes as this helper’s report, and goes into its notebook.' : `${assistant} runs it itself.`}>
                          <select className="auto-select" value={helperId} onChange={(e) => setHelperId(e.target.value)}>
                            <option value="">No helper</option>
                            {(state.helpers || []).map((h) => <option key={h.id} value={h.id}>{h.name} · {h.role}</option>)}
                          </select>
                        </Field>
                      )}
                      <fieldset className="auto-source-options">
                        <legend>Data sources</legend>
                        {[...new Set([...DATA_SOURCES, ...connectorIds])].map((id) => (
                          <label key={id}>
                            <input type="checkbox" checked={connectorIds.includes(id)}
                              onChange={(e) => setConnectorIds((current) => e.target.checked ? [...current, id] : current.filter((value) => value !== id))} />
                            {connectorName(id)}
                          </label>
                        ))}
                      </fieldset>
                    </>
                  )}
                  <label className="auto-enabled-option"><input type="checkbox" checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)} /> Enable rule</label>
                  {formError && <p role="alert" className="auto-result auto-result--failed">{formError}</p>}
                </div>
                <div className="auto-modal__actions">
                  <Button type="submit" variant="primary" disabled={saving || (xWatch ? !xHandle.trim() : !name.trim() || !promptTemplate.trim())}>
                    {saving ? 'Saving…' : editing ? 'Save changes' : 'Create routine'}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </Page>
  );
};

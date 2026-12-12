import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Hand,
  Home,
  Loader2,
  Maximize2,
  Moon,
  Play,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AutomationRule, AutomationSettings, ConnectorSummary, HolloAppState } from '../../types/hollo';
import { Page, PageHeader, Button, Field, TextInput, TextArea } from '../ui';
import { automationTimeText, MIN_LLM_INTERVAL_MINUTES, minIntervalMinutes, missedSlot, nextRun, validAutomationSchedule } from '../../../electron/engine/automationSchedule';
import { assistantNameOf } from '../../utils/assistantName';
import { repeatText, upcomingReminders, whenText } from '../../../electron/engine/reminders';
import { parseXHandleList, xHandlesOf } from '../../../electron/engine/automationSettings';
import { TagChipInput } from '../TagChipInput';
import { useI18n } from '../../i18n';

interface AutomationsViewProps {
  state: HolloAppState;
}

type Tone = 'sand' | 'rose' | 'sage' | 'lilac';
type Tab = 'routines' | 'activity' | 'reminders';

const ICON = { size: 18, strokeWidth: 1.6 } as const;

const CONNECTOR_NAMES: Record<string, string> = {
  calendar: 'Your calendar',
  web_search: 'Web search',
  weather: 'Weather',
  discover: 'Discover',
  meetings: 'Meetings',
  projects: 'Projects',
  feeds: 'Followed media',
  sports: 'Followed sports teams',
  telegram: 'Telegram',
  email: 'Mail',
  whatsapp: 'WhatsApp',
  google_workspace: 'Google Workspace',
  microsoft365: 'Microsoft 365',
  mac_system: 'This computer',
};

const ROUTINE_SOURCE_IDS = new Set([
  'calendar',
  'weather',
  'web_search',
  'discover',
  'meetings',
  'projects',
  'feeds',
  'sports',
  'email',
  'google_workspace',
  'microsoft365',
]);

const connectorName = (id: string, dynamicNames?: Record<string, string>) =>
  dynamicNames?.[id] ||
  CONNECTOR_NAMES[id] ||
  id.replace(/^data-/, '').replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Pick a line icon + tint from what the rule is about (falls back to its trigger). */
function ruleLook(rule: AutomationRule): { icon: React.ReactNode; tone: Tone } {
  const text = `${rule.name} ${rule.description}`.toLowerCase();
  const hour = rule.schedule?.trim().split(/\s+/)[1];
  if (rule.xProfile) return { icon: <Sparkles {...ICON} />, tone: 'lilac' };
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

/** Clean single-line preview (strips markdown bold/links/raw URLs so previews stay readable). */
const firstLine = (text: string) => {
  const line =
    text
      .split('\n')
      .map((l) =>
        l
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/https?:\/\/\S+/g, '')
          .replace(/[*_`#>]+/g, '')
          .replace(/^[\-\s]+/, '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .find(Boolean) || '';
  return line.length > 105 ? `${line.slice(0, 102)}…` : line;
};

/** Safe inline renderer: turns **bold**, [Title](url), and bare https:// URLs into clean readable elements. */
function renderInline(line: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|(https?:\/\/[^\s)]+))/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) nodes.push(line.slice(last, m.index));
    if (m[2] && m[3]) {
      nodes.push(
        <a key={`lnk-${idx++}`} className="auto-md-link" href={m[3]} target="_blank" rel="noreferrer">
          <span>{m[2]}</span>
          <ExternalLink size={12} strokeWidth={1.9} />
        </a>
      );
    } else if (m[4]) {
      nodes.push(<strong key={`b-${idx++}`}>{m[4]}</strong>);
    } else if (m[5]) {
      let label = m[5];
      try { label = new URL(m[5]).hostname.replace(/^www\./, ''); } catch { /* keep raw */ }
      nodes.push(
        <a key={`u-${idx++}`} className="auto-md-link" href={m[5]} target="_blank" rel="noreferrer">
          <span>{label}</span>
          <ExternalLink size={12} strokeWidth={1.9} />
        </a>
      );
    }
    last = m.index + m[0].length;
  }
  if (last < line.length) nodes.push(line.slice(last));
  return nodes;
}

/** Formats automation output cleanly with paragraphs, bullet lists, bold labels, and clickable links (zero raw URL overflow). */
const FormattedRunText: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let key = 0;

  const flushBullets = () => {
    if (!bullets.length) return;
    blocks.push(
      <ul key={`ul-${key++}`} className="auto-md-list">
        {bullets.map((b, i) => (
          <li key={i} dir="auto">{renderInline(b)}</li>
        ))}
      </ul>
    );
    bullets = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      bullets.push(bulletMatch[1]);
      continue;
    }
    flushBullets();
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(line);
    if (headingMatch) {
      blocks.push(<h4 key={`h-${key++}`} className="auto-md-heading" dir="auto">{renderInline(headingMatch[1])}</h4>);
    } else {
      blocks.push(<p key={`p-${key++}`} className="auto-md-p" dir="auto">{renderInline(line)}</p>);
    }
  }
  flushBullets();

  return <div className="auto-md">{blocks}</div>;
};

const XPostsList: React.FC<{ handles: string[]; items?: NonNullable<AutomationRule['xProfile']>['items'] }> = ({ handles, items }) => {
  const { t, lang } = useI18n();
  if (!items || !items.length) return null;
  const heading = handles.length <= 1
    ? (lang === 'he' ? `פוסטים אחרונים מאת @${handles[0]}` : `Latest posts from @${handles[0]}`)
    : (lang === 'he' ? `פוסטים אחרונים (${handles.map((h) => `@${h}`).join(', ')})` : `Latest posts (${handles.map((h) => `@${h}`).join(', ')})`);
  return (
    <div className="auto-xposts">
      <span className="auto-label">{heading}</span>
      <ul>
        {items.slice(0, 10).map((post, idx) => (
          <li key={post.url || idx} className="auto-xpost">
            <div className="auto-xpost__body" dir="auto">
              {handles.length > 1 && post.author && <strong className="auto-xpost__who">{post.author} · </strong>}
              {post.excerpt || post.title || `Post from @${handles[0]}`}
            </div>
            <div className="auto-xpost__foot">
              {post.published && (
                <time>{formatWhen(Date.parse(post.published))}</time>
              )}
              <a className="auto-md-link" href={post.url} target="_blank" rel="noreferrer">
                <span>{t('Open on X')}</span>
                <ExternalLink size={12} strokeWidth={1.9} />
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

const PRESETS: Array<{ label: string; cron: string }> = [
  { label: 'Every day at 07:30', cron: '30 7 * * *' },
  { label: 'Every day at 08:00', cron: '0 8 * * *' },
  { label: 'Every day at 09:00', cron: '0 9 * * *' },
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

interface IdeaTemplate {
  name: string;
  tagline: string;
  schedule: string;
  prompt: string;
}

function buildStarterIdeas(state: HolloAppState, availableIds: ReadonlySet<string>, lang: 'en' | 'he'): IdeaTemplate[] {
  const workdaysCron = lang === 'he' ? '30 8 * * 0-4' : '30 8 * * 1-5';
  const workdaysLabel = lang === 'he' ? 'Sun–Thu 08:30' : 'Mon–Fri 08:30';
  const eveningWorkdaysCron = lang === 'he' ? '30 17 * * 0-4' : '30 17 * * 1-5';
  const eveningWorkdaysLabel = lang === 'he' ? 'Sun–Thu 17:30' : 'Mon–Fri 17:30';

  const ideas: IdeaTemplate[] = [
    {
      name: 'Tomorrow at a glance',
      tagline: 'Daily 21:00 · Calendar, weather & open tasks',
      schedule: '0 21 * * *',
      prompt: 'Summarize tomorrow’s calendar, weather, and any open tasks that need my attention. Clearly separate tomorrow from today.',
    },
    {
      name: 'Daily topic radar',
      tagline: `${workdaysLabel} · Top 3 updates with links`,
      schedule: workdaysCron,
      prompt: 'Find the 3 most important updates on my topics of interest from the last 24 hours. Keep each to one crisp bullet with a clickable link.',
    },
    {
      name: 'Weekly review',
      tagline: 'Fridays 16:00 · Wrap up the week & prep next week',
      schedule: '0 16 * * 5',
      prompt: 'Give me a short weekly wrap-up: open tasks, highlights from this week, and the top things coming up next week.',
    },
  ];

  if (availableIds.has('meetings')) {
    ideas.push({
      name: 'End-of-day meeting actions',
      tagline: `${eveningWorkdaysLabel} · Action items & follow-ups`,
      schedule: eveningWorkdaysCron,
      prompt: 'List any open action items and follow-ups from my recent meetings so nothing slips before tomorrow.',
    });
  }
  if (availableIds.has('projects')) {
    ideas.push({
      name: 'Weekly project pulse',
      tagline: 'Fridays 15:00 · Active repos & coding jobs',
      schedule: '0 15 * * 5',
      prompt: 'Summarize the status of my active projects and recent coding jobs, noting anything blocked or ready for review.',
    });
  }
  if ((state.profile?.teams?.length || 0) > 0) {
    ideas.push({
      name: 'Weekend match schedule',
      tagline: 'Fridays 09:00 · Kickoff times for your teams',
      schedule: '0 9 * * 5',
      prompt: 'Show this weekend’s upcoming matches for the teams I follow, with exact day and kickoff time. Use only the supplied fixture data.',
    });
  }
  if (availableIds.has('feeds')) {
    ideas.push({
      name: 'Weekly followed-media digest',
      tagline: 'Fridays 09:00 · Best items from your feeds',
      schedule: '0 9 * * 5',
      prompt: 'Pick up to three recent items from the sources I follow. Prefer different creators, topics, and platforms. Include links and one line on why each is worth my time.',
    });
  }
  return ideas;
}

function asLocalInput(timestamp?: number): string {
  if (!timestamp) return '';
  const time = new Date(timestamp);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface RunFailure {
  at: number;
  error: string;
}

interface ActivityEntry {
  key: string;
  rule: AutomationRule;
  at: number;
  ok: boolean;
  manual?: boolean;
  model?: string;
  preview: string;
  full: string;
}

export const AutomationsView: React.FC<AutomationsViewProps> = ({ state }) => {
  const { t, lang } = useI18n();
  const assistant = assistantNameOf(state);
  const [tab, setTab] = useState<Tab>('routines');
  const [actFilter, setActFilter] = useState<'all' | 'ok' | 'fail'>('all');
  const [actRuleId, setActRuleId] = useState<string>('all');
  const [viewing, setViewing] = useState<ActivityEntry | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [promptTemplate, setPromptTemplate] = useState('');
  const [schedule, setSchedule] = useState('0 9 * * *');
  const [when, setWhen] = useState('0 9 * * *');
  const [startsAt, setStartsAt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [xWatch, setXWatch] = useState(false);
  const [xHandles, setXHandles] = useState<string[]>([]);
  const [connectorIds, setConnectorIds] = useState<string[]>([]);
  const [modelId, setModelId] = useState('');
  const [helperId, setHelperId] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [editing, setEditing] = useState<AutomationRule>();
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, RunFailure>>({});
  const [liveConnectors, setLiveConnectors] = useState<ConnectorSummary[]>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    let alive = true;
    window.hollo?.listConnectors?.().then((list) => {
      if (alive && Array.isArray(list)) setLiveConnectors(list);
    }).catch(() => { /* fallback to built-in list */ });
    return () => { alive = false; };
  }, [creating, state.connectorEnabled, state.plugins]);

  const { availableSourceIds, dynamicSourceNames } = useMemo(() => {
    const names: Record<string, string> = {};
    const ids: string[] = [];
    const seen = new Set<string>();
    const push = (id: string, label?: string) => {
      if (label && !CONNECTOR_NAMES[id]) names[id] = label;
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    };
    if (liveConnectors.length > 0) {
      for (const c of liveConnectors) {
        const isSpace = c.id.startsWith('data-');
        if (!c.enabled && !isSpace) continue;
        if (ROUTINE_SOURCE_IDS.has(c.id) || isSpace || c.isCustom) {
          push(c.id, c.name);
        }
      }
    } else {
      push('calendar');
      if (state.connectorEnabled.weather !== false) push('weather');
      if (state.connectorEnabled.web_search !== false) push('web_search');
      if (state.connectorEnabled.feeds) push('feeds');
      if ((state.profile?.teams?.length || 0) > 0) push('sports');
    }
    return { availableSourceIds: ids, dynamicSourceNames: names };
  }, [liveConnectors, state.connectorEnabled, state.profile?.teams]);

  const availableSourceSet = useMemo(() => new Set(availableSourceIds), [availableSourceIds]);
  const starterIdeas = useMemo(() => buildStarterIdeas(state, availableSourceSet, lang), [state, availableSourceSet, lang]);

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
    setXHandles(xHandlesOf(rule?.xProfile).map((h) => `@${h}`));
    setShowAdvanced(Boolean(
      rule && (
        (rule.connectorIds?.length || 0) > 0 ||
        rule.preferredModelId ||
        rule.helperId ||
        rule.description ||
        rule.startsAt ||
        !rule.enabled
      )
    ));
    setFormError('');
    setCreating(true);
  };

  const closeCreate = () => setCreating(false);

  useEffect(() => {
    if (!creating && !viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewing) setViewing(null);
      else if (creating && !saving) closeCreate();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [creating, saving, viewing]);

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
      name: name.trim() || (xWatch ? `X · ${xHandles.slice(0, 2).join(', ')}${xHandles.length > 2 ? ` +${xHandles.length - 2}` : ''}` : ''),
      description: description.trim(),
      trigger: timing ? 'schedule' : 'manual',
      schedule: timing || undefined,
      startsAt: timing && startsAt ? new Date(startsAt).getTime() : undefined,
      connectorIds,
      promptTemplate,
      enabled,
      xHandles: xWatch ? xHandles : undefined,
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

  // Full activity log: every saved run across all rules + any in-session failures, newest first.
  const allActivity = useMemo<ActivityEntry[]>(() => {
    const items: ActivityEntry[] = [];
    const seen = new Set<string>();
    rules.forEach((rule) => {
      const fail = failures[rule.id];
      if (fail) {
        const key = `${rule.id}-fail-${fail.at}`;
        seen.add(key);
        items.push({
          key,
          rule,
          at: fail.at,
          ok: false,
          preview: firstLine(fail.error),
          full: fail.error,
        });
      }
      if (rule.runs && rule.runs.length > 0) {
        for (const run of rule.runs) {
          const key = `${rule.id}-${run.at}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const full = run.ok ? (run.output || 'Run completed') : (run.error || 'Didn’t finish');
          items.push({
            key,
            rule,
            at: run.at,
            ok: run.ok,
            manual: run.manual,
            model: run.model,
            preview: firstLine(full),
            full,
          });
        }
      } else if (rule.lastError) {
        const at = rule.lastRunAt || 0;
        items.push({
          key: `${rule.id}-err`,
          rule,
          at,
          ok: false,
          preview: firstLine(rule.lastError),
          full: rule.lastError,
        });
      } else if (rule.lastRunAt || rule.lastResult) {
        const at = rule.lastRunAt || 0;
        const full = rule.lastResult || 'Run completed';
        items.push({
          key: `${rule.id}-last`,
          rule,
          at,
          ok: true,
          preview: firstLine(full),
          full,
        });
      }
    });
    return items.sort((a, b) => b.at - a.at);
  }, [rules, failures]);

  const filteredActivity = useMemo(
    () =>
      allActivity.filter((item) => {
        if (actFilter === 'ok' && !item.ok) return false;
        if (actFilter === 'fail' && item.ok) return false;
        if (actRuleId !== 'all' && item.rule.id !== actRuleId) return false;
        return true;
      }),
    [allActivity, actFilter, actRuleId]
  );

  const rulesWithRuns = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of allActivity) map.set(a.rule.id, a.rule.name);
    return Array.from(map.entries());
  }, [allActivity]);

  return (
    <Page wide className="auto-page">
      <PageHeader
        title={t('Reminders & routines')}
        subtitle={t('Reminders you set, scheduled jobs, and a readable log of every run.')}
        actions={
          <Button variant="primary" icon={<Plus size={17} strokeWidth={1.8} />} onClick={() => showEditor()}>
            {t('New routine')}
          </Button>
        }
      />

      <nav className="auto-tabs" role="tablist" aria-label={t('Reminders & routines')}>
        <button type="button" role="tab" aria-selected={tab === 'routines'} data-on={tab === 'routines' ? '' : undefined} onClick={() => setTab('routines')}>
          {t('Routines')} {rules.length > 0 && <small>{activeCount}/{rules.length}</small>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'activity'} data-on={tab === 'activity' ? '' : undefined} onClick={() => setTab('activity')}>
          {t('Activity')} {allActivity.length > 0 && <small>{allActivity.length}</small>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'reminders'} data-on={tab === 'reminders' ? '' : undefined} onClick={() => setTab('reminders')}>
          {t('Reminders')} {reminders.length > 0 && <small>{reminders.length}</small>}
        </button>
      </nav>

      {tab === 'routines' && (
        <>
          <section className="auto-panel" aria-labelledby="auto-rules-title">
            <div className="auto-head">
              <h2 id="auto-rules-title">{t('Scheduled rules')}</h2>
              {rules.length > 0 && <span className="auto-chip auto-chip--sage">{activeCount} {t('active')}</span>}
            </div>

            {rules.length === 0 ? (
              <div className="auto-empty">
                <span className="auto-glyph auto-glyph--sage">
                  <Zap {...ICON} />
                </span>
                <strong>{t('No rules yet')}</strong>
                <span>{t('Create a routine, like a morning brief, weekly review, or topic radar.')}</span>
                <Button variant="ghost" icon={<Plus size={16} strokeWidth={1.8} />} onClick={() => showEditor()}>
                  {t('New routine')}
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
                              <span className="auto-label">{t('What {assistant} does', { assistant })}</span>
                              <p dir="auto">
                                {rule.xProfile
                                  ? (lang === 'he'
                                    ? `עוקב אחרי ${xHandlesOf(rule.xProfile).map((h) => `@${h}`).join(', ')} ב-X ומתעד כל פוסט חדש עם לינק ישיר.`
                                    : `Checks ${xHandlesOf(rule.xProfile).map((h) => `@${h}`).join(', ')} on X and logs every new post with direct links.`)
                                  : rule.promptTemplate}
                              </p>
                            </div>
                            <div>
                              <span className="auto-label">When</span>
                              <p title={rawCron || undefined}>
                                {trigger}
                                {rule.startsAt && rule.startsAt > Date.now() && <><br />Starts {formatWhen(rule.startsAt)}</>}
                              </p>
                            </div>
                          </div>
                          {(!rule.xProfile || rule.connectorIds.length > 0 || rule.preferredModelId) && (
                            <div className="auto-chips">
                              {!rule.xProfile && rule.connectorIds.length === 0 ? (
                                <span className="auto-chip auto-chip--sage">{t('Auto sources')}</span>
                              ) : (
                                rule.connectorIds.map((id) => (
                                  <span key={id} className="auto-chip">
                                    {connectorName(id, dynamicSourceNames)}
                                  </span>
                                ))
                              )}
                              {rule.preferredModelId && (
                                <span className="auto-chip auto-chip--lilac" title={rule.preferredModelId}>
                                  {rule.preferredModelId.split(':').pop()}
                                </span>
                              )}
                            </div>
                          )}

                          {rule.xProfile?.items && rule.xProfile.items.length > 0 && (
                            <XPostsList handles={xHandlesOf(rule.xProfile)} items={rule.xProfile.items} />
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
                                {rule.runs.map((run) => {
                                  const full = run.ok ? (run.output || 'Run completed') : (run.error || 'Didn’t finish');
                                  return (
                                    <li key={run.at} data-ok={run.ok}>
                                      <details>
                                        <summary>
                                          <span className="auto-runs__icon">
                                            {run.ok ? <Check size={14} strokeWidth={1.9} /> : <AlertCircle size={14} strokeWidth={1.9} />}
                                          </span>
                                          <span className="auto-runs__when">{formatWhen(run.at)}</span>
                                          <span className="auto-runs__preview" dir="auto"><bdi>{firstLine(full)}</bdi></span>
                                          <button
                                            type="button"
                                            className="auto-runs__open"
                                            title="Open full output"
                                            onClick={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setViewing({
                                                key: `${rule.id}-${run.at}`,
                                                rule,
                                                at: run.at,
                                                ok: run.ok,
                                                manual: run.manual,
                                                model: run.model,
                                                preview: firstLine(full),
                                                full,
                                              });
                                            }}
                                          >
                                            <Maximize2 size={13} />
                                          </button>
                                        </summary>
                                        <div className="auto-runs__body">
                                          {(run.manual || run.model) && (
                                            <div className="auto-runs__meta">
                                              {[run.manual ? 'Run by hand' : null, run.model].filter(Boolean).join(' · ')}
                                            </div>
                                          )}
                                          <FormattedRunText text={full} />
                                        </div>
                                      </details>
                                    </li>
                                  );
                                })}
                              </ol>
                            </div>
                          ) : rule.lastResult && (
                            <div className="auto-result">
                              <span className="auto-label">
                                Last result
                                {rule.lastRunAt ? ` · ${formatWhen(rule.lastRunAt)}` : ''}
                              </span>
                              <FormattedRunText text={rule.lastResult} />
                            </div>
                          )}

                          <div className="auto-detail__actions">
                            <div className="auto-detail__actions-left">
                              <Button variant="soft" size="sm" icon={<Pencil size={15} />} onClick={() => showEditor(rule)}>{t('Edit rule')}</Button>
                              <Button
                                variant="soft"
                                size="sm"
                                onClick={() => handleRun(rule.id)}
                                disabled={running}
                                icon={running ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} strokeWidth={1.8} />}
                              >
                                {running ? t('Running…') : t('Run now')}
                              </Button>
                            </div>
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
                              {confirmDelete === rule.id ? t('Click again to delete') : t('Delete rule')}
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

          {allActivity.length > 0 && (
            <section className="auto-panel auto-activity" aria-labelledby="auto-recent-preview-title">
              <div className="auto-head">
                <h2 id="auto-recent-preview-title">{t('Latest runs')}</h2>
                <button type="button" className="auto-head-link" onClick={() => setTab('activity')}>
                  {t('All activity')} ({allActivity.length}) <ChevronRight size={14} />
                </button>
              </div>
              <div className="auto-list auto-list--quiet">
                {allActivity.slice(0, 3).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="auto-act-row"
                    onClick={() => setViewing(item)}
                  >
                    <span className={`auto-glyph auto-glyph--${item.ok ? 'sage' : 'rose'}`}>
                      {item.ok ? <Check {...ICON} /> : <AlertCircle {...ICON} />}
                    </span>
                    <span className="auto-act-row__copy">
                      <span className="auto-act-row__top">
                        <strong dir="auto"><bdi>{item.rule.name}</bdi></strong>
                        <time className="auto-act-row__time">{item.at ? formatWhen(item.at) : 'Just now'}</time>
                      </span>
                      <span className="auto-act-row__preview" dir="auto"><bdi>{item.preview}</bdi></span>
                    </span>
                    <ChevronRight size={16} className="auto-act-row__chev" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="auto-panel" aria-labelledby="auto-ideas-title">
            <div className="auto-head">
              <h2 id="auto-ideas-title">{t('Start from a template')}</h2>
            </div>
            <div className="auto-ideas-grid">
              {starterIdeas.map((idea) => (
                <button
                  key={idea.name}
                  type="button"
                  className="auto-idea-card"
                  onClick={() => {
                    showEditor();
                    setName(t(idea.name));
                    setPromptTemplate(idea.prompt);
                    setConnectorIds([]);
                    pickWhen(idea.schedule);
                  }}
                >
                  <strong>{t(idea.name)}</strong>
                  <span>{t(idea.tagline)}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {tab === 'activity' && (
        <section className="auto-panel" aria-labelledby="auto-activity-title">
          <div className="auto-head">
            <h2 id="auto-activity-title">{t('Run history')}</h2>
            <span className="auto-chip">{filteredActivity.length}</span>
          </div>

          {allActivity.length > 0 && (
            <div className="auto-act-filters">
              {([['all', t('All')], ['ok', t('Done')], ['fail', t('Didn’t finish')]] as const).map(([id, label]) => (
                <button key={id} type="button" className="auto-filter-chip" aria-pressed={actFilter === id} onClick={() => setActFilter(id)}>
                  {label}
                </button>
              ))}
              {rulesWithRuns.length > 1 && (
                <select className="auto-filter-select" aria-label={t('All routines')} value={actRuleId} onChange={(e) => setActRuleId(e.target.value)}>
                  <option value="all">{t('All routines')}</option>
                  {rulesWithRuns.map(([id, rName]) => (
                    <option key={id} value={id}>{rName}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {filteredActivity.length === 0 ? (
            <div className="auto-empty auto-empty--quiet">
              <span className="auto-glyph auto-glyph--sage">
                <Check {...ICON} />
              </span>
              <strong>{allActivity.length === 0 ? t('Nothing has run yet') : t('No matching runs')}</strong>
              <span>{allActivity.length === 0 ? t('Press play on a rule in Routines to run it now.') : t('Try switching the filter above.')}</span>
            </div>
          ) : (
            <div className="auto-list auto-list--quiet">
              {filteredActivity.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="auto-act-row"
                  onClick={() => setViewing(item)}
                >
                  <span className={`auto-glyph auto-glyph--${item.ok ? 'sage' : 'rose'}`}>
                    {item.ok ? <Check {...ICON} /> : <AlertCircle {...ICON} />}
                  </span>
                  <span className="auto-act-row__copy">
                    <span className="auto-act-row__top">
                      <strong dir="auto"><bdi>{item.rule.name}</bdi></strong>
                      <time className="auto-act-row__time">{item.at ? formatWhen(item.at) : 'Just now'}</time>
                    </span>
                    <span className="auto-act-row__preview" dir="auto"><bdi>{item.preview}</bdi></span>
                  </span>
                  <ChevronRight size={16} className="auto-act-row__chev" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'reminders' && (
        <section className="auto-panel" aria-labelledby="auto-reminders-title">
          <div className="auto-head">
            <h2 id="auto-reminders-title">{t('Upcoming reminders')}</h2>
            {reminders.length > 0 && <span className="auto-chip auto-chip--rose">{reminders.length}</span>}
          </div>
          {reminders.length === 0 ? (
            <div className="auto-empty auto-empty--quiet">
              <span className="auto-glyph auto-glyph--rose">
                <Bell {...ICON} />
              </span>
              <strong>{t('No upcoming reminders')}</strong>
              <span>{t('Ask {assistant} in chat or voice — for example, “Remind me tomorrow at 9am to call the dentist.”', { assistant })}</span>
            </div>
          ) : (
            <div className="auto-list">
              {reminders.map((r) => (
                <div key={r.id} className="auto-item">
                  <div className="auto-row">
                    <span className="auto-row__main auto-row__main--static">
                      <span className="auto-glyph auto-glyph--rose"><Bell {...ICON} /></span>
                      <span className="auto-row__copy">
                        <strong dir="auto">{r.text}</strong>
                        <span>
                          {r.repeat ? `${repeatText(r.repeat, r.at, lang === 'he')} · ${whenText(r.at, lang === 'he')}` : whenText(r.at, lang === 'he')}
                          {r.eventAt && <> · {Math.round((r.eventAt - r.at) / 60000)}m</>}
                        </span>
                      </span>
                    </span>
                    <div className="auto-row__end">
                      <button
                        type="button"
                        className="auto-icon-btn"
                        aria-label={`${t('Cancel reminder')}: ${r.text}`}
                        title={t('Cancel reminder')}
                        onClick={() => void window.hollo?.executeConnector('reminders', 'cancel_reminder', { id: r.id })}
                      >
                        <Trash2 {...ICON} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {viewing &&
        createPortal(
          <div className="auto-modal-backdrop phone-sheet-scrim" onMouseDown={(e) => e.target === e.currentTarget && setViewing(null)}>
            <div className="auto-modal auto-run-modal phone-sheet" role="dialog" aria-modal="true" aria-labelledby="auto-run-modal-title">
              <div className="auto-run-modal__grab" aria-hidden="true" />
              <header>
                <div className="auto-run-modal__head">
                  <h2 id="auto-run-modal-title" dir="auto">{viewing.rule.name}</h2>
                  <div className="auto-run-modal__meta">
                    <span className={`auto-chip ${viewing.ok ? 'auto-chip--sage' : 'auto-chip--rose'}`}>
                      {viewing.ok ? t('Done') : t('Didn’t finish')}
                    </span>
                    {viewing.at > 0 && (
                      <span className="auto-chip">
                        <Clock size={12} /> {formatWhen(viewing.at)}
                      </span>
                    )}
                    {viewing.model && <span className="auto-chip auto-chip--lilac">{viewing.model}</span>}
                  </div>
                </div>
                <button type="button" className="auto-icon-btn" aria-label={t('Close')} onClick={() => setViewing(null)}>
                  <X {...ICON} />
                </button>
              </header>
              <div className="auto-run-modal__body">
                <FormattedRunText text={viewing.full} />
                {viewing.rule.xProfile?.items && viewing.rule.xProfile.items.length > 0 && (
                  <XPostsList handles={xHandlesOf(viewing.rule.xProfile)} items={viewing.rule.xProfile.items} />
                )}
              </div>
              <div className="auto-run-modal__foot">
                <Button
                  variant="soft"
                  size="sm"
                  icon={runningId === viewing.rule.id ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                  disabled={runningId === viewing.rule.id}
                  onClick={() => void handleRun(viewing.rule.id)}
                >
                  {runningId === viewing.rule.id ? t('Running…') : t('Run again')}
                </Button>
                <Button
                  variant="soft"
                  size="sm"
                  icon={<Pencil size={14} />}
                  onClick={() => {
                    const r = viewing.rule;
                    setViewing(null);
                    showEditor(r);
                  }}
                >
                  {t('Edit rule')}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}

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
                  {xWatch && (
                    <Field
                      label={lang === 'he' ? 'חשבונות X למעקב' : 'X profiles to watch'}
                      hint={lang === 'he' ? 'אפשר להוסיף כמה חשבונות שתרצה (@handle או קישור). לחץ Enter או הוסף.' : 'Add as many @handles or profile links as you like. Press Enter or click Add.'}
                    >
                      <TagChipInput
                        items={xHandles}
                        onChange={setXHandles}
                        placeholder="@sama, @karpathy, @thsottiaux"
                        addLabel={lang === 'he' ? 'הוסף' : 'Add'}
                        emptyHint={lang === 'he' ? 'עדיין לא נבחרו חשבונות X.' : 'No X profiles added yet.'}
                        splitPattern={/[\n,\s]+/}
                        normalize={(raw) => {
                          const p = parseXHandleList(raw)[0];
                          return p ? `@${p}` : '';
                        }}
                      />
                    </Field>
                  )}
                  <Field label={t('Rule name')}>
                    <TextInput
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t('e.g. Morning summary')}
                      maxLength={65}
                      autoFocus
                    />
                  </Field>
                  {!xWatch && (
                    <Field
                      label={t('What should {assistant} do?', { assistant })}
                      hint={t('{assistant} automatically pulls from your connected apps and sources as needed.', { assistant })}
                    >
                      <TextArea value={promptTemplate} dir="auto" onChange={(e) => setPromptTemplate(e.target.value)} rows={3}
                        placeholder={t('Summarize tomorrow’s calendar, weather, and any open tasks.')} />
                    </Field>
                  )}
                  <Field label={t('When')} hint={schedule ? `${schedulePreview} · ${t('local time')}` : undefined}>
                    <select className="auto-select" value={when} onChange={(e) => pickWhen(e.target.value)}>
                      {PRESETS.map((p) => (
                        <option key={p.cron} value={p.cron}>
                          {p.label}
                        </option>
                      ))}
                      <option value={MANUAL}>{t('Only when I run it')}</option>
                      <option value={CUSTOM}>{t('Custom schedule…')}</option>
                    </select>
                  </Field>
                  {when === CUSTOM && (
                    <Field label={t('Schedule')} hint={`${schedulePreview} · cron`}>
                      <TextInput
                        value={schedule}
                        onChange={(e) => setSchedule(e.target.value)}
                        placeholder="0 9 * * *"
                        dir="ltr"
                        className="font-mono"
                      />
                    </Field>
                  )}

                  <details className="auto-advanced" open={showAdvanced} onToggle={(e) => setShowAdvanced(e.currentTarget.open)}>
                    <summary>
                      <span>{t('Advanced')}</span>
                      <small>
                        {!xWatch && (connectorIds.length === 0 ? t('Auto sources') : `${connectorIds.length} ${t('pinned')}`)}
                        {!xWatch && modelId ? ` · ${modelId.split(':').pop()}` : ''}
                      </small>
                    </summary>
                    <div className="auto-advanced__body">
                      <Field label={t('Description')} hint={t('Optional')}>
                        <TextInput value={description} dir="auto" onChange={(e) => setDescription(e.target.value)} />
                      </Field>
                      {when !== MANUAL && (
                        <Field label={t('Start from')} hint={t('Optional. Starts at the first matching time on or after this date.')}>
                          <TextInput type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                        </Field>
                      )}
                      {!xWatch && (
                        <>
                          <fieldset className="auto-source-options">
                            <legend>
                              {t('Sources')}
                              {connectorIds.length > 0 && (
                                <button type="button" className="auto-source-reset" onClick={() => setConnectorIds([])}>
                                  {t('Reset to Auto')}
                                </button>
                              )}
                            </legend>
                            <p className="auto-source-hint">
                              {connectorIds.length === 0
                                ? t('Auto: {assistant} chooses from your connected apps and Spaces automatically. Check specific sources only to pin them.', { assistant })
                                : t('Only the checked sources below will be gathered for this routine.')}
                            </p>
                            <div className="auto-source-list">
                              {[...new Set([...availableSourceIds, ...connectorIds])].map((id) => (
                                <label key={id}>
                                  <input type="checkbox" checked={connectorIds.includes(id)}
                                    onChange={(e) => setConnectorIds((current) => e.target.checked ? [...current, id] : current.filter((value) => value !== id))} />
                                  {connectorName(id, dynamicSourceNames)}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <Field label={t('Model')} hint={modelId ? t('If unavailable, the usual chain answers instead.') : t('The task rules in AI Models decide.')}>
                            <select className="auto-select" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                              <option value="">{t('Automatic')}</option>
                              {[...state.models.filter((m) => m.enabled), ...state.models.filter((m) => !m.enabled && m.id === modelId)].map((m) => (
                                <option key={m.id} value={m.id}>{m.displayName || m.id}</option>
                              ))}
                            </select>
                          </Field>
                          {(state.helpers || []).length > 0 && (
                            <Field label={t('Run by a helper')} hint={helperId ? t('Comes as this helper’s report and saves to its notebook.') : t('{assistant} runs it itself.', { assistant })}>
                              <select className="auto-select" value={helperId} onChange={(e) => setHelperId(e.target.value)}>
                                <option value="">{t('No helper')}</option>
                                {(state.helpers || []).map((h) => <option key={h.id} value={h.id}>{h.name} · {h.role}</option>)}
                              </select>
                            </Field>
                          )}
                        </>
                      )}
                      <label className="auto-enabled-option"><input type="checkbox" checked={enabled}
                        onChange={(e) => setEnabled(e.target.checked)} /> {t('Enable rule')}</label>
                    </div>
                  </details>
                  {formError && <p role="alert" className="auto-result auto-result--failed">{formError}</p>}
                </div>
                <div className="auto-modal__actions">
                  <Button type="submit" variant="primary" disabled={saving || (xWatch ? xHandles.length === 0 : !name.trim() || !promptTemplate.trim())}>
                    {saving ? t('Saving…') : editing ? t('Save changes') : t('Create routine')}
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

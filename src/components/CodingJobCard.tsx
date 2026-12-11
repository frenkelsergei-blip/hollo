import React, { useEffect, useState } from 'react';
import { Check, AlertCircle, Square, Loader2, GitBranch, CornerDownLeft, FolderMinus, PauseCircle, Package } from 'lucide-react';
import { parseUserPlugin, pluginScreenView } from '../../electron/engine/userPluginManifest';
import { reviewPlugin } from '../../electron/engine/pluginWizard';
import type { WorkshopPlugin } from '../../electron/engine/pluginWorkshop';
import type { CodingJob } from '../types/hollo';
import { MarkdownText } from './MarkdownText';
import { Button } from './ui';

export const TOOL_NAME: Record<CodingJob['tool'], string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  local: 'Local model',
};

const STATUS: Record<CodingJob['status'], { label: string; tone: string; icon: React.ElementType }> = {
  starting: { label: 'Starting', tone: 'run', icon: Loader2 },
  running: { label: 'Working', tone: 'run', icon: Loader2 },
  done: { label: 'Done', tone: 'ok', icon: Check },
  error: { label: 'Stopped with an error', tone: 'err', icon: AlertCircle },
  stopped: { label: 'Stopped', tone: 'off', icon: PauseCircle },
};

function elapsed(from: number, to = Date.now()): string {
  const s = Math.max(0, Math.round((to - from) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** A coding job as it happens: what it is doing now, then its summary, the changes and what's next. */
export const CodingJobCard: React.FC<{ job: CodingJob; compact?: boolean; /** Make a Space: what it made, without the agent's brief, branch and diff */ tidy?: boolean }> = ({ job, compact, tidy }) => {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [, tick] = useState(0);
  const live = job.status === 'running' || job.status === 'starting';
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [live]);

  const run = async (action: string, params: Record<string, unknown>) => {
    setBusy(action);
    setNote('');
    try {
      const r = await window.hollo?.executeConnector('projects', action, params);
      if (r && !r.ok) setNote(r.summary || 'That didn’t work.');
      if (action === 'continue_job' && r?.ok) setReply('');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const st = STATUS[job.status];
  const Icon = st.icon;
  const steps = tidy && !live ? [] : job.steps.filter((s) => s.kind !== 'text' || live).slice(compact || tidy ? -3 : -6);
  const canContinue = !live && (job.status === 'done' || job.status === 'stopped' || job.status === 'error');

  return (
    <div className="job-card" data-tone={st.tone} data-tidy={tidy ? 'true' : undefined}>
      <div className="job-card__head">
        <span className="job-card__glyph" aria-hidden><Icon size={15} strokeWidth={1.8} className={live ? 'animate-spin' : undefined} /></span>
        <div className="job-card__title">
          <strong>{tidy ? `${live ? 'Building with' : job.status === 'done' ? 'Built by' : st.label + ' ·'} ${TOOL_NAME[job.tool]}` : `${TOOL_NAME[job.tool]} · ${job.project}`}</strong>
          <small>
            {tidy ? '' : `${st.label} · `}{elapsed(job.startedAt, job.endedAt || Date.now())}
            {typeof job.costUsd === 'number' && job.costUsd > 0 ? ` · $${job.costUsd.toFixed(2)}` : ''}
            {job.turns > 1 ? ` · ${job.turns} rounds` : ''}
          </small>
          {!tidy && (job.model || job.reasoningEffort) && <small>{[job.model, job.reasoningEffort && `${job.reasoningEffort} effort`].filter(Boolean).join(' · ')}</small>}
        </div>
        {live && (
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('stop_job', { jobId: job.id })} icon={<Square size={12} />}>
            Stop
          </Button>
        )}
      </div>
      {!tidy && <p className="job-card__task" dir="auto">{job.task.length > 220 ? `${job.task.slice(0, 220)}…` : job.task}</p>}
      {job.branch && !tidy && (
        <div className="job-card__branch"><GitBranch size={12} /> <code>{job.branch}</code></div>
      )}
      {job.sessionId && !compact && !tidy && <div className="job-card__branch">Session <code>{job.sessionId}</code></div>}
      {steps.length > 0 && (
        <ol className="job-card__steps">
          {steps.map((s, i) => (
            <li key={`${s.at}-${i}`} data-kind={s.kind} dir="auto">{s.text}</li>
          ))}
        </ol>
      )}
      {job.summary && !live && (
        <div className="job-card__summary" dir="auto"><MarkdownText content={job.summary} /></div>
      )}
      {job.changes && !live && !tidy && <pre className="job-card__changes orion-scroll">{job.changes}</pre>}
      {job.project === 'Plugin workshop' && job.status === 'done' && <BuiltPlugins jobId={job.id} />}
      {canContinue && (
        <form className="job-card__reply" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) void run('continue_job', { jobId: job.id, message: reply }); }}>
          <input dir="auto" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Tell it what to do next…" aria-label="Next instruction" />
          <Button size="sm" variant="primary" type="submit" disabled={busy !== null || !reply.trim()} icon={busy === 'continue_job' ? <Loader2 size={12} className="animate-spin" /> : <CornerDownLeft size={12} />}>
            Continue
          </Button>
          {job.branch && !compact && !tidy && (
            <Button size="sm" variant="ghost" type="button" disabled={busy !== null} title="Removes the job’s folder. The branch and its commits stay." onClick={() => run('remove_worktree', { jobId: job.id })} icon={<FolderMinus size={12} />}>
              Clean up
            </Button>
          )}
        </form>
      )}
      {note && <p className="job-card__note" role="alert">{note}</p>}
    </div>
  );
};

/** "Calls x.com only, and only with the 19 actions above (GET /a, GET /b…)." without the list of paths:
 *  the paths are in the file (Show the file), and a long list of them buries the card. */
export function briefAccess(line: string | undefined): string {
  return (line || '').replace(/\s*\((?:GET|POST|PUT|PATCH|DELETE)\s[^]*\)\.?$/, '.');
}

/**
 * What a plugin build made, right on its card (in the chat and on the Make your own page): what it
 * adds and which sites it calls, and one button that installs it, turns it on and opens it.
 */
const BuiltPlugins: React.FC<{ jobId: string }> = ({ jobId }) => {
  const [plugins, setPlugins] = useState<WorkshopPlugin[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [installed, setInstalled] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [shown, setShown] = useState('');
  useEffect(() => {
    void window.hollo?.pluginBuildResults(jobId).then((r) => {
      setPlugins(r?.plugins || []);
      setProblems(r?.problems || []);
    }).catch(() => setPlugins([]));
    void window.hollo?.listPlugins?.().then((l) => setInstalled((l?.plugins || []).map((p) => p.id))).catch(() => undefined);
  }, [jobId]);
  if (!plugins) return null;
  if (!plugins.length) return problems.length ? <p className="job-card__note">{problems[0]}</p> : null;

  const install = async (p: WorkshopPlugin, view?: string) => {
    setBusy(p.id);
    setNote('');
    const r = await window.hollo?.installPlugin(p.json, { enable: true, screenHtml: p.screen }).catch(() => null);
    setBusy('');
    if (!r?.ok) {
      setNote(r?.error || 'Could not install it.');
      return;
    }
    setInstalled((ids) => [...ids, p.id]);
    await window.hollo?.reloadPlugins?.();
    // On the phone there's no Mac window to open: move this app instead
    if ((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__) window.dispatchEvent(new CustomEvent('orion:navigate', { detail: view || 'plugins' }));
    else void window.hollo?.openMainWindow(view || 'plugins');
  };

  return (
    <div className="job-card__built">
      {plugins.map((p) => {
        let parsed: ReturnType<typeof parseUserPlugin> | null = null;
        try {
          parsed = parseUserPlugin(JSON.parse(p.json), '');
        } catch {
          parsed = { error: 'Its plugin.json is not valid JSON.' };
        }
        if ('error' in parsed) {
          return <p key={p.id} className="job-card__note" role="alert">{p.id}: can’t be installed yet. {parsed.error}</p>;
        }
        const plugin = parsed.plugin;
        const review = reviewPlugin(plugin);
        const view = plugin.screen ? pluginScreenView(plugin.id) : undefined;
        const done = installed.includes(plugin.id);
        return (
          <div key={p.id} className="job-card__plugin">
            <div className="job-card__plugin-head">
              <Package size={15} strokeWidth={1.8} aria-hidden />
              <strong>{review.title}</strong>
              {done && <span className="job-card__plugin-tag">Installed</span>}
            </div>
            {plugin.description && <p dir="auto">{plugin.description}</p>}
            <ul>
              {review.adds.filter((a) => !a.startsWith('Chat action')).slice(0, 3).map((a) => <li key={a}>{a}</li>)}
              {plugin.http && <li>{plugin.http.actions.length} chat {plugin.http.actions.length === 1 ? 'action' : 'actions'}</li>}
              <li>{briefAccess(review.access[0])}</li>
            </ul>
            <div className="job-card__plugin-actions">
              {done ? (
                <Button size="sm" variant="primary" onClick={() => void window.hollo?.openMainWindow(view || 'plugins')}>{view ? 'Open it' : 'See it in Apps'}</Button>
              ) : (
                <Button size="sm" variant="primary" disabled={busy !== ''} icon={busy === p.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} onClick={() => void install(p, view)}>
                  {view ? 'Install and open' : 'Install and turn on'}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setShown(shown === p.id ? '' : p.id)}>{shown === p.id ? 'Hide the file' : 'Show the file'}</Button>
            </div>
            {shown === p.id && <pre className="job-card__changes orion-scroll">{p.json}</pre>}
            {!done && <p className="job-card__plugin-fine">{review.access.slice(1).filter((l) => !/Installed turned off/.test(l)).join(' ')}</p>}
          </div>
        );
      })}
      {note && <p className="job-card__note" role="alert">{note}</p>}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Check, AlertCircle, Square, Loader2, GitBranch, CornerDownLeft, FolderMinus, PauseCircle } from 'lucide-react';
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
export const CodingJobCard: React.FC<{ job: CodingJob; compact?: boolean }> = ({ job, compact }) => {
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
  const steps = job.steps.filter((s) => s.kind !== 'text' || live).slice(compact ? -3 : -6);
  const canContinue = !live && (job.status === 'done' || job.status === 'stopped' || job.status === 'error');

  return (
    <div className="job-card" data-tone={st.tone}>
      <div className="job-card__head">
        <span className="job-card__glyph" aria-hidden><Icon size={15} strokeWidth={1.8} className={live ? 'animate-spin' : undefined} /></span>
        <div className="job-card__title">
          <strong>{TOOL_NAME[job.tool]} · {job.project}</strong>
          <small>
            {st.label} · {elapsed(job.startedAt, job.endedAt || Date.now())}
            {typeof job.costUsd === 'number' && job.costUsd > 0 ? ` · $${job.costUsd.toFixed(2)}` : ''}
            {job.turns > 1 ? ` · ${job.turns} rounds` : ''}
          </small>
        </div>
        {live && (
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('stop_job', { jobId: job.id })} icon={<Square size={12} />}>
            Stop
          </Button>
        )}
      </div>
      <p className="job-card__task" dir="auto">{job.task.length > 220 ? `${job.task.slice(0, 220)}…` : job.task}</p>
      {job.branch && (
        <div className="job-card__branch"><GitBranch size={12} /> <code>{job.branch}</code></div>
      )}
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
      {job.changes && !live && <pre className="job-card__changes orion-scroll">{job.changes}</pre>}
      {canContinue && (
        <form className="job-card__reply" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) void run('continue_job', { jobId: job.id, message: reply }); }}>
          <input dir="auto" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Tell it what to do next…" aria-label="Next instruction" />
          <Button size="sm" variant="primary" type="submit" disabled={busy !== null || !reply.trim()} icon={busy === 'continue_job' ? <Loader2 size={12} className="animate-spin" /> : <CornerDownLeft size={12} />}>
            Continue
          </Button>
          {job.branch && !compact && (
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

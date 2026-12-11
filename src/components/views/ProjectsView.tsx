import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowDown, ArrowUp, Check, CircleDot, ExternalLink, EyeOff, FolderGit2, FolderPlus, GitBranch, Github, Loader2, Lock, MessageSquareText,
  Pencil, RefreshCw, Search, Sparkles, Wrench, X,
} from 'lucide-react';
import type { CodingJob, HolloAppState, ProjectInfo, ProjectJobRequest, ReasoningEffort } from '../../types/hollo';
import { Button, Page, PageHeader } from '../ui';
import { MarkdownText } from '../MarkdownText';
import { CodingJobCard, TOOL_NAME } from '../CodingJobCard';
import { useIsPhone } from '../../hooks/useIsPhone';

interface ProjectsData {
  projects: ProjectInfo[];
  otherLocal?: ProjectInfo[];
  githubOnly: ProjectInfo[];
  githubError?: string;
  tools: Record<string, boolean>;
}

function ago(t?: number): string {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : d < 45 ? `${d} days ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

const rtl = (s?: string) => (s && /^[^A-Za-z֐-׿]*[֐-׿]/.test(s) ? 'rtl' : 'auto');

const ProjectCard: React.FC<{ p: ProjectInfo; onOpen: () => void }> = ({ p, onOpen }) => {
  const running = p.jobs.find((j) => j.status === 'running' || j.status === 'starting');
  return (
    <button type="button" className="proj-card" onClick={onOpen}>
      <div className="proj-card__top">
        <span className="proj-card__glyph" aria-hidden><FolderGit2 size={16} strokeWidth={1.7} /></span>
        <strong className="proj-card__name">{p.name}</strong>
        {running && <span className="proj-chip" data-tone="run"><Loader2 size={11} className="animate-spin" /> {TOOL_NAME[running.tool]}</span>}
      </div>
      {p.summary && <p className="proj-card__summary" dir={rtl(p.summary)}>{p.summary}</p>}
      <div className="proj-card__chips">
        {p.branch && <span className="proj-chip"><GitBranch size={11} /> {p.branch}</span>}
        {p.changedFiles > 0 && <span className="proj-chip" data-tone="warn"><CircleDot size={11} /> {p.changedFiles} uncommitted</span>}
        {p.ahead > 0 && <span className="proj-chip" title="Commits not pushed yet"><ArrowUp size={11} /> {p.ahead}</span>}
        {p.behind > 0 && <span className="proj-chip" title="New commits on GitHub"><ArrowDown size={11} /> {p.behind}</span>}
        {p.github && <span className="proj-chip" data-tone="gh">{p.github.private ? <Lock size={11} /> : <Github size={11} />} GitHub{p.github.openIssues ? ` · ${p.github.openIssues} open` : ''}</span>}
        {!p.isGit && <span className="proj-chip" data-tone="off">Not a git project</span>}
      </div>
      {p.lastCommit && (
        <p className="proj-card__last" dir="auto"><span>{ago(p.lastCommitAt)}</span> {p.lastCommit}</p>
      )}
    </button>
  );
};

const ProjectDetail: React.FC<{
  p: ProjectInfo;
  jobs: CodingJob[];
  tools: Record<string, boolean>;
  onBack: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  models: HolloAppState['models'];
  localCodingModel: string;
  onApproveInChat: (task: string, request: ProjectJobRequest) => Promise<void>;
}> = ({ p, jobs, tools, onBack, onRefresh, refreshing, models, localCodingModel, onApproveInChat }) => {
  const phone = useIsPhone();
  const approveInChat = phone || Boolean((window as Window & { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const [question, setQuestion] = useState('');
  const [via, setVia] = useState('local');
  const [answer, setAnswer] = useState<{ text: string; ok: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const installed = (['claude', 'codex', 'antigravity', 'local'] as const).filter((t) => tools[t]);
  const [chosenTool, setTool] = useState<CodingJob['tool']>();
  const tool = chosenTool && installed.includes(chosenTool) ? chosenTool : installed[0];
  const [chosenModel, setChosenModel] = useState('');
  const [effort, setEffort] = useState<ReasoningEffort | ''>('');
  const offersEffort = tool === 'claude' || tool === 'codex';
  const modelOptions = new Map(models
    .filter((m) => m.enabled && m.provider === (tool === 'local' ? 'lmstudio' : tool))
    .map((m) => [m.modelName, m.displayName]));
  const selectedModel = modelOptions.has(chosenModel) ? chosenModel : '';
  const [task, setTask] = useState('');
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(p.name);
  const [rescanning, setRescanning] = useState(false);
  const [localSummary, setLocalSummary] = useState(p.summary || '');

  useEffect(() => {
    setDraftName(p.name);
    setLocalSummary(p.summary || '');
  }, [p.id, p.name, p.summary]);

  const saveRename = async () => {
    if (!draftName.trim()) return;
    await window.hollo?.executeConnector('projects', 'rename_project', { folder: p.folder, name: draftName.trim() });
    setRenaming(false);
    onRefresh();
  };

  const rescanNow = async () => {
    setRescanning(true);
    setNote('');
    try {
      const r = await window.hollo?.executeConnector('projects', 'rescan_project', { folder: p.folder });
      if (r?.ok && r.summary) {
        setLocalSummary(r.summary);
        onRefresh();
      } else {
        setNote(r?.summary || 'Could not re-analyze this project.');
      }
    } finally {
      setRescanning(false);
    }
  };

  const hideProject = async () => {
    await window.hollo?.executeConnector('projects', 'set_project_visibility', { folder: p.folder, visible: false });
    onRefresh();
    onBack();
  };

  const ask = async () => {
    if (!question.trim()) return;
    setAsking(true);
    setAnswer(null);
    try {
      const r = await window.hollo?.executeConnector('projects', 'ask_project', { project: p.folder, question, via });
      setAnswer({ text: r?.summary || 'No answer.', ok: Boolean(r?.ok) });
    } catch (err) {
      setAnswer({ text: err instanceof Error ? err.message : String(err), ok: false });
    } finally {
      setAsking(false);
    }
  };

  const start = async () => {
    if (!task.trim() || !tool) return;
    setNote('');
    setStarting(true);
    try {
      const request: ProjectJobRequest = {
        project: p.folder,
        tool,
        model: selectedModel || (tool === 'local' ? localCodingModel || undefined : undefined),
        reasoningEffort: offersEffort ? effort || undefined : undefined,
      };
      if (approveInChat) {
        await onApproveInChat(task.trim(), request);
        return;
      }
      const r = await window.hollo?.executeConnector('projects', 'start_job', { ...request, task: task.trim() });
      if (r?.ok) setTask('');
      setNote(r?.summary || '');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="proj-detail">
      <button type="button" className="proj-back" onClick={onBack}><ArrowLeft size={14} /> All projects</button>
      <div className="proj-detail__head">
        <div className="min-w-0">
          {renaming ? (
            <form onSubmit={(e) => { e.preventDefault(); void saveRename(); }} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                dir="auto"
                autoFocus
                style={{ fontSize: '1.15rem', fontWeight: 650, padding: '4px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}
              />
              <Button size="sm" variant="primary" type="submit" icon={<Check size={13} />}>Save</Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => { setRenaming(false); setDraftName(p.name); }} icon={<X size={13} />} />
            </form>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2>{p.name}</h2>
              <Button size="sm" variant="ghost" onClick={() => setRenaming(true)} title="Rename project" icon={<Pencil size={12} />}>Rename</Button>
              {p.isGit && <Button size="sm" variant="ghost" onClick={onRefresh} disabled={refreshing} icon={<RefreshCw size={12} />}>Refresh status</Button>}
              <Button size="sm" variant="ghost" onClick={() => void rescanNow()} disabled={rescanning} title="Re-analyze project with AI" icon={rescanning ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}>
                {rescanning ? 'Analyzing…' : 'Re-analyze'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void hideProject()} title="Hide from main Projects list" icon={<EyeOff size={12} />}>Hide</Button>
            </div>
          )}
          {localSummary && <p dir={rtl(localSummary)}>{localSummary}</p>}
          <div className="proj-card__chips">
            {p.folder && p.folder !== p.name && <span className="proj-chip" title="Local folder">{p.folder}</span>}
            {p.branch && <span className="proj-chip"><GitBranch size={11} /> {p.branch}</span>}
            {p.changedFiles > 0 && <span className="proj-chip" data-tone="warn"><CircleDot size={11} /> {p.changedFiles} uncommitted</span>}
            {p.ahead > 0 && <span className="proj-chip"><ArrowUp size={11} /> {p.ahead} to push</span>}
            {p.behind > 0 && <span className="proj-chip"><ArrowDown size={11} /> {p.behind} to pull</span>}
            {p.lastCommitAt && <span className="proj-chip">Last commit {ago(p.lastCommitAt)}</span>}
          </div>
          {p.isGit && (p.localChanges?.length ? (
            <details className="proj-local-changes">
              <summary>View local changes</summary>
              <pre className="job-card__changes orion-scroll" dir="ltr">{p.localChanges.join('\n')}</pre>
              <small>?? means untracked. Git groups new directories.</small>
            </details>
          ) : p.localChanges?.length === 0 ? <small className="proj-muted">Working tree is clean.</small>
            : <small className="proj-muted">Local changes could not be read. Refresh status to try again.</small>)}
        </div>
        {p.github && (
          <a className="proj-gh" href={p.github.url} target="_blank" rel="noreferrer"><Github size={14} /> {p.github.fullName} <ExternalLink size={12} /></a>
        )}
      </div>

      <section className="proj-panel">
        <h3><MessageSquareText size={15} /> Ask about it</h3>
        <form onSubmit={(e) => { e.preventDefault(); void ask(); }} className="proj-form">
          <textarea dir="auto" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What changed this week? Where is the login handled? What is left to do?" />
          <div className="proj-form__row">
            <label>
              Answer with
              <select value={via} onChange={(e) => setVia(e.target.value)}>
                <option value="local">Local model (summary of the project)</option>
                <option value="cloud">Prefer cloud (summary of the project)</option>
                {tools.claude && <option value="claude">Claude Code (reads the code)</option>}
                {tools.codex && <option value="codex">Codex (reads the code)</option>}
              </select>
            </label>
            <Button variant="primary" size="sm" type="submit" disabled={asking || !question.trim()} icon={asking ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}>
              {asking ? 'Reading…' : 'Ask'}
            </Button>
          </div>
        </form>
        {answer && <div className="proj-answer" data-ok={answer.ok ? 'true' : 'false'} dir="auto"><MarkdownText content={answer.text} /></div>}
      </section>

      <section className="proj-panel">
        <h3><Wrench size={15} /> Build something</h3>
        {installed.length === 0 ? (
          <p className="proj-muted">No coding agent is installed on this computer. Install Claude Code, Codex or Antigravity and it shows up here.</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void start(); }} className="proj-form">
            <textarea dir="auto" rows={3} value={task} onChange={(e) => setTask(e.target.value)} placeholder="Describe what to build or fix." />
            <div className="proj-form__row">
              <div className="proj-tools" role="radiogroup" aria-label="Agent">
                {installed.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={tool === t} data-on={tool === t ? 'true' : undefined} onClick={() => {
                    if (t === tool) return;
                    setTool(t);
                    setChosenModel('');
                    setEffort('');
                  }}>
                    {TOOL_NAME[t]}
                  </button>
                ))}
              </div>
            </div>
            {(modelOptions.size > 0 || offersEffort) && <div className="proj-form__row">
              {modelOptions.size > 0 && <label>
                Model
                <select value={selectedModel} onChange={(e) => setChosenModel(e.target.value)}>
                  <option value="">{tool === 'local' && localCodingModel ? `Default: ${localCodingModel}` : 'Agent default'}</option>
                  {[...modelOptions].map(([id, name]) => <option key={id} value={id}>{name || id}</option>)}
                </select>
              </label>}
              {offersEffort && <label>
                Effort
                <select value={effort} onChange={(e) => setEffort(e.target.value as ReasoningEffort | '')}>
                  <option value="">Agent default</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>}
            </div>}
            {tool === 'local' && <p className="proj-muted">Codex runs with LM Studio on this computer.</p>}
            {p.branch && <p className="proj-muted">The job starts from the current Git commit in a separate folder. It leaves your uncommitted changes in this folder.</p>}
            <div className="proj-form__row">
              <Button variant="primary" size="sm" type="submit" disabled={starting || !task.trim() || !p.path} icon={starting ? <Loader2 size={12} className="animate-spin" /> : undefined}>
                {approveInChat ? 'Review in chat' : 'Start'}
              </Button>
            </div>
          </form>
        )}
        {note && <p className="proj-muted" role="status">{note}</p>}
      </section>

      {jobs.length > 0 && (
        <section className="proj-panel">
          <h3>Jobs</h3>
          <div className="proj-jobs">
            {jobs.map((j) => <CodingJobCard key={j.id} job={j} />)}
          </div>
        </section>
      )}
    </div>
  );
};

/** The Projects plugin: every project on this computer and on GitHub, with status, questions and coding jobs. */
export const ProjectsView: React.FC<{ state: HolloAppState; onApproveInChat: (task: string, request: ProjectJobRequest) => Promise<void> }> = ({ state, onApproveInChat }) => {
  const [data, setData] = useState<ProjectsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const r = await window.hollo?.executeConnector('projects', 'list_projects', { refresh });
      if (id !== requestId.current) return;
      if (r?.ok) setData(r.data as ProjectsData);
      else setError(r?.summary || 'Could not read your projects.');
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const refreshVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', refreshVisible);
    return () => document.removeEventListener('visibilitychange', refreshVisible);
  }, [load]);
  // A job starting or ending changes a project's status: read it again then
  const jobKey = (state.codingJobs || []).map((j) => `${j.id}:${j.status}`).join(',');
  useEffect(() => {
    if (data) void load();
  }, [jobKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const match = (p: ProjectInfo) => !q || [p.name, p.folder, p.summary, p.github?.fullName].some((s) => s?.toLowerCase().includes(q));
  const projects = useMemo(() => (data?.projects || []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherLocal = useMemo(() => (data?.otherLocal || []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const githubOnly = useMemo(() => (data?.githubOnly || []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = data?.projects.find((p) => p.id === openId);
  const running = (state.codingJobs || []).filter((j) => j.status === 'running' || j.status === 'starting');

  const includeLocal = async (folder: string) => {
    await window.hollo?.executeConnector('projects', 'set_project_visibility', { folder, visible: true });
    void load();
  };

  if (open) {
    return (
      <Page className="proj-page">
        {error && <p className="proj-muted" role="alert">{error}</p>}
        <ProjectDetail p={open} tools={data?.tools || {}} jobs={(state.codingJobs || []).filter((j) => j.projectPath === open.path)}
          onBack={() => setOpenId(null)} onRefresh={() => void load()} refreshing={loading}
          models={state.models} localCodingModel={String(state.connectorConfigs?.projects?.localModel || '').trim()} onApproveInChat={onApproveInChat} />
      </Page>
    );
  }

  return (
    <Page wide className="proj-page">
      <PageHeader
        title="Projects"
        subtitle={data ? `${data.projects.length} on this computer${data.githubOnly.length ? ` · ${data.githubOnly.length} more on GitHub` : ''}${running.length ? ` · ${running.length} job${running.length > 1 ? 's' : ''} running` : ''}` : 'Your projects on this computer and on GitHub'}
        actions={
          <Button size="sm" variant="ghost" onClick={() => void load(true)} disabled={loading} icon={<RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />}>
            Refresh
          </Button>
        }
      />
      <label className="proj-search">
        <Search size={14} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a project" aria-label="Find a project" />
      </label>
      {error && <p className="proj-muted" role="alert">{error}</p>}
      {running.length > 0 && (
        <div className="proj-jobs">
          {running.map((j) => <CodingJobCard key={j.id} job={j} compact />)}
        </div>
      )}
      {loading && !data ? (
        <div className="proj-grid" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="proj-card proj-card--ghost"><i /><i /><i /></div>)}</div>
      ) : projects.length === 0 && !error ? (
        <p className="proj-muted">{q ? 'No project matches.' : 'No projects yet. Set your projects folder in Settings → Brain.'}</p>
      ) : (
        <div className="proj-grid">
          {projects.map((p) => <ProjectCard key={p.id} p={p} onOpen={() => { setOpenId(p.id); void load(); }} />)}
        </div>
      )}
      {otherLocal.length > 0 && (
        <details className="proj-gh-only" open={Boolean(q)}>
          <summary style={{ cursor: 'pointer', fontWeight: 650, fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <FolderPlus size={14} /> Other local folders ({otherLocal.length}) — click Add to track in Projects
          </summary>
          <ul>
            {otherLocal.slice(0, 50).map((p) => (
              <li key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '6px 0' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <FolderGit2 size={13} />
                  <strong>{p.folder}</strong>
                  {p.remote && <small style={{ opacity: 0.7 }}>{p.remote}</small>}
                </span>
                <Button size="sm" variant="ghost" onClick={() => void includeLocal(p.folder)} icon={<FolderPlus size={12} />}>Add</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {(githubOnly.length > 0 || data?.githubError) && (
        <section className="proj-gh-only">
          <h3><Github size={14} /> Only on GitHub</h3>
          {data?.githubError && <p className="proj-muted">{data.githubError}</p>}
          <ul>
            {githubOnly.slice(0, 40).map((p) => (
              <li key={p.id}>
                <a href={p.github!.url} target="_blank" rel="noreferrer">
                  {p.github!.private ? <Lock size={11} /> : <Github size={11} />} <strong>{p.github!.fullName}</strong>
                  {p.summary && <span dir="auto">{p.summary}</span>}
                  <small>{ago(p.lastCommitAt)}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
};

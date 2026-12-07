/**
 * Help: everything Hollo can do and what each feature needs, every plugin and connection with its
 * status and how to connect it, and a helper that answers "how do I…?" from the user guide and the
 * plugin guide. A plugin that doesn't exist yet can be written in a sentence (a manifest, by the AI
 * on this computer) or built by a coding agent (Claude Code, Codex…) in the plugin workshop; both
 * end in the same review, and nothing is installed until you press Install.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, BookOpen, Bot, Hammer, LifeBuoy, Package, Plug, Puzzle, Search, Server, Sparkles, Wand2,
} from 'lucide-react';
import type { CodingJob, ConnectorSummary, HelpAction, HelpTurn, HolloAppState, NavView, PluginList } from '../../types/hollo';
import { CONNECT_HOW, featureState, HELP_FEATURES, HELP_PLACES, type HelpFeature } from '../../../electron/engine/helpCenter';
import { pluginStatuses, type PluginStatus } from '../../../electron/engine/plugins';
import { PLUGIN_CATALOG } from '../../../electron/engine/pluginCatalog';
import type { WorkshopResults } from '../../../electron/engine/pluginWorkshop';
import { BUILTIN_PLUGINS } from '../../../electron/engine/plugins';
import { extensionPlugins } from '../../extensions';
import { Button, Page, PageHeader, TextArea } from '../ui';
import { Chip, IC, ICs, Note, Panel, Row, Rows, Segmented, Toggle } from '../settings/SettingsKit';
import { PluginEditor, type Editor } from '../settings/PluginSettings';
import { CodingJobCard, TOOL_NAME } from '../CodingJobCard';
import { MarkdownText } from '../MarkdownText';
import { assistantNameOf } from '../../utils/assistantName';
import '../../styles/help.css';

type Tab = 'features' | 'plugins' | 'build';
type Section = { heading: string; doc: string; text: string };
type Turn = HelpTurn & { actions?: HelpAction[]; sections?: Section[]; error?: boolean };

const SUGGESTIONS = ['How do I add a plugin?', 'Connect my Google Calendar', 'Use Hollo from my phone', 'Make Hollo talk in Hebrew'];
const BUILD_EXAMPLES = [
  'Show Premier League results in Discover',
  'Tell me when my GitHub pull requests get a review',
  'Look up words in the Free Dictionary API',
  'Read the CSV files in my Downloads folder and answer questions about them',
];

const ALL_BUILTIN = [...BUILTIN_PLUGINS, ...extensionPlugins()];

function pluginChip(p: PluginStatus) {
  if (p.active) return <Chip tone="sage" dot>On</Chip>;
  if (p.enabled) return <Chip tone="sand" dot title={p.note}>{p.waitingShort ? `Needs ${p.waitingShort}` : 'Waiting'}</Chip>;
  return <Chip dot>Off</Chip>;
}

function connectorChip(c: ConnectorSummary) {
  if (!c.enabled) return <Chip dot>Off</Chip>;
  if (c.status === 'online') return <Chip tone="sage" dot>Connected</Chip>;
  if (c.status === 'error') return <Chip tone="rose" dot title={c.statusDetail}>Problem</Chip>;
  return <Chip tone="sand" dot title={c.statusDetail}>Needs setup</Chip>;
}

/** Where a plugin is set up when it is waiting for its source. */
const pluginPlace = (id: string): string => (id === 'needs-you' ? 'settings:private' : id === 'mac-apps' ? 'connections' : id === 'projects' ? 'settings:brain' : 'settings:plugins');

export const HelpView: React.FC<{
  state: HolloAppState;
  connectors: ConnectorSummary[];
  phone?: boolean;
  onNavigate: (view: NavView) => void;
  /** Say something in the main chat (a "Try it" line) */
  onTry: (text: string) => void;
}> = ({ state, connectors, phone, onNavigate, onTry }) => {
  const assistant = assistantNameOf(state);
  const [tab, setTab] = useState<Tab>('features');
  const [filter, setFilter] = useState('');
  const [info, setInfo] = useState<{ platform: string; codingAgents: string[] } | null>(null);
  const [list, setList] = useState<PluginList | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [message, setMessage] = useState('');
  const [buildText, setBuildText] = useState('');
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.hollo?.helpInfo?.().then(setInfo).catch(() => undefined);
  }, []);
  const refreshPlugins = () => void window.hollo?.listPlugins?.().then(setList).catch(() => undefined);
  useEffect(() => {
    refreshPlugins();
  }, [state.plugins]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (editor) editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editor]);

  const plugins = Array.isArray(list?.plugins) ? list!.plugins : pluginStatuses(state, ALL_BUILTIN);
  const available = PLUGIN_CATALOG.filter((e) => !plugins.some((p) => p.id === e.manifest.id));
  const platform = info?.platform || state.hostPlatform;
  const ctx = {
    platform,
    activePlugins: plugins.filter((p) => p.active).map((p) => p.id),
    enabledConnectors: connectors.filter((c) => c.enabled).map((c) => c.id),
    codingAgents: info?.codingAgents || [],
  };
  const q = filter.trim().toLowerCase();
  const match = (...texts: Array<string | undefined>) => !q || texts.some((t) => t?.toLowerCase().includes(q));
  const features = HELP_FEATURES.filter((f) => featureState(f, ctx).supported && match(f.title, f.summary, f.howTo, ...f.keywords));

  const installFromCatalog = (id: string) => {
    const e = PLUGIN_CATALOG.find((x) => x.manifest.id === id);
    if (!e) return;
    setTab('plugins');
    setEditor({ from: 'catalog', json: JSON.stringify(e.manifest, null, 2) });
  };
  const startBuild = (text: string) => {
    setTab('build');
    setBuildText(text);
  };
  const runAction = (a: HelpAction) => {
    if (a.kind === 'open') onNavigate(a.view as NavView);
    else if (a.kind === 'install') installFromCatalog(a.id);
    else if (a.kind === 'build') startBuild('');
    else onTry(a.text);
  };

  return (
    <Page wide className="help-page">
      <PageHeader eyebrow="Help" title={`What ${assistant} can do`} subtitle="Every feature, every plugin and how to connect it. Ask anything below: the answer comes from the guides and what you have set up." />

      <HelpChat assistant={assistant} connectors={connectors} onAction={runAction} onBuild={startBuild} />

      <div className="help-bar">
        <Segmented<Tab>
          value={tab}
          onChange={(t) => { setTab(t); setEditor(null); }}
          label="Help sections"
          options={[
            { id: 'features', label: 'What it can do' },
            { id: 'plugins', label: 'Plugins & connections' },
            { id: 'build', label: 'Build a plugin' },
          ]}
        />
        {tab !== 'build' && (
          <label className="help-filter">
            <Search size={16} strokeWidth={1.7} />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter features and plugins" dir="auto" />
          </label>
        )}
      </div>

      {message && <Note tone="sage">{message}</Note>}

      {tab === 'features' && (
        <div className="help-grid">
          {features.map((f) => (
            <FeatureCard key={f.id} f={f} ready={featureState(f, ctx).ready} onNavigate={onNavigate} onTry={onTry} />
          ))}
          {!features.length && <Note>Nothing matches “{filter}”. Ask the question above instead.</Note>}
        </div>
      )}

      {tab === 'plugins' && (
        <>
          {editor && (
            <div ref={editorRef}>
              <PluginEditor editor={editor} onClose={() => setEditor(null)} onInstalled={(msg) => { setEditor(null); setMessage(msg); void window.hollo?.reloadPlugins().then(refreshPlugins); }} />
            </div>
          )}
          <Panel title="Plugins" description="Built-in plugins and the ones you added. A plugin shows only when it is on and what it needs is connected.">
            <Rows>
              {plugins.filter((p) => match(p.name, p.description)).map((p) => (
                <Row key={p.id} icon={p.source === 'user' ? <Package {...IC} /> : <Puzzle {...IC} />} tone={p.active ? 'sage' : p.enabled ? 'sand' : 'plain'}
                  title={<>{p.name} <span className="pm-meta">{p.source === 'user' ? 'Installed' : 'Built-in'}</span></>}
                  hint={<>{p.description}{p.enabled && !p.available ? <><br /><em className="help-how">How to connect: {p.note}</em></> : null}</>}>
                  {pluginChip(p)}
                  {p.enabled && !p.available && (
                    <Button size="sm" variant="ghost" onClick={() => onNavigate(HELP_PLACES[pluginPlace(p.id)].view as NavView)}>Set up</Button>
                  )}
                  {!phone && <Toggle checked={p.enabled} onChange={(v) => void window.hollo?.setPluginEnabled(p.id, v).then(refreshPlugins)} label={`Turn ${p.name} on or off`} />}
                </Row>
              ))}
            </Rows>
          </Panel>
          {available.length > 0 && (
            <Panel title="Ready to install" description="Plugins that come with Hollo. Install shows what each one adds and which site it may call first; it starts turned off.">
              <Rows>
                {available.filter((e) => match(String(e.manifest.name), String(e.manifest.description))).map((e) => (
                  <Row key={String(e.manifest.id)} icon={<Package {...IC} />} title={String(e.manifest.name)} hint={String(e.manifest.description)}>
                    {phone ? <Chip>On your computer</Chip> : <Button size="sm" variant="ghost" onClick={() => installFromCatalog(String(e.manifest.id))}>Install</Button>}
                  </Row>
                ))}
              </Rows>
            </Panel>
          )}
          <Panel title="Connections" description="How Hollo reaches your apps and services. Each one is set up and tested in Connections."
            aside={<Button size="sm" variant="ghost" icon={<Plug {...ICs} />} onClick={() => onNavigate('connections')}>Open Connections</Button>}>
            <Rows>
              {connectors.filter((c) => c.category !== 'mcp' && match(c.name, c.description)).map((c) => (
                <Row key={c.id} icon={<Plug {...IC} />} tone={c.enabled && c.status === 'online' ? 'sage' : c.enabled ? 'sand' : 'plain'} title={c.name}
                  hint={<>{c.description}{!(c.enabled && c.status === 'online') && <><br /><em className="help-how">How to connect: {CONNECT_HOW[c.id] || c.statusDetail || 'Open it in Connections and fill in its settings.'}</em></>}</>}>
                  {connectorChip(c)}
                </Row>
              ))}
              {!connectors.length && <Note>Connections are loading…</Note>}
            </Rows>
          </Panel>
          <Panel title="More ways to add" description="Beyond the list above.">
            <Rows>
              <Row icon={<Server {...IC} />} title="An MCP server" hint="Tools from the Model Context Protocol ecosystem: GitHub, files, databases, browsers. Connections → Add MCP server, then Discover tools.">
                <Button size="sm" variant="ghost" onClick={() => onNavigate('connections')}>Add one</Button>
              </Row>
              <Row icon={<Wand2 {...IC} />} title="Describe it, or have an agent build it" hint="Say what you want in a sentence. Hollo writes a plugin, or a coding agent builds one with code.">
                <Button size="sm" variant="ghost" onClick={() => startBuild('')}>Build a plugin</Button>
              </Row>
              <Row icon={<BookOpen {...IC} />} title="A plugin file someone shared" hint="Settings → Plugins → Install from file shows the same review first.">
                <Button size="sm" variant="ghost" onClick={() => onNavigate('settings:plugins')}>Open Plugins</Button>
              </Row>
            </Rows>
          </Panel>
        </>
      )}

      {tab === 'build' && (
        <BuildPlugin state={state} phone={phone} agents={info?.codingAgents || []} text={buildText} setText={setBuildText}
          onNavigate={onNavigate} onInstalled={(msg) => { setMessage(msg); void window.hollo?.reloadPlugins().then(refreshPlugins); }} />
      )}
    </Page>
  );
};

function FeatureCard({ f, ready, onNavigate, onTry }: { f: HelpFeature; ready: boolean; onNavigate: (v: NavView) => void; onTry: (t: string) => void }) {
  const place = f.place ? HELP_PLACES[f.place] : undefined;
  return (
    <article className="help-card" data-ready={ready ? 'true' : undefined}>
      <header>
        <h3>{f.title}</h3>
        {ready ? <Chip tone="sage" dot>Ready</Chip> : <Chip tone="sand" dot>Needs setup</Chip>}
      </header>
      <p>{f.summary}</p>
      {!ready && f.howTo && <p className="help-how">{f.howTo}</p>}
      {ready && f.tryIt.length > 0 && (
        <div className="help-try">
          <span>Try</span>
          {f.tryIt.slice(0, 2).map((t) => (
            <button key={t} type="button" className="dash-chip" onClick={() => onTry(t)} title="Say this in the chat">{t}</button>
          ))}
        </div>
      )}
      {place && (
        <button type="button" className="pm-link help-card__go" onClick={() => onNavigate(place.view as NavView)}>
          {ready ? place.label : place.label.replace(/^Open /, 'Set up in ')}
        </button>
      )}
    </article>
  );
}

/** The helper: questions answered from the guides and what is set up, with buttons to act. */
function HelpChat({ assistant, connectors, onAction, onBuild }: { assistant: string; connectors: ConnectorSummary[]; onAction: (a: HelpAction) => void; onBuild: (text: string) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length, busy]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setInput('');
    const history: HelpTurn[] = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: 'user', text }]);
    setBusy(true);
    const res = await window.hollo?.helpAsk(text, history, connectors.map((c) => ({ id: c.id, name: c.name, enabled: c.enabled, status: c.status }))).catch((e) => ({ ok: false as const, error: String(e) }));
    setBusy(false);
    if (res?.ok && res.text) setTurns((t) => [...t, { role: 'assistant', text: res.text!, actions: res.actions, sections: res.sections }]);
    else setTurns((t) => [...t, { role: 'assistant', text: res?.error || 'Something went wrong. Try again.', error: true, sections: res && 'sections' in res ? res.sections : undefined }]);
  };
  const lastQuestion = [...turns].reverse().find((t) => t.role === 'user')?.text || '';

  return (
    <section className="help-ask" aria-label={`Ask ${assistant}`}>
      <div className="help-ask__head">
        <span className="help-ask__icon"><LifeBuoy size={20} strokeWidth={1.7} /></span>
        <div>
          <h2>Ask {assistant} how</h2>
          <p>How to use something, connect an app, or add a plugin. {assistant} knows what you have set up.</p>
        </div>
      </div>
      {turns.length > 0 && (
        <div className="help-thread">
          {turns.map((t, i) => (
            <div key={i} className={`help-msg help-msg--${t.role}`} data-error={t.error ? 'true' : undefined}>
              {t.role === 'user' ? <p dir="auto">{t.text}</p> : <div dir={/[\u0590-\u05FF\u0600-\u06FF]/.test(t.text) ? 'rtl' : 'auto'}><MarkdownText content={t.text} /></div>}
              {t.actions && t.actions.length > 0 && (
                <div className="help-actions">
                  {t.actions.map((a, j) => (
                    <Button key={j} size="sm" variant={a.kind === 'build' || a.kind === 'install' ? 'primary' : 'ghost'}
                      icon={a.kind === 'build' ? <Hammer {...ICs} /> : a.kind === 'install' ? <Package {...ICs} /> : a.kind === 'try' ? <Sparkles {...ICs} /> : undefined}
                      onClick={() => (a.kind === 'build' ? onBuild(lastQuestion) : onAction(a))}>
                      {a.kind === 'open' ? a.label : a.kind === 'install' ? `Install ${PLUGIN_CATALOG.find((e) => e.manifest.id === a.id)?.manifest.name ?? a.id}` : a.kind === 'build' ? 'Build this plugin' : `Try “${a.text}”`}
                    </Button>
                  ))}
                </div>
              )}
              {t.sections && t.sections.length > 0 && (
                <details className="help-sources" open={t.error}>
                  <summary>From the {t.sections.length === 1 ? 'guide' : 'guides'}: {t.sections.map((s) => s.heading).join(' · ')}</summary>
                  {t.sections.map((s) => (
                    <div key={s.heading} className="help-source">
                      <h4>{s.heading} <span>({s.doc})</span></h4>
                      <MarkdownText content={s.text} />
                    </div>
                  ))}
                </details>
              )}
            </div>
          ))}
          {busy && <div className="help-msg help-msg--assistant help-msg--busy"><span /><span /><span /></div>}
          <div ref={endRef} />
        </div>
      )}
      <form className="help-input" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={`e.g. how do I connect Telegram?`} dir="auto" disabled={busy} aria-label={`Ask ${assistant} a how-to question`} />
        <button type="submit" disabled={busy || !input.trim()} aria-label="Ask"><ArrowUp size={18} strokeWidth={2} /></button>
      </form>
      {turns.length === 0 && (
        <div className="help-suggest">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="dash-chip" onClick={() => void ask(s)}>{s}</button>
          ))}
        </div>
      )}
    </section>
  );
}

const isWorkshopJob = (j: CodingJob) => j.project === 'Plugin workshop';

/** Build a plugin: in a sentence (a manifest), or by a coding agent (a manifest or an MCP server). */
function BuildPlugin({ state, phone, agents, text, setText, onNavigate, onInstalled }: {
  state: HolloAppState; phone?: boolean; agents: string[]; text: string; setText: (t: string) => void;
  onNavigate: (v: NavView) => void; onInstalled: (msg: string) => void;
}) {
  const [editor, setEditor] = useState<Editor>(null);
  const [tool, setTool] = useState<string>('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [results, setResults] = useState<WorkshopResults | null>(null);
  const [serverNote, setServerNote] = useState('');
  const jobs = (state.codingJobs || []).filter(isWorkshopJob);
  const job = jobs.find((j) => j.id === jobId) || jobs[0];
  const running = job && (job.status === 'running' || job.status === 'starting');
  const chosen = tool || agents[0] || '';

  // When the job's turn ends, see what it made
  const doneKey = job && !running ? `${job.id}:${job.endedAt}` : '';
  useEffect(() => {
    setResults(null);
    if (!doneKey || !job) return;
    void window.hollo?.pluginBuildResults(job.id).then(setResults).catch(() => undefined);
  }, [doneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const build = async () => {
    setError('');
    setStarting(true);
    const r = await window.hollo?.buildPlugin(text, (chosen || undefined) as 'claude' | 'codex' | 'antigravity' | 'local' | undefined).catch((e) => ({ ok: false, summary: String(e), jobId: undefined }));
    setStarting(false);
    if (r?.ok && r.jobId) setJobId(r.jobId);
    else setError(r?.summary || 'Could not start the job.');
  };
  const installServer = async (serverId: string, name: string) => {
    if (!job) return;
    const r = await window.hollo?.installBuiltServer(job.id, serverId);
    if (!r?.ok) setServerNote(r?.error || 'Could not add it.');
    else setServerNote(`Added “${name}” to Connections → MCP servers.${r.needsKeys?.length ? ` Fill in ${r.needsKeys.join(', ')} there,` : ''} then press Discover tools to use it.`);
  };

  if (phone) return <Note>Plugins are built on your computer. Open Help there to describe one.</Note>;

  return (
    <>
      <Panel title="Describe the plugin you want" description="Say what it should do, in any language. Then pick how to make it.">
        <TextArea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. show Premier League results in Discover" aria-label="What the plugin should do" dir="auto" />
        <div className="help-suggest">
          {BUILD_EXAMPLES.map((x) => (
            <button key={x} type="button" className="dash-chip" onClick={() => setText(x)}>{x}</button>
          ))}
        </div>
      </Panel>

      <div className="help-ways">
        <section className="help-way">
          <h3><Sparkles {...ICs} /> Write it now</h3>
          <p>The AI on this computer writes a plugin file in about a minute. Good for Discover topics and actions on one public web API. No code runs.</p>
          <Button size="sm" variant="ghost" disabled={text.trim().length < 8} onClick={() => setEditor({ from: 'ai', json: '', describe: true, description: text })}>Write it</Button>
        </section>
        <section className="help-way">
          <h3><Bot {...ICs} /> Build it with a coding agent</h3>
          <p>A coding agent builds it in Hollo’s plugin workshop, on its own branch: a plugin file, or a small MCP server when it needs code (logic, several sites, files on this computer). You review it before anything is installed.</p>
          {agents.length ? (
            <div className="help-way__row">
              {agents.length > 1 && (
                <select className="orion-input help-select" value={chosen} onChange={(e) => setTool(e.target.value)} aria-label="Coding agent">
                  {agents.map((a) => <option key={a} value={a}>{TOOL_NAME[a as CodingJob['tool']] || a}</option>)}
                </select>
              )}
              <Button size="sm" variant="primary" icon={<Hammer {...ICs} />} disabled={text.trim().length < 8 || starting || Boolean(running)} onClick={() => void build()}>
                {starting ? 'Starting…' : `Build with ${TOOL_NAME[chosen as CodingJob['tool']] || 'the agent'}`}
              </Button>
            </div>
          ) : (
            <Note tone="sand">
              No coding agent found on this computer. Install Claude Code or Codex (or set its path), then come back.{' '}
              <button type="button" className="pm-link" onClick={() => onNavigate('settings:models')}>Settings → AI models</button>
            </Note>
          )}
        </section>
      </div>

      {error && <Note tone="rose">{error}</Note>}

      {job && (
        <Panel title="Plugin workshop" description={`The latest build. Jobs work in a separate folder and never change Hollo until you install.`}>
          <CodingJobCard job={job} />
          {results && (results.plugins.length > 0 || results.servers.length > 0) && (
            <Rows>
              {results.plugins.map((p) => (
                <Row key={p.id} icon={<Package {...IC} />} tone="sage" title={<>Plugin <span className="pm-meta">{p.id}</span></>} hint="A plugin file. Review shows what it adds and which site it may call.">
                  <Button size="sm" variant="primary" onClick={() => setEditor({ from: 'built', json: p.json })}>Review & install</Button>
                </Row>
              ))}
              {results.servers.map((s) => (
                <Row key={s.id} icon={<Server {...IC} />} tone="lilac" title={<>MCP server: {s.name}</>} hint={<>{s.description}{s.env.length ? ` Needs: ${s.env.join(', ')}.` : ''} Runs on the Node.js inside Hollo; each of its actions waits for your OK. Files: {s.dir}</>}>
                  <Button size="sm" variant="primary" onClick={() => void installServer(s.id, s.name)}>Add to Connections</Button>
                </Row>
              ))}
            </Rows>
          )}
          {results && !results.plugins.length && !results.servers.length && !running && (
            <Note tone="sand">The agent didn’t leave a plugin this time. Continue the job in the chat with more detail, or describe it again.</Note>
          )}
          {results?.problems.map((p) => <Note key={p} tone="rose">{p}</Note>)}
          {serverNote && (
            <Note tone="sage">
              {serverNote} <button type="button" className="pm-link" onClick={() => onNavigate('connections')}>Open Connections</button>
            </Note>
          )}
        </Panel>
      )}
      {editor && <PluginEditor editor={editor} onClose={() => setEditor(null)} onInstalled={(msg) => { setEditor(null); onInstalled(msg); }} />}
    </>
  );
}

export default HelpView;

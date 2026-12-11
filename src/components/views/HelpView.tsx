/**
 * Help: everything Hollo can do and what each feature needs, every plugin and connection with its
 * status and how to connect it, and a helper that answers "how do I…?" from the user guide and the
 * plugin guide. A plugin that doesn't exist yet can be written in a sentence (a manifest, by the AI
 * on this computer) or built by a coding agent (Claude Code, Codex…) in the plugin workshop; both
 * end in the same review, and nothing is installed until you press Install.
 */
import React, { useEffect, useRef, useState } from 'react';
import { reportUrl } from '../ErrorBoundary';
import {
  ArrowUp, BookOpen, Hammer, LifeBuoy, Package, Plug, Puzzle, Search, Server, Sparkles, Wand2,
} from 'lucide-react';
import type { ConnectorSummary, HelpAction, HelpTurn, HolloAppState, NavView, PluginList } from '../../types/hollo';
import { CONNECT_HOW, featureState, HELP_FEATURES, HELP_PLACES, type HelpFeature } from '../../../electron/engine/helpCenter';
import { pluginStatuses, type PluginStatus } from '../../../electron/engine/plugins';
import { PLUGIN_CATALOG } from '../../../electron/engine/pluginCatalog';
import { BUILTIN_PLUGINS } from '../../../electron/engine/plugins';
import { extensionPlugins } from '../../extensions';
import { Button, Page, PageHeader } from '../ui';
import { Chip, IC, ICs, Note, Panel, Row, Rows, Segmented, Toggle } from '../settings/SettingsKit';
import { PluginEditor, type Editor } from '../settings/PluginSettings';
import { PluginWizard } from '../settings/PluginWizard';
import { openPluginsPage } from '../settings/PluginSettings';
import { MarkdownText } from '../MarkdownText';
import { assistantNameOf } from '../../utils/assistantName';
import { useI18n } from '../../i18n';
import '../../styles/help.css';

type Tab = 'features' | 'plugins' | 'build';
type Section = { heading: string; doc: string; text: string };
type Turn = HelpTurn & { actions?: HelpAction[]; sections?: Section[]; error?: boolean };

const SUGGESTIONS = ['How do I add an app?', 'Connect my Google Calendar', 'Use Hollo from my phone', 'Make Hollo talk in Hebrew'];

const allBuiltin = () => [...BUILTIN_PLUGINS, ...extensionPlugins()];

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

  const plugins = Array.isArray(list?.plugins) ? list!.plugins : pluginStatuses(state, allBuiltin());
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

  const { t } = useI18n();
  return (
    <Page wide className="help-page">
      <PageHeader
        eyebrow={t('Help')}
        title={t('What {assistant} can do', { assistant })}
        subtitle={t('Every feature, every plugin and how to connect it. Ask anything below: the answer comes from the guides and what you have set up.')}
      />

      <HelpChat assistant={assistant} connectors={connectors} onAction={runAction} onBuild={startBuild} />

      <div className="help-bar">
        <Segmented<Tab>
          value={tab}
          onChange={(t) => { setTab(t); setEditor(null); }}
          label="Help sections"
          options={[
            { id: 'features', label: 'What it can do' },
            { id: 'plugins', label: 'Apps & connections' },
            { id: 'build', label: 'Make an app' },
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
          <Panel title="Apps" description="The apps that came with Hollo and the ones you added. An app shows only when it is on and what it needs is connected.">
            <Rows>
              {plugins.filter((p) => match(p.name, p.description)).map((p) => (
                <Row key={p.id} icon={p.source === 'user' ? <Package {...IC} /> : <Puzzle {...IC} />} tone={p.active ? 'sage' : p.enabled ? 'sand' : 'plain'}
                  title={<>{p.name} <span className="pm-meta">{p.source === 'user' ? (p.personal ? 'Yours' : 'From the Gallery') : p.source === 'personal' ? 'From a file' : 'Came with Hollo'}</span></>}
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
            <Panel title="In the Gallery" description="Apps from the Hollo team. Add shows what each one adds and which site it may call first.">
              <Rows>
                {available.filter((e) => match(String(e.manifest.name), String(e.manifest.description))).map((e) => (
                  <Row key={String(e.manifest.id)} icon={<Package {...IC} />} title={String(e.manifest.name)} hint={String(e.manifest.description)}>
                    {phone ? <Chip>On your computer</Chip> : <Button size="sm" variant="ghost" onClick={() => installFromCatalog(String(e.manifest.id))}>Add</Button>}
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
              <Row icon={<Wand2 {...IC} />} title="Describe it, or have an agent build it" hint="Say what you want in a sentence. Hollo makes the app, or a coding agent builds one with code.">
                <Button size="sm" variant="ghost" onClick={() => startBuild('')}>Make an app</Button>
              </Row>
              <Row icon={<BookOpen {...IC} />} title="An app file someone shared" hint="Apps → Gallery → Add from a file shows the same review first.">
                <Button size="sm" variant="ghost" onClick={() => openPluginsPage(onNavigate, 'store')}>Open the Gallery</Button>
              </Row>
            </Rows>
          </Panel>
        </>
      )}

      {tab === 'build' && (
        <Panel title="Make an app" description="Answer three questions and Hollo makes it. The same as Apps → Make an app.">
          <PluginWizard state={state} phone={phone} initial={buildText} onNavigate={onNavigate}
            onInstalled={(msg) => { setMessage(msg); void window.hollo?.reloadPlugins().then(refreshPlugins); }} />
        </Panel>
      )}

      <p className="help-how">
        {t('Something not working?')}{' '}
        <a className="pm-link" href={reportUrl()} target="_blank" rel="noreferrer">{t('Report a problem')}</a>
      </p>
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

export default HelpView;

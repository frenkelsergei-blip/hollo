/**
 * Make your own plugin, as three questions on the page (Plugins → Make your own, and
 * Help → Build a plugin): what it should do, what it connects to, and whether it gets a screen of
 * its own (and how that screen looks). Then Hollo makes it:
 * - the AI on this computer writes a plugin file, when it needs no code and no screen (a minute);
 * - otherwise a coding agent (Claude Code, Codex…) builds it in the plugin workshop, on its own
 *   branch, screen included.
 * Either way the result is reviewed right here, and nothing is installed until you press Install.
 */
import React, { useEffect, useState } from 'react';
import { Bot, FileUp, FolderOpen, Hammer, Server, Sparkles } from 'lucide-react';
import type { CodingJob, HolloAppState, NavView } from '../../types/hollo';
import type { WorkshopResults } from '../../../electron/engine/pluginWorkshop';
import { Button, TextArea } from '../ui';
import { IC, ICs, Note, Panel, Row, Rows } from './SettingsKit';
import { PluginEditor, RESTART_NOTE, type Editor } from './PluginSettings';
import { CodingJobCard, TOOL_NAME } from '../CodingJobCard';

type Connects = 'nothing' | 'records' | 'web' | 'computer';
type Screen = 'no' | 'yes';

const EXAMPLES = ['Show Premier League results and the table', 'A tracker for my half-marathon training', 'Look up words in the Free Dictionary'];

export const isWorkshopJob = (j: CodingJob) => j.project === 'Plugin workshop';

/** How long a finished build waits on the page (and under Installed) for you to review it */
export const BUILD_WAITS_MS = 3 * 86400_000;

/** The newest plugin build: still running, or finished in the last few days. Shown again when you
 *  come back to the page, so leaving it while the agent works loses nothing. */
export function latestWorkshopJob(jobs: CodingJob[] | undefined, now = Date.now()): CodingJob | undefined {
  const mine = (jobs || []).filter(isWorkshopJob).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  const j = mine[0];
  if (!j) return undefined;
  if (j.status === 'running' || j.status === 'starting') return j;
  return j.endedAt && now - j.endedAt < BUILD_WAITS_MS && j.status === 'done' ? j : undefined;
}

/** The words the AI or the agent gets: your description and your two answers. */
export function wizardBrief(what: string, connects: Connects, address: string, screen: Screen, look: string): string {
  return [
    what.trim(),
    connects === 'nothing'
      ? 'It connects to nothing: it only adds topics to Discover.'
      : connects === 'records'
        ? 'It is a Space: it keeps the user\'s own records ("data" with collections and fields), which the user and the chat fill in.'
      : connects === 'web'
        ? `It connects to a website or web API${address.trim() ? `: ${address.trim()}` : ' (find a real, documented one)'}.`
        : 'It needs an app or files on this computer (write it as code: an MCP server).',
    connects === 'records'
      ? screen === 'yes'
        ? `It gets a screen of its own (screen.html next to plugin.json) that reads and writes its records with hollo.data. How it should look: ${look.trim() || 'clean and simple, in Hollo’s style'}.`
        : 'Use the ready-made screen ("screen": { "template": "tracker", "views": [...] }): pick the stats, chart and table that fit.'
      : screen === 'yes'
      ? `It gets a screen of its own in Hollo (screen.html next to plugin.json, "screen" in the manifest). How the screen should look: ${look.trim() || 'clean and simple, in Hollo’s style'}.`
      : 'No screen of its own: Discover and the chat are enough.',
  ].join('\n');
}

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; title: string; hint: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="pw-choices" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} data-on={o.id === value ? 'true' : undefined} onClick={() => onChange(o.id)}>
          <b>{o.title}</b>
          <span>{o.hint}</span>
        </button>
      ))}
    </div>
  );
}

export function PluginWizard({ state, phone, onInstalled, onNavigate, initial = '' }: {
  state: HolloAppState;
  phone?: boolean;
  onInstalled: (msg: string) => void;
  onNavigate?: (v: NavView) => void;
  initial?: string;
}) {
  const [what, setWhat] = useState(initial);
  const [connects, setConnects] = useState<Connects>('nothing');
  const [address, setAddress] = useState('');
  const [screen, setScreen] = useState<Screen>('no');
  const [look, setLook] = useState('');
  const [agents, setAgents] = useState<string[]>([]);
  const [tool, setTool] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<Editor>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [results, setResults] = useState<WorkshopResults | null>(null);
  const [serverNote, setServerNote] = useState('');
  useEffect(() => setWhat((w) => w || initial), [initial]);
  useEffect(() => {
    void window.hollo?.helpInfo?.().then((i) => setAgents(i?.codingAgents || [])).catch(() => undefined);
  }, []);

  const jobs = (state.codingJobs || []).filter(isWorkshopJob);
  // A new Space starts clean. Besides the build you start here, the page shows only one still
  // running (you may have left it while the agent worked) or a finished one whose result you
  // haven't installed yet; a build you already installed stays in its chat card.
  const latest = latestWorkshopJob(state.codingJobs);
  const latestRunning = Boolean(latest && (latest.status === 'running' || latest.status === 'starting'));
  const [waiting, setWaiting] = useState<string | null>(null);
  useEffect(() => {
    setWaiting(null);
    if (jobId || !latest || latestRunning) return;
    let live = true;
    void Promise.all([window.hollo?.pluginBuildResults(latest.id), window.hollo?.listPlugins?.()]).then(([r, l]) => {
      const have = new Set((l?.plugins || []).map((p) => p.id));
      if (live && (r?.plugins || []).some((p) => !have.has(p.id))) setWaiting(latest.id);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [jobId, latest?.id, latest?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const job = jobId ? jobs.find((j) => j.id === jobId) : latestRunning ? latest : latest && waiting === latest.id ? latest : undefined;
  const running = job && (job.status === 'running' || job.status === 'starting');
  const doneKey = job && !running ? `${job.id}:${job.endedAt}` : '';
  useEffect(() => {
    setResults(null);
    if (!doneKey || !job) return;
    void window.hollo?.pluginBuildResults(job.id).then(setResults).catch(() => undefined);
  }, [doneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A plugin file is enough for topics and one web API; code or a screen needs a coding agent
  const needsAgent = connects === 'computer' || screen === 'yes';
  const chosen = tool || agents[0] || '';
  const ready = what.trim().length >= 8 && !busy && !running;
  const brief = wizardBrief(what, connects, address, screen, look);

  const make = async () => {
    setError('');
    setEditor(null);
    setBusy(true);
    if (needsAgent) {
      const r = await window.hollo?.buildPlugin(brief, (chosen || undefined) as CodingJob['tool'] | undefined).catch((e) => ({ ok: false, summary: String(e), jobId: undefined }));
      if (r?.ok && r.jobId) setJobId(r.jobId);
      else setError(r?.summary || 'Could not start the build.');
    } else {
      const r = await window.hollo?.draftPlugin(brief).catch(() => null);
      if (r?.ok && r.json) setEditor({ from: 'ai', json: r.json });
      else setError(r?.error || 'Something went wrong. Try again.');
    }
    setBusy(false);
  };
  const installServer = async (serverId: string, name: string) => {
    if (!job) return;
    const r = await window.hollo?.installBuiltServer(job.id, serverId);
    if (!r?.ok) setServerNote(r?.error || 'Could not add it.');
    else setServerNote(`Added “${name}” to Connections → MCP servers.${r.needsKeys?.length ? ` Fill in ${r.needsKeys.join(', ')} there,` : ''} then press Discover tools to use it.`);
  };

  return (
    <div className="pw">
      <ol className="pw-steps">
        <li>
          <h3><span>1</span> What should it do?</h3>
          <TextArea rows={3} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="In any language, e.g. show Premier League results and the table" aria-label="What the Space should do" dir="auto" />
          <div className="pw-examples">
            {EXAMPLES.map((x) => <button key={x} type="button" onClick={() => setWhat(x)}>{x}</button>)}
          </div>
        </li>
        <li>
          <h3><span>2</span> What does it connect to?</h3>
          <Choice label="What it connects to" value={connects} onChange={setConnects} options={[
            { id: 'nothing', title: 'Nothing', hint: 'Only topics for Discover' },
            { id: 'records', title: 'My own records', hint: 'A Space: a tracker, log or list you fill in' },
            { id: 'web', title: 'A website or web API', hint: 'Like a sports or weather service' },
            { id: 'computer', title: 'Something on this computer', hint: 'An app or files; built as code' },
          ]} />
          {connects === 'web' && (
            <input className="orion-input pw-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Its address, if you know it (https://…)" aria-label="The website or API address" dir="ltr" />
          )}
        </li>
        <li>
          <h3><span>3</span> Does it get its own screen?</h3>
          <Choice label="Its own screen" value={screen} onChange={setScreen} options={connects === 'records' ? [
            { id: 'no', title: 'Ready-made screen', hint: 'Numbers, a chart and the list; made in a minute' },
            { id: 'yes', title: 'A design of its own', hint: 'A coding agent draws it to your words' },
          ] : [
            { id: 'no', title: 'No', hint: 'The chat and Discover are enough' },
            { id: 'yes', title: 'Yes, a screen of its own', hint: 'Under Spaces, and you can pin it to the tabs' },
          ]} />
          {screen === 'yes' && (
            <TextArea rows={3} value={look} onChange={(e) => setLook(e.target.value)} placeholder="How should it look? e.g. a table of the league on top, the next match as a big card, results below" aria-label="How the screen should look" dir="auto" />
          )}
        </li>
      </ol>

      <div className="pw-go">
        <p>
          {needsAgent
            ? <><Bot {...ICs} /> A coding agent builds it{screen === 'yes' ? ', screen included' : ''}, in a few minutes. It works in a folder of its own; you review it before anything is installed.</>
            : <><Sparkles {...ICs} /> The AI on this computer writes it, in about a minute. You review it before anything is installed.</>}
        </p>
        {needsAgent && !agents.length ? (
          <Note tone="sand">
            Building with code needs Claude Code or Codex on this computer. Install one, then come back.{' '}
            {onNavigate && <button type="button" className="pm-link" onClick={() => onNavigate('settings:models' as NavView)}>Settings → AI models</button>}
          </Note>
        ) : (
          <div className="pw-go__row">
            {needsAgent && agents.length > 1 && (
              <select className="orion-input help-select" value={chosen} onChange={(e) => setTool(e.target.value)} aria-label="Coding agent">
                {agents.map((a) => <option key={a} value={a}>{TOOL_NAME[a as CodingJob['tool']] || a}</option>)}
              </select>
            )}
            <Button size="sm" variant="primary" icon={needsAgent ? <Hammer {...ICs} /> : <Sparkles {...ICs} />} disabled={!ready} onClick={() => void make()}>
              {busy ? (needsAgent ? 'Starting…' : 'Writing… (up to a minute)') : needsAgent ? `Build it with ${TOOL_NAME[chosen as CodingJob['tool']] || 'the agent'}` : 'Write it'}
            </Button>
          </div>
        )}
      </div>

      {error && <Note tone="rose">{error}</Note>}

      {job && (
        <Panel className="pw-build" title={running ? 'Building your Space' : jobId ? 'Your Space is ready' : 'Waiting for your review'} description={running ? 'It works in a folder of its own and changes nothing until you install what it made.' : 'Look at what it adds, then install it.'}>
          <CodingJobCard job={job} tidy />
          {/* A plugin it made is reviewed and installed on the job card itself (CodingJobCard) */}
          {results && results.servers.length > 0 && (
            <Rows>
              {results.servers.map((s) => (
                <Row key={s.id} icon={<Server {...IC} />} tone="lilac" title={<>MCP server: {s.name}</>} hint={<>{s.description}{s.env.length ? ` Needs: ${s.env.join(', ')}.` : ''} Runs on the Node.js inside Hollo; each of its actions waits for your OK.</>}>
                  {phone ? <span className="pm-phone-hint">Add it on your computer</span> : <Button size="sm" variant="primary" onClick={() => void installServer(s.id, s.name)}>Add to Connections</Button>}
                </Row>
              ))}
            </Rows>
          )}
          {results && !results.plugins.length && !results.servers.length && !running && (
            <Note tone="sand">The agent didn’t leave a Space this time. Add more detail above and build again.</Note>
          )}
          {results?.problems.map((p) => <Note key={p} tone="rose">{p}</Note>)}
          {serverNote && <Note tone="sage">{serverNote}{onNavigate && <> <button type="button" className="pm-link" onClick={() => onNavigate('connections')}>Open Connections</button></>}</Note>}
        </Panel>
      )}

      {editor && <PluginEditor editor={editor} onClose={() => setEditor(null)} onInstalled={(msg) => { setEditor(null); onInstalled(msg); }} />}
    </div>
  );
}

/** A shared plugin: a plain plugin.json, or a Space shared as a plugin (its manifest and its screen in one file). */
export function sharedFile(text: string): Editor {
  try {
    const v = JSON.parse(text) as { holloPlugin?: number; plugin?: unknown; screen?: unknown };
    if (v && v.holloPlugin === 1 && v.plugin && typeof v.plugin === 'object') {
      return { from: 'file', json: JSON.stringify(v.plugin, null, 2), screen: typeof v.screen === 'string' ? v.screen : undefined };
    }
  } catch {
    // not JSON: the review says what is wrong with it
  }
  return { from: 'file', json: text };
}

/** "From a file": a plugin someone shared, with the same review; or a plugin that brings its own code. */
export function PluginFromFile({ onInstalled }: { onInstalled: (msg: string) => void }) {
  const [editor, setEditor] = useState<Editor>(null);
  const [withCode, setWithCode] = useState<{ text: string; name: string; version: string } | null>(null);
  const [error, setError] = useState('');
  const ref = React.useRef<HTMLInputElement>(null);
  const open = (text: string) => {
    setError('');
    const code = extensionBundleInfo(text);
    if (code) setWithCode({ text, ...code });
    else setEditor(sharedFile(text));
  };
  const install = async () => {
    if (!withCode) return;
    const res = await window.hollo?.installExtensionFile?.(withCode.text);
    if (!res?.ok) { setError(res?.error || 'Could not install it.'); return; }
    setWithCode(null);
    onInstalled(`${res.name} ${res.version} is installed${res.replaced !== undefined ? ` (it replaced ${res.replaced ? `version ${res.replaced}` : 'the earlier copy'})` : ''}. ${RESTART_NOTE}`);
  };
  return (
    <>
      <button type="button" className="pm-link" onClick={() => ref.current?.click()}><FileUp {...ICs} /> Add a plugin file someone shared</button>
      {window.hollo?.installExtensionFolder && (
        <button type="button" className="pm-link" onClick={() => void window.hollo!.installExtensionFolder!().then((r) => {
          if (r?.ok && r.text) open(r.text);
          else if (r && !r.canceled) setError(r.error || 'Could not read that folder.');
        })}><FolderOpen {...ICs} /> or a plugin folder</button>
      )}
      <input ref={ref} type="file" accept=".json,.hollo-plugin,.hollo-extension,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then(open); }} />
      {editor && <PluginEditor editor={editor} onClose={() => setEditor(null)} onInstalled={(msg) => { setEditor(null); onInstalled(msg); }} />}
      {withCode && (
        <Note tone="sand">
          <b>{withCode.name} {withCode.version}</b> brings its own code, which runs inside Hollo with the same access Hollo has to this computer.
          Install it only if you wrote it or trust the person who gave it to you.
          <div className="pm-actions">
            <Button size="sm" variant="primary" onClick={() => void install()}>Install</Button>
            <Button size="sm" variant="ghost" onClick={() => setWithCode(null)}>Cancel</Button>
          </div>
        </Note>
      )}
      {error && <Note tone="rose">{error}</Note>}
    </>
  );
}

/** Name and version when the file is a plugin with its own code ({ holloExtension: 1, … }) */
export function extensionBundleInfo(text: string): { name: string; version: string } | null {
  try {
    const v = JSON.parse(text) as { holloExtension?: number; extension?: { id?: unknown; name?: unknown; version?: unknown } };
    if (v?.holloExtension !== 1 || !v.extension) return null;
    return { name: String(v.extension.name || v.extension.id || 'This plugin'), version: String(v.extension.version || '') };
  } catch {
    return null;
  }
}

/**
 * Settings → Plugins. Hollo is a small core plus plugins:
 * - Core is always there: Today, Discover (and the topics it follows), Routines & Watches, History,
 *   Memory, Help, and Connections (where you add any connection or MCP server). Not listed here.
 * - Plugins are all one kind. The page has three tabs:
 *   1. Installed: everything installed, each on or off, with its own icon (tap it to pick another).
 *      Yours (made by you, from a file, or part of your own build) are grouped under Personal.
 *      Ones that come with Hollo can be removed: they go back to the Store.
 *   2. Store: what is not installed (ready-made plugins, and removed ones that come with Hollo),
 *      suggestions first, with search. An installed plugin is never listed there.
 *   3. Make your own: three questions (PluginWizard), or a file.
 * Nothing is installed until you press Install in the review; a new plugin starts off. docs/PLUGINS.md.
 */
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, FolderOpen, RefreshCw, Search, Sparkles, TriangleAlert } from 'lucide-react';
import { Button, TextArea } from '../ui';
import type { HolloAppState, NavView, PluginList } from '../../types/hollo';
import { BUILTIN_PLUGINS, pluginRemoved, pluginStatuses, removedBuiltins, type PluginManifest, type PluginStatus } from '../../../electron/engine/plugins';
import { isPluginIcon, PLUGIN_ICON_NAMES } from '../../../electron/engine/pluginIcons';
import { extensionPlugins } from '../../extensions';
import { parseUserPlugin } from '../../../electron/engine/userPluginManifest';
import { reviewPlugin } from '../../../electron/engine/pluginWizard';
import { PLUGIN_CATALOG, type CatalogEntry } from '../../../electron/engine/pluginCatalog';
import { Chip, IC, ICs, Note, Panel, Toggle } from './SettingsKit';
import { PLUGIN_ICON_DRAWINGS, pluginIconDrawing } from './pluginIcons';
import { latestWorkshopJob, PluginFromFile, PluginWizard } from './PluginWizard';

const EXAMPLES = ['Show Premier League news in Discover', 'Add gardening and houseplant tips to Discover', 'Let me search Hacker News from chat'];

/** Said after installing or removing a plugin that brings its own code */
export const RESTART_NOTE = 'Restart Hollo to finish.';

export type Editor = { from: 'ai' | 'file' | 'catalog' | 'edit' | 'built'; json: string; replace?: boolean; describe?: boolean; description?: string; /** Its screen page, from the workshop */ screen?: string } | null;

const CORE = ['Today', 'Discover', 'Routines & Watches', 'Chats', 'Memory', 'Help', 'Connections'];
const norm = (v: string) => v.normalize('NFKC').toLowerCase().trim();

/** Where a plugin shows up in Hollo, in a few words: "Discover · Chat" */
export function landsIn(m: Pick<PluginManifest, 'nav' | 'widgets' | 'discoverTopics' | 'actions' | 'connectors'> & { http?: unknown }): string[] {
  return [
    ...(m.nav || []).map((n) => `${n.label} screen`),
    ...(m.widgets?.length ? ['Today card'] : []),
    ...(m.discoverTopics?.length ? ['Discover'] : []),
    ...(m.actions?.length || m.connectors?.length || m.http ? ['Chat'] : []),
  ];
}

function LandsIn({ where }: { where: string[] }) {
  if (!where.length) return null;
  return <span className="pm-lands">Shows in {where.map((w, i) => <b key={w}>{i ? ' · ' : ''}{w}</b>)}</span>;
}

/** A plugin's icon tile; a button when you may pick another */
function PluginIcon({ name, on, onClick, label }: { name?: string; on?: boolean; onClick?: () => void; label?: string }) {
  const Icon = pluginIconDrawing(name);
  const inner = <Icon size={20} strokeWidth={1.6} />;
  return onClick ? (
    <button type="button" className="pm-icon" data-on={on ? 'true' : undefined} onClick={onClick} title={label} aria-label={label}>{inner}</button>
  ) : (
    <span className="pm-icon" data-on={on ? 'true' : undefined} aria-hidden="true">{inner}</span>
  );
}

function IconPicker({ current, own, onPick }: { current: string; own?: string; onPick: (name: string | null) => void }) {
  return (
    <div className="pm-picker" role="group" aria-label="Pick an icon">
      {PLUGIN_ICON_NAMES.map((n) => {
        const Icon = PLUGIN_ICON_DRAWINGS[n];
        return (
          <button key={n} type="button" aria-pressed={n === current} title={n} onClick={() => onPick(n === own ? null : n)}>
            <Icon size={18} strokeWidth={1.6} />
          </button>
        );
      })}
    </div>
  );
}

function PluginRow({
  p,
  ownIcon,
  onOpen,
  onEdit,
  onUninstall,
}: {
  p: PluginStatus;
  ownIcon?: string;
  onOpen?: () => void;
  onEdit?: () => void;
  onUninstall?: (deleteData: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteData, setDeleteData] = useState(false);
  const where = landsIn({ nav: p.screens?.map((label) => ({ view: label, label })), widgets: p.card ? ['card'] : undefined, discoverTopics: p.topics, actions: p.actions });
  return (
    <div className="pm-item" data-off={p.enabled ? undefined : 'true'}>
      <div className="pm-item__row">
        <PluginIcon name={p.icon} on={p.active} onClick={() => setPicking(!picking)} label={`Change the icon of ${p.name}`} />
        <div className="pm-item__copy">
          <strong dir="auto">
            {p.name}
          </strong>
          <span>{p.description}</span>
          <span className="pm-item__foot">
            {p.enabled && !p.available && <Chip tone="sand" dot>{p.waitingShort ? `Waiting for ${p.waitingShort}` : 'Waiting for its source'}</Chip>}
            <LandsIn where={where} />
            {onOpen && <button type="button" className="pm-link pm-link--open" onClick={onOpen}>Open</button>}
            <button type="button" className="pm-link" aria-expanded={open} onClick={() => setOpen(!open)}>
              More <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
            </button>
          </span>
        </div>
        <Toggle checked={p.enabled} onChange={(v) => window.hollo?.setPluginEnabled(p.id, v)} label={`Turn ${p.name} on or off`} />
      </div>
      {picking && (
        <IconPicker
          current={p.icon}
          own={ownIcon}
          onPick={(name) => {
            void window.hollo?.setPluginIcon?.(p.id, name);
            setPicking(false);
          }}
        />
      )}
      {open && (
        <div className="pm-more">
          {p.suggests && (
            <label className="pm-suggest">
              <Toggle checked={p.suggestOn !== false} onChange={(v) => window.hollo?.setPluginSuggests(p.id, v)} label={`Let Hollo bring up ${p.name} in the chat`} />
              <span><b>Suggest in chat.</b> {p.suggests} {p.suggestOn === false ? 'Now quiet: it still answers when you ask.' : ''}</span>
            </label>
          )}
          <div className="pm-details">
            <span>{p.note}</span>
            {p.site && <span>Calls: {p.site}, and only with its own actions; each one waits for your OK.</span>}
            {p.actions?.length ? <span>Actions: {p.actions.join(', ')}</span> : null}
            {p.topics?.length ? <span>Discover topics: {p.topics.join(', ')}</span> : null}
            {p.ignored?.length ? <span>Left out: {p.ignored.join('; ')}</span> : null}
            {p.file && <span>File: {p.file}</span>}
            <span>Version {p.version} · {p.source === 'personal' ? 'Only on this computer' : p.source === 'user' ? (p.personal ? 'Made or added by you' : 'From the plugin store') : 'Comes with Hollo'}</span>
          </div>
          {confirming && onUninstall && (
            <div className="pm-confirm">
              <span>{p.source === 'builtin' ? `Remove ${p.name}? It goes back to the Store, where you can install it again; its settings are kept.` : p.source === 'personal' ? `Uninstall ${p.name}? Its folder goes to the Trash, so you can put it back; its settings are kept.` : `Uninstall ${p.name}? Its file goes to the Trash, so you can put it back.`}</span>
              {p.source === 'user' && (
                <label>
                  <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} /> Also delete its data (its settings and keys in Hollo)
                </label>
              )}
              <div className="pm-actions">
                <Button size="sm" onClick={() => { setConfirming(false); onUninstall(deleteData); }}>{p.source === 'builtin' ? 'Remove' : 'Uninstall'}</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
              </div>
            </div>
          )}
          <div className="pm-actions">
            <button type="button" className="pm-link" onClick={() => setPicking(!picking)}>Change icon</button>
            {onEdit && <button type="button" className="pm-link" onClick={onEdit}>Edit</button>}
            {onUninstall && <button type="button" className="pm-link pm-link--danger" onClick={() => setConfirming(true)}>{p.source === 'builtin' ? 'Remove' : 'Uninstall'}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Why the store suggests this one to you, or '' */
function suggestionReason(e: CatalogEntry, following: string[], connectorOn: Record<string, boolean> | undefined): string {
  const topic = e.suggestFor?.topics?.find((t) => following.some((f) => norm(f) === norm(t)));
  if (topic) return `Because you follow ${topic} in Discover`;
  const conn = e.suggestFor?.connectors?.find((c) => connectorOn?.[c]);
  if (conn) return `Because ${conn} is connected`;
  return '';
}

/** The review before Install: what it adds and reaches, and the file itself (editable). */
export function PluginEditor({ editor, onClose, onInstalled }: { editor: NonNullable<Editor>; onClose: () => void; onInstalled: (msg: string) => void }) {
  const [description, setDescription] = useState(editor.description || '');
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState(editor.json);
  const [showFile, setShowFile] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setJson(editor.json), [editor.json]);
  let checked: ReturnType<typeof parseUserPlugin> | null = null;
  if (json) {
    try {
      checked = parseUserPlugin(JSON.parse(json), '');
    } catch {
      checked = { error: 'That isn’t valid JSON.' };
    }
  }
  const review = checked && 'plugin' in checked ? reviewPlugin(checked.plugin) : null;
  const write = async () => {
    setBusy(true);
    setError('');
    const res = await window.hollo?.draftPlugin(description).catch(() => null);
    setBusy(false);
    if (res?.ok && res.json) setJson(res.json);
    else setError(res?.error || 'Something went wrong. Try again.');
  };
  const install = async () => {
    const res = await window.hollo?.installPlugin(json, { replace: editor.replace, screenHtml: editor.screen }).catch(() => null);
    if (res?.ok) onInstalled(editor.replace ? `Saved “${review?.title}”.` : `Installed “${review?.title}”. It is off: turn it on in Installed.`);
    else setError(res?.error || 'Could not install it.');
  };
  const heading = editor.from === 'ai' ? 'Your plugin, ready to review' : editor.from === 'file' ? 'Add a plugin file' : editor.from === 'catalog' ? 'Install from the plugin store' : editor.from === 'built' ? 'Review the plugin the agent built' : 'Edit plugin';
  return (
    <Panel title={heading} aside={<Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>Close</Button>}>
      <div className="flex flex-col gap-3">
        {editor.describe && (
          <>
            <TextArea rows={3} value={description} placeholder="Describe what you want, e.g. “show Premier League results in Discover”" onChange={(e) => setDescription(e.target.value)} disabled={busy} aria-label="What the plugin should do" />
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((x) => (
                <button key={x} type="button" className="dash-chip" onClick={() => setDescription(x)} disabled={busy}>
                  {x}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="sm" icon={<Sparkles {...ICs} />} onClick={() => void write()} disabled={busy || description.trim().length < 8}>
                {busy ? 'Writing… (up to a minute)' : json ? 'Write it again' : 'Write it'}
              </Button>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>Written by the AI on this computer (local first). Nothing is installed until you press Install.</span>
            </div>
          </>
        )}
        {error && <Note tone="rose">{error}</Note>}
        {json && (
          <>
            {review ? (
              <Note tone="sage">
                <strong>{review.title}</strong>
                <br />
                Adds: {review.adds.join(' · ') || 'nothing'}
                <br />
                {(editor.replace ? review.access.filter((l) => !/Installed turned off/.test(l)) : review.access).join(' ')}
              </Note>
            ) : (
              <Note tone="rose">Can’t install this yet: {checked && 'error' in checked ? checked.error : ''}</Note>
            )}
            {(editor.from === 'edit' || showFile) && <TextArea rows={12} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} aria-label="The plugin file (plugin.json)" style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />}
            {editor.from !== 'edit' && <button type="button" className="pm-link" onClick={() => setShowFile(!showFile)}>{showFile ? 'Hide the plugin file' : 'Show the plugin file'}</button>}
            <div>
              <Button size="sm" onClick={() => void install()} disabled={!review || busy}>
                {editor.replace ? 'Save' : 'Install'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

type Tab = 'installed' | 'store' | 'own';
export type PluginPart = Tab;

/** The Plugins page opens on this part next time (set when Settings or a notice sends you there) */
export const PLUGINS_PAGE_TAB_KEY = 'hollo-plugins-page-tab';
export function openPluginsPage(onNavigate: ((v: NavView) => void) | undefined, part: 'store' | 'own' | 'yours'): void {
  try {
    sessionStorage.setItem(PLUGINS_PAGE_TAB_KEY, part);
  } catch {
    // private mode: opens on its first tab
  }
  // Making your own lives under Spaces: everything you make for yourself is a Space
  const view = part === 'own' ? 'spaces' : 'plugins';
  if (onNavigate) onNavigate(view);
  else void window.hollo?.openMainWindow(view);
}

/**
 * Plugins, in two places:
 * - Settings → Plugins (`only` = 'installed'): what you have; on or off, icon, Suggest in chat, uninstall.
 * - the Plugins page (`only` = 'store' or 'own'): getting more, from the Store or by making your own.
 */
export function PluginSettings({ state, phone, onNavigate, only }: { state: HolloAppState; phone?: boolean; onNavigate?: (v: NavView) => void; only?: Tab }) {
  // The Mac reads ~/.hollo/plugins; until it answers, the built-in list is known here
  const [list, setList] = useState<PluginList | null>(null);
  const [tabState, setTab] = useState<Tab>(only || 'installed');
  const tab = only || tabState;
  const [review, setReview] = useState<Editor>(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  // A plugin an agent built that you haven't installed yet: offered at the top of Installed
  const built = latestWorkshopJob(state.codingJobs);
  const [readyIds, setReadyIds] = useState<string[]>([]);
  useEffect(() => {
    setReadyIds([]);
    if (!built || built.status !== 'done') return;
    void window.hollo?.pluginBuildResults(built.id).then((r) => setReadyIds((r?.plugins || []).map((p) => p.id))).catch(() => undefined);
  }, [built?.id, built?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => {
    void window.hollo?.listPlugins?.().then(setList).catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh, state.plugins, state.pluginIcons, state.pluginsRemoved, state.pluginsAdded]);
  const manifests = [...BUILTIN_PLUGINS, ...extensionPlugins()];
  const fallback = pluginStatuses(state, manifests);
  const all = (Array.isArray(list?.plugins) ? list!.plugins : fallback)
    .filter((p) => p.source !== 'builtin' || !pluginRemoved(state, { id: p.id, source: p.source, inStore: manifests.find((m) => m.id === p.id)?.inStore }))
    .map((p) => {
      const picked = state.pluginIcons?.[p.id];
      return isPluginIcon(picked) ? { ...p, icon: picked } : p;
    });
  const ownIcon = (id: string) => manifests.find((m) => m.id === id)?.icon;
  const shared = all.filter((p) => !p.personal);
  const personal = all.filter((p) => p.personal);
  const installed = new Set(all.map((p) => p.id));
  // The rule: installed is under Installed; everything else (store plugins, and ones that come with
  // Hollo that you removed) is in the store
  const following = Array.isArray(list?.discoverTopics) ? list!.discoverTopics! : [];
  const removed = removedBuiltins(state, manifests);
  const catalog = PLUGIN_CATALOG.filter((e) => !installed.has(String(e.manifest.id)));
  const q = norm(query);
  const matches = (m: { name?: unknown; description?: unknown }) => !q || norm(`${String(m.name)} ${String(m.description)}`).includes(q);
  const rated = catalog.filter((e) => matches(e.manifest)).map((e) => ({ e, why: suggestionReason(e, following, state.connectorEnabled) }));
  const suggested = rated.filter((r) => r.why);
  const rest = rated.filter((r) => !r.why);
  const removedShown = removed.filter(matches);
  const storeCount = catalog.length + removed.length;
  const errors = list?.errors || [];

  const edit = async (id: string) => {
    const json = await window.hollo?.pluginFile(id);
    if (json) {
      if (!only) setTab('own');
      setReview({ from: 'edit', json, replace: true });
    }
  };
  const uninstall = async (p: PluginStatus, deleteData: boolean) => {
    if (p.source === 'builtin') {
      await window.hollo?.setBuiltinInstalled(p.id, false);
      setMessage(`${p.name} is removed. It waits in the Store if you want it back.`);
    } else {
      const res = await window.hollo?.uninstallPlugin(p.id, deleteData);
      setMessage(
        !res?.ok ? res?.error || 'Could not uninstall it.'
          : res.restart ? `${p.name} is uninstalled. Its folder is in the Trash. ${RESTART_NOTE}`
          : `${p.name} is uninstalled${deleteData ? ', with its data' : ' (its settings are kept)'}. Its file is in the Trash.`,
      );
    }
    refresh();
  };
  const installed_ = (msg: string) => {
    setReview(null);
    setMessage(msg);
    if (!only) setTab('installed');
    void window.hollo?.reloadPlugins().then(refresh);
  };
  const row = (p: PluginStatus) => (
    <PluginRow
      key={p.id}
      p={p}
      ownIcon={ownIcon(p.id)}
      onOpen={p.screenView && p.active && onNavigate ? () => onNavigate(p.screenView as NavView) : undefined}
      onEdit={p.source === 'user' && !phone ? () => void edit(p.id) : undefined}
      onUninstall={(p.source === 'user' || p.source === 'builtin' || p.source === 'personal') && !phone ? (d) => void uninstall(p, d) : undefined}
    />
  );
  const storeRow = ({ e, why }: { e: CatalogEntry; why: string }) => {
    const m = e.manifest as unknown as PluginManifest & { http?: unknown };
    return (
      <StoreItem key={String(m.id)} icon={m.icon} name={String(m.name)} why={why} description={String(m.description)} where={landsIn(m)}
        onInstall={() => setReview({ from: 'catalog', json: JSON.stringify(e.manifest, null, 2) })} />
    );
  };

  return (
    <>
      {only !== 'store' && only !== 'own' && (
        <p className="pm-core">
          <b>Always there:</b> {CORE.join(' · ')}. <b>Plugins</b> add the rest: a screen, a Today card, topics in Discover, or things Hollo can do in chat.
          {only === 'installed' && <> <button type="button" className="pm-link" onClick={() => openPluginsPage(onNavigate, 'store')}>Get more plugins in the Store (things you make yourself are under Spaces)</button></>}
        </p>
      )}
      {!only && <div className="cmp-subtabs pm-tabs" role="tablist" aria-label="Plugins">
        {([['installed', 'Installed', all.length], ['store', 'Store', storeCount], ['own', 'Make your own', 0]] as const).map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? 'true' : undefined} onClick={() => { setTab(id); setMessage(''); }}>
            {label}{n ? <span className="pm-tabs__n">{n}</span> : null}
          </button>
        ))}
      </div>}
      {message && (
        <Note>
          {message.replace(RESTART_NOTE, '')}
          {message.includes(RESTART_NOTE) && (
            <> {RESTART_NOTE} <Button size="sm" variant="primary" onClick={() => void window.hollo?.relaunchApp?.()}>Restart now</Button></>
          )}
        </Note>
      )}

      {tab === 'installed' && (
        <>
          {only && review?.from === 'edit' && <PluginEditor editor={review} onClose={() => setReview(null)} onInstalled={installed_} />}
          {readyIds.filter((id) => !installed.has(id)).length > 0 && (
            <Note tone="sage">
              <Sparkles {...ICs} /> The plugin you asked for is built and waiting for you to review it.{' '}
              <button type="button" className="pm-link" onClick={() => (only ? openPluginsPage(onNavigate, 'own') : setTab('own'))}>Review &amp; install</button>
            </Note>
          )}
          <Panel title="Installed" description="On or off, any time: off hides it and deletes nothing. Tap an icon to choose another.">
            <div className="pm-list">{shared.map(row)}</div>
          </Panel>
          {personal.length > 0 && (
            <Panel title="Personal" description="Your own plugins: added from a file someone shared, or plugins with their own code (like a family hub you wrote). Only on this computer, never in the Store. What you make yourself in Hollo lives in Spaces.">
              <div className="pm-list">{personal.map(row)}</div>
            </Panel>
          )}
          {errors.length > 0 && (
            <Panel title="Couldn’t load">
              <div className="pm-list">
                {errors.map((e) => (
                  <div key={e.file} className="pm-item">
                    <div className="pm-item__row">
                      <span className="pm-icon pm-icon--warn"><TriangleAlert {...IC} /></span>
                      <div className="pm-item__copy">
                        <strong>{e.name || e.id || e.file.split('/').slice(-2).join('/')}</strong>
                        <span>{e.reason} · {e.file}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {!phone && (
            <div className="pm-quiet">
              <button type="button" className="pm-link" onClick={() => void window.hollo?.openPluginsFolder()}><FolderOpen {...ICs} /> Plugins folder</button>
              <button type="button" className="pm-link" onClick={() => void window.hollo?.reloadPlugins().then(refresh)}><RefreshCw {...ICs} /> Reload</button>
            </div>
          )}
        </>
      )}

      {tab === 'store' && (
        <Panel>
          <label className="pm-search">
            <Search {...ICs} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search plugins" aria-label="Search plugins" dir="auto" />
          </label>
          {review?.from === 'catalog' && <PluginEditor editor={review} onClose={() => setReview(null)} onInstalled={installed_} />}
          {!suggested.length && !rest.length && !removedShown.length ? (
            <p className="pm-empty">{q ? 'No plugin matches that.' : 'You have everything in the Store installed.'}</p>
          ) : (
            <div className="pm-list">
              {suggested.length > 0 && <p className="pm-sub">Suggested for you</p>}
              {suggested.map(storeRow)}
              {removedShown.length > 0 && <p className="pm-sub">Comes with Hollo</p>}
              {removedShown.map((m) => (
                <StoreItem key={m.id} icon={m.icon} name={m.name} description={m.description} where={landsIn(m)} phone={phone}
                  onInstall={() => { void window.hollo?.setBuiltinInstalled(m.id, true).then(() => { setMessage(`${m.name} is installed again and on.`); if (!only) setTab('installed'); refresh(); }); }} />
              ))}
              {rest.length > 0 && <p className="pm-sub">{suggested.length || removedShown.length ? 'More plugins' : 'Plugins'}</p>}
              {rest.map(storeRow)}
            </div>
          )}
          <p className="pm-foot">More plugins come from the community: anyone can add one to the Store with a pull request.</p>
          {!phone && <div className="pm-quiet"><PluginFromFile onInstalled={installed_} /></div>}
        </Panel>
      )}

      {tab === 'own' && (
        <>
          {review && review.from !== 'catalog' ? (
            <PluginEditor editor={review} onClose={() => setReview(null)} onInstalled={installed_} />
          ) : (
            only === 'own' ? (
              // On the Spaces page, whose header already says what this is
              <PluginWizard state={state} phone={phone} onInstalled={installed_} onNavigate={onNavigate} />
            ) : (
              <Panel title="Make a Space" description="Answer three questions and Hollo makes it. You see what it adds and reaches before anything is added; it then shows under Spaces.">
                <PluginWizard state={state} phone={phone} onInstalled={installed_} onNavigate={onNavigate} />
              </Panel>
            )
          )}
          {!phone && (
            <div className="pm-quiet">
              <button type="button" className="pm-link" onClick={() => void window.hollo?.openPluginsFolder()}><FolderOpen {...ICs} /> Open the folder your Spaces are kept in</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function StoreItem({ icon, name, why, description, where, phone, onInstall }: { icon?: string; name: string; why?: string; description: string; where: string[]; phone?: boolean; onInstall: () => void }) {
  return (
    <div className="pm-item">
      <div className="pm-item__row">
        <PluginIcon name={icon} />
        <div className="pm-item__copy">
          <strong dir="auto">{name}</strong>
          {why && <span className="pm-why"><Sparkles size={12} strokeWidth={1.8} /> {why}</span>}
          <span>{description}</span>
          <span className="pm-item__foot"><LandsIn where={where} /></span>
        </div>
        {phone ? <span className="pm-phone-hint">On your computer</span> : <Button size="sm" variant="ghost" onClick={onInstall}>Install</Button>}
      </div>
    </div>
  );
}

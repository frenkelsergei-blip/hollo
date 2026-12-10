/**
 * Apps (in code: plugins). Hollo is a small core plus apps:
 * - Core is always there: Today, Discover (and the topics it follows), Routines & Watches, Chats,
 *   Memory, Help, and Connections (where you add any connection or MCP server). Not listed here.
 * - Apps are all one kind, whoever made them. This component draws three parts:
 *   1. installed (Settings → Apps): each app on or off, with its own icon (tap it to pick another).
 *      Ones you built or added from a file are grouped under Yours. Ones that come with Hollo can be
 *      removed: they go back to the Gallery.
 *   2. store (Apps → Gallery): what is not installed (apps from the Hollo team, and removed ones that
 *      came with Hollo), suggestions first, with search. An installed app is never listed there.
 *   3. own (Apps → Make an app): three questions (PluginWizard).
 * Nothing is added until you press Add in the review. docs/PLUGINS.md.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ExternalLink, FolderOpen, RefreshCw, Search, Sparkles, TriangleAlert } from 'lucide-react';
import { Button, TextArea } from '../ui';
import type { GalleryAppInfo, HolloAppState, NavView, PluginList } from '../../types/hollo';
import { BUILTIN_PLUGINS, pluginRemoved, pluginStatuses, removedBuiltins, type PluginManifest, type PluginStatus } from '../../../electron/engine/plugins';
import { isPluginIcon, PLUGIN_ICON_NAMES } from '../../../electron/engine/pluginIcons';
import { extensionPlugins } from '../../extensions';
import { parseUserPlugin } from '../../../electron/engine/userPluginManifest';
import { reviewPlugin } from '../../../electron/engine/pluginWizard';
import { PLUGIN_CATALOG, type CatalogEntry } from '../../../electron/engine/pluginCatalog';
import { Chip, IC, ICs, Note, Panel, Toggle } from './SettingsKit';
import { PLUGIN_ICON_DRAWINGS, pluginIconDrawing } from './pluginIcons';
import { latestWorkshopJob, PluginFromFile, PluginWizard, sharedFile } from './PluginWizard';

const EXAMPLES = ['Show Premier League news in Discover', 'Add gardening and houseplant tips to Discover', 'Let me search Hacker News from chat'];

/** Said after installing or removing a plugin that brings its own code */
export const RESTART_NOTE = 'Restart Hollo to finish.';

export type Editor = { from: 'ai' | 'file' | 'catalog' | 'gallery' | 'edit' | 'built'; json: string; /** From the Gallery: the version being added */ galleryVersion?: string; replace?: boolean; describe?: boolean; description?: string; /** Its screen page, from the workshop */ screen?: string } | null;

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
            <span>Version {p.version} · {p.source === 'personal' ? 'Added from a file, only on this computer' : p.source === 'user' ? (p.personal ? 'Built or added by you' : 'From the Gallery') : 'Came with Hollo'}</span>
          </div>
          {confirming && onUninstall && (
            <div className="pm-confirm">
              <span>{p.source === 'builtin' ? `Remove ${p.name}? It goes back to the Gallery, where you can add it again; its settings are kept.` : p.source === 'personal' ? `Uninstall ${p.name}? Its folder goes to the Trash, so you can put it back; its settings are kept.` : `Uninstall ${p.name}? Its file goes to the Trash, so you can put it back.`}</span>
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
    // Reviewed and added from the Gallery or a file: it starts on, like an app you add anywhere else
    const res = await window.hollo?.installPlugin(json, { replace: editor.replace, screenHtml: editor.screen, fromFile: editor.from === 'file', fromGallery: editor.from === 'gallery' ? editor.galleryVersion : undefined, enable: editor.from === 'catalog' || editor.from === 'file' || editor.from === 'gallery' ? true : undefined }).catch(() => null);
    if (res?.ok) onInstalled(editor.replace ? `Saved “${review?.title}”.` : `Added “${review?.title}” to My apps.`);
    else setError(res?.error || 'Could not install it.');
  };
  const heading = editor.from === 'ai' ? 'Your app, ready to review' : editor.from === 'file' ? 'Add an app from a file' : editor.from === 'catalog' || editor.from === 'gallery' ? (editor.replace ? 'Update from the Gallery' : 'Add from the Gallery') : editor.from === 'built' ? 'Review the app the agent built' : 'Edit app';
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
            {(editor.from === 'edit' || showFile) && <TextArea rows={12} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} aria-label="The app's file (plugin.json)" style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />}
            {editor.from !== 'edit' && <button type="button" className="pm-link" onClick={() => setShowFile(!showFile)}>{showFile ? 'Hide the app’s file' : 'Show the app’s file'}</button>}
            <div>
              <Button size="sm" onClick={() => void install()} disabled={!review || busy}>
                {editor.replace ? 'Save' : 'Add'}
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

/** The Apps page opens on this part next time (set when Settings or a notice sends you there) */
export const PLUGINS_PAGE_TAB_KEY = 'hollo-plugins-page-tab';
export function openPluginsPage(onNavigate: ((v: NavView) => void) | undefined, part: 'store' | 'own' | 'yours'): void {
  try {
    sessionStorage.setItem(PLUGINS_PAGE_TAB_KEY, part);
  } catch {
    // private mode: opens on its first tab
  }
  const view = 'plugins';
  if (onNavigate) onNavigate(view);
  else void window.hollo?.openMainWindow(view);
}

/**
 * Apps, in two places:
 * - Settings → Apps (`only` = 'installed'): what you have; on or off, icon, Suggest in chat, remove.
 * - the Apps page (`only` = 'store' or 'own'): getting more, from the Gallery or by making your own.
 */
export function PluginSettings({ state, phone, onNavigate, only }: { state: HolloAppState; phone?: boolean; onNavigate?: (v: NavView) => void; only?: Tab }) {
  // The Mac reads ~/.hollo/plugins; until it answers, the built-in list is known here
  const [list, setList] = useState<PluginList | null>(null);
  const [tabState, setTab] = useState<Tab>(only || 'installed');
  const tab = only || tabState;
  const [review, setReview] = useState<Editor>(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  // The community Gallery (hollo-gallery): its signed list, fetched when the Gallery opens
  const [gallery, setGallery] = useState<{ apps: GalleryAppInfo[]; installed: Record<string, string>; error?: string; loading: boolean }>({ apps: [], installed: {}, loading: false });
  const [fetching, setFetching] = useState('');
  useEffect(() => {
    if (tab !== 'store' || !window.hollo?.galleryList) return;
    let live = true;
    setGallery((g) => ({ ...g, loading: true }));
    void window.hollo.galleryList().then((r) => {
      if (live) setGallery({ apps: r?.apps || [], installed: r?.installed || {}, error: r?.error, loading: false });
    }).catch(() => live && setGallery((g) => ({ ...g, loading: false, error: 'Could not reach the Gallery.' })));
    return () => { live = false; };
  }, [tab, state.pluginsFromGallery]);
  const fromGallery = async (app: GalleryAppInfo, replace: boolean) => {
    setFetching(app.id);
    const r = await window.hollo?.galleryGet?.(app.id).catch(() => null);
    setFetching('');
    if (!r?.ok || !r.text) { setMessage(r?.error || 'Could not get it from the Gallery.'); return; }
    const ed = sharedFile(r.text);
    if (ed) setReview({ ...ed, from: 'gallery', galleryVersion: r.version, replace });
  };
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
      setMessage(`${p.name} is removed. It waits in the Gallery if you want it back.`);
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
  const galleryCard = ({ e, why }: { e: CatalogEntry; why: string }) => {
    const m = e.manifest as unknown as PluginManifest & { http?: unknown };
    return (
      <GalleryCard key={String(m.id)} icon={m.icon} name={String(m.name)} why={why} by="the Hollo team" description={String(m.description)} where={landsIn(m)} phone={phone}
        onAdd={() => setReview({ from: 'catalog', json: JSON.stringify(e.manifest, null, 2) })} />
    );
  };
  return (
    <>
      {only !== 'store' && only !== 'own' && (
        <p className="pm-core">
          <b>Always there:</b> {CORE.join(' · ')}. <b>Apps</b> add the rest: a screen, a Today card, topics in Discover, or things Hollo can do in chat.
          {only === 'installed' && <> <button type="button" className="pm-link" onClick={() => openPluginsPage(onNavigate, 'yours')}>Open Apps</button> <button type="button" className="pm-link" onClick={() => openPluginsPage(onNavigate, 'store')}>Get more in the Gallery</button></>}
        </p>
      )}
      {!only && <div className="cmp-subtabs pm-tabs" role="tablist" aria-label="Apps">
        {([['installed', 'Installed', all.length], ['store', 'Gallery', storeCount], ['own', 'Make an app', 0]] as const).map(([id, label, n]) => (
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
              <Sparkles {...ICs} /> The app you asked for is built and waiting for you to review it.{' '}
              <button type="button" className="pm-link" onClick={() => (only ? openPluginsPage(onNavigate, 'own') : setTab('own'))}>Review &amp; install</button>
            </Note>
          )}
          <Panel title="Installed" description="On or off, any time: off hides it and deletes nothing. Tap an icon to choose another.">
            <div className="pm-list">{shared.map(row)}</div>
          </Panel>
          {personal.length > 0 && (
            <Panel title="Yours" description="Apps you built in Hollo, added from a file someone shared, or that bring their own code (like a family hub you wrote). Only on this computer until you share one.">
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
              <button type="button" className="pm-link" onClick={() => void window.hollo?.openPluginsFolder()}><FolderOpen {...ICs} /> Apps folder</button>
              <button type="button" className="pm-link" onClick={() => void window.hollo?.reloadPlugins().then(refresh)}><RefreshCw {...ICs} /> Reload</button>
            </div>
          )}
        </>
      )}

      {tab === 'store' && (() => {
        // The Gallery: one featured app on top, then what suits you, what came with Hollo, and the rest.
        // Only what is really there: no counts or community apps until the shared Gallery exists.
        const featured = suggested[0] || rest[0];
        const fid = featured ? String(featured.e.manifest.id) : '';
        const sug = suggested.filter((r) => String(r.e.manifest.id) !== fid);
        const others = rest.filter((r) => String(r.e.manifest.id) !== fid);
        const empty = !featured && !removedShown.length;
        return (
          <div className="gal">
            <div className="gal__bar">
              <label className="pm-search gal__search">
                <Search {...ICs} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the Gallery" aria-label="Search the Gallery" dir="auto" />
              </label>
              {!phone && <div className="gal__file"><PluginFromFile onInstalled={installed_} /></div>}
            </div>
            {(review?.from === 'catalog' || review?.from === 'gallery') && <PluginEditor editor={review} onClose={() => setReview(null)} onInstalled={installed_} />}
            {empty ? (
              <p className="pm-empty">{q ? 'No app matches that.' : 'You have every app in the Gallery already.'}</p>
            ) : (
              <>
                {featured && (() => {
                  const m = featured.e.manifest as unknown as PluginManifest & { http?: unknown; author?: string; cover?: string; image?: string };
                  const Icon = pluginIconDrawing(m.icon);
                  const cover = m.cover || m.image;
                  const by = m.author ? (m.author.startsWith('@') || /^the /i.test(m.author) ? m.author : `@${m.author}`) : 'the Hollo team';
                  return (
                    <section className="gal__hero" data-cover={cover ? 'true' : undefined}>
                      {cover && <img className="gal__hero-cover" src={cover} alt="" aria-hidden="true" />}
                      <div className="gal__hero-body">
                        <span className="gal__label">{featured.why ? 'Picked for you' : 'Featured'}</span>
                        <span className="gal__hero-icon"><Icon size={26} strokeWidth={1.7} /></span>
                        <h3 dir="auto">{String(m.name)}</h3>
                        <p dir="auto">{String(m.description)}</p>
                        {featured.why && <span className="gal__why"><Sparkles size={13} strokeWidth={1.9} /> {featured.why}</span>}
                        <span className="gal__meta">
                          {phone ? <span className="pm-phone-hint">Add it on your computer</span> : <button type="button" className="gal__get" onClick={() => setReview({ from: 'catalog', json: JSON.stringify(featured.e.manifest, null, 2) })}>Add</button>}
                          <span>by {by} · works in {landsIn(m).join(', ') || 'Hollo'}</span>
                        </span>
                      </div>
                    </section>
                  );
                })()}
                {sug.length > 0 && <GallerySection title="Suggested for you">{sug.map(galleryCard)}</GallerySection>}
                {removedShown.length > 0 && (
                  <GallerySection title="Came with Hollo" note="You removed these. Add one back any time; its settings were kept.">
                    {removedShown.map((m) => (
                      <GalleryCard key={m.id} icon={m.icon} name={m.name} by="the Hollo team" description={m.description} where={landsIn(m)} phone={phone}
                        onAdd={() => { void window.hollo?.setBuiltinInstalled(m.id, true).then(() => { setMessage(`${m.name} is back in My apps, and on.`); refresh(); }); }} />
                    ))}
                  </GallerySection>
                )}
                {others.length > 0 && <GallerySection title="From the Hollo team">{others.map(galleryCard)}</GallerySection>}
              </>
            )}
            {(() => {
              // From the community: the signed list from hollo-gallery, minus what Hollo already ships
              const teamIds = new Set([...PLUGIN_CATALOG.map((e) => String(e.manifest.id)), ...BUILTIN_PLUGINS.map((m) => m.id)]);
              const apps = gallery.apps.filter((a) => !teamIds.has(a.id));
              const updates = apps.filter((a) => gallery.installed[a.id] && installed.has(a.id) && newerVersion(a.version, gallery.installed[a.id]));
              const fresh = apps.filter((a) => !installed.has(a.id) && matches(a));
              const card = (a: GalleryAppInfo, update = false) => (
                <GalleryCard key={a.id} icon={a.icon} name={a.name} by={`@${a.author}`} description={a.description} phone={phone}
                  where={[a.screen ? 'its own screen' : '', a.records ? 'your records' : '', 'chat'].filter(Boolean)}
                  addLabel={fetching === a.id ? 'Getting it…' : update ? `Update to ${a.version}` : 'Add'}
                  onAdd={() => void fromGallery(a, update)} />
              );
              return (
                <>
                  {updates.length > 0 && <GallerySection title="Updates" note="Newer versions of apps you added.">{updates.map((a) => card(a, true))}</GallerySection>}
                  {fresh.length > 0 ? (
                    <GallerySection title="From the community" note="Free, shared by people who use Hollo, checked before they are listed.">{fresh.map((a) => card(a))}</GallerySection>
                  ) : (
                    <section className="gal__community">
                      <b>From the community</b>
                      <span>
                        {gallery.loading ? 'Looking in the Gallery…'
                          : gallery.error && !gallery.apps.length ? gallery.error
                          : q ? 'No community app matches that.'
                          : 'Nothing new here yet. Built one you like? Share it from its ··· menu in My apps, and it can be listed here for everyone.'}
                      </span>
                      <a className="cmp-apps__link" href={GALLERY_REPO} target="_blank" rel="noreferrer"><ExternalLink size={13} strokeWidth={1.8} /> The Gallery on GitHub</a>
                    </section>
                  )}
                </>
              );
            })()}
          </div>
        );
      })()}

      {tab === 'own' && (
        <>
          {review && review.from !== 'catalog' && review.from !== 'gallery' ? (
            <PluginEditor editor={review} onClose={() => setReview(null)} onInstalled={installed_} />
          ) : (
            only === 'own' ? (
              // On the Apps page, whose header already says what this is
              <PluginWizard state={state} phone={phone} onInstalled={installed_} onNavigate={onNavigate} />
            ) : (
              <Panel title="Make an app" description="Answer three questions and Hollo makes it. You see what it adds and reaches before anything is added; it then shows in My apps.">
                <PluginWizard state={state} phone={phone} onInstalled={installed_} onNavigate={onNavigate} />
              </Panel>
            )
          )}
          {!phone && (
            <div className="pm-quiet">
              <button type="button" className="pm-link" onClick={() => void window.hollo?.openPluginsFolder()}><FolderOpen {...ICs} /> Open the folder your apps are kept in</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function GallerySection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="gal__sec">
      <h3>{title}{note && <span>{note}</span>}</h3>
      <div className="gal__grid">{children}</div>
    </section>
  );
}

/** One app in the Gallery: what it does, who made it, where it works, and Add */
function GalleryCard({ icon, name, why, by, description, where, phone, onAdd, addLabel = 'Add' }: { icon?: string; name: string; why?: string; by: string; description: string; where: string[]; phone?: boolean; onAdd: () => void; addLabel?: string }) {
  const Icon = pluginIconDrawing(icon);
  return (
    <div className="gal__card">
      <span className="gal__icon"><Icon size={22} strokeWidth={1.7} /></span>
      <b dir="auto">{name}</b>
      {why && <span className="pm-why"><Sparkles size={12} strokeWidth={1.8} /> {why}</span>}
      <span className="gal__desc" dir="auto">{description}</span>
      <span className="gal__by">by {by}{where.length ? ` · works in ${where.join(', ')}` : ''}</span>
      {phone ? <span className="pm-phone-hint">Add it on your computer</span> : <button type="button" className="gal__add" onClick={onAdd}>{addLabel}</button>}
    </div>
  );
}

export const GALLERY_REPO = 'https://github.com/frenkelsergei-blip/hollo-gallery';

/** Is version a newer than b? (x.y.z; the same rule as engine/gallery.ts, which needs Node) */
export function newerVersion(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

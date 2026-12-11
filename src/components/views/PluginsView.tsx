import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileUp, Link2, MoreHorizontal, Pin, Plus, Repeat, Settings2, ShoppingBag, Sparkles, X } from 'lucide-react';
import type { Helper, HolloAppState, NavView } from '../../types/hollo';
import { HelperAvatar } from '../helpers/HelperAvatar';
import { PIN_LIMIT, type AppOrigin, type PluginScreen } from '../companion/CompanionPanel';
import { PluginSettings, PLUGINS_PAGE_TAB_KEY } from '../settings/PluginSettings';
import { latestWorkshopJob } from '../settings/PluginWizard';
import { pluginIconDrawing } from '../settings/pluginIcons';
import { BUILTIN_PLUGINS, pluginRemoved, type PluginStatus } from '../../../electron/engine/plugins';
import { isPluginIcon } from '../../../electron/engine/pluginIcons';
import { catalogEntry } from '../../../electron/engine/pluginCatalog';
import { extensionPlugins } from '../../extensions';
import { ModalOverlay, ResponsiveMenu } from '../ui';

/**
 * Apps: everything you add to Hollo is an app, in one place (More → Apps), whoever made it.
 * - My apps: every app you have, one list. Each tile says where it came from (Came with Hollo,
 *   From the Gallery, Built by you, Added from a file); what you built wears the purple mark, and
 *   only those can be edited and shared.
 * - Gallery: apps other people made, all free (PluginSettings only="store"). Add one and it joins My apps.
 * - Make an app: a button, not a place (PluginWizard). What it makes lands in My apps.
 * Settings → Apps keeps each app's switches (on or off, icon, Suggest in chat, remove).
 * Under the hood an app is a plugin (docs/PLUGINS.md); an app you built with records is what the code
 * calls a Space.
 */
type PageTab = 'mine' | 'gallery' | 'make';

/** Which part the page opens on: one set by a notice or Settings (sessionStorage), else the view's own */
function openingTab(fallback: PageTab): PageTab {
  try {
    const t = sessionStorage.getItem(PLUGINS_PAGE_TAB_KEY);
    sessionStorage.removeItem(PLUGINS_PAGE_TAB_KEY);
    return t === 'store' ? 'gallery' : t === 'own' ? 'make' : t === 'yours' ? 'mine' : fallback;
  } catch {
    return fallback;
  }
}

/** Where an app came from, as its tile says it */
export const ORIGIN_LABEL: Record<AppOrigin, string> = {
  hollo: 'Came with Hollo',
  gallery: 'From the Gallery',
  mine: 'Built by you',
  file: 'Added from a file',
};

/** A tile in My apps: an app's screen, or an app without one (it works in chat, Discover or Today;
 *  its tile opens its settings), or one that is off */
type AppItem = PluginScreen & { off?: boolean; settingsOnly?: boolean };

/** Where an installed app came from, from its plugin status */
export const originOf = (p: Pick<PluginStatus, 'id' | 'source'>, fromFile: string[] | undefined, fromGallery?: Record<string, string>): AppOrigin =>
  p.source === 'builtin' ? 'hollo' : p.source === 'personal' ? 'file' : catalogEntry(p.id) || fromGallery?.[p.id] ? 'gallery' : fromFile?.includes(p.id) ? 'file' : 'mine';

/** Apps the screen tiles don't show: ones without a screen, and ones that are off */
function appsWithoutTiles(state: HolloAppState, list: PluginStatus[], shown: PluginScreen[]): AppItem[] {
  const manifests = [...BUILTIN_PLUGINS, ...extensionPlugins()];
  const shownViews = new Set(shown.map((x) => x.view));
  return list
    .filter((p) => p.source !== 'builtin' || !pluginRemoved(state, { id: p.id, source: p.source, inStore: manifests.find((m) => m.id === p.id)?.inStore }))
    .filter((p) => !(p.screenView && shownViews.has(p.screenView as NavView)))
    .filter((p) => !(p.active && p.screens?.length && manifests.find((m) => m.id === p.id)?.nav?.some((n) => shownViews.has(n.view as NavView))))
    .map((p) => {
      const picked = state.pluginIcons?.[p.id];
      const where = [...(p.actions?.length || p.site ? ['chat'] : []), ...(p.topics?.length ? ['Discover'] : []), ...(p.card ? ['Today'] : [])];
      return {
        view: `settings:plugins#${p.id}` as NavView, label: p.name, icon: pluginIconDrawing(isPluginIcon(picked) ? picked : p.icon),
        description: !p.enabled ? `Off. ${p.description}` : where.length ? `Works in ${where.join(', ')}. ${p.description}` : p.description,
        origin: originOf(p, state.pluginsFromFile, state.pluginsFromGallery), off: !p.enabled, settingsOnly: true,
      };
    });
}

const HOW_KEY = 'hollo-apps-how-hidden';
const howHidden = () => {
  try { return localStorage.getItem(HOW_KEY) === '1'; } catch { return false; }
};

interface Props {
  state: HolloAppState;
  phone?: boolean;
  /** Every app screen that is on and not hidden */
  screens: PluginScreen[];
  pinned: NavView[];
  needsCount: number;
  /** Opened as "spaces" (an old link): My apps */
  initial?: PageTab;
  onOpen: (view: NavView) => void;
  onPin: (next: NavView[]) => void;
}

export const AppsView: React.FC<Props> = ({ state, phone, screens, pinned, needsCount, initial = 'mine', onOpen, onPin }) => {
  const [tab, setTab] = useState<PageTab>(() => openingTab(initial));
  // Sent here again while open (a notice, Settings, "spaces"): follow it
  useEffect(() => {
    const t = openingTab(tab);
    if (t !== tab) setTab(t);
  });
  useEffect(() => { if (initial !== 'mine') setTab(initial); }, [initial]);
  const [how, setHow] = useState(() => !howHidden());
  const [note, setNote] = useState('');
  const [sharing, setSharing] = useState<PluginScreen | null>(null);
  // Every app you have, also those without a screen of their own (they work in chat or Discover)
  const [list, setList] = useState<PluginStatus[]>([]);
  useEffect(() => {
    void window.hollo?.listPlugins?.().then((l) => setList(Array.isArray(l?.plugins) ? l.plugins : [])).catch(() => undefined);
  }, [state.plugins, state.pluginsRemoved, state.pluginsAdded, state.pluginIcons]);
  const apps: AppItem[] = [...screens, ...appsWithoutTiles(state, list, screens)];
  const building = latestWorkshopJob(state.codingJobs);
  const busy = Boolean(building && (building.status === 'running' || building.status === 'starting'));
  const making = tab === 'make' || (busy && tab !== 'gallery' && screens.length === 0);
  const full = pinned.length >= PIN_LIMIT;
  const toggle = (view: NavView) => {
    if (pinned.includes(view)) onPin(pinned.filter((v) => v !== view));
    else if (!full) onPin([...pinned, view]);
  };
  const hideHow = () => {
    setHow(false);
    try { localStorage.setItem(HOW_KEY, '1'); } catch { /* private mode: shows again next time */ }
  };
  const pluginIdOf = (s: PluginScreen) =>
    s.view.startsWith('plugin:') ? s.view.slice('plugin:'.length) : s.view.startsWith('settings:plugins#') ? s.view.slice('settings:plugins#'.length) : '';
  const saveFile = async (s: PluginScreen) => {
    const id = pluginIdOf(s);
    if (!id) return;
    const res: { ok: boolean; path?: string; error?: string; canceled?: boolean } | undefined = await window.hollo?.sharePlugin?.(id).catch((e) => ({ ok: false, error: String(e) }));
    if (res?.ok) { setSharing(null); setNote(`Saved as ${res.path}. Anyone can add it to their Hollo: Apps → Gallery → Add from a file. Your own entries stay here.`); }
    else if (res && !res.canceled) setNote(res.error || 'It could not be saved.');
  };
  const lede = making ? 'Describe it, and Hollo makes it. It lands in My apps, marked Built by you.'
    : tab === 'gallery' ? 'Free apps from the Hollo team and the community. Add one and it joins My apps.'
    : 'Everything you can open in Hollo. Get more from the Gallery, or make your own.';
  return (
    <div className="cmp-plugins cmp-apps">
      <header className="cmp-plugins__top">
        <div className="cmp-plugins__heading">
          <h2 className="cmp-title">Apps</h2>
          <p className="cmp-plugins__lede">{lede}</p>
        </div>
        {!making && (
          <button type="button" className="cmp-plugins__add" onClick={() => { setTab('make'); setNote(''); }}><Plus size={16} strokeWidth={2.2} /> <span className="cmp-plugins__add-full">Make an app</span><span className="cmp-plugins__add-short">Make</span></button>
        )}
      </header>
      {making ? (
        <>
          <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="own" />
          {!busy && <div className="cmp-plugins__more"><button type="button" onClick={() => setTab('mine')}><ArrowLeft size={16} strokeWidth={1.8} /> Back to My apps</button></div>}
        </>
      ) : (
        <>
          <div className="cmp-subtabs pm-tabs" role="tablist" aria-label="Apps">
            <button type="button" role="tab" aria-selected={tab === 'mine'} data-on={tab === 'mine' ? 'true' : undefined} onClick={() => { setTab('mine'); setNote(''); }}>
              My apps{apps.length ? <span className="pm-tabs__n">{apps.length}</span> : null}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'gallery'} data-on={tab === 'gallery' ? 'true' : undefined} onClick={() => { setTab('gallery'); setNote(''); }}>
              <ShoppingBag size={15} strokeWidth={1.9} /> Gallery
            </button>
          </div>
          {tab === 'gallery' && <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="store" />}
          {tab === 'mine' && (
            <>
              {how && <HowAppsWork onClose={hideHow} />}
              {apps.length === 0 ? (
                <button type="button" className="cmp-plugins__start" onClick={() => setTab('make')}>
                  <span className="cmp-plugins__icon"><Plus size={24} strokeWidth={2} /></span>
                  <b>Make your first app</b>
                  <span>A running log, a reading list, your team&rsquo;s table&hellip; Or just ask in the chat: &ldquo;make me a running log&rdquo;.</span>
                </button>
              ) : (
                <ul className="cmp-plugins__grid">
                  {apps.map((s) => (
                    <AppTile key={s.view} s={s} pinned={pinned.includes(s.view)} full={full} badge={s.view === 'needs' ? needsCount : 0}
                      onOpen={() => onOpen(s.settingsOnly ? 'settings:plugins' as NavView : s.view)} onPin={s.settingsOnly ? undefined : () => toggle(s.view)}
                      onShare={!phone && s.origin === 'mine' && Boolean(pluginIdOf(s)) ? () => { setNote(''); setSharing(s); } : undefined}
                      onSettings={() => onOpen('settings:plugins' as NavView)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
      {note && <p className="cmp-plugins__note" role="status">{note}</p>}
      {sharing && <ShareDialog s={sharing} onClose={() => setSharing(null)} onSaveFile={() => void saveFile(sharing)} />}
    </div>
  );
};

/** The three things to know, once: get, make, share. Closed for good with its ×. */
const HowAppsWork: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <section className="cmp-apps__how" aria-label="How apps work">
    <button type="button" className="cmp-apps__how-x" onClick={onClose} aria-label="Hide this"><X size={15} strokeWidth={2} /></button>
    <h3>How apps work</h3>
    <div><span className="cmp-apps__how-n"><ShoppingBag size={17} strokeWidth={1.9} /></span><span><b>Get one from the Gallery</b><span>Free, made by the Hollo team and the community. Add it and it shows up here.</span></span></div>
    <div><span className="cmp-apps__how-n" data-mine="true"><Sparkles size={17} strokeWidth={1.9} /></span><span><b>Or make your own</b><span>Describe it to Hollo. It gets the purple mark, and only you can change it.</span></span></div>
    <div><span className="cmp-apps__how-n"><Link2 size={17} strokeWidth={1.9} /></span><span><b>Share what you built</b><span>As a file to a friend, or into the Gallery for everyone. Your entries stay with you.</span></span></div>
  </section>
);

/** One app: open it, and from its ··· menu pin it, share it (if you built it), or change its settings. */
const AppTile: React.FC<{ s: AppItem; pinned: boolean; full: boolean; badge: number; onOpen: () => void; onPin?: () => void; onShare?: () => void; onSettings: () => void }> = ({ s, pinned, full, badge, onOpen, onPin, onShare, onSettings }) => {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);
  const Icon = s.icon;
  const origin = s.origin || 'hollo';
  const mine = origin === 'mine';
  return (
    <li ref={ref} className="cmp-plugins__tile" data-pinned={pinned ? 'true' : undefined} data-mine={mine ? 'true' : undefined} data-off={s.off ? 'true' : undefined}>
      <button type="button" className="cmp-plugins__open" onClick={onOpen}>
        <span className="cmp-plugins__icon"><Icon size={24} strokeWidth={1.7} />{badge > 0 && <em>{badge}</em>}</span>
        <b dir="auto">{s.label}</b>
        {s.description && <span className="cmp-plugins__desc" dir="auto">{s.description}</span>}
        <span className="cmp-apps__origin" data-origin={origin}>
          {mine ? <Sparkles size={13} strokeWidth={2} /> : origin === 'gallery' ? <ShoppingBag size={13} strokeWidth={2} /> : origin === 'file' ? <FileUp size={13} strokeWidth={2} /> : null}
          {ORIGIN_LABEL[origin]}{pinned ? <i> · On your tabs</i> : null}
        </span>
      </button>
      <span className="cmp-plugins__acts">
        {pinned && <span className="cmp-plugins__act cmp-plugins__pin" data-on="true" aria-hidden><Pin size={15} strokeWidth={1.9} /></span>}
        <button type="button" className="cmp-plugins__act" aria-expanded={menu} aria-haspopup="menu" aria-label={`More for ${s.label}`} onClick={() => setMenu(!menu)}>
          <MoreHorizontal size={16} strokeWidth={2} />
        </button>
      </span>
      {menu && (
        <ResponsiveMenu className="cmp-apps__menu" title={`More for ${s.label}`} onClose={() => setMenu(false)}>
          {!s.settingsOnly && <button type="button" role="menuitem" onClick={() => { setMenu(false); onOpen(); }}>Open</button>}
          {onPin && (
            <button type="button" role="menuitem" disabled={!pinned && full} title={!pinned && full ? `You can pin up to ${PIN_LIMIT}` : undefined} onClick={() => { setMenu(false); onPin(); }}>
              <Pin size={14} strokeWidth={1.9} /> {pinned ? 'Unpin from the tabs' : 'Pin to the tabs'}
            </button>
          )}
          {onShare && <button type="button" role="menuitem" onClick={() => { setMenu(false); onShare(); }}><Link2 size={14} strokeWidth={1.9} /> Share…</button>}
          <button type="button" role="menuitem" onClick={() => { setMenu(false); onSettings(); }}><Settings2 size={14} strokeWidth={1.9} /> On or off, and settings</button>
        </ResponsiveMenu>
      )}
    </li>
  );
};

/** Sharing an app you built: the app goes, your entries stay. A file now; the Gallery by a pull request. */
const ShareDialog: React.FC<{ s: PluginScreen; onClose: () => void; onSaveFile: () => void }> = ({ s, onClose, onSaveFile }) => (
  <ModalOverlay className="cmp-apps__dim" title={`Share ${s.label}`} onClose={onClose}>
    <div className="cmp-apps__dlg phone-sheet">
      <h3><Link2 size={20} strokeWidth={1.9} /> Share {s.label}<button type="button" onClick={onClose} aria-label="Close"><X size={18} strokeWidth={2} /></button></h3>
      <p>Your entries never leave your computer. Only the app is shared: its screen, its settings and the sites it calls.</p>
      <div className="cmp-apps__opt">
        <span><b>Send it as a file</b><span>One file. Anyone adds it with Apps → Gallery → Add from a file.</span></span>
        <button type="button" className="cmp-plugins__add" onClick={onSaveFile}>Save file</button>
      </div>
      <div className="cmp-apps__opt">
        <span><b>Put it in the Gallery</b><span>For everyone. Save the file, then send it to the Gallery with a pull request; it is checked before it is listed.</span></span>
        <a className="cmp-apps__link" href="https://github.com/frenkelsergei-blip/hollo-gallery/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">How</a>
      </div>
    </div>
  </ModalOverlay>
);

/** Helpers, Routines and Watches share one tab: all of them run on their own. Helpers come first and
 *  stand out (with the faces of your helpers), since they are the ones that work for you. */
const RUNS_TABS = [
  { v: 'helpers', label: 'Helpers', Icon: Sparkles },
  { v: 'automations', label: 'Reminders & routines', Icon: Repeat },
] as const;

const TEAM_PREVIEW: Array<Pick<Helper, 'id' | 'name' | 'look' | 'lookParts'>> = [
  { id: 'p-zip', name: 'Zip', look: 'Zip' },
  { id: 'p-moss', name: 'Moss', look: 'Moss' },
  { id: 'p-plum', name: 'Plum', look: 'Plum' },
];

export const RunsOnItsOwnTabs: React.FC<{ view: NavView; onNavigate: (view: NavView) => void; hidden: NavView[]; helpers?: Helper[] }> = ({ view, onNavigate, hidden, helpers = [] }) =>
  hidden.includes('watches') && hidden.includes('helpers') ? null : (
    <div className="cmp-subtabs" role="tablist">
      {RUNS_TABS.filter((t) => t.v === 'automations' || !hidden.includes(t.v)).map(({ v, label, Icon }) => (
        <button key={v} type="button" role="tab" aria-selected={view === v} data-on={view === v ? 'true' : undefined}
          className={v === 'helpers' ? 'cmp-subtab--helpers' : undefined} onClick={() => onNavigate(v)}>
          <Icon size={15} strokeWidth={1.9} />
          {label}
          {v === 'helpers' && (
            <span className="cmp-subtab__faces" aria-hidden>
              {/* Your helpers' faces; before you have any, the team you can hire */}
              {(helpers.length ? helpers.slice(0, 3) : TEAM_PREVIEW).map((h) => (
                <HelperAvatar key={h.id} look={h.look} lookParts={h.lookParts} name={h.name} size={26} stand />
              ))}
            </span>
          )}
        </button>
      ))}
    </div>
  );

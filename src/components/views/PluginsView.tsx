import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, Pin, Plus, Repeat, Settings2, Shapes, Share2, Sparkles } from 'lucide-react';
import type { Helper, HolloAppState, NavView } from '../../types/hollo';
import { HelperAvatar } from '../helpers/HelperAvatar';
import { PHONE_PIN_LIMIT, PIN_LIMIT, type PluginScreen } from '../companion/CompanionPanel';
import { PluginSettings, PLUGINS_PAGE_TAB_KEY } from '../settings/PluginSettings';
import { latestWorkshopJob } from '../settings/PluginWizard';

type PageTab = 'yours' | 'store';

function openingTab(): PageTab {
  try {
    const t = sessionStorage.getItem(PLUGINS_PAGE_TAB_KEY);
    sessionStorage.removeItem(PLUGINS_PAGE_TAB_KEY);
    return t === 'store' ? t : 'yours';
  } catch {
    return 'yours';
  }
}

interface Props {
  state: HolloAppState;
  phone?: boolean;
  /** Every plugin screen that is on and available */
  screens: PluginScreen[];
  pinned: NavView[];
  needsCount: number;
  onOpen: (view: NavView) => void;
  onPin: (next: NavView[]) => void;
}

/**
 * Plugins: what you installed (with Hollo, from the Store, or from your extensions folder), in two tabs.
 * - Yours: every screen those plugins add, as tiles. Open one, or pin up to PIN_LIMIT to the panel's tabs.
 * - Store: plugins to add.
 * What you make yourself is not here but under Spaces (SpacesView). Settings → Plugins keeps the
 * settings of what you have (on or off, icon, uninstall).
 */
export const PluginsView: React.FC<Props> = ({ state, phone, screens, pinned, needsCount, onOpen, onPin }) => {
  const [tab, setTab] = useState<PageTab>(openingTab);
  // Sent here again while open (a notice, Settings): follow it
  useEffect(() => {
    const t = openingTab();
    if (t !== 'yours') setTab(t);
  });
  const full = pinned.length >= PIN_LIMIT;
  const toggle = (view: NavView) => {
    if (pinned.includes(view)) onPin(pinned.filter((v) => v !== view));
    else if (!full) onPin([...pinned, view]);
  };
  return (
    <div className="cmp-plugins">
      <header className="cmp-plugins__top">
        <div className="cmp-plugins__heading">
          <p className="cmp-eyebrow">Ready to use</p>
          <h2 className="cmp-title">Plugins</h2>
          <p className="cmp-plugins__lede">What you installed. Pin the ones you use most.</p>
        </div>
        {tab === 'yours' && (
          <button type="button" className="cmp-plugins__add" onClick={() => setTab('store')}><Plus size={16} strokeWidth={2.2} /> <span className="cmp-plugins__add-full">Add a plugin</span><span className="cmp-plugins__add-short">Add</span></button>
        )}
      </header>
      <div className="cmp-subtabs pm-tabs" role="tablist" aria-label="Plugins">
        {([['yours', 'Installed'], ['store', 'Store']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? 'true' : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'store' && <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="store" />}
      {tab === 'yours' && <>
      {screens.length === 0 ? (
        <p className="cmp-plugins__empty">No installed plugin with a screen is on yet.</p>
      ) : (
        <ScreenTiles screens={screens} pinned={pinned} needsCount={needsCount} onOpen={onOpen} toggle={toggle} full={full} />
      )}
      <div className="cmp-plugins__more">
        <button type="button" onClick={() => onOpen('settings:plugins' as NavView)}><Settings2 size={16} strokeWidth={1.8} /> On or off, and settings</button>
        <button type="button" onClick={() => onOpen('spaces')}><Shapes size={16} strokeWidth={1.8} /> Made by you? It&rsquo;s in Spaces</button>
      </div>
      </>}
    </div>
  );
};

/** Screens as tiles: open one, or pin it to the panel's tabs (the round pin in the corner). */
const ScreenTiles: React.FC<{ screens: PluginScreen[]; pinned: NavView[]; needsCount: number; onOpen: (v: NavView) => void; toggle: (v: NavView) => void; full: boolean; /** Spaces: save one as a plugin file to share */ onShare?: (v: NavView) => void }> = ({ screens, pinned, needsCount, onOpen, toggle, full, onShare }) => (
        <ul className="cmp-plugins__grid">
          {screens.map((s) => {
            const Icon = s.icon;
            const on = pinned.includes(s.view);
            return (
              <li key={s.view} className="cmp-plugins__tile" data-pinned={on ? 'true' : undefined}>
                <button type="button" className="cmp-plugins__open" onClick={() => onOpen(s.view)}>
                  <span className="cmp-plugins__icon"><Icon size={24} strokeWidth={1.7} />
                    {s.view === 'needs' && needsCount > 0 && <em>{needsCount}</em>}
                  </span>
                  <b dir="auto">{s.label}</b>
                  {s.description && <span className="cmp-plugins__desc" dir="auto">{s.description}</span>}
                  {on && <span className="cmp-plugins__badge">On your tabs</span>}
                </button>
                <span className="cmp-plugins__acts">
                  {onShare && s.view.startsWith('plugin:') && (
                    <button type="button" className="cmp-plugins__act" onClick={() => onShare(s.view)} title="Share as a plugin file" aria-label={`Share ${s.label} as a plugin file`}>
                      <Share2 size={15} strokeWidth={1.9} />
                    </button>
                  )}
                  <button type="button" className="cmp-plugins__act cmp-plugins__pin" data-on={on ? 'true' : undefined} disabled={!on && full}
                    onClick={() => toggle(s.view)} aria-pressed={on} aria-label={on ? `Unpin ${s.label}` : `Pin ${s.label} to the tabs`}
                    title={on ? 'Unpin from the tabs' : full ? `You can pin up to ${PIN_LIMIT}` : 'Pin to the tabs'}>
                    <Pin size={15} strokeWidth={1.9} />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
);

interface SpacesProps {
  state: HolloAppState;
  phone?: boolean;
  /** Screens of the Spaces you made, while they are on */
  screens: PluginScreen[];
  pinned: NavView[];
  onOpen: (view: NavView) => void;
  onPin: (next: NavView[]) => void;
}

/**
 * Spaces: everything you make for yourself, whether from the chat ("make me a running log") or here:
 * a tracker with its own records, or your own screen that a coding agent builds (a football table…).
 * Under the hood a Space is a plugin you made (~/.hollo/plugins); the Store and your installed
 * plugins are under Plugins.
 */
export const SpacesView: React.FC<SpacesProps> = ({ state, phone, screens, pinned, onOpen, onPin }) => {
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState('');
  const share = async (view: NavView) => {
    const id = view.slice('plugin:'.length);
    const res: { ok: boolean; path?: string; error?: string; canceled?: boolean } | undefined = await window.hollo?.sharePlugin?.(id).catch((e) => ({ ok: false, error: String(e) }));
    if (res?.ok) setNote(`Saved as ${res.path}. Anyone can add it to their Hollo: Plugins → Store → Add a plugin from a file. Your own entries stay here.`);
    else if (res && !res.canceled) setNote(res.error || 'It could not be saved.');
  };
  const building = latestWorkshopJob(state.codingJobs);
  const busy = Boolean(building && (building.status === 'running' || building.status === 'starting'));
  const full = pinned.length >= PIN_LIMIT;
  const toggle = (view: NavView) => {
    if (pinned.includes(view)) onPin(pinned.filter((v) => v !== view));
    else if (!full) onPin([...pinned, view]);
  };
  const show = making || busy;
  return (
    <div className="cmp-plugins">
      <header className="cmp-plugins__top">
        <div className="cmp-plugins__heading">
          <p className="cmp-eyebrow">Made by you</p>
          <h2 className="cmp-title">Spaces</h2>
          <p className="cmp-plugins__lede">{show ? 'Answer three questions and Hollo makes it.' : 'Trackers, logs and screens of your own.'}</p>
        </div>
        {!show && screens.length > 0 && (
          <button type="button" className="cmp-plugins__add" onClick={() => setMaking(true)}><Plus size={16} strokeWidth={2.2} /> <span className="cmp-plugins__add-full">Make a Space</span><span className="cmp-plugins__add-short">New</span></button>
        )}
      </header>
      {show && (
        <>
          <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="own" />
          {!busy && <div className="cmp-plugins__more"><button type="button" onClick={() => setMaking(false)}><ArrowLeft size={16} strokeWidth={1.8} /> Back to your Spaces</button></div>}
        </>
      )}
      {!show && (screens.length === 0 ? (
        <button type="button" className="cmp-plugins__start" onClick={() => setMaking(true)}>
          <span className="cmp-plugins__icon"><Plus size={24} strokeWidth={2} /></span>
          <b>Make your first Space</b>
          <span>A running log, a reading list, your team&rsquo;s table&hellip; Or just ask in the chat: &ldquo;make me a running log&rdquo;.</span>
        </button>
      ) : (
        <ScreenTiles screens={screens} pinned={pinned} needsCount={0} onOpen={onOpen} toggle={toggle} full={full} onShare={phone ? undefined : (v) => void share(v)} />
      ))}
      {note && <p className="cmp-plugins__note" role="status">{note}</p>}
    </div>
  );
};

/** Helpers, Routines and Watches share one tab: all of them run on their own. Helpers come first and
 *  stand out (with the faces of your helpers), since they are the ones that work for you. */
const RUNS_TABS = [
  { v: 'helpers', label: 'Helpers', Icon: Sparkles },
  { v: 'automations', label: 'Routines', Icon: Repeat },
  { v: 'watches', label: 'Watches', Icon: Eye },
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

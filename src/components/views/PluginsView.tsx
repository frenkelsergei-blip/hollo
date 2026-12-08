import React, { useEffect, useState } from 'react';
import { Eye, Pin, PinOff, Plus, Repeat, Settings2, Sparkles } from 'lucide-react';
import type { Helper, HolloAppState, NavView } from '../../types/hollo';
import { HelperAvatar } from '../helpers/HelperAvatar';
import { PHONE_PIN_LIMIT, PIN_LIMIT, type PluginScreen } from '../companion/CompanionPanel';
import { PluginSettings, PLUGINS_PAGE_TAB_KEY } from '../settings/PluginSettings';
import { latestWorkshopJob } from '../settings/PluginWizard';

type PageTab = 'yours' | 'store' | 'own';

function openingTab(): PageTab {
  try {
    const t = sessionStorage.getItem(PLUGINS_PAGE_TAB_KEY);
    sessionStorage.removeItem(PLUGINS_PAGE_TAB_KEY);
    return t === 'store' || t === 'own' ? t : 'yours';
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
 * Plugins: the home of plugins, in three tabs.
 * - Yours: every screen a plugin adds, as a grid of tiles. Open one, or pin up to PIN_LIMIT to the
 *   panel's tabs. New plugins land here, never in the tab bar, so the bar and More stay the same size.
 * - Store: plugins to add. - Make your own: the wizard, a file someone sent, and the build in progress.
 * Settings → Plugins keeps only the settings of what you have (on or off, icon, uninstall).
 */
export const PluginsView: React.FC<Props> = ({ state, phone, screens, pinned, needsCount, onOpen, onPin }) => {
  const [tab, setTab] = useState<PageTab>(openingTab);
  // Sent here again while open (a notice, Settings): follow it
  useEffect(() => {
    const t = openingTab();
    if (t !== 'yours') setTab(t);
  });
  const building = latestWorkshopJob(state.codingJobs);
  const full = pinned.length >= PIN_LIMIT;
  const toggle = (view: NavView) => {
    if (pinned.includes(view)) onPin(pinned.filter((v) => v !== view));
    else if (!full) onPin([...pinned, view]);
  };
  return (
    <div className="cmp-plugins">
      <div className="cmp-plugins__top">
        <div>
          <p className="cmp-eyebrow">Your plugins</p>
          <h2 className="cmp-title">Plugins</h2>
        </div>
        {!phone && tab === 'yours' && (
          <button type="button" className="cmp-plugins__add" onClick={() => setTab('own')}><Plus size={16} strokeWidth={2} /> Add a plugin</button>
        )}
      </div>
      <div className="cmp-subtabs pm-tabs" role="tablist" aria-label="Plugins">
        {([['yours', 'Yours'], ['store', 'Store'], ['own', 'Make your own']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? 'true' : undefined} onClick={() => setTab(id)}>
            {label}
            {id === 'own' && building && (building.status === 'running' || building.status === 'starting') ? <span className="pm-tabs__n">…</span> : null}
          </button>
        ))}
      </div>
      {tab === 'store' && <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="store" />}
      {tab === 'own' && <PluginSettings state={state} phone={phone} onNavigate={onOpen} only="own" />}
      {tab === 'yours' && <>
      <p className="cmp-lede">Everything your plugins add, in one place. Pin the ones you use every day to the tabs on top (up to {PIN_LIMIT}; the bar shows the first {PHONE_PIN_LIMIT} on the phone and 3 on the computer, the rest are at the top of More).</p>
      {screens.length === 0 ? (
        <p className="cmp-plugins__empty">No plugin with a screen is on yet.</p>
      ) : (
        <ul className="cmp-plugins__grid">
          {screens.map((s) => {
            const Icon = s.icon;
            const on = pinned.includes(s.view);
            return (
              <li key={s.view} className="cmp-plugins__tile">
                <button type="button" className="cmp-plugins__open" onClick={() => onOpen(s.view)}>
                  <span className="cmp-plugins__icon"><Icon size={26} strokeWidth={1.6} />
                    {s.view === 'needs' && needsCount > 0 && <em>{needsCount}</em>}
                  </span>
                  <b>{s.label}</b>
                  {s.description && <span className="cmp-plugins__desc">{s.description}</span>}
                </button>
                <button type="button" className="cmp-plugins__pin" data-on={on ? 'true' : undefined} disabled={!on && full}
                  onClick={() => toggle(s.view)} aria-pressed={on}
                  title={on ? 'Unpin from the tabs' : full ? `You can pin up to ${PIN_LIMIT}` : 'Pin to the tabs'}>
                  {on ? <PinOff size={15} strokeWidth={1.8} /> : <Pin size={15} strokeWidth={1.8} />}
                  {on ? 'Pinned' : 'Pin'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="cmp-plugins__more">
        <button type="button" onClick={() => onOpen('settings:plugins' as NavView)}><Settings2 size={17} strokeWidth={1.8} /> Turn plugins on or off, and their settings</button>
      </div>
      </>}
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

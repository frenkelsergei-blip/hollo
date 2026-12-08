import React from 'react';
import { Pin, PinOff, Settings2 } from 'lucide-react';
import type { NavView } from '../../types/hollo';
import { PHONE_PIN_LIMIT, PIN_LIMIT, type PluginScreen } from '../companion/CompanionPanel';

interface Props {
  /** Every plugin screen that is on and available */
  screens: PluginScreen[];
  pinned: NavView[];
  needsCount: number;
  onOpen: (view: NavView) => void;
  onPin: (next: NavView[]) => void;
}

/**
 * Plugins: one place for every screen a plugin adds, as a grid of tiles. Open one from here, or pin
 * up to PIN_LIMIT to the panel's tabs. New plugins land here, never in the tab bar, so the bar and the
 * More menu stay the same size whatever you install.
 */
export const PluginsView: React.FC<Props> = ({ screens, pinned, needsCount, onOpen, onPin }) => {
  const full = pinned.length >= PIN_LIMIT;
  const toggle = (view: NavView) => {
    if (pinned.includes(view)) onPin(pinned.filter((v) => v !== view));
    else if (!full) onPin([...pinned, view]);
  };
  return (
    <div className="cmp-plugins">
      <p className="cmp-eyebrow">Your plugins</p>
      <h2 className="cmp-title">Plugins</h2>
      <p className="cmp-lede">Everything your plugins add, in one place. Pin the ones you use every day to the tabs on top (up to {PIN_LIMIT}; the phone shows the first {PHONE_PIN_LIMIT}).</p>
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
        <button type="button" onClick={() => onOpen('settings:plugins' as NavView)}><Settings2 size={17} strokeWidth={1.8} /> Manage plugins and get more</button>
      </div>
    </div>
  );
};

/** Routines and Watches share one tab: both run on their own. */
export const RunsOnItsOwnTabs: React.FC<{ view: NavView; onNavigate: (view: NavView) => void; hidden: NavView[] }> = ({ view, onNavigate, hidden }) =>
  hidden.includes('watches') ? null : (
    <div className="cmp-subtabs" role="tablist">
      {([['automations', 'Routines'], ['watches', 'Watches']] as const).map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={view === v} data-on={view === v ? 'true' : undefined} onClick={() => onNavigate(v)}>{label}</button>
      ))}
    </div>
  );

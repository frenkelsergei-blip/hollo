/**
 * The plugins step of the first-run setup: the plugins that come with Hollo, on or off (one whose
 * source isn't set up can't be switched on yet, and says what it needs). The plugin store and your
 * own plugins are in Settings → Plugins.
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { HolloAppState, PluginList } from '../../types/hollo';
import { BUILTIN_PLUGINS, pluginAvailable, pluginEnabled, pluginOnThisPlatform } from '../../../electron/engine/plugins';
import { extensionPlugins } from '../../extensions';

export function FeaturePicker({ state }: { state: HolloAppState }) {
  const [list, setList] = useState<PluginList | null>(null);
  // Plugins are switched and installed on the computer; the phone shows where things stand
  const phone = Boolean((window as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const refresh = useCallback(() => {
    void window.hollo?.listPlugins?.().then(setList).catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh, state.plugins]);

  const rows: Array<{ id: string; name: string; detail: string; on: boolean; disabled?: boolean; set: (v: boolean) => void }> = [
    ...[...BUILTIN_PLUGINS, ...extensionPlugins()].filter((m) => pluginOnThisPlatform(state, m)).map((m) => {
      const available = pluginAvailable(state, m);
      return {
        id: m.id,
        name: m.name,
        detail: available ? m.description : `${m.waitingFor || 'Needs its source connected first.'}`,
        on: available && pluginEnabled(state, m),
        disabled: !available,
        set: (v: boolean) => void window.hollo?.setPluginEnabled(m.id, v),
      };
    }),
  ];

  return (
    <div className="fp-list">
      {rows.map((r) => (
        <div key={r.id} className="fp-row" data-disabled={r.disabled ? 'true' : undefined}>
          <div className="fp-copy">
            <strong>{r.name}</strong>
            <span>{r.detail}</span>
          </div>
          <button type="button" className="ob-switch" role="switch" aria-checked={r.on} aria-label={`${r.name}: ${r.on ? 'on' : 'off'}`} disabled={r.disabled || phone} onClick={() => r.set(!r.on)}>
            <span />
          </button>
        </div>
      ))}
      <p className="fp-note">
        {phone
          ? 'Switch these on your computer, in Settings → Plugins. They show here as they are.'
          : 'More in Settings → Plugins: the plugin store, or make your own.'}
      </p>
    </div>
  );
}

/**
 * "Choose your features": the plugins worth deciding on, with sensible defaults. Shown as a step of
 * the first-run setup and from Settings → Plugins. Built-in plugins switch on or off (one whose
 * source isn't set up can't be switched on yet, and says what it needs); ready-made ones from the
 * catalog are installed when you switch them on.
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { HolloAppState, PluginList } from '../../types/hollo';
import { BUILTIN_PLUGINS, pluginAvailable, pluginEnabled, pluginOnThisPlatform } from '../../../electron/engine/plugins';
import { extensionPlugins } from '../../extensions';
import { PLUGIN_CATALOG } from '../../../electron/engine/pluginCatalog';

export function FeaturePicker({ state }: { state: HolloAppState }) {
  const [list, setList] = useState<PluginList | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Plugins are switched and installed on the computer; the phone shows where things stand
  const phone = Boolean((window as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const refresh = useCallback(() => {
    void window.hollo?.listPlugins?.().then(setList).catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh, state.plugins]);

  const installed = new Map((list?.plugins || []).filter((p) => p.source === 'user').map((p) => [p.id, p]));
  const setCatalog = async (id: string, on: boolean) => {
    setBusy(id);
    setNote('');
    const entry = PLUGIN_CATALOG.find((e) => e.manifest.id === id)!;
    const res = installed.has(id)
      ? await window.hollo?.setPluginEnabled(id, on).then(() => ({ ok: true, error: '' }))
      : on
        ? await window.hollo?.installPlugin(JSON.stringify(entry.manifest), { enable: true })
        : { ok: true, error: '' };
    if (res && !res.ok) setNote(res.error || 'Could not add it.');
    setBusy(null);
    refresh();
  };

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
    ...PLUGIN_CATALOG.filter((e) => e.setup).map((e) => {
      const id = String(e.manifest.id);
      return {
        id,
        name: String(e.manifest.name),
        detail: String(e.manifest.description),
        on: Boolean(installed.get(id)?.enabled),
        disabled: busy === id,
        set: (v: boolean) => void setCatalog(id, v),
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
      {note && <p className="fp-note">{note}</p>}
      <p className="fp-note">
        {phone
          ? 'Switch these on your computer, in Settings → Plugins. They show here as they are.'
          : 'More in Settings → Plugins: ready-made plugins, ones you write with the AI, or from a file.'}
      </p>
    </div>
  );
}

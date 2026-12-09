/**
 * Settings → Features (what Hollo has: on, hidden, off) and Settings → Permissions (what Hollo may
 * do: allow, ask me, never). Both read one list, electron/engine/capabilities.ts, which the main
 * process also uses to check every action, so a switch here holds in chat too.
 */
import React, { useState } from 'react';
import type { HolloAppState } from '../../types/hollo';
import {
  FEATURES,
  PERMISSIONS,
  PRESETS,
  featureMode,
  permissionMode,
  type CapabilitySettings,
  type FeatureMode,
  type PermissionMode,
} from '../../../electron/engine/capabilities';
import { Note, Panel, Row, Rows, Segmented } from './SettingsKit';

const ON_PHONE = Boolean((window as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

/** Shared with Connections (each source's own rows): one list, saved the same way */
export function useCapabilities(state: HolloAppState) {
  const [caps, setCaps] = useState<CapabilitySettings>(state.capabilities || {});
  const [error, setError] = useState(false);
  async function save(patch: CapabilitySettings) {
    const sources = { ...caps.sources };
    for (const [id, s] of Object.entries(patch.sources || {})) sources[id] = { ...sources[id], ...s };
    const next: CapabilitySettings = {
      features: { ...caps.features, ...patch.features },
      permissions: { ...caps.permissions, ...patch.permissions },
      sources,
    };
    setCaps(next);
    setError(false);
    try {
      const saved = await window.hollo?.updateCapabilities?.(next);
      if (!saved) throw new Error('not saved');
      setCaps(saved);
    } catch {
      setError(true);
    }
  }
  return { caps, save, error };
}

const FEATURE_GROUPS: Array<{ id: (typeof FEATURES)[number]['group']; title: string; description: string }> = [
  { id: 'everyday', title: 'Everyday', description: 'Hidden keeps it working from chat without a screen. Off stops it completely.' },
  { id: 'proactive', title: 'Things Hollo does on its own', description: 'Off means nothing runs in the background and Hollo won’t offer it in chat.' },
  { id: 'yours', title: 'Your things', description: '' },
  { id: 'app', title: 'In the app', description: 'These can be hidden from the menu, not switched off.' },
];

export function FeaturesSettings({ state, children }: { state: HolloAppState; children?: React.ReactNode }) {
  const { caps, save, error } = useCapabilities(state);
  return (
    <div className="st-stack">
      {FEATURE_GROUPS.map((g) => (
        <Panel key={g.id} title={g.title} description={g.description || undefined}>
          <Rows>
            {FEATURES.filter((f) => f.group === g.id).map((f) => {
              const mode = featureMode(caps, f.id);
              const options: Array<{ id: FeatureMode; label: string }> = [
                { id: 'on', label: 'On' },
                ...(f.screens.length ? [{ id: 'hidden' as FeatureMode, label: 'Hidden' }] : []),
                ...(f.canTurnOff ? [{ id: 'off' as FeatureMode, label: 'Off' }] : []),
              ];
              return (
                <Row key={f.id} title={f.label} hint={f.detail} className={`cap-feature${mode === 'off' ? ' cap-row--off' : ''}`}>
                  {ON_PHONE ? (
                    <span className="cap-state">{options.find((o) => o.id === mode)?.label}</span>
                  ) : (
                    <Segmented label={f.label} value={mode} options={options} onChange={(v) => void save({ features: { [f.id]: v } })} />
                  )}
                </Row>
              );
            })}
          </Rows>
        </Panel>
      ))}
      {children}
      {ON_PHONE && <p className="s2-desc">Change these on your computer. They show here as they are.</p>}
      {error && <p role="alert" className="s2-desc">Could not save your choice. Try again.</p>}
    </div>
  );
}

const PERMISSION_GROUPS: Array<{ id: (typeof PERMISSIONS)[number]['group']; title: string }> = [
  { id: 'computer', title: 'On this computer' },
  { id: 'people', title: 'People and messages' },
  { id: 'apps', title: 'Your apps' },
  { id: 'outside', title: 'The internet and other people’s plugins' },
];

const MODE_LABEL: Record<PermissionMode, string> = { allow: 'Allow', ask: 'Ask me', never: 'Never' };

export function PermissionsSettings({ state, onOpenActions }: { state: HolloAppState; onOpenActions?: () => void }) {
  const { caps, save, error } = useCapabilities(state);
  const current = Object.fromEntries(PERMISSIONS.map((p) => [p.id, permissionMode(caps, p.id)]));
  const preset = PRESETS.find((p) => PERMISSIONS.every((d) => p.permissions[d.id] === current[d.id]))?.id ?? 'custom';
  return (
    <div className="st-stack">
      <Panel
        title="How much Hollo does on its own"
        description="Pick a starting point, then change any line below. What you set here holds everywhere: in chat, in routines and helpers, in plugins, and from your phone."
      >
        {ON_PHONE ? (
          <p className="cap-state">{PRESETS.find((p) => p.id === preset)?.label ?? 'Your own mix'}</p>
        ) : (
          <Segmented
            label="Starting point"
            value={preset}
            options={[...PRESETS.map((p) => ({ id: p.id, label: p.label, title: p.detail })), ...(preset === 'custom' ? [{ id: 'custom', label: 'Your own mix' }] : [])]}
            onChange={(v) => {
              const p = PRESETS.find((x) => x.id === v);
              if (p) void save({ permissions: p.permissions });
            }}
          />
        )}
        <p className="cap-preset-note">{PRESETS.find((p) => p.id === preset)?.detail ?? 'Your own choices, line by line.'}</p>
      </Panel>
      {PERMISSION_GROUPS.map((g) => (
        <Panel key={g.id} title={g.title}>
          <Rows>
            {PERMISSIONS.filter((p) => p.group === g.id).map((p) => {
              const mode = permissionMode(caps, p.id);
              const options = (['allow', 'ask', 'never'] as PermissionMode[]).map((m) => ({ id: m, label: MODE_LABEL[m] }));
              const hint = p.risky && mode === 'allow'
                ? `${p.detail} Without asking you, and it can't be taken back. Hollo still asks when the request came from your phone or from something it read.`
                : p.detail;
              return (
                <Row key={p.id} title={p.label} hint={hint} className={`cap-row cap-row--${mode}`}>
                  {ON_PHONE ? (
                    <span className="cap-state">{MODE_LABEL[mode]}</span>
                  ) : (
                    <Segmented label={p.label} value={mode} options={options} onChange={(v) => void save({ permissions: { [p.id]: v } })} />
                  )}
                </Row>
              );
            })}
          </Rows>
        </Panel>
      ))}
      <Note>
        Hollo can never give itself a permission: asking it in chat to turn something on opens this page. Everything it did for you is listed in Usage → Actions.
        {onOpenActions && (
          <>
            {' '}
            <button type="button" className="s2-link" onClick={onOpenActions}>Open Actions</button>
          </>
        )}
      </Note>
      {ON_PHONE && <p className="s2-desc">Change these on your computer. They show here as they are.</p>}
      {error && <p role="alert" className="s2-desc">Could not save your choice. Try again.</p>}
    </div>
  );
}

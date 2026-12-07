/**
 * Settings → Plugins, a plugin manager:
 * - Built-in: ship with Hollo; on or off, never removed.
 * - Installed: plugins you added (~/.hollo/plugins); on or off, details, edit, uninstall.
 * - Available: ready-made plugins that ship with Hollo as templates; Install shows the review.
 * Add plugin (the AI writes one from your description) and Install from file open the same review;
 * nothing is installed until you press Install, and a new plugin starts off. docs/PLUGINS.md.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Blocks, ChevronDown, FileUp, FolderOpen, Package, Plus, Puzzle, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import { Button, TextArea } from '../ui';
import type { HolloAppState, PluginList } from '../../types/hollo';
import { pluginStatuses, type PluginStatus } from '../../../electron/engine/plugins';
import { parseUserPlugin } from '../../../electron/engine/userPluginManifest';
import { reviewPlugin } from '../../../electron/engine/pluginWizard';
import { PLUGIN_CATALOG } from '../../../electron/engine/pluginCatalog';
import { Chip, IC, ICs, Note, Panel, Row, Rows, Toggle } from './SettingsKit';
import { FeaturePicker } from './FeaturePicker';

const EXAMPLES = ['Show Premier League news in Discover', 'Add gardening and houseplant tips to Discover', 'Let me search Hacker News from chat'];

export type Editor = { from: 'ai' | 'file' | 'catalog' | 'edit' | 'built'; json: string; replace?: boolean; describe?: boolean; description?: string } | null;

function statusChip(p: PluginStatus) {
  if (p.active) return <Chip tone="sage" dot>On</Chip>;
  if (p.enabled) return <Chip tone="sand" dot title={p.note}>{p.waitingShort ? `Waiting for ${p.waitingShort}` : 'Waiting'}</Chip>;
  return <Chip dot>Off</Chip>;
}

function Details({ p }: { p: PluginStatus }) {
  return (
    <div className="pm-details">
      <span>{p.note}</span>
      {p.site && <span>Calls: {p.site}, and only with its own actions; each one waits for your OK.</span>}
      {p.actions?.length ? <span>Actions: {p.actions.join(', ')}</span> : null}
      {p.topics?.length ? <span>Discover topics: {p.topics.join(', ')}</span> : null}
      {p.ignored?.length ? <span>Left out: {p.ignored.join('; ')}</span> : null}
      {p.file && <span>File: {p.file}</span>}
    </div>
  );
}

function PluginRow({
  p,
  phone,
  onEdit,
  onUninstall,
}: {
  p: PluginStatus;
  phone?: boolean;
  onEdit?: () => void;
  onUninstall?: (deleteData: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteData, setDeleteData] = useState(false);
  const user = p.source === 'user';
  return (
    <Row
      icon={user ? <Package {...IC} /> : <Puzzle {...IC} />}
      tone={p.active ? 'sage' : p.enabled ? 'sand' : 'plain'}
      title={
        <>
          {p.name} <span className="pm-meta">{p.version} · {user ? 'Installed' : 'Built-in'}</span>
        </>
      }
      hint={p.description}
      below={
        <>
          {open && <Details p={p} />}
          {confirming && onUninstall && (
            <div className="pm-confirm">
              <span>Uninstall {p.name}? Its file goes to the Trash, so you can put it back.</span>
              <label>
                <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} /> Also delete its data (its settings and keys in Hollo)
              </label>
              <div className="pm-actions">
                <Button size="sm" onClick={() => { setConfirming(false); onUninstall(deleteData); }}>
                  Uninstall
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          <div className="pm-actions">
            <button type="button" className="pm-link" aria-expanded={open} onClick={() => setOpen(!open)}>
              Details <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
            </button>
            {user && !phone && onEdit && (
              <button type="button" className="pm-link" onClick={onEdit}>
                Edit
              </button>
            )}
            {user && !phone && onUninstall && (
              <button type="button" className="pm-link pm-link--danger" onClick={() => setConfirming(true)}>
                Uninstall
              </button>
            )}
          </div>
        </>
      }
    >
      {statusChip(p)}
      {phone ? null : <Toggle checked={p.enabled} onChange={(v) => window.hollo?.setPluginEnabled(p.id, v)} label={`Turn ${p.name} on or off`} />}
    </Row>
  );
}

/** The review before Install: what it adds and reaches, and the file itself (editable). */
export function PluginEditor({ editor, onClose, onInstalled }: { editor: NonNullable<Editor>; onClose: () => void; onInstalled: (msg: string) => void }) {
  const [description, setDescription] = useState(editor.description || '');
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState(editor.json);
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
    const res = await window.hollo?.installPlugin(json, { replace: editor.replace }).catch(() => null);
    if (res?.ok) onInstalled(editor.replace ? `Saved “${review?.title}”.` : `Installed “${review?.title}”. It is off: turn it on under Installed.`);
    else setError(res?.error || 'Could not install it.');
  };
  const heading = editor.from === 'ai' ? 'Add plugin' : editor.from === 'file' ? 'Install from file' : editor.from === 'catalog' ? 'Install a ready-made plugin' : editor.from === 'built' ? 'Review the plugin the agent built' : 'Edit plugin';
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
            <TextArea rows={12} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} aria-label="The plugin file (plugin.json)" style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />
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

export function PluginSettings({ state, phone }: { state: HolloAppState; phone?: boolean }) {
  // The Mac reads ~/.hollo/plugins; until it answers, the built-in list is known here
  const [list, setList] = useState<PluginList | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [features, setFeatures] = useState(false);
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = useCallback(() => {
    void window.hollo?.listPlugins?.().then(setList).catch(() => undefined);
  }, []);
  useEffect(refresh, [refresh, state.plugins]);
  const all = list?.plugins || pluginStatuses(state);
  const builtin = all.filter((p) => p.source !== 'user');
  const mine = all.filter((p) => p.source === 'user');
  const available = PLUGIN_CATALOG.filter((e) => !mine.some((p) => p.id === e.manifest.id));
  const errors = list?.errors || [];

  const openFile = async (file?: File) => {
    if (!file) return;
    setEditor({ from: 'file', json: await file.text() });
  };
  const edit = async (id: string) => {
    const json = await window.hollo?.pluginFile(id);
    if (json) setEditor({ from: 'edit', json, replace: true });
  };
  const uninstall = async (p: PluginStatus, deleteData: boolean) => {
    const res = await window.hollo?.uninstallPlugin(p.id, deleteData);
    setMessage(res?.ok ? `${p.name} is uninstalled${deleteData ? ', with its data' : ' (its settings are kept)'}. Its file is in the Trash.` : res?.error || 'Could not uninstall it.');
    refresh();
  };
  const top = editor ? null : (
    <div className="pm-toolbar">
      {!phone && (
        <>
          <Button size="sm" variant="primary" icon={<Plus {...ICs} />} onClick={() => { setFeatures(false); setEditor({ from: 'ai', json: '', describe: true }); }}>
            Add plugin
          </Button>
          <Button size="sm" variant="ghost" icon={<FileUp {...ICs} />} onClick={() => fileRef.current?.click()}>
            Install from file
          </Button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
          <Button size="sm" variant="ghost" icon={<Blocks {...ICs} />} onClick={() => setFeatures(!features)} aria-expanded={features}>
            Choose your features
          </Button>
          <Button size="sm" variant="ghost" icon={<RefreshCw {...ICs} />} onClick={() => void window.hollo?.reloadPlugins().then(refresh)}>
            Reload
          </Button>
          <Button size="sm" variant="ghost" icon={<FolderOpen {...ICs} />} onClick={() => void window.hollo?.openPluginsFolder()}>
            Open folder
          </Button>
        </>
      )}
      {phone && <span className="text-xs" style={{ color: 'var(--muted)' }}>Add, install and remove plugins on your computer.</span>}
    </div>
  );

  return (
    <>
      {top}
      {message && <Note>{message}</Note>}
      {editor && (
        <PluginEditor
          editor={editor}
          onClose={() => setEditor(null)}
          onInstalled={(msg) => {
            setEditor(null);
            setMessage(msg);
            void window.hollo?.reloadPlugins().then(refresh);
          }}
        />
      )}
      {features && (
        <Panel title="Choose your features" description="Turn on what you want. Built-in features that need a source (like WhatsApp or Telegram) can be switched on once it is set up.">
          <FeaturePicker state={state} />
        </Panel>
      )}
      <Panel title="Built-in" description="Ship with Hollo. Turn them on or off; they can’t be removed. Each shows only when what it needs is connected.">
        <Rows>
          {builtin.map((p) => (
            <PluginRow key={p.id} p={p} phone={phone} />
          ))}
        </Rows>
      </Panel>
      <Panel title="Installed" description={<>Plugins you added, kept in <code>{list?.folder || '~/.hollo/plugins'}</code>. New ones start off; their actions wait for your OK in chat.</>}>
        {mine.length ? (
          <Rows>
            {mine.map((p) => (
              <PluginRow key={p.id} p={p} phone={phone} onEdit={() => void edit(p.id)} onUninstall={(d) => void uninstall(p, d)} />
            ))}
          </Rows>
        ) : (
          <Note>Nothing installed yet. Pick one below, or press Add plugin.</Note>
        )}
        {errors.length > 0 && (
          <Rows>
            {errors.map((e) => (
              <Row key={e.file} icon={<TriangleAlert {...IC} />} tone="rose" title={e.name || e.id || e.file.split('/').slice(-2).join('/')} hint={`${e.reason} · ${e.file}`}>
                <Chip tone="rose">Not loaded</Chip>
              </Row>
            ))}
          </Rows>
        )}
      </Panel>
      {available.length > 0 && (
        <Panel title="Available" description="Ready-made plugins that come with Hollo. Install shows what each one adds and reaches first.">
          <Rows>
            {available.map((e) => (
              <Row key={String(e.manifest.id)} icon={<Package {...IC} />} title={<>{String(e.manifest.name)} <span className="pm-meta">{String(e.manifest.version)}</span></>} hint={String(e.manifest.description)}>
                {!phone && (
                  <Button size="sm" variant="ghost" onClick={() => { setFeatures(false); setEditor({ from: 'catalog', json: JSON.stringify(e.manifest, null, 2) }); }}>
                    Install
                  </Button>
                )}
              </Row>
            ))}
          </Rows>
        </Panel>
      )}
    </>
  );
}

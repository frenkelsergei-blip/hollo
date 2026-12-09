import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Play,
  Trash2,
  RefreshCw,
  X,
  ArrowUpRight,
  Power,
  Mail,
  Send,
  Github,
  FolderOpen,
  Server,
  Webhook,
  ChevronRight,
  ChevronLeft,
  Lock,
  MessageCircle,
  Globe,
  CloudSun,
  Monitor,
  Plug,
  Music,
  Rss,
  Calendar,
  Home,
  Puzzle,
  ListMusic,
  Disc3,
  Music4,
  Tv,
  Clapperboard,
  Briefcase,
} from 'lucide-react';
import { Button, Field, Page, PageHeader, SelectInput, Switch, TextArea, TextInput } from '../ui';
import { parseKeyValueLines } from '../../../electron/engine/mcpProtocol';
import { ConnectorSummary, McpServerConfig, NavView, HolloAppState } from '../../types/hollo';
import { assistantNameOf } from '../../utils/assistantName';
import { extensionConnectorLooks } from '../../extensions';
import { CONNECTION_GROUPS, GROUPED_IDS } from '../../utils/connectionGroups';

// ---------- Small Studio primitives shared with screens that extensions add ----------

export type CxTone = 'rose' | 'sage' | 'sand' | 'lilac' | '';
const ICON = { size: 18, strokeWidth: 1.6 } as const;

export const CxGlyph: React.FC<{ tone?: CxTone; children: React.ReactNode; className?: string }> = ({ tone = '', children, className }) => (
  <span className={`cx-glyph ${className || ''}`} data-tone={tone} aria-hidden="true">
    {children}
  </span>
);

export const CxChip: React.FC<{ tone?: CxTone; children: React.ReactNode; title?: string; className?: string }> = ({ tone = '', children, title, className }) => (
  <span className={`cx-chip ${className || ''}`} data-tone={tone} title={title}>
    {children}
  </span>
);

export const CxPanelHead: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }> = ({ title, hint, children }) => (
  <div className="cx-head">
    <div>
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
    </div>
    {children && <div className="cx-head-end">{children}</div>}
  </div>
);

/** Dismissable one-line result note (replaces the old glass toast strip). */
export const CxNote: React.FC<{ children: React.ReactNode; onDismiss: () => void }> = ({ children, onDismiss }) => (
  <div className="cx-note" role="status">
    <i aria-hidden="true" />
    <span dir="auto">{children}</span>
    <button type="button" className="cx-icon-btn" onClick={onDismiss} title="Dismiss" aria-label="Dismiss">
      <X size={16} strokeWidth={1.6} />
    </button>
  </div>
);

/** The concept's modal: a native <dialog> with a serif title, close button and backdrop click to close. */
export const StudioDialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; focusField?: boolean }> = ({
  title,
  onClose,
  children,
  wide,
  focusField = true,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) {
      d.showModal();
      // showModal focuses the first control (the close button); prefer the first field instead.
      const field = focusField ? d.querySelector<HTMLElement>('input:not([type="checkbox"]):not([type="date"]):not([type="time"]), textarea') : null;
      (field || d).focus();
    }
    const handle = () => closeRef.current();
    d.addEventListener('close', handle);
    // No close() here: StrictMode re-runs this effect, and a queued 'close' event would dismiss the
    // dialog right after it opened. Unmounting removes the element (and its top-layer entry) anyway.
    return () => d.removeEventListener('close', handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <dialog
      ref={ref}
      className="cx-dialog"
      tabIndex={-1}
      data-wide={wide ? 'true' : undefined}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="cx-dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="cx-icon-btn" onClick={() => ref.current?.close()} aria-label="Close dialog" title="Close">
            <X size={19} strokeWidth={1.6} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
};

// ---------- Connections ----------

interface ConnectionsViewProps {
  state: HolloAppState;
  connectors: ConnectorSummary[];
  onRefreshConnectors: () => void;
  /** Extra content shown under the title. */
  header?: React.ReactNode;
  /** Connectors that have a screen of their own (an extension's), opened with onOpenDashboard */
  dashboards?: string[];
  onOpenDashboard?: (connectorId: string) => void;
  /** Lets the privacy banner open Settings → Messages privacy. */
  onNavigate?: (v: NavView) => void;
}

const CONNECTOR_LOOK: Record<string, { icon: React.ReactNode; tone: CxTone }> = {
  music: { icon: <Music {...ICON} />, tone: 'rose' },
  youtube_music: { icon: <ListMusic {...ICON} />, tone: 'rose' },
  spotify: { icon: <Disc3 {...ICON} />, tone: 'sage' },
  apple_music: { icon: <Music4 {...ICON} />, tone: 'lilac' },
  netflix: { icon: <Tv {...ICON} />, tone: 'rose' },
  streaming_guide: { icon: <Clapperboard {...ICON} />, tone: 'sand' },
  microsoft365: { icon: <Briefcase {...ICON} />, tone: 'lilac' },
  feeds: { icon: <Rss {...ICON} />, tone: 'sand' },
  google_workspace: { icon: <Calendar {...ICON} />, tone: 'lilac' },
  home_assistant: { icon: <Home {...ICON} />, tone: 'sage' },
  telegram: { icon: <Send {...ICON} />, tone: 'lilac' },
  email: { icon: <Mail {...ICON} />, tone: 'sand' },
  whatsapp: { icon: <MessageCircle {...ICON} />, tone: 'sage' },
  web_search: { icon: <Globe {...ICON} />, tone: 'lilac' },
  weather: { icon: <CloudSun {...ICON} />, tone: 'sand' },
  mac_system: { icon: <Monitor {...ICON} />, tone: 'rose' },
};
const extensionLook = (id: string) => {
  const look = extensionConnectorLooks()[id];
  if (!look) return undefined;
  const Icon = look.icon;
  return { icon: <Icon {...ICON} />, tone: look.tone as CxTone };
};
const lookOf = (c: ConnectorSummary) =>
  CONNECTOR_LOOK[c.id] ||
  extensionLook(c.id) ||
  (c.tier === 'local'
    ? { icon: <Puzzle {...ICON} />, tone: 'lilac' as CxTone }
    : c.isCustom
      ? { icon: <Webhook {...ICON} />, tone: 'sand' as CxTone }
      : { icon: <Plug {...ICON} />, tone: '' as CxTone });

const CORE_ORDER = ['web_search', 'weather', 'mac_system'];
/** Parts of Hollo itself (core): always on, so not listed here. Connections are accounts and sources. */
const BUILT_IN_FEATURES = ['watches', 'helpers', 'spaces'];
/** A Space's own records (data-<id>) live in Hollo: nothing to connect */
const isSpaceRecords = (id: string) => id.startsWith('data-');
const OFFICIAL_ORDER = GROUPED_IDS;
/** Filter chips over the page: everything, what's on, then one per group */
type Filter = 'all' | 'connected' | string;
/** Opens a sign-in window or the browser for accounts that have no API key to paste */
const SIGN_IN: Record<string, { label: string; text: string }> = {
  youtube_music: { label: 'Sign in to YouTube Music', text: 'If you already signed in to YouTube under YouTube, X & Podcasts, Hollo uses that. Otherwise sign in once in the window that opens; if Google asks for a passkey, choose “Try another way” and use your password or your phone. The window closes by itself when you’re in.' },
  netflix: { label: 'Sign in to Netflix', text: 'Sign in once in the window that opens; it closes by itself when you’re in. Hollo reads your viewing activity and My List on this computer only.' },
  spotify: { label: 'Sign in with Spotify', text: 'Spotify asks for your own free app: open developer.spotify.com → Dashboard → Create app, add the redirect URI http://127.0.0.1:43821/callback, paste its Client ID below, then sign in. Spotify needs Premium for this since 2026.' },
};
const MCP_ROW = '__mcp';

/**
 * One word for each row: Off (turned off), On (a part of Hollo that works on this computer), Connected
 * (reaches an outside service or app), or what it still needs. "Available" read as "not installed yet".
 */
const statusOf = (c: ConnectorSummary, outside: boolean): { tone: CxTone; label: string } => {
  if (!c.enabled) return { tone: '', label: 'Off' };
  if (c.status === 'online') return { tone: 'sage', label: outside ? 'Connected' : 'On' };
  if (c.status === 'configured') return { tone: '', label: outside ? 'Set up' : 'On' };
  if (c.status === 'error') return { tone: 'sand', label: 'Needs attention' };
  return { tone: 'sand', label: 'Needs setup' };
};
/** Enabled but not healthy: the row shows the reason instead of the description. */
const attentionOf = (c: ConnectorSummary) => (c.enabled && c.status !== 'online' && c.statusDetail ? c.statusDetail : '');

const mcpChip = (srv: McpServerConfig): { tone: CxTone; label: string } =>
  srv.status === 'connected' ? { tone: 'sage', label: `${srv.tools?.length || 0} tools` } : srv.status === 'error' ? { tone: 'sand', label: 'Error' } : { tone: '', label: 'Not connected' };

const PERMISSION_LABEL = {
  read: 'Only looks things up',
  write: 'Changes something; asks first when the request came from the phone or a web page',
  send: 'Sends on your behalf; always asks first in chat',
  destructive: 'May not be undone; always asks first in chat',
} as const;

type AddStep = 'menu' | 'mcp' | 'custom' | null;

export const ConnectionsView: React.FC<ConnectionsViewProps> = ({ state, connectors, onRefreshConnectors, header, dashboards = [], onOpenDashboard, onNavigate }) => {
  const assistant = assistantNameOf(state);
  const onMac = !state.hostPlatform || state.hostPlatform === 'darwin';
  const [addStep, setAddStep] = useState<AddStep>(null);
  const [filter, setFilter] = useState<Filter>('all');
  /** Connector id (or MCP_ROW) whose manage dialog is open. */
  const [manageId, setManageId] = useState<string | null>(null);
  const [draftConfigs, setDraftConfigs] = useState<Record<string, Record<string, unknown>>>({});
  const [actionResult, setActionResult] = useState<string | null>(null);
  const [podcastQuery, setPodcastQuery] = useState('');
  const [podcastResults, setPodcastResults] = useState<Array<{ name: string; artist: string; feedUrl: string; artwork?: string }>>([]);
  const [podcastBusy, setPodcastBusy] = useState(false);

  // Custom connector form
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customMethod, setCustomMethod] = useState<'GET' | 'POST' | 'PUT'>('POST');

  // MCP server form
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'http'>('stdio');
  const [mcpCommand, setMcpCommand] = useState('npx');
  const [mcpArgs, setMcpArgs] = useState('-y @modelcontextprotocol/server-filesystem ~/Documents');
  const [mcpUrl, setMcpUrl] = useState('http://localhost:3333/mcp');
  const [mcpEnv, setMcpEnv] = useState('');
  const [mcpHeaders, setMcpHeaders] = useState('');

  const getDraft = (c: ConnectorSummary) => draftConfigs[c.id] || c.config || {};

  const updateField = (c: ConnectorSummary, key: string, value: unknown) => {
    setDraftConfigs((prev) => ({
      ...prev,
      [c.id]: { ...(prev[c.id] || c.config || {}), [key]: value },
    }));
  };

  const saveConnector = async (c: ConnectorSummary, enabled: boolean) => {
    await window.hollo?.updateConnector(c.id, enabled, getDraft(c));
    onRefreshConnectors();
    setActionResult(enabled === c.enabled ? `Saved configuration for ${c.name}.` : enabled ? `${c.name} connected.` : `${c.name} disconnected.`);
  };

  // "Try it" runs for real: an action that sends something or can't be undone asks once more
  const [armedTest, setArmedTest] = useState<string | null>(null);
  const runAction = async (c: ConnectorSummary, actionName: string) => {
    const permission = c.actions.find((a) => a.name === actionName)?.permission;
    const key = `${c.id}.${actionName}`;
    if ((permission === 'send' || permission === 'destructive') && armedTest !== key) {
      setArmedTest(key);
      setActionResult(permission === 'send'
        ? `${actionName.replace(/_/g, ' ')} sends for real on your behalf. Click it again to run it.`
        : `${actionName.replace(/_/g, ' ')} takes effect for real and may not be undone. Click it again to run it.`);
      return;
    }
    setArmedTest(null);
    if (actionName !== 'sign_in') setActionResult(`Running ${c.id}.${actionName}...`);
    const res = await window.hollo?.executeConnector(c.id, actionName, {});
    setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}${res.error ? ` (${res.error})` : ''}` : 'Done');
    onRefreshConnectors();
  };

  const closeAdd = () => setAddStep(null);
  const openManage = (id: string) => {
    setAddStep(null);
    setManageId(id);
  };

  const addCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customUrl.trim()) return;
    await window.hollo?.addCustomConnector({
      id: `custom-${customName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
      name: customName.trim(),
      description: customDesc.trim() || 'Custom REST / Webhook connector',
      category: 'custom',
      baseUrl: customUrl.trim(),
      method: customMethod,
      headers: {},
      actionName: 'invoke',
      actionDescription: 'Invoke custom endpoint',
      enabled: true,
    });
    setCustomName('');
    setCustomDesc('');
    setCustomUrl('');
    closeAdd();
    onRefreshConnectors();
  };

  const addMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim()) return;
    await window.hollo?.addMcpServer({
      name: mcpName.trim(),
      transport: mcpTransport,
      command: mcpTransport === 'stdio' ? mcpCommand.trim() : undefined,
      args: mcpTransport === 'stdio' ? mcpArgs.trim().split(/\s+/).filter(Boolean) : undefined,
      url: mcpTransport === 'http' ? mcpUrl.trim() : undefined,
      env: mcpTransport === 'stdio' ? parseKeyValueLines(mcpEnv, '=') : undefined,
      headers: mcpTransport === 'http' ? parseKeyValueLines(mcpHeaders, ':') : undefined,
      enabled: true,
    });
    setMcpName('');
    setMcpEnv('');
    setMcpHeaders('');
    closeAdd();
    setActionResult(`${mcpName.trim()} added under MCP servers — open it and click Connect to load its tools.`);
  };

  const loadEmailPreset = (host: string, note: string) => {
    const emailConn = connectors.find((x) => x.id === 'email');
    if (!emailConn) return;
    setDraftConfigs((prev) => ({ ...prev, email: { ...(prev.email || emailConn.config || {}), smtpHost: host, smtpPort: 587 } }));
    setActionResult(note);
  };

  const connectMcp = async (srv: McpServerConfig) => {
    setActionResult(`Connecting to ${srv.name}…`);
    const res = await window.hollo?.discoverMcpTools(srv.id);
    setActionResult(res?.ok ? `Connected to ${srv.name} — ${res.tools?.length || 0} tools available.` : `Could not connect: ${res?.error || 'unknown error'}`);
  };

  // ----- groups: Apps and services, Built into Hollo, From your plugins -----
  const byId = (id: string) => connectors.find((c) => c.id === id);
  const coreList = CORE_ORDER.map(byId).filter(Boolean) as ConnectorSummary[];
  const officialList = OFFICIAL_ORDER.map(byId).filter(Boolean) as ConnectorSummary[];
  const optionalList = connectors.filter((c) => !CORE_ORDER.includes(c.id) && !BUILT_IN_FEATURES.includes(c.id) && !OFFICIAL_ORDER.includes(c.id) && !isSpaceRecords(c.id));
  // Rows that reach something outside Hollo say Connected; Hollo's own parts say On
  const outside = (c: ConnectorSummary) => OFFICIAL_ORDER.includes(c.id) || Boolean(c.isCustom) || Boolean(extensionLook(c.id)) || c.id.startsWith('mcp');

  const mcpServers = state.mcpServers || [];
  const mcpConnected = mcpServers.filter((s) => s.status === 'connected').length;
  const mcpErrors = mcpServers.filter((s) => s.status === 'error').length;
  const mcpStatus: { tone: CxTone; label: string } = mcpConnected
    ? { tone: 'sage', label: 'Connected' }
    : mcpErrors
      ? { tone: 'sand', label: 'Needs attention' }
      : mcpServers.length
        ? { tone: '', label: 'Not connected' }
        : { tone: '', label: 'Not set up' };
  const mcpDetail = mcpServers.length
    ? `${mcpServers.length} server${mcpServers.length === 1 ? '' : 's'}${mcpConnected ? ` · ${mcpServers.reduce((n, s) => n + (s.status === 'connected' ? s.tools?.length || 0 : 0), 0)} tools` : ''} · ${mcpServers.map((s) => s.name).join(', ')}`
    : 'File workspace, GitHub and developer tools';

  const manageBtn = (label: string, id: string) => (
    <button type="button" className="cx-icon-btn" aria-label={`Manage ${label}`} title={`Manage ${label}`} aria-haspopup="dialog" onClick={() => openManage(id)}>
      <ChevronRight size={19} strokeWidth={1.6} />
    </button>
  );

  const renderConnector = (c: ConnectorSummary) => {
    const st = statusOf(c, outside(c));
    const look = lookOf(c);
    const attention = attentionOf(c);
    return (
      <div key={c.id} className="cx-item">
        <div className="cx-row">
          <CxGlyph tone={look.tone}>{look.icon}</CxGlyph>
          <div className="cx-copy">
            <strong dir="auto">{c.name}</strong>
            {attention ? (
              <span className="cx-desc cx-warn" title={attention}>
                {attention}
              </span>
            ) : (
              <span className="cx-desc" title={c.description} dir="auto">
                {c.description}
              </span>
            )}
          </div>
          <div className="cx-end">
            {dashboards.includes(c.id) && onOpenDashboard && (
              <button type="button" className="cx-quiet cx-open" onClick={() => onOpenDashboard(c.id)} title={`Open the ${c.name} dashboard`} aria-label={`Open ${c.name}`}>
                <ArrowUpRight size={15} strokeWidth={1.7} />
                <span className="cx-hide-sm">Open</span>
              </button>
            )}
            <CxChip tone={st.tone} title={c.enabled ? c.statusDetail : undefined}>
              {st.label}
            </CxChip>
            {manageBtn(c.name, c.id)}
          </div>
        </div>
      </div>
    );
  };

  const mcpRow = (
    <div key={MCP_ROW} className="cx-item">
      <div className="cx-row">
        <CxGlyph tone="sand">
          <Plug {...ICON} />
        </CxGlyph>
        <div className="cx-copy">
          <strong>MCP servers</strong>
          <span className="cx-desc" title={mcpDetail} dir="auto">
            {mcpDetail}
          </span>
        </div>
        <div className="cx-end">
          <CxChip tone={mcpStatus.tone}>{mcpStatus.label}</CxChip>
          {manageBtn('MCP servers', MCP_ROW)}
        </div>
      </div>
    </div>
  );

  // ----- sections: one per group, then Built in, From your plugins, For developers -----
  const isOn = (c: ConnectorSummary) => c.enabled;
  const customList = optionalList.filter((c) => c.isCustom);
  const pluginList = optionalList.filter((c) => !c.isCustom);
  const sectionsFor = (only: (c: ConnectorSummary) => boolean, mcpToo: boolean) => [
    ...CONNECTION_GROUPS.map((g) => ({ key: g.key, title: g.title, hint: g.hint, list: (g.ids.map(byId).filter(Boolean) as ConnectorSummary[]).filter(only) })),
    { key: 'builtin', title: 'Built into Hollo', hint: 'Come with Hollo, nothing to install. On means it’s working.', list: coreList.filter(only) },
    { key: 'plugins', title: 'From your plugins and Spaces', hint: 'The accounts and sites your plugins and Spaces reach. Add or remove them in Plugins and Spaces.', list: pluginList.filter(only) },
    { key: 'developers', title: 'For developers', hint: 'MCP servers and your own endpoints.', list: customList.filter(only), extra: mcpToo ? [mcpRow] : [] },
  ]
    .map((sec) => ({ ...sec, rows: [...sec.list.map(renderConnector), ...(('extra' in sec && sec.extra) || [])] }))
    .filter((sec) => sec.rows.length > 0);
  const allSections = sectionsFor(() => true, true);
  const onSections = sectionsFor(isOn, mcpConnected > 0);
  const onCount = connectors.filter((c) => c.enabled && !BUILT_IN_FEATURES.includes(c.id) && !isSpaceRecords(c.id)).length + (mcpConnected ? 1 : 0);
  const filters: Array<{ key: Filter; label: string; count?: number }> = [
    { key: 'all', label: 'All' },
    { key: 'connected', label: 'On', count: onCount },
    ...allSections.map((sec) => ({ key: sec.key, label: sec.title })),
  ];
  const shownSections = filter === 'all' ? allSections : filter === 'connected' ? onSections : allSections.filter((sec) => sec.key === filter);

  const panel = (title: string, rows: React.ReactNode[], hint?: string) => (
    <section className="cx-panel" key={title}>
      <CxPanelHead title={title} hint={hint} />
      {rows.length ? (
        <div className="cx-list">{rows}</div>
      ) : (
        <div className="cx-empty">
          <CxGlyph tone="sage">
            <Plug {...ICON} />
          </CxGlyph>
          <strong>Nothing here yet</strong>
          <span>Use “Add connection” to plug something in.</span>
        </div>
      )}
    </section>
  );

  // ----- add-connection menu (concept: the not-yet-connected list) -----
  type AddItem = { key: string; label: string; hint?: string; icon: React.ReactNode; onClick: () => void; group?: string };
  const addItemOf = (c: ConnectorSummary): AddItem => ({ key: c.id, label: c.name, group: CONNECTION_GROUPS.find((g) => g.ids.includes(c.id))?.title || 'More', icon: React.cloneElement(lookOf(c).icon as React.ReactElement<{ size?: number }>, { size: 17 }), onClick: () => openManage(c.id) });
  const notYet = connectors.filter((c) => !c.enabled && !BUILT_IN_FEATURES.includes(c.id) && !isSpaceRecords(c.id));
  const addItems: AddItem[] = [
    ...CONNECTION_GROUPS.flatMap((g) => g.ids.map((id) => notYet.find((c) => c.id === id)).filter(Boolean).map((c) => addItemOf(c!))),
    ...notYet.filter((c) => !GROUPED_IDS.includes(c.id)).map(addItemOf),
    {
      group: 'For developers',
      key: 'github',
      label: 'GitHub',
      hint: 'MCP server',
      icon: <Github size={17} strokeWidth={1.6} />,
      onClick: async () => {
        await window.hollo?.addMcpServer({ name: 'GitHub', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], enabled: true });
        closeAdd();
        setActionResult('GitHub added under MCP servers — open MCP servers and click Connect to load its tools.');
      },
    },
    {
      group: 'For developers',
      key: 'files',
      label: 'Files on this computer',
      hint: 'MCP server',
      icon: <FolderOpen size={17} strokeWidth={1.6} />,
      onClick: async () => {
        await window.hollo?.addMcpServer({ name: 'Local files', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '~/Documents'], enabled: true });
        closeAdd();
        setActionResult('Local files added under MCP servers — open MCP servers and click Connect to load its tools.');
      },
    },
    { group: 'For developers', key: 'mcp', label: 'Any MCP server', hint: 'Local command or URL', icon: <Server size={17} strokeWidth={1.6} />, onClick: () => setAddStep('mcp') },
    { group: 'For developers', key: 'custom', label: 'Webhook / REST', hint: 'Your own endpoint', icon: <Webhook size={17} strokeWidth={1.6} />, onClick: () => setAddStep('custom') },
  ];

  const managed = manageId && manageId !== MCP_ROW ? connectors.find((c) => c.id === manageId) : undefined;

  const dialogNote = actionResult && (
    <CxNote onDismiss={() => setActionResult(null)}>{actionResult}</CxNote>
  );

  const renderManage = (c: ConnectorSummary) => {
    const draft = getDraft(c);
    const st = statusOf(c, outside(c));
    const hasFields = c.configSchema.length > 0;
    const isFeeds = c.id === 'feeds';
    const isMusic = c.id === 'music';
    const isGoogle = c.id === 'google_workspace';
    const hasFeedsWidget = Boolean(state.home?.widgets?.some((w) => w.type === 'feeds'));

    const signInFeed = async (which: 'youtube' | 'x') => {
      const nextCfg = {
        ...draft,
        ...(which === 'youtube' ? { useSignedInYouTube: true } : { useSignedInX: true }),
      };
      setDraftConfigs((prev) => ({ ...prev, [c.id]: nextCfg }));
      await window.hollo?.updateConnector(c.id, true, nextCfg);
      if (!hasFeedsWidget && state.home) {
        const widgets = state.home.widgets || [];
        const bottom = widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
        await window.hollo?.updateHome({
          ...state.home,
          widgets: [
            ...widgets,
            { id: `w-feeds-${Date.now()}`, type: 'feeds', size: 'm', grid: { x: 0, y: bottom, w: 8, h: 6 }, config: {} },
          ],
        });
      }
      onRefreshConnectors();
      const res = await window.hollo?.executeConnector(c.id, which === 'youtube' ? 'open_youtube' : 'open_x', {});
      setActionResult(res?.summary || `Opened ${which === 'youtube' ? 'YouTube' : 'X'} sign-in window. Your YouTube & X card is ready on the Dashboard.`);
    };

    const addFeedsCardToDashboard = async () => {
      if (hasFeedsWidget) {
        onNavigate?.('dashboard');
        setManageId(null);
        return;
      }
      const widgets = state.home?.widgets || [];
      const bottom = widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
      await window.hollo?.updateHome({
        ...state.home,
        widgets: [
          ...widgets,
          { id: `w-feeds-${Date.now()}`, type: 'feeds', size: 'm', grid: { x: 0, y: bottom, w: 8, h: 6 }, config: {} },
        ],
      });
      setActionResult('Added the “YouTube & X” card to your Dashboard.');
    };

    // Split technical/optional fields into a collapsible "Advanced" section so regular users stay uncluttered
    const advancedKeys = isFeeds
      ? new Set(['youtubeChannels', 'rssFeeds', 'xFeedUrl'])
      : isGoogle
        ? new Set(['clientId', 'clientSecret', 'refreshToken'])
        : new Set<string>();
    const primaryFields = c.configSchema.filter((f) => !advancedKeys.has(f.key));
    const advancedFields = c.configSchema.filter((f) => advancedKeys.has(f.key));

    const renderField = (field: ConnectorSummary['configSchema'][number]) => (
      <Field key={field.key} label={field.label} className={field.type === 'boolean' ? 'cx-span' : undefined}>
        {field.type === 'select' ? (
          <SelectInput value={String(draft[field.key] ?? field.options?.[0] ?? '')} onChange={(e) => updateField(c, field.key, e.target.value)}>
            {(field.options || []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </SelectInput>
        ) : field.type === 'boolean' ? (
          <Switch checked={Boolean(draft[field.key])} onChange={(v) => updateField(c, field.key, v)} />
        ) : (
          <TextInput
            type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
            value={String(draft[field.key] ?? '')}
            placeholder={field.placeholder}
            onChange={(e) => updateField(c, field.key, e.target.value)}
            dir="ltr"
          />
        )}
      </Field>
    );

    const hiddenTestActions = isFeeds
      ? new Set(['open_youtube', 'open_x', 'search_podcasts', 'sync_apple_podcasts'])
      : isMusic
        ? new Set(['open_player'])
        : SIGN_IN[c.id]
          ? new Set(['sign_in'])
          : new Set<string>();
    const visibleTests = c.actions.filter((a) => !hiddenTestActions.has(a.name));

    const currentFeedsList = String(draft.rssFeeds || '')
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const searchPodcastsNow = async () => {
      const q = podcastQuery.trim();
      if (!q) return;
      setPodcastBusy(true);
      try {
        const res = await window.hollo?.executeConnector('feeds', 'search_podcasts', { query: q });
        const list = (res?.data as Array<{ name: string; artist: string; feedUrl: string; artwork?: string }>) || [];
        setPodcastResults(list);
        if (list.length === 0) setActionResult(`No podcasts found for “${q}”.`);
      } finally {
        setPodcastBusy(false);
      }
    };

    const followPodcast = async (p: { name: string; feedUrl: string }) => {
      const merged = Array.from(new Set([...currentFeedsList, p.feedUrl]));
      const nextCfg = { ...draft, rssFeeds: merged.join(', ') };
      setDraftConfigs((prev) => ({ ...prev, [c.id]: nextCfg }));
      await window.hollo?.updateConnector(c.id, true, nextCfg);
      if (!hasFeedsWidget && state.home) {
        const widgets = state.home.widgets || [];
        const bottom = widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
        await window.hollo?.updateHome({
          ...state.home,
          widgets: [...widgets, { id: `w-feeds-${Date.now()}`, type: 'feeds', size: 'm', grid: { x: 0, y: bottom, w: 8, h: 6 }, config: {} }],
        });
      }
      onRefreshConnectors();
      setActionResult(`Following “${p.name}” — new episodes will show up on your Dashboard and For You.`);
    };

    const syncApplePodcasts = async () => {
      setPodcastBusy(true);
      try {
        const res = await window.hollo?.executeConnector('feeds', 'sync_apple_podcasts', {});
        setActionResult(res?.summary || 'Checked Apple Podcasts.');
        if (res?.ok) {
          if (!hasFeedsWidget && state.home) {
            const widgets = state.home.widgets || [];
            const bottom = widgets.reduce((m, w) => Math.max(m, (w.grid?.y || 0) + (w.grid?.h || 0)), 0);
            await window.hollo?.updateHome({
              ...state.home,
              widgets: [...widgets, { id: `w-feeds-${Date.now()}`, type: 'feeds', size: 'm', grid: { x: 0, y: bottom, w: 8, h: 6 }, config: {} }],
            });
          }
          onRefreshConnectors();
        }
      } finally {
        setPodcastBusy(false);
      }
    };

    return (
      <StudioDialog key={c.id} title={c.name} onClose={() => setManageId(null)} wide={hasFields} focusField={false}>
        <div className="cx-dialog-stack">
          <p className="cx-lead" dir="auto">
            {c.description}
          </p>
          <div className="cx-status-line">
            <CxChip tone={st.tone}>{st.label}</CxChip>
            {c.enabled && c.statusDetail && <span dir="auto">{c.statusDetail}</span>}
          </div>

          {isFeeds && (
            <div className="cx-quickbox">
              <strong>Account connections</strong>
              <p>Sign in here to see YouTube Subscriptions and X Following alongside the sources you add directly in Hollo.</p>
              <div className="cx-actions">
                <Button variant="primary" size="sm" onClick={() => void signInFeed('youtube')}>
                  {draft.useSignedInYouTube ? 'Open YouTube (connected)' : 'Sign in to YouTube'}
                </Button>
                <Button variant="primary" size="sm" onClick={() => void signInFeed('x')}>
                  {draft.useSignedInX ? 'Open X (connected)' : 'Sign in to X'}
                </Button>
              </div>

              <div className="cx-where">
                <strong>Choose your sources</strong>
                <span>In chat, say “Follow @handle on YouTube” or “Follow @handle on X”. Pick a schedule for X watches in chat or Automations. Add YouTube channels or an X List in the fields below.</span>
              </div>

              <div className="cx-where">
                <strong>Follow podcasts</strong>
                <span>{onMac ? 'Connect the Apple Podcasts library on this Mac, or add a show by name or Apple Podcasts link.' : 'Add a show by name or Apple Podcasts link.'}</span>
                <div className="cx-pod-bar">
                  <TextInput
                    value={podcastQuery}
                    onChange={(e) => setPodcastQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void searchPodcastsNow();
                      }
                    }}
                    placeholder="Podcast name or Apple Podcasts link"
                    dir="auto"
                  />
                  <Button variant="primary" size="sm" disabled={podcastBusy || !podcastQuery.trim()} onClick={() => void searchPodcastsNow()}>
                    {podcastBusy ? 'Searching…' : 'Search'}
                  </Button>
                  {onMac && (
                    <Button variant="ghost" size="sm" disabled={podcastBusy} onClick={() => void syncApplePodcasts()}>
                      Import Apple Podcasts
                    </Button>
                  )}
                </div>
                {podcastResults.length > 0 && (
                  <div className="cx-pod-results">
                    {podcastResults.map((p) => {
                      const followed = currentFeedsList.includes(p.feedUrl);
                      return (
                        <div key={p.feedUrl} className="cx-pod-item">
                          {p.artwork && <img src={p.artwork} alt="" className="cx-pod-art" />}
                          <div className="cx-pod-meta">
                            <strong dir="auto">{p.name}</strong>
                            <span dir="auto">{p.artist}</span>
                          </div>
                          <Button variant={followed ? 'ghost' : 'primary'} size="sm" disabled={followed} onClick={() => void followPodcast(p)}>
                            {followed ? 'Following' : '+ Follow'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="cx-where">
                <strong>3. Where your picks appear</strong>
                <span>Dashboard → “YouTube, X &amp; Podcasts” card, Home → “For you today”, and Chat (ask “What’s new on YouTube, X or my podcasts?”).</span>
                <div className="cx-actions">
                  <Button variant="ghost" size="sm" onClick={() => void addFeedsCardToDashboard()}>
                    {hasFeedsWidget ? 'Open Dashboard → YouTube, X & Podcasts' : '+ Add YouTube, X & Podcasts card to Dashboard'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {isMusic && (
            <div className="cx-quickbox">
              <strong>Plays on this computer</strong>
              <p>Just ask in chat: “Play Coldplay” or “תנגן שיר של עידן רייכל”. To let Hollo also see your history and playlists, connect YouTube Music, Spotify or Apple Music under Music.</p>
              <div className="cx-actions">
                <Button variant="primary" size="sm" onClick={() => void runAction(c, 'open_player')}>
                  Open the YouTube Music player
                </Button>
              </div>
            </div>
          )}

          {c.id === 'streaming_guide' && <p className="cx-hint">Get a free key at themoviedb.org → Settings → API. List the services you pay for, and your country, so “what’s new” only shows what you can watch.</p>}

          {c.id === 'email' && (
            <div className="cx-tests">
              <span className="studio-label">Quick setup</span>
              <button type="button" className="cx-test" onClick={() => loadEmailPreset('smtp.gmail.com', 'Gmail preset loaded — enter your Gmail address and a Google App Password, then Save.')}>
                Gmail
              </button>
              <button type="button" className="cx-test" onClick={() => loadEmailPreset('smtp.mail.me.com', 'iCloud Mail preset loaded — enter your Apple ID and an app-specific password, then Save.')}>
                iCloud Mail
              </button>
            </div>
          )}
          {c.id === 'telegram' && <p className="cx-hint">In Telegram, open @BotFather → /newbot, then paste the token below.</p>}
          {c.id === 'home_assistant' && <p className="cx-hint">In Home Assistant, open Profile → Security → Long-Lived Access Tokens and paste it below.</p>}
          {isGoogle && <p className="cx-hint">Easiest setup: in Google Calendar → Settings → your calendar → copy “Secret address in iCal format” and paste it below.</p>}

          {primaryFields.length > 0 && (
            <div className="cx-manage-fields cx-form">
              {primaryFields.map(renderField)}
            </div>
          )}

          {SIGN_IN[c.id] && (
            <div className="cx-quickbox">
              <strong>{c.status === 'online' ? 'Signed in' : 'Connect your account'}</strong>
              <p dir="auto">{SIGN_IN[c.id].text}</p>
              <div className="cx-actions">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    // Save first, so a Client ID typed just now is used, and turn the connection on
                    if (hasFields || !c.enabled) await window.hollo?.updateConnector(c.id, true, getDraft(c));
                    setActionResult(c.id === 'spotify' ? 'Opening Spotify in your browser…' : `Waiting for you to sign in to ${c.name} in the window…`);
                    await runAction(c, 'sign_in');
                  }}
                >
                  {c.status === 'online' ? 'Sign in again' : SIGN_IN[c.id].label}
                </Button>
              </div>
            </div>
          )}

          {advancedFields.length > 0 && (
            <details className="cx-advanced">
              <summary>{isFeeds ? 'Optional: add specific YouTube channels, podcasts, or RSS feeds' : 'Advanced: Gmail search & creating events (Google OAuth)'}</summary>
              <div className="cx-manage-fields cx-form">
                {advancedFields.map(renderField)}
              </div>
            </details>
          )}

          {visibleTests.length > 0 && (
            <div className="cx-tests">
              <span className="studio-label">Try it</span>
              {visibleTests.map((a) => (
                <button
                  key={a.name}
                  type="button"
                  className="cx-test"
                  data-permission={a.permission}
                  data-armed={armedTest === `${c.id}.${a.name}` || undefined}
                  title={`${a.description}${a.permission ? ` · ${PERMISSION_LABEL[a.permission]}` : ''}`}
                  onClick={() => runAction(c, a.name)}
                >
                  <Play size={11} strokeWidth={2} />
                  {armedTest === `${c.id}.${a.name}` ? `Run ${a.name.replace(/_/g, ' ')}` : a.name.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          )}
          {dialogNote}
          <div className="cx-actions">
            {c.enabled ? (
              <>
                {hasFields && (
                  <Button variant="primary" onClick={() => saveConnector(c, true)}>
                    Save changes
                  </Button>
                )}
                <Button
                  variant="ghost"
                  icon={<Power className="w-4 h-4" strokeWidth={1.7} />}
                  onClick={async () => {
                    await saveConnector(c, false);
                    setManageId(null);
                  }}
                >
                  {/* Only something that is really connected can be disconnected; otherwise it's just on */}
                  {c.status === 'online' ? 'Disconnect' : 'Turn off'}
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                onClick={async () => {
                  await saveConnector(c, true);
                  setManageId(null);
                }}
              >
                Connect
              </Button>
            )}
            {dashboards.includes(c.id) && onOpenDashboard && (
              <Button variant="ghost" icon={<ArrowUpRight className="w-4 h-4" strokeWidth={1.7} />} onClick={() => onOpenDashboard(c.id)}>
                Open dashboard
              </Button>
            )}
            {c.isCustom && (
              <Button
                variant="danger"
                title="Delete this connection"
                icon={<Trash2 className="w-4 h-4" strokeWidth={1.7} />}
                onClick={() =>
                  window.hollo?.deleteCustomConnector(c.id).then(() => {
                    setManageId(null);
                    onRefreshConnectors();
                  })
                }
              >
                Delete
              </Button>
            )}
          </div>
        </div>
      </StudioDialog>
    );
  };

  const mcpDialog = (
    <StudioDialog key={MCP_ROW} title="MCP servers" onClose={() => setManageId(null)} wide focusField={false}>
      <div className="cx-dialog-stack">
        <p className="cx-lead">Plug-in tools for {assistant} — files, GitHub, notes, calendars.</p>
        {mcpServers.length === 0 ? (
          <div className="cx-empty">
            <CxGlyph tone="sage">
              <Server {...ICON} />
            </CxGlyph>
            <strong>No MCP servers yet</strong>
            <span>Add one to give {assistant} new tools.</span>
          </div>
        ) : (
          <div className="cx-list">
            {mcpServers.map((srv) => {
              const chip = mcpChip(srv);
              return (
                <div key={srv.id} className="cx-item">
                  <div className="cx-row">
                    <CxGlyph tone="sand">
                      <Server {...ICON} />
                    </CxGlyph>
                    <div className="cx-copy">
                      <strong dir="auto">{srv.name}</strong>
                      <span className="cx-mono cx-desc" dir="ltr" title={srv.transport === 'stdio' ? `${srv.command} ${(srv.args || []).join(' ')}` : srv.url}>
                        {srv.transport === 'stdio' ? `${srv.command} ${(srv.args || []).join(' ')}` : srv.url}
                      </span>
                      {(Object.keys(srv.env || {}).length > 0 || Object.keys(srv.headers || {}).length > 0) && (
                        <span className="cx-desc cx-mono" dir="ltr">
                          {[...Object.keys(srv.env || {}), ...Object.keys(srv.headers || {})].map((k) => `${k}=••••`).join('  ')}
                        </span>
                      )}
                      {srv.lastError && <span className="cx-warn">{srv.lastError}</span>}
                    </div>
                    <div className="cx-end">
                      <CxChip tone={chip.tone}>{chip.label}</CxChip>
                      <button type="button" className="cx-quiet" onClick={() => connectMcp(srv)}>
                        {srv.status === 'connected' ? 'Reconnect' : 'Connect'}
                      </button>
                      <button type="button" className="cx-icon-btn" title="Remove this MCP server" aria-label={`Remove ${srv.name}`} onClick={() => window.hollo?.removeMcpServer(srv.id)}>
                        <Trash2 size={16} strokeWidth={1.6} />
                      </button>
                    </div>
                  </div>
                  {srv.tools && srv.tools.length > 0 && (
                    <div className="cx-tools">
                      {srv.tools.map((t) => (
                        <span key={t.name} className="cx-chip cx-mono" title={t.description}>
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {dialogNote}
        <div className="cx-actions">
          <Button
            variant="primary"
            icon={<Plus className="w-4 h-4" strokeWidth={1.8} />}
            onClick={() => {
              setManageId(null);
              setAddStep('mcp');
            }}
          >
            Add MCP server
          </Button>
        </div>
      </div>
    </StudioDialog>
  );

  const addTitle = addStep === 'mcp' ? 'MCP server' : addStep === 'custom' ? 'Webhook / REST' : 'Add connection';
  const dialogOpen = Boolean(addStep || manageId);

  return (
    <Page wide className="cx-page">
      <PageHeader
        title="Connections"
        subtitle={`Choose what ${assistant} can reach from this computer.`}
        actions={
          <>
            <Button variant="ghost" className="cx-refresh" title="Refresh status" aria-label="Refresh status" icon={<RefreshCw className="w-4 h-4" strokeWidth={1.6} />} onClick={onRefreshConnectors} />
            <Button variant="primary" icon={<Plus className="w-4 h-4" strokeWidth={1.8} />} onClick={() => setAddStep('menu')}>
              Add connection
            </Button>
          </>
        }
      />

      {header}

      <div className="cx-banner cx-privacy">
        <CxGlyph tone="sage">
          <Lock {...ICON} />
        </CxGlyph>
        <div>
          <strong>Private messages stay on this computer</strong>
          <p>You choose which chats {assistant} may read and surface.</p>
        </div>
        {onNavigate && (
          <button type="button" className="cx-banner-link" onClick={() => onNavigate('messages_settings')}>
            Privacy settings
          </button>
        )}
      </div>

      {actionResult && !dialogOpen && <CxNote onDismiss={() => setActionResult(null)}>{actionResult}</CxNote>}

      <div className="cx-filters" role="tablist" aria-label="Show connections">
        {filters.map((f) => (
          <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className="cx-filter" onClick={() => setFilter(f.key)}>
            {f.label}
            {f.count !== undefined && <small>{f.count}</small>}
          </button>
        ))}
      </div>

      <div className="cx-groups">
        {shownSections.map((sec) => panel(sec.title, sec.rows, sec.hint))}
        {shownSections.length === 0 && panel(filter === 'connected' ? 'Nothing connected yet' : 'Nothing here', [], undefined)}
      </div>

      {managed && renderManage(managed)}
      {manageId === MCP_ROW && mcpDialog}

      {addStep && (
        <StudioDialog key={`add-${addStep}`} title={addTitle} onClose={closeAdd} wide={addStep !== 'menu'}>
          {addStep === 'menu' && (
            <div className="cx-add-list">
              {addItems.map((item, i) => (
                <React.Fragment key={item.key}>
                  {item.group && item.group !== addItems[i - 1]?.group && <span className="cx-add-group">{item.group}</span>}
                  <button type="button" onClick={item.onClick}>
                    {item.icon}
                    <span>{item.label}</span>
                    {item.hint && <small>{item.hint}</small>}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}

          {addStep === 'custom' && (
            <form onSubmit={addCustom} className="cx-form">
              <div className="cx-form-row">
                <Field label="Name">
                  <TextInput value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="e.g. Home Assistant" required autoFocus />
                </Field>
                <Field label="Method">
                  <SelectInput value={customMethod} onChange={(e) => setCustomMethod(e.target.value as 'GET' | 'POST' | 'PUT')}>
                    <option value="POST">POST</option>
                    <option value="GET">GET</option>
                    <option value="PUT">PUT</option>
                  </SelectInput>
                </Field>
              </div>
              <Field label="Endpoint URL">
                <TextInput value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} placeholder="https://…" dir="ltr" required />
              </Field>
              <Field label="What does it do?">
                <TextInput value={customDesc} onChange={(e) => setCustomDesc(e.target.value)} placeholder={`Short description, so ${assistant} knows when to use it`} />
              </Field>
              <div className="cx-actions">
                <button type="button" className="cx-back" onClick={() => setAddStep('menu')}>
                  <ChevronLeft size={15} strokeWidth={1.7} /> All options
                </button>
                <span style={{ flex: 1 }} />
                <Button type="submit" variant="primary">
                  Add webhook
                </Button>
              </div>
            </form>
          )}

          {addStep === 'mcp' && (
            <form onSubmit={addMcp} className="cx-form">
              <div className="cx-form-row">
                <Field label="Name">
                  <TextInput value={mcpName} onChange={(e) => setMcpName(e.target.value)} placeholder="e.g. Apple Notes" required autoFocus />
                </Field>
                <Field label="Type">
                  <SelectInput value={mcpTransport} onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'http')}>
                    <option value="stdio">Local command</option>
                    <option value="http">HTTP URL</option>
                  </SelectInput>
                </Field>
              </div>
              {mcpTransport === 'stdio' ? (
                <>
                  <Field label="Command">
                    <TextInput value={mcpCommand} onChange={(e) => setMcpCommand(e.target.value)} placeholder="npx, uvx, node…" dir="ltr" />
                  </Field>
                  <Field label="Arguments">
                    <TextInput value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} placeholder="Space-separated arguments" className="font-mono" dir="ltr" />
                  </Field>
                  <Field label="Environment variables (optional)" hint="One KEY=value per line. Values are stored encrypted and never shown again.">
                    <TextArea value={mcpEnv} onChange={(e) => setMcpEnv(e.target.value)} placeholder="GITHUB_TOKEN=…" className="font-mono cx-secret-lines" dir="ltr" rows={2} spellCheck={false} autoComplete="off" />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="URL">
                    <TextInput value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="http://localhost:3333/mcp" dir="ltr" />
                  </Field>
                  <Field label="Headers (optional)" hint="One Name: value per line. Values are stored encrypted and never shown again.">
                    <TextArea value={mcpHeaders} onChange={(e) => setMcpHeaders(e.target.value)} placeholder="Authorization: Bearer …" className="font-mono cx-secret-lines" dir="ltr" rows={2} spellCheck={false} autoComplete="off" />
                  </Field>
                </>
              )}
              <div className="cx-actions">
                <button type="button" className="cx-back" onClick={() => setAddStep('menu')}>
                  <ChevronLeft size={15} strokeWidth={1.7} /> All options
                </button>
                <span style={{ flex: 1 }} />
                <Button type="submit" variant="primary">
                  Add MCP server
                </Button>
              </div>
            </form>
          )}
        </StudioDialog>
      )}
    </Page>
  );
};

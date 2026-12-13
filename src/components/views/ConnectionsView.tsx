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
  Users,
  ListChecks,
  Headphones,
  Newspaper,
  Pencil,
  Star,
} from 'lucide-react';
import { Button, Field, Page, PageHeader, SelectInput, Switch, TextArea, TextInput } from '../ui';
import { parseKeyValueLines } from '../../../electron/engine/mcpProtocol';
import { ConnectorSummary, McpServerConfig, NavView, HolloAppState } from '../../types/hollo';
import { assistantNameOf } from '../../utils/assistantName';
import { useI18n } from '../../i18n';
import { TagChipInput, splitTagString } from '../TagChipInput';
import { extensionConnectorLooks } from '../../extensions';
import { CONNECTION_GROUPS, GROUPED_IDS, PART_KEYS, PART_TEST, Part, SOURCE_TILES, TILES, TILE_GROUPS, Tile, TileGroup, clearPartConfig, partIsSet, partStatusDetail } from '../../utils/connectionGroups';
import { SOURCES, featureMode } from '../../../electron/engine/capabilities';
import { methodsHere, methodsInUse, sourceStatus, viaLine, type SourceContext } from '../../utils/sources';
import { useCapabilities } from '../settings/CapabilitySettings';
import { MessagesPanel, SourcePanel } from './SourcePanel';
type FeedPart = Part;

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

/** Extract up to 6 concise, readable preview lines from a connector test payload (`res.data`). */
function extractPreviewLines(data: unknown): string[] {
  if (!data) return [];
  const toLine = (item: unknown): string => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    const r = item as Record<string, unknown>;
    const main = String(r.title || r.subject || r.name || r.label || r.summary || r.text || '').replace(/\s+/g, ' ').trim();
    const sub = [r.author, r.from, r.artist, r.list, r.due, r.date, r.last, r.published]
      .map((x) => (x ? String(x).replace(/\s+/g, ' ').trim() : ''))
      .filter(Boolean)
      .slice(0, 2)
      .join(' · ');
    if (main) return sub ? `${main} — ${sub}` : main;
    if (r.url) return String(r.url);
    return '';
  };
  let arr: unknown[] | null = null;
  if (Array.isArray(data)) arr = data;
  else if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const k of ['items', 'shows', 'messages', 'playlists', 'tracks', 'hits', 'results', 'events', 'candidates']) {
      const v = obj[k];
      if (Array.isArray(v)) { arr = v; break; }
      if (typeof v === 'string' && v.trim() && v !== 'none') {
        return v.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 6);
      }
    }
  }
  if (!arr) return [];
  return arr.map(toLine).filter(Boolean).slice(0, 6);
}

/** Dismissable result note with optional structured data preview (red dot on errors). */
export const CxNote: React.FC<{ children: React.ReactNode; preview?: string[]; isError?: boolean; onDismiss: () => void }> = ({ children, preview, isError, onDismiss }) => (
  <div className="cx-note" data-err={isError || undefined} role="status">
    <i aria-hidden="true" />
    <div className="cx-note-body">
      <span dir="auto">{children}</span>
      {preview && preview.length > 0 && (
        <ul className="cx-note-preview">
          {preview.map((line, idx) => (
            <li key={idx} dir="auto">{line}</li>
          ))}
        </ul>
      )}
    </div>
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
/** Parts of Hollo itself (core) or already shown as top-level source tiles: keep Advanced focused on MCP, webhooks & extensions. */
const BUILT_IN_FEATURES = [
  'watches', 'helpers', 'spaces',
  'calendar', 'sports', 'discover', 'files', 'reminders', 'whatsapp',
  'memory', 'activity', 'computer', 'projects', 'meetings', 'chat_files',
];
/** A Space's own records (data-<id>) live in Hollo: nothing to connect */
const isSpaceRecords = (id: string) => id.startsWith('data-');
const OFFICIAL_ORDER = GROUPED_IDS;
/** Filter chips over the page: everything, what's on, then one per group */
type Filter = 'all' | 'connected' | string;
/** Opens a sign-in window or the browser for accounts that have no API key to paste */
const SIGN_IN: Record<string, { label: string; text: string; steps?: string[]; link?: { label: string; url: string }; copyUri?: string }> = {
  youtube_music: { label: 'Sign in to YouTube Music', text: 'Sign in once in the window that opens; it closes by itself when you’re in. If Google asks for a passkey, choose “Try another way” and use your password or your phone: passkeys only work in a full browser.' },
  netflix: { label: 'Sign in to Netflix', text: 'Sign in once in the window that opens; it closes by itself when you’re in. Hollo reads your viewing activity and My List on this computer only.' },
  spotify: {
    label: 'Sign in with Spotify',
    text: 'Spotify requires your own free app and a Spotify Premium account:',
    steps: [
      'Open Spotify Developer Dashboard → Create app.',
      'Add the Redirect URI below and select Web API.',
      'Copy the Client ID into the field above, then click Sign in with Spotify.',
    ],
    link: { label: 'Open Spotify Developer Dashboard', url: 'https://developer.spotify.com/dashboard' },
    copyUri: 'http://127.0.0.1:43821/callback',
  },
  google_workspace: {
    label: 'Sign in with Google',
    text: 'For read-only Google Calendar, pasting your Secret iCal URL above works immediately. For two-way Calendar & direct Gmail search:',
    steps: [
      'Open Google Cloud Console → Credentials → Create OAuth Client ID (Desktop app).',
      'Enable the Google Calendar API (and Gmail API if you want direct Gmail).',
      'Paste Client ID and Client Secret below, then click Sign in with Google. (Tip: for quick Gmail without Google Cloud, use Email → Gmail preset with a Google App Password.)',
    ],
    link: { label: 'Open Google Cloud Credentials', url: 'https://console.cloud.google.com/apis/credentials' },
    copyUri: 'http://127.0.0.1:43822/callback',
  },
  microsoft365: {
    label: 'Sign in with Microsoft',
    text: 'Connect Outlook Mail, Calendar, and Microsoft To Do with a free personal app registration:',
    steps: [
      'Open Azure Portal → App registrations → New registration (choose Personal & organizational accounts).',
      'Under Authentication, enable “Allow public client flows”.',
      'Paste the Application (client) ID above, then click Sign in with Microsoft.',
    ],
    link: { label: 'Open Azure App Registrations', url: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade' },
  },
};
const MCP_ROW = '__mcp';
/** Sites and OAuth connectors with their own sign-out action: Disconnect also signs them out */
const SIGNED_IN_SITES = ['youtube_music', 'netflix', 'spotify', 'google_workspace', 'microsoft365'];

/**
 * One word for each row: Off (turned off), On (a part of Hollo that works on this computer), Connected
 * (reaches an outside service or app), or what it still needs. "Available" read as "not installed yet".
 */
const statusOf = (c: ConnectorSummary, outside: boolean): { tone: CxTone; label: string } => {
  if (!c.enabled) return { tone: '', label: 'Off' };
  if (c.status === 'online') return { tone: 'sage', label: outside ? 'Connected' : 'On' };
  if (c.status === 'configured') return { tone: '', label: outside ? 'Ready' : 'On' };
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
  const manageIdRef = useRef<string | null>(null);
  manageIdRef.current = manageId;
  const [draftConfigs, setDraftConfigs] = useState<Record<string, Record<string, unknown>>>({});
  const [actionResult, setActionResult] = useState<string | null>(null);
  const [actionPreview, setActionPreview] = useState<string[]>([]);
  const [podcastQuery, setPodcastQuery] = useState('');
  // WhatsApp line: the Cloudflare token is used once to set up the relay, never saved
  const [cfToken, setCfToken] = useState('');
  const [podcastResults, setPodcastResults] = useState<Array<{ name: string; artist: string; feedUrl: string; artwork?: string }>>([]);
  const [podcastBusy, setPodcastBusy] = useState(false);

  // Custom connector form
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customMethod, setCustomMethod] = useState<'GET' | 'POST' | 'PUT'>('POST');
  const [customHeaders, setCustomHeaders] = useState('');

  // MCP server form
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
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
  const runAction = async (c: ConnectorSummary, actionName: string, params: Record<string, unknown> = {}) => {
    const permission = c.actions.find((a) => a.name === actionName)?.permission;
    const key = `${c.id}.${actionName}`;
    if ((permission === 'send' || permission === 'destructive') && armedTest !== key) {
      setArmedTest(key);
      setActionPreview([]);
      setActionResult(permission === 'send'
        ? `${actionName.replace(/_/g, ' ')} sends for real on your behalf. Click it again to run it.`
        : `${actionName.replace(/_/g, ' ')} takes effect for real and may not be undone. Click it again to run it.`);
      return;
    }
    setArmedTest(null);
    const openedId = manageIdRef.current;
    // Persist unsaved draft edits before testing so actions like WhatsApp send_test or Tavily test_search use the current form values
    if (draftConfigs[c.id] && actionName !== 'sign_in' && actionName !== 'sign_out') {
      await window.hollo?.updateConnector(c.id, c.enabled, getDraft(c));
    }
    if (actionName !== 'sign_in') {
      setActionPreview([]);
      setActionResult(`Running ${actionName.replace(/_/g, ' ')}…`);
    }
    const res = await window.hollo?.executeConnector(c.id, actionName, params);
    if (manageIdRef.current !== openedId) return;
    setActionPreview(res?.ok ? extractPreviewLines(res.data) : []);
    setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}${res.error ? ` (${res.error})` : ''}` : 'Done');
    onRefreshConnectors();
  };

  const closeAdd = () => {
    setAddStep(null);
    setEditingMcpId(null);
  };
  const closeManage = () => {
    setManageId(null);
    setActionResult(null);
    setActionPreview([]);
    setArmedTest(null);
    setPodcastQuery('');
    setPodcastResults([]);
  };
  const openManage = (id: string) => {
    setAddStep(null);
    setEditingMcpId(null);
    setActionResult(null);
    setActionPreview([]);
    setArmedTest(null);
    setPodcastQuery('');
    setPodcastResults([]);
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
      headers: parseKeyValueLines(customHeaders, ':'),
      actionName: 'invoke',
      actionDescription: 'Invoke custom endpoint',
      enabled: true,
    });
    const addedName = customName.trim();
    setCustomName('');
    setCustomDesc('');
    setCustomUrl('');
    setCustomHeaders('');
    closeAdd();
    onRefreshConnectors();
    setActionResult(`✓ Added “${addedName}” — find it under Advanced to test or manage.`);
  };

  const addMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim()) return;
    const savedName = mcpName.trim();
    const existing = editingMcpId ? mcpServers.find((s) => s.id === editingMcpId) : undefined;
    const newEnv = mcpTransport === 'stdio' ? parseKeyValueLines(mcpEnv, '=') : undefined;
    const newHeaders = mcpTransport === 'http' ? parseKeyValueLines(mcpHeaders, ':') : undefined;
    if (editingMcpId) {
      await window.hollo?.removeMcpServer(editingMcpId);
    }
    await window.hollo?.addMcpServer({
      name: savedName,
      transport: mcpTransport,
      command: mcpTransport === 'stdio' ? mcpCommand.trim() : undefined,
      args: mcpTransport === 'stdio' ? mcpArgs.trim().split(/\s+/).filter(Boolean) : undefined,
      url: mcpTransport === 'http' ? mcpUrl.trim() : undefined,
      env: mcpTransport === 'stdio' ? (Object.keys(newEnv || {}).length ? newEnv : existing?.env) : undefined,
      headers: mcpTransport === 'http' ? (Object.keys(newHeaders || {}).length ? newHeaders : existing?.headers) : undefined,
      enabled: true,
    });
    setMcpName('');
    setMcpEnv('');
    setMcpHeaders('');
    setEditingMcpId(null);
    closeAdd();
    openManage(MCP_ROW);
    setActionResult(`✓ ${savedName} saved — click Connect to load its tools.`);
  };

  const editMcp = (srv: McpServerConfig) => {
    setEditingMcpId(srv.id);
    setMcpName(srv.name);
    setMcpTransport(srv.transport);
    setMcpCommand(srv.command || 'npx');
    setMcpArgs((srv.args || []).join(' '));
    setMcpUrl(srv.url || 'http://localhost:3333/mcp');
    setMcpEnv('');
    setMcpHeaders('');
    closeManage();
    setAddStep('mcp');
  };

  const loadEmailPreset = (smtpHost: string, imapHost: string, note: string) => {
    const emailConn = connectors.find((x) => x.id === 'email');
    if (!emailConn) return;
    setDraftConfigs((prev) => ({
      ...prev,
      email: { ...(prev.email || emailConn.config || {}), smtpHost, smtpPort: 587, imapHost },
    }));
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

  // ----- tiles: Connected on top, then Add more in three groups, then Advanced (folded) -----
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const winHost = state.hostPlatform === 'win32';
  const titleOf = (t: Tile, c: ConnectorSummary) =>
    t.key === 'mac_system' ? (onMac ? 'This Mac' : winHost ? 'This PC' : t.title!) : t.title || c.name;
  const tiles = TILES.map((t) => ({ t, c: byId(t.connectorId) })).filter((x): x is { t: Tile; c: ConnectorSummary } => Boolean(x.c));

  // ----- sources (Mail, Calendar…) and your own chats: one tile each, with how they are reached -----
  const { caps, save: saveCaps, error: capsError } = useCapabilities(state);
  const srcCtx: SourceContext = { platform: state.hostPlatform, connectors: Object.fromEntries(connectors.map((c) => [c.id, { enabled: c.enabled, status: c.status, statusDetail: c.statusDetail }])) };
  type SrcTile = { key: string; group: TileGroup; title: string; text: string; on: boolean; label: string; icon: React.ReactNode; tone: CxTone };
  const SRC_LOOK: Record<string, { icon: React.ReactNode; tone: CxTone }> = {
    mail: { icon: <Mail {...ICON} />, tone: 'lilac' },
    calendar: { icon: <Calendar {...ICON} />, tone: 'rose' },
    contacts: { icon: <Users {...ICON} />, tone: 'sand' },
    notes: { icon: <ListChecks {...ICON} />, tone: 'sage' },
    files: { icon: <FolderOpen {...ICON} />, tone: 'sand' },
    whatsapp: { icon: <MessageCircle {...ICON} />, tone: 'sage' },
    telegram: { icon: <Send {...ICON} />, tone: 'lilac' },
  };
  const srcTiles: SrcTile[] = SOURCE_TILES.flatMap(({ key, group }): SrcTile[] => {
    const [kind, id] = key.split(':');
    if (kind === 'msg') {
      const on = id === 'whatsapp' ? Boolean(state.privacy?.whatsappEnabled) : Boolean(state.privacy?.telegramEnabled);
      if (id === 'whatsapp' && !onMac && !winHost) return [];
      const title = id === 'whatsapp' ? 'WhatsApp' : 'Telegram';
      return [{ key, group, title, on, text: on ? (id === 'whatsapp' ? 'read on this computer · chats you pick' : 'your account · read-only') : id === 'whatsapp' ? 'Your chats, read on this computer.' : 'Your own chats and channels.', label: on ? '' : '+ Turn on', ...SRC_LOOK[id] }];
    }
    const def = SOURCES.find((x) => x.id === id);
    if (!def || !methodsHere(def, state.hostPlatform).length) return [];
    let status = sourceStatus(def, caps, srcCtx);
    if (id === 'files' && featureMode(caps, 'files') === 'off') status = 'off';
    const on = status === 'on';
    return [{ key, group, title: def.label, on, text: on ? viaLine(def, caps, srcCtx) : status === 'off' ? `Turned off · ${def.detail}` : def.detail, label: on ? '' : status === 'off' ? 'Turned off' : '+ Set up', ...SRC_LOOK[id] }];
  });
  const srcMatches = (x: SrcTile) => !q || `${x.title} ${x.text}`.toLowerCase().includes(q);
  const connectedSrc = srcTiles.filter((x) => x.on && srcMatches(x));

  // ----- one Google sign-in, several services: each one is allowed (or not) on its own -----
  const [ytOpts, setYtOpts] = useState<{ signedIn: boolean; youtube: boolean }>({ signedIn: false, youtube: false });
  const ytmStatus = byId('youtube_music')?.status;
  useEffect(() => {
    let live = true;
    void window.hollo?.executeConnector('youtube_music', 'sign_in_options', {}).then((r) => {
      const d = r?.data as { signedIn?: boolean; youtube?: boolean } | undefined;
      if (live && d) setYtOpts({ signedIn: Boolean(d.signedIn), youtube: Boolean(d.youtube) });
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ytmStatus, connectors.length]);
  const googleWs = byId('google_workspace');
  const googleOnline = Boolean(googleWs?.enabled && (googleWs.status === 'online' || googleWs.status === 'configured'));
  const feedsConn = byId('feeds');
  const ytAllowed = Boolean(feedsConn?.enabled && feedsConn.config?.useSignedInYouTube);
  const viaGoogle = (id: string) => {
    const def = SOURCES.find((x) => x.id === id);
    return Boolean(def && methodsInUse(def, caps, srcCtx).some((m) => m.id === 'google'));
  };
  const allowYtMusic = async () => {
    setActionResult('Using your YouTube sign-in for YouTube Music…');
    await window.hollo?.updateConnector('youtube_music', true, byId('youtube_music')?.config || {});
    const res = await window.hollo?.executeConnector('youtube_music', 'use_youtube_signin', {});
    setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}` : 'Done');
    onRefreshConnectors();
  };
  const googleRows: Array<{ key: string; name: string; state: string; on: boolean; action: React.ReactNode }> = [
    {
      key: 'youtube',
      name: 'YouTube',
      on: ytOpts.youtube && ytAllowed,
      state: ytOpts.youtube ? (ytAllowed ? 'Allowed · your subscriptions' : 'Signed in · not used') : 'Not signed in',
      action: <button type="button" className="cx-quiet" onClick={() => openManage('feeds:youtube')}>Manage</button>,
    },
    {
      key: 'youtube_music',
      name: 'YouTube Music',
      on: ytOpts.signedIn,
      state: ytOpts.signedIn ? 'Allowed · history, likes, playlists' : ytOpts.youtube ? 'Not allowed yet' : 'Not signed in',
      action: ytOpts.signedIn || !ytOpts.youtube
        ? <button type="button" className="cx-quiet" onClick={() => openManage('youtube_music')}>{ytOpts.signedIn ? 'Manage' : 'Sign in'}</button>
        : <button type="button" className="cx-quiet cx-quiet--go" onClick={() => void allowYtMusic()}>Allow</button>,
    },
    {
      key: 'gmail',
      name: 'Gmail',
      on: viaGoogle('mail'),
      state: viaGoogle('mail') ? 'Used for Mail' : `Not used${sourceStatus(SOURCES[0], caps, srcCtx) === 'on' ? ` · ${viaLine(SOURCES[0], caps, srcCtx)}` : ''}`,
      action: <button type="button" className="cx-quiet" onClick={() => openManage('source:mail')}>Manage</button>,
    },
    {
      key: 'gcal',
      name: 'Google Calendar',
      on: viaGoogle('calendar'),
      state: viaGoogle('calendar') ? 'Used for Calendar' : `Not used${sourceStatus(SOURCES[1], caps, srcCtx) === 'on' ? ` · ${viaLine(SOURCES[1], caps, srcCtx)}` : ''}`,
      action: <button type="button" className="cx-quiet" onClick={() => openManage('source:calendar')}>Manage</button>,
    },
  ];
  const showGoogle = (ytOpts.youtube || ytOpts.signedIn || googleOnline) && (!q || /google|youtube|gmail|calendar/.test(q));
  const googleCard = showGoogle ? (
    <section className="cx-sec">
      <h3 className="cx-sec__title">
        Accounts <small>sign in once; each service still needs its own OK</small>
      </h3>
      <div className="cx-acct">
        <div className="cx-acct__head">
          <CxGlyph tone="sand">
            <span className="cx-g">G</span>
          </CxGlyph>
          <span className="cx-copy">
            <strong>Google</strong>
            <span className="cx-desc">Signing one service in or out doesn’t change the others.</span>
          </span>
        </div>
        <div className="cx-acct__svcs">
          {googleRows.map((r) => (
            <div key={r.key} className="cx-svc" data-on={r.on || undefined}>
              <span className="cx-svc__copy">
                <strong>{r.name}</strong>
                <small dir="auto">{r.state}</small>
              </span>
              {r.action}
            </div>
          ))}
        </div>
      </div>
    </section>
  ) : null;
  const addSrc = srcTiles.filter((x) => !x.on && srcMatches(x));
  const renderSrcTile = (x: SrcTile) => (
    <button key={x.key} type="button" className="cx-tile" data-on={x.on || undefined} onClick={() => openManage(x.key)}>
      {x.on && <i className="cx-tile__dot" data-ok aria-label="Connected" />}
      <span className="cx-tile__head">
        <CxGlyph tone={x.tone}>{x.icon}</CxGlyph>
        <strong dir="auto">{x.title}</strong>
      </span>
      <span className={`cx-tile__text${x.on ? ' cx-tile__via' : ''}`} dir="auto">
        {x.text}
      </span>
      {!x.on && <span className="cx-tile__add" data-off={x.label === 'Turned off' || undefined}>{x.label}</span>}
    </button>
  );
  const isOnTile = ({ t, c }: { t: Tile; c: ConnectorSummary }) => c.enabled && (!t.part || partIsSet(t.part, c.config || {}));
  const matches = ({ t, c }: { t: Tile; c: ConnectorSummary }) => !q || `${titleOf(t, c)} ${t.short || ''} ${c.description}`.toLowerCase().includes(q);
  const connectedTiles = tiles.filter((x) => isOnTile(x) && !x.t.basic && matches(x));
  const addTiles = tiles.filter((x) => (!isOnTile(x) || x.t.basic) && matches(x));
  const onCount = tiles.filter((x) => isOnTile(x) && !x.t.basic).length + srcTiles.filter((x) => x.on).length + (mcpConnected ? 1 : 0);
  const tileIds = new Set(TILES.map((t) => t.connectorId));
  const advancedList = connectors.filter((c) => !tileIds.has(c.id) && !BUILT_IN_FEATURES.includes(c.id) && !isSpaceRecords(c.id)).filter((c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q));
  const advancedOn = advancedList.filter((c) => c.enabled).length + (mcpConnected ? 1 : 0);

  const addLabel = (t: Tile, c: ConnectorSummary) =>
    SIGN_IN[c.id] ? '+ Sign in' : t.part ? '+ Add' : c.configSchema.some((f) => f.type === 'password' || f.type === 'url' || f.type === 'text') ? '+ Set up' : '+ Turn on';
  const renderTile = ({ t, c }: { t: Tile; c: ConnectorSummary }) => {
    const on = isOnTile({ t, c });
    const healthy = c.status === 'online' || c.status === 'configured';
    const look = t.part === 'youtube'
      ? { icon: <Play {...ICON} />, tone: 'rose' as CxTone }
      : t.part === 'x'
        ? { icon: <span className="cx-x">𝕏</span>, tone: '' as CxTone }
        : t.part === 'podcasts'
          ? { icon: <Headphones {...ICON} />, tone: 'lilac' as CxTone }
          : t.part === 'news'
            ? { icon: <Newspaper {...ICON} />, tone: 'sand' as CxTone }
            : lookOf(c);
    const attention = on && !t.part ? attentionOf(c) : '';
    const subtitle = on && t.part ? partStatusDetail(t.part, c.config || {}) : (attention || t.short || c.description);
    return (
      <button key={t.key} type="button" className="cx-tile" data-on={on || undefined} onClick={() => openManage(t.key)}>
        {on && !t.basic && <i className="cx-tile__dot" data-ok={healthy || undefined} aria-label={healthy ? 'Connected' : 'Needs attention'} />}
        <span className="cx-tile__head">
          <CxGlyph tone={look.tone}>{look.icon}</CxGlyph>
          <strong dir="auto">{titleOf(t, c)}</strong>
        </span>
        <span className={`cx-tile__text${attention ? ' cx-warn' : ''}`} dir="auto">
          {subtitle}
        </span>
        {!on || t.basic ? <span className="cx-tile__add" data-basic={t.basic || undefined}>{t.basic ? (c.enabled ? 'On' : 'Off') : addLabel(t, c)}</span> : null}
      </button>
    );
  };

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

  // ----- add-connection menu (spacious 2-column grid aligned with TILE_GROUPS) -----
  type AddItem = { key: string; label: string; hint?: string; icon: React.ReactNode; tone?: CxTone; onClick: () => void; group: string };
  const tileAddItems: AddItem[] = TILE_GROUPS.flatMap((g) =>
    tiles
      .filter(({ t, c }) => t.group === g.key && !t.basic && !isOnTile({ t, c }))
      .map(({ t, c }) => {
        const look = t.part === 'youtube'
          ? { icon: <Play size={16} strokeWidth={1.6} />, tone: 'rose' as CxTone }
          : t.part === 'x'
            ? { icon: <span className="cx-x">𝕏</span>, tone: '' as CxTone }
            : t.part === 'podcasts'
              ? { icon: <Headphones size={16} strokeWidth={1.6} />, tone: 'lilac' as CxTone }
              : t.part === 'news'
                ? { icon: <Newspaper size={16} strokeWidth={1.6} />, tone: 'sand' as CxTone }
                : { icon: React.cloneElement(lookOf(c).icon as React.ReactElement<{ size?: number }>, { size: 16 }), tone: lookOf(c).tone };
        return {
          key: t.key,
          label: titleOf(t, c),
          hint: t.short || c.description,
          icon: look.icon,
          tone: look.tone,
          group: g.title,
          onClick: () => openManage(t.key),
        };
      })
  );
  const extraNotYet = connectors
    .filter((c) => !c.enabled && !tileIds.has(c.id) && !BUILT_IN_FEATURES.includes(c.id) && !isSpaceRecords(c.id))
    .map((c): AddItem => ({
      key: c.id,
      label: c.name,
      hint: c.description,
      icon: React.cloneElement(lookOf(c).icon as React.ReactElement<{ size?: number }>, { size: 16 }),
      tone: lookOf(c).tone,
      group: 'More',
      onClick: () => openManage(c.id),
    }));
  const addItems: AddItem[] = [
    ...tileAddItems,
    ...extraNotYet,
    {
      group: 'For developers',
      key: 'github',
      label: 'GitHub',
      hint: 'MCP server · issues, PRs & repos (needs token)',
      icon: <Github size={16} strokeWidth={1.6} />,
      onClick: () => {
        setEditingMcpId(null);
        setMcpName('GitHub');
        setMcpTransport('stdio');
        setMcpCommand('npx');
        setMcpArgs('-y @modelcontextprotocol/server-github');
        setMcpEnv('GITHUB_PERSONAL_ACCESS_TOKEN=');
        setAddStep('mcp');
      },
    },
    {
      group: 'For developers',
      key: 'files',
      label: 'Files on this computer',
      hint: 'MCP server · expose ~/Documents',
      icon: <FolderOpen size={16} strokeWidth={1.6} />,
      onClick: () => {
        setEditingMcpId(null);
        setMcpName('Local files');
        setMcpTransport('stdio');
        setMcpCommand('npx');
        setMcpArgs('-y @modelcontextprotocol/server-filesystem ~/Documents');
        setMcpEnv('');
        setAddStep('mcp');
      },
    },
    { group: 'For developers', key: 'mcp', label: 'Any MCP server', hint: 'Local stdio command or HTTP URL', icon: <Server size={16} strokeWidth={1.6} />, onClick: () => { setEditingMcpId(null); setAddStep('mcp'); } },
    { group: 'For developers', key: 'custom', label: 'Webhook / REST', hint: 'Call your own HTTP endpoint with optional auth headers', icon: <Webhook size={16} strokeWidth={1.6} />, onClick: () => setAddStep('custom') },
  ];

  const [managedId, managedPart] = (manageId || '').split(':') as [string, FeedPart | undefined];
  const managed = manageId && manageId !== MCP_ROW ? connectors.find((c) => c.id === managedId) : undefined;
  const managedSource = managedId === 'source' ? SOURCES.find((x) => x.id === (managedPart as string)) : undefined;
  const managedChat = managedId === 'msg' ? (managedPart as string as 'whatsapp' | 'telegram') : undefined;

  const dialogNote = actionResult && (
    <CxNote preview={actionPreview} isError={actionResult.startsWith('✕')} onDismiss={() => { setActionResult(null); setActionPreview([]); }}>
      {actionResult}
    </CxNote>
  );

  const renderManage = (c: ConnectorSummary, part?: FeedPart) => {
    const draft = getDraft(c);
    const tile = part ? TILES.find((t) => t.key === `${c.id}:${part}`) : undefined;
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
    const partKeys = part ? PART_KEYS[part] : undefined;
    const primaryFields = partKeys ? c.configSchema.filter((f) => partKeys.includes(f.key)) : c.configSchema.filter((f) => !advancedKeys.has(f.key));
    const advancedFields = partKeys ? [] : c.configSchema.filter((f) => advancedKeys.has(f.key));

    const TAG_FIELDS = new Set(['youtubeChannels', 'podcastFeeds', 'newsFeeds', 'rssFeeds', 'preferredPodcastShows']);
    const renderField = (field: ConnectorSummary['configSchema'][number]) => (
      <Field key={field.key} label={field.label} className={field.type === 'boolean' || c.id === 'whatsapp_self' || TAG_FIELDS.has(field.key) ? 'cx-span' : undefined}>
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
        ) : TAG_FIELDS.has(field.key) ? (
          <TagChipInput
            items={splitTagString(String(draft[field.key] ?? ''))}
            onChange={(next) => updateField(c, field.key, next.join(', '))}
            placeholder={field.placeholder || 'Add and press Enter…'}
            ariaLabel={field.label}
            dir={field.key === 'preferredPodcastShows' ? 'auto' : 'ltr'}
          />
        ) : (
          <TextInput
            id={`cx-${c.id}-${field.key}`}
            name={`cx-${c.id}-${field.key}`}
            autoComplete="off"
            type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
            value={String(draft[field.key] ?? '')}
            placeholder={field.placeholder}
            onChange={(e) => updateField(c, field.key, e.target.value)}
            dir={field.type === 'url' || field.type === 'password' || field.type === 'number' || field.key === 'selfNumber' ? 'ltr' : 'auto'}
          />
        )}
      </Field>
    );

    const hiddenTestActions = isFeeds
      ? new Set(['open_youtube', 'open_x', 'search_podcasts', 'sync_apple_podcasts'])
      : isMusic
        ? new Set(['open_player'])
        : SIGN_IN[c.id]
          ? new Set(['sign_in', 'sign_out', 'use_youtube_signin', 'sign_in_options', 'play_playlist'])
          : new Set<string>();
    // Only offer zero-argument actions as one-click tests (actions with required params fail when invoked with {})
    const hasRequiredParam = (a: ConnectorSummary['actions'][number]) =>
      Boolean(a.paramsSchema && Object.values(a.paramsSchema).some((t) => typeof t === 'string' && !t.trim().endsWith('?')));
    const visibleTests = c.actions.filter((a) => (part ? PART_TEST[part] === a.name : !hiddenTestActions.has(a.name) && !hasRequiredParam(a)));

    const currentPodcastFeeds = String(draft.podcastFeeds || '')
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const appleShows: Array<{ name: string; feedUrl: string; priority?: boolean }> = Array.isArray(draft.applePodcastShows)
      ? (draft.applePodcastShows as Array<{ name: string; feedUrl: string; priority?: boolean }>)
      : String(draft.applePodcastFeeds || '')
          .split(/[\n,]/)
          .map((u) => u.trim())
          .filter(Boolean)
          .map((u) => ({ name: u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42), feedUrl: u, priority: false }));
    const priorityNames = String(draft.preferredPodcastShows || '')
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const togglePriorityShow = async (name: string) => {
      const exists = priorityNames.some((p) => p.toLowerCase() === name.toLowerCase());
      const next = exists ? priorityNames.filter((p) => p.toLowerCase() !== name.toLowerCase()) : [...priorityNames, name];
      const nextCfg = { ...draft, preferredPodcastShows: next.join(', ') };
      setDraftConfigs((prev) => ({ ...prev, [c.id]: nextCfg }));
      await window.hollo?.updateConnector(c.id, true, nextCfg);
      onRefreshConnectors();
    };

    const removePodcastFeed = async (feedUrl: string, fromApple: boolean) => {
      const nextCfg = { ...draft };
      if (fromApple) {
        const remaining = appleShows.filter((s) => s.feedUrl !== feedUrl);
        nextCfg.applePodcastShows = remaining;
        nextCfg.applePodcastFeeds = remaining.map((s) => s.feedUrl).join(', ');
      } else {
        nextCfg.podcastFeeds = currentPodcastFeeds.filter((u) => u !== feedUrl).join(', ');
      }
      setDraftConfigs((prev) => ({ ...prev, [c.id]: nextCfg }));
      await window.hollo?.updateConnector(c.id, true, nextCfg);
      onRefreshConnectors();
    };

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
      const merged = Array.from(new Set([...currentPodcastFeeds, p.feedUrl]));
      const nextCfg = { ...draft, podcastFeeds: merged.join(', ') };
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
      setActionResult(`✓ Following “${p.name}” — new episodes will appear in Discover and For You.`);
    };

    const syncApplePodcasts = async () => {
      setPodcastBusy(true);
      try {
        const res = await window.hollo?.executeConnector('feeds', 'sync_apple_podcasts', {});
        setActionPreview(res?.ok ? extractPreviewLines(res.data) : []);
        setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}` : 'Checked Apple Podcasts.');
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

    const statusDetailText = part ? partStatusDetail(part, draft) : (c.enabled && c.statusDetail ? c.statusDetail : '');
    const partActive = part ? (c.enabled && partIsSet(part, draft)) : c.enabled;

    return (
      <StudioDialog key={manageId || c.id} title={tile?.title || c.name} onClose={closeManage} wide={hasFields} focusField={false}>
        <div className="cx-dialog-stack">
          <p className="cx-lead" dir="auto">
            {tile?.lead || c.description}
          </p>
          <div className="cx-status-line">
            <CxChip tone={part ? (partActive ? 'sage' : '') : st.tone}>{part ? (partActive ? 'Connected' : 'Not set up') : st.label}</CxChip>
            {statusDetailText && <span dir="auto">{statusDetailText}</span>}
          </div>

          {isFeeds && part !== 'news' && (
            <div className="cx-quickbox">
              {part !== 'podcasts' && (
              <>
              <strong>{part === 'youtube' ? 'Your YouTube account' : part === 'x' ? 'Your X account' : 'Account connections'}</strong>
              <p>{part === 'youtube' ? 'Sign in to see your subscriptions, or just add channels below.' : part === 'x' ? 'Sign in to see who you follow, or add a List below.' : 'Sign in here to see YouTube Subscriptions and X Following alongside the sources you add directly in Hollo.'}</p>
              <div className="cx-actions">
                {part !== 'x' && (
                  <Button variant="primary" size="sm" onClick={() => void signInFeed('youtube')}>
                    {draft.useSignedInYouTube ? 'Open YouTube (connected)' : 'Sign in to YouTube'}
                  </Button>
                )}
                {part !== 'youtube' && (
                  <Button variant="primary" size="sm" onClick={() => void signInFeed('x')}>
                    {draft.useSignedInX ? 'Open X (connected)' : 'Sign in to X'}
                  </Button>
                )}
              </div>
              </>
              )}

              {!part && (
              <div className="cx-where">
                <strong>Choose your sources</strong>
                <span>In chat, say “Follow @handle on YouTube” or “Follow @handle on X”. Pick a schedule for X watches in chat or Automations. Add YouTube channels or an X List in the fields below.</span>
              </div>
              )}

              {(!part || part === 'podcasts') && (
              <div className={part ? 'cx-where cx-where--top' : 'cx-where'}>
                <strong>Follow podcasts</strong>
                <span>{onMac ? 'Connect the Apple Podcasts library on this Mac, or search any show by name or Apple Podcasts link.' : 'Search any podcast by name or paste its RSS link below.'}</span>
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
                      const followed = currentPodcastFeeds.includes(p.feedUrl) || appleShows.some((s) => s.feedUrl === p.feedUrl);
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
                {(appleShows.length > 0 || currentPodcastFeeds.length > 0) && (
                  <div className="cx-where">
                    <strong>Followed shows ({appleShows.length + currentPodcastFeeds.length})</strong>
                    <span>Star a show to prioritize its new episodes in Discover and your Morning Brief.</span>
                    <div className="cx-pod-chips">
                      {appleShows.slice(0, 24).map((s) => {
                        const starred = priorityNames.some((p) => p.toLowerCase() === s.name.toLowerCase()) || Boolean(s.priority);
                        return (
                          <span key={`ap-${s.feedUrl}`} className="cx-pod-chip" data-star={starred || undefined}>
                            <button type="button" title="Toggle priority" onClick={() => void togglePriorityShow(s.name)}>
                              <Star size={12} strokeWidth={1.8} fill={starred ? 'currentColor' : 'none'} />
                            </button>
                            <span dir="auto">{s.name}</span>
                            <button type="button" title="Remove show" onClick={() => void removePodcastFeed(s.feedUrl, true)}>
                              <X size={12} strokeWidth={1.8} />
                            </button>
                          </span>
                        );
                      })}
                      {currentPodcastFeeds.map((u) => (
                        <span key={`rss-${u}`} className="cx-pod-chip">
                          <span dir="ltr">{u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 36)}</span>
                          <button type="button" title="Remove feed" onClick={() => void removePodcastFeed(u, false)}>
                            <X size={12} strokeWidth={1.8} />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}

              {!part && (
              <div className="cx-where">
                <strong>3. Where your picks appear</strong>
                <span>Dashboard → “YouTube, X &amp; Podcasts” card, Home → “For you today”, and Chat (ask “What’s new on YouTube, X or my podcasts?”).</span>
                <div className="cx-actions">
                  <Button variant="ghost" size="sm" onClick={() => void addFeedsCardToDashboard()}>
                    {hasFeedsWidget ? 'Open Dashboard → YouTube, X & Podcasts' : '+ Add YouTube, X & Podcasts card to Dashboard'}
                  </Button>
                </div>
              </div>
              )}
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
            <div className="cx-quickbox" style={{ marginBottom: 8 }}>
              <strong>Quick setup (no developer app needed)</strong>
              <div className="cx-tests" style={{ margin: '6px 0' }}>
                <button type="button" className="cx-test" onClick={() => loadEmailPreset('smtp.gmail.com', 'imap.gmail.com', 'Gmail IMAP + SMTP preset loaded — enter your Gmail address and a 16-character Google App Password, then Save.')}>
                  Gmail (App Password)
                </button>
                <button type="button" className="cx-test" onClick={() => loadEmailPreset('smtp.mail.me.com', 'imap.mail.me.com', 'iCloud Mail preset loaded — enter your Apple ID and an app-specific password, then Save.')}>
                  iCloud Mail
                </button>
              </div>
              <p className="cx-hint" style={{ margin: 0 }}>
                For Gmail in 60 seconds: create a free App Password at{' '}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="studio-link">
                  myaccount.google.com/apppasswords
                </a>{' '}
                (requires 2-Step Verification), paste it as Password, and click Save.
              </p>
            </div>
          )}
          {c.id === 'telegram' && <p className="cx-hint">In Telegram, open @BotFather → /newbot, then paste the token below.</p>}
          {c.id === 'home_assistant' && <p className="cx-hint">In Home Assistant, open Profile → Security → Long-Lived Access Tokens and paste it below.</p>}
          {isGoogle && (
            <p className="cx-hint">
              If your Gmail or Google Calendar is already added in {onMac ? 'Apple Mail / Apple Calendar' : 'Outlook'}, Hollo reads it there automatically. Use this screen only to connect directly: paste a Google Calendar Secret iCal URL for read-only calendar, or open Google OAuth below for direct Gmail search &amp; creating events.
            </p>
          )}

          {primaryFields.length > 0 && (
            <div className="cx-manage-fields cx-form">
              {primaryFields.map(renderField)}
            </div>
          )}

          {c.id === 'whatsapp_self' && (() => {
            const digits = String(draft.selfNumber || '').replace(/\D/g, '');
            const badIl = digits.startsWith('05') && digits.length !== 10;
            return (
              <p className="cx-hint">
                {badIl
                  ? `Check your phone number: Israeli mobile numbers have 10 digits (e.g. 054-1234567), but “${String(draft.selfNumber).trim()}” has ${digits.length} digits.`
                  : 'Use your own WhatsApp number (e.g. 050-1234567 or +972501234567). Make sure WhatsApp reading is on in Messages & privacy, WhatsApp for Mac is open, and macOS Accessibility allows Hollo (or Electron when running from source).'}
              </p>
            );
          })()}
          {c.id === 'whatsapp_line' && (() => {
            const webhook = String(draft.relayUrl || '').trim() ? `${String(draft.relayUrl).trim().replace(/\/+$/, '')}/webhook` : '';
            const verify = String(c.config?.verifyToken || '');
            const relaySecret = String(c.config?.relaySecret || '');
            const copy = (label: string, value: string) => {
              void navigator.clipboard?.writeText(value);
              setActionResult(`Copied ${label}.`);
            };
            return (
              <div className="cx-quickbox">
                <strong>Set up your WhatsApp line</strong>
                <p>Everything here is yours: your number, your Meta app and a small relay in your own Cloudflare account. Meta’s terms limit AI assistants on business numbers, so decide for yourself before you turn it on.</p>
                <ol style={{ margin: '6px 0 10px', paddingInlineStart: 20, fontSize: 13, lineHeight: 1.5, opacity: 0.9, listStyle: 'decimal' }}>
                  <li>Get a second number for WhatsApp Business (or use the free test number Meta gives your app).</li>
                  <li>At developers.facebook.com create an app with the WhatsApp use case. Copy the phone number ID, a permanent System user token and the app secret into the fields above.</li>
                  <li>In Cloudflare (free plan), create an API token with the “Edit Cloudflare Workers” template, paste it here and press Set up my relay.</li>
                  <li>In the Meta app → WhatsApp → Configuration, paste the Callback URL and Verify token below and subscribe to “messages”.</li>
                  <li>Write “hi” to your business number from your own WhatsApp, then forward it messages from any group.</li>
                </ol>
                <div className="cx-actions" style={{ flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 220, flex: 1 }}>
                    <TextInput
                      id="cx-whatsapp_line-cfToken"
                      type="password"
                      autoComplete="off"
                      dir="ltr"
                      placeholder="Cloudflare API token"
                      value={cfToken}
                      onChange={(e) => setCfToken(e.target.value)}
                      aria-label="Cloudflare API token"
                    />
                  </div>
                  <Button
                    variant={webhook ? 'ghost' : 'primary'}
                    size="sm"
                    disabled={!cfToken.trim()}
                    onClick={async () => {
                      await window.hollo?.updateConnector(c.id, true, getDraft(c));
                      setActionResult('Setting up your relay in Cloudflare…');
                      const res = await window.hollo?.executeConnector(c.id, 'set_up_relay', { apiToken: cfToken.trim() });
                      const url = (res?.data as { url?: string } | undefined)?.url;
                      if (res?.ok && url) {
                        updateField(c, 'relayUrl', url);
                        setCfToken('');
                      }
                      setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}` : 'Done');
                      onRefreshConnectors();
                    }}
                  >
                    {webhook ? 'Set up again' : 'Set up my relay'}
                  </Button>
                  <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer" className="cx-test" style={{ textDecoration: 'none' }}>Cloudflare tokens ↗</a>
                  <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="cx-test" style={{ textDecoration: 'none' }}>Meta apps ↗</a>
                </div>
                {(webhook || verify) && (
                  <div className="cx-actions" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                    {webhook && <Button variant="ghost" size="sm" onClick={() => copy('the Callback URL', webhook)}>Copy Callback URL</Button>}
                    {verify && <Button variant="ghost" size="sm" onClick={() => copy('the Verify token', verify)}>Copy Verify token</Button>}
                    {/* For setting up the relay yourself with Wrangler (docs/WHATSAPP_LINE.md) */}
                    {relaySecret && !webhook && <Button variant="ghost" size="sm" onClick={() => copy('the relay secret', relaySecret)}>Copy relay secret</Button>}
                  </div>
                )}
              </div>
            );
          })()}
          {SIGN_IN[c.id] && (
            <div className="cx-quickbox">
              <strong>{c.status === 'online' ? 'Connected' : 'Connect your account'}</strong>
              <p dir="auto">{SIGN_IN[c.id].text}</p>
              {SIGN_IN[c.id].steps && (
                <ol style={{ margin: '6px 0 10px', paddingInlineStart: 18, fontSize: 13, lineHeight: 1.5, opacity: 0.9 }}>
                  {SIGN_IN[c.id].steps!.map((s) => <li key={s}>{s}</li>)}
                </ol>
              )}
              <div className="cx-actions">
                <Button
                  variant={c.status === 'online' ? 'ghost' : 'primary'}
                  size="sm"
                  onClick={async () => {
                    // Save first, so a Client ID typed just now is used, and turn the connection on
                    if (hasFields || !c.enabled) await window.hollo?.updateConnector(c.id, true, getDraft(c));
                    setActionResult(c.id === 'spotify' ? 'Opening Spotify in your browser…' : `Waiting for you to sign in to ${c.name} in the window…`);
                    // Force fresh login window when user explicitly switches/re-signs in so stale cookies don't loop
                    await runAction(c, 'sign_in', c.status === 'online' ? { force: true } : {});
                  }}
                >
                  {c.status === 'online' ? 'Switch account' : SIGN_IN[c.id].label}
                </Button>
                {SIGN_IN[c.id].link && (
                  <a href={SIGN_IN[c.id].link!.url} target="_blank" rel="noreferrer" className="cx-test" style={{ textDecoration: 'none' }}>
                    {SIGN_IN[c.id].link!.label} ↗
                  </a>
                )}
                {SIGN_IN[c.id].copyUri && (
                  <button
                    type="button"
                    className="cx-test"
                    onClick={() => {
                      void navigator.clipboard?.writeText(SIGN_IN[c.id].copyUri!);
                      setActionResult(`Copied redirect URI: ${SIGN_IN[c.id].copyUri}`);
                    }}
                  >
                    Copy redirect URI
                  </button>
                )}
                {c.id === 'youtube_music' && ytOpts.youtube && !ytOpts.signedIn && (
                  <Button variant="ghost" size="sm" onClick={() => void allowYtMusic()} title="Copies the YouTube sign-in to YouTube Music only. Each keeps its own from then on.">
                    Use my YouTube sign-in
                  </Button>
                )}
              </div>
              {c.id === 'youtube_music' && ytOpts.youtube && !ytOpts.signedIn && (
                <p className="cx-hint">You’re signed in to YouTube in {assistant}. You can let YouTube Music use the same Google account; it’s still its own connection, and signing one out leaves the other.</p>
              )}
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
              <span className="studio-label">Test connection</span>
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
            {partActive ? (
              <>
                {hasFields && (
                  <Button variant="primary" onClick={() => saveConnector(c, true)}>
                    Save changes
                  </Button>
                )}
                <Button
                  variant="danger"
                  icon={<Power className="w-4 h-4" strokeWidth={1.7} />}
                  onClick={async () => {
                    if (part && isFeeds) {
                      const nextCfg = clearPartConfig(part, draft);
                      const othersStillOn = (['youtube', 'x', 'podcasts', 'news'] as Part[]).some((p) => p !== part && partIsSet(p, nextCfg));
                      setDraftConfigs((prev) => ({ ...prev, [c.id]: nextCfg }));
                      await window.hollo?.updateConnector(c.id, othersStillOn, nextCfg);
                      onRefreshConnectors();
                      closeManage();
                      return;
                    }
                    // Always clear signed-in site session on disconnect so stale cookies cannot linger
                    if (SIGNED_IN_SITES.includes(c.id)) await window.hollo?.executeConnector(c.id, 'sign_out', {});
                    await saveConnector(c, false);
                    closeManage();
                  }}
                >
                  {part ? `Disconnect ${tile?.title || part}` : (c.status === 'online' || SIGNED_IN_SITES.includes(c.id) ? 'Disconnect' : 'Turn off')}
                </Button>
              </>
            ) : !SIGN_IN[c.id] ? (
              <Button
                variant="primary"
                onClick={async () => {
                  const missing = c.configSchema.find((f) => f.required && !String(draft[f.key] ?? '').trim());
                  if (missing) {
                    setActionResult(`✕ Please fill in “${missing.label}” first.`);
                    return;
                  }
                  await saveConnector(c, true);
                  closeManage();
                }}
              >
                {part ? 'Save & connect' : 'Connect'}
              </Button>
            ) : null}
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
    <StudioDialog key={MCP_ROW} title="MCP servers" onClose={closeManage} wide focusField={false}>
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
                      <button type="button" className="cx-icon-btn" title="Edit this MCP server" aria-label={`Edit ${srv.name}`} onClick={() => editMcp(srv)}>
                        <Pencil size={15} strokeWidth={1.6} />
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

  const { t } = useI18n();
  const addTitle = addStep === 'mcp' ? 'MCP server' : addStep === 'custom' ? 'Webhook / REST' : t('Add connection');
  const dialogOpen = Boolean(addStep || manageId);

  return (
    <Page wide className="cx-page">
      <PageHeader
        title={t('Connections')}
        subtitle={t('Everything {assistant} can read or use, and how. Nothing is read that isn’t listed here.', { assistant })}
        actions={
          <>
            <Button variant="ghost" className="cx-refresh" title={t('Refresh status')} aria-label={t('Refresh status')} icon={<RefreshCw className="w-4 h-4" strokeWidth={1.6} />} onClick={onRefreshConnectors} />
            <Button variant="primary" icon={<Plus className="w-4 h-4" strokeWidth={1.8} />} onClick={() => setAddStep('menu')}>
              {t('Add connection')}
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
          <strong>{t('Private messages stay on this computer')}</strong>
          <p>{t('You choose which chats {assistant} may read and surface.', { assistant })}</p>
        </div>
        {onNavigate && (
          <button type="button" className="cx-banner-link" onClick={() => onNavigate('messages_settings')}>
            {t('Privacy settings')}
          </button>
        )}
      </div>

      {actionResult && !dialogOpen && <CxNote onDismiss={() => setActionResult(null)}>{actionResult}</CxNote>}

      <div className="cx-toolbar">
        <div className="cx-seg" role="tablist" aria-label="Filter connections by category">
          <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>
            {t('All')}
          </button>
          <button type="button" role="tab" aria-selected={filter === 'connected'} onClick={() => setFilter('connected')}>
            {t('Connected')} <small>{onCount}</small>
          </button>
          {TILE_GROUPS.map((g) => (
            <button key={g.key} type="button" role="tab" aria-selected={filter === g.key} onClick={() => setFilter(g.key)}>
              {t(g.key === 'mail' ? 'Mail & Messages' : g.key === 'media' ? 'Media & TV' : 'Home & Computer')}
            </button>
          ))}
        </div>
        <input className="cx-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search connections…')} aria-label={t('Search connections…')} dir="auto" />
      </div>

      {(filter === 'all' || filter === 'connected') && (
        <section className="cx-sec">
          <h3 className="cx-sec__title">
            Connected <small>{connectedSrc.length + connectedTiles.length ? 'each says how it’s reached · tap one to see what it may do' : q ? 'nothing matches' : 'nothing yet: pick something below'}</small>
          </h3>
          {connectedSrc.length + connectedTiles.length > 0 && (
            <div className="cx-tiles">
              {connectedSrc.map(renderSrcTile)}
              {connectedTiles.map(renderTile)}
            </div>
          )}
        </section>
      )}

      {(filter === 'all' || filter === 'mail' || filter === 'media') && googleCard}

      {filter !== 'connected' &&
        TILE_GROUPS.filter((g) => filter === 'all' || filter === g.key).map((g) => {
          const list = (filter === 'all' ? addTiles : tiles.filter(matches)).filter((x) => x.t.group === g.key);
          const srcList = (filter === 'all' ? addSrc : srcTiles.filter(srcMatches)).filter((x) => x.group === g.key);
          if (!list.length && !srcList.length) return null;
          return (
            <section className="cx-sec" key={g.key}>
              <h3 className="cx-sec__title">{g.title}</h3>
              <div className="cx-tiles">
                {srcList.map(renderSrcTile)}
                {list.map(renderTile)}
              </div>
            </section>
          );
        })}

      {(filter === 'all' || advancedOn > 0) && (
        <details className="cx-adv" open={Boolean(q) && (advancedList.length > 0 || /mcp|webhook|rest/.test(q)) ? true : undefined}>
          <summary>
            <span>
              <strong>Advanced</strong> MCP servers, webhooks, and the connections your apps use
            </span>
            {advancedOn > 0 && <CxChip tone="sage">{advancedOn} on</CxChip>}
          </summary>
          <div className="cx-list">
            {mcpRow}
            {advancedList.map(renderConnector)}
          </div>
        </details>
      )}

      {managed && renderManage(managed, managedPart)}
      {managedSource && (
        <StudioDialog key={manageId!} title={managedSource.label} onClose={closeManage} wide focusField={false}>
          <SourcePanel
            source={managedSource}
            state={state}
            ctx={srcCtx}
            caps={caps}
            save={(patch) => void saveCaps(patch)}
            assistant={assistant}
            note={
              <>
                {capsError && <p className="cx-warn">Couldn’t save that. Try again.</p>}
                {dialogNote}
              </>
            }
            onSetUp={(id) => openManage(id)}
            onTry={async (connector, action) => {
              const openedId = manageIdRef.current;
              setActionPreview([]);
              setActionResult('Checking…');
              const res = await window.hollo?.executeConnector(connector, action, {});
              if (manageIdRef.current !== openedId) return;
              setActionPreview(res?.ok ? extractPreviewLines(res.data) : []);
              setActionResult(res ? `${res.ok ? '✓' : '✕'} ${res.summary}${res.error ? ` (${res.error})` : ''}` : 'Done');
            }}
          />
        </StudioDialog>
      )}
      {managedChat && (
        <StudioDialog key={manageId!} title={managedChat === 'whatsapp' ? 'WhatsApp' : 'Telegram'} onClose={closeManage} wide focusField={false}>
          <MessagesPanel
            app={managedChat}
            state={state}
            caps={caps}
            save={(patch) => void saveCaps(patch)}
            assistant={assistant}
            onOpenPrivacy={onNavigate ? () => onNavigate('messages_settings') : undefined}
          />
        </StudioDialog>
      )}
      {manageId === MCP_ROW && mcpDialog}

      {addStep && (
        <StudioDialog key={`add-${addStep}`} title={editingMcpId && addStep === 'mcp' ? 'Edit MCP server' : addTitle} onClose={closeAdd} wide>
          {addStep === 'menu' && (
            <div className="cx-add-sections">
              {Array.from(new Set(addItems.map((x) => x.group))).map((grp) => (
                <div key={grp} className="cx-add-sec">
                  <span className="cx-add-group">{grp}</span>
                  <div className="cx-add-grid">
                    {addItems.filter((x) => x.group === grp).map((item) => (
                      <button key={item.key} type="button" className="cx-add-card" onClick={item.onClick}>
                        <CxGlyph tone={item.tone || ''}>{item.icon}</CxGlyph>
                        <span className="cx-add-card__copy">
                          <strong dir="auto">{item.label}</strong>
                          {item.hint && <small dir="auto">{item.hint}</small>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {addStep === 'custom' && (
            <form onSubmit={addCustom} className="cx-form">
              <div className="cx-form-row">
                <Field label="Name">
                  <TextInput value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="e.g. n8n workflow or Slack hook" required autoFocus />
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
              <Field label="Headers / API key (optional)" hint="One Name: value per line. Stored encrypted on this computer.">
                <TextArea value={customHeaders} onChange={(e) => setCustomHeaders(e.target.value)} placeholder="Authorization: Bearer …" className="font-mono cx-secret-lines" dir="ltr" rows={2} spellCheck={false} autoComplete="off" />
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
                  <TextInput value={mcpName} onChange={(e) => setMcpName(e.target.value)} placeholder="e.g. Notion or GitHub" required autoFocus />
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
                  <Field label="Environment variables (optional)" hint={editingMcpId ? 'Leave blank to keep existing saved secrets, or enter KEY=value lines to replace.' : 'One KEY=value per line. Values are stored encrypted and never shown again.'}>
                    <TextArea value={mcpEnv} onChange={(e) => setMcpEnv(e.target.value)} placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=…" className="font-mono cx-secret-lines" dir="ltr" rows={2} spellCheck={false} autoComplete="off" />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="URL">
                    <TextInput value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="http://localhost:3333/mcp" dir="ltr" />
                  </Field>
                  <Field label="Headers (optional)" hint={editingMcpId ? 'Leave blank to keep existing saved headers, or enter Name: value lines to replace.' : 'One Name: value per line. Values are stored encrypted and never shown again.'}>
                    <TextArea value={mcpHeaders} onChange={(e) => setMcpHeaders(e.target.value)} placeholder="Authorization: Bearer …" className="font-mono cx-secret-lines" dir="ltr" rows={2} spellCheck={false} autoComplete="off" />
                  </Field>
                </>
              )}
              <div className="cx-actions">
                <button type="button" className="cx-back" onClick={() => { setEditingMcpId(null); setAddStep('menu'); }}>
                  <ChevronLeft size={15} strokeWidth={1.7} /> All options
                </button>
                <span style={{ flex: 1 }} />
                <Button type="submit" variant="primary">
                  {editingMcpId ? 'Save MCP server' : 'Add MCP server'}
                </Button>
              </div>
            </form>
          )}
        </StudioDialog>
      )}
    </Page>
  );
};

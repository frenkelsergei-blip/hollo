/**
 * Renderer side of extensions: screens, dashboard widgets and connection looks that a build adds
 * without touching the core (the Electron side is electron/extensions.ts).
 *
 * The app picks up `src/personal/index.tsx` when it exists. That folder is not part of the public
 * source, so the public app simply has no extensions here.
 */
import type React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { PluginManifest } from '../electron/engine/plugins';
import { registerAssistantAliases } from '../electron/engine/assistantNames';
import type { ConnectorSummary, HomeWidget, NavView, HolloAppState } from './types/hollo';

export interface ExtensionScreenProps {
  state: HolloAppState;
  connectors: ConnectorSummary[];
  onRefreshConnectors: () => void;
  onNavigate: (view: NavView) => void;
  /** Set when the screen was opened from the Connections list */
  onBack?: () => void;
}

export interface ExtensionWidgetProps {
  state: HolloAppState;
  widget: HomeWidget;
  /** The small phone card instead of the full card */
  glance: boolean;
  onNavigate: (view: NavView) => void;
}

export interface ExtensionScreen {
  view: `ext:${string}`;
  label: string;
  icon: React.ElementType;
  /** A tab of its own in the side panel; otherwise it is listed under More */
  tab?: boolean;
  /** The connector whose "Open" button in Connections leads here */
  connectorId?: string;
  Component: React.FC<ExtensionScreenProps>;
}

export interface ExtensionWidget {
  title: string;
  description: string;
  icon: LucideIcon;
  tone: 'rose' | 'sage' | 'sand' | 'lilac';
  defaultSize: HomeWidget['size'];
  /** Grid rows it starts with */
  height: number;
  wideOnPhone?: boolean;
  /** The screen this card belongs to: tapping its glance card opens it */
  screen?: string;
  /** Offered under "Add a card" (when its plugin is on) */
  addable?: boolean;
  /** The "where this comes from" line under the card */
  source?: (state: HolloAppState) => string;
  Component: React.FC<ExtensionWidgetProps>;
}

export interface RendererExtension {
  id: string;
  plugins?: PluginManifest[];
  screens?: ExtensionScreen[];
  /** Dashboard cards by widget type (types start with `ext:`) */
  widgets?: Record<string, ExtensionWidget>;
  /** Icon and tint for its connectors in Connections */
  connectorLooks?: Record<string, { icon: React.ElementType; tone: 'rose' | 'sage' | 'sand' | 'lilac' | '' }>;
  /** Names of the memory sources it writes ("From the family hub") */
  sourceLabels?: Record<string, string>;
  /** Calendar events it keeps in the state, for "coming up" nudges */
  calendarEvents?: (state: HolloAppState) => ExtensionEvent[];
  /** Other spellings of an assistant name ({ orion: ['אוריון'] }) */
  assistantAliases?: Record<string, string[]>;
}

export interface ExtensionEvent {
  id: string;
  date?: string;
  time?: string;
  title: string;
  location?: string;
  /** The plugin it comes from (filled in from the extension's first plugin) */
  plugin?: string;
}

const found = import.meta.glob<{ extensions?: RendererExtension[] }>('./personal/index.tsx', { eager: true });
const loaded: RendererExtension[] = Object.values(found).flatMap((m) => m.extensions || []);
for (const x of loaded) if (x.assistantAliases) registerAssistantAliases(x.assistantAliases);

/**
 * Add extensions that came from the extensions folder on the computer (src/extensionHost.ts), before
 * the app first draws. One this build already has (by id) is skipped.
 */
export function addRendererExtensions(list: RendererExtension[]): void {
  for (const x of list) {
    if (!x || typeof x.id !== 'string' || loaded.some((y) => y.id === x.id)) continue;
    loaded.push(x);
    if (x.assistantAliases) registerAssistantAliases(x.assistantAliases);
  }
}

export const rendererExtensions = (): RendererExtension[] => loaded;
export const extensionPlugins = (): PluginManifest[] => loaded.flatMap((x) => x.plugins || []);
export const extensionScreens = (): ExtensionScreen[] => loaded.flatMap((x) => x.screens || []);
export const extensionScreen = (view: string): ExtensionScreen | undefined => extensionScreens().find((s) => s.view === view);
export const extensionWidgets = (): Record<string, ExtensionWidget> => Object.assign({}, ...loaded.map((x) => x.widgets || {}));
export const extensionConnectorLooks = () => Object.assign({}, ...loaded.map((x) => x.connectorLooks || {})) as NonNullable<RendererExtension['connectorLooks']>;
export const extensionSourceLabels = (): Record<string, string> => Object.assign({}, ...loaded.map((x) => x.sourceLabels || {}));
export const extensionCalendarEvents = (state: HolloAppState): ExtensionEvent[] =>
  loaded.flatMap((x) => (x.calendarEvents?.(state) || []).map((e) => ({ plugin: x.plugins?.[0]?.id, ...e })));

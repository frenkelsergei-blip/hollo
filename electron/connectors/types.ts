import { ConnectorConfigField, ConnectorSummary, PluginTier } from '../types';

export interface ConnectorActionResult {
  ok: boolean;
  summary: string;
  data?: unknown;
  error?: string;
}

export interface HolloConnector {
  id: string;
  name: string;
  category: ConnectorSummary['category'];
  /** 'core' = always bundled; 'official' = universal opt-in plugin; 'optional' = specialized ecosystem plugin; 'local' = loaded from ~/.hollo/plugins */
  tier?: PluginTier;
  description: string;
  configSchema: ConnectorConfigField[];
  actions: ConnectorSummary['actions'];
  /** Optional sidebar entry unlocked only while this plugin is enabled */
  sidebarView?: { id: string; label: string };
  /** Extra lines added to the assistant's action prompt only when this plugin is enabled */
  promptInstructions?: (config: Record<string, unknown>) => string[];
  healthCheck(config: Record<string, unknown>): Promise<{
    status: ConnectorSummary['status'];
    detail: string;
  }>;
  execute(
    action: string,
    params: Record<string, unknown>,
    config: Record<string, unknown>
  ): Promise<ConnectorActionResult>;
}

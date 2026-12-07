import React, { useState } from 'react';
import { ConnectorSummary, NavView, HolloAppState } from '../../types/hollo';
import { ConnectionsView } from './ConnectionsView';
import { extensionScreen, extensionScreens } from '../../extensions';

interface Props {
  state: HolloAppState;
  connectors: ConnectorSummary[];
  onRefreshConnectors: () => void;
  /** Optional: lets the privacy banner open Settings → Messages privacy. */
  onNavigate: (v: NavView) => void;
}

/**
 * Connections are where every external source lives. A connector that an extension gives a screen of
 * its own (its `connectorId`) gets an "Open" button here, and the screen opens in place with a way back.
 */
export const ConnectionsHub: React.FC<Props> = ({ state, connectors, onRefreshConnectors, onNavigate }) => {
  const [detail, setDetail] = useState<string | null>(null);

  const screen = detail ? extensionScreen(detail) : undefined;
  if (screen) {
    const Screen = screen.Component;
    return <Screen state={state} connectors={connectors} onRefreshConnectors={onRefreshConnectors} onNavigate={onNavigate} onBack={() => setDetail(null)} />;
  }

  const dashboards = new Map(extensionScreens().filter((s) => s.connectorId).map((s) => [s.connectorId!, s.view]));
  return (
    <ConnectionsView
      state={state}
      connectors={connectors}
      onRefreshConnectors={onRefreshConnectors}
      onNavigate={onNavigate}
      dashboards={[...dashboards.keys()]}
      onOpenDashboard={(id) => setDetail(dashboards.get(id) || null)}
    />
  );
};

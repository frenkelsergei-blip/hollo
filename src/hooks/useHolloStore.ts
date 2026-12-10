import { useCallback, useEffect, useState } from 'react';
import {
  ConnectorSummary,
  HolloAppState,
  ProviderHealth,
  ProviderId,
  SystemTelemetry,
} from '../types/hollo';
import { applyAppearanceToDocument, applyThemeToDocument } from '../utils/themeColors';

export function useHolloStore() {
  const [state, setState] = useState<HolloAppState | null>(null);
  // null until the Mac has answered: no made-up numbers in the meantime
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [providerHealth, setProviderHealth] = useState<Record<ProviderId, ProviderHealth> | null>(null);
  const [connectors, setConnectors] = useState<ConnectorSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshTelemetry = useCallback(async () => {
    if (!window.hollo) return;
    try {
      const tel = await window.hollo.getTelemetry();
      setTelemetry(tel);
    } catch {
      // ignore
    }
  }, []);

  const refreshHealth = useCallback(async (force = false) => {
    if (!window.hollo) return;
    try {
      const h = await window.hollo.getProviderHealth(force);
      setProviderHealth(h);
    } catch {
      // ignore
    }
  }, []);

  const refreshConnectors = useCallback(async () => {
    if (!window.hollo) return;
    try {
      const list = await window.hollo.listConnectors();
      setConnectors(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      if (!window.hollo) {
        setLoading(false);
        return;
      }
      const s = await window.hollo.getState();
      if (!mounted) return;
      // Apply theme and appearance synchronously BEFORE the first React render so the 3D companion,
      // colors, fonts and light/dark mode never flash their defaults on startup.
      if (s?.theme) applyThemeToDocument(s.theme, s.accent);
      if (s?.appearance) applyAppearanceToDocument(s.appearance);
      setState(s);
      setLoading(false);
      refreshTelemetry();
      refreshHealth(true);
      refreshConnectors();
    };
    init();

    const unsubState = window.hollo?.onStateChanged((next) => {
      if (!mounted) return;
      if (next?.appearance) applyAppearanceToDocument(next.appearance);
      setState(next);
    });
    const timer = window.setInterval(() => {
      refreshTelemetry();
    }, 6000);

    return () => {
      mounted = false;
      unsubState?.();
      window.clearInterval(timer);
    };
  }, [refreshTelemetry, refreshHealth, refreshConnectors]);

  useEffect(() => {
    if (state?.theme) {
      applyThemeToDocument(state.theme, state.accent);
    }
  }, [state?.theme, state?.accent]);

  // Appearance (font, text size, density, radius, glass, glow, background, motion).
  // Keyed by value so the frequent full-state broadcasts don't re-apply unchanged settings.
  const appearanceKey = JSON.stringify(state?.appearance ?? null);
  useEffect(() => {
    applyAppearanceToDocument(state?.appearance);
    // "Auto" switches between morning and night looks with the time of day
    if (state?.appearance?.mode === 'system') {
      // "Match system": switch the moment macOS does
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const follow = () => applyAppearanceToDocument(state?.appearance);
      mq.addEventListener('change', follow);
      return () => mq.removeEventListener('change', follow);
    }
    if (state?.appearance?.mode !== 'auto') return;
    const t = window.setInterval(() => applyAppearanceToDocument(state?.appearance), 5 * 60_000);
    return () => window.clearInterval(t);
  }, [appearanceKey]);

  return {
    state,
    telemetry,
    providerHealth,
    connectors,
    loading,
    refreshTelemetry,
    refreshHealth,
    refreshConnectors,
  };
}

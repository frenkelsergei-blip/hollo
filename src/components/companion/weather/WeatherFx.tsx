import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useWidgetData } from '../../dashboard/kit';
import type { HolloAppState } from '../../../types/hollo';
import { mountWeather, type WeatherMount } from './build';
import { sceneOf, skyBackground, skyOf, weatherModeOf, type WeatherInfo, type WeatherKind, type WeatherMode } from './scene';
import '../../../styles/weather.css';

/** Moments: a minute of full weather, then most of it fades and the traces stay. */
const MOMENT_MS = 60_000;
/** Back after this long away: the weather plays its minute again. */
const AWAY_MS = 15 * 60_000;

// A short preview from Settings ("Try it") or the dev URL (?weather=rain), over the real weather.
let preview: { kind: WeatherKind; until: number } | null = null;
const listeners = new Set<() => void>();
export function previewWeather(kind: WeatherKind | null, ms = 20_000) {
  preview = kind ? { kind, until: Date.now() + ms } : null;
  listeners.forEach((l) => l());
  if (kind) window.setTimeout(() => { if (preview && Date.now() >= preview.until) { preview = null; listeners.forEach((l) => l()); } }, ms + 50);
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const devKind = (): WeatherKind | null => {
  if (!import.meta.env.DEV || typeof location === 'undefined') return null;
  const k = new URLSearchParams(location.search).get('weather');
  return (k as WeatherKind) || null;
};

export interface WeatherScene {
  kind: WeatherKind;
  mode: WeatherMode;
  previewing?: boolean;
  /** rain, storm, snow and fog bring a background of their own */
  sky: ReturnType<typeof skyOf>;
}

/** The weather scene for the companion right now, from the same forecast the Today page shows. */
export function useWeatherScene(state: HolloAppState | null): WeatherScene {
  const mode = weatherModeOf(state?.appearance?.weather);
  const weather = useWidgetData<WeatherInfo>('weather', {}, 10 * 60_000).data;
  const pv = useSyncExternalStore(subscribe, () => preview, () => null);
  // re-read the clock now and then (autumn begins and ends with the season)
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 30 * 60_000); return () => window.clearInterval(t); }, []);
  const kind: WeatherKind = pv?.kind ?? devKind() ?? (mode === 'off' ? 'none' : sceneOf(weather));
  const shownMode: WeatherMode = pv ? 'always' : mode === 'off' ? 'moments' : mode;
  return { kind, mode: shownMode, sky: skyOf(kind), previewing: Boolean(pv) };
}

/**
 * Lives in the chat's ask row (next to the character and the input) and draws the weather around them.
 * Still mode and reduced motion keep only what lies still: puddles, snow, leaves, icicles.
 */
export const WeatherFx: React.FC<{ kind: WeatherKind; mode: WeatherMode; night: boolean; reduced: boolean }> = ({ kind, mode, night, reduced }) => {
  const marker = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(0);
  const still = mode === 'still' || reduced;

  // redraw when the row changes size (window, panel open/closed, phone rotated)
  useEffect(() => {
    const row = marker.current?.parentElement;
    if (!row || kind === 'none') return;
    let t = 0;
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => setSize((n) => n + 1), 180); });
    ro.observe(row);
    const ask = row.querySelector('.cmp-ask');
    if (ask) ro.observe(ask);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, [kind]);

  const mounted = useRef<WeatherMount | null>(null);
  const calmAt = useRef(0);
  useEffect(() => {
    const row = marker.current?.parentElement;
    if (!row || kind === 'none') return;
    const app = row.closest('.cmp-app');
    app?.setAttribute('data-wxfx', kind);
    // wait a frame so the layout (and the character's box) has settled
    const raf = requestAnimationFrame(() => {
      mounted.current = mountWeather(row, kind, { night, still });
      if (mode === 'moments' && calmAt.current && Date.now() > calmAt.current) mounted.current?.calm(true);
      mounted.current?.pause(document.hidden);
    });
    return () => {
      cancelAnimationFrame(raf);
      mounted.current?.destroy();
      mounted.current = null;
      app?.removeAttribute('data-wxfx');
    };
  }, [kind, night, still, size, mode]);

  // Moments: full for a minute after it starts (or after you come back), then calm
  useEffect(() => {
    if (kind === 'none' || mode !== 'moments') { calmAt.current = 0; return; }
    let timer = 0;
    let hiddenAt = 0;
    const play = () => {
      calmAt.current = Date.now() + MOMENT_MS;
      mounted.current?.calm(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => mounted.current?.calm(true), MOMENT_MS);
    };
    play();
    const onVis = () => {
      mounted.current?.pause(document.hidden);
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) play();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [kind, mode]);

  // Always / Still: only pause while the window is hidden
  useEffect(() => {
    if (kind === 'none' || mode === 'moments') return;
    const onVis = () => mounted.current?.pause(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [kind, mode]);

  return <span ref={marker} hidden aria-hidden />;
};

/**
 * The weather's own background, under everything in .cmp-app. A new sky fades in over the old one,
 * which goes only once the new one is fully there (no flash of the normal background in between).
 */
export const WeatherSky: React.FC<{ sky: WeatherScene['sky']; night: boolean }> = ({ sky, night }) => {
  type Layer = { id: number; bg: string; on: boolean; leaving: boolean };
  const [layers, setLayers] = useState<Layer[]>([]);
  const nextId = useRef(1);
  useEffect(() => {
    const bg = sky ? skyBackground(sky, night) : '';
    setLayers((prev) => {
      const current = prev.find((l) => !l.leaving);
      if (current && current.bg === bg) return prev;
      const old = prev.map((l) => ({ ...l, leaving: true, on: false }));
      return bg ? [...old, { id: nextId.current++, bg, on: false, leaving: false }] : old;
    });
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setLayers((prev) => prev.map((l) => (l.leaving ? l : { ...l, on: true })))));
    const t = window.setTimeout(() => setLayers((prev) => prev.filter((l) => !l.leaving)), 5500);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(t); };
  }, [sky, night]);
  return (
    <>
      {layers.map((l) => (
        <div key={l.id} className="wx-sky" aria-hidden style={{ background: l.bg }} data-on={l.on ? '' : undefined} data-leaving={l.leaving ? '' : undefined} />
      ))}
    </>
  );
};

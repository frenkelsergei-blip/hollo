/**
 * Weather around the companion: which scene the weather right now calls for, and the backgrounds that
 * rain, storms, snow and fog bring with them. Pure (no DOM), so it is tested on its own
 * (scripts/test-weather-scene.cjs).
 *
 * Only the weather of this moment counts (Open-Meteo's "current" block, updated every 15 minutes):
 * a rainy forecast for the day does not make it rain on the screen.
 */

export type WeatherKind = 'rain' | 'drizzle' | 'storm' | 'snow' | 'fog' | 'wind' | 'hot' | 'cold' | 'autumn' | 'none';

/** How much moves: a minute of full weather and then calm (default), always, only still traces, or nothing. */
export type WeatherMode = 'moments' | 'always' | 'still' | 'off';
export const WEATHER_MODES: Array<{ id: WeatherMode; label: string; hint: string }> = [
  { id: 'moments', label: 'Moments', hint: 'Moves for a minute when you open Hollo or the weather changes, then calms down' },
  { id: 'always', label: 'Always', hint: 'Keeps moving the whole time' },
  { id: 'still', label: 'Still', hint: 'Only puddles, snow, leaves and the colours: nothing falls' },
  { id: 'off', label: 'Off', hint: 'Your own background, no weather' },
];

export function weatherModeOf(value: unknown): WeatherMode {
  return value === 'always' || value === 'still' || value === 'off' ? value : 'moments';
}

/** The fields the weather connector returns for "now" (older builds send only condition, temperature, feelsLike, windKmh). */
export interface WeatherNow {
  code?: number;
  condition?: string;
  temperature?: number;
  feelsLike?: number;
  windKmh?: number;
  /** rain + showers + snow (as water) in the last 15 minutes, mm */
  precipMm?: number;
  snowCm?: number;
  isDay?: boolean;
}

export interface WeatherInfo {
  current?: WeatherNow;
  unit?: string;
  latitude?: number;
}

const toC = (v: number | undefined, unit?: string) => (v == null || !Number.isFinite(v) ? undefined : unit === '°F' ? ((v - 32) * 5) / 9 : v);

/** Thresholds (°C, km/h): heat only from a real hot day, cold only near freezing. */
export const HOT_FROM = 35;
export const COLD_UNTIL = 2;
export const WINDY_FROM = 30;

/** Autumn: September to November in the north, March to May in the south. */
export function isAutumn(date: Date, latitude?: number): boolean {
  const m = date.getMonth(); // 0 = January
  return latitude != null && latitude < 0 ? m >= 2 && m <= 4 : m >= 8 && m <= 10;
}

/** The scene for the weather right now. */
export function sceneOf(w: WeatherInfo | null | undefined, now: Date = new Date()): WeatherKind {
  const c = w?.current;
  if (!c) return 'none';
  const code = typeof c.code === 'number' ? c.code : codeFromText(c.condition);
  // When the connector tells us how much is falling, trust it: a "rain" code with nothing falling is just grey sky
  const wet = c.precipMm == null && c.snowCm == null ? true : (c.precipMm || 0) > 0.05 || (c.snowCm || 0) > 0;
  if (code >= 95) return 'storm'; // thunder: a storm even between showers
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return wet ? 'snow' : 'none';
  if ((code >= 51 && code <= 57) || code === 61 || code === 66 || code === 80) return wet ? 'drizzle' : 'none';
  if ((code >= 62 && code <= 67) || code === 81 || code === 82) return wet ? 'rain' : 'none';
  if (code === 45 || code === 48) return 'fog';
  const feels = toC(c.feelsLike ?? c.temperature, w?.unit);
  const temp = toC(c.temperature, w?.unit);
  if (feels != null && feels >= HOT_FROM) return 'hot';
  if (feels != null && feels <= COLD_UNTIL) return 'cold';
  if ((c.windKmh || 0) >= WINDY_FROM) return 'wind';
  if (isAutumn(now, w?.latitude) && temp != null && temp >= 8 && temp <= 26) return 'autumn';
  return 'none';
}

/** Older connector data has only the text (WMO wording); map it back to a code. */
function codeFromText(text = ''): number {
  const t = text.toLowerCase();
  if (/thunder/.test(t)) return 95;
  if (/snow/.test(t)) return /heavy/.test(t) ? 75 : /slight/.test(t) ? 71 : 73;
  if (/drizzle/.test(t)) return 53;
  if (/violent|heavy rain/.test(t)) return 65;
  if (/rain|shower/.test(t)) return /slight/.test(t) ? 61 : 63;
  if (/fog/.test(t)) return 45;
  if (/overcast/.test(t)) return 3;
  if (/partly/.test(t)) return 2;
  return 0;
}

/** Rain, storms, snow and fog bring a background of their own (like Ember or Ocean); the rest keep yours. */
export interface WeatherPalette {
  stops: [string, string, string, string, string];
  night: [string, string, string];
  accent: string;
  ink: string;
  /** soft light in the top corner and a tint on the left, as the normal backgrounds have */
  hi: string;
  lo: string;
}

export const WEATHER_PALETTES: Record<'rain' | 'storm' | 'snow' | 'fog', WeatherPalette> = {
  rain: { stops: ['#47566f', '#5d6d89', '#8090a9', '#b5c0d0', '#e4e9ef'], night: ['#0a0f17', '#101925', '#182333'], accent: '#4c6b96', ink: '#22304a', hi: 'rgba(214,226,244,.28)', lo: 'rgba(140,132,186,.2)' },
  storm: { stops: ['#2b3143', '#3f465e', '#5a627c', '#939bb1', '#d6dae4'], night: ['#06080d', '#0c1019', '#141926'], accent: '#56658e', ink: '#1c2132', hi: 'rgba(190,200,230,.18)', lo: 'rgba(110,100,160,.22)' },
  snow: { stops: ['#7b91b4', '#9aafce', '#bdcde3', '#dde6f2', '#f6f8fc'], night: ['#0a0f1c', '#121a2e', '#1c2741'], accent: '#5a7cad', ink: '#233552', hi: 'rgba(255,255,255,.4)', lo: 'rgba(170,160,220,.2)' },
  fog: { stops: ['#8f8e98', '#a7a5ad', '#c1bdc0', '#dad5d3', '#f1edea'], night: ['#111012', '#19171a', '#221f23'], accent: '#76717d', ink: '#322f33', hi: 'rgba(255,255,255,.3)', lo: 'rgba(200,190,200,.2)' },
};

/** Which background family a scene uses (drizzle is rain). */
export function skyOf(kind: WeatherKind): keyof typeof WEATHER_PALETTES | null {
  if (kind === 'rain' || kind === 'drizzle') return 'rain';
  return kind === 'storm' || kind === 'snow' || kind === 'fog' ? kind : null;
}

/** The CSS background of a weather sky, built like the normal backgrounds in companion.css. */
export function skyBackground(sky: keyof typeof WEATHER_PALETTES, night: boolean): string {
  const p = WEATHER_PALETTES[sky];
  if (night) {
    const [n1, n2, n3] = p.night;
    return `radial-gradient(46% 34% at 50% 100%, rgba(255,150,60,.16) 0%, rgba(255,130,50,.05) 45%, transparent 70%), linear-gradient(172deg, ${n1}, ${n2} 50%, ${n3})`;
  }
  const [g1, g2, g3, g4, g5] = p.stops;
  return `radial-gradient(55% 42% at 86% 12%, ${p.hi}, transparent 70%), radial-gradient(48% 40% at 6% 50%, ${p.lo}, transparent 72%), `
    + `linear-gradient(178deg, ${g1} 0%, color-mix(in srgb, ${g1} 45%, ${g2}) 22%, ${g2} 42%, ${g3} 60%, ${g4} 77%, color-mix(in srgb, ${g4} 40%, ${g5}) 88%, ${g5} 100%)`;
}

/** CSS variables a weather sky sets on .cmp-app: accent, glass and the colours puddles reflect. */
export function skyVars(sky: keyof typeof WEATHER_PALETTES, night: boolean): Record<string, string> {
  const p = WEATHER_PALETTES[sky];
  const pool = night ? { '--wg2': p.night[1], '--wg3': p.night[2], '--wg5': p.night[2] } : { '--wg2': p.stops[1], '--wg3': p.stops[2], '--wg5': p.stops[4] };
  if (night) return pool;
  return {
    ...pool,
    '--cmp-accent': p.accent,
    '--glass-ink': p.ink,
    '--glass': 'rgba(244,247,252,.88)',
    '--glass-soft': 'rgba(240,244,250,.64)',
    '--cmp-paper': '#f5f7fb',
    '--cmp-paper-2': '#e9eef5',
    '--glass-shadow': '0 18px 38px -18px rgba(30,40,70,.45), 0 2px 6px -2px rgba(30,40,70,.15)',
  };
}

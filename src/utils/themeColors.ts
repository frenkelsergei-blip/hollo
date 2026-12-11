import { normalizeCompanion } from '../components/avatar/companion/looks';
import { AccentPreset, AppearanceSettings, HolloTheme, ThemeAccentConfig } from '../types/hollo';

export interface AccentPresetMeta {
  id: AccentPreset;
  label: string;
  primary: string;
  secondary: string;
}

/** Accent presets: the look's own pair ("default") or your colours ("custom"). */
export const ACCENT_PRESETS: AccentPresetMeta[] = [
  { id: 'default', label: 'Theme Native', primary: '#b64232', secondary: '#5f7a52' },
];

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 79, g: 209, b: 165 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/** The look's own accent pair (used when the accent preset is "default"). */
export const THEME_NATIVE_ACCENTS: Record<HolloTheme, { primary: string; secondary: string }> = {
  studio: { primary: '#b64232', secondary: '#5f7a52' },
};

/** How strongly the accent tints the ambient background. */
const THEME_AMBIENT: Record<HolloTheme, number> = {
  studio: 0.4,
};

/** The mode actually showing now ('auto' resolved by time of day). Set by applyAppearanceToDocument. */
let currentMode: 'dark' | 'light' = 'dark';
let lastTheme: { theme: HolloTheme; accent?: ThemeAccentConfig } | null = null;

/** Morning look from 07:00 to 18:59 when the mode is "auto"; the computer's own setting when it is "system". */
export function resolveMode(mode?: AppearanceSettings['mode'], now = new Date()): 'dark' | 'light' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (mode === 'auto') {
    const h = now.getHours();
    return h >= 7 && h < 19 ? 'light' : 'dark';
  }
  if (mode === 'system') {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return linear(r) * 0.2126 + linear(g) * 0.7152 + linear(b) * 0.0722;
}

/** Keep accent text legible on the shared light and dark surfaces. */
function readableAccent(hex: string, mode: 'dark' | 'light'): string {
  const light = mode === 'light';
  const background = luminance(light ? '#eee4dd' : '#363035');
  const target = light ? 0 : 255;
  const { r, g, b } = hexToRgb(hex);
  const mix = (channel: number, amount: number) => Math.round(channel + (target - channel) * amount).toString(16).padStart(2, '0');
  for (let step = 0; step < 20; step++) {
    const amount = step / 20;
    const color = `#${mix(r, amount)}${mix(g, amount)}${mix(b, amount)}`;
    const foreground = luminance(color);
    const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    if (contrast >= 4.5) return color;
  }
  return light ? '#000000' : '#ffffff';
}

export function resolveAccentColors(
  theme: HolloTheme,
  accent?: ThemeAccentConfig,
  mode = currentMode,
): { primary: string; secondary: string } {
  const native = theme === 'studio' && mode === 'dark' ? { primary: '#ffab97', secondary: '#b9cfa6' } : (THEME_NATIVE_ACCENTS[theme] || THEME_NATIVE_ACCENTS.studio);
  const preset = ACCENT_PRESETS.find((p) => p.id === accent?.preset && p.id !== 'default');
  const primary = accent?.preset === 'custom' ? accent.primaryColor : preset?.primary;
  const secondary = accent?.preset === 'custom' ? accent.secondaryColor : preset?.secondary;
  return { primary: readableAccent(primary || native.primary, mode), secondary: readableAccent(secondary || native.secondary, mode) };
}

export function applyThemeToDocument(theme: HolloTheme, accent?: ThemeAccentConfig): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  lastTheme = { theme, accent };

  const { primary, secondary } = resolveAccentColors(theme, accent);
  const p = hexToRgb(primary);
  const s = hexToRgb(secondary);
  const isLight = currentMode === 'light';
  const amb = THEME_AMBIENT[theme] ?? 1;

  root.style.setProperty('--look-tint', (THEME_NATIVE_ACCENTS[theme] || THEME_NATIVE_ACCENTS.studio).primary);
  root.style.setProperty('--accent-primary', primary);
  root.style.setProperty('--accent-secondary', secondary);
  root.style.setProperty('--accent-on', luminance(primary) > 0.179 ? '#000000' : '#ffffff');
  root.style.setProperty('--accent-glow', `rgba(${p.r}, ${p.g}, ${p.b}, ${isLight ? 0.24 : 0.28})`);
  root.style.setProperty('--bg-ambient-1', `rgba(${p.r}, ${p.g}, ${p.b}, ${amb * (isLight ? 0.13 : 0.22)})`);
  root.style.setProperty('--bg-ambient-2', `rgba(${s.r}, ${s.g}, ${s.b}, ${amb * (isLight ? 0.12 : 0.16)})`);
  root.style.setProperty('--nav-active-bg', 'var(--accent-soft)');
  root.style.setProperty('--nav-active-border', 'transparent');
}

// ---------------------------------------------------------------------------------------
// Appearance (fonts, scale, density, radius, glass, glow, background, motion)
// ---------------------------------------------------------------------------------------

/** Renderer copy of the defaults in electron/store.ts — keep in sync. */
export const DEFAULT_APPEARANCE: AppearanceSettings = {
  font: 'studio',
  textScale: 1,
  density: 'comfortable',
  radius: 18,
  glass: 0.78,
  background: 'aurora',
  motion: 'full',
  glow: 0.6,
  mode: 'dark',
};

export const APPEARANCE_LIMITS = {
  textScale: { min: 0.9, max: 1.2 },
  radius: { min: 4, max: 28 },
  glass: { min: 0.4, max: 1 },
  glow: { min: 0, max: 1 },
} as const;

const SYSTEM_STACK =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

export interface FontOption {
  id: AppearanceSettings['font'];
  label: string;
  description: string;
  /** Full CSS font-family stack. Hebrew falls back to Heebo. */
  stack: string;
}

/** The interface type: DM Sans with Heebo for Hebrew (headings use Instrument Serif). */
export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'studio',
    label: 'Studio',
    description: 'DM Sans and Heebo',
    stack: `'DM Sans Variable', 'Heebo Variable', ${SYSTEM_STACK}`,
  },
];

export const DENSITY_SCALE: Record<AppearanceSettings['density'], number> = {
  compact: 0.78,
  comfortable: 1,
  spacious: 1.24,
};

export function fontStack(font: AppearanceSettings['font']): string {
  return (FONT_OPTIONS.find((f) => f.id === font) || FONT_OPTIONS[0]).stack;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Fill missing fields with defaults and clamp numbers into their supported ranges. */
export function normalizeAppearance(input?: Partial<AppearanceSettings> | null): AppearanceSettings {
  const a = { ...DEFAULT_APPEARANCE, ...(input || {}) };
  const L = APPEARANCE_LIMITS;
  const d = DEFAULT_APPEARANCE;
  return {
    font: FONT_OPTIONS.some((f) => f.id === a.font) ? String(a.font) : d.font,
    textScale: clampNum(a.textScale, L.textScale.min, L.textScale.max, d.textScale),
    density: oneOf(a.density, ['compact', 'comfortable', 'spacious'] as const, d.density),
    radius: clampNum(a.radius, L.radius.min, L.radius.max, d.radius),
    glass: clampNum(a.glass, L.glass.min, L.glass.max, d.glass),
    background: oneOf(a.background, ['aurora', 'grid', 'stars', 'plain', 'flow', 'silk', 'deepspace'] as const, d.background),
    mode: oneOf(a.mode, ['dark', 'light', 'auto', 'system'] as const, 'dark'),
    motion: oneOf(a.motion, ['full', 'reduced'] as const, d.motion),
    glow: clampNum(a.glow, L.glow.min, L.glow.max, d.glow),
    uiLanguage: oneOf(a.uiLanguage, ['en', 'he'] as const, 'en'),
    companion: normalizeCompanion(a.companion),
    companionHolidays: a.companionHolidays,
    companionHolidayBackgrounds: a.companionHolidayBackgrounds,
    companionHolidayOutfits: a.companionHolidayOutfits,
    companionHolidayChoice: a.companionHolidayChoice,
    companionNightSky: a.companionNightSky,
    companionNightStyle: a.companionNightStyle,
    canvas: oneOf(a.canvas, ['ember', 'apricot', 'rose', 'dusk', 'plum', 'sage', 'ocean'] as const, 'ember'),
    companionStyle: oneOf(a.companionStyle, ['soft', 'hybrid', 'flat'] as const, 'soft'),
    weather: oneOf(a.weather, ['moments', 'always', 'still', 'off'] as const, 'moments'),
  };
}

/**
 * Applies appearance to <html> as CSS variables + data attributes (see src/index.css):
 * --font-ui, --text-scale, --radius-card, --glass-alpha, --glow, --density-scale, --density-pad,
 * data-font, data-density, data-motion, data-bg, data-companion (read by the Character).
 */
export function applyAppearanceToDocument(input?: Partial<AppearanceSettings> | null): void {
  if (typeof document === 'undefined') return;
  const a = normalizeAppearance(input);
  const root = document.documentElement;
  const style = root.style;
  const density = DENSITY_SCALE[a.density];

  const lang = a.uiLanguage === 'he' ? 'he' : 'en';
  style.setProperty(
    '--font-ui',
    lang === 'he'
      ? `'Heebo Variable', 'Rubik Variable', 'DM Sans Variable', ${SYSTEM_STACK}`
      : fontStack(a.font),
  );
  style.setProperty(
    '--font-display',
    lang === 'he'
      ? "'Frank Ruhl Libre Variable', 'Heebo Variable', 'Instrument Serif', Georgia, serif"
      : "'Instrument Serif', 'Frank Ruhl Libre Variable', Georgia, serif",
  );
  style.setProperty('--font-display-weight', '400');
  style.setProperty('--text-scale', String(a.textScale));
  style.setProperty('--radius-card', `${a.radius}px`);
  style.setProperty('--glass-alpha', String(a.glass));
  style.setProperty('--glow', String(a.glow));
  style.setProperty('--density-scale', String(density));
  style.setProperty('--density-pad', `${(1.25 * density).toFixed(3)}rem`);

  root.lang = lang;
  root.dir = lang === 'he' ? 'rtl' : 'ltr';
  root.dataset.lang = lang;
  try { localStorage.setItem('hollo.uiLanguage', lang); } catch { /* ignore */ }
  root.dataset.font = a.font;
  root.dataset.density = a.density;
  root.dataset.motion = a.motion;
  root.dataset.bg = a.background;
  root.dataset.companion = JSON.stringify(a.companion);
  root.dataset.companionStyle = a.companionStyle || 'soft';
  const mode = resolveMode(a.mode);
  if (mode !== currentMode || root.dataset.mode !== mode) {
    currentMode = mode;
    root.dataset.mode = mode;
    if (lastTheme) applyThemeToDocument(lastTheme.theme, lastTheme.accent);
  }
}

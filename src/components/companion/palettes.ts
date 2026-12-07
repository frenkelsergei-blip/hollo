import type React from 'react';

/**
 * Backgrounds for the companion layout (Settings → Appearance → Background). Each is a five-stop
 * gradient from the top of the window down to the light "floor" the companion stands on, plus the
 * accent used for the send button, chips and panel tabs. Night always uses Lantern (espresso + amber).
 */
export interface CompanionPalette {
  id: string;
  label: string;
  stops: [string, string, string, string, string];
  accent: string;
  /** text on the cream glass (chips, input) */
  ink: string;
  /** the same background at night: deep tones of its own hue, lit by the lantern */
  night: [string, string, string];
}

export const COMPANION_PALETTES: CompanionPalette[] = [
  { id: 'ember', label: 'Ember', stops: ['#e2512a', '#fb6a3e', '#ff8a55', '#ffb27a', '#ffe1c2'], accent: '#ec6236', ink: '#5a2814', night: ['#160e0d', '#1f1416', '#2a1a1f'] },
  { id: 'apricot', label: 'Apricot', stops: ['#e2702e', '#f4913f', '#fbac5e', '#fdcb96', '#feecd6'], accent: '#e0702d', ink: '#4f2a12', night: ['#17100a', '#25180e', '#352211'] },
  { id: 'rose', label: 'Rose', stops: ['#b3334a', '#d14e5b', '#e6776f', '#f3ab97', '#fbe2d8'], accent: '#d0485a', ink: '#4d1a22', night: ['#170b10', '#25101b', '#371628'] },
  { id: 'dusk', label: 'Dusk', stops: ['#3d2b6e', '#6e3f8f', '#bb5c80', '#f09a7b', '#fde1ca'], accent: '#c0607e', ink: '#3a1e3e', night: ['#0e0b1c', '#1b1331', '#2e1942'] },
  { id: 'plum', label: 'Plum', stops: ['#55295a', '#7a3d74', '#a55a8a', '#d8a0b4', '#f7e3e8'], accent: '#93467f', ink: '#3d1a3a', night: ['#140a16', '#231029', '#34193b'] },
  { id: 'sage', label: 'Sage', stops: ['#355c45', '#4c7758', '#6e9a72', '#b5cea0', '#eaf1de'], accent: '#4a8160', ink: '#1f331f', night: ['#0b120e', '#132119', '#1c3024'] },
  { id: 'ocean', label: 'Ocean', stops: ['#1c4774', '#2d6494', '#4a86b4', '#97c0dd', '#e3eff8'], accent: '#2f6ea6', ink: '#132c45', night: ['#08101a', '#0e1b2c', '#16283f'] },
];

export function paletteOf(id?: string): CompanionPalette {
  return COMPANION_PALETTES.find((p) => p.id === id) ?? COMPANION_PALETTES[0];
}

/** CSS variables for .cmp-app. At night each background keeps its hue, deep and dark, under the lantern. */
export function paletteStyle(id?: string, night = false): React.CSSProperties {
  const p = paletteOf(id);
  if (night) {
    const [n1, n2, n3] = p.night;
    return { '--g1': n1, '--g2': n2, '--g3': n3 } as React.CSSProperties;
  }
  const [g1, g2, g3, g4, g5] = p.stops;
  return { '--g1': g1, '--g2': g2, '--g3': g3, '--g4': g4, '--g5': g5, '--cmp-accent': p.accent, '--glass-ink': p.ink } as React.CSSProperties;
}

/** A small preview swatch of the gradient. */
export function paletteSwatch(id: string): string {
  const [g1, g2, g3, g4, g5] = paletteOf(id).stops;
  return `linear-gradient(176deg, ${g1} 0%, ${g2} 34%, ${g3} 64%, ${g4} 86%, ${g5} 100%)`;
}

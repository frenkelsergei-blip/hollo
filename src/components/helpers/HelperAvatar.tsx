/**
 * A helper's face: a portrait of its character (one of the companion presets, or its own look made in
 * the character editor), or its initial when it has none. Used on the Helpers screen, on report cards
 * in the chat, and when a helper pops up next to Hollo.
 */
import React, { useEffect, useState } from 'react';
import type { CompanionLook } from '../../types/hollo';
import { getCenteredPresetPortraits, getLookPortrait } from '../avatar/companion/portraits';
import { COMPANION_PRESETS } from '../avatar/companion/looks';

const PORTRAIT_FILES = import.meta.glob('../../assets/companions/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const FILES: Record<string, string> = Object.fromEntries(
  Object.entries(PORTRAIT_FILES).map(([path, url]) => [path.split('/').pop()!.replace(/\.png$/, ''), url]),
);

/** The looks a helper can wear (every companion preset but Hollo's own) */
export const HELPER_LOOKS = Object.keys(COMPANION_PRESETS).filter((k) => k !== 'Hollo');

/** The parts of a preset, to start the editor from */
export const presetParts = (name: string): CompanionLook => ({ preset: name, ...(COMPANION_PRESETS[name] || COMPANION_PRESETS.Zip) } as CompanionLook);

let live: Record<string, string> | null = null;

/** Preset portraits: the live 3D renders (transparent) when WebGL works, else the bundled pictures. */
export function usePortraits(): { portraits: Record<string, string>; transparent: boolean } {
  const [rendered, setRendered] = useState<Record<string, string>>(live || {});
  useEffect(() => {
    if (live) return;
    const t = window.setTimeout(() => {
      live = getCenteredPresetPortraits();
      if (Object.keys(live).length) setRendered(live);
    }, 60);
    return () => window.clearTimeout(t);
  }, []);
  const has = Object.keys(rendered).length > 0;
  return { portraits: { ...FILES, ...rendered }, transparent: has };
}

/** The picture of one helper's character, and whether it is cut out (no background). */
export function useHelperPortrait(look?: string, lookParts?: CompanionLook): { src?: string; transparent: boolean; color?: string } {
  const { portraits, transparent } = usePortraits();
  const partsKey = lookParts ? JSON.stringify(lookParts) : '';
  const [own, setOwn] = useState<string>('');
  useEffect(() => {
    if (!lookParts) return setOwn('');
    const t = window.setTimeout(() => setOwn(getLookPortrait(lookParts as unknown as Record<string, string>, true)), 30);
    return () => window.clearTimeout(t);
  }, [partsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (lookParts) return { src: own || (look ? portraits[look] : undefined), transparent: Boolean(own), color: lookParts.color };
  return { src: look ? portraits[look] : undefined, transparent: transparent && Boolean(look && live?.[look]), color: look ? COMPANION_PRESETS[look]?.color : undefined };
}

/**
 * A helper's face. `stand`: the character stands on a soft glowing pedestal with a shadow under it,
 * instead of sitting in a flat circle (cards, the picker, the team header).
 */
export const HelperAvatar: React.FC<{ look?: string; lookParts?: CompanionLook; name: string; size?: number; className?: string; stand?: boolean }> = ({ look, lookParts, name, size = 44, className, stand }) => {
  const { src, color } = useHelperPortrait(look, lookParts);
  return (
    <span className={`hlp-av${stand ? ' hlp-av--stand' : ''} ${className || ''}`} style={{ width: size, height: size, '--hlp-c': color || 'var(--cmp-accent)' } as React.CSSProperties} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : <b style={{ fontSize: size * 0.42 }}>{(name.trim()[0] || '?').toUpperCase()}</b>}
    </span>
  );
};

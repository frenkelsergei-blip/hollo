/**
 * A helper's face: a portrait of its character (one of the companion presets, or its own look made in
 * the character editor), or its initial when it has none. Used on the Helpers screen, on report cards
 * in the chat, and when a helper pops up next to Hollo.
 */
import React, { useEffect, useState } from 'react';
import type { CompanionLook } from '../../types/hollo';
import { getHelperPortraits, getLookPortrait, type PortraitCut } from '../avatar/companion/portraits';
import { COMPANION_PRESETS } from '../avatar/companion/looks';

const PORTRAIT_FILES = import.meta.glob('../../assets/companions/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const FILES: Record<string, string> = Object.fromEntries(
  Object.entries(PORTRAIT_FILES).map(([path, url]) => [path.split('/').pop()!.replace(/\.png$/, ''), url]),
);

/** The looks a helper can wear (every companion preset but Hollo's own) */
export const HELPER_LOOKS = Object.keys(COMPANION_PRESETS).filter((k) => k !== 'Hollo');

/** The parts of a preset, to start the editor from */
export const presetParts = (name: string): CompanionLook => ({ preset: name, ...(COMPANION_PRESETS[name] || COMPANION_PRESETS.Zip) } as CompanionLook);

/** Night or day, as the companion layout shows it (<div class="cmp-app" data-night>): shadows follow it. */
export function useNight(): boolean {
  const read = () => Boolean(document.querySelector('.cmp-app')?.hasAttribute('data-night'));
  const [night, setNight] = useState(read);
  useEffect(() => {
    const app = document.querySelector('.cmp-app');
    if (!app) return;
    setNight(read());
    const o = new MutationObserver(() => setNight(read()));
    o.observe(app, { attributes: true, attributeFilter: ['data-night'] });
    return () => o.disconnect();
  }, []);
  return night;
}

const rendered = new Map<string, Record<string, string>>();

/**
 * Preset portraits: the live 3D renders (transparent, with Hollo's day or night shadow) when WebGL
 * works, else the bundled pictures.
 */
export function usePortraits(cut: PortraitCut = 'face'): { portraits: Record<string, string>; transparent: boolean } {
  const night = useNight();
  const key = `${cut}:${night}`;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (rendered.has(key)) return;
    const t = window.setTimeout(() => {
      const out = getHelperPortraits(cut, night);
      if (Object.keys(out).length) {
        rendered.set(key, out);
        redraw((n) => n + 1);
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = rendered.get(key);
  return { portraits: { ...FILES, ...(live || {}) }, transparent: Boolean(live) };
}

/** The picture of one helper's character, and whether it is cut out (no background). */
export function useHelperPortrait(look?: string, lookParts?: CompanionLook, cut: PortraitCut = 'face'): { src?: string; transparent: boolean; color?: string } {
  const { portraits, transparent } = usePortraits(cut);
  const night = useNight();
  const partsKey = lookParts ? JSON.stringify(lookParts) : '';
  const [own, setOwn] = useState<string>('');
  useEffect(() => {
    if (!lookParts) return setOwn('');
    const t = window.setTimeout(() => setOwn(getLookPortrait(lookParts as unknown as Record<string, string>, cut, night)), 30);
    return () => window.clearTimeout(t);
  }, [partsKey, cut, night]); // eslint-disable-line react-hooks/exhaustive-deps
  if (lookParts) return { src: own || (look ? portraits[look] : undefined), transparent: Boolean(own), color: lookParts.color };
  return { src: look ? portraits[look] : undefined, transparent: transparent && Boolean(look && portraits[look]?.startsWith('data:')), color: look ? COMPANION_PRESETS[look]?.color : undefined };
}

export const HelperAvatar: React.FC<{ look?: string; lookParts?: CompanionLook; name: string; size?: number; className?: string; stand?: boolean }> = ({ look, lookParts, name, size = 44, className, stand }) => {
  const { src, color } = useHelperPortrait(look, lookParts, stand ? 'stand' : 'face');
  return (
    <span className={`hlp-av${stand ? ' hlp-av--stand' : ''} ${className || ''}`} style={{ width: size, height: size, '--hlp-c': color || 'var(--cmp-accent)' } as React.CSSProperties} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : <b style={{ fontSize: size * 0.42 }}>{(name.trim()[0] || '?').toUpperCase()}</b>}
    </span>
  );
};

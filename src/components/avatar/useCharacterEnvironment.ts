/**
 * Reads the appearance mode, motion preference and companion look that applyAppearanceToDocument()
 * writes onto <html> (data-mode, data-motion, data-companion), plus the OS "reduce motion" setting,
 * and re-renders when they change, so callers never pass appearance down.
 */
import { useEffect, useState } from 'react';

export interface CharacterEnvironment {
  mode: 'dark' | 'light';
  reducedMotion: boolean;
  /** The companion's look as JSON (stable string, so effects can depend on it) */
  companion: string;
}

function readEnvironment(): CharacterEnvironment {
  if (typeof document === 'undefined') return { mode: 'dark', reducedMotion: false, companion: '' };
  const ds = document.documentElement.dataset;
  const osReduced =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  return { mode: ds.mode === 'light' ? 'light' : 'dark', reducedMotion: ds.motion === 'reduced' || osReduced, companion: ds.companion || '' };
}

export function useCharacterEnvironment(): CharacterEnvironment {
  const [env, setEnv] = useState<CharacterEnvironment>(readEnvironment);

  useEffect(() => {
    const update = () =>
      setEnv((prev) => {
        const next = readEnvironment();
        return prev.mode === next.mode && prev.reducedMotion === next.reducedMotion && prev.companion === next.companion ? prev : next;
      });
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-motion', 'data-companion'] });
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    mq?.addEventListener('change', update);
    return () => {
      mo.disconnect();
      mq?.removeEventListener('change', update);
    };
  }, []);

  return env;
}

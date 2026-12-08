/**
 * The live companion for the website (docs/index.html): the same 3D character and stage the app
 * uses, driven by a small script instead of a real conversation. Built by `npm run build:site`
 * into docs/assets/companion.js, which exposes `window.HolloCompanion`.
 */
import { mountCompanion, type CompanionLiveState } from '../src/components/avatar/companion/stage';
import { COMPANION_PRESETS } from '../src/components/avatar/companion/looks';
import type { OrbStatus } from '../src/types/hollo';

export interface SiteCompanion {
  /** Switch to one of the presets ("Hollo", "Moss" …) */
  wear(preset: string): void;
  /** A happy hop */
  poke(): void;
  /** Contact shadow and floor bounce to suit the page's palette ('r,g,b' strings) */
  tint(shadow?: string, bounce?: string): void;
  /** Act out a state for a while: listening, thinking, speaking */
  act(status: OrbStatus, seconds: number): Promise<void>;
  live: CompanionLiveState;
  dispose(): void;
}

export const presets = Object.keys(COMPANION_PRESETS);

export function mount(host: HTMLElement, preset = 'Hollo'): SiteCompanion {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const live: CompanionLiveState = { status: 'idle', audioLevel: 0, reduced };
  const look = (p: string) => ({ preset: p, ...(COMPANION_PRESETS[p] || COMPANION_PRESETS.Hollo) });
  const handle = mountCompanion(host, look(preset), () => live);

  // A voice level that rises and falls like speech, so the mouth and hands move while "talking"
  let raf = 0;
  const talk = () => {
    const t = performance.now() / 1000;
    const syllables = Math.max(0, Math.sin(t * 9.3) * 0.5 + Math.sin(t * 5.1 + 1) * 0.35 + 0.35);
    const pause = Math.sin(t * 1.7) > -0.75 ? 1 : 0.1;
    live.audioLevel = live.status === 'speaking' ? Math.min(1, syllables * pause) : 0;
    raf = requestAnimationFrame(talk);
  };
  raf = requestAnimationFrame(talk);

  return {
    live,
    wear: (p) => handle.configure(look(p)),
    poke: () => handle.poke(),
    tint: (shadow, bounce) => handle.tint?.(shadow, bounce),
    act(status, seconds) {
      live.status = status;
      return new Promise((done) => setTimeout(() => { live.status = 'idle'; done(); }, seconds * 1000));
    },
    dispose() {
      cancelAnimationFrame(raf);
      handle.dispose();
    },
  };
}

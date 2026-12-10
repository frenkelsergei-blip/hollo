import type { WeatherKind } from './scene';

/**
 * Draws one weather scene around the companion, inside the chat's ask row (.cmp-ask-row): a masked
 * layer behind the character for what falls (rain, snow, mist, sun), and a strip on the input's top
 * edge for what lies there (puddles, a snow drift, leaves, icicles). Plain DOM built once per scene
 * and size; every animation is CSS on transform/opacity (src/styles/weather.css).
 *
 * The character itself never moves for the weather: only things around it do.
 */

export interface WeatherMount {
  /** fade most of the falling things away (Moments mode after its minute) */
  calm(on: boolean): void;
  /** stop every animation while the window is hidden */
  pause(on: boolean): void;
  destroy(): void;
}

interface Opts {
  night: boolean;
  /** only the still traces (Still mode, reduced motion) */
  still: boolean;
}

const PAL = {
  day: {
    rain: 'rgba(240,246,255,.8)', ring: 'rgba(255,255,255,.8)', bead: 'rgba(140,120,150,.5)', shine: 'rgba(255,255,255,.9)',
    pool1: 'color-mix(in srgb, var(--wg3, #e08a70) 75%, transparent)', pool2: 'color-mix(in srgb, var(--wg5, #fff0e6) 85%, white)',
    pool3: 'color-mix(in srgb, var(--wg2, #a04c3a) 70%, transparent)', poolrim: 'rgba(255,255,255,.35)', glint: 'rgba(255,255,255,1)',
    snow: '#ffffff', snowglow: 'rgba(255,255,255,.9)', capTop: '#ffffff', capBot: '#dfe6f2', capShade: 'rgba(48,66,104,.28)',
    swoosh: 'rgba(255,255,255,.8)', sun: 'rgba(255,244,200,.85)', beam: 'rgba(255,250,230,.7)', mote: 'rgba(255,240,190,.95)',
    fog: 'rgba(255,250,245,.9)', flash: 'rgba(255,255,255,.9)', ice1: 'rgba(236,240,255,.98)', ice2: 'rgba(190,200,240,.6)',
  },
  night: {
    rain: 'rgba(255,214,170,.55)', ring: 'rgba(255,190,120,.55)', bead: 'rgba(255,200,150,.35)', shine: 'rgba(255,220,180,.7)',
    pool1: 'color-mix(in srgb, var(--wg3, #18100e) 85%, black)', pool2: 'rgba(255,170,90,.28)',
    pool3: 'color-mix(in srgb, var(--wg2, #100908) 80%, black)', poolrim: 'rgba(255,190,120,.25)', glint: 'rgba(255,190,110,.75)',
    snow: '#f2f5ff', snowglow: 'rgba(179,205,255,.65)', capTop: '#fff4e7', capBot: '#a9b7d5', capShade: 'rgba(13,21,48,.58)',
    swoosh: 'rgba(255,214,170,.5)', sun: 'rgba(255,140,60,.3)', beam: 'rgba(255,180,100,.18)', mote: 'rgba(255,190,110,.8)',
    fog: 'rgba(255,215,180,.22)', flash: 'rgba(255,236,210,.6)', ice1: 'rgba(255,236,214,.85)', ice2: 'rgba(255,200,150,.25)',
  },
};

const LEAVES = ['#d9822b', '#c4532a', '#e2a63c', '#a8452c', '#cf6a2e'];
const leafSvg = (c: string, w: number) =>
  `<svg width="${w}" height="${w * 0.6}" viewBox="0 0 30 18"><path d="M1 9 C6 1 18 0 29 9 C18 18 6 17 1 9 Z" fill="${c}"/>`
  + `<path d="M1 9 L26 9" stroke="rgba(80,30,10,.35)" stroke-width="1"/><path d="M9 9 l4 -4 M15 9 l4 -4 M9 9 l4 4 M15 9 l4 4" stroke="rgba(80,30,10,.25)" stroke-width=".8"/></svg>`;

/** A seeded random, so a scene looks the same after a resize instead of reshuffling. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return (a: number, b: number) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return a + (s / 4294967296) * (b - a);
  };
}

/**
 * One soft drift lying on the input's top edge: its underside follows the box's rounded outline exactly
 * (so it sits ON the box, never inside it), thin where the box curves away, fuller under the character.
 */
function driftSvg(w: number, boxH: number, night: boolean, p: typeof PAL.day, peakAt: number, peak: number, R: (a: number, b: number) => number): string {
  const r = boxH / 2, top = peak + 6, n = 64;
  const base = (x: number) => {
    const dx = x < r ? r - x : x > w - r ? x - (w - r) : 0;
    return top + r - Math.sqrt(Math.max(0, r * r - dx * dx));
  };
  const under: Array<[number, number]> = [], over: Array<[number, number]> = [];
  const ph = R(0, 6);
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = u * w;
    // fades out a little way down each rounded end
    const ends = Math.min(1, Math.max(0, (Math.min(x, w - x) - r * 0.5) / (r * 0.85)));
    const hump = Math.exp(-Math.pow((u - peakAt) / 0.2, 2));
    const lump = 1 + 0.15 * Math.sin(u * 31 + ph) + 0.08 * Math.sin(u * 79 + ph * 2) + 0.028 * Math.sin(u * 172 + ph);
    const t = Math.pow(ends, 0.8) * (6 + hump * (peak - 6)) * lump;
    under.push([x, base(x) + 1.5]);
    over.push([x, base(x) - t]);
  }
  const smooth = (pts: Array<[number, number]>) => {
    let d = '';
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      d += ` Q${x0.toFixed(1)} ${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(1)}`;
    }
    return d;
  };
  const back = [...under].reverse();
  const d = `M${over[0][0]} ${over[0][1]}${smooth(over)} L${back[0][0]} ${back[0][1]}${smooth(back)} Z`;
  let grain = '';
  for (let i = 0; i < Math.round(w / 2.6); i++) {
    const x = R(0, w), k = Math.min(n, Math.round(x / w * n));
    const y = over[k][1], depth = under[k][1] - y;
    if (depth < 3) continue;
    const tint = i % 4 === 0 ? '#586e9b' : night ? '#fffbef' : '#ffffff';
    grain += `<circle cx="${x.toFixed(1)}" cy="${(y + R(0.8, depth)).toFixed(1)}" r="${R(0.25, 0.94).toFixed(2)}" fill="${tint}" opacity="${R(0.19, 0.57).toFixed(2)}"/>`;
  }
  const id = `wxd${night ? 'n' : 'd'}${Math.round(R(0, 1e6))}`;
  const h = top + r;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>`
        + `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="${top - peak}" x2="0" y2="${top + 2}">`
    + `<stop offset="0" stop-color="${p.capTop}"/><stop offset=".43" stop-color="${night ? '#f5f3f5' : '#f3f7ff'}"/><stop offset=".8" stop-color="${night ? '#d4def6' : '#e9effa'}"/><stop offset="1" stop-color="${p.capBot}"/></linearGradient>`
    + `<clipPath id="${id}c"><path d="${d}"/></clipPath>`
    + `<filter id="${id}s" x="-5%" y="-40%" width="110%" height="200%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.8" flood-color="${p.capShade}"/></filter></defs>`
    + `<path d="${d}" fill="url(#${id}g)" filter="url(#${id}s)"/>`
    + `<path d="M${over[0][0]} ${over[0][1]}${smooth(over)}" fill="none" stroke="${night ? 'rgba(255,236,210,.7)' : 'rgba(255,255,255,.95)'}" stroke-width=".85"/><g clip-path="url(#${id}c)">${grain}</g></svg>`;
}

export function mountWeather(row: HTMLElement, kind: WeatherKind, opts: Opts): WeatherMount | null {
  const ask = row.querySelector<HTMLElement>('.cmp-ask');
  const buddy = row.querySelector<HTMLElement>('.cmp-buddy');
  if (!ask || !buddy || kind === 'none') return null;
  const app = row.closest('.cmp-app');
  const phone = Boolean(app?.classList.contains('cmp-app--phone'));
  const p = opts.night ? PAL.night : PAL.day;
  const R = rng(kind.length * 7919 + (opts.night ? 13 : 0));
  const made: HTMLElement[] = [];

  const rr = row.getBoundingClientRect(), ar = ask.getBoundingClientRect(), br = buddy.getBoundingClientRect();
  if (!ar.width || !br.height) return null;
  // the character is smaller beside an open panel: fewer things fall
  const scale = Math.max(0.45, Math.min(1, br.height / 369));
  const count = (n: number) => Math.max(2, Math.round(n * scale * (phone ? 0.55 : 1)));
  const groundY = ar.top - rr.top;
  const cx = br.left + br.width / 2 - rr.left;
  const W = Math.min(rr.width + 40, phone ? rr.width : 900 * Math.max(scale, 0.6));
  const top = -(phone ? 140 : 200 * scale);
  const H = groundY - top;

  const vars = (e: HTMLElement) => { for (const k in p) e.style.setProperty(`--wx-${k}`, p[k as keyof typeof p]); };
  const div = (cls: string, style: Partial<Record<string, string>> = {}) => {
    const e = document.createElement('div');
    e.className = cls;
    Object.assign(e.style, style);
    vars(e);
    row.appendChild(e);
    made.push(e);
    return e;
  };
  /** an element with transform/opacity animation; custom properties need setProperty */
  const el = (cls: string, style: Record<string, string | number>, parent: HTMLElement, tag: 'i' | 'u' = 'i') => {
    const e = document.createElement(tag);
    e.className = cls;
    for (const k in style) {
      const v = String(style[k]);
      if (k.startsWith('--')) e.style.setProperty(k, v);
      else (e.style as unknown as Record<string, string>)[k] = v;
    }
    parent.appendChild(e);
    return e;
  };

  // what falls: behind the character, masked so it fades out at the edges
  const L = div('wx-layer', { left: `${cx - W / 2}px`, width: `${W}px`, top: `${top}px`, height: `${H + 6}px` });
  row.prepend(L);
  // one in four stays when Moments calms down; the rest fade away
  const core = el('wx-group', {}, L);
  const extra = el('wx-group wx-group--extra', {}, L);
  let n = 0;
  const pick = () => (n++ % 4 === 0 ? core : extra);
  const lx = (x: number) => x - (cx - W / 2); // row x → layer x
  // what lies on the input's top edge
  const cap = div('wx-cap wx-cap--input', { width: `${ar.width}px` });
  ask.appendChild(cap);
  if (opts.still) { L.dataset.still = ''; cap.dataset.still = ''; }

  // head position for the sweat (the figure is centred a little left of its box, which holds the lantern)
  const s2 = br.height / 369;
  const headX = br.left - ar.left + br.width / 2 - 13 * s2;
  const headY = br.top - ar.top;

  const rain = (drops: number, slant: number) => {
    for (let i = 0; i < drops; i++) {
      el('wx-drop', {
        left: `${R(0, W)}px`, height: `${R(14, 26)}px`, animationDuration: `${R(0.55, 0.95)}s`, animationDelay: `${-R(0, 3)}s`,
        '--sl': `${slant}deg`, '--dx': `${-Math.tan((slant * Math.PI) / 180) * H}px`, '--fall': `${H - R(0, 30)}px`, '--o': R(0.35, 0.9),
      }, pick());
    }
    // puddles on the edge of the input, either side of the feet, in the colours of the sky
    const spots: Array<[number, number]> = phone ? [[-0.27, 78], [0.31, 56]] : [[-0.27, 140], [0.25, 96], [0.47, 60]];
    for (const [f, w0] of spots) {
      const w = w0 * Math.max(scale, 0.6);
      const x = cx + f * Math.min(ar.width, 760) - w / 2 - (ar.left - rr.left);
      if (x < 8 || x + w > ar.width - 8) continue;
      const ph = Math.max(8, w * 0.105);
      const r = () => Math.round(R(38, 62));
      const pd = el('wx-puddle', { left: `${x}px`, top: `${-(ph * 0.62)}px`, width: `${w}px`, '--ph': `${ph}px`,
        '--pr': `${r()}% ${r()}% ${r()}% ${r()}% / ${r()}% ${r()}% ${r()}% ${r()}%` }, cap);
      el('wx-glint', { left: `${w * R(0.15, 0.33)}px`, top: `${ph * 0.10}px`, width: `${w * 0.45}px`, height: `${ph * 0.23}px` }, pd);
      el('wx-glint wx-glint--soft', { left: `${w * R(0.56, 0.68)}px`, top: `${ph * 0.39}px`, width: `${w * 0.26}px`, height: `${ph * 0.46}px` }, pd);
      for (let k = 0; k < 2; k++) {
        const rw = w * R(0.3, 0.5);
        el('wx-ring wx-moving', { left: `${R(0.15, 0.85) * w - rw / 2}px`, top: `${ph / 2 - rw * 0.11}px`, width: `${rw}px`, height: `${rw * 0.22}px`,
          animationDuration: `${R(1.6, 2.4)}s`, animationDelay: `${-R(0, 2.4)}s` }, pd);
      }
      el('wx-splash wx-moving', { left: `${x + R(0.25, 0.75) * w}px`, top: '-6px', '--sx': `${R(-6, 6)}px`, animationDuration: `${R(1.1, 1.6)}s`, animationDelay: `${-R(0, 2)}s` }, cap);
    }
    // a few beads of water on the glass
    for (let k = 0; k < (phone ? 3 : 5); k++) {
      const s = R(4, 8);
      el('wx-bead', { left: `${R(0.12, 0.7) * ar.width}px`, top: `${R(4, 22)}px`, width: `${s}px`, height: `${s * 1.1}px` }, cap);
    }
  };

  const snow = (flakes: number) => {
    for (let i = 0; i < flakes; i++) {
      const f = el('wx-flake', { left: `${R(0, W)}px`, animationDuration: `${R(7, 13)}s`, animationDelay: `${-R(0, 13)}s`,
        '--dx': `${R(-20, 20)}px`, '--fall': `${H - R(0, 20)}px`, '--o': R(0.55, 1) }, pick());
      if (i % 5 === 0) f.classList.add('wx-flake--near');
      el('', { '--fs': `${R(1.6, i % 5 === 0 ? 6.5 : 4.1)}px`, animationDuration: `${R(1.8, 3.4)}s`, animationDelay: `${-R(0, 3)}s` }, f, 'u');
    }
    const peakAt = Math.min(0.82, Math.max(0.18, (br.left + br.width / 2 - ar.left) / ar.width));
    const ph = (phone ? 20 : 24) * Math.min(1.15, Math.max(scale, 0.9));
    const c = el('', { left: '0px', top: `${-(ph + 6)}px` }, cap);
    c.innerHTML = driftSvg(ar.width, ar.height, opts.night, p, peakAt, ph, R);
  };

  const wind = (curls: number) => {
    const sw = (w: number) => `<svg width="${w}" height="34" viewBox="0 0 ${w} 34" fill="none"><path d="M2 22 C ${w * 0.35} 22, ${w * 0.6} 24, ${w * 0.78} 14 C ${w * 0.9} 6, ${w - 10} 12, ${w - 16} 20 C ${w - 22} 26, ${w - 34} 22, ${w - 30} 16" stroke="${p.swoosh}" stroke-width="2" stroke-linecap="round"/></svg>`;
    const sw2 = (w: number) => `<svg width="${w}" height="10" viewBox="0 0 ${w} 10" fill="none"><path d="M2 6 C ${w * 0.4} 2, ${w * 0.7} 8, ${w - 2} 4" stroke="${p.swoosh}" stroke-width="1.8" stroke-linecap="round"/></svg>`;
    for (let i = 0; i < curls; i++) {
      const w = R(90, 170);
      const g = el('wx-swoosh', { left: `${R(0, W * 0.3)}px`, top: `${R(H * 0.3, H * 0.85)}px`, '--run': `${W * R(0.55, 0.8)}px`, '--o': R(0.35, 0.65),
        animationDuration: `${R(8, 12)}s`, animationDelay: `${-R(0, 12)}s` }, pick());
      g.innerHTML = i % 3 === 0 ? sw(w) : sw2(w);
    }
    for (let i = 0; i < (phone ? 2 : 3); i++) {
      const f = el('wx-leaf', { left: '0px', top: `${R(H * 0.5, H * 0.85)}px`, '--run': `${W}px`, animationDuration: `${R(11, 16)}s`, animationDelay: `${-R(0, 16)}s` }, core);
      el('', {}, f, 'u').innerHTML = leafSvg(LEAVES[i % LEAVES.length], 16);
    }
  };

  const heat = () => {
    // a warm sun in the upper corner, with soft beams breathing slowly (not masked, so it reaches the corner)
    const S = div('wx-cap', { left: L.style.left, top: L.style.top, width: L.style.width, height: L.style.height, zIndex: '1' });
    row.prepend(S);
    if (opts.still) S.dataset.still = '';
    const sc = [W * 0.8, H * 0.24], sr = W * 0.28;
    el('wx-sun', { left: `${sc[0] - sr}px`, top: `${sc[1] - sr}px`, width: `${sr * 2}px`, height: `${sr * 2}px` }, S);
    for (let i = 0; i < 4; i++) {
      const bh = R(70, 130), bw = W * R(0.5, 0.7);
      el('wx-beam', { left: `${sc[0] - bw}px`, top: `${sc[1] - bh / 2}px`, width: `${bw}px`, '--bh': `${bh}px`, transform: `rotate(${-(25 + i * 14 + R(-4, 4))}deg)`,
        '--o': R(0.3, 0.55), animationDuration: `${R(5, 9)}s`, animationDelay: `${-R(0, 9)}s` }, S);
    }
    for (let i = 0; i < count(10); i++) {
      el('wx-mote', { left: `${R(W * 0.15, W * 0.85)}px`, top: `${H - R(10, 120)}px`, '--ms': `${R(2, 4)}px`, '--dx': `${R(-20, 20)}px`,
        animationDuration: `${R(10, 16)}s`, animationDelay: `${-R(0, 16)}s` }, pick());
    }
    // one glossy drop at a time, every ~7 s, alternating sides: it forms, holds, then slides down the face
    for (const [dx, dy, delay, side] of [[60, 146, 0, 1], [-64, 156, -7, -1]]) {
      const d = el('wx-drip wx-moving', { left: `${headX + dx * s2}px`, top: `${headY + dy * s2}px`, '--dw': `${14 * s2}px`, '--dy': `${26 * s2}px`,
        '--dx2': `${side * 4 * s2}px`, animationDelay: `${delay}s` }, cap);
      el('', {}, d, 'u');
    }
  };

  const cold = () => {
    el('wx-iced', {}, cap);
    for (const f of phone ? [0.2, 0.7] : [0.16, 0.5, 0.78]) {
      const k = 3 + Math.round(R(0, 1));
      for (let i = 0; i < k; i++) {
        const mid = 1 - Math.abs(i - (k - 1) / 2) / k;
        el('wx-icicle', { left: `${ar.width * f + i * 10 + R(-1, 1)}px`, top: `${ar.height - 3}px`, '--iw': `${R(7, 10)}px`, '--ih': `${10 + mid * R(14, 24)}px` }, cap);
      }
    }
    el('wx-breath wx-moving', { left: `${headX - 8 * s2}px`, top: `${headY + 222 * s2}px` }, cap);
  };

  const fog = () => {
    for (let i = 0; i < 5; i++) {
      el('wx-mist', { left: `${W * R(-0.15, 0.45)}px`, top: `${H - R(40, 110)}px`, width: `${W * R(0.5, 0.8)}px`, height: `${R(60, 110)}px`,
        animationDuration: `${R(14, 22)}s`, animationDelay: `${-R(0, 20)}s` }, core);
    }
  };

  const autumn = () => {
    for (let i = 0; i < (phone ? 6 : 10); i++) {
      const nearFeet = i < 4, w = R(22, 32) * Math.max(scale, 0.7);
      const x = nearFeet ? br.left - ar.left + br.width * R(0.1, 0.8) : ar.width * R(0.1, 0.9);
      el('wx-rest', { left: `${x}px`, top: `${-w * 0.3 + R(-2, 3)}px`, '--rot': `${R(-40, 40)}deg` }, cap).innerHTML = leafSvg(LEAVES[i % LEAVES.length], w);
    }
    for (let i = 0; i < (phone ? 2 : 3); i++) {
      const f = el('wx-fleaf', { left: `${R(W * 0.1, W * 0.9)}px`, '--dx': `${R(-30, 30)}px`, '--fall': `${H - 10}px`, '--o': 0.95,
        animationDuration: `${R(14, 20)}s`, animationDelay: `${-R(0, 20)}s` }, core);
      el('wx-fl', { animationDuration: `${R(2.6, 3.6)}s` }, f).innerHTML = leafSvg(LEAVES[(i + 2) % LEAVES.length], R(16, 22));
    }
  };

  switch (kind) {
    case 'rain': rain(count(60), -6); break;
    case 'drizzle': rain(count(24), -4); break;
    case 'storm': el('wx-flash', {}, core); rain(count(90), -16); break;
    case 'snow': snow(count(70)); break;
    case 'wind': wind(count(4)); break;
    case 'hot': heat(); break;
    case 'cold': cold(); break;
    case 'fog': fog(); break;
    case 'autumn': autumn(); break;
  }

  return {
    calm: (on) => { if (on) L.dataset.calm = ''; else delete L.dataset.calm; },
    pause: (on) => {
      for (const e of made) {
        if (on) e.dataset.paused = '';
        else delete e.dataset.paused;
      }
    },
    destroy: () => { for (const e of made) e.remove(); },
  };
}

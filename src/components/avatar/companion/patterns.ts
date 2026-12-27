// Home: hollo-engine, characters/patterns.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the builders
/**
 * Pictures: the added eyes, and the patterns that go round the body (giraffe, zebra, stars ...). The words are in traits.ts.
 * companion.ts lays a pattern on the body as the picture of its markings, so fur, yarn and every other finish take their colour from it.
 */
import * as THREE from 'three';
import { COMPANION_MORE, knows } from './traits';

const C = THREE.Color, PI = Math.PI, TAU = PI * 2, { clamp, lerp, smoothstep: smooth } = THREE.MathUtils;
export const noise = (i) => { const q = Math.sin(i * 91.7 + 3.1) * 43758.5; return q - Math.floor(q); };
export const shape = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x, y)); s.closePath(); return s; };
export const star = (r, k = 0.5, n = 5) => shape(Array.from({ length: n * 2 }, (_, i) => { const a = (i / (n * 2)) * TAU + PI / 2, q = i % 2 ? r * k : r; return [Math.cos(a) * q, Math.sin(a) * q]; }));
export const heart = (r) => shape(Array.from({ length: 40 }, (_, i) => { const t = (i / 40) * TAU; return [r * 1.05 * Math.sin(t) ** 3, r * (0.81 * Math.cos(t) - 0.31 * Math.cos(2 * t) - 0.13 * Math.cos(3 * t) - 0.06 * Math.cos(4 * t))]; }));
export const round = (r) => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, TAU); return s; };
// ---------- pictures: eyes, and patterns that go round the body ----------
const kept = new Map(), canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
/** The picture of an added kind of eye; null for the plain colours */
export function eyePicture(id) {
  if (!knows(COMPANION_MORE.iris, id)) return null;
  if (kept.has(id)) return kept.get(id); const [c, x] = canvas(256, 256), M = 128, glow = (l) => { const g = x.createRadialGradient(M, 175, 10, M, M, 128); l.forEach(([o, q]) => g.addColorStop(o, q)); return g; }, path = (s, k, X = M, Y = M) => { x.beginPath(); s.getPoints(12).forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](X + p.x * k, Y - p.y * k)); x.closePath(); };
  x.beginPath(); x.arc(M, M, M, 0, TAU); x.clip(); x.fillStyle = glow({ rose: [[0, '#ff8fc4'], [0.6, '#c93b86'], [1, '#3d0f2c']], sun: [[0, '#ffe07a'], [0.55, '#e39a1c'], [1, '#4a2606']], slit: [[0, '#d8f25a'], [0.6, '#6fae1e'], [1, '#1c3808']], star: [[0, '#4b57d8'], [0.7, '#272a86'], [1, '#12103c']], heart: [[0, '#7a2a5e'], [0.7, '#4a1440'], [1, '#22081f']], galaxy: [[0, '#38d6e8'], [0.35, '#6a4fe0'], [0.75, '#3a1a78'], [1, '#120a30']] }[id]); x.fillRect(0, 0, 256, 256);
  if (id === 'rose' || id === 'sun') { x.fillStyle = '#1a1014'; x.beginPath(); x.arc(M, M, 62, 0, TAU); x.fill(); } if (id === 'slit') { x.fillStyle = '#12160a'; x.beginPath(); x.ellipse(M, M, 26, 100, 0, 0, TAU); x.fill(); } if (id === 'star') { x.fillStyle = '#ffd84a'; path(star(1, 0.5), 74); x.fill(); } if (id === 'heart') { x.fillStyle = '#ff5b8d'; path(heart(1), 74); x.fill(); }
  if (id === 'galaxy') for (let i = 0; i < 34; i++) { x.fillStyle = `rgba(255,250,230,${0.4 + 0.6 * noise(i)})`; x.beginPath(); x.arc(noise(i + 9) * 256, noise(i + 77) * 256, 1.5 + 6 * noise(i + 5) ** 3, 0, TAU); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; kept.set(id, t); return t;
}
const RAIN = ['#ff5a5f', '#ff9d2e', '#ffd84a', '#5fcf5a', '#38b6f0', '#8a63ee'];
/** stamp(phi, height, draw): draws in metres on the skin at a place, also over the seam of the picture. */
const PATTERNS = {
  giraffe(S, [b, m]) { S.fill(m); const n = 52, l = S.spread(n); for (let i = 0; i < n; i++) { const [p, y] = l[i], near = Math.min(...l.filter((q) => q !== l[i]).map((q) => S.far(l[i], q))), r = near * 0.42; S.stamp(p, y, (x) => { x.fillStyle = b; x.beginPath(); for (let e = 0; e < 6; e++) { const a = (e / 6) * TAU + noise(i) * 2; x[e ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.lineJoin = 'round'; x.lineWidth = r * 0.25; x.strokeStyle = b; x.stroke(); x.fill(); }); } },
  leopard(S, [b, m]) { S.belly(S.mix(b, '#fff4e2', 0.62)); S.spread(88).forEach(([p, y], i) => { if (S.face(p, y) || S.tummy(p, y) < 1.12) return; const r = 0.058 + 0.03 * noise(i); S.stamp(p, y, (x) => { x.rotate(noise(i + 3) * TAU); x.scale(1, 0.84); x.fillStyle = S.mix(b, m, 0.5); x.beginPath(); x.arc(0, 0, r * 0.95, 0, TAU); x.fill(); x.strokeStyle = m; x.lineCap = 'round'; x.lineWidth = r * 0.66; for (const [f, t] of [[0.15, 1.75], [2.3, 3.7], [4.3, 5.75]]) { x.beginPath(); x.arc(0, 0, r, f, t); x.stroke(); } }); }); },
  /** Dark shoulders and arms. In front the dark runs down to a point on the chest, under the mouth, and the tummy stays light */
  panda(S, [b, m]) {
    const chin = S.eye - 0.44, low = (a) => lerp(chin - 0.17, chin - 0.36, Math.min(1, Math.abs(a) / 1.15)), high = (a) => lerp(chin, S.eye - 0.2, Math.min(1, Math.max(0, Math.abs(a) - 0.25) / 0.75) ** 1.5); S.around(low, high, m);
    // round the eyes: the two mirror each other, and droop outwards, away from the nose
    for (const s of [-1, 1]) S.stamp((s * 0.268) / S.r(S.eye), S.eye - 0.03, (x) => { x.rotate(s * 0.62); x.fillStyle = m; x.beginPath(); x.ellipse(0, -0.012, 0.166, 0.232, 0, 0, TAU); x.fill(); });
  },
  stars(S, [b, m]) { S.spread(40).forEach(([p, y], i) => { if (!S.face(p, y)) S.stamp(p, y, (x) => { x.rotate(noise(i) * 2); x.fillStyle = m; S.path(x, star(0.06 + 0.055 * noise(i + 8), 0.52)); x.lineJoin = 'round'; x.lineWidth = 0.02; x.strokeStyle = m; x.stroke(); x.fill(); }); }); },
  hearts(S, [b, m]) { S.spread(38).forEach(([p, y], i) => { if (!S.face(p, y)) S.stamp(p, y, (x) => { x.rotate((noise(i) - 0.5) * 0.9); x.fillStyle = m; S.path(x, heart(0.07 + 0.045 * noise(i + 8))); x.fill(); }); }); },
  rainbow(S, [b]) { const lo = 0.06, hi = 0.43; RAIN.forEach((c, i) => S.band(lerp(lo, hi, 1 - (i + 1) / 6), lerp(lo, hi, 1 - i / 6) + 0.002, c, 0.018)); },
  splats(S, [b, m], dyed) { S.spread(26).forEach(([p, y], i) => { const r = 0.12 + 0.13 * noise(i); if (S.face(p, y, r * 0.8)) return; S.stamp(p, y, (x) => { x.rotate(noise(i + 2) * TAU); x.fillStyle = dyed && i % 2 ? m : RAIN[(i * 5) % 6]; S.splat(x, r, i); }); }); },
  /** Stripes that wrap the body and end in points, chevrons on the brow and a dark muzzle line under the mane */
  zebra(S, [b, m]) {
    S.belly(S.mix(b, '#fffaf2', 0.7)); const n = 11; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const y = lerp(0.09, 0.9, (i + (s > 0 ? 0 : 0.5)) / n); let end = 0.3 + 0.3 * noise(i * 2 + s); for (let e = 0.3; e < 1.5; e += 0.08) if (S.face(e, y * S.H, 0.1) || S.tummy(e, y * S.H) < 1.08) end = Math.max(end, e + 0.1); S.stripe(s, y, end, 0.046, i); }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) S.stamp(0, S.eye + 0.27 + i * 0.1, (x) => { x.strokeStyle = m; x.lineCap = 'round'; x.lineWidth = 0.034 - 0.004 * i; x.beginPath(); x.moveTo(s * 0.03, 0); x.quadraticCurveTo(s * (0.13 - 0.02 * i), 0.01, s * (0.22 - 0.045 * i), 0.09); x.stroke(); });
  },
  checks(S, [b, m]) { S.grid(14, m); },
  waves(S, [b, m]) { for (let i = 0; i < 3; i++) S.band(0.09 + i * 0.135, 0.15 + i * 0.135, m, 0.022, 7, i * 1.3); },
  bolts(S, [b, m]) { S.spread(26).forEach(([p, y], i) => { if (!S.face(p, y)) S.stamp(p, y, (x) => { const k = 0.13 + 0.06 * noise(i); x.rotate((noise(i + 4) - 0.5) * 0.7); x.fillStyle = m; S.path(x, shape([[0.25, 1], [-0.6, -0.12], [-0.05, -0.12], [-0.3, -1], [0.6, 0.2], [0.05, 0.2], [0.5, 1]].map(([a, h]) => [a * k, h * k]))); x.fill(); }); }); },
  /** Paint that was poured over the head and ran down, a drop here and there on its own */
  drips(S, [b, m]) {
    const n = 17, top = S.eye + 0.37, len = (i) => 0.12 + 0.55 * noise(i * 3 + 1) ** 1.6, brow = (p) => Math.abs(p) * S.r(S.eye) < 0.56; // over the face it only runs a little
    S.around((a) => Math.max(top - 0.32 * smooth(Math.abs(a), 0.5, 1.4), S.eye + 0.02), () => S.H * 0.999, m);
    for (let i = 0; i < n; i++) { let p = ((i + 0.5) / n) * TAU + 0.12 * (noise(i) - 0.5); if (p > PI) p -= TAU; const y0 = Math.max(top - 0.32 * smooth(Math.abs(p), 0.5, 1.4), S.eye + 0.02), l = (brow(p) ? 0.05 + 0.05 * noise(i + 3) : len(i)) + 0.04, w = 0.045 + 0.035 * noise(i + 20); S.stamp(p, y0, (x) => { x.fillStyle = m; x.beginPath(); x.moveTo(-w * 2.6, 0.06); x.quadraticCurveTo(-w * 0.9, 0, -w * 0.8, -l * 0.5); x.lineTo(-w, -l); x.arc(0, -l, w, PI, 0, false); x.lineTo(w * 0.8, -l * 0.5); x.quadraticCurveTo(w * 0.9, 0, w * 2.6, 0.06); x.closePath(); x.fill(); if (l > 0.3) { x.beginPath(); x.ellipse(0, -l - w * 2.6, w * 0.55, w * 0.8, 0, 0, TAU); x.fill(); } }); }
  },
  /** The cloth of someone who hides in the bushes: three shades that lie over each other */
  camo(S, [b, m]) {
    const tones = [S.mix(b, m, 0.55), m, S.mix(b, '#fff0c8', 0.42)]; tones.forEach((tone, k) => S.spread(30).forEach(([p, y], i) => { const e = i + k * 40, q = p + 0.9 * k + 0.4 * noise(e); if (k === 1 && S.face(q > PI ? q - TAU : q, y, 0.02)) return; S.stamp(q > PI ? q - TAU : q, y + 0.07 * (noise(e + 5) - 0.5), (x) => { const r = [0.2, 0.135, 0.11][k] * (0.8 + 0.5 * noise(e + 2)); x.rotate((noise(e + 9) - 0.5) * 1.2); x.fillStyle = tone; x.beginPath(); const N = 7, at = (j) => { const a = (j / N) * TAU, d = r * (0.62 + 0.62 * noise(e * 11 + (j % N))); return [Math.cos(a) * d * 1.5, Math.sin(a) * d * 0.85]; }; for (let j = 0; j < N; j++) { const [x0, y0] = at(j), [x1, y1] = at(j + 1); if (!j) x.moveTo((at(N - 1)[0] + x0) / 2, (at(N - 1)[1] + y0) / 2); x.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); } x.closePath(); x.fill(); }); }));
  },
  /** A target on the tummy, with one ball of paint right in the middle */
  target(S, [b, m]) { const y = S.low, R = S.lowR; S.stamp(0, y, (x) => { [[1, m], [0.78, '#fff8ec'], [0.56, m], [0.34, '#fff8ec']].forEach(([k, col]) => { x.fillStyle = col; x.beginPath(); x.arc(0, 0, R * k, 0, TAU); x.fill(); }); x.fillStyle = '#ffc928'; S.splat(x, R * 0.42, 5); }); },
  /** Two halves, like the shell of a paint ball, with the seam where they were closed */
  capsule(S, [b, m]) { const y = S.eye - 0.4; S.around(() => 0, () => y, m); S.around(() => y - 0.012, () => y + 0.012, S.mix(m, '#fffaf0', 0.55)); },
  /** Rows of feathers on the breast and a light face in the shape of a heart, like an owl's */
  feathers(S, [b, m]) {
    const light = S.mix(b, '#fff2dc', 0.66); S.belly(light, 1.12); const step = 0.085; for (let j = 0; j < 9; j++) { const y = S.low + 0.34 - j * step; for (let i = -7; i <= 7; i++) { const p = ((i + (j % 2) * 0.5) * 0.115) / S.r(Math.max(0.1, y)); if (y > 0.08 && S.tummy(p, y) < 0.98) S.stamp(p, y, (x) => { x.strokeStyle = m; x.lineCap = 'round'; x.lineWidth = 0.017; x.beginPath(); x.arc(0, 0.02, 0.04, PI * 1.12, PI * 1.88); x.stroke(); }); } }
    for (const s of [-1, 1]) S.stamp((s * 0.2) / S.r(S.eye), S.eye - 0.02, (x) => { x.fillStyle = light; x.beginPath(); x.ellipse(0, 0, 0.29, 0.31, s * 0.32, 0, TAU); x.fill(); }); S.stamp(0, S.eye - 0.26, (x) => { x.fillStyle = light; x.beginPath(); x.ellipse(0, 0.03, 0.17, 0.12, 0, 0, TAU); x.fill(); });
  },
  /** A light face and tummy in one piece, dark all round: a penguin. The face is wide enough for the cheeks to lie on it */
  penguin(S, [b, m]) {
    const low = S.low - S.lowR * 1.06, w = [[low, 0], [low + 0.02, 0.19], [low + 0.09, 0.37], [S.low, 0.52], [lerp(S.low, S.eye, 0.4), 0.50], [S.eye - 0.34, 0.47], [S.eye - 0.19, 0.565], [S.eye - 0.06, 0.52], [S.eye + 0.02, 0.44]], half = [];
    for (let i = 0; i < w.length - 1; i++) { const [p, q, r, e] = [w[Math.max(0, i - 1)], w[i], w[i + 1], w[Math.min(w.length - 1, i + 2)]], cubic = (k, A, B, D, E) => 0.5 * (2 * B + (D - A) * k + (2 * A - 5 * B + 4 * D - E) * k * k + (3 * B - A - 3 * D + E) * k ** 3); for (let k = 0; k <= 1; k += 0.1) half.push([lerp(q[0], r[0], k), Math.max(0, cubic(k, p[1], q[1], r[1], e[1]))]); }
    S.front(half, m); for (const s of [-1, 1]) S.stamp((s * 0.215) / S.r(S.eye), S.eye - 0.03, (x) => { x.rotate(s * 0.35); x.fillStyle = m; x.beginPath(); x.ellipse(0, 0, 0.262, 0.285, 0, 0, TAU); x.fill(); });
  },
  /** Small scales in rows, each with a lighter edge */
  scales(S, [b, m]) { const step = 0.105; for (let j = 0; j * step < S.H * 0.98; j++) { const y = S.H * 0.985 - j * step, n = Math.max(5, Math.round((TAU * S.r(y)) / 0.15)); for (let i = 0; i < n; i++) { let p = ((i + (j % 2) * 0.5) / n) * TAU; if (p > PI) p -= TAU; if (S.face(p, y, 0.02) || S.tummy(p, y) < 1.02) continue; S.stamp(p, y, (x) => { x.strokeStyle = m; x.lineCap = 'round'; x.lineWidth = 0.016; x.beginPath(); x.arc(0, 0.045, 0.07, PI * 1.1, PI * 1.9); x.stroke(); }); } } S.belly(S.mix(b, '#fff4e2', 0.62)); },
};

/** Is this word of the markings a picture of its own? */
export const isPattern = (id) => knows(COMPANION_MORE.markings, id);
/** The two colours of a pattern on a body of this colour: what lies under it and what is drawn. own: the colour of the body itself; mark: the colour that was chosen, if one was; suit: one that suits the body */
export function patternColors(id, own, mark, suit, color) {
  const dye = (k) => { const q = new C(color), h = {}; q.getHSL(h); return q.setHSL(h.h, Math.min(1, h.s * 1.08), h.l * k); }, pale = (k) => new C(color).lerp(new C('#fff4e2'), k), light = own.getHSL({}).l > 0.6;
  if (id === 'giraffe') return [mark ?? dye(0.6), mark ? own : pale(0.72)]; // big spots, and thin lines between them
  return [own, mark ?? new C({ panda: '#33293a', zebra: light ? '#33293a' : pale(0.75), stars: light ? suit : '#fff0a8', bolts: light ? '#8a5cf0' : '#ffd83a', hearts: '#ff5b8d', waves: light ? '#38a8e8' : pale(0.6), checks: light ? '#4a3f56' : pale(0.7), leopard: own.getHSL({}).l > 0.3 ? dye(0.3) : pale(0.6), drips: light ? '#ff4f9a' : '#ffd23e', camo: dye(0.42), target: '#e8413c', capsule: light ? '#ff5f9e' : '#fff0d8', feathers: dye(0.5), penguin: '#fff8ee', scales: own.getHSL({}).l > 0.1 ? dye(0.74) : pale(0.3) }[id] ?? suit)];
}
/** Draws a pattern. The picture lies round the body: across it the angle, with the face at both ends, and up it the height, closer together at the top and the bottom. */
export function drawPattern(c, id, x, W, Hh, [under, over], dyed = false) {
  const H = c.shape.H, lowTop = c.faceY - 0.36, low = lowTop * 0.52, lowR = lowTop * 0.47 + 0.02, up = (y) => Hh * (0.5 - Math.asin(clamp((2 * y) / H - 1, -1, 1)) / PI), base = '#' + under.getHexString(), mark = '#' + over.getHexString();
  const S = {
    H, eye: c.faceY, r: (y) => c.radiusAt(y), mix: (a, b, k) => '#' + new C(a).lerp(new C(b), k).getHexString(), path: (q, s) => { q.beginPath(); s.getPoints(8).forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](p.x, p.y)); q.closePath(); }, fill: (q) => { x.fillStyle = q; x.fillRect(0, 0, W, Hh); },
    /** Near the eyes and the mouth nothing is drawn. */
    face: (p, y, r = 0.07) => Math.hypot((p * c.radiusAt(y)) / (0.42 + r), (y - c.faceY + 0.08) / (0.29 + r)) < 1,
    far: (a, b) => { const t = Math.abs(a[0] - b[0]); return Math.hypot(Math.min(t, TAU - t) * c.radiusAt((a[1] + b[1]) / 2), a[1] - b[1]); },
    /** Places that keep about the same distance from one another, everywhere on the skin. */
    spread(n) { const rows = [], q = 200; let all = 0; for (let i = 0; i < q; i++) { const y = lerp(0.07, 0.975, (i + 0.5) / q) * H; all += c.radiusAt(y); rows.push([y, all]); } return Array.from({ length: n }, (_, i) => { const w = ((i + 0.5) / n) * all, y = rows.find((e) => e[1] >= w)[0]; let p = (i * 2.39996 + 0.35) % TAU; if (p > PI) p -= TAU; return [p, y]; }); },
    stamp(p, y, draw) { const sx = W / (TAU * c.radiusAt(y)), sy = (up(y - 0.02) - up(y + 0.02)) / 0.04, X = ((p / TAU) * W + W) % W; for (const o of [-W, 0, W]) { x.save(); x.translate(X + o, up(y)); x.scale(sx, -sy); draw(x); x.restore(); } },
    band(from, to, col, wave = 0, n = 5, turn = 0) { x.fillStyle = col; x.beginPath(); for (let i = 0; i <= 96; i++) x.lineTo((i / 96) * W, up((to + wave * Math.sin((i / 96) * TAU * n + turn)) * H)); for (let i = 96; i >= 0; i--) x.lineTo((i / 96) * W, up((from + wave * Math.sin((i / 96) * TAU * n + turn)) * H)); x.fill(); },
    /** Everything between two heights that change on the way round: low(a) and high(a), in metres, a = 0 in front */
    around(low, high, col) { x.fillStyle = col; x.beginPath(); const N = 160, a = (i) => { const q = (i / N) * TAU; return q > PI ? q - TAU : q; }; for (let i = 0; i <= N; i++) x.lineTo((i / N) * W, up(high(a(i)))); for (let i = N; i >= 0; i--) x.lineTo((i / N) * W, up(low(a(i)))); x.closePath(); x.fill(); },
    /** A piece in front, the same on both sides: [height, how far it reaches to each side] in metres, from below upwards */
    front(half, col) { x.fillStyle = col; for (const o of [0, W]) { x.beginPath(); half.forEach(([y, w]) => x.lineTo(o + (w / c.radiusAt(y) / TAU) * W, up(y))); [...half].reverse().forEach(([y, w]) => x.lineTo(o - (w / c.radiusAt(y) / TAU) * W, up(y))); x.closePath(); x.fill(); } },
    /** The tummy: its middle, how big it is, and how far a place is from its middle (1 at its edge) */
    low, lowR, tummy: (p, y) => Math.hypot((p * c.radiusAt(y)) / (lowR * 1.32), (y - low) / lowR),
    belly(col, k = 1) { this.stamp(0, low, (q) => { const g = q.createRadialGradient(0, 0, lowR * 0.72 * k, 0, 0, lowR * 1.02 * k); const e = new C(col), css = (a) => `rgba(${[e.r, e.g, e.b].map((v) => Math.round(255 * new C(v, 0, 0).convertLinearToSRGB().r)).join()},${a})`; g.addColorStop(0, css(1)); g.addColorStop(1, css(0)); q.scale(1.32, 1); q.fillStyle = g; q.beginPath(); q.arc(0, 0, lowR * 1.05 * k, 0, TAU); q.fill(); }); },
    /** One splash of paint, its arms ending in drops */
    splat(q, r, i) { q.strokeStyle = q.fillStyle; q.lineCap = 'round'; const drop = (X, Y, e) => { q.beginPath(); q.arc(X, Y, e, 0, TAU); q.fill(); }; drop(0, 0, r * 0.56); for (let e = 0; e < 9; e++) { const a = (e / 9) * TAU + noise(i * 9 + e) * 0.5, L = r * (0.62 + 0.42 * noise(i * 7 + e)), d = r * (0.09 + 0.08 * noise(i * 5 + e)); q.lineWidth = d * 1.5; q.beginPath(); q.moveTo(0, 0); q.lineTo(Math.cos(a) * L, Math.sin(a) * L); q.stroke(); drop(Math.cos(a) * L, Math.sin(a) * L, d); } },
    /** Half a ring, from the middle of the back to a point in front. */
    stripe(s, h, end, thick, i) { x.fillStyle = mark; x.beginPath(); const N = 40, at = (k, o) => { const t = k / N, a = PI - t * (PI - end), y = h + 0.018 * Math.sin(t * 6 + i * 1.7) + 0.05 * t * t + o * thick * 0.5 * (1 - t ** 3) ** 0.8 * (0.8 + 0.3 * Math.sin(t * 9 + i)); x.lineTo(((s > 0 ? a : TAU - a) / TAU) * W, up(y * H)); }; for (let k = 0; k <= N; k++) at(k, 1); for (let k = N; k >= 0; k--) at(k, -1); x.fill(); },
    grid(n, col) { x.fillStyle = col; const step = 0.115, rows = Math.floor((0.46 * H) / step); for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) if ((i + j) % 2) { const a = up(0.04 * H + j * step), b = up(0.04 * H + (j + 1) * step); x.fillRect((i / n) * W, b, W / n, a - b); } },
  };
  S.fill(base);
  PATTERNS[id](S, [base, mark], dyed);
}

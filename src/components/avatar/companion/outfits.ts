// Home: hollo-engine, characters/outfits.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Clothes from the game's own world: tees with pictures of it, a dinosaur hoodie, a bee's jumper, an explorer's vest,
 * a sweater with a night of its own and a tunic on which a meadow grows.
 *
 *   OUTFITS     the rows, as in wardrobe.ts. lvl = how rare, 1 (common) to 6 (a wonder), the same steps as the game's finds
 *   ART         the pictures, drawn on a square of 100 by 100. A print names one as "art:<id>"
 *   dressMore() what stands out from the cloth and moves: spines, wings, a compass, flowers
 *
 * A degree is never only a colour: 3 has a part that moves, 4 answers to the night, 5 tells a small story, 6 is alive.
 */
import * as THREE from 'three';
import { ON_BACK } from './extras';
import { capsuleGeo, sphereGeo, steps, torusGeo, tubeGeo } from './geo';
import { COSTUMES, costume } from './costumes';
import { bibArt } from './sport';
import { fluffRoll, joined, pillow, starShape, tinted } from './trims';

const TAU = Math.PI * 2, V3 = THREE.Vector3, { clamp, lerp } = THREE.MathUtils;

export const OUTFITS = [
  { id: 'tile-tee', name: 'Magnet castle tee', slot: 'shirt', style: 'tee', lvl: 1, color: '#fbf3e4', trim: '#3f7fd6', print: [{ type: 'logo', value: 'art:tiles', size: 0.34, x: -0.44 }, { type: 'logo', value: 'art:tiles2', size: 0.34, x: 0.44 }, { type: 'logo', value: 'art:castle', size: 0.5 }], back: [{ type: 'logo', value: 'art:tiles2', size: 0.36, x: -0.42 }, { type: 'logo', value: 'art:tower', size: 0.5 }, { type: 'logo', value: 'art:tiles', size: 0.36, x: 0.42 }], source: 'builtin' },
  { id: 'jelly-tee', name: 'Jumping jelly tee', slot: 'shirt', style: 'tee', lvl: 1, color: '#ffd3df', trim: '#e2557f', print: [{ type: 'logo', value: 'art:jelly', size: 0.27, x: -0.42, y: -0.09 }, { type: 'logo', value: 'art:jelly', size: 0.27, x: 0.42, y: -0.09 }, { type: 'logo', value: 'art:jelly', size: 0.5 }], back: [{ type: 'logo', value: 'art:jelly', size: 0.3, x: -0.4, y: -0.08 }, { type: 'logo', value: 'art:jelly', size: 0.3, x: 0.4, y: 0.06 }, { type: 'logo', value: 'art:jelly', size: 0.34, y: -0.02 }], source: 'builtin' },
  { id: 'rexy-tee', name: 'Rexy tee', slot: 'shirt', style: 'tee', lvl: 1, color: '#f6c65b', trim: '#3f8a5a', print: [{ type: 'logo', value: 'art:leaf', size: 0.36, x: -0.42 }, { type: 'logo', value: 'art:leaf2', size: 0.36, x: 0.42 }, { type: 'logo', value: 'art:rexy', size: 0.5 }], back: [{ type: 'logo', value: 'art:tracks', size: 0.44, x: -0.24 }, { type: 'logo', value: 'art:tracks', size: 0.44, x: 0.26, y: 0.03 }], source: 'builtin' },
  { id: 'whale-tee', name: 'Cloud whale tee', slot: 'shirt', style: 'tee', lvl: 2, color: '#8ccbe9', trim: '#fff6e6', print: [{ type: 'logo', value: 'art:clouds', size: 0.36, x: -0.46 }, { type: 'logo', value: 'art:clouds', size: 0.36, x: 0.46 }, { type: 'logo', value: 'art:whale', size: 0.52 }], back: [{ type: 'logo', value: 'art:clouds', size: 0.46, x: -0.26 }, { type: 'logo', value: 'art:clouds', size: 0.46, x: 0.26, y: 0.03 }], source: 'builtin' },
  { id: 'ufo-tee', name: 'Flying saucer tee', slot: 'shirt', style: 'tee', lvl: 2, color: '#4a3c78', trim: '#8df0c0', glow: true, print: [{ type: 'logo', value: 'art:stars', size: 0.36, x: -0.42 }, { type: 'logo', value: 'art:planet', size: 0.34, x: 0.44, y: 0.04 }, { type: 'logo', value: 'art:ufo', size: 0.52 }], back: [{ type: 'logo', value: 'art:stars', size: 0.4, x: -0.42 }, { type: 'logo', value: 'art:planet', size: 0.48 }, { type: 'logo', value: 'art:stars', size: 0.4, x: 0.42 }], source: 'builtin' },
  { id: 'explorer-vest', name: 'Explorer vest', slot: 'shirt', style: 'tee', lvl: 3, more: 'vest', color: '#f3e3c3', trim: '#b98a55', print: [{ type: 'stripe', value: Array.from({ length: 14 }, (_, i) => (i % 2 ? '#d9694a' : '#f7ead0')).join(','), size: .05, rotate: 0 }], source: 'builtin' },
  { id: 'dino-hoodie', name: 'Dinosaur hoodie', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 3, more: 'dino', color: '#5fae72', source: 'builtin' },
  { id: 'bee-jumper', name: 'Bee jumper', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 3, more: 'bee', color: '#f7c12f', print: [{ type: 'stripe', value: '#3a2a30,#f7c12f,#3a2a30,#f7c12f,#3a2a30', size: .1, rotate: 0 }], source: 'builtin' },
  { id: 'deep-tee', name: 'Deep sea tee', slot: 'shirt', style: 'tee', lvl: 4, more: 'deep', color: '#15466f', trim: '#5fe0d8', glow: true, print: [{ type: 'logo', value: 'art:deep2', size: 0.34, x: -0.46 }, { type: 'logo', value: 'art:weeds', size: 0.36, x: 0.46, y: -0.04 }, { type: 'logo', value: 'art:deep', size: 0.52 }], back: [{ type: 'logo', value: 'art:weeds', size: 0.4, x: -0.42, y: -0.03 }, { type: 'logo', value: 'art:deep2', size: 0.5 }, { type: 'logo', value: 'art:deep', size: 0.4, x: 0.46 }], source: 'builtin' },
  { id: 'night-sweater', name: 'Starry night sweater', slot: 'shirt', style: 'tee', cut: 'knit', lvl: 5, more: 'night', color: '#27356f', source: 'builtin' },
  { id: 'meadow-tunic', name: 'Living meadow tunic', slot: 'shirt', style: 'tee', lvl: 6, more: 'meadow', color: '#79b85a', trim: '#4c8b46', source: 'builtin' },
  ...COSTUMES,
];

// ---------- pictures ----------
const poly = (x, pts, fill, line, wide = 1) => {
  x.beginPath();
  pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
  x.closePath();
  if (fill) { x.fillStyle = fill; x.fill(); }
  if (line) { x.strokeStyle = line; x.lineWidth = wide; x.lineJoin = 'round'; x.stroke(); }
};
const oval = (x, cx, cy, rx, ry = rx, fill = '#fff', turn = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, turn, 0, TAU); x.fillStyle = fill; x.fill(); };
const shape = (x, d, fill, line, wide = 1) => { const p = new Path2D(d); if (fill) { x.fillStyle = fill; x.fill(p); } if (line) { x.strokeStyle = line; x.lineWidth = wide; x.lineCap = x.lineJoin = 'round'; x.stroke(p); } };
const star = (x, cx, cy, r, fill, points = 5, inner = .5, turn = 0) => poly(x, Array.from({ length: points * 2 }, (_, i) => { const a = turn - Math.PI / 2 + i * Math.PI / points, q = i % 2 ? r * inner : r; return [cx + Math.cos(a) * q, cy + Math.sin(a) * q]; }), fill, fill, r * .22);
const face = (x, cx, cy, s, ink = '#33222c', blush = '#ff9bb0') => { // the family's face: two tall eyes with a glint, a small smile and round cheeks
  for (const k of [-1, 1]) { oval(x, cx + k * s, cy, s * .30, s * .42, ink); oval(x, cx + k * s - s * .09, cy - s * .16, s * .10, s * .12, '#fff'); if (blush) oval(x, cx + k * s * 1.55, cy + s * .55, s * .32, s * .2, blush); }
  x.beginPath(); x.arc(cx, cy + s * .22, s * .38, .25, Math.PI - .25); x.strokeStyle = ink; x.lineWidth = s * .16; x.lineCap = 'round'; x.stroke();
};
/** One clear magnet tile: a deep frame, a lighter pane and a streak of light */
const tile = (x, pts, hue) => {
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length, inside = (k) => pts.map(([a, b]) => [mx + (a - mx) * k, my + (b - my) * k]);
  poly(x, inside(.95), `hsl(${hue} 82% 50%)`, `hsl(${hue} 80% 40%)`, 1.1);
  poly(x, inside(.66), `hsl(${hue} 92% 68%)`);
  x.save(); x.beginPath(); inside(.66).forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.clip(); poly(x, [[mx - 7, my + 9], [mx - 3, my + 9], [mx + 6, my - 9], [mx + 2, my - 9]], 'rgba(255,255,255,.55)'); x.restore();
};
const box = (l, t, w, h = w) => [[l, t], [l + w, t], [l + w, t + h], [l, t + h]], roof = (l, b, w, h) => [[l, b], [l + w, b], [l + w / 2, b - h]];
const jellyfish = (x, cx, cy, r, c, light, glow) => {
  x.lineCap = 'round';
  for (let i = 0; i < 5; i++) { const a = cx + (i - 2) * r * .38; x.beginPath(); x.moveTo(a, cy + r * .1); x.bezierCurveTo(a + r * .35, cy + r * .8, a - r * .35, cy + r * 1.3, a + r * .12 * (i - 2), cy + r * (i % 2 ? 1.7 : 2.15)); x.strokeStyle = i % 2 ? light : c; x.lineWidth = r * .13; x.stroke(); }
  shape(x, `M${cx - r} ${cy + r * .22}C${cx - r} ${cy - r * 1.15} ${cx + r} ${cy - r * 1.15} ${cx + r} ${cy + r * .22}Q${cx + r * .75} ${cy + r * .48} ${cx + r * .5} ${cy + r * .22}Q${cx + r * .25} ${cy + r * .5} ${cx} ${cy + r * .22}Q${cx - r * .25} ${cy + r * .5} ${cx - r * .5} ${cy + r * .22}Q${cx - r * .75} ${cy + r * .48} ${cx - r} ${cy + r * .22}Z`, c);
  oval(x, cx - r * .3, cy - r * .42, r * .3, r * .15, light, -.5);
  if (!glow) face(x, cx, cy - r * .08, r * .32, '#1d2b45', null);
};
const cloud = (x, cx, cy, s, fill) => { for (const [a, b, r] of [[-1.1, .1, .62], [-.35, -.3, .82], [.55, -.12, .7], [1.2, .18, .5]]) oval(x, cx + a * s, cy + b * s, r * s, r * s, fill); x.fillStyle = fill; x.beginPath(); x.roundRect(cx - 1.65 * s, cy, 3.3 * s, .7 * s, .35 * s); x.fill(); };

/** glow: only what shines in the dark, for the second layer over the cloth */
export const ART = {
  bib: bibArt,
  castle(x) {
    tile(x, box(37, 58, 26), 208); tile(x, box(37, 32, 26), 44); tile(x, roof(37, 32, 26, 23), 344);
    for (const [l, a, b, c] of [[13, 276, 152, 22], [65, 152, 22, 276]]) { tile(x, box(l, 62, 22), a); tile(x, box(l, 40, 22), b); tile(x, roof(l, 40, 22, 20), c); }
    shape(x, 'M44 84V74a6 6 0 0 1 12 0V84Z', '#23447c');
    for (const [a, b, c] of [[50, 9, '#ff9d2e'], [24, 20, '#37b6ff'], [76, 20, '#ff5f94']]) { shape(x, `M${a} ${b}V${b - 9}`, null, '#5a4a6e', 1.3); shape(x, `M${a} ${b - 9}L${a + 9} ${b - 6}L${a} ${b - 3}Z`, c); }
    x.fillStyle = '#7dbb5c'; x.beginPath(); x.roundRect(6, 84, 88, 6, 3); x.fill();
    for (const [a, b, r] of [[7, 26, 3], [92, 30, 3.4], [88, 9, 2.4], [12, 9, 2.2]]) star(x, a, b, r, '#ffbe3d');
  },
  jelly(x) {
    for (const [a, b, r] of [[16, 24, 0], [84, 24, 0]]) shape(x, `M${a - 7} ${b + 12}q7 -9 14 0M${a - 7} ${b}q7 -9 14 0`, null, '#fff', 3);
    oval(x, 50, 89, 34, 5, 'rgba(150,40,84,.22)');
    shape(x, 'M22 42C22 27 31 25 50 25S78 27 78 42L83 76C84 87 77 88 50 88S16 87 17 76Z', '#ff5d92');
    shape(x, 'M25 43C25 32 33 30 50 30S75 32 75 43C75 50 66 51 50 51S25 50 25 43Z', '#ff94b8');
    shape(x, 'M22 78q28 8 56 0', null, '#e2427a', 2.4); oval(x, 35, 38, 8, 3.2, '#ffd9e6', -.2); oval(x, 47, 35.5, 2.6, 1.8, '#ffd9e6');
    face(x, 50, 62, 9, '#5b1838', '#ffb6cb');
    star(x, 50, 12, 6, '#ffc53d'); star(x, 33, 16, 3.4, '#6fd0e8'); star(x, 67, 16, 3.4, '#8edc7a');
  },
  rexy(x) {
    for (const [a, b, w, r] of [[31, 21, 9, -.55], [42, 13, 11, -.2], [55, 12, 11, .12], [67, 19, 9, .5]]) { x.save(); x.translate(a, b); x.rotate(r); shape(x, `M${-w * .75} ${w}Q0 ${-w * 1.5} ${w * .75} ${w}Z`, '#f0703f'); x.restore(); }
    shape(x, 'M20 46C18 24 34 17 50 17S82 24 80 46C80 52 90 57 88 70C86 85 70 88 50 88S14 85 12 70C10 57 20 52 20 46Z', '#4c9f68');
    shape(x, 'M18 70C18 60 32 57 50 57S82 60 82 70C82 80 68 83 50 83S18 80 18 70Z', '#8fd08a');
    for (const k of [-1, 1]) { oval(x, 50 + k * 17, 42, 6, 8.2, '#28302c'); oval(x, 48.2 + k * 17, 38.6, 2, 2.6, '#fff'); oval(x, 50 + k * 7, 62, 1.8, 2.3, '#3f7f55'); oval(x, 50 + k * 29, 55, 5.4, 3.6, '#ff9d8a'); }
    shape(x, 'M30 70Q50 82 70 70', null, '#2f6a48', 2.6); for (const a of [39, 61]) shape(x, `M${a - 3} 74.2L${a} 79.5L${a + 3} 74.4Z`, '#fffdf2');
    for (const [a, b, r] of [[30, 28, 2.6], [70, 29, 3], [63, 23, 1.8]]) oval(x, a, b, r, r, '#3c8657');
  },
  tracks(x) { for (const [a, b, r] of [[34, 78, -.3], [62, 58, .2], [36, 36, -.2], [64, 16, .25]]) { x.save(); x.translate(a, b); x.rotate(r); x.scale(.8, .8); shape(x, 'M-7 9C-9 1 -5 -3 0 -3S9 1 7 9Q0 13 -7 9Z M-9 -2L-13 -12L-5 -5Z M-3 -4L0 -17L3 -4Z M9 -2L13 -12L5 -5Z', '#3f8a5a', '#3f8a5a', 3); x.restore(); } },
  whale(x) {
    for (const [a, b, r] of [[14, 20, 2.6], [84, 15, 3.4], [92, 38, 2.2], [29, 9, 2]]) star(x, a, b, r, '#fff2b0');
    shape(x, 'M46 23C46 12 38 12 36 17M46 23C46 10 56 10 57 16', null, '#fff', 3.2); star(x, 34, 20, 3.4, '#ffd257'); star(x, 59, 19, 3.4, '#ffd257');
    shape(x, 'M78 45C86 43 88 34 85 27C92 26 96 31 94 37C100 36 102 43 97 47C92 51 87 53 82 56Z', '#3c6fae');
    shape(x, 'M10 50C10 33 26 25 46 25C66 25 74 38 80 46C84 52 83 60 76 66C68 74 54 77 40 76C20 75 10 65 10 50Z', '#4b86c6');
    shape(x, 'M11 55C22 63 50 66 74 60C74 70 58 77 40 76C22 75 12 66 11 55Z', '#e8f4ff'); for (let i = 0; i < 5; i++) shape(x, `M${22 + i * 10} ${64 + Math.sin(i * .8) * 2}q1 5 ${3 + i} 8`, null, '#b3d3ee', 1.5);
    shape(x, 'M44 58C44 70 54 78 62 74C64 67 58 58 53 56Z', '#3c6fae'); oval(x, 24, 47, 4, 5.4, '#1f2c44'); oval(x, 22.8, 44.8, 1.4, 1.8, '#fff'); shape(x, 'M15 53q5 5 11 3', null, '#1f2c44', 2); oval(x, 31, 54, 3.8, 2.4, '#ff9fb4'); oval(x, 40, 33, 9, 3, 'rgba(255,255,255,.35)', -.15);
    cloud(x, 26, 84, 9, '#fff'); cloud(x, 70, 83, 8, '#fff'); cloud(x, 48, 89, 7, '#f2f9ff');
  },
  clouds(x) { cloud(x, 32, 34, 10, '#fff'); cloud(x, 70, 62, 9, '#fff'); cloud(x, 28, 78, 6, '#eef8ff'); star(x, 66, 26, 6, '#ffd257'); star(x, 82, 40, 3, '#fff2b0'); star(x, 18, 56, 3, '#fff2b0'); star(x, 48, 90, 3.4, '#ffd257'); },
  tiles(x) { x.save(); x.translate(34, 30); x.rotate(-.25); tile(x, box(-17, -17, 34), 152); x.restore(); x.save(); x.translate(64, 70); x.rotate(.2); tile(x, roof(-22, 17, 44, 38), 28); x.restore(); star(x, 74, 26, 6, '#ffbe3d'); star(x, 22, 70, 4.5, '#ff8fb0'); },
  tiles2(x) { x.save(); x.translate(64, 30); x.rotate(.22); tile(x, roof(-22, 17, 44, 38), 276); x.restore(); x.save(); x.translate(36, 70); x.rotate(-.18); tile(x, box(-17, -17, 34), 344); x.restore(); star(x, 26, 28, 6, '#ffbe3d'); star(x, 78, 72, 4.5, '#5fc6e8'); },
  tower(x) { tile(x, box(38, 66, 26), 152); tile(x, box(36, 40, 26), 28); tile(x, box(39, 14, 26), 208); tile(x, [[64, 92], [90, 92], [64, 66]], 344); tile(x, [[38, 92], [12, 92], [38, 66]], 276); star(x, 52, 5, 5, '#ffbe3d'); star(x, 82, 34, 4, '#ff8fb0'); star(x, 20, 38, 4, '#5fc6e8'); },
  leaf(x) { for (const [a, b, r, k, c] of [[46, 58, -.7, 1.25, '#4c9f68'], [58, 40, .55, 1, '#3f8a5a'], [30, 34, -.2, .8, '#6cb56d']]) { x.save(); x.translate(a, b); x.rotate(r); x.scale(k, k); shape(x, 'M0 26C-16 14 -14 -10 0 -26C14 -10 16 14 0 26Z', c); shape(x, 'M0 30V-16M0 14L-7 6M0 14L7 6M0 2L-6 -5M0 2L6 -5', null, '#dff0b8', 1.8); x.restore(); } },
  leaf2(x) { x.save(); x.translate(100, 0); x.scale(-1, 1); ART.leaf(x); x.restore(); },
  stars(x) { for (const [a, b, r, k] of [[30, 30, 9, '#ffd86b'], [68, 58, 12, '#fff0b0'], [28, 76, 5, '#8dffc4'], [72, 22, 5, '#ff9fc4'], [50, 44, 3, '#fff']]) star(x, a, b, r, k, 4, .34); },
  planet(x, glow) {
    if (!glow) { oval(x, 50, 50, 25, 25, '#ff9a6b'); x.save(); x.beginPath(); x.arc(50, 50, 25, 0, TAU); x.clip(); shape(x, 'M20 38Q50 50 80 36M20 56Q50 68 80 54', null, '#ffc48a', 7); oval(x, 62, 62, 26, 26, 'rgba(120,40,90,.18)'); x.restore(); face(x, 50, 49, 8); }
    shape(x, 'M27 58C6 70 4 80 22 76C44 72 82 50 92 34C98 24 88 22 74 31', null, '#8dffc4', 5); for (const [a, b, r] of [[16, 26, 5], [84, 74, 6], [70, 90, 3]]) star(x, a, b, r, '#ffd86b', 4, .34);
  },
  weeds(x, glow) { if (!glow) { for (const [a, h, c] of [[24, 62, '#2f8f7d'], [38, 44, '#3fae8f'], [78, 70, '#2f8f7d'], [66, 38, '#3fae8f']]) shape(x, `M${a} 97C${a - 12} ${97 - h * .35} ${a + 12} ${97 - h * .7} ${a} ${97 - h}`, null, c, 8); shape(x, 'M52 97c-1-14-12-14-12-26m12 26c0-16 2-22 0-34m0 34c1-16 12-14 12-28', null, '#ff7d7d', 6); } for (const [a, b, r] of [[50, 24, 6], [60, 40, 3.5], [40, 44, 3]]) { x.beginPath(); x.arc(a, b, r, 0, TAU); x.strokeStyle = '#a6f4f0'; x.lineWidth = 2; x.stroke(); } },
  ufo(x, glow) {
    const g = x.createLinearGradient(0, 48, 0, 96); g.addColorStop(0, 'rgba(190,255,214,.95)'); g.addColorStop(1, 'rgba(150,255,205,.12)'); poly(x, [[37, 50], [63, 50], [80, 95], [20, 95]], g);
    for (const [a, b, r] of [[12, 14, 3], [88, 20, 3.6], [80, 6, 2], [22, 34, 2], [94, 52, 2.2], [7, 58, 2.6]]) star(x, a, b, r, glow ? '#fff6c8' : '#ffd86b', 4, .34);
    if (!glow) { // what it lifts: one magnet
      x.save(); x.translate(50, 77); x.rotate(-.3); shape(x, 'M-11 -10H-4V2A4 4 0 0 0 4 2V-10H11V2A11 11 0 0 1 -11 2Z', '#ee3f52'); shape(x, 'M-11 -10H-4V-4H-11Z M4 -10H11V-4H4Z', '#fff4e4'); x.restore();
      shape(x, 'M32 34C32 12 68 12 68 34Z', '#aeeeff'); oval(x, 50, 31, 9.5, 11, '#74d86a'); for (const k of [-1, 1]) { oval(x, 50 + k * 4, 29, 2.3, 3.3, '#223126'); oval(x, 49.4 + k * 4, 27.8, .8, 1, '#fff'); } shape(x, 'M47 35q3 2.6 6 0', null, '#223126', 1.3);
      shape(x, 'M36 30C37 20 42 17 47 16', null, 'rgba(255,255,255,.85)', 2.4); oval(x, 50, 43, 37, 11.5, '#c8bdf0'); oval(x, 50, 39.5, 32, 7, '#e9e2ff'); shape(x, 'M32 37.5Q50 43 68 37.5L68 34H32Z', '#aeeeff');
    }
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 14; oval(x, 50 + a, 47.6 - Math.abs(i - 2) * 1.5, 3.4, 3, ['#ff7fae', '#ffd257', '#8dffc4', '#ffd257', '#ff7fae'][i]); }
  },
  tummy(x) { const g = x.createLinearGradient(0, 10, 0, 92); g.addColorStop(0, '#f8ecbd'); g.addColorStop(1, '#eed892'); oval(x, 50, 52, 33, 41, g); x.save(); x.beginPath(); x.ellipse(50, 52, 33, 41, 0, 0, TAU); x.clip(); for (let i = 0; i < 5; i++) shape(x, `M10 ${24 + i * 14}Q50 ${32 + i * 14} 90 ${24 + i * 14}`, null, '#d6b96a', 1.9); x.restore(); },
  deep(x, glow) {
    if (!glow) { for (const [a, h, c] of [[8, 30, '#2f8f7d'], [15, 20, '#3fae8f'], [90, 34, '#2f8f7d'], [83, 22, '#3fae8f']]) shape(x, `M${a} 97C${a - 6} ${97 - h * .4} ${a + 6} ${97 - h * .7} ${a} ${97 - h}`, null, c, 4.6); shape(x, 'M0 100Q25 91 50 96T100 94V100Z', '#e6c98d'); shape(x, 'M70 95c-1-8-7-8-7-14m7 14c0-9 1-12 0-19m0 19c1-9 7-8 7-15', null, '#ff7d7d', 3.6); }
    jellyfish(x, 34, 30, 17, '#ff8fc6', '#ffd3ec', glow); jellyfish(x, 70, 42, 12, '#7fe8ff', '#dcfbff', glow); jellyfish(x, 53, 72, 8, '#c4a2ff', '#efe2ff', glow);
    for (const [a, b, r] of [[12, 22, 2.6], [17, 12, 1.7], [88, 16, 2.6], [83, 8, 1.6], [90, 66, 2], [22, 70, 2], [52, 10, 1.6]]) { x.beginPath(); x.arc(a, b, r, 0, TAU); x.strokeStyle = '#a6f4f0'; x.lineWidth = 1.1; x.stroke(); }
  },
  deep2(x, glow) {
    if (!glow) { shape(x, 'M20 50C26 32 54 28 70 46L86 34C84 44 84 56 86 66L70 54C54 72 26 68 20 50Z', '#ff9a4d'); shape(x, 'M44 37C42 46 42 54 44 63M57 37C56 46 56 54 57 63', null, '#fff3df', 4.6); oval(x, 31, 47, 3, 4, '#1d2b45'); oval(x, 30, 45.6, 1, 1.3, '#fff'); shape(x, 'M24 54q4 4 8 2', null, '#a8481f', 1.8); }
    for (const [a, b, r] of [[14, 34, 3.4], [10, 22, 2.2], [17, 12, 1.6], [84, 80, 2.6], [90, 90, 1.7], [58, 84, 2.2], [40, 14, 2]]) { x.beginPath(); x.arc(a, b, r, 0, TAU); x.strokeStyle = '#a6f4f0'; x.lineWidth = 1.3; x.stroke(); }
    for (const [a, b] of [[28, 84], [72, 16], [50, 92], [92, 50]]) star(x, a, b, 3, '#dcfbff', 4, .3);
  },
};

// ---------- what is more than cloth ----------
const HOUR = (i, salt = 0) => { const s = Math.sin(i * 127.1 + salt * 311.7 + 17.3) * 43758.5453; return s - Math.floor(s); };
/** A soft leaf-like shape of cloth: a spine of the dinosaur, an ear, a petal. Its foot stands on the origin and it points up. */
export const spine = (w, h, d) => { const g = sphereGeo(1, 22, 16), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = (p.getY(i) + 1) / 2, k = (1 - v ** 1.7) ** .62 * .5 + .5 * Math.sqrt(Math.max(0, 1 - p.getY(i) ** 2)); const a = Math.atan2(p.getX(i), p.getZ(i)); const e = p.getY(i) > .995 || p.getY(i) < -.995 ? 0 : 1; p.setXYZ(i, Math.sin(a) * w * k * e * (1 - .55 * v), v * h - .06 * h, Math.cos(a) * d * k * e * (1 - .5 * v)); } g.computeVertexNormals(); return g; };
/** A wing: a thin bowed pane. out = how long, tall = how wide; it grows along +x from the origin. */
const wing = (out, tall, bow = .08, n = 26) => { const pts = [], index = [], uv = [], rows = steps(n, 12), cols = 10; for (let i = 0; i <= rows; i++) { const u = i / rows, w = Math.sin(Math.PI * Math.min(1, u * .86 + .10)) ** .62 * tall * (u > .97 ? .55 : 1); for (let j = 0; j <= cols; j++) { const v = j / cols - .5; pts.push(u * out, v * w + tall * .28 * u, -bow * (Math.sin(Math.PI * u) + 4 * v * v * .4)); uv.push(u, j / cols); if (i && j) { const a = (i - 1) * (cols + 1) + j - 1, b = a + cols + 1; index.push(a, b, a + 1, b, b + 1, a + 1); } } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); return g; };
export const picture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.owned = true; t.anisotropy = 4; return t; };
/** Five petals round a middle, facing +z. The colour is in its points. */
export const blossom = (r, petal, heart, petals = 5) => {
  const list = [];
  for (let i = 0; i < petals; i++) { const g = sphereGeo(1, 14, 10).scale(r * .40, r * .56, r * .13), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) + .28 * r * (p.getY(k) / r + .4) ** 2); g.computeVertexNormals(); list.push(tinted(g.translate(0, r * .60, 0).rotateZ(i * TAU / petals), new THREE.Color(petal).multiplyScalar(i % 2 ? 1 : .94))); }
  list.push(tinted(sphereGeo(r * .30, 14, 10).scale(1, 1, .6).translate(0, 0, r * .10), heart));
  return joined(list);
};
/** A butterfly: two wings that a move turns about its body. It flies along +z. */
export const butterfly = (c, size, light, dark) => {
  const g = new THREE.Group(), map = picture(128, 128, (x) => { x.clearRect(0, 0, 128, 128); shape(x, 'M4 66C20 8 96 -4 120 26C130 52 88 66 66 66C96 70 108 96 88 116C60 130 22 104 4 66Z', dark); shape(x, 'M18 62C32 24 88 12 108 32C114 48 80 58 56 60Z M30 72C56 74 88 82 80 102C62 114 38 96 30 72Z', light); oval(x, 92, 34, 7, 6, '#fff'); oval(x, 70, 98, 5, 5, '#fff'); });
  const pane = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: .4, side: THREE.DoubleSide, roughness: .7, emissive: light, emissiveIntensity: .12 });
  const wings = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2).translate(size * .5, 0, 0), pane), pv = new THREE.Group(); pv.scale.x = s; pv.add(m); const h = new THREE.Group(); h.add(pv); g.add(h); return [h, s]; });
  g.add(new THREE.Mesh(capsuleGeo(size * .055, size * .5, 4, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3a2a30', roughness: .8 })));
  g.userData.flap = (t) => { const a = .25 + .95 * Math.abs(Math.sin(t)); for (const [h, s] of wings) h.rotation.z = s * a; };
  return g;
};

/** The hood of a costume lies on the back like a soft bag, with an eye on each side. Gives back the height of its middle. */
export function bag(c, { at, frame, add, felt, top, low }, { skin, rim, eye = .066, tall = 1, spread = .46, blush = '#ff9d8a' }) {
  const y0 = top(Math.PI), R = c.radiusAt(y0 - .06), wide = R * .66, hy = y0 - .06, hood = sphereGeo(1, 56, 36), p = hood.attributes.position, puff = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < p.count; i++) { const x = puff(p.getX(i), .78), y = puff(p.getY(i), .86), z = puff(p.getZ(i), .8), phi = Math.PI - x * wide / R, h = hy + y * (y < 0 ? .145 * tall : .15) + .035 * x * x, q = at(clamp(h, low, 9), phi, .055 + .085 * tall * z + .02 * z * (1 - y)); p.setXYZ(i, q.x, h, q.z); }
  hood.computeVertexNormals(); add(hood, skin);
  const edge = new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => { const u = i / 8 - 1; return at(hy + .125 + .045 * u * u, Math.PI + u * 1.02 * wide / R, .115 - .125 * u * u); })); add(tubeGeo(edge, 60, .030, 10), rim);
  // the family's face: tall dark eyes with a glint, round cheeks and a small smile
  const far = .138 + .07 * (tall - 1), ink = [], light = [], pink = [];
  for (const s of [-1, 1]) {
    const m = frame(hy + .005, Math.PI + s * spread * wide / R, far); ink.push(sphereGeo(1, 24, 16).scale(eye * .74, eye, eye * .46).applyMatrix4(m));
    light.push(sphereGeo(eye * .24, 12, 8).scale(1, 1.15, .5).translate(-eye * .20, eye * .40, eye * .40).applyMatrix4(m), sphereGeo(eye * .11, 10, 6).translate(eye * .24, -eye * .30, eye * .40).applyMatrix4(m));
    pink.push(sphereGeo(eye * .52, 16, 8).scale(1.25, .85, .22).applyMatrix4(frame(hy - .075, Math.PI + s * (spread + .26) * wide / R, far - .012)));
  }
  add(joined(ink), new THREE.MeshPhysicalMaterial({ color: '#2b1d24', roughness: .22, clearcoat: .9 })); add(joined(light), new THREE.MeshBasicMaterial({ color: '#ffffff' }), false); add(joined(pink), felt(blush), false);
  add(tubeGeo(new THREE.CatmullRomCurve3([-1, -.5, 0, .5, 1].map((u) => at(hy - .052 - .020 * (1 - u * u), Math.PI + u * .056 / R, far + .012))), 18, .0085, 8), new THREE.MeshStandardMaterial({ color: '#2b1d24', roughness: .5 }));
  return hy;
}
/** The belly of a dinosaur or a dragon: broad plates, each lying over the next one */
export function belly(c, { on, top, low, add, sweep, withRim }, [light, dark], n = 5) {
  const y0 = low + .035, y1 = top(0) - .030, R = c.radiusAt((y0 + y1) / 2), a = new THREE.Color(light), b = new THREE.Color(dark), list = [];
  for (let i = 0; i < n; i++) {
    const h = (y1 - y0) / n, mid = y0 + (i + .5) * h;
    list.push(tinted(sweep((u, v, out) => { const x = u * 2 - 1, flat = clamp(mid + (v - .5) * h * 1.30, y0 - .015, y1), k = clamp((flat - y0) / (y1 - y0) * 2 - 1, -1, 1), y = flat - .026 * (1 - x * x) * (1 - k * k), w = .345 * Math.max(.002, 1 - Math.abs(k) ** 2.2) ** .5; return on(y, x * w / R, .004 + (.012 + .026 * (1 - v)) * Math.sqrt(Math.max(0, 1 - Math.abs(x) ** 6)) * Math.min(1, v * 9 + .02, (1 - v) * 9 + .02), out); }, 44, 12), a.clone().lerp(b, 1 - i / (n - 1))));
  }
  return add(joined(list), withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .8, bumpScale: .15, side: THREE.DoubleSide }), .4));
}
/** Clear wings on the back that hum when one runs. list: which pair, how far out, how tall, how much they rise; hide = they are seen only then. */
export function flutter(c, { at, live }, list, { y: wy, hide = false }) {
  const veins = picture(256, 128, (x, w, h) => { x.fillStyle = 'rgba(214,240,255,.50)'; x.fillRect(0, 0, w, h); const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(255,255,255,.15)'); g.addColorStop(1, 'rgba(255,255,255,.55)'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(96,142,190,.75)'; x.lineWidth = 3; for (const [a, b] of [[20, 14], [44, 40], [64, 66], [86, 92], [108, 116]]) { x.beginPath(); x.moveTo(0, 64); x.bezierCurveTo(70, a, 150, b, 256, b); x.stroke(); } for (const a of [90, 150, 205]) { x.beginPath(); x.moveTo(a, 8); x.quadraticCurveTo(a + 18, 64, a, 120); x.stroke(); } });
  const pane = new THREE.MeshPhysicalMaterial({ map: veins, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: .18, clearcoat: .8 }), edge = new THREE.MeshPhysicalMaterial({ color: '#8fb6d8', roughness: .35, clearcoat: .6 });
  for (const s of [-1, 1]) for (const [k, out, tall, rise] of list) {
    const base = new THREE.Matrix4().makeBasis(new V3(s, 0, 0), new V3(0, 1, 0), new V3(0, 0, 1)).setPosition(at(wy - k * .10, Math.PI - s * .16, .03)), g = wing(out, tall), rows = steps(26, 12), P = g.attributes.position, rim = []; for (let i = 0; i <= rows; i++) rim.push(new V3().fromBufferAttribute(P, i * 11)); for (let i = rows; i >= 0; i--) rim.push(new V3().fromBufferAttribute(P, i * 11 + 10));
    const pv = live(new THREE.Matrix4(), g, pane, null, false); base.decompose(pv.position, new THREE.Quaternion(), new V3()); pv.scale.x = s; pv.add(new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(rim), 70, .008, 6), edge));
    pv.children.forEach((m, i) => { m.renderOrder = i ? 0 : 3; m.castShadow = !!i; });
    const rest = new THREE.Quaternion(), e = new THREE.Euler(); pv.userData.sway = { at: pv.position.clone(), move: (o, t, f) => { const go = clamp(f.cape * 2.4 + Math.max(0, -f.back) * 6, 0, 1), beat = Math.sin(t * lerp(3.2, 34, go) + k * .7) * lerp(.10, .34, go); e.set(0, s * (.62 - .22 * go + beat), s * rise); o.quaternion.copy(rest.setFromEuler(e)); if (hide) { o.visible = go > .05; o.scale.set(s * go, go, go); } } };
  }
}

/**
 * The parts that stand out from a shirt. on(y, phi, off, out) is a place on its cloth, off = how far above it;
 * top(phi) is the height of its neck there, low the height of its hem.
 */
export function dressMore(c, kit, item, color, { on, top, low }) {
  const { withRim, sweep } = kit, { H } = c.shape, back = !ON_BACK.includes(c.opts.neck) && !c.opts.wings;
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; m.userData.noShadow = !shadow; c.acc.add(m); return m; };
  const at = (y, phi, off = 0) => on(y, phi, off, new V3());
  /** Stands on the cloth there: z looks away from the body, y up along it */
  const frame = (y, phi, off = 0) => { const p = at(y, phi, off), across = at(y, phi + .02, off).sub(at(y, phi - .02, off)).normalize(), up = at(y + .015, phi, off).sub(at(y - .015, phi, off)).normalize(), z = across.clone().cross(up).normalize(); up.copy(z).cross(across); return new THREE.Matrix4().makeBasis(across, up, z).setPosition(p); };
  /** A part of its own that moves */
  const live = (m, geo, mat, move, shadow = true) => { const g = new THREE.Group(); m.decompose(g.position, g.quaternion, g.scale); const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = shadow; mesh.receiveShadow = shadow; g.add(mesh); g.userData.sway = { move, rest: g.quaternion.clone(), at: g.position.clone(), y: g.position.y, turn: g.quaternion.clone() }; c.loose.add(g); return g; };
  const felt = (k, more = {}) => withRim(c.clothMaterial(null, k, { roughness: .95, bumpScale: .3, ...more }), .5);
  const metal = (k = '#d9a441', r = .28) => new THREE.MeshPhysicalMaterial({ color: k, metalness: .85, roughness: r, clearcoat: .3 });
  /** What shines in the dark: `shine` = how strong by day, the rest comes with the night */
  const lamp = (mat, k = 1, day = .1) => { c.glows.push({ m: mat, k, day }); return mat; };

  const T = { on, top, low, H, back, add, at, frame, live, felt, metal, lamp, withRim, sweep };
  costume[item.more]?.(c, color, T);

  if (item.more === 'dino') {
    const orange = felt('#f08a4a'), green = felt(color, { bumpScale: .4 }), y0 = top(Math.PI); belly(c, T, ['#fbeebc', '#ecd285']);
    if (back) {
      bag(c, T, { skin: green, rim: felt(new THREE.Color(color).offsetHSL(0, 0, -.06))  }); // the hood, with an eye on each side and the first spines on it
      const n = 6; for (let i = 0; i < n; i++) { const k = i / (n - 1), y = i < 2 ? y0 + .05 - .115 * i : lerp(y0 - .215, low + .13, (i - 2) / (n - 3)), big = [.27, .27, .27, .25, .22, .18][i], m = frame(y, Math.PI, i < 2 ? .125 - .01 * i : .012); m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 - .60)); live(m, spine(.125 * big / .25, big, .078), orange, (g, t, f) => { g.quaternion.copy(g.userData.sway.rest); g.rotateZ(f.side * 2.2 + .05 * Math.sin(t * 2 - i * .8)).rotateX(-f.back * 1.6 + .03 * Math.sin(t * 9 - i) * Math.min(1, f.cape * 3)); }); }
      // and a short plump tail that wags
      const tail = spine(.18, .50, .17), q = tail.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, q.getZ(i) - 1.5 * q.getY(i) ** 2); tail.computeVertexNormals(); const m = frame(low + .06, Math.PI, -.05).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 + .12)); live(m, tail, green, (g, t, f) => { g.quaternion.copy(g.userData.sway.rest); g.rotateZ(f.side * 3 + (.12 + .28 * Math.min(1, f.cape * 2)) * Math.sin(t * (2.2 + 5 * Math.min(1, f.cape * 2)))); });
    }
    // two strings at the neck, with a wooden bead at the end of each
    for (const s of [-1, 1]) { const y = top(s * .2), path = new THREE.CatmullRomCurve3([at(y, s * .24, .045), at(y - .06, s * .27, .055), at(y - .13 - .015 * s, s * .25, .035)]); add(tubeGeo(path, 16, .014, 8), felt('#fff3dc')); add(sphereGeo(.030, 16, 12).translate(...path.getPoint(1).toArray()), new THREE.MeshPhysicalMaterial({ color: '#f08a4a', roughness: .4, clearcoat: .4 })); }
  }

  if (item.more === 'bee') {
    const wool = withRim(c.clothMaterial(null, '#fff3d8', { vertexColors: true, roughness: 1, bumpScale: .12, sheen: .55 }), .4);
    if (!['scarf', 'bandana', 'garland'].includes(c.opts.neck)) add(fluffRoll((a, k, out) => { const phi = a, q = k * TAU; on(top(phi) + .055 + .05 * Math.sin(q), phi, .035 + .05 * Math.cos(q), out); }, sweep((u, v, out) => { const phi = u * TAU, q = -v * TAU; on(top(phi) + .055 + .05 * Math.sin(q), phi, .035 + .05 * Math.cos(q), out); }, 72, 12, true), 1500, .032, .0145), wool);
    { const m = frame(low + .10, Math.PI, -.01).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 - .10)); live(m, joined([tinted(spine(.055, .17, .055), '#3a2a30'), tinted(torusGeo(.052, .016, 8, 22).rotateX(Math.PI / 2).translate(0, .012, 0), '#f7c12f')]), withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .45, clearcoat: .4 }), .4), (g, t, f) => { g.quaternion.copy(g.userData.sway.rest); g.rotateZ(f.side * 2 + .06 * Math.sin(t * 3)); }); }
    if (back) {
      flutter(c, T, [[0, .64, .37, .46], [1, .44, .27, -.20]], { y: lerp(low, top(Math.PI), .66) });
    }
  }

  if (item.more === 'vest') {
    const khaki = '#a8804c', cloth = felt(khaki, { bumpMap: kit.textileMap('twill'), bumpScale: .4, sheen: .3 }), hem = felt('#7f5b34', { bumpMap: kit.textileMap('twill'), bumpScale: .3 }), brass = metal('#d9a441');
    const open = (v) => .30 + .16 * v * v, yy = (phi, v) => lerp(low + .035, top(phi) - .012 - .05 * Math.max(0, Math.cos(phi)) ** 3, v), body = (u, v, out, off = 0) => { const a = open(v), phi = lerp(a, TAU - a, u), q = phi > Math.PI ? phi - TAU : phi, e = Math.min(1, Math.min(v, 1 - v) * 14, Math.min(u, 1 - u) * 40); return on(yy(q, v), q, .012 + .020 * Math.sqrt(e) + off, out); };
    add(sweep((u, v, out) => body(u, v, out), 132, 26), cloth);
    const line = (f, n = 40) => new THREE.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, i) => f(i / n))), P = (u, v, off = .006) => body(u, v, new V3(), off);
    for (const f of [(k) => P(0.004, k), (k) => P(.996, k), (k) => P(lerp(.004, .996, k), .012), (k) => P(lerp(.004, .996, k), .988)]) add(tubeGeo(line(f, 60), 90, .013, 8), hem);
    const pocket = (y, phi, w, h, flap) => { const m = frame(y, phi, .034), s = new THREE.Shape(); s.moveTo(-w, h); s.lineTo(w, h); s.lineTo(w, -h * .7); s.quadraticCurveTo(w, -h, w * .7, -h); s.lineTo(-w * .7, -h); s.quadraticCurveTo(-w, -h, -w, -h * .7); s.closePath(); const G = (q, d) => new THREE.ExtrudeGeometry(q, { depth: d, bevelEnabled: true, bevelSize: .010, bevelThickness: .012, bevelSegments: 3, curveSegments: 6 }); add(G(s, .02).applyMatrix4(m), cloth); if (!flap) return m; const f = new THREE.Shape(); f.moveTo(-w * 1.05, h * 1.1); f.lineTo(w * 1.05, h * 1.1); f.lineTo(w * 1.05, h * .5); f.lineTo(0, h * .12); f.lineTo(-w * 1.05, h * .5); f.closePath(); add(G(f, .012).translate(0, 0, .034).applyMatrix4(m), hem); add(sphereGeo(.020, 14, 10).scale(1, 1, .6).translate(0, h * .44, .062).applyMatrix4(m), brass); return m; };
    const mid = lerp(low, top(0), .30), R = c.radiusAt(mid);
    pocket(mid, .56 / R * .92, .085, .075, true); pocket(mid, -.56 / R * .92, .085, .075, true);
    // a compass on the chest: its needle keeps pointing north while the wearer turns
    const cy = lerp(low, top(.7), .70), cm = frame(cy, .50 / R, .040); add(new THREE.CylinderGeometry(.084, .090, .034, 36).rotateX(Math.PI / 2).applyMatrix4(cm), brass); add(torusGeo(.082, .011, 8, 40).translate(0, 0, .018).applyMatrix4(cm), brass); add(torusGeo(.020, .007, 8, 18).translate(0, .106, 0).applyMatrix4(cm), brass);
    const dial = picture(128, 128, (x) => { x.fillStyle = '#fff9e8'; x.fillRect(0, 0, 128, 128); x.strokeStyle = '#6a5140'; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = i % 4 ? 50 : 42; x.lineWidth = i % 4 ? 2 : 5; x.beginPath(); x.moveTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); x.lineTo(64 + Math.cos(a) * 57, 64 + Math.sin(a) * 57); x.stroke(); } star(x, 64, 64, 26, '#e8d3a0', 4, .3); }); const plate = add(new THREE.CircleGeometry(.074, 32).translate(0, 0, .0185).applyMatrix4(cm), new THREE.MeshStandardMaterial({ map: dial, roughness: .5 }), false); plate.receiveShadow = true;
    const hand = joined([tinted(new THREE.ConeGeometry(.013, .056, 4).scale(1, 1, .4).translate(0, .028, 0), '#e23d3d'), tinted(new THREE.ConeGeometry(.013, .056, 4).scale(1, 1, .4).rotateZ(Math.PI).translate(0, -.028, 0), '#3d4a63'), tinted(sphereGeo(.010, 10, 8), '#d9a441')]);
    live(cm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, .027)), hand, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4 }), (g, t, f) => { g.quaternion.copy(g.userData.sway.rest); g.rotateZ((c.north ?? .5) + .10 * Math.sin(t * 3.1) + f.side * 3); });
    if (back) { // a rolled blanket held by two leather belts, a pocket with a map in it, and a rope with its end tucked in
      const by = lerp(low, top(Math.PI), .74), bm = frame(by, Math.PI, .085), Rb = c.radiusAt(by), len = .40, arc = (x, y, z) => new V3(x, y, z - x * x * .42 / Rb), roll = [], ends = [];
      const mat = new THREE.CatmullRomCurve3(Array.from({ length: 11 }, (_, i) => arc((i / 5 - 1) * len, 0, 0))); roll.push(tinted(tubeGeo(mat, 40, .078, 20), '#7fa35c'));
      for (const s of [-1, 1]) { const tip = arc(s * len, 0, 0), m = new THREE.Matrix4().makeRotationY(s * (Math.PI / 2 + .84 * len / Rb * .9)).setPosition(tip), swirl = Array.from({ length: 40 }, (_, i) => { const a = i / 39 * TAU * 2.4, r = lerp(.066, .010, i / 39); return new V3(Math.cos(a) * r, Math.sin(a) * r, .004); }); ends.push(tinted(sphereGeo(.077, 22, 10).scale(1, 1, .16).applyMatrix4(m), '#c9d79b'), tinted(tubeGeo(new THREE.CatmullRomCurve3(swirl), 70, .0075, 6).translate(0, 0, .010).applyMatrix4(m), '#5e8142')); }
      add(joined([...roll, ...ends]).applyMatrix4(bm), withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .95, bumpScale: .3 }), .4));
      for (const s of [-1, 1]) { const x = s * .20, q = arc(x, 0, 0); add(torusGeo(.083, .013, 8, 30).scale(1, 1, 2.1).rotateY(Math.PI / 2).translate(q.x, q.y, q.z).applyMatrix4(bm), hem); add(joined([torusGeo(.024, .0065, 8, 4).rotateZ(Math.PI / 4).translate(x, .012, q.z + .092), capsuleGeo(.0045, .034, 4, 8).translate(x, .012, q.z + .098)]).applyMatrix4(bm), brass); }
      const py = lerp(low, top(Math.PI), .27), pm = pocket(py, Math.PI - .16, .135, .092, false), chart = picture(256, 160, (x, w, h) => { x.fillStyle = '#f4e4b8'; x.fillRect(0, 0, w, h); x.fillStyle = '#a9cf86'; x.beginPath(); x.ellipse(74, 70, 52, 34, .3, 0, TAU); x.fill(); x.fillStyle = '#86c5dc'; x.beginPath(); x.ellipse(190, 60, 44, 30, -.2, 0, TAU); x.fill(); x.setLineDash([12, 10]); x.strokeStyle = '#c4573b'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(24, 104); x.bezierCurveTo(80, 20, 130, 120, 206, 44); x.stroke(); x.setLineDash([]); x.beginPath(); x.moveTo(196, 34); x.lineTo(218, 56); x.moveTo(218, 34); x.lineTo(196, 56); x.stroke(); });
      const paper = new THREE.PlaneGeometry(.216, .125, 12, 1), pp = paper.attributes.position; for (let i = 0; i < pp.count; i++) pp.setZ(i, .030 + .004 * Math.sin(pp.getX(i) * 40)); paper.computeVertexNormals(); add(paper.rotateZ(.10).translate(0, .152, 0).applyMatrix4(pm), new THREE.MeshStandardMaterial({ map: chart, roughness: .85, side: THREE.DoubleSide }));
      const rm = frame(lerp(low, top(Math.PI), .30), Math.PI + .46, .040), rope = [0, 1, 2].map((i) => tinted(torusGeo(.074 + .013 * (i % 2), .0155, 8, 34).rotateX(.10 * (i - 1)).translate(0, 0, .018 * i), ['#e2c98f', '#f0dcab', '#e2c98f'][i])); rope.push(tinted(tubeGeo(new THREE.CatmullRomCurve3([[-.052, .060, .055], [-.066, .072, .040], [-.078, .070, 0], [-.066, .050, -.02]].map((q) => new V3(...q))), 20, .0145, 8), '#f0dcab'), tinted(tubeGeo(new THREE.CatmullRomCurve3([[.060, -.030, .040], [.070, -.075, .046], [.066, -.125, .036], [.074, -.155, .034]].map((q) => new V3(...q))), 20, .0135, 8), '#f0dcab'), tinted(torusGeo(.0165, .007, 6, 16).rotateX(Math.PI / 2).translate(.070, -.135, .035), '#d9694a')); add(joined(rope).applyMatrix4(rm), withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .9, sheen: .4 }), .4));
    }
  }

  if (item.more === 'deep') { // bubbles rise from the sea on the shirt, and at night the jellyfish shine
    const skin = new THREE.MeshPhysicalMaterial({ color: '#c9fbff', transparent: true, opacity: .55, roughness: .05, clearcoat: 1, depthWrite: false }), pearl = lamp(new THREE.MeshStandardMaterial({ color: '#d8fff8', emissive: '#5fe8df', roughness: .3 }), 1.4, .15);
    for (let i = 0; i < 9; i++) { const phi = i * 2.4 + .3, r = .020 + .018 * HOUR(i, 2), k0 = HOUR(i, 5), g = live(frame(lerp(low, top(phi), .5), phi, .05), sphereGeo(r, 14, 10), i % 3 ? skin : pearl, (o, t) => { const k = (t * (.10 + .05 * HOUR(i, 3)) + k0) % 1, y = lerp(low + .05, top(phi > Math.PI ? phi - TAU : phi) + .12, k); on(Math.min(y, top(phi)), phi + .07 * Math.sin(t * 1.7 + i), .045 + .02 * Math.sin(t * 2 + i), o.position); o.position.y = y; o.scale.setScalar(Math.max(.01, Math.sin(Math.PI * k) ** .5)); }, false); void g; }
  }

  if (item.more === 'night') { // a night of its own: the moon walks round the sweater, houses lie asleep at the hem, and now and then a star falls
    const shell = (map, extra) => new THREE.Mesh(sweep((u, v, out) => { const phi = u * TAU - Math.PI / 2, q = phi > Math.PI ? phi - TAU : phi; return on(lerp(low + .10, top(q) - .015, v), q, .010, out); }, 120, 30), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, ...extra }));
    // drawn in one measure across and up, S to a body unit, then stretched to the cloth's own height
    const W = 2048, Hh = 512, S = W / (TAU * c.radiusAt(lerp(low, top(0), .5))), tall = Math.max(120, S * (lerp(top(0), top(Math.PI), .35) - low - .115)), even = (x) => { x.clearRect(0, 0, W, Hh); x.scale(1, Hh / tall); };
    const homes = Array.from({ length: 13 }, (_, i) => [(i + .3 + .4 * HOUR(i, 1)) / 13 * W, tall - 26 + 6 * HOUR(i, 2), i % 2 === 0]);
    const hills = picture(W, Hh, (x) => {
      even(x); const ridge = (y, a, n, k, s) => { x.beginPath(); x.moveTo(0, tall); for (let i = 0; i <= 128; i++) x.lineTo(i / 128 * W, y - a * (Math.sin(i / 128 * TAU * n + s) + .5 * Math.sin(i / 128 * TAU * (n * 2 + 1) + s * 2))); x.lineTo(W, tall); x.fillStyle = k; x.fill(); };
      ridge(tall - 58, 13, 3, '#3d56a6', 1); ridge(tall - 40, 9, 5, '#2f7d8c', 2); ridge(tall - 22, 5, 4, '#46a07c', .4);
      homes.forEach(([a, y, home], i) => { if (home) { x.fillStyle = ['#ee7d60', '#f2b955', '#cf8bdc', '#67bfe4'][(i / 2) % 4]; x.fillRect(a - 24, y - 34, 48, 40); poly(x, [[a - 32, y - 33], [a + 32, y - 33], [a, y - 62]], '#fff0d8', '#fff0d8', 3); x.fillStyle = '#ffe08a'; x.fillRect(a - 16, y - 24, 12, 14); x.fillRect(a + 4, y - 24, 12, 14); } else for (let k = 0; k < 3; k++) poly(x, [[a - 24 + k * 4, y + 6 - k * 17], [a + 24 - k * 4, y + 6 - k * 17], [a, y - 28 - k * 17]], ['#1f6a5e', '#2b8068', '#3a9a75'][k]); });
    }), lights = picture(W, Hh, (x) => { even(x); for (let i = 0; i < 80; i++) { const a = HOUR(i, 7) * (W - 40) + 20, b = 9 + HOUR(i, 8) * (tall - 84), r = 1.8 + 5.4 * HOUR(i, 9) ** 2.2; if (r > 3.6) star(x, a, b, r * 1.5, '#fff3c0', 4, .34); else oval(x, a, b, r, r, i % 3 ? '#fff' : '#cfe0ff'); } for (const [a, y, home] of homes) if (home) { x.fillStyle = '#ffd877'; x.fillRect(a - 16, y - 24, 12, 14); x.fillRect(a + 4, y - 24, 12, 14); } });
    const wool = c.clothMaterial(hills, '#ffffff', { transparent: true, bumpMap: kit.textileMap('sweater-knit'), bumpScale: .3, polygonOffset: true, polygonOffsetFactor: -1 }); const land = shell(hills); land.material.dispose(); land.material = wool; land.receiveShadow = true; land.renderOrder = 1; c.acc.add(land); land.userData.noShadow = true;
    const sky = shell(lights); lamp(sky.material, 1, .72).userData.twinkle = 1; sky.renderOrder = 2; sky.userData.noShadow = true; c.acc.add(sky);
    const moonY = (phi) => lerp(low, top(phi), .80), moonMat = lamp(new THREE.MeshPhysicalMaterial({ color: '#ffe39a', emissive: '#ffcf66', roughness: .5, clearcoat: .3 }), .9, .22), crescent = (() => { const s = new THREE.Shape(); s.absarc(0, 0, .085, .9, TAU - .9, false); s.absarc(.052, 0, .066, TAU - 1.35, 1.35, true); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: .012, bevelEnabled: true, bevelSize: .010, bevelThickness: .014, bevelSegments: 4, curveSegments: 20 }).rotateZ(-.45); })();
    live(new THREE.Matrix4(), crescent, moonMat, (o, t) => { const phi = ((t * .085 + 5.85) % TAU), q = phi > Math.PI ? phi - TAU : phi; frame(moonY(q) + .012 * Math.sin(t), q, .022).decompose(o.position, o.quaternion, o.scale); });
    const trail = [tinted(pillow(starShape(.034), .016, 30).rotateX(0), '#fff6c8')]; for (let i = 0; i < 6; i++) trail.push(tinted(sphereGeo(.013 * (1 - i / 7), 10, 8).translate(-.05 - i * .036, .014 * (i + 1), 0), '#ffe9a0')); const fall = lamp(new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffe08a', roughness: .5 }), 1.1, .5);
    live(new THREE.Matrix4(), joined(trail), fall, (o, t) => { const T = 7.5, n = Math.floor(t / T), k = (t % T) / 1.15; if (!(o.visible = k < 1)) return; const phi = (n % 3 === 2 ? Math.PI : 0) + (HOUR(n, 4) - .5) * .5 - .42 + .84 * k, y = lerp(top(phi) - .05, lerp(low, top(phi), .46), k); frame(y, phi, .030).decompose(o.position, o.quaternion, o.scale); o.scale.multiplyScalar(Math.sin(Math.PI * clamp(k, .02, .98)) ** .5); }, false);
  }

  if (item.more === 'meadow') { // grass and flowers grow on it. They open when one walks, two butterflies live there, and flowers come up in the wearer's steps (the app does that: `steps`)
    const blade = [], n = steps(300, 110), dark = new THREE.Color(color).offsetHSL(.01, .05, -.13), light = new THREE.Color(color).offsetHSL(-.02, .08, .09), mix = new THREE.Color(); c.blooming = true;
    for (let i = 0; i < n; i++) { const phi = i * 2.39996, row = i % 3, y = low + .015 + row * .055, h = .095 + .07 * HOUR(i, 1), m = frame(y, phi, .006), g = new THREE.ConeGeometry(.0135 + .006 * HOUR(i, 6), h, 4, 2).scale(1, 1, .45).translate(0, h / 2, 0); const p = g.attributes.position, lean = (HOUR(i, 3) - .5) * .5; for (let k = 0; k < p.count; k++) { const v = p.getY(k) / h; p.setXYZ(k, p.getX(k) + lean * h * v * v, p.getY(k), p.getZ(k) + .30 * h * v * v); } g.computeVertexNormals(); tinted(g, mix.copy(dark).lerp(light, HOUR(i, 4)).clone()); const col = g.attributes.color; for (let k = 0; k < p.count; k++) { const v = .72 + .4 * clamp(p.getY(k) / h, 0, 1); col.setXYZ(k, col.getX(k) * v, col.getY(k) * v, col.getZ(k) * v); } blade.push(g.applyMatrix4(m)); }
    const green = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }), .4); add(joined(blade), green);
    const vines = []; for (const s of [-1, 1]) for (const [a, b] of [[.62, .34], [2.35, 2.75]]) vines.push(tinted(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => { const k = i / 8, phi = s * (lerp(a, b, k) + .09 * Math.sin(k * 9)); return at(lerp(low + .12, top(phi) - .07, k), phi, .010); })), 46, .0085, 6), dark)); add(joined(vines), green);
    const tint = [['#ff7fa6', '#ffd24a'], ['#fff6ec', '#ffb52e'], ['#ffd04a', '#d9773a'], ['#a98be8', '#ffe08a'], ['#ff9a5a', '#fff0b0']], petals = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .62, sheen: .4 }), .4);
    const spots = []; for (let i = 0; i < 15; i++) { const phi = i * 2.39996 + .5, k = i % 5 / 5; spots.push([lerp(low + .10, low + .10 + (top(phi % TAU > Math.PI ? phi % TAU - TAU : phi % TAU) - low) * .34, k), phi, .074 + .026 * HOUR(i, 11)]); }
    for (const s of [-1, 1]) for (const [a, b, k, r] of [[.62, .34, .72, .058], [2.35, 2.75, .48, .072], [2.35, 2.75, .80, .058]]) { const phi = s * (lerp(a, b, k) + .09 * Math.sin(k * 9)); spots.push([lerp(low + .12, top(phi) - .07, k), phi, r]); }
    // each opens in its own time
    spots.forEach(([y, phi, r], i) => { const g = blossom(r, ...tint[i % 5], i % 4 === 1 ? 7 : 5), rest = .74; live(frame(y, phi, .020), g, petals, (o, t, f) => { const w = o.userData.open ?? rest, to = clamp(rest + f.cape * 1.6 + .05 * Math.sin(t * 1.3 + i), .6, 1.18); o.userData.open = w + (to - w) * (.03 + .05 * HOUR(i, 12)); o.scale.setScalar(o.userData.open); o.quaternion.copy(o.userData.sway.rest); o.rotateZ(i + .16 * Math.sin(t * 1.1 + i) + f.side * 2); }, false); });
    [['#ff9a4d', '#5b3040', .16, 0], ['#8fd0ff', '#35507f', .14, 3.3]].forEach(([a, b, size, o0]) => { const fly = butterfly(c, size, a, b), g = new THREE.Group(); g.add(fly); g.userData.keep = true; const R = c.radiusAt(H * .5); g.userData.sway = { y: 0, move: (o, t, f) => { const k = t * .62 + o0, r = R + .28 + .09 * Math.sin(t * 1.3 + o0), y = H * (.62 + .16 * Math.sin(t * .83 + o0 * 2)); o.position.set(Math.sin(k) * r, y, Math.cos(k) * r - f.cape * .3); fly.rotation.set(-.25 + .2 * Math.sin(t * 2.1), k + Math.PI / 2, 0); fly.userData.flap(t * 9 + o0); } }; c.loose.add(g); });
  }
}

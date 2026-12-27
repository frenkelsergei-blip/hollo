// Home: hollo-engine, characters/sport.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * Clothes for sport: a kit is a shirt and its shorts in one, so a team can be told apart from afar. Football, goalkeeper, basketball, tennis (shorts or a skirt),
 * beach volleyball, running and ice hockey (a player and a goalkeeper), with boots, trainers, skates, a sweatband, a sun visor, helmets, wristbands and gloves.
 *
 *   SPORT_WEAR   the rows, as in wardrobe.ts. `sport` says how the shirt is cut and what is worn under it
 *   PATTERN      what is dyed into the cloth of the shirt
 *   buildShorts() and tankEdges(): what companion.ts adds to such a shirt
 *   SPORT_SHOE, SPORT_HAT, SPORT_GLOVE: built like their neighbours in shoes.ts, hats.ts and gloves.ts
 *
 * The colour of the shirt is that of the team (shirtColor), everything else follows it. Digits as the shirt's own words (shirtText: '7') are the number of the player.
 * All badges and patterns are our own: no club, no maker. Which things belong to which sport: src/play/sport.js.
 */
import * as THREE from 'three';
import { sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined } from './trims';

const TAU = Math.PI * 2, V3 = THREE.Vector3, { clamp, lerp, smoothstep } = THREE.MathUtils;
const curve = (pts, closed = false) => new THREE.CatmullRomCurve3(pts, closed), hump = (x, w) => Math.exp(-((x / w) ** 2));
const gloss = (color, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: .45, clearcoat: .4, clearcoatRoughness: .3, ...more });

export const SPORT_WEAR = [
  { id: 'football-kit', name: 'Football kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#e5343f', trim: '#fffaf0', sport: { pattern: 'bars', shorts: { color: '#fffaf0', cut: 'short' } }, print: [{ type: 'number', value: '10', size: .22, font: 'block', color: '#fffaf0' }], back: [{ type: 'number', value: '10', size: .34, font: 'block', color: '#fffaf0' }], source: 'builtin' },
  { id: 'keeper-kit', name: 'Goalkeeper kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#a5d934', trim: '#26304f', sport: { pattern: 'peaks', shorts: { color: '#26304f', cut: 'short' } }, print: [{ type: 'number', value: '1', size: .22, font: 'block', color: '#26304f' }], back: [{ type: 'number', value: '1', size: .34, font: 'block', color: '#26304f' }], source: 'builtin' },
  { id: 'basketball-kit', name: 'Basketball kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#6f42e0', trim: '#ffc833', sport: { tank: true, pattern: 'sides', shorts: { cut: 'long' } }, print: [{ type: 'number', value: '7', size: .25, font: 'block', color: '#fffaf0', outline: '#ffc833' }], back: [{ type: 'number', value: '7', size: .34, font: 'block', color: '#fffaf0', outline: '#ffc833' }], source: 'builtin' },
  { id: 'tennis-kit', name: 'Tennis kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#fffaf0', trim: '#17996b', sport: { polo: true, pattern: 'band', shorts: { color: '#26477f', cut: 'short' } }, source: 'builtin' },
  { id: 'tennis-dress', name: 'Tennis skirt', slot: 'shirt', style: 'tee', lvl: 2, color: '#3aaee0', trim: '#fffaf0', sport: { tank: true, polo: true, pattern: 'band', shorts: { color: '#fffaf0', cut: 'skirt' } }, source: 'builtin' },
  { id: 'beach-kit', name: 'Beach volleyball kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#ffcf33', trim: '#ff6f4d', sport: { tank: true, pattern: 'waves', shorts: { color: '#12a7b5', cut: 'beach' } }, source: 'builtin' },
  { id: 'running-kit', name: 'Running kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#1f97e6', trim: '#fffaf0', sport: { tank: true, pattern: 'dash', shorts: { color: '#26304f', cut: 'split' } }, print: [{ type: 'logo', value: 'art:bib', size: .31, mine: true }, { type: 'number', value: '26', y: -.012, size: .135, font: 'block', color: '#26304f' }], back: [{ type: 'logo', value: 'mark:star', size: .16, color: '#fffaf0' }], source: 'builtin' },
  { id: 'hockey-kit', name: 'Ice hockey kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#e5343f', trim: '#26304f', sport: { pattern: 'hoops', shorts: { color: '#26304f', cut: 'padded' } }, print: [{ type: 'number', value: '9', size: .20, font: 'block', color: '#fffaf0' }], back: [{ type: 'number', value: '9', size: .34, font: 'block', color: '#fffaf0' }], source: 'builtin' },
  { id: 'hockey-keeper-kit', name: 'Ice hockey goalkeeper kit', slot: 'shirt', style: 'tee', lvl: 2, color: '#e5343f', trim: '#26304f', sport: { pattern: 'flakes', shorts: { color: '#26304f', cut: 'padded' } }, print: [{ type: 'number', value: '1', size: .20, font: 'block', color: '#fffaf0' }], back: [{ type: 'number', value: '1', size: .34, font: 'block', color: '#fffaf0' }], source: 'builtin' },
];

/** A runner's number: paper held by four pins. The number itself is a layer of the print. */
export const bibArt = (x) => {
  x.fillStyle = '#fffdf6'; x.beginPath(); x.roundRect(2, 17, 96, 66, 5); x.fill(); x.fillStyle = '#12a7b5'; x.beginPath(); x.roundRect(2, 17, 96, 12, [5, 5, 0, 0]); x.fill();
  x.fillStyle = '#8d95a5'; for (const a of [8, 92]) for (const b of [23, 77]) { x.beginPath(); x.arc(a, b, 2.2, 0, TAU); x.fill(); }
};

const light = (k) => { const c = new THREE.Color(k).convertLinearToSRGB(); return .3 * c.r + .59 * c.g + .11 * c.b; };
const far = (a, b) => { const p = new THREE.Color(a).convertLinearToSRGB(), q = new THREE.Color(b).convertLinearToSRGB(); return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b); };
/** A colour that can be seen beside another one: itself, or navy or cream if a team has chosen nearly the same */
export const beside = (own, by) => (far(own, by) > .32 ? own : light(by) > .55 ? '#26304f' : '#fffaf0');
const shade = (k, by) => '#' + new THREE.Color(k).multiplyScalar(by).getHexString();
const tone = (k) => (light(k) > .8 ? shade(k, .84) : light(k) < .25 ? '#' + new THREE.Color(k).lerp(new THREE.Color('#ffffff'), .10).getHexString() : shade(k, .78));

/** x: the canvas of the cloth, W by H dots; px and py are the dots of one body unit across and up. up(k): the row at k of what is seen in front (0 = hem, 1 = under the collar) */
export const PATTERN = {
  /** Broad bars, tone in tone */
  bars(x, { W, H, color }) { x.fillStyle = tone(color); const n = 18; for (let i = 0; i < n; i++) x.fillRect(W * (i + .25) / n, 0, W / n / 2, H); },
  /** Zigzags, tone in tone, paler towards the hem */
  peaks(x, { W, H, color }) { const n = 20; x.lineJoin = 'miter'; x.strokeStyle = tone(color); x.lineWidth = H * .058; for (let r = 0; r < 6; r++) { x.globalAlpha = 1 - r * .13; x.beginPath(); for (let i = -1; i <= n * 2 + 1; i++) x.lineTo(W * i / n / 2, H * (.12 + r * .16) + (i % 2 ? -H * .055 : H * .055)); x.stroke(); } x.globalAlpha = 1; },
  /** A panel down each side, with a thin line beside it */
  sides(x, { W, H, px, trim }) { x.fillStyle = trim; for (const c of [W / 2, 0, W]) for (const [o, w] of [[0, .20], [-.135, .022], [.135, .022]]) x.fillRect(c + (o - w / 2) * px, 0, w * px, H); },
  /** Two lines round the chest */
  band(x, { W, py, up, trim }) { x.fillStyle = trim; x.fillRect(0, up(.50), W, .055 * py); x.fillRect(0, up(.50) + .075 * py, W, .018 * py); },
  /** The sea, and a sun that comes up over it */
  waves(x, { W, H, px, py, up, trim }) {
    const y = up(.36), r = .135; x.fillStyle = x.strokeStyle = trim; x.lineCap = 'round';
    for (const c of [W * .25, W * .75]) { x.save(); x.translate(c, y); x.scale(px, py); x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.lineWidth = .024; for (let i = 0; i < 9; i++) { const a = Math.PI * (1 + i / 8); x.beginPath(); x.moveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3); x.lineTo(Math.cos(a) * r * 1.62, Math.sin(a) * r * 1.62); x.stroke(); } x.restore(); }
    for (const [d, k, o] of [[0, '#fffaf0', 0], [.030, '#35c3d3', .5], [.085, '#12a7b5', 0]]) { x.fillStyle = k; x.beginPath(); x.moveTo(0, H); const n = 14; for (let i = 0; i <= n * 12; i++) x.lineTo(W * i / n / 12, y + (d + .015 * Math.sin((i / 12 + o) * TAU)) * py); x.lineTo(W, H); x.fill(); }
  },
  /** A flash that runs down each side */
  dash(x, { W, H, px, trim }) { x.strokeStyle = trim; x.lineJoin = 'miter'; for (const c of [0, W / 2, W]) for (const s of [-1, 1]) { x.lineWidth = .05 * px; x.beginPath(); for (let i = -1; i <= 7; i++) x.lineTo(c + s * (i % 2 ? .20 : .27) * px, H * i / 6); x.stroke(); } },
  /** A broad band over the hem with a thin pale one on each side of it, also round the sleeves */
  hoops(x, { W, py, up, color, trim }) { const y = up(.02), pale = beside('#fffaf0', color); for (const [k, a, h] of [[pale, -.084, .092], [trim, -.069, .062]]) { x.fillStyle = k; x.fillRect(0, y + a * py, W, h * py); } },
  /** The same band, and snowflakes over it, tone in tone */
  flakes(x, o) {
    const { W, px, py, up, color } = o; x.strokeStyle = tone(color); x.lineCap = 'round'; x.lineWidth = .016; const n = 14;
    for (let i = 0; i < n * 5; i++) { const row = Math.floor(i / n), r = row % 2 ? .050 : .072; x.save(); x.translate(W * (i % n + (row % 2 ? .5 : 0)) / n, up(.02) - (.22 + row * .15) * py); x.scale(px, py); for (let a = 0; a < 6; a++) { x.rotate(TAU / 6); x.beginPath(); x.moveTo(0, 0); x.lineTo(0, r); x.moveTo(-r * .30, r * .88); x.lineTo(0, r * .58); x.lineTo(r * .30, r * .88); x.stroke(); } x.restore(); } PATTERN.hoops(x, o);
  },
};
/** Where the hole for an arm is: its middle and its half height */
export const armHole = (sy, neckSide) => ({ y: Math.min(sy - .012, neckSide - .150), r: .118 });

/** How high the hem of such a shirt is: the shorts have to show under it, also on a short body */
export const hemOf = (H, neckFront) => clamp(neckFront - .30, .135 * H, .178 * H);

/** Shorts or a skirt. top: the hem of the shirt. belly: the widest the body gets under it. */
export function buildShorts(c, { sweep, withRim, textileMap }, item, color, trimOf, top, belly) {
  const { H } = c.shape, own = item.sport.shorts, cut = own.cut, main = beside(own.color || color, own.color ? color : '#000001'), side = own.color ? (cut === 'beach' ? '#fffaf0' : beside(color, main)) : trimOf;
  const add = (g, m) => { const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = true; c.acc.add(q); return q; };
  const cloth = (k, more = {}) => withRim(c.clothMaterial(null, k, { bumpMap: textileMap('mesh'), bumpScale: .3, roughness: .7, sheen: .5, ...more }), .3);
  const skirt = cut === 'skirt', low = { short: .058, long: .030, beach: .040, padded: .074, split: .088, skirt: .078 }[cut] * H, y1 = top + .040, pleats = 26;
  const inward = (phi) => hump(Math.sin(phi), .16), padded = cut === 'padded'; // where the two legs meet, in front and behind
  const edge = (phi) => low + (skirt ? 0 : .075 * hump(Math.sin(phi), .13) + (cut === 'split' ? .060 * hump(Math.cos(phi), .17) : 0));
  const wide = { short: .80, long: .86, beach: .84, padded: .93, split: .82, skirt: 1.04 }[cut] * belly;
  /** v: 0 at the edge, 1 under the shirt */
  const at = (phi, v, out, off = 0) => {
    const y = lerp(edge(phi), y1, v), up = c.radiusAt(y1) + .012, e = 1 - v, r = Math.max(c.radiusAt(y) + .014, lerp(up, Math.max(up, wide), skirt ? e ** .8 : Math.sin(e * 1.45) ** .8))
      + (skirt ? .026 * e * Math.abs(((phi / TAU * pleats) % 1 + 1) % 1 - .5) * 2 : (padded ? .030 * Math.abs(Math.cos(phi * 5)) ** .6 * Math.sin(Math.PI * Math.min(1, v * .8 + .2)) : .008 * Math.cos(phi * 8 + 2 * v) * e) - .135 * inward(phi) * e ** .6) + off;
    const w = Math.max(r, c.radiusAt(y) + .012 + off); // never into the body
    return out.set(w * Math.sin(phi), y, w * Math.cos(phi));
  };
  const all = skirt ? pleats * 8 : 160; add(sweep((u, v, out) => at(u * TAU, v, out), all, 16, true), cloth(main));
  // the edge is folded over: a roll of the same cloth, or of the second colour
  add(sweep((u, k, out) => { const a = u * TAU, q = -k * TAU; at(a, .03 + .045 * Math.sin(q), out, .004 + .010 * Math.cos(q)); return out; }, all, 10, true), cloth(skirt || cut === 'split' || cut === 'long' ? side : main));
  const strip = (from, to, v0, v1, off, mat) => add(sweep((u, v, out) => at(lerp(from, to, u), lerp(v0, v1, v), out, off * Math.min(1, u * 9 + .2, (1 - u) * 9 + .2)), 14, 14), mat);
  if (['short', 'long', 'padded'].includes(cut)) { const m = cloth(side), w = cut === 'long' ? .13 : .085; for (const s of [-1, 1]) strip(s * Math.PI / 2 - w, s * Math.PI / 2 + w, .06, 1, .007, m); }
  if (cut === 'beach') { // white flowers, thrown over the cloth
    const petals = [], hearts = [], p = new V3(), q = new V3(), z = new V3(), one = (phi, v, size, turn) => {
      at(phi, v, p, .004); const m = new THREE.Matrix4(), x = at(phi + .02, v, q).clone().sub(at(phi - .02, v, z)).normalize(), y = at(phi, Math.min(1, v + .03), q).clone().sub(at(phi, v - .03, z)).normalize(); z.crossVectors(x, y).normalize(); y.crossVectors(z, x); m.makeBasis(x, y, z).setPosition(p);
      for (let i = 0; i < 5; i++) { const a = turn + i / 5 * TAU; petals.push(sphereGeo(1, 12, 8).scale(size * .36, size * .52, .006).translate(0, size * .50, 0).rotateZ(a).applyMatrix4(m)); } hearts.push(sphereGeo(1, 10, 8).scale(size * .24, size * .24, .010).applyMatrix4(m));
    };
    for (let i = 0; i < 18; i++) { const phi = (i + .5) / 18 * TAU; if (inward(phi) < .5) one(phi, i % 2 ? .30 : .62, i % 2 ? .052 : .040, i * 1.3); } add(joined(petals), cloth('#fffaf0')); add(joined(hearts), cloth('#ffcf33'));
  }
}

/** What a shirt without sleeves has instead: a soft band round each arm, and in it the body shows. Each is a thing of its own, c.holes, which slides round the body with the shoulder (turnArms in companion.ts). on(y, phi, out, off) is the cloth, mat takes the colours of the points. */
export function tankEdges(c, { sweep }, mat, on, hole, band, skin) {
  const p = new V3(), q = new V3(); c.holes = [-1, 1].map((s) => {
    const ring = (a, r, o, off = 0) => { const y = hole.y + r * 1.06 * Math.sin(a); return on(y, s * Math.PI / 2 - s * (.05 + r * Math.cos(a) / Math.max(.3, c.radiusAt(y))), o, off); };
    const edge = sweep((u, k, out) => { const b = -k * TAU * s, w = hole.r + .022 * Math.cos(b), h = .003 + .014 * Math.sin(b); ring(u * TAU, w, p); q.set(p.x, 0, p.z).normalize(); return out.copy(p).addScaledVector(q, h); }, 72, 10, true, () => band);
    const inside = sweep((u, k, out) => ring(u * TAU * s, hole.r * 1.02 * (1 - k), out, .006), 40, 5, true, () => skin);
    const m = new THREE.Mesh(joined([edge, inside]), mat); m.castShadow = m.userData.slides = true; c.acc.add(m);
    const spots = Array.from({ length: 9 }, (_, i) => { ring(i * TAU / 8, i < 8 ? hole.r * .8 : 0, p); return [p.y, Math.atan2(p.x, p.z), Math.hypot(p.x, p.z)]; });
    m.userData.slide = (turn) => { let k = 0; for (const [y, phi, r] of spots) { on(y, phi + turn, p); k = Math.max(k, Math.hypot(p.x, p.z) / r); } return k; }; return m; // how much wider the cloth is there
  });
}

/** The two leaves of a collar, and a short row of buttons. on(y, phi, out, off): the cloth; neck(phi): its upper edge. */
export function poloCollar(c, { sweep }, mat, button, on, neck) {
  const p = new V3(), n = new V3();
  for (const s of [-1, 1]) { const m = new THREE.Mesh(sweep((u, v, out) => { // from the middle of the front round to the back; it falls outwards
    const phi = s * lerp(.05, Math.PI, u ** 1.9), tall = lerp(.120, .066, smoothstep(u, 0, .55)), y = neck(phi) + .034 - tall * v ** 1.1; on(Math.min(y, neck(phi) - .004), phi + s * .09 * v * hump(u, .3), p); n.set(p.x, 0, p.z).normalize(); return out.copy(p).setY(y).addScaledVector(n, .020 + .020 * Math.sin(Math.PI * Math.min(1, v * 1.1)) + .004);
  }, 90, 12), mat); m.castShadow = true; c.acc.add(m); }
  const dots = []; for (const d of [.075, .135]) { const y = neck(0) - d; on(y, 0, p); dots.push(sphereGeo(1, 14, 10).scale(.015, .015, .007).translate(0, y, p.z + .008)); } c.acc.add(new THREE.Mesh(joined(dots), button));
}

// ---------- shoes ----------
/** last, laces and at come from shoes.ts, which calls these */
export const SPORT_SHOE = {
  /** Football boots with studs, and a striped sock that comes out of them */
  'football-boots'({ last, laces, star3, c, color, dark, add, skin, sole, roll, withRim, felt, sweep }) {
    const L = last({ w: .144, l: .226, bulge: 1.06, toe: .13, mid: .112, front: .050, y0: .056, neck: .182, end: .216, ankle: .112 }), white = '#fffaf0', leather = withRim(gloss(color, { roughness: .34, clearcoat: .6 }), .35), under = gloss(dark(.42));
    sole(L, under, .032, .018, .98); skin(L, leather); const studs = []; for (const [x, z] of [[-.075, .175], [.075, .175], [-.095, .075], [.095, .075], [0, .215], [-.065, -.105], [.065, -.105]]) studs.push(new THREE.CylinderGeometry(.017, .013, .034, 12).translate(x, .017, z)); add(joined(studs), gloss('#e8edf6', { metalness: .3 }));
    add(joined([-1, 1].flatMap((e) => [star3(.036, .006).applyMatrix4(L.at(e * .225, .34, .001)), star3(.018, .005).applyMatrix4(L.at(e * .300, .46, .001))])), gloss(white)); laces(L, add, felt(white), 4, .42, .78);
    const sock = (y0, y1, k, r = .116) => add(sweep((u, v, out) => { const a = u * TAU, w = r + .006 * Math.cos(a * 22) * .4 + .010 * Math.sin(Math.PI * v); return out.set(w * Math.sin(a), lerp(y0, y1, v), -.058 + w * 1.04 * Math.cos(a)); }, 66, 6, true), felt(k, { bumpScale: .4 }));
    roll(L, .212, .014, .004, felt(dark(.72))); sock(.205, .252, white); sock(.252, .278, dark(1)); sock(.278, .340, white);
  },
  /** Basketball shoes: high round the ankle, with a round patch and a thick sole */
  'high-tops'({ last, laces, color, dark, add, skin, sole, roll, withRim, felt, sweep, star3 }) {
    const L = last({ w: .152, l: .224, bulge: 1.10, toe: .15, mid: .128, front: .058, y0: .070, neck: .240, end: .318, ankle: .122, flare: .06 }), white = '#fffaf0', body = withRim(gloss(color, { roughness: .5, clearcoat: .2 }), .35);
    sole(L, gloss(dark(.62)), .008, .014, 1.0); sole(L, gloss(white, { roughness: .55 }), .028, .038, 1.045); add(tubeGeo(curve(Array.from({ length: 48 }, (_, i) => L.edge(i / 48 * TAU, 1.085, .048, new V3())), true), 96, .006, 7, true), gloss('#ffc833'));
    skin(L, body); patch(L, add, sweep, withRim(gloss(white), .3), 0, .02, .30, .175, .008, -.26); patch(L, add, sweep, withRim(gloss(dark(.70)), .3), .5, .02, .92, .070, .008);
    laces(L, add, felt(white), 5, .36, .93); roll(L, .312, .024, .003, felt('#ffc833'));
    for (const s of [-1, 1]) { const m = L.at(s * .285, .74, .002); add(new THREE.CylinderGeometry(.040, .042, .010, 28).rotateX(Math.PI / 2).applyMatrix4(m), gloss(white)); add(star3(.024, .005).translate(0, 0, .006).applyMatrix4(m), gloss('#ffc833')); }
  },
  /** White tennis shoes with a coloured heel and small holes on the toe */
  'tennis-shoes'({ last, laces, color, dark, add, skin, sole, roll, withRim, felt, sweep }) {
    const L = last({ w: .150, l: .222, bulge: 1.08, toe: .16, mid: .114, front: .056, y0: .060, neck: .192, end: .240, ankle: .114 }), white = '#fffdf6', main = withRim(gloss(white, { roughness: .5, clearcoat: .25 }), .35), second = withRim(gloss(color, { roughness: .45 }), .3);
    sole(L, gloss('#e59a5b', { roughness: .7, clearcoat: .1 }), .008, .012, 1.0); sole(L, gloss(white, { roughness: .55 }), .026, .030, 1.03); skin(L, main); patch(L, add, sweep, second, .5, .02, .72, .105, .008); wave(L, add, second);
    const holes = []; for (const [u, v] of [[0, .19], [-.045, .22], [.045, .22], [-.022, .28], [.022, .28]]) holes.push(sphereGeo(1, 10, 6).scale(.0065, .0065, .003).applyMatrix4(L.at(u, v, .001))); add(joined(holes), gloss('#a9b0bf'), false); laces(L, add, felt(white), 4, .42, .76); roll(L, .236, .021, .003, felt(dark(1)));
  },
  /** Running shoes on a high soft sole that rises at the toe and the heel */
  'running-shoes'({ last, laces, c, color, dark, add, skin, sole, roll, withRim, felt, sweep, boltGeo }) {
    const L = last({ w: .146, l: .232, bulge: 1.06, toe: .12, mid: .134, front: .046, y0: .078, neck: .208, end: .254, ankle: .112 }), white = '#fffaf0', mint = '#35e0bd', p = new V3();
    const foam = (y0, y1, k, mat) => add(sweep((u, v, out) => { const a = u * TAU, b = v * Math.PI, z = Math.cos(a), rise = .020 * Math.max(0, z) ** 3 + .014 * Math.max(0, -z) ** 3; L.edge(a, (k + .04 * Math.max(0, -z)) * (.10 + .90 * Math.sin(b) ** .28), 0, p); return out.set(p.x, lerp(y1, y0, .5 - .5 * Math.cos(b)) + rise, p.z); }, 72, 18, true), mat);
    foam(.006, .034, 1.03, gloss(mint, { roughness: .6 })); foam(.026, .084, 1.08, gloss(white, { roughness: .65, clearcoat: .1 }));
    skin(L, withRim(c.clothMaterial(null, color, { roughness: .75, bumpScale: .3 }), .4)); patch(L, add, sweep, withRim(gloss(mint), .3), .5, .02, .74, .075, .009); patch(L, add, sweep, withRim(gloss(dark(.72)), .3), 0, .02, .22, .15, .006, -.18);
    add(joined([-1, 1].map((e) => boltGeo(1.15).applyMatrix4(L.at(e * .235, .40, .002)))), gloss(white)); laces(L, add, felt(mint), 4, .40, .76); roll(L, .250, .021, .002, felt(dark(.8)));
  },
  /** Ice skates: a stiff boot on a steel blade that turns up at the toe */
  'ice-skates'(tools) { iceSkate(tools, tools.color); },
  /** What a goalkeeper stands on: dark skates, and before each leg a thick quilted pad in the colour of the shoe */
  'keeper-pads'(tools) {
    const { c, foot, side, color } = tools; iceSkate(tools, new THREE.Color('#26304f'));
    // the pad hangs from the body and not from the foot, so that no step takes it into the belly; it only swings with the foot
    c.strapOn.push(({ sweep, withRim }) => {
      const { H } = c.shape, white = new THREE.Color('#fffaf0'), main = new THREE.Color(beside('#' + color.getHexString(), '#fffaf0')), z0 = foot.position.z, y0 = .075 - c.standingHeight, y1 = .165 * H, rolls = 6; let belly = 0; for (let i = 0; i <= 12; i++) belly = Math.max(belly, c.radiusAt(lerp(.02, .35 * H, i / 12)));
      const g = sweep((u, v, out) => {
        const s = u * 2 - 1, t = v * 2 - 1, phi = side * .435 + s * .385 * (1 - .07 * t * t), edge = Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 7)) * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 12)), quilt = Math.abs(s) < .66 ? .016 * Math.abs(Math.sin(Math.PI * rolls * v)) ** .5 : .022;
        const r = belly * lerp(.93, 1, smoothstep(v, .1, .5)) + .036 + (.062 + quilt) * edge; return out.set(r * Math.sin(phi), lerp(y0, y1, v) - y1, r * Math.cos(phi));
      }, 60, 72, false, (u, v) => { const row = Math.floor(v * rolls); return (Math.abs(u * 2 - 1) > .66 || row === 1 || row === 4 ? main : white).clone(); });
      const o = new THREE.Group(), m = new THREE.Mesh(g, withRim(gloss('#ffffff', { vertexColors: true, roughness: .55, clearcoat: .25, side: THREE.DoubleSide }), .3)); m.castShadow = m.receiveShadow = true; o.position.y = y1; o.add(m); c.loose.add(o);
      const rest = new THREE.Quaternion(); o.userData.sway = { move: () => { const lean = clamp(c.pivot.rotation.x, -.45, .45); o.rotation.set(-lean - clamp((foot.position.z - z0) * 1.1, 0, .4), 0, 0); } /* when the body bends over them they stay upright on the ice */, rest, at: o.position.clone(), y: y1, turn: rest.clone() };
    });
  },
};
function iceSkate({ last, laces, star3, add, skin, sole, roll, withRim, felt, sweep }, color) {
  const L = last({ w: .144, l: .218, bulge: 1.07, toe: .13, mid: .172, front: .050, y0: .120, neck: .252, end: .332, ankle: .113, flare: .05 }), white = '#fffaf0', hex = '#' + color.getHexString(), second = beside(white, hex);
  sole(L, gloss(white, { roughness: .5 }), .104, .014, 1.0); skin(L, withRim(gloss(color, { roughness: .42, clearcoat: .5 }), .35)); patch(L, add, sweep, withRim(gloss(second), .3), 0, .02, .28, .17, .008, -.24); patch(L, add, sweep, withRim(gloss(tone(hex)), .3), .5, .02, .90, .080, .008);
  add(joined([-1, 1].map((e) => star3(.034, .006).applyMatrix4(L.at(e * .235, .44, .001)))), gloss(second)); laces(L, add, felt(second), 5, .40, .92); roll(L, .328, .024, .004, felt(white));
  // the holder stands on two feet; the blade under it is a flat piece of steel, round at both ends
  const side = (pts, wide, bevel) => { const s = new THREE.Shape(curve(pts.map(([z, y]) => new V3(z, y, 0)), true).getPoints(110).map((p) => new THREE.Vector2(p.x, p.y))); return new THREE.ExtrudeGeometry(s, { depth: wide, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, -wide / 2).rotateY(-Math.PI / 2); };
  add(joined([[-.140, -.045], [.095, .200]].map(([a, b]) => side([[a - .012, .112], [a + .012, .070], [a - .012, .034], [(a + b) / 2, .032], [b + .012, .034], [b - .012, .070], [b + .012, .112], [(a + b) / 2, .114]], .030, .006))), gloss(second, { roughness: .4 }));
  add(side([[-.205, .034], [-.212, .018], [-.180, .004], [-.06, .001], [.12, .001], [.225, .006], [.272, .030], [.262, .046], [.215, .040], [0, .040], [-.18, .042]], .012, .002), new THREE.MeshPhysicalMaterial({ color: '#dfe6f1', metalness: .7, roughness: .22, clearcoat: .5 }));
}
/** A piece of another cloth on a shoe: u0 the middle, w half its width round the shoe, from v0 up to v1 */
const patch = (L, add, sweep, mat, u0, v0, v1, w, off, bend = 0) => { mat.side = THREE.DoubleSide; return add(sweep((u, v, out) => { const x = u * 2 - 1, k = clamp(lerp(v0, v1, v) + bend * x * x * v, .015, .98), n = new V3().setFromMatrixColumn(L.at(u0 + x * w, k), 2); return L.shell(u0 + x * w, k, out).addScaledVector(n, off * Math.min(1, v * 8 + .1, (1 - v) * 8 + .1, (1 - Math.abs(x)) * 10 + .1)); }, 32, 12), mat); };
/** One line in a wave along both sides */
const wave = (L, add, mat) => add(joined([-1, 1].map((s) => tubeGeo(curve(Array.from({ length: 15 }, (_, i) => { const k = i / 14; return new V3().setFromMatrixPosition(L.at(s * lerp(.13, .36, k), .30 + .10 * Math.sin(k * TAU), .001)); })), 40, .010, 8))), mat);

// ---------- on the head ----------
export const SPORT_HAT = {
  /** A band of terry cloth round the forehead, with two thin lines */
  sweatband(c, color, tools) { terry(c, color, tools); },
  /** A sun visor: a band, and a wide brim in front. The head stays free */
  'sun-visor'(c, color, { add, felt, sweep, withRim, H }) {
    const y0 = bandAt(c, H), dark = color.clone().multiplyScalar(.80);
    const band = add(sweep((u, v, out) => { const a = u * TAU, t = v * TAU, y = y0 + .046 * Math.sin(t); const r = c.radiusAt(y) + .016 + .012 * Math.cos(t); return out.set(r * Math.sin(a), y, r * Math.cos(a)); }, 96, 12, true), felt(color));
    add(sweep((u, v, out) => { const a = lerp(-1.02, 1.02, u), k = Math.cos(a / 1.02 * Math.PI / 2) ** .6, t = v * TAU, d = .5 + .5 * Math.cos(t), w = c.radiusAt(y0) - .004 + .275 * k * d; return out.set(w * Math.sin(a), y0 - .012 - .060 * k * d + .009 * Math.sin(t) - .07 * (a * a) * d, w * Math.cos(a)); }, 60, 18), withRim(c.clothMaterial(null, dark, { roughness: .8, bumpScale: .15, side: THREE.DoubleSide }), .4));
    add(sweep((u, v, out) => { const a = lerp(-.30, .30, u), y = y0 + lerp(-.022, .022, v), r = c.radiusAt(y) + .031; return out.set(r * Math.sin(a), y, r * Math.cos(a)); }, 14, 5), felt(beside('#fffaf0', '#' + color.getHexString()), { side: THREE.DoubleSide })); c.earHoles([band], dark);
  },
  /** An ice hockey helmet: a hard shell down over the ears, a seam round it and a clear shield before the brow. No dark holes for air in front: from afar they are a second pair of brows */
  'hockey-helmet'(c, color, { add, hood, at, up, sweep, withRim, R, fy }) {
    const H1 = c.shape.H - fy, hex = '#' + color.getHexString(), pale = new THREE.Color(beside('#fffaf0', hex)), dark = new THREE.Color(tone(hex)), brow = up(.335);
    const low = (x, phi) => lerp(brow, -.06, smoothstep(Math.abs(phi), .60, .84)) - .10 * smoothstep(Math.abs(phi), .74, 1.0), off = (phi, y) => .048 + .016 * smoothstep(y, brow + .02, brow + .06) * hump(phi, .55);
    const { m, hem } = hood({ holes: [], low, off, tone: (x, y, phi) => { const a = Math.abs(phi); return (a < .10 && y > brow + .06 ? pale : color).clone(); }, mat: withRim(gloss('#ffffff', { vertexColors: true, roughness: .30, clearcoat: .7 }), .35), cols: 180, rows: 70 });
    add(hem(.017), gloss('#26304f', { roughness: .7 })); add(joined([-1, 1].map((s) => tubeGeo(curve(Array.from({ length: 24 }, (_, i) => { const a = lerp(.98, Math.PI, i / 23); return c.surface(fy + brow - .10 * smoothstep(a, 1, 2.2), s * a, .048, new V3()); })), 60, .012, 8))), gloss(pale));
    // the shield hangs from the edge of the shell, held by a bolt on each side
    c.framed = [.09, .04];
    const w = .70, far2 = (k) => .066 + .030 * k, glass = (k, a, out) => { const y = lerp(brow + .030, .125, k); return c.surface(fy + y, a, far2(k), out); };
    const shield = add(sweep((u, v, out) => glass(v, lerp(-w, w, u), out), 60, 12), new THREE.MeshPhysicalMaterial({ color: '#dff3ff', transparent: true, opacity: .12, roughness: .05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }), false); shield.renderOrder = 3;
    const p = new V3(), rim = []; for (let i = 0; i <= 40; i++) rim.push(glass(1, lerp(-w, w, i / 40), p).clone()); add(tubeGeo(curve(rim), 60, .007, 7), gloss('#ffffff', { roughness: .2 }), false);
    add(joined([-1, 1].map((s) => sphereGeo(1, 16, 10).scale(.026, .026, .012).applyMatrix4(at(s * w * R, .30, .078)))), gloss(pale)); c.earHoles([m], dark);
  },
  /** An ice hockey goalkeeper's mask: a painted shell with a star on the brow, and a steel cage that leaves the eyes and the mouth free */
  'keeper-mask'(c, color, { add, hood, at, up, back, withRim, star3, R, fy }) {
    const hex = '#' + color.getHexString(), white = new THREE.Color('#fffaf0'), main = far(hex, '#fffaf0') > .3 ? color : new THREE.Color('#26304f'), rx = .480, ry = .335, y0 = -.045, hole = { x: 0, y: y0, R: (a) => (Math.abs(Math.cos(a) / rx) ** 2.8 + Math.abs(Math.sin(a) / ry) ** 2.8) ** (-1 / 2.8) };
    // peaks of the team's colour climb from behind towards the face
    const swoop = (y) => 1.12 + .13 * Math.sin(y * 11 + .6), off = (phi, y) => .042 + .022 * hump(phi, .55) * hump(y + .40, .10) + .016 * (1 - smoothstep(y, -.34, -.16)) + (c.clothOver?.(fy + y, phi) ?? 0), { m, rim, hem } = hood({ holes: [hole], low: (x, phi) => lerp(-.425, -.150, smoothstep(Math.abs(phi), 1.0, 1.9)), off, tone: (x, y, phi) => { const a = Math.abs(phi), k = swoop(y); return white.clone().lerp(main, smoothstep(a, k - .02, k + .02)); }, mat: withRim(gloss('#ffffff', { vertexColors: true, roughness: .30, clearcoat: .7 }), .35), cols: 180, rows: 90 });
    add(joined([rim(hole, .020, .003, 110), hem(.020)]), gloss('#26304f', { roughness: .6 })); if (c.opts.horns !== 'unicorn') add(star3(.085, .016).applyMatrix4(at(0, .43, off(0, .43) + .004)), withRim(gloss(main), .3));
    add(joined([-1, 1].map((s) => tubeGeo(curve(Array.from({ length: 30 }, (_, i) => { const y = lerp(-.410, (c.shape.H - fy) * .93, i / 29), a = swoop(y); return c.surface(fy + y, s * a, off(a, y), new V3()); })), 90, .014, 8))), gloss('#26304f', { roughness: .6 }));
    const wire = (pts) => tubeGeo(curve(pts), 48, .0105, 8), on = (x, y) => c.surface(fy + y, x / R, .048 + .062 * Math.sqrt(Math.max(0, 1 - (Math.abs(x) / rx) ** 2.8 - (Math.abs(y - y0) / ry) ** 2.8)), new V3()), half = (y) => rx * (1 - (Math.abs(y - y0) / ry) ** 2.8) ** (1 / 2.8), tall = (x) => ry * (1 - (Math.abs(x) / rx) ** 2.8) ** (1 / 2.8), bars = [];
    for (const y of [.215, -.320]) { const w = half(y); bars.push(wire(Array.from({ length: 15 }, (_, i) => on(lerp(-w, w, i / 14), y)))); }
    for (const x of [-.405, 0, .405]) { const h = tall(x); bars.push(wire(Array.from({ length: 13 }, (_, i) => on(x, y0 + lerp(-h, h, i / 12))))); }
    add(joined(bars), new THREE.MeshPhysicalMaterial({ color: '#dfe6f1', metalness: .65, roughness: .25, clearcoat: .5 }), false); c.earHoles([m], main);
  },
};
const bandAt = (c, H) => Math.max(c.faceY + .325, .75 * H);
function terry(c, color, { add, felt, sweep, H, textileMap }) {
  const y0 = bandAt(c, H), line2 = beside('#fffaf0', '#' + color.getHexString()), pile = { bumpMap: textileMap('fleece'), bumpScale: .5, sheen: .7 };
  const ring = (h, off, r, k, n = 110) => sweep((u, v, out) => { const a = u * TAU, t = v * TAU, y = y0 + h + k * Math.sin(t), q = c.radiusAt(y) + off + r * Math.cos(t); return out.set(q * Math.sin(a), y, q * Math.cos(a)); }, n, 14, true);
  const band = add(ring(0, .012, .026, .060), felt(color, pile)); add(joined([ring(.018, .031, .010, .0075), ring(-.018, .031, .010, .0075)]), felt(line2, pile)); c.earHoles([band], color.clone().multiplyScalar(.8));
}

// ---------- on the hands ----------
export const SPORT_GLOVE = {
  /** Terry bands round the wrists. The hands stay bare */
  wristbands({ color, felt, cuff, textileMap }) { const pile = { bumpMap: textileMap('fleece'), bumpScale: .5, sheen: .7 }; cuff(-.048, .017, .012, felt(color, pile), 2.0); cuff(-.048, .006, .027, felt(beside('#fffaf0', '#' + color.getHexString()), pile), 1.4); },
  /** A goalkeeper's gloves: thick foam, pads on the back of the hand and a wide strap */
  'keeper-gloves'({ color, add, cloth, body, at, cuff, felt, soft }) {
    const palm = new THREE.Color('#fffaf0'), ink = new THREE.Color('#26304f');
    body(cloth({ roughness: .8, bumpScale: .2 }), (x, y, z, k) => { k.copy(x < -.012 ? palm : color); if (x > -.012 && Math.abs(y + .165) < .007) k.copy(ink); }, { grow: .030 });
    add(soft(.088, .062, .016, .016).applyMatrix4(at(-.120, 0, -.002)), felt(palm, { bumpScale: .1 })); cuff(-.044, .020, .018, felt(ink), 1.7); cuff(-.044, .009, .034, felt(color), .9);
  },
  /** Ice hockey gloves: thick rolls over the back of the hand and a wide cuff */
  'hockey-gloves'({ color, add, cloth, body, at, cuff, felt, soft, withRim }) {
    const hex = '#' + color.getHexString(), palm = new THREE.Color('#e8c79a'), second = beside('#fffaf0', hex); body(cloth({ roughness: .7, bumpScale: .15 }), (x, y, z, k) => { k.copy(x < -.014 ? palm : color); }, { grow: .030 });
    const roll = (y, w, h) => soft(w, h, .040, .012).applyMatrix4(at(y, 0, -.012)); add(joined([roll(-.092, .112, .036), roll(-.166, .104, .032)]), withRim(gloss(color, { roughness: .5 }), .3)); add(roll(-.130, .112, .034), withRim(gloss(second, { roughness: .5 }), .3));
    cuff(-.040, .026, .022, felt(color), 1.5); cuff(-.022, .010, .042, felt(second), 1.0);
  },
  /** An ice hockey goalkeeper's hands: a flat board on the right one, a wide mitt that catches on the left one */
  'hockey-keeper-gloves'({ c, side, color, add, cloth, body, at, cuff, felt, soft, sweep, withRim, star3 }) {
    const hex = '#' + color.getHexString(), white = '#fffaf0', ink = '#26304f', main = far(hex, white) > .3 ? hex : ink, skin = (k) => withRim(gloss(k, { roughness: .5, side: THREE.DoubleSide }), .3);
    body(cloth({ roughness: .7, bumpScale: .15 }), (x, y, z, k) => { k.set(ink); }, { grow: .026 }); cuff(-.040, .024, .020, felt(main), 1.5);
    if (side < 0) { const m = at(-.118, 0, .010); add(soft(.215, .270, .040, .040).applyMatrix4(m), skin(main)); add(soft(.165, .220, .020, .030).translate(0, 0, .034).applyMatrix4(m), skin(white)); add(star3(.050, .008).translate(0, 0, .056).applyMatrix4(m), skin(main)); return; }
    // the mitt opens to the front: a rim round a deep pocket, and a net between the thumb and the fingers
    const mid = new V3(.045, -.150, .125), R2 = (a) => .128 * (1 + .07 * Math.cos(a * 2 - .9)), bowl = (a, k, z, out) => out.set(mid.x + Math.cos(a) * R2(a) * k, mid.y + Math.sin(a) * R2(a) * 1.06 * k, mid.z + z);
    add(sweep((u, v, out) => { const t = v * Math.PI; return bowl(u * TAU, Math.sin(t) ** .7 * (1 + .05 * Math.sin(t)), t < Math.PI / 2 ? -.075 * Math.cos(t) : .040 * Math.sin((t - Math.PI / 2) * 1), out); }, 48, 20, true), skin(main));
    add(sweep((u, v, out) => bowl(u * TAU, v * .86, .052 - .055 * (1 - v * v), out), 48, 14, true), skin(ink)); const rim = curve(Array.from({ length: 40 }, (_, i) => bowl(i / 40 * TAU, .95, .046, new V3())), true); add(tubeGeo(rim, 90, .021, 10, true), skin(white));
    const net = []; for (const d of [-.5, -.17, .17, .5]) for (const e of [0, 1]) { const h = Math.sqrt(1 - d * d) * .88, a0 = Math.PI / 4 + e * Math.PI / 2, ca = Math.cos(a0), sa = Math.sin(a0), q = (t) => { const x = ca * t - sa * d, y = sa * t + ca * d, a = Math.atan2(y, x); return bowl(a, Math.hypot(x, y), .050, new V3()); }; net.push(tubeGeo(curve([q(-h), q(0), q(h)]), 14, .0055, 6)); } add(joined(net), skin(white), false);
  },
};

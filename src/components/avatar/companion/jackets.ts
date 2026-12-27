// Home: hollo-engine, characters/jackets.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck: plain JS like the rest of the wardrobe's builders
/**
 * The three garments that are cut and sewn like real ones: the raincoat with a hood, the college jacket and the beach shirt.
 *
 *   buildJacket()  dresses the companion in one of them; its `cut` says which: 'rain', 'varsity' or 'camp'
 *
 * All of them hang on one form, `on(y, phi, off, out)`: close to the body above, falling from its widest place below, so a
 * garment is never wider than the figure needs. Every detail (a pocket, a collar, a letter) is laid on that form. What has the
 * same cloth is one mesh with the colours in its points, so a garment costs a few draw calls and looks the same on a phone.
 */
import * as THREE from 'three';
import { ON_BACK } from './extras';
import { underMane } from './hair';
import { capsuleGeo, sphereGeo, torusGeo, tubeGeo } from './geo';
import { stitches } from './moreWear';
import { joined, pillow, starShape, tinted } from './trims';
import { paintPrint, printBox } from './wardrobe';

const TAU = Math.PI * 2, V3 = THREE.Vector3, { clamp, lerp, smoothstep } = THREE.MathUtils;
const turned = (phi) => Math.atan2(Math.sin(phi), Math.cos(phi));
/** The larger of two lengths, with a soft turn from one to the other */
const softMax = (a, b, k) => (a + b + Math.hypot(a - b, k)) / 2;
const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);
/** The same thickness all along a strip, with round shoulders at both edges: x runs from -1 to 1 */
/** Rows round the section of a band, from its lower edge over the outside to the upper one and back inside. They stand close together where the stripes end, so a stripe has a clean edge */
const RING = [-1, -.93, -.75, -.500, -.488, -.34, -.192, -.180, 0, .180, .192, .34, .488, .500, .75, .93, 1].map((k) => Math.asin(Math.sign(k) * Math.abs(k) ** (1 / .7))).concat([2.2, Math.PI, 4.1, 3 * Math.PI / 2]), ringAt = (v) => { const k = v * (RING.length - 1), i = Math.min(RING.length - 2, Math.floor(k)); return lerp(RING[i], RING[i + 1], k - i); }, across = (v) => { const s = Math.sin(ringAt(v)); return Math.sign(s) * Math.abs(s) ** .7; }, ROWS = RING.length - 1;
/** The end of a band is round: 0 at its last point, whole a little further in */
const ending = (u, k) => { const d = Math.min(u, 1 - u) * k; return d <= 1e-6 ? 0 : Math.min(1, d) ** .34; };
const slab = (x) => Math.sqrt(Math.max(0, 1 - Math.abs(x) ** 7));

/** How each garment hangs. low: its hem, front and back: how far its neck is under the eyes, base: off the body, hem: how wide it falls there (1 = as the widest place), layer and bulk: what lies over it stands off this much */
const CUT = {
  rain: { low: .110, front: .372, back: .160, base: .028, hem: .90, folds: .9 },
  varsity: { low: .150, front: .362, back: .165, base: .034, hem: .900, folds: .5 },
  camp: { low: .135, front: .372, back: .170, base: .024, hem: .93, folds: .9 },
};

export function buildJacket(c, kit, item, color) {
  const { sweep, withRim, textileMap } = kit, { H } = c.shape, cut = CUT[item.cut], main = new THREE.Color(color), own = !!c.opts.shirtColor && color !== item.color;
  const low = cut.low * H, drop = cut.back - cut.front;
  /** The line of the neck: low under the chin, climbing over the shoulders to the back */
  const mane = underMane(c, c.faceY - cut.front, low), neck = (phi) => c.faceY - cut.front - drop * (.5 - .5 * Math.cos(phi)) ** .85 - mane(phi);
  const room = neck(0) - low, size = clamp(room / .50, .56, 1.08); // on a short body everything on the front is smaller
  let widest = 0;
  for (let i = 0; i < 24; i++) widest = Math.max(widest, c.radiusAt(lerp(low, neck(Math.PI), i / 23)));
  const blouse = item.cut === 'varsity';
  const on = (y, phi, off, out = new V3()) => {
    const t = clamp((y - low) / (c.faceY - .16 - low), 0, 1), body = c.radiusAt(y) + cut.base, hang = widest * lerp(cut.hem, 1, smoothstep(t, 0, .5)) + cut.base * .8;
    let r = lerp(softMax(body, hang, .05), body, smoothstep(t, .50, .82));
    const loose = (1 - smoothstep(t, .10, .80)) * cut.folds;
    r += loose * (.0060 * Math.cos(phi * 6 + 1.1 * Math.sin(phi) + 1.6 * t + .5) + .0035 * Math.cos(phi * 11 - 2.4 * t));
    r += .006 * Math.sin(t * 15 + 2.5 * Math.cos(phi)) * Math.abs(Math.sin(phi)) ** 10 * Math.sin(Math.PI * t); // the cloth gathers a little under each arm
    if (blouse) r += .030 * Math.sin(Math.PI * clamp((y - low - .05) / (.62 * (neck(Math.PI) - low)), 0, 1)) ** .7 - .012;
    return out.set(Math.sin(phi) * (r + off), y, Math.cos(phi) * (r + off));
  };
  const at = (y, phi, off = 0) => on(y, phi, off);
  /** Stands on the cloth: x to the wearer's left, y up, z away from the body */
  const frame = (y, phi, off = 0) => {
    const p = at(y, phi, off), across = at(y, phi + .02, off).sub(at(y, phi - .02, off)).normalize(), up = at(y + .012, phi, off).sub(at(y - .012, phi, off)).normalize(), z = across.clone().cross(up).normalize();
    return new THREE.Matrix4().makeBasis(across, up.copy(z).cross(across), z).setPosition(p);
  };
  /** A flat drawing on the cloth: x and y in body heights from a middle, so letters and pockets keep their shape on every body */
  const sheet = (y0, phi0) => { const R = c.radiusAt(y0) + .05; return (x, y, off, out = new V3()) => on(y0 + y, phi0 + x / R, off, out); };

  // ---- cloth: everything of one kind goes into one mesh ----
  const T0 = {}, cloth = {}, stuff = {
    main: () => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, ...FABRIC[item.cut](textileMap), sheenColor: mix(main, '#ffffff', .45) }), .35),
    rib: () => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpMap: c.tex.knit, bumpScale: .34, roughness: .92, sheen: .5 }), .35),
    felt: () => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpMap: textileMap('fleece'), bumpScale: .30, roughness: .95, sheen: .6 }), .4),
    thread: () => c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpScale: 0, roughness: .8 }),
    print: () => withRim(c.clothMaterial(printed(T0.print), '#ffffff', { vertexColors: true, bumpMap: loose(textileMap), bumpScale: .20, roughness: .84, sheen: .35 }), .35),
    leather: () => withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpScale: .10, roughness: .52, clearcoat: .22, clearcoatRoughness: .5, sheen: .15 }), .35),
    hard: () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .36, clearcoat: .55, clearcoatRoughness: .25 }),
    metal: () => new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: .55, roughness: .26, clearcoat: .4 }),
  };
  const bare = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); return g; };
  /** Puts a geometry into the cloth of that kind. wide and tall: how large it is, so the weave has one size everywhere */
  const put = (kind, g, tone, wide = 0, tall = 0, to = 'acc') => {
    if (tone) tinted(g, tone);
    if (wide) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * wide / 5.2, uv.getY(i) * tall / .85); }
    ((cloth[to] ??= {})[kind] ??= []).push(bare(g));
    return g;
  };
  const tube = (points, r, closed = false, along = points.length * 3) => tubeGeo(new THREE.CatmullRomCurve3(points, closed), along, r, 8, closed);
  const path = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const sew = (n, f, tone, r = .0038) => put('thread', stitches(f, n, r, 5, 3), tone);
  /** A closed band with soft edges that follows the garment: `mid(phi)` its height, tall and thick half its size */
  const band = (mid, tall, thick, { from = 0, to = TAU, lift = 0, around = 160, color: tone } = {}) => {
    const whole = Math.abs(to - from - TAU) < 1e-6;
    return sweep((u, v, out) => {
      const phi = lerp(from, to, u), a = ringAt(v), co = Math.cos(a), s = Math.sin(a), end = whole ? 1 : ending(u, around / 3.5);
      return on(mid(phi) + tall * end * Math.sign(s) * Math.abs(s) ** .7, phi, lift + thick * end * (co > 0 ? co ** .5 : co), out);
    }, around, ROWS, whole, tone && ((u, v) => tone(across(v))));
  };
  /** A piece of cloth sewn on: a rounded box, `turn` leans it. Gives back its outline for the stitches */
  const patch = (kind, tone, y0, phi0, w, h, { off = .004, thick = .012, puff = .010, turn = 0, square = .42, point = 0, plain = null } = {}) => {
    const lie = sheet(y0, phi0), co = Math.cos(turn), si = Math.sin(turn);
    const raw = (a, k) => { const x0 = Math.cos(a), y1 = Math.sin(a), x = k * w / 2 * Math.sign(x0) * Math.abs(x0) ** square, y = k * h / 2 * Math.sign(y1) * Math.abs(y1) ** square - (y1 < 0 ? point * k * (1 - Math.min(1, Math.abs(x) / (w / 2))) : 0); return [x * co - y * si, x * si + y * co]; };
    // the same step of the outline everywhere, so its corners are round and its stitches equally long
    const mark = [[0, 0]]; for (let i = 1, p = raw(0, 1); i <= 720; i++) { const q = raw(i / 720 * TAU, 1); mark.push([mark[i - 1][0] + Math.hypot(q[0] - p[0], q[1] - p[1]), i / 720 * TAU]); p = q; }
    const even = (u) => { const d = (u - Math.floor(u)) * mark[720][0]; let a = 0, b = 720; while (b - a > 1) { const m = (a + b) >> 1; mark[m][0] <= d ? (a = m) : (b = m); } return lerp(mark[a][1], mark[b][1], (d - mark[a][0]) / (mark[b][0] - mark[a][0] || 1)); };
    const flat = (u, k, o, out) => lie(...raw(even(u), k), o, out);
    const g = put(kind, sweep((u, v, out) => flat(u, Math.min(1, v * 1.12), off + (v > .89 ? thick * (1 - ((v - .89) / .11) ** 2) ** .5 - (v > .99 ? .012 : 0) : thick + puff * (1 - (v / .89) ** 2)), out), 56, 12, true), tone, plain ? 0 : w * 1.6, h * 1.6), at = g.attributes.uv;
    if (plain) for (let i = 0; i < at.count; i++) at.setXY(i, ...plain(...raw(even(at.getX(i)), Math.min(1, at.getY(i) * 1.12))));
    return (u, k = .86, o = off + thick + .003, out = new V3()) => flat(u, k, o, out);
  };
  /** One stroke of a chenille letter: a fat soft thread with round ends */
  const stroke = (lie, a, b, w, high, off) => sweep((u, v, out) => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-4, dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long, s = u * (long + 2 * w) - w, over = s < 0 ? -s / w : s > long ? (s - long) / w : 0, ring = Math.sqrt(Math.max(0, 1 - over * over)), q = -v * Math.PI, side = Math.cos(q) * w * ring, k = clamp(s, 0, long) + Math.sign(s - long / 2) * over * w * (over > 0 ? 1 : 0);
    return lie(a[0] + dx * k + dy * side, a[1] + dy * k - dx * side, off + high * ring * Math.sqrt(Math.abs(Math.sin(q))) - (over > .98 ? .004 : 0), out);
  }, Math.max(8, Math.round((Math.hypot(b[0] - a[0], b[1] - a[1]) + 2 * w) / .014)), 8);
  /** The same thread laid in a ring */
  const ring = (lie, points, w, high, off) => { const line = new THREE.CatmullRomCurve3(points.map(([x, y]) => new V3(x, y, 0)), true, 'catmullrom', .35), p = new V3(), d = new V3(); return sweep((u, v, out) => { line.getPoint(u, p); line.getTangent(u, d); const q = -v * Math.PI, side = Math.cos(q) * w; return lie(p.x + d.y * side, p.y - d.x * side, off + high * Math.sqrt(Math.abs(Math.sin(q))), out); }, 40, 8, true); };
  const letter = (lie, x0, y0, k, turn, lines, inner, outer, w = .16) => {
    const co = Math.cos(turn) * k, si = Math.sin(turn) * k, go = ([x, y]) => [x0 + x * co - y * si, y0 + x * si + y * co];
    if (lines.ring) { put('felt', ring(lie, lines.ring.map(go), (w + .085) * k, .008, .002), outer, 1, .3); put('felt', ring(lie, lines.ring.map(go), w * k, .021, .007), inner, 1.4, .3); return; }
    for (const [a, b] of lines) { if (outer) put('felt', stroke(lie, go(a), go(b), (w + .085) * k, .008, .002), outer, .3, .3); put('felt', stroke(lie, go(a), go(b), w * k, .021, .007), inner, .5, .5); }
  };
  /** A sleeve that moves with the arm. y runs down the arm, from `open` to the shoulder, where it closes inside the body */
  const sleeve = (kind, tone, { open, wide, full, far = .070, shape = 0, map }) => {
    const point = (side) => (a, v, out, extra = 0) => {
      const y = lerp(open, .245, v), close = clamp((y - .085) / .16, 0, 1), r = (wide + full * Math.sin(Math.PI * Math.min(1, .10 + v * .95)) + shape * Math.sin(v * 17 + 1.4 * Math.cos(a)) * Math.sin(Math.PI * Math.min(1, v * 1.2)) ** 2) * Math.sqrt(Math.max(0, 1 - close ** 2.2)) + extra;
      return out.set(r * Math.sin(a) - side * far * Math.max(0, (y + .03) / .27) ** 1.4, y, r * .93 * Math.cos(a));
    };
    c.arms.forEach((arm, i) => {
      const p = point(arm.side), g = sweep((u, v, out) => p(u * TAU, v, out), 40, 26, true);
      put(kind, map?.(g, arm) ?? g, tone, map ? 0 : .8, .4, 'arm' + i);
    });
    /** A cuff: a round band about the arm at that height; stripes(k) gives its colour from its lower edge (-1) to its upper one (1) */
    const lift = (g, arm) => map?.(g, arm) ?? g, cuff = (k, y, tall, thick, stripes) => c.arms.forEach((arm, i) => {
      const p = point(arm.side), v0 = (y - open) / (.245 - open);
      put(k, lift(sweep((u, v, out) => { const a = ringAt(v), co = Math.cos(a), e = across(v); p(u * TAU, v0, out, thick * (co > 0 ? co ** .5 : co)); out.y = y + tall * e; return out; }, 44, ROWS, true, (u, v) => stripes(across(v))), arm), null, map ? 0 : .9, tall * 3, 'arm' + i);
    });
    const seam = (y, tone2, n = 26) => c.arms.forEach((arm, i) => { const p = point(arm.side), v0 = (y - open) / (.245 - open); put('thread', stitches((u, out) => p(u * TAU, v0, out, .002), n, .0036, 5, 3), tone2, 0, 0, 'arm' + i); });
    return { point, cuff, seam };
  };
  /** Your own words, or a picture, on a small see-through sheet over the cloth */
  const words = (y0, phi0, wide, tall, layers, off = .006) => {
    // a first small try tells how wide the letters really come out: every font and language is different
    const guess = printBox(layers), span = (guess.right - guess.left) * 2.4, px0 = 640 / span, y1 = (guess.top + guess.bottom) / 2 * px0, tryOut = document.createElement('canvas');
    tryOut.width = 640; tryOut.height = Math.ceil((guess.top - guess.bottom) * 2.4 * px0);
    const x0 = tryOut.getContext('2d', { willReadFrequently: true }), draw = (x, cx, cy, k) => paintPrint(x, layers, { cx, cy, sx: k, sy: k, cloth: color, from: item.color });
    draw(x0, 320, tryOut.height / 2 + y1, px0);
    const seen = x0.getImageData(0, 0, 640, tryOut.height).data; let l = 640, r = 0, t = tryOut.height, b = 0;
    for (let i = 3, n = 0; i < seen.length; i += 4, n++) if (seen[i] > 20) { const x = n % 640, y = (n / 640) | 0; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    if (r <= l) return;
    const k = Math.min(1, wide * .96 * px0 / (r - l + 1), tall * .94 * px0 / (b - t + 1)), cv = document.createElement('canvas'), px = 1024 / wide * k;
    cv.width = 1024; cv.height = Math.round(tall * 1024 / wide);
    draw(cv.getContext('2d'), 512 + (320 - (l + r + 1) / 2) / px0 * px, cv.height / 2 + (tryOut.height / 2 + y1 - (t + b + 1) / 2) / px0 * px, px);
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; map.userData.owned = true;
    const lie = sheet(y0, phi0), m = new THREE.Mesh(sweep((u, v, out) => lie((u - .5) * wide, (v - .5) * tall, off, out), 40, 12), new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.renderOrder = 2; m.receiveShadow = true; m.userData.noShadow = true; c.acc.add(m);
  };
  const text = String(c.opts.shirtText || '').trim().slice(0, 16), behind = c.opts.shirtTextAt === 'back';
  /** With something on the back the hood lies flat, and under a scarf there is no collar to see */
  const load = ON_BACK.includes(c.opts.neck) || !!c.opts.wings, wrapped = ['scarf', 'bandana'].includes(c.opts.neck);

  const roll = SEW[item.cut]({ look: T0, c, kit, item, color, main, own, low, neck, room, size, widest, on, at, frame, sheet, put, path, tube, sew, band, patch, letter, sleeve, words, text, behind, load, wrapped, sweep });

  for (const [to, kinds] of Object.entries(cloth)) for (const [kind, list] of Object.entries(kinds)) {
    const m = new THREE.Mesh(joined(list), (stuff[kind].made ??= stuff[kind]()));
    m.castShadow = kind !== 'thread'; m.receiveShadow = true;
    (to === 'acc' ? c.acc : c.arms[+to.slice(3)].pv.children[0]).add(m);
  }
  // what is worn over it (a strap, a scarf) asks how far it stands off the body there
  const spot = new V3();
  c.clothOver = (y, phi) => {
    const n = neck(phi), h = clamp(y, low, n), off = Math.hypot(on(h, phi, 0, spot).x, spot.z) - c.radiusAt(h);
    return (off + (roll || .03) * smoothstep(y, n - .10, n)) * (1 - smoothstep(y, n + .07, n + .16));
  };
}

// ---------- the print of the beach shirt ----------
/** The colours of the print, from the colour of the shirt: flowers that stand out from it, and leaves that lie back in it */
function beachColors(base) {
  const h = {}; base.getHSL(h);
  const pale = h.l > .74, dark = h.l < .30, grey = h.s < .16, hot = !grey && (h.h < .075 || h.h > .90), yellow = !grey && h.h >= .075 && h.h < .20;
  const leaf = grey ? new THREE.Color(pale ? '#4fb3a4' : '#3f8f86') : yellow || hot ? new THREE.Color(yellow ? '#2f9e8f' : '#a8263a') : base.clone().offsetHSL(.015, .05, dark ? .10 : -.13);
  return { base, leaf, leaf2: yellow ? new THREE.Color('#f08a3c') : leaf.clone().offsetHSL(.02, 0, dark ? .08 : .07), bloom: pale ? '#ff7a6b' : '#fffaf0', heart: pale ? '#d93a55' : '#ff6f7d', bloom2: hot ? '#ffd15c' : yellow ? '#f4506a' : '#ff8a73', heart2: hot ? '#ff8a3c' : '#c92f56', small: hot || pale ? '#ffc23f' : '#ffd95e', edge: base.clone().offsetHSL(0, .02, dark ? .12 : -.10), ink: `#${leaf.clone().multiplyScalar(.55).getHexString()}`, key: base.getHexString() };
}
const css = (q) => (typeof q === 'string' ? q : `#${q.getHexString()}`);
/** A piece of the print that repeats without an end. What reaches over one edge comes in again at the other */
function printed(paint) {
  const N = 1024, cv = document.createElement('canvas'), x = cv.getContext('2d');
  cv.width = cv.height = N;
  x.fillStyle = css(paint.base); x.fillRect(0, 0, N, N); x.lineCap = x.lineJoin = 'round';
  const all = (px, py, turn, k, draw) => { for (const a of [-N, 0, N]) for (const b of [-N, 0, N]) { if (Math.abs(px + a - N / 2) > N / 2 + 330 * k || Math.abs(py + b - N / 2) > N / 2 + 330 * k) continue; x.save(); x.translate(px + a, py + b); x.rotate(turn); x.scale(k, k); draw(); x.restore(); } };
  /** A palm leaf that grows up from its stalk */
  const palm = (tone, light) => () => {
    x.strokeStyle = x.fillStyle = css(tone);
    for (let i = 0; i < 11; i++) for (const s of [-1, 1]) { const y = 110 - i * 30, long = 150 * Math.sin(Math.PI * (.16 + .74 * i / 11)) ** .8, a = -.45 - .05 * i; x.save(); x.translate(0, y); x.rotate(s * (1.45 + a * .55)); x.beginPath(); x.moveTo(-9, 0); x.quadraticCurveTo(-17, -long * .5, s * 4, -long); x.quadraticCurveTo(17, -long * .5, 9, 0); x.fill(); x.restore(); }
    x.lineWidth = 7; x.strokeStyle = css(light); x.beginPath(); x.moveTo(0, 190); x.quadraticCurveTo(6, 0, 0, -205); x.stroke();
  };
  /** Hibiscus: five wide petals with a wavy edge, a dark heart and the long stamen */
  const hibiscus = (petal, heart) => () => {
    for (let i = 0; i < 5; i++) {
      x.save(); x.rotate(i * TAU / 5);
      const g = x.createRadialGradient(0, 0, 14, 0, 0, 168); g.addColorStop(0, css(heart)); g.addColorStop(.26, css(heart)); g.addColorStop(.52, css(petal)); g.addColorStop(1, css(petal));
      x.beginPath(); x.moveTo(-14, 0); x.bezierCurveTo(-70, -34, -112, -92, -78, -132); x.bezierCurveTo(-62, -156, -46, -138, -34, -152); x.bezierCurveTo(-18, -172, 6, -150, 22, -160); x.bezierCurveTo(44, -170, 56, -146, 72, -138); x.bezierCurveTo(106, -112, 66, -40, 14, 0); x.closePath();
      x.fillStyle = g; x.fill(); x.strokeStyle = css(heart); x.globalAlpha = .34; x.lineWidth = 4; x.stroke(); x.globalAlpha = .26; x.lineWidth = 3.4; for (const a of [-34, 0, 32]) { x.beginPath(); x.moveTo(a * .2, -34); x.quadraticCurveTo(a * .9, -80, a * 1.2, -124); x.stroke(); }
      x.globalAlpha = 1; x.restore();
    }
    x.strokeStyle = css(paint.small); x.lineWidth = 11; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(34, -30, 62, -84); x.stroke(); x.fillStyle = css(paint.small); for (const [a, b] of [[62, -92], [48, -80], [76, -78], [44, -62], [68, -60], [56, -104]]) { x.beginPath(); x.arc(a, b, 8.5, 0, TAU); x.fill(); }
  };
  /** The small flower of a garland */
  const plumeria = () => { for (let i = 0; i < 5; i++) { x.save(); x.rotate(i * TAU / 5); const g = x.createLinearGradient(0, 0, 0, -78); g.addColorStop(0, css(paint.small)); g.addColorStop(.55, css(paint.bloom)); x.fillStyle = g; x.beginPath(); x.ellipse(9, -42, 25, 40, .30, 0, TAU); x.fill(); x.restore(); } };
  for (const [a, b, r, k, q] of [[190, 330, -.5, 1.05, 0], [470, 150, .9, .95, 1], [860, 300, .35, 1.0, 0], [640, 560, -1.1, 1.0, 1], [330, 760, 2.4, 1.05, 0], [900, 780, 2.9, 1.0, 1], [60, 960, 1.2, .9, 1], [600, 960, -.2, .95, 0]]) all(a, b, r, k, q ? palm(paint.leaf2, paint.base) : palm(paint.leaf, paint.base));
  for (const [a, b, r, k, q] of [[250, 210, .3, 1.02, 0], [760, 420, -.4, 1.02, 1], [380, 660, 1.3, .92, 1], [850, 900, .8, 1.0, 0]]) all(a, b, r, k, q ? hibiscus(paint.bloom2, paint.heart2) : hibiscus(paint.bloom, paint.heart));
  for (const [a, b, r, k] of [[560, 250, .2, .92], [90, 560, 1, .86], [620, 760, 2, .92], [990, 610, .6, .78], [130, 840, 1.4, .80], [540, 60, .8, .74]]) all(a, b, r, k, plumeria);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8; map.userData.owned = true;
  return map;
}
/** The weave of cotton at the size of the print */
let weave; const loose = (textileMap) => { if (!weave) { weave = textileMap('cotton').clone(); weave.repeat.set(1.1, 1.4); weave.needsUpdate = true; } return weave; };

const FABRIC = {
  rain: (map) => ({ bumpMap: map('drill'), bumpScale: .10, roughness: .50, clearcoat: .34, clearcoatRoughness: .42, sheen: .20 }),
  varsity: (map) => ({ bumpMap: map('fleece'), bumpScale: .16, roughness: .92, sheen: .55 }),
  camp: (map) => ({ bumpMap: map('cotton'), bumpScale: .22, roughness: .86, sheen: .35 }),
};

const SEW = {
  /** A raincoat: a warm lining that shows in the hood and in the cuffs, wooden toggles on cords, a yoke over the shoulders and big pockets */
  rain(T) {
    const { c, item, main, own, low, neck, room, size, on, at, frame, sheet, put, path, tube, sew, band, patch, sleeve, words, text, behind, load, wrapped, sweep, color } = T;
    const lining = own ? mix(main, '#fff1e2', .70) : new THREE.Color(item.trim), deep = main.clone().offsetHSL(0, .02, -.075), light = main.clone().offsetHSL(0, 0, .030), thread = mix(main, '#ffe9d6', .58), top = (phi) => neck(phi);
    put('main', sweep((u, v, out) => { const phi = (u - .5) * TAU; return on(lerp(low, top(phi), v), phi, 0, out); }, 120, 30, true), main, 5.2, .8);
    put('main', band(() => low + .012, .026, .013, { around: 120 }), main, 5.2, .1);
    sew(120, (u, out) => on(low + .056, u * TAU, .003, out), thread);
    // the front laps over; three toggles hold it
    const w = .086 * size;
    put('main', sweep((u, v, out) => { const x = u * 2 - 1; return sheet(low + room / 2, 0)(x * w, lerp(-room / 2 - .012, room / 2 - .006, v), .003 + .017 * slab(x), out); }, 22, 28), light, .16, .5);
    for (const s of [-1, 1]) sew(Math.round(room / .021), (u, out) => sheet(low + room / 2, 0)(s * w * .78, lerp(-room / 2 + .03, room / 2 - .03, u), .021, out), thread);
    // the yoke lies over the shoulders like a small cape
    const fall = (phi) => lerp(.150, .235, (.5 - .5 * Math.cos(phi)) ** 1.5) * lerp(.8, 1, size), edge = w / (c.radiusAt(neck(0)) + .05) - .004;
    const yoke = (phi, v, out, more = 0) => on(neck(phi) - fall(phi) * (1 - v), phi, .003 + .013 * Math.sqrt(Math.min(1, v * 14)) + more, out);
    put('main', sweep((u, v, out) => yoke(lerp(edge, TAU - edge, u), v, out), 112, 12), light, 5.2, .25);
    sew(104, (u, out) => yoke(lerp(edge + .05, TAU - edge - .05, u), .13, out, .002), thread);
    // pockets with a flap
    const py = low + room * .315, pw = .285 * size, ph = .215 * size, px = .345 * size + .06, phi = px / (c.radiusAt(py) + .05);
    for (const s of [-1, 1]) {
      const rim = patch('main', main, py, s * phi, pw, ph, { puff: .018, thick: .010 });
      sew(34, (u, out) => rim(u, .87, .017, out), thread);
      const flap = patch('main', light, py + ph * .44, s * phi, pw * 1.12, .078 * size, { off: .024, thick: .013, puff: .006, square: .5 });
      sew(26, (u, out) => flap(u, .80, .041, out), thread);
      put('hard', sphereGeo(1, 18, 12).scale(.0165, .0165, .009).applyMatrix4(frame(py + ph * .42, s * phi, .046)), '#f0cf9a');
    }
    // behind: a pleat down the middle and a half belt with two buttons
    if (!load && !(text && behind)) {
      const by = lerp(low, neck(Math.PI), .40), B = sheet(by, Math.PI), k = lerp(.8, 1, size);
      for (const s of [-1, 1]) sew(Math.round((by - low) / .024), (u, out) => on(lerp(low + .07, by - .04, u), Math.PI + s * .022, .003, out), thread);
      const rim = patch('main', light, by, Math.PI, .46 * k, .080 * k, { off: .006, thick: .014, puff: .004, square: .34 });
      sew(54, (u, out) => rim(u, .86, .0225, out), thread);
      for (const s of [-1, 1]) { const m = frame(by, Math.PI + s * .165 * k / c.radiusAt(by), .026); put('hard', sphereGeo(1, 20, 12).scale(.0225, .0225, .010).applyMatrix4(m), '#b77a47'); put('hard', torusGeo(.0175, .0036, 8, 24).translate(0, 0, .006).applyMatrix4(m), '#8f5a31'); }
    }
    // toggles
    const n = room > .42 ? 3 : 2, cord = '#f3dfc0', wood = '#b77a47';
    for (let i = 0; i < n; i++) {
      const y = lerp(low + room * (n === 3 ? .19 : .30), neck(0) - .072 * size - .012, i / (n - 1)), lie = sheet(y, 0), k = size * 1.28, out = .030;
      for (const s of [-1, 1]) {
        patch('leather', '#c08552', y, s * .118 * k / (c.radiusAt(y) + .05), .066 * k, .060 * k, { off: .014, thick: .010, puff: .004, square: .62 });
        const loop = s < 0 ? [[-.118, 0], [-.060, .017], [.010, .021], [.034, 0], [.010, -.021], [-.060, -.017]] : [[.122, 0], [.080, .010], [.022, .010], [.004, 0], [.022, -.010], [.080, -.010]];
        put('thread', tube(loop.map(([x, h]) => lie(x * k, h * k, out + (Math.abs(x) < .05 ? .010 : 0))), .0072 * k, true, 40), cord);
      }
      const m = frame(y, .012, out + .016);
      put('hard', capsuleGeo(.0195 * k, .076 * k, 6, 16).rotateZ(Math.PI / 2 - .10).applyMatrix4(m), wood);
      for (const s of [-1, 1]) put('hard', torusGeo(.0200 * k, .0030 * k, 6, 20).rotateY(Math.PI / 2).translate(s * .026 * k, 0, 0).rotateZ(-.10).applyMatrix4(m), '#8f5a31');
    }
    // the hood lies on the shoulders: close round the neck in front, a soft bag behind, and its lining shows
    const flat = c.opts.neck === 'cape' ? 0 : load ? .30 : 1, back = (phi) => smoothstep(Math.abs(turned(phi)), 1.25, 2.75) * flat;
    const line = (phi) => {
      const b = back(phi), far = Math.abs(turned(phi)), e = .55 + .45 * smoothstep(far, .08, .8), close = far < .0851 ? 0 : Math.min(1, (far - .085) / .11) ** .42;
      return [[.004, -.050 - .070 * b], [(.030 + .060 * b) * e, -.040 - .150 * b], [(.052 + .118 * b) * e, .002 - .065 * b], [(.044 + .110 * b) * e, .042 + .060 * b], [(.026 + .070 * b) * e, .048 + .096 * b], [(.014 + .030 * b) * e, .024 + .040 * b], [.004, .008 - .010 * b], [-.010, .026 + .01 * b]].map(([x, h]) => [lerp(.018, x, close), lerp(.004, h, close)]);
    };
    const hood = (phi, v, out, more = 0) => {
      const L = line(phi), k = clamp(v, 0, 1) * (L.length - 1), i = Math.min(L.length - 2, Math.floor(k)), f = k - i, q = (j, a) => { const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((d) => L[clamp(j + d, 0, L.length - 1)][a]); return .5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3); };
      const off = q(i, 0), y = neck(phi) + q(i, 1), b = back(phi), r = Math.max(c.radiusAt(y), Math.hypot(on(Math.min(y, neck(phi)), phi, 0, out).x, out.z) - .012 - .02 * smoothstep(v, .5, 1)) + off + more + .006 * b * Math.sin(phi * 9) * Math.sin(Math.PI * v);
      return out.set(Math.sin(phi) * r, y, Math.cos(phi) * r);
    };
    if (!wrapped) {
      const a = .085, sides = (u) => lerp(a, TAU - a, u), rim = 3.45 / 7;
      put('main', sweep((u, v, out) => hood(sides(u), v * rim, out), 112, 15), main, 5.2, .3);
      put('main', sweep((u, v, out) => hood(sides(u), lerp(rim, 1, v), out), 112, 14), lining, 5.2, .25);
      put('main', tube(path(72, (u) => hood(sides(u), rim, new V3())), .0135, false, 150), light, 5, .06);
      sew(74, (u, out) => hood(sides(.03 + .94 * u), rim * .80, out, .003), thread);
      if (!load) sew(9, (u, out) => hood(Math.PI, lerp(.05, rim * .74, u), out, .004), thread);
    }
    const arm = sleeve('main', main, { open: -.112, wide: .102, full: .020, shape: .0035 });
    arm.cuff('main', -.094, .034, .016, () => lining); arm.seam(-.036, thread, 24);
    const print = { type: 'text', value: text, font: 'rounded', mine: true };
    if (text && behind) words(lerp(low + .07, neck(Math.PI) - fall(Math.PI), .50), Math.PI, .95, .24 * lerp(.8, 1, size), [{ ...print, size: .15 }]);
    else if (text) words(py - ph * .13, phi, pw * .74, ph * .42, [{ ...print, size: .075 }], .032); // stitched on the pocket, under its flap
    return load ? .03 : .05;
  },

  /** A college jacket: a wool body that is worn open over a white tee, pale leather sleeves, striped knit at the neck, the hem and the hands, and letters of chenille */
  varsity(T) {
    const { c, item, main, own, low, neck, room, size, on, at, frame, sheet, put, path, tube, sew, band, patch, letter, sleeve, words, text, behind, wrapped, sweep, color } = T;
    const cream = new THREE.Color(item.trim), hsl = {}; main.getHSL(hsl);
    const pale = hsl.l > .72, red = hsl.s > .25 && (hsl.h < .055 || hsl.h > .90), bright = new THREE.Color(red && !pale ? '#ffc94a' : '#f0563f'), ink = pale ? new THREE.Color('#27457f') : cream, /* what is sewn on stands out from the wool */ white = new THREE.Color('#fffaf0'), thread = mix(main, '#fff0d8', .55);
    const open = (y) => lerp(.100, .205, smoothstep((y - low) / room, .15, 1.05)) * .80 / c.radiusAt(neck(0)); // how far each front stands from the middle
    // the tee inside
    put('thread', sweep((u, v, out) => { const phi = (u - .5) * 1.15; return c.surface(lerp(low - .018, neck(phi) + .010, v), phi, .014 + .004 * Math.cos(phi * 14) * (1 - v), out); }, 30, 22), white);
    put('rib', sweep((u, v, out) => { const phi = (u - .5) * 1.15, a = -v * TAU; return c.surface(neck(phi) + .004 + .020 * Math.sin(a), phi, .012 + .013 * Math.max(-.3, Math.cos(a)), out); }, 40, 12, false), white, 1.4, .1);
    // the wool
    const from = (y) => open(y), side = (u, y) => lerp(from(y), TAU - from(y), u), foot = low + .070;
    put('main', sweep((u, v, out) => { let y = low + v * room, phi = side(u, y); y = lerp(foot - .02, neck(phi), v); return on(y, side(u, y), 0, out); }, 132, 34), main, 5.2, .7);
    // striped knit
    const stripes = (k) => (Math.abs(Math.abs(k) - .34) < .150 ? ink : main), hemOpen = open(low + .03);
    put('rib', band(() => low + .036, .046, .017, { from: hemOpen - .01, to: TAU - hemOpen + .01, lift: -.006, around: 170, color: stripes }), null, 21, .1);
    const collarOpen = open(neck(0)) - .015;
    if (!wrapped) put('rib', sweep((u, v, out) => {
      const phi = lerp(collarOpen, TAU - collarOpen, u), a = ringAt(v), co = Math.cos(a), end = ending(u, 50), h = neck(phi) + .012 + .046 * end * across(v);
      const r = Math.max(c.radiusAt(h) + .022, Math.hypot(on(Math.min(h, neck(phi)), phi, 0, out).x, out.z) - .010) + .016 * end * (co > 0 ? co ** .5 : co);
      return out.set(Math.sin(phi) * r, h, Math.cos(phi) * r);
    }, 170, ROWS, false, (u, v) => stripes(across(v))), null, 20, .1);
    // both fronts end in a band with snaps
    for (const s of [-1, 1]) {
      const strip = (x, v, off, out) => { const y = lerp(low + .072, neck(open(neck(0))) - .014, v); return on(y, s * (open(y) + .034 / c.radiusAt(y) * (1 + x)), off, out); };
      put('main', sweep((u, v, out) => { const x = u * 2 - 1; return strip(x, v, -.002 + .018 * slab(x), out); }, 16, 26), main.clone().offsetHSL(0, 0, .022), .1, .5);
      sew(Math.round(room / .022), (u, out) => strip(.72, lerp(.03, .97, u), .0165, out), thread, .0032);
      const n = room > .36 ? 4 : 3;
      for (let i = 0; i < n; i++) { const y = lerp(low + .115, neck(0) - .045, i / (n - 1)), m = frame(y, s * (open(y) + .034 / c.radiusAt(y)), .018); put('metal', torusGeo(.0150, .0042, 8, 24).applyMatrix4(m), '#e9e4da'); put('hard', sphereGeo(1, 16, 10).scale(.0128, .0128, .0075).applyMatrix4(m), s > 0 ? cream : mix(cream, '#7b6f66', .55)); }
    }
    // slanted pockets with leather lips
    const py = low + .070 + room * .165;
    for (const s of [-1, 1]) { const w = .175 * size, rim = patch('leather', cream, py, s * .60, .044 * size, w, { turn: s * -.62, thick: .012, puff: .004, off: .002 }); sew(20, (u, out) => rim(u, .70, .0175, out), mix(cream, '#a07a55', .5), .0028); }
    // the letter on the heart, a star across from it
    const hy = low + .070 + (neck(.45) - low - .070) * .66, k = .088 * size, lie = sheet(hy, .54), F = [[[-.62, -1], [-.62, 1]], [[.62, -1], [.62, 1]], [[-.62, 0], [.62, 0]], [[-.86, 1], [-.38, 1]], [[.38, 1], [.86, 1]], [[-.86, -1], [-.38, -1]], [[.38, -1], [.86, -1]]];
    if (text && !behind) words(hy, .56, .34 * size, .13 * size, [{ type: 'text', value: text, font: 'block', size: .085, mine: true, color: `#${ink.getHexString()}`, outline: `#${bright.getHexString()}` }]);
    else letter(lie, 0, 0, k, -.04, F, ink, bright, .20);
    const star = (y, phi, r, turn, tone) => { put('felt', pillow(starShape(r * 1.24), .007, 50).rotateZ(turn).applyMatrix4(frame(y, phi, .002)), ink); put('felt', pillow(starShape(r), .016, 50).rotateZ(turn).applyMatrix4(frame(y, phi, .007)), tone); };
    star(hy + .004, -.54, .062 * size, .14, bright);
    // the back: the name in an arch, a star under it
    const mid = lerp(low + .075, neck(Math.PI), .56), B = sheet(mid, Math.PI);
    if (text && behind) words(mid + .02, Math.PI, .98, .26, [{ type: 'text', value: text, font: 'block', size: .15, arc: .3, mine: true, color: `#${ink.getHexString()}`, outline: `#${bright.getHexString()}` }]);
    else {
      const h = .084 * lerp(.8, 1, size), O = [[-.62, .5], [-.62, -.5], [-.24, -1], [.24, -1], [.62, -.5], [.62, .5], [.24, 1], [-.24, 1]], ring = { ring: O }, L = [[[-.5, 1], [-.5, -1]], [[-.5, -1], [.55, -1]]], E = F.slice(0, 3);
      [E, ring, L, L, ring].forEach((lines, i) => { const x = i - 2, a = -x * .115; letter(B, x * .168 * h / .07, .075 - .021 * x * x, h, a, lines, ink, bright, .20); });
    }
    star(mid - (text && behind ? .15 : .125), Math.PI, .066 * lerp(.8, 1, size), 0, bright);
    const arm = sleeve('leather', cream, { open: -.104, wide: .100, full: .026, shape: .004 });
    arm.cuff('rib', -.082, .036, .012, stripes); arm.seam(-.030, mix(cream, '#a07a55', .45), 24);
    return .05;
  },

  /** A beach shirt: hibiscus and palm leaves all over, a collar that lies open, coconut buttons and wide short sleeves */
  camp(T) {
    const { c, item, main, own, low, neck, room, size, widest, look, on, at, frame, sheet, put, path, tube, sew, band, patch, sleeve, words, text, behind, wrapped, sweep, color } = T;
    const paint = beachColors(main), tile = .74; look.print = paint;
    /** The print has one size on every part: where a place on the cloth lies in the pattern */
    const lay = (g, f) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const [a, b] = f(uv.getX(i), uv.getY(i)); uv.setXY(i, a / tile, b / tile); } return g; }, white = new THREE.Color('#ffffff');
    const yb = neck(0) - .175 * size, spread = .290, open = (y) => spread * smoothstep(y, yb - .01, neck(0) + .02) ** .9, side = (u, y) => lerp(open(y), TAU - open(y), u);
    const level = (u, v) => { let y = lerp(low, neck(0), v); return lerp(low, neck(side(u, y)), v); };
    put('print', lay(sweep((u, v, out) => { const y = level(u, v); return on(y, side(u, y), 0, out); }, 144, 40), (u, v) => { const y = level(u, v); return [side(u, y) * widest, y]; }), white);
    // one front lies over the other, down to the hem
    const w = .050 * size, plain = paint.base.clone().offsetHSL(0, 0, -.02), thread = mix(paint.base, '#fff4e0', .55);
    put('print', lay(sweep((u, v, out) => sheet(low + room / 2, 0)((u * 2 - 1) * w, lerp(-room / 2 - .010, yb - low - room / 2 + .02, v), .002 + .011 * slab(u * 2 - 1), out), 16, 24), (u, v) => [(u * 2 - 1) * w, lerp(low, yb, v)]), white);
    sew(Math.round((yb - low) / .020), (u, out) => sheet(low, 0)(w * .74, lerp(.03, yb - low, u), .014, out), thread, .0032);
    put('print', lay(band(() => low + .010, .020, .010, { around: 144 }), (u, v) => [u * TAU * widest, low + .010 + .020 * across(v)]), white);
    sew(120, (u, out) => on(low + .042, u * TAU, .003, out), thread, .0032);
    // coconut buttons
    for (let i = 0; i < 3; i++) { const m = frame(lerp(low + .075, yb - .012, i / 2), 0, .013), r = .0225 * size; put('hard', sphereGeo(1, 22, 14).scale(r, r, r * .42).applyMatrix4(m), '#8a5a38'); put('hard', torusGeo(r * .80, r * .17, 8, 26).translate(0, 0, r * .28).applyMatrix4(m), '#a9744a'); for (const s of [-1, 1]) put('hard', sphereGeo(r * .15, 8, 6).translate(s * r * .28, 0, r * .42).applyMatrix4(m), '#3d2417'); }
    // the collar lies open: a roll round the neck that falls on the shoulders, and below it the turned-out corner of each front
    if (!wrapped) {
      const n0 = open(neck(0)) - .02, leaf = (u, v, out, more = 0) => {
        const k = u * 2 - 1, s = 1 - Math.abs(k), corner = Math.exp(-((s / .115) ** 2)), t = clamp((v - .26) / .74, 0, 1), phi = Math.PI + k * (Math.PI - n0 - .075 * t * corner), n = neck(phi), fall = (.100 + .022 * corner) * lerp(.82, 1, size);
        const y = v < .26 ? n - .012 + .036 * Math.sin(v / .26 * Math.PI / 2) : n + .024 - fall * t, off = v < .26 ? lerp(-.004, .016, v / .26) : .016 + .016 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - .4 * t) - .006 * t * t;
        const r = Math.max(c.radiusAt(y) + .012, Math.hypot(on(Math.min(y, n), phi, 0, out).x, out.z)) + off + more;
        return out.set(Math.sin(phi) * r, y, Math.cos(phi) * r);
      };
      put('print', lay(sweep((u, v, out) => leaf(u, v, out), 150, 18), (u, v) => [u * TAU * widest + .17, .16 * v]), white);
      const rim = [...path(8, (t) => leaf(0, lerp(.3, 1, t), new V3(), .001)), ...path(60, (t) => leaf(clamp(t, .006, .994), 1, new V3(), .001)), ...path(8, (t) => leaf(1, lerp(1, .3, t), new V3(), .001))];
      put('thread', tube(rim, .0062, false, 170), paint.edge);
      for (const s of [-1, 1]) {
        const from = neck(n0) - .010, lap = (u, v, out, more = 0) => { // u down the fold, v from the fold to the edge
          const y = lerp(from, yb - .016, u), tip = u < .44 ? .25 + .75 * smoothstep(u, .02, .44) : (1 - ((u - .44) / .56) ** 1.15), wide = .125 * size * tip * v, lift = -.070 * size * v * tip * (1 - .75 * u);
          return on(y + lift, s * (open(y) + (wide - .012) / (c.radiusAt(y) + .03)), .010 + .020 * Math.sin(Math.PI * Math.min(1, v * .9 + .12)) * (1 - .5 * u) + more, out);
        };
        put('print', lay(sweep((u, v, out) => lap(u, v, out), 26, 12), (u, v) => [s * .18 * v + .42, .30 * u]), white);
        put('print', lay(tube(path(20, (t) => lap(t, 0, new V3(), -.006)), .013, false, 50), (u, v) => [s * .02 * v + .42, .30 * u]), white); // the fold is round
        put('thread', tube([...path(24, (t) => lap(t, 1, new V3(), .001))], .0058, false, 60), paint.edge);
      }
    }
    // a pocket on the heart
    if (room > .34) {
      const py = low + room * .40, phi = .56, pw = .190 * size, ph = .170 * size, g = patch('print', white, py, phi, pw, ph, { puff: .010, thick: .008, square: .30, point: .020, plain: (x, y) => [(phi * widest + x) / tile, (py + y) / tile] });
      sew(36, (u, out) => g(u, .84, .0125, out), thread, .0030);
    }
    const arm = sleeve('print', white, { open: -.022, wide: .112, full: .016, far: .066, shape: .002, map: (g, a) => lay(g, (u, v) => [a.side * 1.5 * widest + u * .70, .55 + .28 * v]) });
    arm.cuff('print', -.012, .020, .011, () => white); arm.seam(.022, thread, 28);
    if (text) words(behind ? lerp(low, neck(Math.PI), .52) : low + room * .30, behind ? Math.PI : -.50, behind ? .95 : .38 * size, behind ? .24 : .13, [{ type: 'text', value: text, font: 'script', size: behind ? .16 : .095, mine: true, color: '#fffdf6', outline: paint.ink }]);
    return .04;
  },
};

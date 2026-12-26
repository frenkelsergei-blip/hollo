// Home: hollo-engine, characters/ballcap.ts. Change it there; the app and the games bring it over.
// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.
// @ts-nocheck — plain JS on the Companion's own rig, like companion.ts
/**
 * The baseball cap, sewn the way a real one is: six cloth panels that belly out between their seams, two
 * rows of stitches along each seam, an eyelet in every panel, a covered button on top, a curved peak with
 * rows of stitching and a piped edge, and at the back an arched opening with a strap and a buckle.
 * Every point of it is reckoned from the head it sits on, so it fits each body; ears come out through holes.
 */
import * as THREE from 'three';
import { fineness, sphereGeo, torusGeo, tubeGeo } from './geo';
import { joined, tinted } from './trims';
import { contrast, paintPrint, printBox } from './wardrobe';

const TAU = Math.PI * 2, PANEL = TAU / 6;
const { smoothstep, clamp, lerp } = THREE.MathUtils;
const V3 = THREE.Vector3;
/** The opening at the back: half its width (an angle), and its height */
const GAP = 0.45, ARCH = 0.2;
/** How wide the head is where the edge of a small cap lies */
const SMALL = 0.38;

/** Where a cap sits on this head: the height and radius of its edge, and how high it stands */
export function capFit(c, big) {
  const { H } = c.shape;
  // the big one covers the head down to the brow, the small one is perched on top, between the ears.
  // fine: how much smaller than on a big cap the parts are that are sewn on
  const y0 = big ? Math.max(c.faceY + 0.3, 0.7 * H) : Math.max(c.faceY + 0.34, c.headTopAt(SMALL));
  const r0 = c.radiusAt(y0) + (big ? 0.03 : 0.022);
  return { y0, r0, top: y0 + (big ? Math.max(H + 0.13 - y0, r0 * 0.88) : Math.max(H + 0.13 - y0, r0 * 1.02)), reach: big ? 0.17 + 0.36 * r0 : 0.29, fine: Math.min(1, r0 / 0.57) };
}

/** Where an angle falls in its panel: 0 in the middle, a seam at -.5 and .5. One panel looks straight ahead, so a sign on it is not cut by a seam. */
const inPanel = (phi) => THREE.MathUtils.euclideanModulo(phi / PANEL + 0.5, 1) - 0.5;
/** How far an angle is from the middle of the back */
const behind = (phi) => Math.abs(THREE.MathUtils.euclideanModulo(phi, TAU) - Math.PI);

function pattern(c, big) {
  const fit = capFit(c, big), { y0, top, r0, reach, fine } = fit, lift = big ? 0.03 : 0.022;
  /** The edge: a little higher over the brow, lower at the nape */
  const edge = (phi) => y0 + (Math.cos(phi) > 0 ? 0.03 : 0.05) * fine * Math.cos(phi);
  const hem = (phi) => c.radiusAt(edge(phi)) + lift;
  const ey = (front) => lerp(1, 0.94, front);
  /** A point of the crown: up from 0 at the edge to 1 at the button */
  const crown = (phi, up, out, off = 0) => {
    const front = 0.5 + 0.5 * Math.cos(phi), th = up * Math.PI / 2, b = edge(phi);
    const y = b + (top - b) * Math.sin(th) ** ey(front);
    // the front panels stand up, the back ones lean in
    let r = hem(phi) * Math.cos(th) ** lerp(0.92, 0.76, front); // near 1 the top is round, far below it flat
    const across = inPanel(phi), from = (0.5 - Math.abs(across)) * PANEL * r;
    off += 0.017 * fine * Math.cos(Math.PI * across) * Math.sin(Math.PI * Math.min(1, up * 1.1 + 0.05)) - 0.0085 * fine * Math.exp(-((from / 0.0125) ** 2)) * smoothstep(1 - up, 0, 0.12);
    if (y < c.shape.H) r = Math.max(r, c.radiusAt(y) + 0.026);
    r += off * Math.cos(th * 0.9);
    return out.set(r * Math.sin(phi), y + off * Math.sin(th * 0.9), r * Math.cos(phi));
  };
  /** Where the crown begins: at the edge, or over the arch at the back */
  const start = (phi) => {
    const d = behind(phi) / GAP;
    if (d >= 1) return 0;
    const high = ARCH * (r0 / 0.57) * (1 - d ** 2.4) ** 0.55;
    return (Math.asin(Math.min(1, (high / (top - edge(phi))) ** (1 / ey(0.5 + 0.5 * Math.cos(phi))))) * 2) / Math.PI;
  };
  const side = 1.2; // the peak goes this far round
  let droop = 0.19;
  /** A point of the peak: u from -1 to 1 across, w from 0 at the crown to 1 at its rim */
  const peak = (u, w, out, off = 0) => {
    const phi = u * side, r = hem(phi) - 0.012, long = reach * (1 - Math.abs(u) ** 2.5) ** 0.62;
    const x = r * Math.sin(phi) * (1 + 0.05 * w * (1 - u * u)), bend = (x / r0) ** 2;
    const z = r * Math.cos(phi) + long * w;
    const y = edge(phi) + 0.012 - 0.10 * long * w - 0.06 * w * w * (long / reach) - droop * bend * smoothstep(w, 0, 0.9) * (long / reach) ** 0.6;
    return out.set(x, y + off, z);
  };
  // its sides hang as low as this head lets them
  const p = new V3(), free = () => {
    for (let i = 0; i <= 10; i++) for (const w of [0.3, 0.6, 0.85, 1]) {
      peak(i / 10.4, w, p);
      if (p.y < c.headTopAt(Math.hypot(p.x, p.z)) + 0.014) return false;
    }
    return true;
  };
  while (droop > 0.03 && !free()) droop -= 0.02;
  return { ...fit, edge, hem, crown, start, side, peak };
}

export function buildBallCap(c, { sweep, withRim, textileMap }, item, color, big) {
  const cut = pattern(c, big), { r0, top, fine: small, edge, hem, crown, start, side, peak } = cut;
  const main = new THREE.Color(color), light = main.getHSL({}).l, cream = new THREE.Color('#fff4e2');
  const front = item.front && contrast(item.front, color) >= 1.6 ? item.front : color;
  const thread = light > 0.72 ? main.clone().lerp(new THREE.Color('#8a6448'), 0.45) : main.clone().lerp(cream, 0.45);
  const trim = item.trim ? new THREE.Color(item.trim) : light > 0.72 ? main.clone().lerp(new THREE.Color('#b98d68'), 0.45) : cream.clone();
  const fine = fineness(), parts = [], sewing = [];
  const add = (geometry, material) => {
    const m = new THREE.Mesh(geometry, material);
    c.acc.add(m);
    return m;
  };
  // threads of the same size everywhere on the cap
  const woven = (g, wide, high) => {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * wide * 0.8, uv.getY(i) * high * 1.33);
    return g;
  };
  const shaded = (g, own, dark) => {
    const at = g.attributes.position, list = new Float32Array(at.count * 3), p = new V3(), k = new THREE.Color();
    for (let i = 0; i < at.count; i++) {
      k.copy(typeof own === 'function' ? own(p.fromBufferAttribute(at, i), i) : own).multiplyScalar(dark ? dark(p.fromBufferAttribute(at, i), i) : 1);
      list.set([k.r, k.g, k.b], i * 3);
    }
    return g.setAttribute('color', new THREE.BufferAttribute(list, 3));
  };

  // ---- the crown: closer rows of points at the seams, where the cloth dips
  const angle = (u) => {
    const at = u * 6, n = Math.min(5, Math.floor(at)), q = at - n - 0.5;
    return (n + q + 0.105 * Math.sin(TAU * q)) * PANEL;
  };
  const around = fine > 0.9 ? 156 : fine > 0.5 ? 84 : 48, rows = fine > 0.9 ? 32 : fine > 0.5 ? 18 : 12;
  const shell = plain(around, rows, (u, v, out) => {
    const phi = angle(u);
    crown(phi, lerp(start(phi), 1, v), out);
  });
  const frontCol = new THREE.Color(front);
  shaded(shell, (p) => (p.z > 0 && Math.abs(Math.atan2(p.x, p.z)) < PANEL / 2 + 0.001 ? frontCol : main), (p) => {
    const phi = Math.atan2(p.x, p.z), r = Math.hypot(p.x, p.z), up = (p.y - edge(phi)) / (top - edge(phi));
    const from = (0.5 - Math.abs(inPanel(phi))) * PANEL * r;
    return (1 - 0.26 * Math.exp(-((from / 0.014) ** 2)) * smoothstep(r, 0.02, 0.1)) * (0.8 + 0.2 * smoothstep(up, 0, 0.28)) * (p.z > 0 ? 1 - 0.2 * (1 - smoothstep(up, 0, 0.16)) * smoothstep(Math.cos(phi), 0.3, 0.8) : 1);
  });
  woven(shell, TAU * r0, top - cut.y0 + 0.3);
  if (big) c.earHoles([Object.assign(new THREE.Mesh(shell), { matrixWorld: worldOf(c) })], main.clone().offsetHSL(0, 0, light > 0.3 ? -0.08 : 0.06), { y: cut.y0 + 0.36 * (top - cut.y0), lean: 0.55 });
  parts.push(shell);
  // the edge is bound with a tape, all the way round and over the arch
  const bound = Array.from({ length: 120 }, (_, i) => [(i / 120) * TAU, 0]).filter(([phi]) => behind(phi) > GAP * 1.02);
  const arch = Array.from({ length: 29 }, (_, i) => Math.PI - GAP * Math.cos((i / 28) * Math.PI)).map((phi) => [phi, Math.min(start(phi), 1)]);
  bound.splice(bound.findIndex(([phi]) => phi > Math.PI), 0, ...arch);
  const tape = main.clone().multiplyScalar(0.8);
  parts.push(tinted(tubeGeo(new THREE.CatmullRomCurve3(bound.map(([phi, up]) => crown(phi, up, new V3(), 0.002)), true), 200, 0.0125, 8, true), tape));

  // ---- the peak: cloth above and below, one soft edge
  const thick = 0.021, p0 = new V3(), p1 = new V3();
  const layers = fine > 0.9 ? 24 : 14, wide = fine > 0.9 ? 48 : 28;
  const under = main.clone().multiplyScalar(0.72);
  const brim = plain(wide, layers, (u, v, out) => {
    const s = (0.5 - u) * 2 * 0.9995;
    if (v < 0.42) return peak(s, v / 0.42 * 0.985, out, thick / 2);
    if (v > 0.58) return peak(s, (1 - v) / 0.42 * 0.985, out, -thick / 2);
    const a = (0.5 - (v - 0.42) / 0.16) * Math.PI;
    peak(s, 0.985, p0);
    peak(s, 1, p1).sub(p0);
    return out.copy(p0).addScaledVector(p1.lengthSq() > 1e-9 ? p1.normalize() : p1.set(0, 0, 0), Math.cos(a) * thick * 0.5).setY(p0.y + Math.sin(a) * thick / 2 + p1.y * Math.cos(a) * thick * 0.5);
  });
  shaded(brim, (p, i) => ((i % (layers + 1)) / layers > 0.52 ? under : main), (p, i) => {
    const v = (i % (layers + 1)) / layers, w = v < 0.5 ? v / 0.42 : (1 - v) / 0.42;
    return 0.80 + 0.22 * smoothstep(w, 0, 0.35);
  });
  parts.push(woven(brim, r0 * 2, cut.reach * 2.2));
  // a piped edge
  parts.push(tinted(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => {
    const s = Math.sin(((i / 40) - 0.5) * Math.PI) * 0.995;
    peak(s, 0.985, p0);
    peak(s, 1, p1).sub(p0).normalize();
    return p0.clone().addScaledVector(p1, 0.006);
  })), 96, 0.0125, 8), trim));

  // ---- the button and the eyelets
  parts.push(tinted(sphereGeo(0.042 * small, 20, 12).scale(1, 0.52, 1).translate(0, crown(0, 1, new V3()).y + 0.004, 0), trim));
  if (fine > 0.5) {
    const turn = new THREE.Object3D(), out = new V3();
    for (let i = 0; i < 6; i++) {
      const phi = i * PANEL;
      crown(phi, 0.62, turn.position, 0.002);
      crown(phi, 0.62, out, 1).sub(turn.position);
      turn.lookAt(out.add(turn.position));
      turn.updateMatrix();
      if (i === 0) continue; // the front carries the sign
      parts.push(tinted(torusGeo(0.0185 * small, 0.0068 * small, 7, 22).applyMatrix4(turn.matrix), trim), tinted(new THREE.CircleGeometry(0.0165 * small, 14).applyMatrix4(turn.matrix), main.clone().multiplyScalar(0.3)));
    }
  }

  // ---- the strap across the opening, and its buckle
  const belt = (d, k, out, off = 0) => {
    const phi = Math.PI + d, b = edge(phi) + (0.010 + 0.060 * k) * small, r = Math.max(c.radiusAt(b), c.radiusAt(b - 0.05)) + 0.022 - 0.016 * smoothstep(Math.abs(d), GAP - 0.04, GAP + 0.05) + off; // its ends go in behind the cloth
    return out.set(r * Math.sin(phi), b, r * Math.cos(phi));
  };
  const strap = plain(fine > 0.9 ? 28 : 14, 10, (u, v, out) => {
    const a = v * TAU, k = 0.5 + 0.5 * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.45;
    return belt((u - 0.5) * 2 * (GAP + 0.09), k, out, 0.0085 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6);
  });
  parts.push(woven(tinted(strap, main.clone().multiplyScalar(0.88)), 0.5, 0.2));
  const metal = [], ring = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * TAU, q = (t) => Math.sign(t) * Math.abs(t) ** 0.5;
    return belt(0.13 + 0.075 * q(Math.cos(a)), 0.5 + 0.78 * q(Math.sin(a)), new V3(), 0.013);
  });
  metal.push(tubeGeo(new THREE.CatmullRomCurve3(ring, true), 64, 0.0088, 8, true));
  metal.push(tubeGeo(new THREE.LineCurve3(belt(0.13, -0.2, new V3(), 0.016), belt(0.13, 1.2, new V3(), 0.016)), 1, 0.0068, 8));
  add(joined(metal), new THREE.MeshPhysicalMaterial({ color: '#e9b24a', roughness: 0.27, metalness: 0.4, clearcoat: 0.6 })).castShadow = true;

  // ---- stitches: beside every seam, along the edge, in rows on the peak
  if (fine > 0.5) {
    const run = (line, ink = thread, step = 0.031, part = 0.6, r = 0.0033) => {
      const curve = new THREE.CatmullRomCurve3(line), L = curve.getLength(), n = Math.max(1, Math.round(L / step));
      for (let i = 0; i < n; i++) sewing.push(tinted(tubeGeo(new THREE.LineCurve3(curve.getPointAt(i / n), curve.getPointAt((i + part) / n)), 1, r, 5), ink));
    };
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      run(Array.from({ length: 15 }, (_, k) => {
        const up = lerp(0.05, 0.86, k / 14), r = Math.hypot(crown((i + 0.5) * PANEL, up, p0).x, p0.z);
        return crown((i + 0.5) * PANEL + (s * 0.021 * small) / Math.max(0.05, r), up, new V3(), 0.0025);
      }), front !== color && ((i === 0 && s < 0) || (i === 5 && s > 0)) ? main : thread);
    }
    for (const w of [0.24, 0.40, 0.56, 0.72, 0.87]) run(Array.from({ length: 33 }, (_, k) => peak(Math.sin(((k / 32) - 0.5) * Math.PI) * 0.94, w, new V3(), thick / 2 + 0.0015)));
    run(Array.from({ length: 24 }, (_, k) => crown(side + 0.05 + (k / 23) * (Math.PI - GAP - 0.08 - side - 0.05), 0.055, new V3(), 0.002)));
    run(Array.from({ length: 24 }, (_, k) => crown(-side - 0.05 - (k / 23) * (Math.PI - GAP - 0.08 - side - 0.05), 0.055, new V3(), 0.002)));
    run(arch.slice(3, -3).map(([phi, up]) => crown(phi, up + 0.045, new V3(), 0.002)));
  }

  const cloth = withRim(c.clothMaterial(null, '#ffffff', { vertexColors: true, bumpMap: textileMap('drill'), bumpScale: 0.3, roughness: 0.86, sheen: 0.14, sheenRoughness: 0.6, sheenColor: main.clone().lerp(new THREE.Color('#ffffff'), 0.2) }), 0.3);
  add(joined([...parts, ...sewing]), cloth).castShadow = true;

  // ---- the sign, embroidered on the front panel
  if (item.print?.length) add(...signOn(c, cut, item, front, color, withRim)).renderOrder = 1;
}

/** An even net of points over fn(u, v), as fine as asked (the cap minds its seams itself) */
function plain(nu, nv, fn) {
  const at = [], uv = [], index = [], p = new V3();
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    fn(i / nu, j / nv, p);
    at.push(p.x, p.y, p.z);
    uv.push(i / nu, j / nv);
    if (i < nu && j < nv) {
      const a = i * (nv + 1) + j, b = a + nv + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index).computeVertexNormals();
  return g;
}
const worldOf = (c) => {
  c.root.updateWorldMatrix(true, true);
  return c.acc.matrixWorld.clone();
};

/** What is embroidered on the front panel: a piece that lies on it, and its picture */
function signOn(c, cut, item, front, color, withRim) {
  // how far up the panel each part of the crown's height is
  const N = 40, far = [0], p = new V3(), q = new V3();
  for (let i = 1; i <= N; i++) far.push(far[i - 1] + cut.crown(0, i / N, q).distanceTo(cut.crown(0, (i - 1) / N, p)));
  const upAt = (d) => {
    const i = Math.max(1, far.findIndex((f) => f >= d));
    return (i - 1 + (d - far[i - 1]) / (far[i] - far[i - 1])) / N;
  };
  const low = far[N] * 0.06, high = far[N] * 0.68, tall = high - low, wide = PANEL * 0.94 * cut.r0;
  const wideAt = (d) => Math.hypot(cut.crown(0, upAt(d), p).x, p.z);
  const g = plain(18, 18, (u, v, out) => {
    const d = low + tall * v;
    return cut.crown(((u - 0.5) * wide) / wideAt(d), upAt(d), out, 0.0035);
  });
  const px = 512 / Math.max(wide, tall), cv = document.createElement('canvas');
  cv.width = Math.round(wide * px);
  cv.height = Math.round(tall * px);
  const x = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  tex.userData.owned = true; // its hat clears it away
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const box = printBox(item.print), k = box ? Math.min(1.7, (tall * 0.52) / Math.max(0.01, box.top - box.bottom), (wide * 0.60) / Math.max(0.01, box.right - box.left)) : 1;
  // on a front panel of another colour the sign takes the colour of the cap
  const print = front === color ? item.print : item.print.map((l) => (l.type === 'logo' && l.color ? { ...l, color } : l));
  const paint = () => {
    x.globalCompositeOperation = 'source-over';
    x.clearRect(0, 0, cv.width, cv.height);
    x.save();
    // nothing runs over the seams
    x.beginPath();
    for (const s of [-1, 1]) for (let i = 0; i <= 12; i++) {
      const t = s < 0 ? i / 12 : 1 - i / 12;
      x.lineTo(cv.width / 2 + s * PANEL * 0.46 * wideAt(low + tall * t) * px, cv.height * (1 - t));
    }
    x.clip();
    paintPrint(x, print, { cx: cv.width / 2, cy: cv.height * 0.55 + (box ? (k * (box.top + box.bottom) * px) / 2 : 0), sx: px * k, sy: px * k, cloth: front, from: item.color }, () => {
      paint();
      tex.needsUpdate = true;
    });
    // satin stitch: close threads that lie side by side
    x.globalCompositeOperation = 'source-atop';
    for (const [ink, shift] of [['rgba(255,255,255,0.20)', 0], ['rgba(40,20,20,0.20)', 3.2]]) {
      x.strokeStyle = ink;
      x.lineWidth = 2.2;
      x.beginPath();
      for (let i = -cv.height; i < cv.width; i += 6.4) {
        x.moveTo(i + shift, cv.height);
        x.lineTo(i + shift + cv.height * 0.6, 0);
      }
      x.stroke();
    }
    x.restore();
    // its soft shade on the cloth
    x.globalCompositeOperation = 'destination-over';
    x.shadowColor = 'rgba(30,12,16,0.55)';
    x.shadowBlur = 5;
    x.shadowOffsetY = 3;
    x.drawImage(cv, 0, 0);
    x.shadowColor = 'transparent';
    x.globalCompositeOperation = 'source-over';
  };
  paint();
  return [g, withRim(c.clothMaterial(tex, '#ffffff', { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.6, sheen: 0.4 }), 0.3)];
}

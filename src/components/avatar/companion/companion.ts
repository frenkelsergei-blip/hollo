// @ts-nocheck — plain JS, typed through ./index.ts
/**
 * Hollo's companion: a soft 3D creature built in code (Three.js), so every part can be animated and customized.
 * The body is a lathe of a chosen silhouette; the face slides across the body surface (like turning its head);
 * the mouth is a live mesh re-shaped every frame for lip-sync; accessories are fitted to the body's surface.
 */
import * as THREE from 'three';
import { furFace, growFur } from './fur';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintPrint, printBox, inkFor, resolveWear } from './wardrobe';
import { capsuleGeo, latheGeo, setDetail, sphereGeo, steps, torusGeo, tubeGeo } from './geo';
import { HATS, NECKS, buildDungarees, buildSock } from './moreWear';

// ---------- silhouettes: x = R·f(sinθ, cosθ), y = H/2·(1 + sinθ) ----------
export const SHAPES = {
  egg: { H: 1.7, R: 0.8, f: (s, c) => c * (1 - 0.1 * s), face: 0.63 },
  round: { H: 1.56, R: 0.86, f: (s, c) => Math.pow(c, 0.88) * (1 - 0.05 * s), face: 0.57, arm: 0.42 },
  pear: { H: 1.82, R: 0.84, f: (s, c) => c * (0.72 + 0.32 / (1 + Math.exp(3.4 * (s - 0.05)))), face: 0.71, arm: 0.49 },
  bean: { H: 1.9, R: 0.68, f: (s, c) => Math.pow(c, 0.62) * (1 - 0.07 * s) * (1 - 0.035 * Math.exp(-(((s - 0.12) / 0.3) ** 2))), face: 0.68 },
  // head on a body, with a soft neck — where a scarf naturally sits
  peanut: { H: 1.9, R: 0.78, f: (s, c) => c * (0.93 - 0.03 * s) * (1 - 0.13 * Math.exp(-(((s - 0.12) / 0.22) ** 2))), face: 0.74, arm: 0.47, armZ: 0.12 },
  // a soft drop with a little point on top
  drop: { H: 1.8, R: 0.84, f: (s, c) => c * Math.pow((1 - s) / 2, 0.3) * 1.2, face: 0.52, arm: 0.36 },
};

/**
 * A soft light rim round the silhouette (the concept's velvety edge glow that makes the figures read
 * as round, not flat). Shared uniforms, so the stage can warm it at night.
 */
export const RIM = { color: { value: new THREE.Color('#ffcf98') }, strength: { value: 0.55 }, power: { value: 2.0 } };
/**
 * For an app that changes how three draws (its own shadows, fog): `shader` is called at the start of every
 * character material's onBeforeCompile. Set it before the first `new Companion()`.
 */
export const HOOKS: { shader: null | ((shader: unknown) => void) } = { shader: null };
const plainHook = (shader: unknown) => HOOKS.shader?.(shader);
export function withRim<M extends THREE.Material>(m: M, scale = 1, floor = 0): M {
  m.onBeforeCompile = (shader) => {
    HOOKS.shader?.(shader);
    shader.uniforms.uRimColor = RIM.color;
    shader.uniforms.uRim = RIM.strength;
    shader.uniforms.uRimPow = RIM.power;
    shader.uniforms.uRimScale = { value: scale };
    shader.uniforms.uRimFloor = { value: floor };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uRimColor; uniform float uRim; uniform float uRimPow; uniform float uRimScale; uniform float uRimFloor;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), uRimPow);
        // brightest on the upper sides, gone at the base where the body meets its shadow
        rimF *= mix(uRimFloor, 1.0, smoothstep(-0.55, 0.25, normal.y));
        outgoingLight += uRimColor * rimF * uRim * uRimScale;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `rim${scale}_${floor}`;
  m.userData.rim = true;
  return m;
}

export const IRIS = { ink: '#2c1a22', brown: '#8a5a3c', blue: '#3f7fc4', green: '#4f9a6a', amber: '#d69032', violet: '#7a5fb8', teal: '#2f9aa0' };

const UP = new THREE.Vector3(0, 0, 1);
const Y = new THREE.Vector3(0, 1, 0);
const FACE = new THREE.Vector3();
const clothSeamAngle = (t) => 1.18 + .16 * Math.sin(Math.PI * t) - .48 * t ** 3;

// ---------- textures ----------
function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}
/** A one-off CanvasTexture owned by a rebuilt part; clearGroup() disposes it and shrinks its canvas to 0×0 to free iOS Safari backing memory. */
function ownedCanvasTexture(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.userData.owned = true;
  return t;
}
function fuzzTexture() {
  const [c, x] = canvas(256);
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const px = hash(i * 3) * 256;
    const py = hash(i * 3 + 1) * 256;
    const r = 1.6 + hash(i * 3 + 2) * 3.2;
    const v = Math.floor(110 + hash(i * 7 + 5) * 135);
    x.fillStyle = `rgba(${v},${v},${v},0.45)`;
    x.beginPath();
    x.arc(px, py, r, 0, Math.PI * 2);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 4);
  return t;
}

let wovenMaps;
function wovenCloth() {
  if (wovenMaps) return wovenMaps;
  const size = 256, threads = 16;
  const [height, hx] = canvas(size);
  const [color, cx] = canvas(size);
  const bumps = hx.createImageData(size, size), grain = cx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * threads + .12 * Math.sin(y / size * Math.PI * 6);
      const v = y / size * threads + .09 * Math.sin(x / size * Math.PI * 4);
      const column = Math.floor(u), row = Math.floor(v);
      const warp = Math.sin(Math.PI * (u - column)) ** .82;
      const weft = Math.sin(Math.PI * (v - row)) ** .82;
      const over = (column + row) % 2 === 0;
      const yarn = over ? warp * (.56 + .42 * weft) : weft * (.56 + .42 * warp);
      const strand = ((over ? column : row) + threads) % threads;
      const uneven = hash(strand + (over ? 203 : 405)) - .5;
      const fibre = Math.cos((over ? u : v) * Math.PI * 10) * .07 + (hash(x + y * size) - .5) * .14;
      const i = (y * size + x) * 4;
      const depth = 81 + 124 * yarn + 29 * uneven + 115 * fibre;
      const tint = 188 + 62 * yarn + 24 * uneven + 60 * fibre; // threads catch the light, the gaps between them stay dark
      for (let c = 0; c < 3; c++) {
        bumps.data[i + c] = depth;
        grain.data[i + c] = tint;
      }
      bumps.data[i + 3] = grain.data[i + 3] = 255;
    }
  }
  hx.putImageData(bumps, 0, 0);
  cx.putImageData(grain, 0, 0);
  const map = (image, x, y, srgb = false) => {
    const texture = new THREE.CanvasTexture(image);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(x, y);
    texture.anisotropy = 8;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  wovenMaps = {
    bodyBump: map(height, 9, 5),
    bodyColor: map(color, 9, 5, true),
    partBump: map(height, 3, 2),
    partColor: map(color, 3, 2, true),
  };
  return wovenMaps;
}
function clayTexture() {
  // soft lumps and thumb-marks: low-res noise scaled up smoothly
  const [s, sx] = canvas(48);
  const img = sx.createImageData(48, 48);
  for (let i = 0; i < 48 * 48; i++) {
    const v = 110 + Math.random() * 120;
    img.data.set([v, v, v, 255], i * 4);
  }
  sx.putImageData(img, 0, 0);
  const [c, x] = canvas(512);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(s, 0, 0, 512, 512);
  // thumb-marks: shallow round dents with a soft raised edge, and a few sculpting strokes
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const px = rnd() * 512, py = rnd() * 512, r = 14 + rnd() * 30;
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r);
      g.addColorStop(0, 'rgba(60,60,60,0.35)');
      g.addColorStop(0.75, 'rgba(128,128,128,0)');
      g.addColorStop(0.92, 'rgba(220,220,220,0.22)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      x.fillStyle = g;
      x.beginPath();
      x.ellipse(px + dx, py + dy, r, r * (0.7 + rnd() * 0.3), rnd() * 3, 0, Math.PI * 2);
      x.fill();
    }
  }
  x.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    x.strokeStyle = rnd() > 0.5 ? 'rgba(90,90,90,0.22)' : 'rgba(200,200,200,0.2)';
    x.lineWidth = 2 + rnd() * 4;
    const px = rnd() * 512, py = rnd() * 512;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + 30 - rnd() * 60, py + 20 + rnd() * 30, px + 40 - rnd() * 80, py + 60 + rnd() * 40);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}
/** Lens texture, unlit so both lenses always read the same: tinted (shades) or a faint clear glass, each with one soft glint. */
const lensCache = {};
function lensTexture(dark) {
  const key = dark ? 'dark' : 'clear';
  if (lensCache[key]) return lensCache[key];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (dark) {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#463a58');
    grad.addColorStop(0.6, '#1c1724');
    grad.addColorStop(1, '#2a2235');
    g.fillStyle = grad;
  } else g.fillStyle = 'rgba(235,245,255,0.10)';
  g.fillRect(0, 0, 128, 128);
  g.save();
  g.translate(64, 64);
  g.rotate(-0.7);
  g.fillStyle = dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.32)';
  g.beginPath();
  g.ellipse(0, -30, 40, 7, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  lensCache[key] = t;
  return t;
}

function knitTexture() {
  const [c, x] = canvas(256);
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16; i++) {
    const g = x.createLinearGradient(i * 16, 0, i * 16 + 16, 0);
    g.addColorStop(0, '#5a5a5a');
    g.addColorStop(0.5, '#d8d8d8');
    g.addColorStop(1, '#5a5a5a');
    x.fillStyle = g;
    x.fillRect(i * 16, 0, 16, 256);
  }
  for (let j = 0; j < 32; j++) {
    x.fillStyle = 'rgba(0,0,0,0.18)';
    x.fillRect(0, j * 8, 256, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const textileMaps = new Map();

/** Relief made from overlapping yarn loops or knotted pile, reusable across garments. */
function textileMap(kind) {
  if (textileMaps.has(kind)) return textileMaps.get(kind);
  const [c, x] = canvas(256);
  x.fillStyle = '#555';
  x.fillRect(0, 0, 256, 256);
  if (kind === 'fleece') {
    let seed = 83129;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let j = 0; j < 256; j += 7) {
      for (let i = 0; i < 256; i += 7) {
        const a = i + random() * 5, b = j + random() * 5;
        for (let k = 0; k < 3; k++) {
          const light = 108 + Math.floor(random() * 130);
          x.strokeStyle = `rgb(${light} ${light} ${light})`;
          x.lineWidth = 1.4 + random();
          x.beginPath();
          x.ellipse(a + k, b + k * 0.6, 2 + random() * 2, 1.8, random() * Math.PI, 0, Math.PI * 1.62);
          x.stroke();
        }
      }
    }
  } else if (kind === 'linen' || kind === 'twill') {
    for (let y = 0; y < 256; y += 8) {
      for (let z = 0; z < 256; z += 8) {
        const stagger = kind === 'twill' ? (z + y) % 24 === 0 : (z + y) % 16 === 0;
        x.fillStyle = stagger ? '#bababa' : '#8e8e8e';
        x.fillRect(z, y, stagger ? 3 : 8, stagger ? 8 : 3);
        x.fillStyle = '#d0d0d0';
        x.fillRect(z + 1, y + 1, stagger ? 1 : 5, stagger ? 5 : 1);
      }
    }
  } else {
    x.lineCap = 'round';
    for (let j = -16; j < 272; j += 16) {
      for (let i = -16; i < 272; i += 16) {
        for (const side of [-1, 1]) {
          x.beginPath();
          x.moveTo(i + 8 + side * 5.6, j + 0.5);
          x.bezierCurveTo(i + 8 + side * 7.5, j + 5, i + 8 + side * 5.6, j + 9, i + 8 + side * 0.7, j + 15);
          x.strokeStyle = '#a3a3a3';
          x.lineWidth = 5;
          x.stroke();
          x.strokeStyle = '#e3e3e3';
          x.lineWidth = 2.1;
          x.stroke();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (kind === 'sweater-knit') tex.repeat.set(2, 1);
  else tex.repeat.set(kind === 'fleece' ? 3 : 5, kind === 'fleece' ? 2 : 3);
  tex.anisotropy = 8;
  textileMaps.set(kind, tex);
  return tex;
}

function radialTexture(inner, outer) {
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
/** A round white glint with a soft edge, like the concept's eye highlight. */
let glintTex = null;
function glintTexture() {
  if (glintTex) return glintTex;
  const [c, x] = canvas(64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.97)');
  g.addColorStop(0.72, 'rgba(255,250,245,0.45)');
  g.addColorStop(1, 'rgba(255,250,245,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  glintTex = new THREE.CanvasTexture(c);
  glintTex.colorSpace = THREE.SRGBColorSpace;
  return glintTex;
}
let edgeTex = null;
/** Opaque in the middle, gone at the rim: what lets one tint melt into another. */
function softEdge() {
  if (edgeTex) return edgeTex;
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.5, '#f4f4f4');
  g.addColorStop(0.92, '#000');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  edgeTex = new THREE.CanvasTexture(c);
  return edgeTex;
}
const irisCache = new Map();
function irisTexture(hex) {
  if (irisCache.has(hex)) return irisCache.get(hex);
  const [c, x] = canvas(256);
  const C = 128;
  const col = new THREE.Color(hex);
  const glow = '#' + col.clone().lerp(new THREE.Color('#ffffff'), 0.04).getHexString();
  // dark eye with the iris colour rising softly from below — simple, clean, no rings
  const g = x.createRadialGradient(C, C * 1.75, C * 0.2, C, C * 1.75, C * 1.3); // a soft lift along the bottom, not a spot
  g.addColorStop(0, glow);
  g.addColorStop(0.45, hex);
  g.addColorStop(1, 'rgba(26,17,16,0)');
  x.fillStyle = '#1a1110';
  x.beginPath();
  x.arc(C, C, C, 0, Math.PI * 2);
  x.fill();
  x.save();
  x.clip();
  x.globalAlpha = 0.4; // only a whisper of the iris colour: the concept's eye reads as one deep, even dark
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  x.restore();
  // fade the rim into the eyeball
  x.globalCompositeOperation = 'destination-in';
  const m = x.createRadialGradient(C, C, C * 0.86, C, C, C);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = m;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  irisCache.set(hex, t);
  return t;
}
/** A spherical cap facing +z with flat (planar) UVs — the iris, curved to sit on the eyeball. */
function capGeometry(r, theta) {
  const g = sphereGeo(r, 48, 24, 0, Math.PI * 2, 0, theta);
  g.rotateX(Math.PI / 2);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const m = r * Math.sin(theta);
  for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + pos.getX(i) / (2 * m), 0.5 + pos.getY(i) / (2 * m));
  return g;
}

/**
 * The vinyl toy's reflection: a smooth studio (bright above, soft floor below) with one big soft
 * window up front on the left, so the gloss reads as a single clean highlight and a gentle sheen
 * round the edges instead of the room's scattered light boxes.
 */
let vinylEnvTex = null;
function vinylEnv() {
  if (vinylEnvTex) return vinylEnvTex;
  const W = 512, Hh = 256;
  const [c, x] = canvas(W);
  c.height = Hh;
  const g = x.createLinearGradient(0, 0, 0, Hh);
  g.addColorStop(0, '#fff6ee');
  g.addColorStop(0.45, '#f3e8de');
  g.addColorStop(0.6, '#c9b8ac');
  g.addColorStop(1, '#8c7a70');
  x.fillStyle = g;
  x.fillRect(0, 0, W, Hh);
  const win = (u, v, rx, ry, a) => {
    const cx = u * W, cy = v * Hh;
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, rx);
    rg.addColorStop(0, `rgba(255,255,255,${a})`);
    rg.addColorStop(0.55, `rgba(255,255,255,${a * 0.6})`);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    x.save();
    x.translate(cx, cy);
    x.scale(1, ry / rx);
    x.translate(-cx, -cy);
    x.fillStyle = rg;
    x.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
    x.restore();
  };
  win(0.82, 0.3, 70, 50, 1); // the key window, up front on the left
  win(0.18, 0.36, 60, 40, 0.35); // a faint fill on the other side
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  vinylEnvTex = t;
  return t;
}

/** Glasses frame shapes (look.faceStyle) */
const FRAME_STYLES = ['round', 'oval', 'square', 'cat', 'heart', 'aviator', 'star'];
/** A lens outline in its own plane, x out towards the wearer's side (side = ±1), y up; r ≈ its radius. */
function frameOutline(style, r, side) {
  const out = [];
  const N = 72;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let x = Math.cos(t), y = Math.sin(t);
    if (style === 'oval') {
      x *= 1.13;
      y *= 0.92;
    } else if (style === 'square' || style === 'cat') {
      // a soft rectangle (superellipse), a little wider than tall
      const p = style === 'square' ? 4.5 : 3;
      const cx = Math.cos(t), cy = Math.sin(t);
      x = Math.sign(cx) * Math.pow(Math.abs(cx), 2 / p) * 1.1;
      y = Math.sign(cy) * Math.pow(Math.abs(cy), 2 / p) * (style === 'square' ? 0.94 : 0.9);
      if (style === 'cat') {
        // the outer top corner sweeps up and out
        const o = Math.max(0, (x * side) / 1.1);
        if (y > 0) y += 0.42 * o * o * (y / 0.9);
        x += side * 0.12 * o * Math.max(0, y);
      }
    } else if (style === 'heart') {
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      // a little bigger than the round lens, so both lobes take in the eye
      x = hx / 12.4;
      y = hy / 12.4;
    } else if (style === 'aviator') {
      // a teardrop: a straight-ish brow, the bottom hanging lower towards the nose
      y = y > 0 ? y * 0.86 : y * (1.05 + 0.25 * Math.max(0, -x * side));
      x *= 1.06;
    } else if (style === 'star') {
      // five soft points, one of them straight up
      const k = 1.13 + 0.2 * Math.cos(5 * (t - Math.PI / 2)) + 0.035 * Math.cos(10 * (t - Math.PI / 2));
      x *= k;
      y *= k;
    }
    out.push([x * r, y * r]);
  }
  // centre the lens on the eye (the heart and the swept shapes aren't centred on their own)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [px, py] of out) {
    x0 = Math.min(x0, px); x1 = Math.max(x1, px);
    y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + (style === 'heart' ? r * 0.2 : 0);
  return out.map(([px, py]) => [px - mx, py - my]);
}
const MATERIALS = {
  // soft-touch: a velvet sheen with a faint gloss on top, like the concept's soft 3D figures (no felt fuzz)
  plush: { roughness: 0.7, sheen: 0.65, sheenRoughness: 0.3, clearcoat: 0.1, clearcoatRoughness: 0.55, bump: 'fuzz', bumpScale: 0.22 },
  sewn: { roughness: .92, sheen: .36, sheenRoughness: .62, clearcoat: 0, clearcoatRoughness: 1, bump: null, bumpScale: .16, env: .78 },
  // hand-sculpted polymer clay: warm, tactile thumb-marks and soft satin volume (not chalky-dark)
  clay: { roughness: 0.58, sheen: 0.18, sheenRoughness: 0.62, clearcoat: 0.18, clearcoatRoughness: 0.42, bump: 'clay', bumpScale: 0.58, env: 0.92 },
  // designer vinyl toy: luminous bright lacquer with crisp glossy white highlights (uses PMREM scene env so color never darkens)
  vinyl: { roughness: 0.24, sheen: 0.24, sheenRoughness: 0.48, clearcoat: 0.92, clearcoatRoughness: 0.14, bump: null, bumpScale: 0, env: 1.05 },
};

/** A fan-triangulated patch projected onto the body (mouth, tongue, cheeks). Fixed vertex count, updated in place. */
function makePatch(n, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3));
  const uv = new Float32Array((n + 1) * 2);
  uv[0] = uv[1] = 0.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    uv[(i + 1) * 2] = 0.5 + Math.cos(a) * 0.5;
    uv[(i + 1) * 2 + 1] = 0.5 + Math.sin(a) * 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(0, i + 1, ((i + 1) % n) + 1);
  g.setIndex(idx);
  const m = new THREE.Mesh(g, material);
  m.frustumCulled = false;
  return { mesh: m, n, local: new Float32Array((n + 1) * 2) };
}

/** A swept surface: fn(u, v, out) gives the point for u along the sweep and v around the cross-section (both 0..1). */
/** Length of a lathe profile (rim to top), so a print on it keeps its proportions */
function profileLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += pts[i].distanceTo(pts[i - 1]);
  return L;
}

/** A round bar along points, thinner towards its end, with rounded ends (glasses' arms and bridges). */
function taperedTube(pts, r, tip = r) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const n = Math.max(24, pts.length * 3), k = 10, cap = 4;
  const frames = curve.computeFrenetFrames(n, false);
  const p = new THREE.Vector3();
  return sweep((u, v, out) => {
    const i = Math.round(u * (n + cap * 2)) - cap;
    const at = THREE.MathUtils.clamp(i, 0, n);
    const rr = r + (tip - r) * (at / n);
    // past either end the ring closes over a half ball
    const over = (i < 0 ? i : i > n ? i - n : 0) / cap;
    const a = v * Math.PI * 2, ring = rr * Math.sqrt(Math.max(0, 1 - over * over));
    curve.getPointAt(at / n, p);
    out.copy(p).addScaledVector(frames.tangents[at], over * rr)
      .addScaledVector(frames.normals[at], Math.cos(a) * ring).addScaledVector(frames.binormals[at], Math.sin(a) * ring);
  }, n + cap * 2, k);
}
/** How far a lens's rim stands off the face: close, but clear of the eye behind it. */
const LENS_OFF = 0.05;

function sweep(fn, nu, nv, closedU = false, color = null) {
  nu = steps(nu, 8);
  nv = steps(nv, 5);
  const pos = [];
  const uv = [];
  const col = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      fn(i / nu, j / nv, p);
      pos.push(p.x, p.y, p.z);
      uv.push(i / nu, j / nv);
      if (color) {
        const c = color(i / nu, j / nv);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const idx = [];
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = (i + 1) * (nv + 1) + j;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A scarf/hat colour that suits the body: picked from a small curated palette by body hue. */
export function companionAccent(base) {
  const hsl = {};
  base.getHSL(hsl);
  const h = hsl.h;
  if (hsl.s < 0.2) return new THREE.Color('#b8483a'); // oat / neutral → brick red
  if (h < 0.2 || h > 0.93) return new THREE.Color('#34507d'); // warm → navy
  if (h < 0.45) return new THREE.Color('#c25a44'); // green → terracotta
  if (h < 0.7) return new THREE.Color('#e39a3b'); // blue → mustard
  return new THREE.Color('#e7b04a'); // purple / pink → honey
}

const hash = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const KIT = { sweep, textileMap, withRim, taperedTube };

export const DEFAULTS = { shape: 'egg', color: '#f8886c', ears: 'bunny', material: 'plush', markings: 'belly', iris: 'ink', head: 'none', face: 'none', neck: 'none', capeColor: '', neckColor: '', shirt: 'none', footwear: 'none', footwearColor: '', shirtColor: '', headColor: '', capFit: '', faceStyle: '', faceColor: '', shirtText: '', markShade: '' };

/**
 * Join a group's still parts that share a material into one mesh each, so the figure costs a few draw
 * calls instead of a hundred. Only for looks that are built once and not taken apart again.
 */
function joinParts(group) {
  group.updateMatrixWorld(true);
  const home = group.matrixWorld.clone().invert(), byMaterial = new Map(), seen = new Set();
  group.traverse((n) => {
    if (n.isMesh && n !== group && !Array.isArray(n.material)) (byMaterial.get(n.material) || byMaterial.set(n.material, []).get(n.material)).push(n);
  });
  const joined = [];
  for (const [material, meshes] of byMaterial) {
    const parts = meshes.map((m) => {
      const source = m.geometry, g = new THREE.BufferGeometry();
      for (const name of material.vertexColors ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv']) {
        const a = source.getAttribute(name);
        const size = name === 'uv' ? 2 : 3;
        g.setAttribute(name, a ? a.clone() : new THREE.BufferAttribute(new Float32Array(source.attributes.position.count * size).fill(name === 'color' ? 1 : 0), size));
      }
      g.setIndex(source.index ? source.index.clone() : Array.from({ length: source.attributes.position.count }, (_, i) => i));
      seen.add(source);
      return g.applyMatrix4(home.clone().multiply(m.matrixWorld));
    });
    const mesh = new THREE.Mesh(parts.length > 1 ? mergeGeometries(parts) : parts[0], material);
    if (parts.length > 1) for (const g of parts) g.dispose();
    Object.assign(mesh, { castShadow: meshes[0].castShadow, receiveShadow: meshes[0].receiveShadow, renderOrder: meshes[0].renderOrder });
    mesh.userData = { ...meshes[0].userData };
    joined.push(mesh);
  }
  for (const g of seen) g.dispose();
  group.clear();
  group.add(...joined);
}

export class Companion {
  /**
   * detail: 'low' builds the same figure from about a sixth of the triangles, for figures far from the camera.
   * fur: how many layers of strands the plush finish has; 0 draws it smooth.
   * join: puts parts that share a material together, for games with many figures (always on with 'low').
   */
  constructor({ detail = 'high', join = detail === 'low', fur = detail === 'low' ? 5 : 20 } = {}) {
    this.furLayers = fur;
    this.detail = detail;
    this.join = join;
    setDetail(detail);
    this.root = new THREE.Group();
    this.pivot = new THREE.Group(); // squash, lean
    this.root.add(this.pivot);
    this.opts = { ...DEFAULTS };
    this.p = {
      lean: 0, tilt: 0, yaw: 0, faceYaw: 0, facePitch: 0, squash: 1, hop: 0, sleep: 0,
      earPerk: 0, earDroop: 0, earTwitch: 0, browRaise: 0, browTilt: 0, eyeOpen: 1, eyeScale: 1,
      gazeX: 0, gazeY: 0, happy: 0, armL: 0, armR: 0, chin: 0,
      mouthOpen: 0, mouthWidth: 1, mouthRound: 0, smile: 0.6, mouthShift: 0, think: 0,
    };
    this.tex = { fuzz: fuzzTexture(), clay: clayTexture(), knit: knitTexture() };

    this.bodyMat = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true }));
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.pivot.add(this.body);

    this.limbMat = withRim(new THREE.MeshPhysicalMaterial(), 1);
    this.earMat = withRim(new THREE.MeshPhysicalMaterial(), 0.85);
    this.accentMat = withRim(new THREE.MeshPhysicalMaterial(), 0.8);
    this.darkMat = new THREE.MeshPhysicalMaterial({ color: '#2c1f2e', roughness: 0.55 });

    // ---- eyes: soft dark eyeball, iris colour glowing from below, one highlight; closed & happy curves ----
    this.irisMat = new THREE.MeshBasicMaterial({ map: irisTexture(IRIS.ink), transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 });
    // the concept's eyes: a deep glossy oval, almost black with a warm plum cast, one soft white glint
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: '#1c1016', roughness: 1, specularIntensity: 0, envMapIntensity: 0 });
    this.eyeGlintMat = new THREE.MeshBasicMaterial({ map: glintTexture(), transparent: true, depthWrite: false });
    this.eyes = [-1, 1].map((side) => {
      const g = new THREE.Group();
      const shape = new THREE.Group(); // non-uniform scale: an oval eye
      const ball = new THREE.Mesh(sphereGeo(0.12, 40, 24), this.eyeMat);
      const irisPivot = new THREE.Group();
      const iris = new THREE.Mesh(capGeometry(0.1215, 0.92), this.irisMat);
      irisPivot.add(iris);
      shape.add(ball, irisPivot);
      const hl1 = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), this.eyeGlintMat); // one round, soft white glint
      const hl2 = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), this.eyeGlintMat); // kept for older looks; hidden
      const closed = new THREE.Mesh(torusGeo(0.082, 0.017, 10, 32, Math.PI), this.darkMat);
      closed.rotation.z = Math.PI; // ‿ a calm closed eye
      const happy = new THREE.Mesh(torusGeo(0.078, 0.02, 10, 32, Math.PI), this.darkMat); // ∩
      g.add(shape, hl1, hl2, closed, happy);
      this.pivot.add(g);
      return { g, shape, irisPivot, hl1, hl2, closed, happy, side };
    });

    this.brows = [-1, 1].map((side) => {
      const m = new THREE.Mesh(capsuleGeo(0.018, 0.09, 6, 12), this.darkMat);
      this.pivot.add(m);
      return { m, side };
    });

    this.mouth = makePatch(48, new THREE.MeshStandardMaterial({ color: '#3b1a2a', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.tongue = makePatch(28, new THREE.MeshStandardMaterial({ color: '#ef7c93', roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -4 }));
    const cheekMat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(255,118,140,0.8)', 'rgba(255,118,140,0)'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
    this.cheeks = [-1, 1].map(() => makePatch(24, cheekMat));
    for (const p of [this.mouth, this.tongue, ...this.cheeks]) this.pivot.add(p.mesh);

    this.dots = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(sphereGeo(0.05 + i * 0.018, 20, 14), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.4, sheen: 1 }));
      this.root.add(m);
      return m;
    });

    this.limbs = new THREE.Group();
    this.earGroup = new THREE.Group();
    this.acc = new THREE.Group(); // body-fixed accessories
    this.stitching = new THREE.Group();
    this.faceAcc = new THREE.Group(); // glasses: follow the face
    this.pivot.add(this.limbs, this.earGroup, this.acc, this.faceAcc, this.stitching);
    this.feetGroup = new THREE.Group();
    this.root.add(this.feetGroup);
    this.configure(this.opts);
  }

  // ---------- surface ----------
  radiusAt(y) {
    const { H, R, f } = this.shape;
    const s = THREE.MathUtils.clamp((2 * y) / H - 1, -0.9999, 0.9999);
    return R * f(s, Math.sqrt(1 - s * s));
  }
  surface(y, phi, off = 0, out = new THREE.Vector3()) {
    const n = this.normalAt(y, phi);
    const r = this.radiusAt(y);
    return out.set(r * Math.sin(phi), y, r * Math.cos(phi)).addScaledVector(n, off);
  }
  normalAt(y, phi, out = new THREE.Vector3()) {
    const dr = (this.radiusAt(y + 0.004) - this.radiusAt(y - 0.004)) / 0.008;
    return out.set(Math.sin(phi), -dr, Math.cos(phi)).normalize();
  }
  /** Orient an object so its local x = along the surface sideways, y = up the surface, z = out of it. */
  orientOn(obj, y, phi, roll = 0) {
    const n = this.normalAt(y, phi);
    const side = new THREE.Vector3(Math.cos(phi), 0, -Math.sin(phi));
    const up = new THREE.Vector3().crossVectors(n, side).normalize();
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, n));
    if (roll) obj.rotateZ(roll);
  }
  placeOnFace(obj, y, phi, off, roll = 0) {
    this.surface(y, phi, off, obj.position);
    obj.quaternion.setFromUnitVectors(UP, this.normalAt(y, phi));
    if (roll) obj.rotateZ(roll);
  }

  buildBody() {
    const { H, R, f } = this.shape;
    const pts = [];
    for (let i = 0; i <= 80; i++) {
      const th = -Math.PI / 2 + (i / 80) * Math.PI;
      const s = Math.sin(th);
      pts.push(new THREE.Vector2(Math.max(0.0001, R * f(s, Math.cos(th))), (H / 2) * (1 + s)));
    }
    const g = latheGeo(pts, 112);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    this.body.geometry.dispose();
    this.body.geometry = g;
  }

  clearGroup(group) {
    const shared = new Set([this.bodyMat, this.limbMat, this.earMat, this.accentMat, this.darkMat, this.irisMat, this.eyeMat, this.eyeGlintMat]);
    const seenGeo = new Set();
    const seenMat = new Set();
    const seenTex = new Set();
    group.traverse((n) => {
      if (!n.isMesh) return;
      if (n.geometry && !seenGeo.has(n.geometry)) {
        seenGeo.add(n.geometry);
        n.geometry.dispose();
      }
      const mats = Array.isArray(n.material) ? n.material : n.material ? [n.material] : [];
      for (const m of mats) {
        if (!m || shared.has(m) || seenMat.has(m)) continue;
        seenMat.add(m);
        for (const tex of [m.map, m.alphaMap, m.emissiveMap]) {
          if (tex && tex.userData && tex.userData.owned && !seenTex.has(tex)) {
            seenTex.add(tex);
            const img = tex.image;
            tex.dispose();
            if (img && typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
              img.width = 0;
              img.height = 0;
            }
          }
        }
        m.dispose();
      }
    });
    group.clear();
  }

  configure(next) {
    setDetail(this.detail);
    this.dress(next);
    this.feetRest = this.feetGroup.children.map((f) => ({ position: f.position.clone(), rotation: f.rotation.clone() }));
    if (HOOKS.shader) {
      this.root.traverse((n) => {
        for (const m of n.isMesh ? [n.material].flat() : []) if (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) m.onBeforeCompile = plainHook;
      });
    }
    setDetail('high');
  }
  dress(next) {
    const prevOpts = this.shape ? { ...this.opts } : null;
    const prevMarkDark = this.markDark;
    const shapeChanged = !this.shape || (next.shape && next.shape !== this.opts.shape);
    // a whole look replaces the last one: a choice it leaves out (a shirt colour set back to the item's
    // own, as JSON drops it) must not stay from before (the chat's figure kept a black shirt)
    Object.assign(this.opts, next && next.color ? { ...DEFAULTS, ...next } : next);
    const onlyMarkShadeChanged = Boolean(
      prevOpts &&
      !shapeChanged &&
      Object.keys(DEFAULTS).every((k) => k === 'markShade' || (prevOpts[k] ?? '') === (this.opts[k] ?? ''))
    );
    this.shape = SHAPES[this.opts.shape] || SHAPES.egg;
    if (shapeChanged) this.buildBody();
    const { H } = this.shape;
    this.faceY = this.shape.face * H;

    const base = new THREE.Color(this.opts.color);
    this.base = base;
    const belly = base.clone().lerp(new THREE.Color('#fff5e6'), 0.64);
    const accent = base.clone().offsetHSL(0.015, 0.1, 0).multiplyScalar(0.56);
    const maskCol = base.clone().offsetHSL(0.01, 0.06, 0).multiplyScalar(0.42);
    const shade = base.clone().offsetHSL(0.015, 0.04, 0).multiplyScalar(0.68);
    const deep = base.clone().offsetHSL(-0.012, 0.14, -0.1);
    this.accent = accent;
    const mk = this.opts.markings;
    // markings come dark (a deeper shade of the fur) or light (a soft cream of it)
    // light markings: a soft, warm tint of the fur (not white), so they sit in the colour
    const light = base.clone().offsetHSL(0, -0.08, 0).lerp(new THREE.Color('#fff3e4'), 0.38);
    const cream = base.clone().lerp(new THREE.Color('#fff8ee'), 0.6); // two-tone and the heart
    const fade = base.clone().offsetHSL(0.13, 0.06, 0.05);
    const mkKind = mk.replace(/-light$/, '');
    // spots and stripes take any shade, from near-black ash (0) through the dark default (35) and the light one (70) to palest cream (100)
    const ms = Number.parseFloat(this.opts.markShade);
    const shadeT = THREE.MathUtils.clamp(Number.isFinite(ms) ? ms / 100 : mk.endsWith('-light') ? 0.7 : 0.35, 0, 1);
    const ash = base.clone().multiplyScalar(0.24).lerp(new THREE.Color('#2b2522'), 0.45);
    const pale = base.clone().lerp(new THREE.Color('#fff8ee'), 0.7);
    const mkCol = shadeT < 0.35 ? ash.clone().lerp(accent, shadeT / 0.35) : shadeT < 0.7 ? accent.clone().lerp(light, (shadeT - 0.35) / 0.35) : light.clone().lerp(pale, (shadeT - 0.7) / 0.3);
    this.markCol = mkCol;
    this.markDark = (mkKind === 'spots' || mkKind === 'stripes') && shadeT < 0.5;

    // ---- body colors: gentle top light, soft shaded base, belly and markings ----
    const pos = this.body.geometry.attributes.position;
    const col = this.body.geometry.attributes.color;
    const c = new THREE.Color();
    const sewn = this.opts.material === 'sewn';
    // curated + hashed spots distributed on front-sides, forehead, and body (avoiding the center of the face)
    const spots = [
      { y: H * 0.88, phi: 0.34, r: 0.11 },
      { y: H * 0.84, phi: -0.45, r: 0.095 },
      { y: H * 0.42, phi: 0.56, r: 0.13 },
      { y: H * 0.28, phi: -0.52, r: 0.12 },
      { y: H * 0.22, phi: 0.22, r: 0.1 },
      ...Array.from({ length: 10 }, (_, i) => ({
        y: H * (0.24 + hash(i) * 0.62),
        phi: (hash(i + 40) * 2 - 1) * Math.PI * 0.9,
        r: 0.09 + hash(i + 80) * 0.08,
      })),
    ];
    // where the arms meet the body: a soft occlusion shadow so they read as attached (concept)
    const armY = (this.shape.arm || 0.45) * H;
    const armR = Math.max(this.radiusAt(armY), this.radiusAt(Math.max(0.1 * H, armY - 0.18)) * 0.94);
    const armZ = this.shape.armZ || 0.06;
    const jointShade = base.clone().offsetHSL(-0.01, 0.12, -0.2);
    const hatY = ['cap', 'mint-bucket'].includes(this.opts.head) ? Math.max(this.faceY + 0.3, 0.62 * H) : this.capItem() && this.capIsBig(this.capItem()) ? this.capY0() : 0;
    const smallCap = this.capItem() && !this.capIsBig(this.capItem());
    const capPlace = smallCap ? this.smallCapPlace() : null;
    const billY = capPlace ? capPlace.yF : 0;
    const capRing = capPlace ? { r: capPlace.rc, y: capPlace.pos.y, z: capPlace.pos.z } : null;
    const isVinyl = this.opts.material === 'vinyl';
    const isClay = this.opts.material === 'clay';
    const bodyLightDelta = isVinyl ? 0.015 : isClay ? -0.015 : sewn ? -0.02 : -0.045;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const phi = Math.atan2(x, z);
      const rr = this.radiusAt(y);
      c.copy(base).offsetHSL(0, 0.06, bodyLightDelta); // richer than swatch; vinyl & clay stay bright and never turn muddy
      if (mkKind === 'spots') {
        for (const s of spots) {
          // keep spots off the immediate eye/mouth area so the face stays clear
          if (Math.abs(phi) < 0.42 && Math.abs(y - this.faceY + 0.06) < 0.24) continue;
          let dphi = Math.abs(phi - s.phi);
          if (dphi > Math.PI) dphi = 2 * Math.PI - dphi;
          const d = Math.hypot(y - s.y, dphi * rr);
          if (d < s.r) c.lerp(mkCol, 1 - THREE.MathUtils.smoothstep(d, s.r * 0.5, s.r));
        }
      } else if (mkKind === 'stripes') {
        const sideWrap = THREE.MathUtils.smoothstep(Math.abs(phi), 0.38, 0.82);
        const v = Math.sin((y / H) * 25 + Math.sin(phi * 2.4) * 0.75);
        c.lerp(mkCol, sideWrap * THREE.MathUtils.smoothstep(v, 0.28, 0.56));
        // forehead tabby stripes
        const fh = THREE.MathUtils.smoothstep(y, this.faceY + 0.2, this.faceY + 0.32) * (1 - THREE.MathUtils.smoothstep(y, H * 0.9, H * 0.98));
        const fhMask = 1 - THREE.MathUtils.smoothstep(Math.abs(phi), 0.22, 0.44);
        const fhBands = THREE.MathUtils.smoothstep(Math.cos(phi * 18), 0.3, 0.65);
        c.lerp(mkCol, fh * fhMask * fhBands);
      } else if (mk === 'twotone') {
        // dipped in cream: the lower half all round, with a soft wavy edge
        const edgeY = 0.4 * H + 0.035 * Math.sin(phi * 3 + 0.6);
        c.lerp(cream, 1 - THREE.MathUtils.smoothstep(y, edgeY - 0.025, edgeY + 0.025));
      } else if (mk === 'ombre') {
        // two neighbouring tones melting into each other from the feet up
        c.lerp(fade, 0.85 * (1 - THREE.MathUtils.smoothstep(y + 0.03 * Math.sin(phi * 2), 0.06 * H, 0.70 * H)));
      } else if (mk === 'patch') {
        // a cream tummy and a dark patch round one eye, like a pup
        const bd = Math.hypot((y - 0.28 * H) / (0.24 * H), phi / 0.8);
        c.lerp(belly, z > 0 ? 1 - THREE.MathUtils.smoothstep(bd, 0.7, 1.0) : 0);
        const er = this.radiusAt(this.faceY);
        const ephi = 0.25 / er;
        const wob = 1 + 0.12 * Math.sin(Math.atan2(y - this.faceY, (phi - ephi) * er) * 3 + 1);
        const pd = Math.hypot(y - (this.faceY + 0.03), (phi - ephi) * er) / (0.21 * wob);
        c.lerp(maskCol.clone().lerp(new THREE.Color('#2e211c'), 0.35), z > 0 ? 1 - THREE.MathUtils.smoothstep(pd, 0.8, 1.0) : 0);
      } else if (mk === 'belly') {
        // a big, softly blended cream belly (the concept's look), fading out at the sides
        const d = Math.hypot((y - 0.28 * H) / (0.3 * H), phi / 1.0);
        c.lerp(belly, z > 0 ? 1 - THREE.MathUtils.smoothstep(d, 0.5, 1.05) : 0);
      } else if (mk === 'mask') {
        // distinct eye-band mask + soft cream lower muzzle/belly
        const bd = Math.hypot((y - 0.28 * H) / (0.2 * H), phi / 0.72);
        c.lerp(belly, z > 0 ? 1 - THREE.MathUtils.smoothstep(bd, 0.7, 1.0) : 0);
        const md = Math.hypot((y - (this.faceY + 0.02)) / 0.19, phi / 0.88);
        c.lerp(maskCol, z > 0 ? 1 - THREE.MathUtils.smoothstep(md, 0.68, 0.96) : 0);
      }
      // painted volume, like the concept's figures: the sides and back turn a deeper, richer tone
      // (never grey), the top catches the warm light
      const edge = THREE.MathUtils.smoothstep(Math.abs(phi), 0.6, 2.1);
      c.lerp(deep, (isVinyl ? 0.22 : isClay ? 0.30 : 0.4) * edge);
      c.lerp(new THREE.Color('#fff1e4'), (isVinyl ? 0.08 : 0.05) * Math.pow(y / H, 2)); // top catches the warm light
      c.lerp(shade, (isVinyl ? 0.65 : 1) * (1 - THREE.MathUtils.smoothstep(y, 0.0, 0.22 * H))); // contact shade
      if (hatY) {
        // the hat's soft shadow on the brow, darkest just under the brim
        const under = THREE.MathUtils.smoothstep(y, hatY - 0.34, hatY - 0.12) * (1 - THREE.MathUtils.smoothstep(y, hatY - 0.04, hatY + 0.02));
        c.lerp(jointShade, 0.6 * under * (z > 0 ? 1 : 0.5));
      }
      if (capRing) {
        // where the cap sits, the head is in its shade: a soft ring round its edge, deeper in front
        const d = Math.hypot(x, z - capRing.z);
        const near = 1 - THREE.MathUtils.smoothstep(d, capRing.r * 0.92, capRing.r * 1.32);
        const low = THREE.MathUtils.smoothstep(y, capRing.y - 0.16, capRing.y - 0.02);
        c.lerp(jointShade, 0.55 * near * low);
      }
      if (billY) {
        // a small cap's bill shades the brow just under it
        const under = THREE.MathUtils.smoothstep(y, billY - 0.15, billY - 0.025) * (1 - THREE.MathUtils.smoothstep(y, billY + 0.03, billY + 0.09));
        c.lerp(jointShade, 0.85 * under * (1 - THREE.MathUtils.smoothstep(Math.abs(phi), 0.45, 0.95)) * (z > 0 ? 1 : 0));
      }
      for (const side of [-1, 1]) {
        const d = Math.hypot(x - side * armR, (y - (armY - 0.13)) * 0.7, z - armZ);
        c.lerp(jointShade, 0.62 * (1 - THREE.MathUtils.smoothstep(d, 0.03, 0.26)));
      }
      if (sewn) {
        const h = y / H;
        const distance = Math.abs(Math.abs(phi) - clothSeamAngle(h)) * rr;
        const edge = THREE.MathUtils.smoothstep(h, .12, .20) * (1 - THREE.MathUtils.smoothstep(h, .88, .98));
        // the seam sinks in, and the cloth gathers in little puckers along it
        const pucker = Math.max(0, Math.sin(y * 62)) * Math.exp(-((distance / .085) ** 2));
        c.multiplyScalar(1 - edge * (.42 * Math.exp(-((distance / .036) ** 2)) + .13 * pucker));
      }
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;

    if (onlyMarkShadeChanged) {
      this.accentMat.color = mk === 'plain' ? base.clone().lerp(new THREE.Color('#ff6a3d'), 0.62) : mk === 'belly' || mk === 'mask' || mk === 'patch' || mk === 'heart' || mk === 'star' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : (/^(spots|stripes)/.test(mk) && !this.markDark) || mk === 'twotone' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : accent;
      if (this.markDark !== prevMarkDark) {
        this.buildLimbs();
        this.shadeAll();
      }
      return;
    }

    const mat = MATERIALS[this.opts.material] || MATERIALS.plush;
    const bump = mat.bump ? this.tex[mat.bump] : null;
    const cloth = sewn ? wovenCloth() : null;
    for (const m of [this.bodyMat, this.limbMat, this.accentMat, this.earMat]) {
      const body = m === this.bodyMat;
      Object.assign(m, {
        roughness: mat.roughness, sheen: mat.sheen, sheenRoughness: mat.sheenRoughness, clearcoat: mat.clearcoat,
        clearcoatRoughness: mat.clearcoatRoughness, bumpMap: cloth ? body ? cloth.bodyBump : cloth.partBump : bump,
        map: cloth ? body ? cloth.bodyColor : cloth.partColor : null, bumpScale: mat.bumpScale,
        envMapIntensity: mat.env ?? 1, envMap: null,
      });
      // a warm, saturated velvet glow at the rims (a white sheen washes the colour out)
      m.sheenColor = base.clone().lerp(new THREE.Color('#fff0e2'), sewn ? .32 : isVinyl ? .65 : .50);
      m.needsUpdate = true;
    }
    withRim(this.bodyMat, sewn ? .62 : 1);
    this.limbMat.color = base.clone().offsetHSL(0, 0.06, bodyLightDelta); // same tone as the body; only the joints are shaded
    this.earMat.color = base.clone().offsetHSL(0, 0.06, bodyLightDelta); // ears match the fur, so they read as one figure
    this.accentMat.color = mk === 'plain' ? base.clone().lerp(new THREE.Color('#ff6a3d'), 0.62) : mk === 'belly' || mk === 'mask' || mk === 'patch' || mk === 'heart' || mk === 'star' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : (/^(spots|stripes)/.test(mk) && !this.markDark) || mk === 'twotone' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : accent;
    this.irisMat.map = irisTexture(IRIS[this.opts.iris] || IRIS.ink);
    this.irisMat.opacity = sewn ? .46 : 1;
    this.irisMat.needsUpdate = true;
    this.eyeGlintMat.opacity = sewn ? .66 : 1;
    this.eyeMat.color.set(sewn ? '#2b1921' : '#1c1016');
    this.eyeMat.bumpMap = cloth?.partBump ?? null;
    this.eyeMat.bumpScale = cloth ? .071 : 0;
    this.eyeMat.sheen = sewn ? .15 : 0;
    this.eyeMat.needsUpdate = true;

    this.buildLimbs();
    this.buildEars();
    this.buildAccessories();
    this.buildClothSeams(sewn ? base : null);
    if (mk === 'heart' || mk === 'star') this.buildHeart(cream, mat);
    this.shadeAll();
    this.buildFur();
    if (this.join) for (const g of [this.acc, this.faceAcc, ...this.feetGroup.children.filter((f) => f.isGroup)]) if (g.children.length) joinParts(g);
  }

  /** Fur on the body, arms, ears and bare feet of a plush character. */
  buildFur() {
    if (this.bodyFur) {
      this.bodyFur.removeFromParent();
      this.bodyFur.material.dispose();
      this.bodyFur.dispose();
      this.bodyFur = null;
    }
    this.furry = this.opts.material === 'plush' && this.furLayers > 0;
    for (const ch of this.cheeks) ch.mesh.visible = !this.furry; // the blush is brushed into the fur instead
    if (!this.furry) return;
    this.furFace ||= furFace();
    this.bodyFur = growFur(this.body, { length: 0.072, layers: this.furLayers, face: this.furFace });
    const part = (mesh, length) => {
      mesh.material = Object.assign(mesh.material.clone(), { onBeforeCompile: mesh.material.onBeforeCompile, customProgramCacheKey: mesh.material.customProgramCacheKey });
      growFur(mesh, { length, layers: Math.ceil(this.furLayers * 0.75) });
    };
    for (const { pv } of this.arms) part(pv.children[0], 0.034);
    if (this.opts.ears !== 'antenna') for (const m of this.earGroup.children.flatMap((pv) => pv.children)) {
      if (m.material === this.earMat) part(m, 0.038);
      else m.position.z += 0.012; // the pink inside stays in front of the fur
    }
    for (const foot of this.feetGroup.children) if (foot.isMesh) part(foot, 0.038);
  }

  buildClothSeams(base) {
    for (const old of this.stitching.children) {
      old.geometry.dispose();
      old.material.dispose();
    }
    this.stitching.clear();
    if (!base) return;

    const { H } = this.shape;
    const piping = [];
    const stitches = [];
    for (const side of [-1, 1]) {
      const at = (t, offset = 0, height = .003) => this.surface(t * H, side * (clothSeamAngle(t) + offset), height);
      const path = new THREE.CatmullRomCurve3(Array.from({ length: 34 }, (_, i) => at(.15 + .79 * i / 33)));
      piping.push(tubeGeo(path, 42, .0058, 6));
      for (let t = .166; t < .928; t += .057 / H) {
        const start = at(t, -.015, .007), end = at(t + .026 / H, .017, .008);
        const length = start.distanceTo(end);
        const thread = capsuleGeo(.0051, length, 2, 6);
        const rotation = new THREE.Quaternion().setFromUnitVectors(Y, end.clone().sub(start).normalize());
        const middle = start.clone().lerp(end, .5);
        thread.applyQuaternion(rotation);
        thread.translate(middle.x, middle.y, middle.z);
        stitches.push(thread);
      }
    }
    for (const [segments, color] of [[piping, base.clone().multiplyScalar(.64)], [stitches, base.clone().lerp(new THREE.Color('#e6cfab'), .38)]]) {
      const geometry = mergeGeometries(segments);
      for (const piece of segments) piece.dispose();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .97 }));
      mesh.receiveShadow = true;
      this.stitching.add(mesh);
    }
  }

  /** Every soft part of the figure (hat, antennae, scarf...) gets the same edge light and casts a soft shadow, so it reads as one lit object. */
  shadeAll() {
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    for (const grp of [this.acc, this.earGroup, this.limbs, this.feetGroup]) {
      grp.traverse((n) => {
        if (!n.isMesh) return;
        n.castShadow = !n.userData.noShadow;
        n.receiveShadow = true;
        const mats = Array.isArray(n.material) ? n.material : [n.material];
        for (const m of mats) {
          if (!(m.isMeshStandardMaterial) || m.userData.rim || m.metalness > 0.5 || !m.color || lum(m.color) < 0.04) continue;
          withRim(m, 0.8);
          m.needsUpdate = true;
        }
      });
    }
  }

  buildLimbs() {
    this.clearGroup(this.limbs);
    this.clearGroup(this.feetGroup);
    const { H, R } = this.shape;
    const item = resolveWear(this.opts.shirt);
    const cut = item?.cut;
    const outerwear = cut === 'varsity' || cut === 'rain';
    const sy = (this.shape.arm || 0.45) * H;
    // mitten arm: narrow at the shoulder, round at the hand, a little flat
    const armGeo = capsuleGeo(0.08, 0.2, 12, 24);
    const ap = armGeo.attributes.position;
    for (let i = 0; i < ap.count; i++) {
      const t = (ap.getY(i) + 0.18) / 0.36; // 0 = hand, 1 = shoulder
      const k = 1.06 - 0.32 * t * t;
      ap.setX(i, ap.getX(i) * k);
      ap.setZ(i, ap.getZ(i) * k * 0.8);
    }
    armGeo.computeVertexNormals();
    // darker toward the shoulder, where the arm tucks into the body
    const armCol = new Float32Array(ap.count * 3);
    for (let i = 0; i < ap.count; i++) {
      const t = THREE.MathUtils.clamp((ap.getY(i) + 0.18) / 0.36, 0, 1);
      const f = 1 - 0.32 * THREE.MathUtils.smoothstep(t, 0.6, 1) - 0.1 * THREE.MathUtils.smoothstep(-ap.getZ(i), 0, 0.08);
      armCol.set([f, f * 0.95, f * 0.92], i * 3);
    }
    armGeo.setAttribute('color', new THREE.BufferAttribute(armCol, 3));
    const armMat = withRim(this.limbMat.clone(), this.opts.material === 'sewn' ? .53 : 1.05, 0.3); // the same lit edge as the body, so the arms belong to it
    armMat.vertexColors = true;
    this.arms = [-1, 1].map((side) => {
      const pv = new THREE.Group();
      // ensure the arm clears any wider lower curve (e.g. peanut/pear) so it's always visible in idle
      const shoulderR = Math.max(this.radiusAt(sy), this.radiusAt(Math.max(0.1 * H, sy - 0.18)) * 0.94);
      // a scarf adds a layer at the shoulders: the arms sit just outside it
      const over = this.opts.neck === 'scarf' ? .045 : 0;
      const sleeveClearance = cut === 'varsity' ? .140 : outerwear ? .174 : cut === 'knit' ? .067 : cut === 'camp' ? .058 : 0;
      pv.position.set(side * (shoulderR - .05 + over + sleeveClearance), sy + (outerwear ? .036 : 0), this.shape.armZ || .06);
      const m = new THREE.Mesh(armGeo, armMat);
      m.position.set(side * 0.065, -0.14, 0.03);
      m.rotation.set(-0.14, 0, side * 0.38); // hugs the body a little, as in the concept
      m.castShadow = true;
      pv.add(m);
      this.limbs.add(pv);
      return { pv, side };
    });
    // feet: plump, rounded beans that peek out in front of the body (concept), a touch lighter than the fur
    const footGeo = sphereGeo(0.15, 40, 24);
    const fp = footGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const y = fp.getY(i);
      // a softly flattened sole so they sit on the floor
      if (y < -0.06) fp.setY(i, -0.06 - (y + 0.06) * 0.35);
    }
    footGeo.computeVertexNormals();
    // shaded at the back, where the body hangs over them, and round the sole (concept)
    const footCol = new Float32Array(fp.count * 3);
    for (let i = 0; i < fp.count; i++) {
      const back = THREE.MathUtils.smoothstep(-fp.getZ(i), -0.02, 0.14);
      const sole = THREE.MathUtils.smoothstep(-fp.getY(i), 0.02, 0.08);
      const f = 1 - 0.26 * back - 0.16 * sole;
      footCol.set([f, f * 0.94, f * 0.9], i * 3);
    }
    footGeo.setAttribute('color', new THREE.BufferAttribute(footCol, 3));
    // spots and stripes (dark or light) and two-tone colour the feet too, like socks
    const socks = !!this.markDark;
    const footMat = withRim(socks ? this.accentMat.clone() : this.limbMat.clone(), 1.2, 0.5);
    footMat.vertexColors = true;
    footMat.color = socks ? this.markCol.clone() : this.base.clone().offsetHSL(0, 0.06, -0.045);
    const footwear = this.opts.footwear;
    // Keep the companion nestled snugly into every shoe (no floating gap between body and cuffs).
    this.standingHeight = { slippers: .072, 'bunny-slippers': .072, shearling: .112, varsity: .086, rain: .086, sandals: .088 }[footwear] ?? .048;
    this.pivot.position.y = this.standingHeight;
    for (const side of [-1, 1]) {
      if (['slippers', 'bunny-slippers', 'shearling', 'varsity', 'rain', 'sandals'].includes(footwear)) {
        this.feetGroup.add(this.buildShoe(footwear, R, side));
        continue;
      }
      if (footwear === 'socks') {
        const sock = buildSock(this, KIT, /^#[0-9a-f]{6}$/i.test(this.opts.footwearColor || '') ? this.opts.footwearColor : '#5b8ec9');
        sock.position.set(side * 0.37 * R, 0, 0.33 * R);
        sock.rotation.y = side * 0.22;
        this.feetGroup.add(sock);
        continue;
      }
      const m = new THREE.Mesh(footGeo, footMat);
      m.scale.set(1.24, 0.68, 1.34);
      // set a little apart and forward, so they still show from the side and not only from the front
      m.position.set(side * 0.37 * R, 0.073, 0.33 * R);
      m.rotation.y = side * 0.22;
      m.castShadow = true;
      m.receiveShadow = true;
      this.feetGroup.add(m);
    }
  }

  buildShoe(style, bodyRadius, side) {
    const shoe = new THREE.Group();
    const zOff = style === 'varsity' ? .355 : style === 'rain' ? .415 : .395;
    shoe.position.set(side * .38 * bodyRadius, 0, zOff * bodyRadius);
    shoe.rotation.y = side * .13;
    const add = (geometry, material) => {
      const mesh = new THREE.Mesh(geometry, material);
      shoe.add(mesh);
      return mesh;
    };
    const sphere = sphereGeo(1, 36, 24);
    const form = (material, scale, at) => {
      const mesh = add(sphere, material);
      mesh.scale.set(...scale);
      mesh.position.set(...at);
      return mesh;
    };
    const tube = (material, points, thickness, closed = false) => add(tubeGeo(
      new THREE.CatmullRomCurve3(points, closed), Math.max(20, points.length * 3), thickness, 8, closed,
    ), material);
    const outline = (material, points, thickness) => tube(material, points.map((p) => new THREE.Vector3(...p)), thickness);
    const stitch = (material, points, thickness, step = .023) => {
      const curve = new THREE.CatmullRomCurve3(points);
      const length = curve.getLength();
      const dashes = [];
      for (let d = step * .35; d + step * .53 < length; d += step) {
        const a = curve.getPointAt(d / length), b = curve.getPointAt((d + step * .53) / length);
        dashes.push(tubeGeo(new THREE.LineCurve3(a, b), 1, thickness, 5));
      }
      if (!dashes.length) return;
      const geometry = mergeGeometries(dashes);
      for (const dash of dashes) dash.dispose();
      add(geometry, material);
    };

    const custom = /^#[0-9a-f]{6}$/i.test(this.opts.footwearColor || '') ? this.opts.footwearColor : null;
    const upper = new THREE.Color(custom || {
      slippers: '#ad7548', 'bunny-slippers': '#f3b6c4', shearling: '#874e2e', varsity: '#30466a', rain: '#7551a5', sandals: '#d37656',
    }[style]);
    const slipper = style === 'slippers' || style === 'bunny-slippers';
    const outsole = {
      slippers: '#6f4a2d', 'bunny-slippers': '#a8747f',
      shearling: custom ? upper.clone().multiplyScalar(.48) : '#42291d',
      varsity: '#9f7756',
      rain: custom ? upper.clone().multiplyScalar(.48) : '#392751',
      sandals: '#ad644e',
    }[style];
    const bottom = new THREE.MeshStandardMaterial({ color: outsole, roughness: .89, bumpMap: this.tex.fuzz, bumpScale: .13 });
    const paleSole = style === 'varsity' || style === 'sandals';
    const edgeColor = paleSole ? '#f2ebd9' : new THREE.Color(outsole).lerp(upper, .22);
    const foxing = new THREE.MeshPhysicalMaterial({ color: edgeColor, roughness: .72, clearcoat: .10 });

    // A sleek shoe last: slightly tapered classic sneaker/boot footprint rather than a wide blob.
    const solePoint = (a, scale, y) => {
      const [x, z] = [Math.sin(a), Math.cos(a)];
      const width = slipper ? (.146 + .022 * z) : style === 'varsity' ? (.138 + .020 * z) : style === 'rain' ? (.146 + .018 * z) : (.157 + .024 * z);
      const length = style === 'varsity' ? .232 : style === 'rain' ? .214 : .221;
      return new THREE.Vector3(Math.sign(x) * Math.abs(x) ** .84 * width * scale,
        y, .034 + Math.sign(z) * Math.abs(z) ** .86 * length * scale);
    };
    const sole = (material, scale, y, depth, bevel = .006) => {
      const points = Array.from({ length: 64 }, (_, i) => solePoint(i * Math.PI / 32, scale, y));
      const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.z)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      return add(geo.rotateX(-Math.PI / 2).translate(0, y, 0), material);
    };
    const soleRimPoint = (i, scale, y) => solePoint(i * Math.PI / 24, scale, y);

    if (slipper) {
      sole(new THREE.MeshStandardMaterial({ color: upper.clone().multiplyScalar(.46), roughness: .92 }), .99, .007, .020, .006);
      this.buildSlipper({ style, upper, add, form, stitch, solePoint });
      return shoe;
    }
    if (style === 'varsity') {
      // Low-profile flat sneaker cupsole (no clunky platform!) with crisp pinstripe foxing.
      sole(bottom, 1.0, .008, .014, .004);
      sole(foxing, 1.004, .024, .026, .004);
      const stripeCol = upper.clone().multiplyScalar(.72);
      const foxStripe = new THREE.MeshStandardMaterial({ color: stripeCol, roughness: .7 });
      tube(foxStripe, Array.from({ length: 48 }, (_, i) => soleRimPoint(i, 1.012, .042)), .0032, true);
    } else if (style === 'rain') {
      // Original cute chubby rounded rain boot sole & welt matching Hollo's soft proportions
      form(bottom, [.176, .042, .238], [0, .043, .042]);
      const welt = add(torusGeo(.157, .010, 8, 44),
        new THREE.MeshStandardMaterial({ color: outsole, roughness: .75 }));
      welt.rotation.x = Math.PI / 2;
      welt.scale.y = 1.39;
      welt.position.set(0, .070, .046);
    } else {
      sole(bottom, 1, .010, .027);
      sole(foxing, .994, .043, .024);
      tube(bottom, Array.from({ length: 48 }, (_, i) => soleRimPoint(i, 1.009, paleSole ? .053 : .045)), .004, true);
      const lugGeo = new THREE.BoxGeometry(.020, .024, .041);
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const a = sign * (.59 + i * .32);
          const p = solePoint(a, .984, .021);
          const lug = add(lugGeo, bottom);
          lug.position.copy(p);
          lug.rotation.y = a - sign * Math.PI / 2 + sign * (i % 2 ? .15 : -.13);
        }
      }
    }

    if (style === 'shearling') {
      const suede = withRim(this.clothMaterial(null, upper, { roughness: .96, sheen: .30, bumpScale: .44 }), .28);
      const lining = this.clothMaterial(null, '#ad7d52', { bumpMap: textileMap('fleece'), bumpScale: .36, roughness: .98 });
      const wool = withRim(this.clothMaterial(null, '#f9eed9', {
        bumpMap: textileMap('fleece'), bumpScale: .62, roughness: .95, sheen: .62, sheenRoughness: .55,
      }), .42);
      const thread = new THREE.MeshStandardMaterial({ color: '#e6c8a4', roughness: .92 });
      form(suede, [.154, .096, .202], [0, .122, .042]);
      form(suede, [.132, .106, .130], [0, .156, -.042]);
      form(lining, [.106, .028, .094], [0, .232, -.036]);
      // Lush, genuinely fluffy cloud-like sherpa wool collar wrapping visibly around the front & sides of the ankle
      add(sweep((u, v, out) => {
        const a = u * Math.PI * 2, t = v * Math.PI * 2;
        const pile = 1 + .16 * Math.sin(14 * a + 2 * t) + .09 * Math.sin(23 * a - 3 * t);
        const r = .124 + .046 * Math.cos(t) * pile;
        out.set(r * Math.sin(a), .204 + .050 * Math.sin(t) * pile, -.018 + .92 * r * Math.cos(a));
      }, 100, 24, true), wool);
      // Individual overlapping plush fleece puffs so the fluffy silhouette reads immediately from every angle
      const puffCount = 16;
      for (let i = 0; i < puffCount; i++) {
        const ang = (i / puffCount) * Math.PI * 2;
        const jitter = (i % 2 === 0 ? 1 : -1) * .009;
        const rx = .136 + (i % 3 === 0 ? .012 : 0);
        const rz = .128 + (i % 3 === 1 ? .010 : 0);
        const rPuff = .044 + (i % 3) * .006;
        form(wool, [rPuff * 1.06, rPuff * .98, rPuff * 1.04], [
          Math.sin(ang) * rx,
          .206 + jitter,
          -.014 + Math.cos(ang) * rz,
        ]);
      }
      for (const sign of [-1, 1]) {
        const seams = [[.128, .098, .156], [.150, .112, .086], [.150, .136, .026], [.134, .168, -.018]].map(([x,y,z]) => new THREE.Vector3(sign * x, y, z));
        stitch(thread, seams, .0042);
      }
      stitch(thread, Array.from({ length: 27 }, (_, i) => soleRimPoint(i - 13, .958, .071)), .0035);
    } else if (style === 'varsity') {
      // Classic low-top canvas sneaker: smooth sculpted last fitted to the flat sole, clean rubber toe cap, neat laces, ankle tucked into body.
      const cloth = withRim(this.clothMaterial(null, upper, {
        bumpMap: textileMap('twill'), bumpScale: .28, roughness: .88, sheen: .24,
      }), .32);
      const heelTab = this.clothMaterial(null, upper.clone().multiplyScalar(.72), {
        bumpMap: textileMap('linen'), bumpScale: .24, roughness: .88, sheen: .20,
      });
      const rubber = new THREE.MeshPhysicalMaterial({ color: '#f3ecdc', roughness: .58, clearcoat: .18 });
      const lace = this.clothMaterial(null, '#fcf7ec', { bumpMap: textileMap('knit'), bumpScale: .12, roughness: .92 });
      const eyelet = new THREE.MeshStandardMaterial({ color: '#c8bfb2', roughness: .35, metalness: .55 });

      // Smooth swept sneaker upper: base matches the sole edge, slopes down smoothly toward the toe, rises cleanly at the ankle behind.
      const upperPoint = (u, v, out) => {
        const a = u * Math.PI * 2;
        const baseP = solePoint(a, .975, 0);
        const front = Math.cos(a); // +1 at toe, -1 at heel
        // Taper inward toward the ankle opening as v goes 0 -> 1
        const shrinkX = THREE.MathUtils.lerp(1.0, .74, Math.pow(v, 1.35));
        const shrinkZ = THREE.MathUtils.lerp(1.0, .62, Math.pow(v, 1.25));
        const shiftZ = THREE.MathUtils.lerp(0, -.068, Math.pow(v, 1.15)); // ankle opening sits back under the body
        // Height profile: low sleek vamp at the toe, higher supportive ankle collar at the heel
        const maxH = THREE.MathUtils.lerp(.148, .062, THREE.MathUtils.smoothstep(front, -.4, .95));
        const hCurve = Math.sin(v * Math.PI * .52);
        out.set(
          baseP.x * shrinkX,
          .049 + maxH * hCurve,
          .034 + (baseP.z - .034) * shrinkZ + shiftZ,
        );
      };
      add(sweep(upperPoint, 64, 24, true), cloth);

      // Smooth dome closing the toe box cleanly
      const toeCap = (u, v, out) => {
        const a = (u - .5) * Math.PI * 1.05; // front arc only
        const baseP = solePoint(a, .992, 0);
        const dome = Math.sin(v * Math.PI * .5);
        const inset = THREE.MathUtils.lerp(1.0, .42, Math.pow(v, 1.5));
        const zFront = .135 + (baseP.z - .135) * inset;
        out.set(
          baseP.x * THREE.MathUtils.lerp(1.0, .72, Math.pow(v, 1.4)),
          .049 + .054 * dome * (.68 + .32 * Math.cos(a)),
          Math.max(.145, zFront),
        );
      };
      add(sweep(toeCap, 36, 14), rubber);
      // Clean rubber bumper cap over front of toe
      const bumper = new THREE.Mesh(sphereGeo(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * .55), rubber);
      bumper.scale.set(.122, .052, .086);
      bumper.position.set(0, .050, .178);
      shoe.add(bumper);

      // Padded ankle collar rim tucked cleanly under the body
      const collarPts = Array.from({ length: 40 }, (_, i) => {
        const p = new THREE.Vector3();
        upperPoint(i / 40, .96, p);
        return p;
      });
      tube(heelTab, collarPts, .012, true);
      // Soft dark inner sock opening (recessed inside the collar)
      form(new THREE.MeshStandardMaterial({ color: '#3b3340', roughness: .95 }), [.092, .022, .092], [0, .175, -.048]);

      // Clean sneaker tongue sloping neatly from vamp up toward the ankle
      const tongueGeo = sweep((u, v, out) => {
        const x = (u - .5) * .115 * (1 - .14 * v);
        const z = THREE.MathUtils.lerp(.148, .015, v);
        const y = THREE.MathUtils.lerp(.102, .206, Math.pow(v, .92)) + .012 * Math.cos((u - .5) * Math.PI);
        out.set(x, y, z);
      }, 18, 14);
      add(tongueGeo, cloth);

      // Crisp metallic eyelets & flat criss-cross white laces right across the tongue
      const laceY = (z) => {
        const v = THREE.MathUtils.clamp((.148 - z) / (.148 - .015), 0, 1);
        return THREE.MathUtils.lerp(.104, .200, Math.pow(v, .92)) + .011;
      };
      const lacePoint = (s, row) => {
        const z = .136 - row * .028;
        const x = s * (.052 + row * .003);
        return new THREE.Vector3(x, laceY(z), z);
      };
      const eyeGeo = torusGeo(.0095, .0026, 8, 16);
      for (let row = 0; row < 4; row++) {
        for (const s of [-1, 1]) {
          const lp = lacePoint(s, row);
          const eye = add(eyeGeo, eyelet);
          eye.rotation.x = -Math.PI * .32;
          eye.position.set(lp.x, lp.y - .002, lp.z);
          if (row === 3) continue;
          const to = lacePoint(-s, row + 1);
          const mid = lp.clone().lerp(to, .5);
          mid.y = laceY(mid.z) + (s > 0 ? .008 : .004);
          tube(lace, [lp, mid, to], .0062);
        }
      }
      // Subtle contrast heel patch on back of sneaker
      form(heelTab, [.086, .042, .035], [0, .112, -.162]);
    } else if (style === 'rain') {
      // Restored original chubby rounded rain boots with full footwearColor support
      const rubber = new THREE.MeshPhysicalMaterial({ color: upper, roughness: .30, clearcoat: .72, clearcoatRoughness: .20 });
      form(rubber, [.157, .094, .217], [0, .128, .048]);
      form(rubber, [.135, .145, .122], [0, .177, -.067]);
      const trim = add(torusGeo(.105, .015, 12, 32), rubber);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(0, .27, -.065);
    } else {
      const straps = withRim(this.clothMaterial(null, upper, { roughness: .81, bumpScale: .21, sheen: .27 }), .27);
      const edge = this.clothMaterial(null, upper.clone().multiplyScalar(.68), { roughness: .94, bumpScale: .13 });
      const cork = this.clothMaterial(null, '#bb8a63', { bumpMap: textileMap('fleece'), bumpScale: .25, roughness: .97, sheen: .17 });
      const bed = this.clothMaterial(null, '#dbb18b', { roughness: .92, bumpScale: .19 });
      const thread = new THREE.MeshStandardMaterial({ color: '#ebc6a7', roughness: .94 });
      const brass = new THREE.MeshStandardMaterial({ color: '#e0b774', metalness: .43, roughness: .34 });
      sole(cork, .95, .068, .013);
      form(bed, [.158, .024, .211], [0, .092, .039]);
      const foot = this.limbMat.clone();
      foot.color.copy(this.base);
      form(foot, [.140, .077, .190], [0, .142, .037]);
      this.ankle(form, -.03);
      for (const z of [.020, .136]) {
        const arch = z > .1 ? .092 : .120;
        const surface = (u, v, out) => {
          const a = Math.PI * u;
          out.set(.151 * Math.cos(a), .098 + (arch + .006 * Math.sin(Math.PI * v)) * Math.sin(a),
            z + (v - .5) * .077);
        };
        add(sweep(surface, 40, 10), straps);
        for (const v of [0, 1]) {
          const rolled = Array.from({ length: 23 }, (_, i) => {
            const p = new THREE.Vector3();
            surface(i / 22, v, p);
            return p;
          });
          tube(edge, rolled, .005);
          stitch(thread, rolled.map((p) => p.clone().add(new THREE.Vector3(0, .005, v ? -.007 : .007))), .0028, .019);
        }
        const center = new THREE.Vector3(side * .097, .103 + arch * .78, z);
        const across = new THREE.Vector3(side * .75, -.64, 0);
        const pinPoint = (x, y) => center.clone().addScaledVector(across, x).add(new THREE.Vector3(0, .008, y));
        const frame = [[-.020,-.020],[.018,-.020],[.023,-.015],[.023,.015],[.018,.020],
          [-.020,.020],[-.024,.015],[-.024,-.015]].map(([x,y])=>pinPoint(x,y));
        tube(brass, frame, .0057, true);
        tube(brass, [pinPoint(-.020, 0), pinPoint(.020, 0)], .0037);
      }
    }
    return shoe;
  }

  /** A soft slipper: a puffed toe sewn to the sole all round, a fleece collar, and the foot really in it. */
  buildSlipper({ style, upper, add, form, stitch, solePoint }) {
    const cloth = withRim(this.clothMaterial(null, upper, { bumpMap: style === 'slippers' ? this.tex.fuzz : textileMap('fleece'), roughness: .95, sheen: .55, bumpScale: .24 }), .5);
    const fleece = withRim(this.clothMaterial(null, style === 'slippers' ? '#f0dfc4' : '#fff6ee', { bumpMap: textileMap('fleece'), bumpScale: .5, roughness: .97, sheen: .5 }), .38);
    // where the foot goes in: low behind, rising over the instep
    const mouth = (a, grow = 0) => new THREE.Vector3((.094 + grow) * Math.sin(a), .124 + .034 * Math.cos(a), -.052 + (.108 + grow) * Math.cos(a));
    const top = new THREE.Vector3();
    add(sweep((u, v, out) => {
      const a = u * Math.PI * 2;
      const base = solePoint(a, 1.0, .026);
      top.copy(mouth(a));
      const front = Math.max(0, Math.cos(a));
      const cx = base.x * 1.05, cz = .034 + (base.z - .034) * 1.05, cy = top.y + .012 + .052 * front;
      const p = (1 - v) ** 2, q = 2 * v * (1 - v), r = v * v;
      out.set(base.x * p + cx * q + top.x * r, base.y * p + cy * q + top.y * r, base.z * p + cz * q + top.z * r);
    }, 72, 22, true), cloth);
    // a rolled welt where cloth meets sole
    add(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => solePoint(i * Math.PI / 24, 1.012, .031)), true), 96, .0085, 8, true),
      new THREE.MeshStandardMaterial({ color: upper.clone().multiplyScalar(.72), roughness: .9 }));
    // fleece collar, thick and a little uneven
    add(sweep((u, v, out) => {
      const a = u * Math.PI * 2, t = v * Math.PI * 2;
      const pile = 1 + .10 * Math.sin(17 * a + 2 * t) + .06 * Math.sin(29 * a - 3 * t);
      out.copy(mouth(a, .030 * Math.cos(t) * pile));
      out.y += .030 * Math.sin(t) * pile;
    }, 110, 16, true), fleece);
    form(fleece, [.092, .03, .106], [0, .098, -.052]);
    this.ankle(form);
    if (style === 'slippers') {
      const seam = new THREE.MeshStandardMaterial({ color: upper.clone().lerp(new THREE.Color('#f4dabc'), .35), roughness: 1 });
      // a moccasin seam over the toe
      stitch(seam, Array.from({ length: 25 }, (_, i) => {
        const a = (i / 24 - .5) * Math.PI * .92;
        return new THREE.Vector3(Math.sin(a) * .098, .171 - .012 * Math.sin(a) ** 2 - .010 * Math.cos(a), .098 + Math.cos(a) * .070);
      }), .0034, .024);
      return;
    }
    // a little bunny on each toe
    const pink = this.clothMaterial(null, upper.clone().lerp(new THREE.Color('#ff8fa3'), .5), { roughness: .9 });
    const ink = new THREE.MeshPhysicalMaterial({ color: '#2b1921', roughness: .25, clearcoat: .8 });
    for (const s of [-1, 1]) {
      const ear = form(cloth, [.027, .078, .015], [s * .046, .212, .098]);
      ear.rotation.set(-.62, 0, -s * .30);
      const inner = form(pink, [.015, .055, .010], [s * .0475, .217, .1065]);
      inner.rotation.copy(ear.rotation);
      form(ink, [.0125, .015, .009], [s * .044, .143, .2285]);
    }
    form(pink, [.013, .009, .010], [0, .124, .2495]);
  }
  /** The leg between a shoe and the body, so a shoe is worn and never floats. */
  ankle(form, z = -.05) {
    const fur = this.limbMat.clone();
    fur.color.copy(this.base).offsetHSL(0, .06, -.07);
    form(fur, [.080, .115, .084], [0, .165, z]);
  }

  buildEars() {
    this.clearGroup(this.earGroup);
    const { H } = this.shape;
    // the inner ear is only a little pinker and lighter than the fur, matte, so it reads soft rather than striped
    const innerMat = new THREE.MeshPhysicalMaterial({ color: this.base.clone().lerp(new THREE.Color('#ffb3a6'), 0.55), roughness: 0.85, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd2c2') });
    if (this.opts.material === 'sewn') {
      const weave = wovenCloth();
      Object.assign(innerMat, { map: weave.partColor, bumpMap: weave.partBump, bumpScale: .12, roughness: .97, sheen: .20 });
    }
    innerMat.userData.flatTint = '#f8cfc2'; // the flat line-art style keeps a pink inner ear
    // the pink melts into the fur at its edges, like a brushed-on tint
    Object.assign(innerMat, { transparent: true, depthWrite: false, alphaMap: softEdge() });
    const blend = (geometry) => {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox, at = geometry.attributes.position, uv = geometry.attributes.uv;
      for (let i = 0; i < at.count; i++) uv.setXY(i, (at.getX(i) - min.x) / (max.x - min.x), (at.getY(i) - min.y) / (max.y - min.y));
      return geometry;
    };
    const type = this.opts.ears;
    this.ears = [];
    if (type === 'none') return;
    for (const side of [-1, 1]) {
      const pv = new THREE.Group();
      let baseZ = 0;
      if (type === 'bear') {
        const y = 0.87 * H;
        pv.position.set(side * this.radiusAt(y) * 0.86, y, 0.02);
        const outer = new THREE.Mesh(sphereGeo(0.19, 28, 18), this.earMat);
        outer.scale.set(1, 1, 0.55);
        outer.position.y = 0.1;
        const inn = new THREE.Mesh(blend(sphereGeo(0.15, 32, 20)), innerMat);
        inn.scale.set(1, 1, 0.5);
        inn.position.set(0, 0.1, 0.035);
        outer.castShadow = true;
        pv.add(outer, inn);
        baseZ = -side * 0.28;
      } else if (type === 'mouse') {
        // big round dishes, thin and a little cupped
        const y = 0.86 * H;
        pv.position.set(side * this.radiusAt(y) * 0.84, y, 0.0);
        const dish = (r, depth) => {
          const g = sphereGeo(r, 40, 26);
          const gp = g.attributes.position;
          for (let i = 0; i < gp.count; i++) {
            const d = Math.hypot(gp.getX(i), gp.getY(i)) / r;
            const z = gp.getZ(i) * depth;
            gp.setZ(i, z > 0 ? z - 0.045 * (1 - d * d) : z);
          }
          g.computeVertexNormals();
          return g;
        };
        const outer = new THREE.Mesh(dish(0.27, 0.34), this.earMat);
        const inn = new THREE.Mesh(blend(dish(0.225, 0.40)), innerMat);
        outer.position.y = 0.2;
        inn.position.set(0, 0.2, 0.012);
        outer.castShadow = true;
        pv.add(outer, inn);
        baseZ = -side * 0.42;
      } else if (type === 'cat') {
        const y = 0.86 * H;
        pv.position.set(side * this.radiusAt(y) * 0.65, y, 0.09);
        const catEarGeo = (w, h) => {
          const s = new THREE.Shape();
          s.moveTo(-w, -0.02);
          s.quadraticCurveTo(-w * 0.95, h * 0.45, -w * 0.18, h * 0.92);
          s.quadraticCurveTo(0, h * 1.04, w * 0.18, h * 0.92);
          s.quadraticCurveTo(w * 0.95, h * 0.45, w, -0.02);
          s.closePath();
          const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.032, bevelSegments: 8, curveSegments: 20 });
          g.translate(0, 0, -0.025);
          return g;
        };
        const outer = new THREE.Mesh(catEarGeo(0.145, 0.29), this.earMat);
        outer.position.y = 0.04;
        const inn = new THREE.Mesh(blend(catEarGeo(0.105, 0.225)), innerMat);
        inn.scale.set(1, 1, 0.55);
        inn.position.set(0, 0.05, 0.042);
        outer.castShadow = true;
        pv.add(outer, inn);
        pv.rotation.x = 0.14;
        baseZ = -side * 0.3;
      } else if (type === 'lop') {
        const y = 0.84 * H;
        pv.position.set(side * (this.radiusAt(y) + 0.02), y, 0.04);
        const outer = new THREE.Mesh(capsuleGeo(0.12, 0.42, 10, 18), this.earMat);
        outer.scale.set(1, 1, 0.5);
        outer.position.set(side * 0.06, -0.26, 0);
        const inn = new THREE.Mesh(blend(capsuleGeo(0.092, 0.36, 10, 20)), innerMat);
        inn.scale.set(1, 1, 0.35);
        inn.position.set(side * 0.06, -0.26, 0.045);
        outer.castShadow = true;
        pv.add(outer, inn);
        baseZ = side * 0.32;
      } else if (type === 'antenna') {
        const y = 0.95 * H;
        pv.position.set(side * this.radiusAt(y) * 0.55, y, 0);
        // body-coloured stalks; longer under a hat so they still stand out above it (as in the concept)
        const len = this.opts.head && this.opts.head !== 'none' ? 0.6 : 0.36;
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, len, 16), this.earMat);
        stalk.position.y = len / 2;
        stalk.castShadow = true;
        const bob = new THREE.Mesh(sphereGeo(0.1, 28, 18), this.accentMat);
        bob.position.y = len + 0.03;
        bob.castShadow = true;
        pv.add(stalk, bob);
        baseZ = -side * 0.3;
      } else {
        // bunny: soft paddle ears, narrow at the root and fullest above the middle, with a softly
        // blended inner ear (concept), splayed a little outwards
        const y = 0.91 * H;
        pv.position.set(side * this.radiusAt(y) * 0.62, y - 0.03, 0);
        const leaf = (r, len, depth) => {
          const g = capsuleGeo(r, len, 12, 24);
          const gp = g.attributes.position;
          const half = len / 2 + r;
          for (let i = 0; i < gp.count; i++) {
            const t = (gp.getY(i) + half) / (2 * half); // 0 at the root, 1 at the tip
            const w = 0.72 + 0.38 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85);
            gp.setXYZ(i, gp.getX(i) * w, gp.getY(i), gp.getZ(i) * depth);
          }
          g.computeVertexNormals();
          return g;
        };
        const outer = new THREE.Mesh(leaf(0.145, 0.44, 0.52), this.earMat);
        outer.position.y = 0.34;
        const inn = new THREE.Mesh(blend(leaf(0.122, 0.40, 0.34)), innerMat);
        inn.position.set(0, 0.34, 0.042);
        outer.castShadow = true;
        pv.add(outer, inn);
        pv.rotation.x = -0.08;
        baseZ = -side * 0.33;
      }
      pv.userData.baseZ = baseZ;
      pv.rotation.z = baseZ;
      this.earGroup.add(pv);
      this.ears.push({ pv, side, type });
    }
  }

  // ---------- ears and hats ----------
  /**
   * Ears and a hat share the top of the head. A hat that covers it gets real ear holes: each ear comes
   * out through the cloth, with a stitched cuff that follows the exact line where the two meet.
   * `side` (a tall hat) first moves the ears out to the hat's wall: how high above its edge, and how far they lean out.
   */
  earHoles(crowns, color, side = null) {
    if (!this.ears?.length || this.opts.ears === 'lop') return;
    const cuff = withRim(this.clothMaterial(null, color, { roughness: .9, bumpScale: .2 }), .3);
    const ray = new THREE.Raycaster();
    this.root.updateWorldMatrix(true, true);
    const toWorld = this.pivot.matrixWorld, toLocal = toWorld.clone().invert();
    const unit = toWorld.getMaxScaleOnAxis();
    /** The first point of the hat met along dir, in the body's own frame */
    const hit = (from, dir) => {
      ray.set(from.clone().applyMatrix4(toWorld), dir.clone().transformDirection(toWorld));
      ray.far = 3 * unit;
      const h = ray.intersectObjects(near || crowns, false)[0];
      return h ? h.point.applyMatrix4(toLocal) : null;
    };
    let near = null;
    /** The hat's triangles round an ear, so the many rays of its edge are quick */
    const close = (from, axis) => crowns.map((crown) => {
      const at = crown.geometry.attributes.position, old = crown.geometry.index, index = [];
      const toHat = crown.matrixWorld.clone().invert().multiply(toWorld);
      const o = from.clone().applyMatrix4(toHat), d = axis.clone().transformDirection(toHat), p = new THREE.Vector3();
      const inside = new Uint8Array(at.count);
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).sub(o);
        const t = p.dot(d);
        inside[i] = t > -.2 && p.addScaledVector(d, -t).length() < .36 ? 1 : 0;
      }
      for (let i = 0; i < old.count; i += 3) {
        const a = old.getX(i), b = old.getX(i + 1), c = old.getX(i + 2);
        if (inside[a] || inside[b] || inside[c]) index.push(a, b, c);
      }
      const g = new THREE.BufferGeometry().setAttribute('position', at).setIndex(index);
      const m = new THREE.Mesh(g, crown.material);
      m.matrixWorld.copy(crown.matrixWorld);
      return m;
    });
    const type = this.opts.ears;
    // half the ear's width and depth, at a distance along it from its root
    const girth = (t) => {
      if (type === 'bear') return [Math.sqrt(Math.max(.002, .19 ** 2 - (t - .1) ** 2)), .55];
      if (type === 'mouse') return [Math.sqrt(Math.max(.002, .27 ** 2 - (t - .2) ** 2)), .34];
      if (type === 'cat') return [Math.max(.05, .175 - .30 * Math.max(0, t - .05)), .48];
      if (type === 'antenna') return [.042, 1];
      const k = THREE.MathUtils.clamp((t + .025) / .73, 0, 1);
      return [.145 * (.72 + .38 * Math.sin(Math.min(1, k * 1.15) * Math.PI * .85)), .52];
    };
    for (const e of this.ears) {
      if (side) {
        const lean = side.lean * (type === 'cat' ? .85 : 1);
        const wall = hit(new THREE.Vector3(e.side * 2, side.y, side.z || 0), new THREE.Vector3(-e.side, 0, 0));
        if (!wall) continue;
        const root = { bear: .03, cat: .09, mouse: .05, antenna: .06 }[type] ?? .13;
        const axis = new THREE.Vector3(e.side * Math.sin(lean), Math.cos(lean), 0);
        e.pv.position.copy(wall).addScaledVector(axis, -root);
        e.pv.userData.baseZ = -e.side * lean;
        e.pv.rotation.set(0, 0, e.pv.userData.baseZ);
      }
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.pv.rotation.x, 0, e.pv.userData.baseZ));
      const axis = Y.clone().applyQuaternion(turn), across = new THREE.Vector3(1, 0, 0).applyQuaternion(turn), deep = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
      const far = e.pv.position.clone().addScaledVector(axis, 1.4), back = axis.clone().negate();
      const middle = hit(far, back);
      if (!middle) continue;
      let line = [];
      near = close(e.pv.position, axis);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        let t = middle.clone().sub(e.pv.position).dot(axis), p = null;
        for (let pass = 0; pass < 3; pass++) {
          const [w, d] = girth(t);
          p = hit(far.clone().addScaledVector(across, Math.cos(a) * w).addScaledVector(deep, Math.sin(a) * w * d), back);
          if (!p) break;
          t = p.clone().sub(e.pv.position).dot(axis);
        }
        if (p && t > -.05) line.push(p);
      }
      near = null;
      if (line.length < 40) continue; // the ear stands partly clear of the hat: no hole to sew
      const m = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(line, true), 72, .0165, 10, true), cuff);
      this.acc.add(m);
    }
  }
  /** Something small on top of the head (a cap, a crown) sits between the ears: they stand a little further apart to make room. */
  spreadEars(radius) {
    if (!['bunny', 'cat', 'antenna', 'mouse'].includes(this.opts.ears)) return;
    for (const e of this.ears) {
      const x = Math.max(Math.abs(e.pv.position.x), radius + ({ antenna: .05, cat: .13, mouse: .17 }[this.opts.ears] ?? .105));
      const y = this.headTopAt(x);
      if (y < e.pv.position.y) e.pv.position.y = y - .045;
      e.pv.position.x = e.side * x;
    }
  }

  // ---------- accessories, fitted to this body ----------
  /** The Heart marking: a cream heart on the tummy, painted on a thin skin that hugs the body (crisp at any size) */
  buildHeart(color, feel) {
    const { H } = this.shape;
    const [cv, x] = canvas(256);
    x.clearRect(0, 0, 256, 256);
    x.fillStyle = '#ffffff';
    x.beginPath();
    for (let i = 0; i <= 96; i++) {
      const t = (i / 96) * Math.PI * 2;
      if (this.opts.markings === 'star') {
        const r = 92 * (1 + 0.24 * Math.cos(5 * t) + 0.05 * Math.cos(10 * t)) / 1.1;
        x[i ? 'lineTo' : 'moveTo'](128 + r * Math.sin(t), 134 - r * Math.cos(t));
        continue;
      }
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const px = 128 + hx * 7.2, py = 120 - hy * 7.2;
      if (i) x.lineTo(px, py);
      else x.moveTo(px, py);
    }
    x.fill();
    const tex = ownedCanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    // below the mouth on every body, also the short round ones
    const room = this.faceY - 0.31, half = room - 0.25 < 0.3 * H - 0.02 ? 0.21 : 0.25;
    const yc = Math.min(0.3 * H, room - half);
    const geo = sweep((u, v, out) => {
      const y = yc + (v - 0.5) * 2 * half;
      this.surface(y, ((u - 0.5) * 2 * half) / this.radiusAt(y), 0.004, out);
    }, 24, 24);
    const m = new THREE.MeshStandardMaterial({ color: color.clone(), map: tex, transparent: true, depthWrite: false, roughness: Math.max(0.35, feel.roughness), envMapIntensity: feel.env ?? 1, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
    m.userData.rim = true;
    const patch = new THREE.Mesh(geo, m);
    patch.userData.noShadow = true;
    this.acc.add(patch);
   
  }
  /** A fluffy wool ball: every tuft stands out of the round, so its edge is soft. */
  pompom(r, color) {
    const g = sphereGeo(r, 56, 40);
    const p = g.attributes.position;
    const k = .111 / r;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * k, y = p.getY(i) * k, z = p.getZ(i) * k;
      const pile = 1 + .054 * Math.sin(131 * x + 82 * y) * Math.cos(125 * z - 61 * y) + .041 * Math.cos(97 * y + 83 * z) * Math.sin(84 * x - 43 * z);
      p.setXYZ(i, p.getX(i) * pile, p.getY(i) * pile, p.getZ(i) * pile);
    }
    g.computeVertexNormals();
    return new THREE.Mesh(g, withRim(this.clothMaterial(null, color, { bumpMap: textileMap('fleece'), roughness: .98, bumpScale: .5, sheen: .4 }), .25));
  }
  /** The height near the top of the head where the body is r wide (for things that sit on the head) */
  yAtRadius(r) {
    const { H } = this.shape;
    for (let y = H; y > H * 0.5; y -= 0.004) if (this.radiusAt(y) >= r) return y;
    return H * 0.5;
  }
  lathe(y0, off, segs = 28) {
    const { H } = this.shape;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const y = y0 + ((H - y0) * i) / segs;
      const n = this.normalAt(Math.min(y, H * 0.9995), 0);
      pts.push(new THREE.Vector2(Math.max(0.0001, this.radiusAt(y) + n.z * off), y + n.y * off));
    }
    pts.push(new THREE.Vector2(0.0001, H + off));
    return latheGeo(pts, 96);
  }
  bow(color) {
    const g = new THREE.Group();
    const c = new THREE.Color(color);
    const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.45, sheen: 0.7, sheenRoughness: 0.4, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.4), clearcoat: 0.1 });
    const wing = new THREE.Shape();
    wing.moveTo(0.02, -0.028);
    wing.quadraticCurveTo(0.09, -0.04, 0.15, -0.072);
    wing.quadraticCurveTo(0.185, -0.085, 0.188, -0.04);
    wing.lineTo(0.188, 0.04);
    wing.quadraticCurveTo(0.185, 0.085, 0.15, 0.072);
    wing.quadraticCurveTo(0.09, 0.04, 0.02, 0.028);
    wing.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wing, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.026, bevelSize: 0.018, bevelSegments: 8, curveSegments: 24 });
    wingGeo.translate(0, 0, -0.01);
    const wp = wingGeo.attributes.position;
    for (let i = 0; i < wp.count; i++) wp.setZ(i, wp.getZ(i) - wp.getX(i) ** 2 * 0.85); // bent to the round body, so its tips don't stand off
    wingGeo.computeVertexNormals();
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, m);
      w.scale.x = s;
      w.castShadow = true;
      g.add(w);
    }
    const k = new THREE.Shape();
    const kw = 0.034, kh = 0.04, kr = 0.016;
    k.moveTo(-kw + kr, -kh);
    k.lineTo(kw - kr, -kh);
    k.quadraticCurveTo(kw, -kh, kw, -kh + kr);
    k.lineTo(kw, kh - kr);
    k.quadraticCurveTo(kw, kh, kw - kr, kh);
    k.lineTo(-kw + kr, kh);
    k.quadraticCurveTo(-kw, kh, -kw, kh - kr);
    k.lineTo(-kw, -kh + kr);
    k.quadraticCurveTo(-kw, -kh, -kw + kr, -kh);
    const knotGeo = new THREE.ExtrudeGeometry(k, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.014, bevelSegments: 6, curveSegments: 12 });
    const knot = new THREE.Mesh(knotGeo, m);
    knot.position.z = 0.002;
    g.add(knot);
    return g;
  }
  // ---------- clothes (wardrobe.ts): a shirt wraps the body, a cap sits on the head ----------
  /** A colour the wearer picked for the hat or the neck piece, else the piece's own */
  pickedColor(key, own) {
    const hex = this.opts[key];
    return new THREE.Color(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : own);
  }
  capItem() {
    const h = this.opts.head;
    const item = h === 'baseball' || h === 'baseball-big' ? resolveWear('hollo-cap') : h && h.startsWith('w:') ? resolveWear(h) : undefined;
    return item && item.slot === 'head' ? item : undefined;
  }
  /** A cap is small and perched on top unless it's the big one that covers the head. */
  capIsBig(item) {
    if (this.opts.capFit) return this.opts.capFit === 'big';
    return this.opts.head === 'baseball-big' || (this.opts.head !== 'baseball' && item?.fit === 'full');
  }
  capY0() {
    return Math.max(this.faceY + 0.29, 0.7 * this.shape.H);
  }
  clothMaterial(map, color, extra = {}) {
    const c = new THREE.Color(color);
    const fabric = extra.bumpMap || this.tex.fuzz.clone();
    if (!extra.bumpMap) {
      fabric.repeat.set(6, 3);
      fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping;
      fabric.needsUpdate = true;
    }
    return new THREE.MeshPhysicalMaterial({
      color: map ? '#ffffff' : c, map, roughness: 0.82, sheen: 0.55, sheenRoughness: 0.5,
      sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.45), bumpMap: fabric, bumpScale: 0.25, side: THREE.DoubleSide, ...extra,
    });
  }
  buildShirt() {
    const item = resolveWear(this.opts.shirt);
    if (!item || item.slot !== 'shirt') return;
    const { H } = this.shape;
    const jersey = item.style === 'jersey';
    const knit = item.cut === 'knit';
    const elf = item.id === 'elf-knit';
    const camp = item.cut === 'camp';
    const varsity = item.cut === 'varsity';
    const rain = item.cut === 'rain';
    const color = /^#[0-9a-f]{6}$/i.test(this.opts.shirtColor || '') ? this.opts.shirtColor : item.color;
    if (item.cut === 'dungarees') return buildDungarees(this, KIT, item, color);
    const trim = item.trim || new THREE.Color(color).offsetHSL(0, 0, inkFor(color) === '#fff8ee' ? 0.12 : -0.1).getStyle();
    const outerwear = varsity || rain;
    const tailored = camp || outerwear;
    const yTop = this.faceY - (tailored ? .12 : knit ? .265 : .34);
    const yBot = outerwear ? H * (rain ? .132 : .151) : Math.max((knit && !elf ? .145 : .12) * H, knit ? .14 : .17);
    const span = yTop - yBot;
    if (span < 0.2) return;
    const off = (v) => (knit ? 0.032 : 0.016) + 0.014 * (1 - v) * (1 - v); // a little looser at the hem
    // u: round the body (front at u = 0.25, back at 0.75, seam under the right arm); v: hem → collar
    // a tee's round neck dips a little in front, so it reads as a collar, not a straight rim
    const vee = Math.min(camp ? 0.14 : 0.1, span * (camp ? 0.27 : 0.16));
    const scoop = (phi) => (jersey || camp ? vee * Math.max(0, 1 - Math.abs(phi) / 0.5) : 0.07 * Math.pow(Math.max(0, Math.cos(phi)), 2));
    const tau = Math.PI * 2;
    const edge = (v) => varsity ? .052 + .085 * THREE.MathUtils.smoothstep(v, .61, 1) : camp ? .009 + .24 * v ** 7 : .004;
    const cutAngle = (u, v) => THREE.MathUtils.lerp(edge(v), tau - edge(v), u);
    const jacketWidth = this.radiusAt((this.shape.arm || .45) * H);
    const cutPoint = (v, phi, out, extra = 0) => {
      const front = Math.max(0, Math.cos(phi));
      if (!outerwear) {
        const y = THREE.MathUtils.lerp(yBot + .038 * front ** 2, yTop - .245 * front ** 3, v);
        const fullness = .038 * Math.sin(Math.PI * v) + .043 * (1 - front) * v ** 2;
        return this.surface(y, phi, .036 + fullness + extra, out);
      }

      // Draft the jacket at fixed heights. Radial clearance fits every body without bending the hem up.
      const neck = (rain ? .211 : .177) * front ** 2.6;
      const shoulder = rain ? 0 : .050 * Math.sin(phi) ** 2;
      const y = THREE.MathUtils.lerp(yBot, yTop + shoulder - neck, v);
      const body = this.radiusAt(y);
      const ease = jacketWidth * (rain ? 1.03 - .11 * v : .91 + .055 * Math.sin(Math.PI * v));
      const neckline = THREE.MathUtils.smoothstep(v, .67, 1);
      const allowance = (ease - body + Math.hypot(ease - body, .047)) / 2;
      const sideEase = varsity ? .021 * Math.sin(phi) ** 4 : 0;
      const width = body + allowance * (1 - neckline) + THREE.MathUtils.lerp(rain ? .064 : .062 - sideEase, .025, neckline);
      const depthGap = width * .93 - (body + .022);
      const depth = body + .022 + (depthGap + Math.hypot(depthGap, .033)) / 2;
      const fold = Math.sin(Math.PI * v) * (.010 * Math.cos(7 * phi + 3.4 * v) + .006 * Math.sin(13 * phi - 5 * v));
      const flatten = 1 + THREE.MathUtils.lerp(.128, .025, neckline) * Math.sin(2 * phi) ** 2;
      return out.set(Math.sin(phi) * ((width + fold) * flatten + extra), y,
        Math.cos(phi) * ((depth + fold) * flatten + extra));
    };
    const sweaterPoint = (u, v, out, extra = 0) => {
      const phi = (u - .25) * tau;
      const front = Math.max(0, Math.cos(phi));
      const y = THREE.MathUtils.lerp(yBot, yTop - (elf ? .183 * front ** 2.7 : .189 * front ** 2.1), v);
      const fuller = .016 * Math.sin(Math.PI * v) + .013 * Math.cos(phi * 5 + v * 4) * Math.sin(Math.PI * v);
      const ease = elf ? .047 - .019 * v : .053;
      const ribs = elf ? .004 * Math.cos(phi * 32 + .28 * Math.sin(v * tau)) * Math.sin(Math.PI * v) : 0;
      const r = this.radiusAt(y) + ease + fuller + ribs + extra;
      return out.set(Math.sin(phi) * r, y, Math.cos(phi) * r);
    };
    const geo = sweep((u, v, out) => {
      if (tailored) cutPoint(v, cutAngle(u, v), out);
      else if (knit) sweaterPoint(u, v, out);
      else {
        const phi = u * tau - Math.PI / 2;
        this.surface(yBot + (span - scoop(phi)) * v, phi, off(v), out);
      }
    }, 144, 48);

    // the cloth: colour, hem, piping and the print, on a canvas
    const W = 2048, Hc = 1024;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hc;
    const x = cv.getContext('2d');
    const yc = yBot + span * 0.6; // middle of the chest
    const rc = this.radiusAt(yc) + off(0.6);
    const sx = W / (Math.PI * 2 * rc), sy = Hc / span;
    const py = (y) => (1 - (y - yBot) / span) * Hc; // body height → canvas row
    const armY = (this.shape.arm || 0.45) * H;
    // fit a print into the room between the collar and the hem, so on a short or round body it
    // shrinks and keeps its spacing instead of running into the neckline
    const fitOnce = (layers, cx, collar) => {
      const box = printBox(layers);
      const top = yTop - collar - 0.025, bottom = yBot + 0.05 + 0.015;
      if (!box) return { k: 1, at: { cx, cy: py(yc), sx, sy, cloth: color, from: item.color } };
      const room = Math.max(0.08, top - bottom);
      const wide = rc * 1.25; // what you see of the chest from the front
      const k = Math.min(1.1, room / Math.max(0.01, box.top - box.bottom), wide / Math.max(0.01, box.right - box.left));
      const mid = Math.min(top - k * box.top, Math.max(bottom - k * box.bottom, (top + bottom) / 2 + 0.01 - (k * (box.top + box.bottom)) / 2));
      return { k, at: { cx, cy: py(mid), sx: sx * k, sy: sy * k, cloth: color, from: item.color } };
    };
    // when a body is too short for the whole print, keep what matters most (the number, else the
    // logo) big enough to read, rather than shrinking everything to a smudge
    const fit = (layers, cx, collar) => {
      const all = fitOnce(layers, cx, collar);
      if (!layers || layers.length < 2 || all.k >= 0.62) return { layers, at: all.at };
      const nums = layers.filter((l) => l.type === 'number');
      const keep = [...(nums.length ? nums : layers.filter((l) => l.type === 'logo')), ...layers.filter((l) => l.mine)]; // your own words always stay
      if (!keep.length || keep.length === layers.length) return { layers, at: all.at };
      const few = fitOnce(keep, cx, collar);
      return few.k > all.k * 1.3 ? { layers: keep, at: few.at } : { layers, at: all.at };
    };
    const tex = ownedCanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (tailored) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.offset.x = .25;
    }
    const paint = () => {
      x.globalCompositeOperation = 'source-over';
      x.clearRect(0, 0, W, Hc);
      x.fillStyle = color;
      x.fillRect(0, 0, W, Hc);
      if (knit) {
        x.save();
        x.globalAlpha = elf ? .51 : .28;
        x.globalCompositeOperation = 'soft-light';
        const pattern = textileMap('knit').image;
        for (const left of [0, W / 2]) x.drawImage(pattern, left, 0, W / 2, Hc);
        if (elf) {
          // Bring out the yarn on evergreen cloth, including on the unlit side of the stage.
          x.globalCompositeOperation = 'screen';
          x.globalAlpha = .085;
          for (const left of [0, W / 2]) x.drawImage(pattern, left, 0, W / 2, Hc);
        }
        x.restore();
        if (elf) this.paintElfYoke(x, W, Hc, color, trim);
      } else if (camp) {
        x.fillStyle = trim;
        for (const row of [0.30, 0.68]) x.fillRect(0, row * Hc, W, Hc * 0.17);
      }
      // a soft rib at the hem
      x.fillStyle = new THREE.Color(color).offsetHSL(0, 0, -0.05).getStyle();
      x.fillRect(0, Hc - 0.05 * sy, W, 0.05 * sy);
      if (jersey) {
        // piping down the sides
        for (const cx of [W * 0.5, 0, W]) x.fillRect(cx - 0.018 * sx, py(armY - 0.1), 0.036 * sx, Hc);
      }
      // your own words, on any shirt: under the print on the front, or across the shoulders on the back
      const words = String(this.opts.shirtText || '').trim().slice(0, 16);
      const onBack = this.opts.shirtTextAt === 'back';
      let frontLayers = (item.print || []).filter((l) => l.type !== 'stripe' && !(varsity && l.value === 'mark:hollo'));
      let backLayers = item.back || [];
      if (words) {
        const base = { type: 'text', value: words, font: jersey ? 'block' : 'rounded', mine: true };
        if (onBack) {
          // a name goes above the number, like a team shirt (it takes the place of a small back logo)
          if (backLayers.some((l) => l.type !== 'logo')) backLayers = backLayers.filter((l) => l.type !== 'logo');
          const b = printBox(backLayers);
          backLayers = [...backLayers, { ...base, y: b ? b.top + 0.12 : 0.05, size: 0.09 }];
        } else {
          // your words take the place of the shirt's own word (the biggest one), in its style;
          // a shirt with no word gets them under its print
          const words0 = frontLayers.filter((l) => l.type === 'text');
          const main = words0.sort((a, b) => (b.size || 0.1) - (a.size || 0.1))[0];
          if (main) frontLayers = frontLayers.map((l) => (l === main ? { ...l, value: words, mine: true } : l));
          else {
            const b = printBox(frontLayers);
            frontLayers = [...frontLayers, { ...base, y: b ? b.bottom - 0.07 : 0, size: b ? 0.085 : 0.1 }];
          }
        }
      }
      const front = fit(frontLayers, W * .25 + (varsity ? .29 * sx : rain ? .25 * sx : 0),
        elf ? span * .39 : varsity ? .080 : jersey ? vee + .025 : .09);
      // stripes are the cloth's own pattern: drawn at full size, under the print, placed from where
      // the print ended up (a sash under the word stays under it on a short body too)
      const stripes = (item.print || []).filter((l) => l.type === 'stripe');
      if (stripes.length) paintPrint(x, stripes, { cx: W * 0.25, cy: frontLayers.length ? front.at.cy : py(yc), sx, sy, cloth: color, from: item.color });
      paintPrint(x, front.layers, front.at, () => {
        paint();
        tex.needsUpdate = true;
      });
      const back = fit(backLayers, W * 0.75, elf ? span * .39 : .05);
      paintPrint(x, back.layers, back.at);
    };
    paint();
    tex.needsUpdate = true;
    const knitDetail = { bumpMap: textileMap('sweater-knit'), bumpScale: elf ? .27 : .34, roughness: .91 };
    if (elf) {
      Object.assign(knitDetail, {
        sheen: .26, sheenRoughness: .85,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color('#dfd6ae'), .18),
      });
    }
    const shell = { bumpMap: textileMap('twill'), roughness: .74, clearcoat: .22, clearcoatRoughness: .55, bumpScale: .42, sheen: .24 };
    const weave = { bumpMap: textileMap(camp ? 'linen' : 'fleece'), roughness: .89, bumpScale: camp ? .59 : .23, sheen: .54 };
    const material = rain ? shell : weave;
    const mat = this.clothMaterial(tex, color, tailored ? material : knit ? knitDetail : {});
    if (elf) withRim(mat, .30);
    const shirt = new THREE.Mesh(geo, mat);
    shirt.receiveShadow = true;
    this.acc.add(shirt);

    if (tailored) {
      this.buildTailoredDetails({ camp, varsity, rain, color, trim, cutPoint, cutAngle, edge, material });
      return;
    }
    if (knit) {
      this.buildSweaterDetails(color, knitDetail, sweaterPoint, elf ? trim : undefined);
      return;
    }

    // a ribbed collar on every shirt: round on a tee, a V in the trim colour on a jersey, so the
    // shirt has a clean edge against the fur
    const ribMat = this.clothMaterial(null, jersey || item.trim ? trim : new THREE.Color(color).offsetHSL(0, 0, -0.04).getStyle());
    const ring = [];
    for (let i = 0; i < 160; i++) {
      const phi = (i / 160) * Math.PI * 2 - Math.PI;
      ring.push(this.surface(yTop - scoop(phi), phi, off(1) + 0.004));
    }
    const collar = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(ring, true, 'catmullrom', 0.2), 200, jersey ? .024 : .02, 10, true), ribMat);
    collar.castShadow = true;
    // a scarf or bandana covers the neckline: the collar would poke through the knit
    if (this.opts.neck !== 'scarf' && this.opts.neck !== 'bandana') this.acc.add(collar);
    if (!jersey) {
      // short sleeves from the shoulder that move with the arms
      const sleeveMat = this.clothMaterial(null, color);
      for (const arm of this.arms || []) {
        const limb = arm.pv.children[0];
        if (!limb) continue;
        // from inside the body down to just above the elbow, wider at the opening
        const sleeve = new THREE.Mesh(sweep((u, v, out) => {
          const a = u * Math.PI * 2, close = Math.max(0, (v - .5) / .5);
          const r = .098 * Math.sqrt(Math.max(0, 1 - close ** 2.4)) + .004 * Math.sin(a * 4) * Math.sin(Math.PI * v); // rounded over the shoulder
          out.set(r * Math.sin(a) - arm.side * .055 * v ** 1.5, .002 + .205 * v, r * .86 * Math.cos(a));
        }, 32, 16, true), sleeveMat);
        const cuff = new THREE.Mesh(torusGeo(.093, .012, 8, 28), ribMat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.y = .002;
        cuff.scale.y = 0.84;
        sleeve.castShadow = cuff.castShadow = true;
        limb.add(sleeve, cuff);
      }
    }
  }
  paintElfYoke(ctx, width, height, color, trim) {
    const rows = [
      '...*...',
      '...x...',
      '..xxx..',
      '...x...',
      '..xxx..',
      '.xxxxx.',
      '...x...',
    ];
    const branch = new THREE.Color(color).lerp(new THREE.Color('#b3cd9c'), .57).getStyle();
    const repeat = width / 12, stitchWidth = repeat / 8, stitchHeight = height * .033;
    ctx.save();
    ctx.lineCap = 'round';
    for (let tree = 0; tree <= 12; tree++) {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] === '.') continue;
          const x = repeat * tree + (i - 3) * stitchWidth;
          const y = height * .118 + j * stitchHeight;
          // Each colour change follows the V of the knitted stitch.
          ctx.strokeStyle = row[i] === '*' ? trim : branch;
          ctx.lineWidth = stitchHeight * .42;
          ctx.beginPath();
          ctx.moveTo(x - stitchWidth * .39, y);
          ctx.lineTo(x, y + stitchHeight * .66);
          ctx.lineTo(x + stitchWidth * .39, y);
          ctx.stroke();
        }
      });
      ctx.fillStyle = trim;
      ctx.fillRect(repeat * (tree + .5) - stitchWidth * .22, height * .226, stitchWidth * .44, stitchHeight * .46);
    }
    ctx.restore();
  }

  buildSweaterDetails(color, detail, point, elfTrim) {
    const yarn = this.clothMaterial(null, color, detail);
    const ribDetail = { ...detail, bumpMap: this.tex.knit, bumpScale: .23 };
    const rib = this.clothMaterial(null, new THREE.Color(color).offsetHSL(0, 0, elfTrim ? .018 : -.025), ribDetail);
    const goldYarn = elfTrim ? this.clothMaterial(null, elfTrim, ribDetail) : null;
    if (goldYarn) {
      withRim(yarn, .34);
      withRim(rib, .34);
      withRim(goldYarn, .42);
    }
    const band = (u, v, out, collar, raise = 0) => {
      const angle = u * Math.PI * 2;
      const fold = Math.sin(Math.PI * v);
      const ribbing = (.5 + .5 * Math.cos((collar ? 54 : 72) * angle)) ** 1.8;
      const thickness = (.012 + .008 * ribbing) * fold;
      point(u, collar ? 1 : (elfTrim ? .14 : .092) * v, out, (collar ? -.025 : -.008) + thickness + .027 * fold + raise);
      if (collar) out.y += (elfTrim ? .113 : .133) * v;
      const radius = Math.hypot(out.x, out.z);
      const clearance = Math.max(0, this.radiusAt(out.y) + .018 - radius);
      out.x *= 1 + clearance / radius;
      out.z *= 1 + clearance / radius;
    };
    const hem = new THREE.Mesh(sweep((u, v, out) => band(u, v, out, false), 288, 13, true), rib);
    this.acc.add(hem);
    const collarVisible = !['scarf', 'bandana'].includes(this.opts.neck);
    if (collarVisible) this.acc.add(new THREE.Mesh(sweep((u, v, out) => band(u, v, out, true), 288, 16, true), rib));
    if (goldYarn) {
      this.acc.add(new THREE.Mesh(sweep((u, v, out) => band(u, .23 + .24 * v, out, false, .004), 288, 5, true), goldYarn));
      if (collarVisible) {
        this.acc.add(new THREE.Mesh(sweep((u, v, out) => band(u, .61 + .18 * v, out, true, .004), 288, 5, true), goldYarn));
      }
    }
    for (const { pv, side } of this.arms) {
      const sleeve = sweep((u, v, out) => {
        const a = u * Math.PI * 2;
        const r = .109 + .028 * Math.sin(Math.PI * v) - .014 * v;
        out.set(Math.sin(a) * r - side * .064 * v, -.059 + .285 * v, Math.cos(a) * r * .9);
      }, 48, 21, true);
      const cuffPoint = (u, v, out, raise = 0) => {
        const a = u * Math.PI * 2;
        const r = .105 + .008 * (.5 + .5 * Math.cos(a * 22)) * Math.sin(v * Math.PI) + raise;
        out.set(Math.sin(a) * r, -.077 + .050 * v, Math.cos(a) * r * .92);
      };
      const cuff = sweep(cuffPoint, 96, 12, true);
      const arm = pv.children[0];
      arm.add(new THREE.Mesh(sleeve, yarn), new THREE.Mesh(cuff, rib));
      if (goldYarn) arm.add(new THREE.Mesh(sweep((u, v, out) => cuffPoint(u, .16 + .30 * v, out, .003), 96, 4, true), goldYarn));
    }
  }
  buildTailoredDetails({ camp, varsity, rain, color, trim, cutPoint, cutAngle, edge, material }) {
    const shade = new THREE.Color(color).multiplyScalar(.61);
    const main = this.clothMaterial(null, color, material);
    const piping = this.clothMaterial(null, shade, material);
    const rib = this.clothMaterial(null, color, { bumpMap: textileMap('knit'), bumpScale: .62 });
    const light = this.clothMaterial(null, trim, material);
    const pocketCloth = rain && this.clothMaterial(null, new THREE.Color(color).offsetHSL(0, 0, -.035), material);
    const flapCloth = rain && this.clothMaterial(null, new THREE.Color(color).offsetHSL(0, 0, .038), material);
    const hardware = new THREE.MeshPhysicalMaterial({
      color: rain ? '#e8ba91' : varsity ? '#f5dcb2' : '#d6ad73',
      roughness: .33, metalness: rain || varsity ? .34 : .56, clearcoat: .34,
    });
    const eyelet = new THREE.MeshStandardMaterial({ color: '#552e30', roughness: .44, metalness: .40 });
    const thread = this.clothMaterial(null, new THREE.Color(color).lerp(new THREE.Color('#edd0ad'), .32), material);
    const drawstring = this.clothMaterial(null, '#d9b896', { bumpMap: textileMap('knit'), bumpScale: .40 });
    const point = (v, phi, extra = 0) => {
      const out = new THREE.Vector3();
      cutPoint(v, phi, out, extra);
      return out;
    };
    const orientDetail = (obj, v, phi) => {
      if (camp) return this.orientOn(obj, obj.position.y, phi);
      const across = point(v, phi + .008).sub(point(v, phi - .008)).normalize();
      const rise = point(v + .008, phi).sub(point(v - .008, phi)).normalize();
      const normal = across.clone().cross(rise).normalize();
      const up = normal.clone().cross(across);
      obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, normal));
    };
    const stitch = (path, radius, mat) => new THREE.Mesh(
      tubeGeo(new THREE.CatmullRomCurve3(path), Math.max(32, path.length * 2), radius, 9), mat,
    );
    const garmentStrip = (from, to, mat, extra = 0) => {
      this.acc.add(new THREE.Mesh(sweep((u, v, out) => {
        const level = THREE.MathUtils.lerp(from, to, v);
        cutPoint(level, cutAngle(u, level), out, extra);
      }, 120, 8), mat));
    };

    const snap = (v, phi, offset, closed = true, size = .029) => {
      const button = new THREE.Group();
      button.position.copy(point(v, phi, offset));
      orientDetail(button, v, phi);
      const disk = new THREE.Mesh(sphereGeo(size * .85, 22, 12), closed ? hardware : eyelet);
      disk.scale.z = .42;
      const lip = new THREE.Mesh(torusGeo(size * .82, size * .15, 8, 28), closed ? eyelet : hardware);
      lip.position.z = .004;
      button.add(disk, lip);
      this.acc.add(button);
    };

    if (varsity) {
      garmentStrip(.004, .157, rib, .019);
      garmentStrip(.036, .061, light, .023);
      garmentStrip(.092, .117, light, .023);
      const badge = Array.from({ length: 17 }, (_, i) => {
        const a = Math.PI * i / 16;
        return point(.70 + .090 * Math.sin(a), .481 + .061 * Math.cos(a), .010);
      });
      badge.unshift(point(.58, .542, .010));
      badge.push(point(.58, .420, .010));
      this.acc.add(stitch(badge, .0075, light));
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(.026), light);
      spark.position.copy(point(.666, .481, .013));
      orientDetail(spark, .666, .481);
      spark.scale.set(.56, 1.0, .26);
      this.acc.add(spark);
    } else if (rain) {
      garmentStrip(.015, .059, main, .013);
      // One overlap with the buttons in its middle, as on a waterproof coat.
      this.acc.add(new THREE.Mesh(sweep((u, v, out) => {
        cutPoint(v, (u - .5) * .152, out, .022 + .013 * Math.sin(Math.PI * u));
      }, 20, 48), main));
      for (const side of [-1, 1]) {
        this.acc.add(stitch(Array.from({ length: 27 }, (_, i) => point(i / 26, side * .070, .027)), .004, thread));
      }
      for (const t of [.16, .43, .70, .90]) snap(t, 0, .042, true, .036);
    } else {
      garmentStrip(.017, .042, piping, .010);
    }
    for (const side of [-1, 1]) {
      if (varsity) {
        const overlock = Array.from({ length: 21 }, (_, i) => {
          const v = .145 + .735 * i / 20;
          return point(v, side * (1.77 + .069 * Math.sin(Math.PI * v)), .004);
        });
        this.acc.add(stitch(overlock, .004, piping));
      }
      if (!rain) {
        this.acc.add(new THREE.Mesh(sweep((u, v, out) => {
          cutPoint(v, side * (edge(v) + .076 * u), out, .017 + .009 * Math.sin(Math.PI * u));
        }, 12, 48), varsity ? rib : main));
        const facing = Array.from({ length: 25 }, (_, n) => point(n / 24, side * edge(n / 24), .012));
        this.acc.add(stitch(facing, camp ? .009 : .012, piping));
        const seam = Array.from({ length: 26 }, (_, i) => point(i / 25, side * (edge(i / 25) + .081), .026));
        this.acc.add(stitch(seam, .004, thread));
        const buttons = varsity ? [.12, .39, .66, .85] : [.24, .48, .72];
        for (const t of buttons) {
          if (varsity || side === 1) snap(t, side * (edge(t) + .043), .030, side === 1);
        }
      }
      if (rain || varsity) {
        const low = rain ? .19 : .22;
        const high = rain ? .49 : .32;
        const near = rain ? .23 : .30;
        const depth = rain ? .37 : .23;
        const patch = (u, v, out) => {
          const rounding = rain ? .027 * (1 - Math.sin(Math.PI * v)) ** 4 : 0;
          const phi = side * (near + rounding + (depth - 2 * rounding) * u - (varsity ? .025 * v : 0));
          cutPoint(THREE.MathUtils.lerp(low, high, v) + (varsity ? .21 * u : 0), phi, out,
            (rain ? .015 : .019) + .031 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v));
        };
        this.acc.add(new THREE.Mesh(sweep(patch, 24, 14), varsity ? light : pocketCloth));
        for (const v of [0, 1]) {
          const lip = Array.from({ length: 18 }, (_, i) => {
            const out = new THREE.Vector3();
            patch(i / 17, v, out);
            return out;
          });
          this.acc.add(stitch(lip, .005, varsity ? light : piping));
        }
        if (rain) {
          for (const u of [0, 1]) {
            const sideSeam = Array.from({ length: 15 }, (_, n) => {
              const out = new THREE.Vector3();
              patch(u, n / 14, out);
              return out;
            });
            this.acc.add(stitch(sideSeam, .006, piping));
          }
          const flap = (u, v, out) => {
            cutPoint(.412 + .099 * v - .044 * Math.sin(Math.PI * u) * (1 - v),
              side * (near - .018 + (depth + .036) * u), out, .058 + .010 * Math.sin(Math.PI * u));
          };
          this.acc.add(new THREE.Mesh(sweep(flap, 24, 12), flapCloth));
          const rolledEdge = Array.from({ length: 19 }, (_, i) => {
            const out = new THREE.Vector3();
            flap(i / 18, 0, out);
            return out;
          });
          this.acc.add(stitch(rolledEdge, .010, pocketCloth));
          snap(.405, side * (near + depth / 2), .076, true, .026);
        }
      }
    }

    if (camp || varsity) {
      for (const side of [-1, 1]) {
        // The camp collar falls into open lapels; the varsity neck is a continuous ribbed band.
        const collar = new THREE.Mesh(sweep((u, v, out) => {
          const phi = side * THREE.MathUtils.lerp(edge(1), Math.PI, u);
          const fall = camp ? .035 + .28 * Math.exp(-((u - .10) ** 2) / .022) : .155 * THREE.MathUtils.smoothstep(u, 0, .13);
          cutPoint(1 - v * fall, phi, out, .021 + Math.sin(Math.PI * v) * .024);
        }, 60, 12), camp ? light : rib);
        this.acc.add(collar);
        if (varsity) {
          for (const band of [.29, .65]) {
            const stripe = Array.from({ length: 41 }, (_, n) => {
              const u = n / 40;
              const fall = .155 * THREE.MathUtils.smoothstep(u, 0, .13);
              return point(1 - band * fall, side * THREE.MathUtils.lerp(edge(1), Math.PI, u), .023 + Math.sin(Math.PI * band) * .024);
            });
            this.acc.add(stitch(stripe, .009, light));
          }
        }
      }
    }

    if (rain) {
      // The folded-back hood rolls down into the neckline at the front, with a deep lining behind it.
      const hood = (u, v, out, extra = 0) => {
        const phi = THREE.MathUtils.lerp(.23, Math.PI * 2 - .23, u);
        const back = Math.sin(Math.PI * u) ** .72;
        const fold = Math.sin(v * Math.PI / 2);
        const base = point(THREE.MathUtils.lerp(.98, .82, THREE.MathUtils.smoothstep(back, 0, .40)), phi);
        const neck = point(1, phi);
        const reach = .026 + .137 * back;
        const r = Math.hypot(base.x, base.z) + reach * Math.sin(Math.PI * .81 * v) + extra;
        const lift = .009 + .148 * back - .028 * Math.max(0, Math.cos(phi)) * back;
        const y = THREE.MathUtils.lerp(base.y, neck.y, v) + lift * fold;
        out.set(Math.sin(phi) * r, y, Math.cos(phi) * r);
      };
      const hoodOuter = new THREE.Mesh(sweep(hood, 72, 20), main);
      const hoodInside = new THREE.Mesh(sweep((u, v, out) => hood(u, v, out, -.024), 72, 20), piping);
      const rim = Array.from({ length: 41 }, (_, i) => {
        const out = new THREE.Vector3();
        hood(i / 40, 1, out);
        return out;
      });
      this.acc.add(hoodOuter, hoodInside, stitch(rim, .027, main));
      const hoodSeam = Array.from({ length: 21 }, (_, i) => {
        const out = new THREE.Vector3();
        hood(.5, i / 20, out, .005);
        return out;
      });
      this.acc.add(stitch(hoodSeam, .004, thread));
      const braidThread = this.clothMaterial(null, '#a88671', { roughness: .92, bumpScale: .09 });
      for (const side of [-1, 1]) {
        const u = .038;
        const start = new THREE.Vector3();
        hood(side > 0 ? u : 1 - u, .42, start, .009);
        const stop = point(.58 + (side > 0 ? .04 : 0), side * .36, .033);
        const eye = new THREE.Group();
        eye.add(new THREE.Mesh(torusGeo(.019, .005, 9, 28), hardware));
        const backing = new THREE.Mesh(new THREE.CircleGeometry(.018, 24), eyelet);
        backing.position.z = -.004;
        eye.add(backing);
        eye.position.copy(start);
        orientDetail(eye, .91, side * .45);
        const cord = new THREE.CubicBezierCurve3(start,
          point(.83, side * .41, .084), point(.68, side * .43, .044), stop);
        const rope = new THREE.Mesh(tubeGeo(cord, 40, .012, 12), drawstring);
        const coils = cord.computeFrenetFrames(48, false);
        const braid = Array.from({ length: 49 }, (_, i) => {
          const twist = i / 48 * 11 * Math.PI;
          return cord.getPointAt(i / 48)
            .addScaledVector(coils.normals[i], .012 * Math.cos(twist))
            .addScaledVector(coils.binormals[i], .012 * Math.sin(twist));
        });
        const tip = new THREE.Mesh(capsuleGeo(.014, .027, 8, 14), hardware);
        const tangent = cord.getTangentAt(1);
        tip.position.copy(stop).addScaledVector(tangent, .013);
        tip.quaternion.setFromUnitVectors(Y, tangent);
        this.acc.add(eye, rope, stitch(braid, .0027, braidThread), tip);
      }
    }

    const sleeveMat = varsity ? light : main;
    const openY = camp ? -.010 : rain ? -.128 : -.104;
    const cuffMaterial = varsity ? this.clothMaterial(null, shade, { bumpMap: textileMap('knit'), bumpScale: .48 })
      : camp ? light : piping;
    for (const { pv, side } of this.arms) {
      const limb = pv.children[0];
      const radius = camp ? .102 : rain ? .123 : .111;
      const fullness = camp ? .019 : rain ? .034 : .033;
      const inward = camp ? .02 : .153;
      const cuffDepth = camp ? .028 : rain ? .055 : .074;
      const sleevePoint = (u, v, out) => {
        const a = u * Math.PI * 2;
        const wrinkles = camp ? 0 : .008 * Math.sin(a * 3 + v * 13) * Math.sin(Math.PI * v);
        const swell = radius - .024 * v + fullness * Math.sin(Math.PI * v) + wrinkles;
        out.set(swell * Math.sin(a) - inward * side * v ** (camp ? 2 : 1.6),
          THREE.MathUtils.lerp(openY, camp ? .182 : .32, v),
          (camp ? .82 : .94) * swell * Math.cos(a) + (varsity ? .030 * Math.sin(Math.PI * v / 2) : 0));
      };
      limb.add(new THREE.Mesh(sweep(sleevePoint, 44, 24), sleeveMat));
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(radius * (camp ? 1 : 1.135), radius * (camp ? .96 : .99), cuffDepth, 40, 1, true), cuffMaterial);
      cuff.scale.z = camp ? .82 : .94;
      cuff.position.y = openY + (camp ? .012 : .017);
      limb.add(cuff);
      if (varsity) {
        for (const y of [openY + .004, openY + .032]) {
          const stripe = new THREE.Mesh(torusGeo(radius * (y === openY + .004 ? 1.05 : 1.105), .008, 8, 40), light);
          stripe.rotation.x = Math.PI / 2;
          stripe.scale.y = .94;
          stripe.position.y = y;
          limb.add(stripe);
        }
      }
    }
  }

  /** The cap's colour: what the wearer picked, else the item's own */
  capColor(item) {
    return /^#[0-9a-f]{6}$/i.test(this.opts.headColor || '') ? this.opts.headColor : item.color;
  }
  /** Where a small cap sits, worked out the same way for the cap and for its shadow on the head. */
  smallCapPlace() {
    // one cap, the same on every head: a low crown and a good long bill, worn a little forward
    const { H } = this.shape;
    const rc = 0.27, hc = rc * 0.76;
    let yb = H * 0.995;
    while (yb > H * 0.6 && this.radiusAt(yb) < rc * 0.78) yb -= 0.003;
    const tilt = 0.16;
    const A = 1.25, reach = rc * 1.3, pitch = 0.06, droop = 0.07, thick = 0.016;
    // the bill, in the cap's own frame (base at y = 0, front = +z)
    const billPoint = (u, v, out, below = 0) => {
      const a = (u - 0.5) * 2 * A;
      const sa = Math.sin(a), ca = Math.cos(a);
      const ix = rc * 0.995 * sa, iz = rc * 0.995 * ca;
      const ox = rc * 1.03 * sa, oz = (rc + reach) * ca;
      const x = ix + (ox - ix) * v, z = iz + (oz - iz) * v;
      return out.set(x, 0.004 - pitch * (z - iz) - droop * sa * sa * v - below, z);
    };
    const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0));
    const pos = new THREE.Vector3(0, yb, 0.03);
    // raise the cap just enough that every part of the bill clears the head
    let raise = 0;
    const pv = new THREE.Vector3();
    for (let i = 0; i <= 24; i++)
      for (const v of [0, 0.25, 0.5, 0.75, 1]) {
        billPoint(i / 24, v, pv, thick).applyQuaternion(rot).add(pos);
        raise = Math.max(raise, this.headTopAt(Math.hypot(pv.x, pv.z)) + 0.006 - pv.y);
      }
    pos.y += raise;
    // where the bill's tip is, for its shadow on the brow
    billPoint(0.5, 1, pv).applyQuaternion(rot).add(pos);
    return { rc, hc, pos, tilt, rot, A, reach, thick, billPoint, yF: pv.y, tipZ: pv.z };
  }
  /** How high the head's surface is at a distance h from its middle (its top half). */
  headTopAt(h) {
    const { H } = this.shape;
    let y = H;
    while (y > H * 0.4 && this.radiusAt(y) < h) y -= 0.003;
    return y;
  }
  /** Painted crown cloth: twill, panel seams with stitching, and an embroidered print on the front panel. */
  capCloth(item, color, W, Hc, frontV, fitBox, onLater) {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hc;
    const x = cv.getContext('2d');
    const tex = ownedCanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const dark = new THREE.Color(color).offsetHSL(0, 0, -0.1).getStyle();
    const light = new THREE.Color(color).offsetHSL(0, 0, 0.12).getStyle();
    const paint = () => {
      x.shadowColor = 'transparent';
      x.fillStyle = color;
      x.fillRect(0, 0, W, Hc);
      // twill: fine diagonal ribs
      x.globalAlpha = 0.07;
      x.strokeStyle = dark;
      x.lineWidth = 2;
      for (let i = -Hc; i < W; i += 7) {
        x.beginPath();
        x.moveTo(i, Hc);
        x.lineTo(i + Hc, 0);
        x.stroke();
      }
      x.globalAlpha = 1;
      // six panels; the front panel is whole, so the logo never sits on a seam
      for (let i = 0; i < 6; i++) {
        const sx0 = ((i + 0.5) / 6) * W;
        x.strokeStyle = dark;
        x.lineWidth = 5;
        x.beginPath();
        x.moveTo(sx0, 0);
        x.lineTo(sx0, Hc);
        x.stroke();
        x.strokeStyle = light;
        x.lineWidth = 1.5;
        x.setLineDash([7, 6]);
        for (const d of [-8, 8]) {
          x.beginPath();
          x.moveTo(sx0 + d, 0);
          x.lineTo(sx0 + d, Hc);
          x.stroke();
        }
        x.setLineDash([]);
      }
      // embroidery: the print raised a little off the cloth, with a soft shadow under it
      x.shadowColor = 'rgba(0,0,0,0.38)';
      x.shadowBlur = 3;
      x.shadowOffsetY = 2;
      paintPrint(x, item.print, { cx: W / 2, cy: frontV, sx: fitBox.sx, sy: fitBox.sy, cloth: color, from: item.color }, () => {
        paint();
        tex.needsUpdate = true;
        onLater?.();
      });
      x.shadowColor = 'transparent';
    };
    paint();
    tex.needsUpdate = true;
    return tex;
  }
  /** Cap cloth: a matte cotton twill. A soft sheen in its own colour, never a white one, and no rim
   *  light, so a dark cap stays rich at its edges instead of turning grey. */
  capMaterial(tex, color) {
    const m = this.clothMaterial(tex, color, { sheen: 0.3, sheenRoughness: 0.6, roughness: 0.78 });
    m.sheenColor = new THREE.Color(color).offsetHSL(0, 0.05, 0.18);
    m.vertexColors = true;
    m.userData.rim = true;
    return m;
  }
  /** Shade a crown: deeper toward its lower edge and the back, lighter on the top front. */
  shadeCrown(geo, y0, y1) {
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = THREE.MathUtils.clamp((p.getY(i) - y0) / Math.max(0.01, y1 - y0), 0, 1);
      const r = Math.hypot(p.getX(i), p.getZ(i)) || 1;
      const front = p.getZ(i) / r;
      const across = Math.abs(p.getX(i)) / r;
      // round: lighter where it faces you and the light, deeper at the lower edge, the sides and back
      let f = 0.6 + 0.4 * THREE.MathUtils.smoothstep(k, 0, 0.6);
      f *= 1 - 0.3 * across * across;
      f -= 0.12 * (1 - front) * 0.5;
      f += 0.26 * Math.exp(-((front - 0.75) ** 2 + (k - 0.55) ** 2) / 0.09); // soft sheen on the front panel
      col.set([f, f, f], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  /**
   * A curved bill that grows out of the head's surface at height yF: rounded at the front, its
   * sides bending down like a worn cap, a darker underside, a piped edge and rows of stitching.
   */
  buildBill(rootAt, phiMax, reach, color, trim, pitch = 0.22) {
    const W = 512, Hc = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hc;
    const x = cv.getContext('2d');
    x.fillStyle = color;
    x.fillRect(0, 0, W, Hc);
    x.strokeStyle = new THREE.Color(color).offsetHSL(0, 0, 0.12).getStyle();
    x.lineWidth = 2;
    x.setLineDash([8, 6]);
    for (const v of [0.45, 0.62, 0.79, 0.93]) {
      x.beginPath();
      x.moveTo(0, (1 - v) * Hc);
      x.lineTo(W, (1 - v) * Hc);
      x.stroke();
    }
    const tex = ownedCanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const root = new THREE.Vector3();
    const shape = (drop) => (u, v, out) => {
      const phi = (u - 0.5) * 2 * phiMax;
      rootAt(phi, root);
      const t = (u - 0.5) * 2;
      const across = Math.sqrt(Math.max(0, 1 - t * t));
      const L = reach * Math.pow(across, 0.55) * v; // tapers into the crown at the sides, no corners
      // the bill's curve: flat across the middle, its sides bending down
      out.set(root.x + Math.sin(phi) * L * 0.3, root.y - pitch * L - 0.09 * Math.pow(Math.abs(t), 1.6) * Math.min(1, v * 1.6) - drop, root.z + Math.cos(phi) * L);
    };
    const topGeo = sweep(shape(0), 48, 12);
    // little sheen: seen edge-on, a velvet sheen would wash the bill out to grey
    const top = new THREE.Mesh(topGeo, this.clothMaterial(tex, color, { side: THREE.FrontSide, sheen: 0.12 }));
    const under = new THREE.Mesh(sweep(shape(0.014), 48, 12), this.clothMaterial(null, new THREE.Color(color).offsetHSL(0, -0.05, -0.16).getStyle()));
    top.castShadow = under.castShadow = true;
    // no lit edge: from the front the bill is all edge, and the rim light would turn it grey
    top.material.userData.rim = under.material.userData.rim = true;
    top.material.sheenColor = new THREE.Color(color).offsetHSL(0, 0.05, 0.15);
    // the bill's edge: a rounded, piped rim joining top and underside
    const rim = [];
    for (let i = 0; i <= 48; i++) rim.push(new THREE.Vector3().fromBufferAttribute(topGeo.attributes.position, i * 13 + 12).add(new THREE.Vector3(0, -0.007, 0)));
    const edge = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(rim), 80, 0.0105, 10), this.clothMaterial(null, trim));
    const g = new THREE.Group();
    g.add(top, under, edge);
    return g;
  }
  buildCap(item) {
    // the big cap: covers the top of the head down to the brow
    const { H } = this.shape;
    const color = this.capColor(item);
    const y0 = this.capY0();
    const off = 0.034;
    const pts = [];
    const N = 30;
    for (let i = 0; i <= N; i++) {
      const y = y0 + ((H - y0) * i) / N;
      const n = this.normalAt(Math.min(y, H * 0.9995), 0);
      const k = i / N;
      const puff = 1 + 0.06 * Math.sin(k * Math.PI * 0.85);
      // never narrower than a round dome, so a pointed head still gets a round cap
      const dome = (this.radiusAt(y0) + off) * Math.pow(Math.cos((k * Math.PI) / 2), 0.7);
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.max((this.radiusAt(y) + n.z * off) * puff, dome)), y + n.y * off + 0.05 * Math.pow(k, 1.5)));
    }
    pts.push(new THREE.Vector2(0.0001, H + off + 0.05));
    const crownGeo = latheGeo(pts, 120, Math.PI, Math.PI * 2); // front at u = 0.5
    this.shadeCrown(crownGeo, y0, H + 0.08);
    const r0 = this.radiusAt(y0) + off;
    const len = profileLength(pts); // the crown's real profile, so prints keep their shape
    const W = 1024, Hc = 512;
    const sx = W / (Math.PI * 2 * r0), sy = Hc / len;
    const box = printBox(item.print);
    const panelW = ((Math.PI * 2 * r0) / 6) * 0.85;
    const k = box ? Math.min(1.2, (len * 0.4) / Math.max(0.01, box.top - box.bottom), panelW / Math.max(0.01, box.right - box.left)) : 1;
    const cy = Hc * 0.62 + (box ? (k * (box.top + box.bottom) * sy) / 2 : 0);
    const tex = this.capCloth(item, color, W, Hc, cy, { sx: sx * k, sy: sy * k });
    const crownMat = this.capMaterial(tex, color);
    const crown = new THREE.Mesh(crownGeo, crownMat);
    const button = new THREE.Mesh(sphereGeo(0.03, 16, 12), this.clothMaterial(null, item.trim || color));
    button.position.y = H + off + 0.055;
    button.scale.y = 0.6;
    const brimCol = new THREE.Color(color).offsetHSL(0, 0, -0.02).getStyle();
    const band = new THREE.Mesh(torusGeo(r0 - 0.002, 0.016, 10, 96), this.clothMaterial(null, new THREE.Color(color).offsetHSL(0, 0, -0.07).getStyle()));
    band.rotation.x = Math.PI / 2;
    band.position.y = y0 + 0.004;
    const bill = this.buildBill((phi, out) => this.surface(y0 + 0.012, phi, off - 0.004, out), 1.0, 0.3, brimCol, item.trim || new THREE.Color(color).offsetHSL(0, 0, -0.08).getStyle(), 0.36);
    this.acc.add(crown, button, band, bill);
    this.earHoles([crown], new THREE.Color(color).offsetHSL(0, 0, -0.07));
  }
  buildSmallCap(item) {
    // One rigid cap, built like a real one in its own frame (base at y = 0, front = +z): a domed
    // crown and a bill sewn to the crown's front edge, curving down at its sides. The whole cap is
    // then set on the head, and only the crown's rim is eased down so it hugs the head all round.
    const color = this.capColor(item);
    const { rc, hc, pos, rot, thick, billPoint } = this.smallCapPlace();
    const pts = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = (t * Math.PI) / 2;
      const r = rc * Math.pow(Math.cos(a), 0.75);
      pts.push(new THREE.Vector2(Math.max(0.0001, r), hc * Math.pow(Math.sin(a), 0.9)));
    }
    const crownGeo = latheGeo(pts, 112, Math.PI, Math.PI * 2); // front at u = 0.5
    const cp = crownGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const xx = cp.getX(i), yy = cp.getY(i), zz = cp.getZ(i);
      const r = Math.hypot(xx, zz) || 1;
      const front = zz / r;
      // a structured front: the front panels stand a little taller, the back sits lower
      const lift = (0.1 * Math.max(0, front) - 0.07 * Math.max(0, -front)) * Math.min(1, r / rc);
      cp.setXYZ(i, xx, yy * (1 + lift), zz);
    }
    crownGeo.computeVertexNormals();
    this.shadeCrown(crownGeo, 0, hc * 1.1);
    // the crown's front, just above the bill, sits in the bill's shade
    const cc = crownGeo.attributes.color;
    for (let i = 0; i < cp.count; i++) {
      const r = Math.hypot(cp.getX(i), cp.getZ(i)) || 1;
      const front = Math.max(0, cp.getZ(i) / r);
      const low = 1 - THREE.MathUtils.smoothstep(cp.getY(i), 0, hc * 0.18);
      const f = 1 - 0.35 * low * front;
      cc.setXYZ(i, cc.getX(i) * f, cc.getY(i) * f, cc.getZ(i) * f);
    }

    const W = 1024, Hc = 512;
    const len = profileLength(pts) * 1.06; // the front panels stand a little taller
    const sx = W / (Math.PI * 2 * rc), sy = Hc / len;
    const box = printBox(item.print);
    const panelW = ((Math.PI * 2 * rc) / 6) * 0.95;
    const k = box ? Math.min(1.4, (hc * 0.82) / Math.max(0.01, box.top - box.bottom), (panelW * 1.3) / Math.max(0.01, box.right - box.left)) : 1;
    const cy = Hc * 0.6 + (box ? (k * (box.top + box.bottom) * sy) / 2 : 0);
    const tex = this.capCloth(item, color, W, Hc, cy, { sx: sx * k, sy: sy * k });
    const crown = new THREE.Mesh(crownGeo, this.capMaterial(tex, color));
    const button = new THREE.Mesh(sphereGeo(0.02, 14, 10), this.capMaterial(null, color));
    button.material.vertexColors = false;
    button.geometry.scale(1, 0.5, 1);
    button.geometry.translate(0, hc - 0.002, 0);

    const capColorObj = new THREE.Color(color);
    const billTex = (() => {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 256;
      const x = cv.getContext('2d');
      x.fillStyle = color;
      x.fillRect(0, 0, 512, 256);
      // soft light on the top, deeper toward the crown
      const g = x.createLinearGradient(0, 256, 0, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.22)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(255,255,255,0.06)');
      x.fillStyle = g;
      x.fillRect(0, 0, 512, 256);
      x.strokeStyle = capColorObj.clone().offsetHSL(0, 0, 0.14).getStyle();
      x.lineWidth = 2;
      x.setLineDash([9, 6]);
      for (const v of [0.6, 0.72, 0.84, 0.94]) {
        x.beginPath();
        x.moveTo(0, (1 - v) * 256);
        x.lineTo(512, (1 - v) * 256);
        x.stroke();
      }
      const t = ownedCanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const billTop = new THREE.Mesh(sweep((u, v, o) => billPoint(u, v, o), 56, 14), this.capMaterial(billTex, color));
    billTop.material.vertexColors = false;
    const billUnder = new THREE.Mesh(sweep((u, v, o) => billPoint(1 - u, v, o, thick), 56, 14), this.capMaterial(null, capColorObj.clone().offsetHSL(0, -0.04, -0.12).getStyle()));
    billUnder.material.vertexColors = false;
    const rim = [];
    const pv = new THREE.Vector3();
    for (let i = 0; i <= 56; i++) rim.push(billPoint(i / 56, 1, pv, thick / 2).clone());
    const edge = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(rim), 90, thick * 0.62, 10), this.capMaterial(null, item.trim || capColorObj.clone().offsetHSL(0, 0, -0.05).getStyle()));
    edge.material.vertexColors = false;

    // set the whole cap on the head
    const place = new THREE.Matrix4().compose(pos, rot, new THREE.Vector3(1, 1, 1));
    for (const m of [crown, button, billTop, billUnder, edge]) m.geometry.applyMatrix4(place);
    // ease the crown's rim down onto the head, so it never floats or shows a gap
    const wp = crownGeo.attributes.position;
    const lp = pts;
    for (let i = 0; i < wp.count; i++) {
      const j = i % (N + 1); // the profile point: 0 = rim
      const t = j / N;
      if (t > 0.3) continue;
      const x = wp.getX(i), y = wp.getY(i), z = wp.getZ(i);
      const ground = this.headTopAt(Math.hypot(x, z) * 0.97) + 0.004;
      if (y > ground) wp.setY(i, y + (ground - y) * (1 - THREE.MathUtils.smoothstep(t, 0, 0.3)));
    }
    void lp;
    crownGeo.computeVertexNormals();
    for (const m of [crown, button, billTop, billUnder, edge]) m.castShadow = true;
    this.acc.add(crown, button, billTop, billUnder, edge);
    // the bill's soft shadow on the brow: a painted shade lying on the head just under it
    const { yF } = this.smallCapPlace();
    const y1 = Math.min(yF + 0.01, this.shape.H * 0.995), y0 = yF - 0.14;
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 64;
    const sx2 = sc.getContext('2d');
    const grd = sx2.createRadialGradient(64, 64, 4, 64, 64, 64); // canvas bottom = just under the bill
    grd.addColorStop(0, 'rgba(40,20,30,0.36)');
    grd.addColorStop(0.55, 'rgba(40,20,30,0.18)');
    grd.addColorStop(1, 'rgba(40,20,30,0)');
    sx2.fillStyle = grd;
    sx2.fillRect(0, 0, 128, 64);
    const shadeTex = ownedCanvasTexture(sc);
    const shade = new THREE.Mesh(
      sweep((u, v, o) => this.surface(y1 - (y1 - y0) * v, (u - 0.5) * 1.4, 0.004, o), 32, 10),
      new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    shade.userData.noShadow = true;
    shade.renderOrder = 1;
    this.acc.add(shade);
  }
  /**
   * One lens and its rim, wrapped to the face round the eye on this side: the rim keeps the same small
   * distance from the skin all the way round, and the glass bulges a little to clear the eye.
   * Returns where the bridge and the arm join it (x across the face from its middle, y from eye height).
   */
  buildLens(line, side, frame, glass, thick) {
    const re = this.radiusAt(this.faceY), y0 = this.faceY + 0.005, ex = side * 0.25;
    const rimAt = (x, y, off) => this.surface(y0 + y, (ex + x) / re, off);
    const rim = new THREE.CatmullRomCurve3(line.map(([x, y]) => rimAt(x, y, LENS_OFF)), true);
    this.faceAcc.add(new THREE.Mesh(tubeGeo(rim, 110, thick, 12, true), frame));
    let x0 = Infinity, x1 = -Infinity, low = Infinity, high = -Infinity;
    for (const [x, y] of line) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      low = Math.min(low, y); high = Math.max(high, y);
    }
    const n = line.length;
    const pane = sweep((u, v, out) => {
      const [x, y] = line[Math.round(u * n) % n];
      this.surface(y0 + y * v, (ex + x * v) / re, LENS_OFF - 0.004 + 0.044 * (1 - v ** 2.4), out);
    }, n, 9, true);
    const uv = pane.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const [x, y] = line[Math.round(uv.getX(i) * n) % n], v = uv.getY(i);
      uv.setXY(i, (x * v - x0) / (x1 - x0), (y * v - low) / (high - low));
    }
    this.faceAcc.add(new THREE.Mesh(pane, glass));
    // the joints: the outline's outermost and innermost points near eye height
    let out = line[0], inn = line[0];
    for (const p of line) {
      if (Math.abs(p[1]) > 0.075) continue;
      if (p[0] * side > out[0] * side || Math.abs(out[1]) > 0.075) out = p;
      if (p[0] * side < inn[0] * side || Math.abs(inn[1]) > 0.075) inn = p;
    }
    return { side, outX: ex + out[0], outY: out[1] * 0.5 + 0.01, inX: ex + inn[0] };
  }
  /** A glasses' arm: along the side of the head, always just off the fur, then down behind where an ear would be and into it. */
  buildTemple(x, y, side, frame, r, off = LENS_OFF) {
    const re = this.radiusAt(this.faceY), from = Math.abs(x) / re, to = Math.PI / 2 + 0.2;
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const k = i / 14;
      const ease = THREE.MathUtils.smoothstep(k, 0, 0.55);
      const hook = Math.max(0, (k - 0.72) / 0.28);
      const sink = Math.max(0, (k - 0.86) / 0.14);
      pts.push(this.surface(this.faceY + 0.005 + y + 0.018 * ease - 0.085 * hook * hook, side * (from + (to - from) * k),
        THREE.MathUtils.lerp(off, r * 0.3, ease) - (r * 1.6) * sink * sink));
    }
    this.faceAcc.add(new THREE.Mesh(taperedTube(pts, r, r * 0.86), frame));
  }
  buildDiveMask(tint) {
    const y = this.faceY;
    const r = this.radiusAt(y);
    const outline = [];
    for (let i = 0; i < 64; i++) {
      const a = i * Math.PI / 32;
      const x = Math.cos(a), h = Math.sin(a);
      outline.push(new THREE.Vector2(.45 * Math.sign(x) * Math.abs(x) ** .56,
        .192 * Math.sign(h) * Math.abs(h) ** .62 - .026 * Math.cos(a * 2)));
    }
    const moveToFace = (p, offset) => this.surface(y + p.y, p.x / r, offset);
    const gasket = new THREE.MeshPhysicalMaterial({ color: '#1f4446', roughness: .67 });
    const frame = new THREE.MeshPhysicalMaterial({ color: tint || '#59b7ad', roughness: .39, clearcoat: .65 });
    for (const [material, thickness, off] of [[gasket, .054, .073], [frame, .034, .114]]) {
      const margin = new THREE.CatmullRomCurve3(outline.map((p) => moveToFace(p, off)), true);
      this.faceAcc.add(new THREE.Mesh(tubeGeo(margin, 80, thickness, 12, true), material));
    }
    const shape = new THREE.ShapeGeometry(new THREE.Shape(outline), 20);
    const lens = new TessellateModifier(.057, 6).modify(shape);
    shape.dispose();
    const vertex = lens.attributes.position;
    for (let i = 0; i < vertex.count; i++) {
      const p = moveToFace({ x: vertex.getX(i), y: vertex.getY(i) }, .135);
      vertex.setXYZ(i, p.x, p.y, p.z);
    }
    lens.computeVertexNormals();
    const glass = new THREE.MeshPhysicalMaterial({ color: '#9ee9f0', transparent: true, opacity: .20, depthWrite: false, roughness: .14, clearcoat: .85, side: THREE.DoubleSide });
    this.faceAcc.add(new THREE.Mesh(lens, glass));
    for (const s of [-1, 1]) {
      const strap = new THREE.CatmullRomCurve3([.43 / r, 1.2, 1.75, 2.25, Math.PI].map((a) => this.surface(y - .026, s * a, .052)));
      this.faceAcc.add(new THREE.Mesh(tubeGeo(strap, 36, .023, 8), gasket));
    }
    this.glasses = { shades: false };
  }

  buildHeadset(earmuffs) {
    const { H } = this.shape;
    const ears = this.opts.ears;
    const front = ears === 'cat' || ears === 'lop' ? .167 : earmuffs ? .087 : .105;
    const cupZ = front + (ears === 'lop' ? .062 : earmuffs ? .049 : .020);
    const y = Math.min(this.faceY - (earmuffs ? .063 : .035), H * .66);
    const bandTop = this.headTopAt(front);
    const tint = this.pickedColor('headColor', earmuffs ? '#882942' : '#30364c');
    const outer = earmuffs
      ? withRim(this.clothMaterial(null, tint, {
        bumpMap: textileMap('sweater-knit'), bumpScale: .29, roughness: .98, sheen: .18, sheenColor: tint.clone().offsetHSL(0, -.05, .08),
      }), .10)
      : new THREE.MeshPhysicalMaterial({ color: tint, roughness: .38, clearcoat: .51 });
    const pad = earmuffs
      ? withRim(this.clothMaterial(null, tint.clone().multiplyScalar(.62), { bumpMap: textileMap('fleece'), bumpScale: .33, sheen: .15 }), .08)
      : this.clothMaterial(null, '#eee3d0', { bumpMap: textileMap('fleece'), bumpScale: .39 });
    const points = [];
    for (let i = 0; i <= 48; i++) {
      const t = Math.PI * i / 48;
      const rise = Math.sin(t);
      const h = THREE.MathUtils.lerp(y, bandTop, rise);
      const z = THREE.MathUtils.lerp(cupZ, front, rise);
      const angle = Math.acos(THREE.MathUtils.clamp(z / this.radiusAt(h), 0, 1));
      points.push(this.surface(h, i < 24 ? -angle : angle, earmuffs ? .020 : .032));
    }
    this.acc.add(new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(points), 96, earmuffs ? .037 : .033, 14), outer));
    const cushion = sphereGeo(1, 48, 30);
    if (earmuffs) {
      const vertex = cushion.attributes.position;
      for (let i = 0; i < vertex.count; i++) {
        const across = vertex.getX(i), height = vertex.getY(i);
        const rib = Math.cos((across + .090 * height ** 2) * 23);
        vertex.setZ(i, vertex.getZ(i) * (1 + .085 * rib));
      }
      cushion.computeVertexNormals();
    }
    for (const side of [-1, 1]) {
      const phi = side * Math.acos(THREE.MathUtils.clamp(cupZ / this.radiusAt(y), 0, 1));
      const cup = new THREE.Group();
      this.surface(y, phi, earmuffs ? .023 : .035, cup.position);
      this.orientOn(cup, y, phi - side * (earmuffs ? .20 : .10), -side * .06);
      const cushionMesh = new THREE.Mesh(cushion, pad);
      cushionMesh.scale.set(earmuffs ? .153 : .160, earmuffs ? .206 : .176, .075);
      cup.add(cushionMesh);
      if (earmuffs) {
        const wool = new THREE.Mesh(cushion, outer);
        wool.scale.set(.160, .208, .107);
        wool.position.z = .032;
        cup.add(wool);
      } else {
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(.143, .156, .079, 44), outer);
        shell.rotation.x = Math.PI / 2;
        shell.scale.z = 1.10;
        shell.position.z = .088;
        const seal = new THREE.Mesh(torusGeo(.143, .009, 9, 42),
          new THREE.MeshStandardMaterial({ color: '#788598', metalness: .55, roughness: .38 }));
        seal.scale.y = 1.10;
        seal.position.z = .116;
        cup.add(shell, seal);
      }
      this.acc.add(cup);
    }
  }

  buildAccessories() {
    this.clearGroup(this.acc);
    this.clearGroup(this.faceAcc);
    this.glasses = null;
    const { H } = this.shape;
    const { head, face, neck } = this.opts;
    const browTop = this.faceY + 0.27;
    this.buildShirt();
    const capItem = this.capItem();
    if (capItem) {
      if (this.capIsBig(capItem)) this.buildCap(capItem);
      else {
        this.spreadEars(.27);
        this.buildSmallCap(capItem);
      }
    }

    if (capItem) {
      // drawn above
    } else if (HATS[head]) {
      HATS[head](this, KIT);
    } else if (head === 'beanie') {
      const y0 = Math.max(browTop, 0.74 * H);
      const color = this.pickedColor('headColor', companionAccent(this.base));
      const r0 = this.radiusAt(y0);
      const wool = (c, k) => withRim(this.clothMaterial(null, c, {
        bumpMap: textileMap('sweater-knit'), bumpScale: k, roughness: .95, sheen: .5, sheenRoughness: .6,
      }), .3);
      const yarn = wool(color, .34);
      // the crown stands a little off the head, gathered into soft ribs towards the top
      const crown = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2, th = v * Math.PI / 2;
        const rib = 1 + .016 * Math.cos(a * 22) * Math.sin(Math.PI * Math.min(1, v * 1.15));
        const top = H + .075;
        const y = y0 + (top - y0) * Math.sin(th) ** .92;
        const r = Math.max(y < H ? this.radiusAt(y) + .038 : 0, (r0 + .018) * Math.cos(th) ** .72) * rib;
        out.set(r * Math.sin(a), y, r * Math.cos(a));
      }, 176, 30, true), yarn);
      // the turned-up cuff: thick, ribbed, hugging the brow
      const cuffH = .17;
      const cuff = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2, t = v * Math.PI * 2;
        const rib = Math.abs(Math.cos(a * 30)) ** .7;
        const half = Math.sin(t), y = y0 + .045 + Math.sign(half) * Math.abs(half) ** .72 * cuffH / 2;
        const c = Math.cos(t), out0 = Math.max(this.radiusAt(y) + .034, r0 + .008);
        const r = out0 + Math.sign(c) * Math.abs(c) ** .72 * .036 + (c > 0 ? .009 * rib * c : 0);
        out.set(r * Math.sin(a), y, r * Math.cos(a));
      }, 360, 18, true), wool(color.clone().offsetHSL(0, 0, -.045), .12));
      const pom = this.pompom(.135, '#fbf3e6');
      pom.position.y = H + .16;
      this.acc.add(crown, cuff, pom);
      this.earHoles([crown], color.clone().offsetHSL(0, 0, -.07));
    } else if (head === 'santa') {
      const y = Math.max(browTop + .115, H * .86);
      const radius = this.radiusAt(y) + .052;
      const red = this.pickedColor('headColor', '#9b2638');
      const velvet = withRim(this.clothMaterial(null, red, {
        bumpMap: textileMap('sweater-knit'), roughness: .95, bumpScale: .30, sheen: .32, sheenColor: red.clone().offsetHSL(0, -.05, .13),
      }), .16);
      const fleece = withRim(this.clothMaterial(null, '#dfc6a6', {
        bumpMap: textileMap('fleece'), roughness: .98, bumpScale: .58, sheen: .25, sheenColor: '#e6cfb3',
      }), .14);
      const root = new THREE.Vector3(0, y, .015);
      // with ears that stand up, the tip falls forward between them instead of onto one
      const between = ['bunny', 'cat', 'antenna'].includes(this.opts.ears);
      const tip = between ? new THREE.Vector3(-.20, y + .33, .56) : new THREE.Vector3(-.53, y + .34, .25);
      const curve = new THREE.CubicBezierCurve3(root, new THREE.Vector3(0, y + .69, between ? -.06 : .045), between ? new THREE.Vector3(-.10, y + .80, .30) : new THREE.Vector3(-.38, y + .74, .11), tip);
      const frame = curve.computeFrenetFrames(48, false);
      const crown = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2;
        const index = Math.round(v * 48);
        const r = Math.max(.016, radius * Math.pow(1 - v, .87))
          * (1 + (.049 * Math.sin(a * 5 + v * 4) + .024 * Math.cos(a * 3 - v * 13)) * Math.sin(Math.PI * v));
        curve.getPointAt(v, out);
        out.addScaledVector(frame.normals[index], Math.sin(a) * r);
        out.addScaledVector(frame.binormals[index], Math.cos(a) * r);
      }, 72, 48), velvet);
      const trim = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2, t = v * Math.PI * 2;
        const r = radius + .058 * Math.cos(t);
        out.set(r * Math.sin(a), y + .073 * Math.sin(t) + .012 * Math.sin(a), .015 + r * Math.cos(a));
      }, 72, 18), fleece);
      const pom = this.pompom(.111, '#dfc6a6');
      pom.position.copy(tip).addScaledVector(curve.getTangentAt(1), .063);
      this.acc.add(crown, trim, pom);
      this.earHoles([crown], red.clone().multiplyScalar(.72), { y: y + .21, lean: .62 });
    } else if (head === 'witch') {
      const y = Math.max(browTop + .09, H * .86);
      const r = this.radiusAt(y) + .035;
      const color = this.pickedColor('headColor', '#37253f');
      const felt = withRim(this.clothMaterial(null, color, { roughness: .94, bumpScale: .4 }), .3);
      const ribbon = this.clothMaterial(null, '#9c5734', { bumpMap: textileMap('twill'), bumpScale: .2, roughness: .63 });
      const wave = (a) => .030 * Math.sin(a * 2 + .7) + .020 * Math.sin(a * 3 - .4);
      // the brim has a body: a top, a rounded edge and an underside
      const reach = .27, thick = .016;
      const brim = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2;
        const over = v < .46 ? v / .46 : v > .54 ? (1 - v) / .46 : 1;
        const w = r - .02 + (reach + .02) * over + (v > .46 && v < .54 ? .008 * Math.sin((v - .46) / .08 * Math.PI) : 0);
        const lift = THREE.MathUtils.lerp(thick, -thick, THREE.MathUtils.smoothstep(v, .46, .54));
        out.set(w * Math.sin(a), y + lift - .055 * over ** 2 + wave(a) * over ** 1.5, w * Math.cos(a));
      }, 120, 34, true), felt);
      const tip = new THREE.Vector3(.27, y + .73, -.13);
      const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, y - .01, 0), new THREE.Vector3(0, y + .36, 0), new THREE.Vector3(-.05, y + .66, -.03), tip);
      const cone = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2;
        curve.getPoint(v, out);
        const crease = 1 + (.045 * Math.sin(v * 24 + Math.sin(a) * 1.3) * THREE.MathUtils.smoothstep(v, .34, .5) * (1 - v));
        const w = (r * (1 - v) ** 1.05 + .012) * crease * (v > .995 ? .1 : 1);
        out.x += w * Math.sin(a);
        out.z += w * Math.cos(a);
      }, 84, 56, true), felt);
      const wallAt = (v) => r * (1 - v) ** 1.05 + .012;
      const band = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2, k = .015 + .12 * v;
        curve.getPoint(k, out);
        const w = wallAt(k) + .010 * Math.sin(Math.PI * v) ** .4 + .002;
        out.x += w * Math.sin(a);
        out.z += w * Math.cos(a);
      }, 84, 10, true), ribbon);
      // a square buckle that lies on the band
      const gold = new THREE.MeshPhysicalMaterial({ color: '#dcae5f', metalness: .5, roughness: .3, clearcoat: .4 });
      const mid = curve.getPoint(.078);
      const buckle = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(
        [[-1, -1], [-.4, -1.1], [.4, -1.1], [1, -1], [1.1, -.4], [1.1, .4], [1, 1], [.4, 1.1], [-.4, 1.1], [-1, 1], [-1.1, .4], [-1.1, -.4]].map(([bx, by]) => {
          const w = wallAt(.078 + by * .055) + .020, a = bx * .115;
          return new THREE.Vector3(w * Math.sin(a), mid.y + by * .055, w * Math.cos(a));
        }), true), 64, .0125, 10, true), gold);
      this.acc.add(brim, cone, band, buckle);
      this.earHoles([cone, brim], color.clone().offsetHSL(0, 0, .07), { y: y + .20, lean: .58 });
    } else if (head === 'cap' || head === 'mint-bucket') {
      // A soft felt bucket hat, as in the concept art: a puffy crown that hugs the head, a hat band,
      // and a soft brim all the way round that slopes gently down. Symmetric, so it always sits
      // straight and centred on the head.
      const mint = head === 'mint-bucket';
      const y0 = Math.max(this.faceY + 0.3, 0.62 * H);
      const color = this.pickedColor('headColor', mint ? '#91bca5' : '#6c62cf');
      const felt = new THREE.MeshPhysicalMaterial({ color, roughness: 0.9, sheen: mint ? .43 : .9, sheenRoughness: .46,
        sheenColor: color.clone().lerp(new THREE.Color('#ffffff'), 0.4),
        bumpMap: mint ? textileMap('twill') : this.tex.fuzz, bumpScale: mint ? .22 : .45 });
      const brimMat = felt.clone();
      brimMat.color = color.clone().offsetHSL(0, 0.02, -0.03);
      if (mint) brimMat.bumpScale = .09;

      // crown: the head's outline, puffed a little and lifted on top so it looks soft and full
      const crownGeo = this.lathe(y0, 0.05, 36);
      const cp = crownGeo.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        const y = cp.getY(i);
        const k = THREE.MathUtils.clamp((y - y0) / (H + 0.1 - y0), 0, 1);
        const puff = 1 + 0.09 * Math.sin(k * Math.PI * 0.8);
        cp.setXYZ(i, cp.getX(i) * puff, y + 0.06 * Math.pow(k, 1.4), cp.getZ(i) * puff);
      }
      crownGeo.computeVertexNormals();
      const crown = new THREE.Mesh(crownGeo, felt);
      crown.castShadow = true;
      crown.receiveShadow = true;
      const rEdge = this.radiusAt(y0) + 0.05;

      // brim: a soft ring with a rounded edge, sloping down all round
      // the brim's hole is wider than the head below it, so the head never shows through
      const rIn = mint ? rEdge - .014 : Math.max(rEdge - .03, this.radiusAt(Math.max(.05, y0 - .12)) + .025);
      const rOut = rIn + (mint ? .223 : .17), drop = mint ? .132 : .11, t = mint ? .019 : .026;
      const prof: THREE.Vector2[] = [];
      const N = 14;
      for (let i = 0; i <= N; i++) {
        const u = i / N; // top surface, from the crown out to the edge
        prof.push(new THREE.Vector2(rIn + (rOut - rIn) * u, y0 + t - drop * Math.pow(u, 1.6)));
      }
      for (let i = 1; i < 10; i++) {
        const a = Math.PI / 2 - (i / 10) * Math.PI; // round lip
        prof.push(new THREE.Vector2(rOut + t * 0.9 * Math.cos(a), y0 - drop + t * Math.sin(a)));
      }
      for (let i = N; i >= 0; i--) {
        const u = i / N; // underside, back in to the crown
        prof.push(new THREE.Vector2(rIn + (rOut - rIn) * u, y0 - t - drop * Math.pow(u, 1.6)));
      }
      // hat band: a slightly darker ribbon round the crown; its foot reaches down into the brim's hole and closes it
      const wall: THREE.Vector2[] = [];
      for (let i = 0; i < 37 && i < cp.count; i++) wall.push(new THREE.Vector2(Math.hypot(cp.getX(i), cp.getZ(i)), cp.getY(i)));
      const crownR = (y) => {
        const i = Math.max(1, wall.findIndex((q) => q.y > y)), lo = wall[i - 1], hi = wall[i];
        return THREE.MathUtils.lerp(lo.x, hi.x, THREE.MathUtils.clamp((y - lo.y) / (hi.y - lo.y), 0, 1));
      };
      const foot = y0 + t * .3, top = wall[0].y + (mint ? .034 : .066);
      const band = new THREE.Mesh(sweep((u, v, out) => {
        const a = u * Math.PI * 2, y = THREE.MathUtils.lerp(foot, top, v);
        const flare = Math.max(0, rIn + .012 - wall[0].x) * (1 - THREE.MathUtils.smoothstep(y, y0 + t, top));
        const r = crownR(y) + flare + .002 + .011 * Math.sin(Math.PI * Math.min(1, v + .08)) ** .35;
        out.set(r * Math.sin(a), y, r * Math.cos(a));
      }, 96, 12, true), withRim(this.clothMaterial(null, color.clone().offsetHSL(0, -.05, mint ? -.045 : -.15), { bumpMap: textileMap('twill'), bumpScale: .2 }), .4));
      const brim = new THREE.Mesh(latheGeo(prof.reverse(), 120), brimMat); // wound so the top faces up
      brim.castShadow = true;
      brim.receiveShadow = true;

      const capGroup = new THREE.Group();
      capGroup.add(crown, band, brim);
      if (mint) {
        const seamMaterial = this.clothMaterial(null, color.clone().offsetHSL(0, 0, -.015), { bumpScale: .07 });
        for (const ring of [.57, .72, .865, .96]) {
          const seam = new THREE.Mesh(torusGeo(THREE.MathUtils.lerp(rIn, rOut, ring), .0035, 8, 120), seamMaterial);
          seam.rotation.x = Math.PI / 2;
          seam.position.y = y0 + t - drop * ring ** 1.6 + .005;
          seam.userData.noShadow = true;
          capGroup.add(seam);
        }
      }
      capGroup.rotation.set(-0.05, 0, 0); // sits level, tipped back a hair
      this.acc.add(capGroup);
      this.earHoles([crown], color.clone().offsetHSL(0, -.03, mint ? -.06 : -.13));
    } else if (head === 'bow') {
      const b = this.bow(this.pickedColor('headColor', '#ff7d9c'));
      const y = 0.86 * H;
      const phi = 0.62;
      this.surface(y, phi, 0.028, b.position);
      this.orientOn(b, y, phi, -0.35);
      this.acc.add(b);
    } else if (head === 'crown') {
      const gold = new THREE.MeshPhysicalMaterial({ color: this.pickedColor('headColor', '#f0b844'), roughness: 0.28, metalness: 0.35, clearcoat: 0.55 });
      const gemMat = new THREE.MeshPhysicalMaterial({ color: '#d94c68', roughness: 0.15, clearcoat: 0.9 });
      const crown = new THREE.Group();
      const rc = Math.min(0.24, Math.max(0.15, this.radiusAt(H * 0.92) * 0.65));
      const base = new THREE.Mesh(new THREE.CylinderGeometry(rc * 1.04, rc * 0.94, 0.09, 32, 1, false), gold);
      base.castShadow = true;
      crown.add(base);
      const rim = new THREE.Mesh(torusGeo(rc * 0.96, 0.022, 12, 36), gold);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -0.04;
      crown.add(rim);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const px = Math.sin(a) * rc * 0.88;
        const pz = Math.cos(a) * rc * 0.88;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.14, 16), gold);
        spire.position.set(px, 0.1, pz);
        spire.rotation.z = -Math.sin(a) * 0.12;
        spire.rotation.x = Math.cos(a) * 0.12;
        spire.castShadow = true;
        const pearl = new THREE.Mesh(sphereGeo(0.03, 14, 10), gold);
        pearl.position.set(px * 1.06, 0.175, pz * 1.06);
        crown.add(spire, pearl);
      }
      const gem = new THREE.Mesh(sphereGeo(0.034, 16, 12), gemMat);
      gem.scale.set(1, 1.15, 0.65);
      gem.position.set(0, 0.005, rc * 1.02);
      crown.add(gem);
      this.spreadEars(rc);
      crown.position.set(0.04, H + 0.02, 0.02);
      crown.rotation.set(0.08, 0, -0.14);
      this.acc.add(crown);
    } else if (head === 'earmuffs' || head === 'headphones') {
      this.buildHeadset(head === 'earmuffs');
    } else if (head === 'party') {
      // a striped paper cone, tipped to one side, with a fluffy trim and a pom-pom
      const main = this.pickedColor('headColor', companionAccent(this.base));
      const rb = 0.2, hgt = 0.52;
      this.spreadEars(.22);
      const yb = this.yAtRadius(rb * 0.9);
      const [cv, cx] = canvas(256);
      cx.fillStyle = '#fff8ee';
      cx.fillRect(0, 0, 256, 256);
      cx.fillStyle = main.getStyle();
      for (let i = -256; i < 512; i += 64) {
        cx.beginPath();
        cx.moveTo(i, 256);
        cx.lineTo(i + 32, 256);
        cx.lineTo(i + 32 + 256, 0);
        cx.lineTo(i + 256, 0);
        cx.fill();
      }
      const tex = ownedCanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.set(2, 1);
      const paper = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
      paper.userData.rim = true;
      const hat = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rb, hgt, 48, 1, true), paper);
      cone.position.y = hgt / 2;
      const fluff = new THREE.MeshPhysicalMaterial({ color: '#fbf6ee', roughness: 1, sheen: 1, sheenRoughness: 0.3, bumpMap: this.tex.fuzz, bumpScale: 3 });
      const trim = new THREE.Mesh(torusGeo(rb, 0.035, 14, 48), fluff);
      trim.rotation.x = Math.PI / 2;
      const pom = new THREE.Mesh(sphereGeo(0.07, 24, 16), fluff);
      pom.position.y = hgt + 0.03;
      cone.castShadow = pom.castShadow = true;
      hat.add(cone, trim, pom);
      hat.position.set(0.05, yb, 0.02);
      hat.rotation.set(0.06, 0, -0.22);
      this.acc.add(hat);
    } else if (head === 'beret') {
      // a soft felt beret, slouched to one side, with the little stalk on top
      const color = this.pickedColor('headColor', companionAccent(this.base).offsetHSL(0, -0.05, -0.08));
      const felt = new THREE.MeshPhysicalMaterial({ color, roughness: 0.92, sheen: 0.9, sheenRoughness: 0.45, sheenColor: color.clone().lerp(new THREE.Color('#ffffff'), 0.4), bumpMap: this.tex.fuzz, bumpScale: 0.5 });
      const rTop = this.radiusAt(H * 0.86);
      const rb = Math.max(0.3, rTop * 1.2);
      const yb = this.yAtRadius(rb * 0.62);
      const beret = new THREE.Group();
      const top = new THREE.Mesh(sphereGeo(rb, 48, 24), felt);
      top.scale.set(1, 0.34, 1);
      top.position.y = 0.04;
      const band = new THREE.Mesh(torusGeo(rb * 0.64, 0.028, 12, 64), felt);
      band.rotation.x = Math.PI / 2;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.06, 10), felt);
      stalk.position.y = 0.05 + rb * 0.3 + 0.02;
      top.castShadow = true;
      beret.add(top, band, stalk);
      beret.position.set(0.04, yb - 0.07, 0.0);
      beret.rotation.set(0.05, 0, -0.2);
      this.acc.add(beret);
      this.earHoles([top], color.clone().offsetHSL(0, 0, -.05));
    } else if (head === 'flower') {
      // a big daisy tucked over one ear
      const fl = new THREE.Group();
      const petal = new THREE.MeshPhysicalMaterial({ color: this.pickedColor('headColor', '#fffaf2'), roughness: 0.55, sheen: 0.6, sheenColor: '#ffffff', clearcoat: 0.15 });
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const pm = new THREE.Mesh(sphereGeo(0.05, 18, 12), petal);
        pm.scale.set(0.62, 1.55, 0.28);
        pm.position.set(Math.sin(a) * 0.075, Math.cos(a) * 0.075, 0);
        pm.rotation.set(0, 0, -a);
        pm.rotateX(-0.34); // the petals lie back over the curve of the head
        fl.add(pm);
      }
      const heart = new THREE.Mesh(sphereGeo(0.05, 20, 14), new THREE.MeshPhysicalMaterial({ color: '#f6b23a', roughness: 0.8, bumpMap: this.tex.fuzz, bumpScale: 2 }));
      heart.scale.z = 0.55;
      heart.position.z = 0.012;
      fl.add(heart);
      fl.scale.setScalar(1.45);
      const y = 0.84 * H, phi = 0.66;
      this.surface(y, phi, 0.006, fl.position);
      this.orientOn(fl, y, phi, -0.3);
      this.acc.add(fl);
    } else if (head === 'halo') {
      // a soft glowing ring floating above the head
      const glow = new THREE.MeshStandardMaterial({ color: this.pickedColor('headColor', '#ffd987'), emissive: this.pickedColor('headColor', '#ffc85a'), emissiveIntensity: 0.9, roughness: 0.4 });
      glow.userData.rim = true;
      const halo = new THREE.Mesh(torusGeo(0.25, 0.034, 16, 64), glow);
      halo.userData.noShadow = true;
      halo.rotation.set(Math.PI / 2 - 0.22, 0, 0.08);
      halo.position.set(0, H + ({ bunny: .72, antenna: .56, cat: .36 }[this.opts.ears] ?? .2), -0.02); // above the ears, not through them
      this.acc.add(halo);
    } else if (head === 'sprout') {
      // a little seedling growing from the top of the head
      const green = new THREE.MeshPhysicalMaterial({ color: this.pickedColor('headColor', '#6fb65a'), roughness: 0.5, sheen: 0.5, sheenColor: '#d6f5c0', clearcoat: 0.25 });
      const stemPts = [new THREE.Vector3(0, H - 0.03, 0), new THREE.Vector3(0.01, H + 0.08, 0), new THREE.Vector3(-0.012, H + 0.17, 0.01)];
      const stem = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(stemPts), 16, 0.016, 8), green);
      this.acc.add(stem);
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(sphereGeo(0.1, 24, 14), green);
        leaf.scale.set(1, 0.2, 0.52);
        leaf.position.set(-0.012 + s * 0.085, H + 0.19 + (s > 0 ? 0.015 : 0), 0.01);
        leaf.rotation.set(0, s * 0.25, s * 0.42);
        leaf.castShadow = true;
        this.acc.add(leaf);
      }
    }

    // what is worn round the neck lies over the shirt, not in it
    const layer = { knit: .045, camp: .045, varsity: .06, rain: .06, dungarees: .034 }[resolveWear(this.opts.shirt)?.cut] ?? (resolveWear(this.opts.shirt) ? .014 : 0);
    const bulk = { knit: .075, camp: .08, varsity: .125, rain: .155 }[resolveWear(this.opts.shirt)?.cut] ?? layer; // the shirt's thickness lower down, on the back and sides
    const strap = (y0, rise, width, off, material) => {
      // a flat band round the neck, a little higher behind
      const m = new THREE.Mesh(sweep((u, v, out) => {
        const phi = u * Math.PI * 2;
        this.surface(y0 + rise * (.5 - .5 * Math.cos(phi)) + (v - .5) * width, phi, off + layer + .007 * Math.sin(Math.PI * v) ** .4, out);
      }, 120, 8, true), material);
      this.acc.add(m);
    };
    if (NECKS[neck]) {
      NECKS[neck](this, { ...KIT, layer, bulk, strap });
    } else if (neck === 'scarf') {
      // knitted wrap with soft folds, sitting a little lower in front; striped tails with fringe
      const main = this.pickedColor('neckColor', companionAccent(this.base));
      const stripe = main.clone().lerp(new THREE.Color('#fff8ee'), 0.75);
      const y0 = this.faceY - 0.4;
      const knit = this.tex.knit.clone();
      knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
      knit.repeat.set(30, 2);
      knit.needsUpdate = true;
      const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.95, sheen: 1, sheenRoughness: 0.45, sheenColor: main.clone().lerp(new THREE.Color('#ffffff'), 0.5), bumpMap: knit, bumpScale: 2.4 });
      const TAU = Math.PI * 2;
      // two wraps: a full one, and a lower one that crosses over it in front — reads as fabric, not a ring
      const wrap = (yc0, dip, tilt, hh0, t0, phase) => sweep((u, v, out) => {
        const phi = u * TAU;
        const fold = 1 + 0.22 * Math.sin(phi * 5 + phase) + 0.08 * Math.sin(phi * 9 + phase * 2);
        const hh = hh0 * (1 + 0.12 * Math.sin(phi * 4 + phase));
        // tight under the arms, so the arms rest over the knit instead of sinking into it
        const side = THREE.MathUtils.smoothstep(Math.abs(Math.sin(phi)), 0.72, 0.97);
        const t = t0 * fold * (1 - 0.72 * side);
        const yc = yc0 - dip * Math.cos(phi) - tilt * Math.sin(phi);
        const a = -v * TAU;
        const dy = hh * Math.sin(a) * (0.85 + 0.15 * Math.abs(Math.cos(a)));
        const dn = t * (0.55 + 0.6 * Math.cos(a));
        this.surface(yc + dy, phi, Math.max(-0.01, dn), out);
      }, 180, 20, true, () => main);
      for (const g of [wrap(y0 + 0.02, 0.02, 0, 0.08, 0.05, 0), wrap(y0 - 0.055, 0.035, 0.04, 0.07, 0.07, 1.7)]) {
        const m = new THREE.Mesh(g, mat);
        m.castShadow = true;
        this.acc.add(m);
      }
      // knot, then two tails hanging over the chest, off to one side
      const kphi = 0.5;
      const ky = y0 - 0.07;
      const knot = new THREE.Mesh(sphereGeo(0.085, 28, 20), mat);
      knot.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(knot.geometry.attributes.position.count).fill(0).flatMap(() => [main.r, main.g, main.b]), 3));
      this.surface(ky, kphi, 0.075, knot.position);
      this.orientOn(knot, ky, kphi, 0.3);
      knot.scale.set(1.1, 0.95, 0.7);
      knot.castShadow = true;
      this.acc.add(knot);
      const tails = [
        { phi: kphi - 0.06, drift: -0.1, len: 0.42, w: 0.075 },
        { phi: kphi + 0.08, drift: 0.12, len: 0.34, w: 0.07 },
      ];
      for (const tl of tails) {
        tl.len = Math.min(tl.len, ky - 0.04 - 0.16); // on a short body the ends stop above the floor
        const g = sweep((u, v, out) => {
          const y = ky - 0.04 - u * tl.len;
          const r = this.radiusAt(y);
          const a = v * TAU;
          const phi = tl.phi + tl.drift * u * u + (tl.w * Math.cos(a) * (1 + 0.15 * u)) / r;
          const off = 0.062 - 0.012 * u + 0.022 * Math.sin(a) + 0.008 * Math.sin(u * 9) + layer * .6;
          this.surface(y, phi, off, out);
        }, 30, 16, false, (u) => (Math.floor(u * 6) % 2 === 1 && u < 0.92 ? stripe : main));
        const m = new THREE.Mesh(g, mat);
        m.castShadow = true;
        this.acc.add(m);
        // fringe
        for (let k = 0; k < 4; k++) {
          const f = new THREE.Mesh(capsuleGeo(0.012, 0.05, 4, 8), new THREE.MeshStandardMaterial({ color: main, roughness: 1 }));
          const fy = ky - 0.04 - tl.len - 0.035;
          const fphi = tl.phi + tl.drift + ((k - 1.5) * tl.w * 0.55) / this.radiusAt(fy);
          this.surface(fy, fphi, 0.05 + layer * .6, f.position);
          this.orientOn(f, fy, fphi);
          this.acc.add(f);
        }
      }
    } else if (neck === 'bowtie') {
      const tint = this.pickedColor('neckColor', '#2f3650');
      const b = this.bow(tint);
      const y = this.faceY - 0.43;
      strap(y, .05, .042, .004, this.clothMaterial(null, tint.clone().offsetHSL(0, 0, -.03), { bumpMap: textileMap('twill'), bumpScale: .2 }));
      this.surface(y, 0, 0.042 + layer, b.position);
      this.orientOn(b, y, 0);
      b.scale.setScalar(0.85);
      this.acc.add(b);
    } else if (neck === 'bandana') {
      const main = this.pickedColor('neckColor', companionAccent(this.base));
      const trim = main.clone().lerp(new THREE.Color('#fff5e6'), 0.72);
      const y0 = this.faceY - 0.39;
      const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85, sheen: 0.8, sheenRoughness: 0.45, sheenColor: main.clone().lerp(new THREE.Color('#ffffff'), 0.4), bumpMap: this.tex.fuzz, bumpScale: 0.45 });
      const TAU = Math.PI * 2;
      // soft folded neck wrap (dips gently in front like a rolled kerchief)
      const collar = sweep((u, v, out) => {
        const phi = u * TAU + Math.PI; // the seam is at the back
        const yc = y0 - 0.04 * Math.cos(phi);
        const fold = 1 + 0.16 * Math.sin(phi * 5);
        const a = -v * TAU;
        const dy = 0.055 * Math.sin(a);
        const dn = (0.042 + 0.02 * Math.max(0, Math.cos(phi))) * fold * (0.55 + 0.55 * Math.cos(a));
        this.surface(yc + dy, phi, Math.max(-0.005, dn), out);
      }, 120, 18, true, () => main);
      const cm = new THREE.Mesh(collar, mat);
      cm.castShadow = true;
      this.acc.add(cm);

      // the hanging triangle: one soft sheet with rounded edges, bent round the chest
      const drape = (lx: number, ly: number, lz: number, out: THREE.Vector3) => {
        const y = y0 - 0.02 + ly;
        return this.surface(y, lx / Math.max(0.25, this.radiusAt(y)), 0.024 + layer + lz + .008 * Math.sin(lx * 22) * THREE.MathUtils.smoothstep(-ly, 0, .2)
          - 0.05 * (1 - THREE.MathUtils.smoothstep(-ly, .02, .1)), out); // the top is tucked under the rolled wrap
      };
      const tmp = new THREE.Vector3();
      const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(0.34, 0.02), new THREE.Vector2(0.24, -0.18), new THREE.Vector2(0.04, -0.34));
      const tip = new THREE.QuadraticBezierCurve(new THREE.Vector2(0.04, -0.34), new THREE.Vector2(0.02, -0.355), new THREE.Vector2(0, -0.355));
      const bibGeo = sweep((u, v, out) => {
        const edge = v < 0.86 ? curve.getPoint(v / 0.86) : tip.getPoint((v - 0.86) / 0.14);
        const a = u * TAU, sn = Math.sin(a);
        drape(edge.x * Math.cos(a), edge.y, 0.014 + 0.014 * Math.sign(sn) * Math.abs(sn) ** 0.4 * Math.min(1, edge.x / 0.03), out);
      }, 72, 36, true);
      const bm = new THREE.Mesh(bibGeo, new THREE.MeshPhysicalMaterial({ color: main, roughness: 0.85, sheen: 0.8, sheenRoughness: 0.45, sheenColor: mat.sheenColor, bumpMap: this.tex.fuzz, bumpScale: 0.45 }));
      bm.castShadow = true;
      this.acc.add(bm);
      // a light cord sewn on just inside the two lower edges
      const side: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const q = curve.getPoint(0.1 + i / 14 * 0.86), n = curve.getTangent(0.1 + i / 14 * 0.86);
        side.push(new THREE.Vector3(q.x + n.y * 0.042, q.y - n.x * 0.042, 0.027));
      }
      const line = [...side, ...side.slice().reverse().map((q) => new THREE.Vector3(-q.x, q.y, q.z))];
      const cord = new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(line.map((q) => drape(q.x, q.y, q.z, new THREE.Vector3()))), 72, 0.0085, 8), new THREE.MeshPhysicalMaterial({ color: trim, roughness: 0.8, sheen: 0.6 }));
      this.acc.add(cord);

      // cute side knot
      const knot = new THREE.Mesh(sphereGeo(0.06, 20, 14), new THREE.MeshPhysicalMaterial({ color: main, roughness: 0.82, sheen: 0.8 }));
      this.surface(y0 + 0.01, 0.62, 0.065, knot.position);
      knot.scale.set(1.15, 0.9, 0.75);
      this.acc.add(knot);
    } else if (neck === 'tie') {
      // a smart necktie: a little white collar, a knot, and a wide blade lying on the tummy
      const main = this.pickedColor('neckColor', companionAccent(this.base));
      const y0 = this.faceY - 0.36;
      // on a short or round body the tie stops above the tummy's curve under (where it would face the floor)
      const fitLen = THREE.MathUtils.clamp((y0 - 0.24 * this.shape.H) / 0.52, 0.6, 1);
      const tmp = new THREE.Vector3();
      // a flat shape (x across, y down from y0) laid onto the body, painted by colourAt
      const laid = (shape, off, depth, colourAt) => {
        // split into small triangles first, so the flat cloth can bend round the tummy instead of the tummy poking through it
        const g = new TessellateModifier(0.012, 10).modify(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.006, bevelSegments: 3, curveSegments: 6 }));
        const p = g.attributes.position;
        const col = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const lx = p.getX(i) * 1.25, ly = p.getY(i) * 1.25 * fitLen, lz = p.getZ(i);
          const y = y0 + ly;
          this.surface(y, lx / Math.max(0.25, this.radiusAt(y)), off + layer + lz, tmp);
          p.setXYZ(i, tmp.x, tmp.y, tmp.z);
          const k = colourAt(lx / 1.25, ly / 1.25);
          col.set([k.r, k.g, k.b], i * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.55, sheen: 0.4, sheenColor: '#ffffff', clearcoat: 0.2 }));
        m.castShadow = true;
        this.acc.add(m);
      };
      const shape = (pts) => {
        const sh = new THREE.Shape();
        pts.forEach(([x, y], k) => (k ? sh.lineTo(x, y) : sh.moveTo(x, y)));
        sh.closePath();
        return sh;
      };
      const white = new THREE.Color('#fbf6ee');
      strap(y0 + .005, .06, .058, .006, new THREE.MeshPhysicalMaterial({ color: white, roughness: .6, sheen: .4, side: THREE.DoubleSide }));
      // collar points either side of the knot
      for (const sd of [-1, 1]) laid(shape([[sd * 0.03, 0.03], [sd * 0.17, 0.02], [sd * 0.11, -0.09], [sd * 0.035, -0.035]]), 0.012, 0.006, () => white);
      // the blade: narrow under the knot, widest near the tip
      laid(shape([[-0.032, -0.05], [0.032, -0.05], [0.075, -0.34], [0, -0.42], [-0.075, -0.34]]), 0.026, 0.012, () => main);
      // the knot: a small trapezoid, wider on top
      laid(shape([[-0.055, 0.02], [0.055, 0.02], [0.034, -0.062], [-0.034, -0.062]]), 0.03, 0.022, () => main.clone().offsetHSL(0, 0.03, -0.07));
    } else if (neck === 'medal') {
      // a gold medal on a ribbon that rounds the neck
      const ribbonCol = this.pickedColor('neckColor', companionAccent(this.base));
      const gold = new THREE.MeshPhysicalMaterial({ color: '#f0b844', roughness: 0.28, metalness: 0.4, clearcoat: 0.6 });
      gold.userData.rim = true;
      const ribbon = new THREE.MeshPhysicalMaterial({ color: ribbonCol, roughness: 0.6, sheen: 0.5, side: THREE.DoubleSide });
      const y0 = this.faceY - 0.36;
      const yd = y0 - 0.15;
      const band = sweep((u, v, out) => {
        // from the chest up one side, round the back of the neck and down the other side
        const phi = -0.07 - u * (Math.PI * 2 - 0.14);
        const f = Math.pow(Math.max(0, Math.cos(phi)), 3); // 1 at the front
        const y = y0 + 0.02 * Math.max(0, -Math.cos(phi)) - (y0 - yd) * f;
        const w = (v - 0.5) * 0.09;
        this.surface(y + w * (1 - f), phi + (w * f) / this.radiusAt(y), 0.012 + layer + 0.008 * f, out);
      }, 140, 2);
      const rm = new THREE.Mesh(band, ribbon);
      rm.castShadow = true;
      const disc = new THREE.Group();
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 40), gold);
      coin.rotation.x = Math.PI / 2;
      const ring = new THREE.Mesh(torusGeo(0.124, 0.013, 10, 40), gold);
      ring.position.z = 0.015;
      const star = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = i % 2 ? 0.038 : 0.084;
        if (i) star.lineTo(Math.sin(a) * r, Math.cos(a) * r);
        else star.moveTo(Math.sin(a) * r, Math.cos(a) * r);
      }
      const sm = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.008, bevelEnabled: false }), gold);
      sm.position.z = 0.012;
      disc.add(coin, ring, sm);
      this.surface(yd - 0.1, 0, 0.034 + layer, disc.position);
      this.orientOn(disc, yd - 0.1, 0);
      coin.castShadow = true;
      this.acc.add(rm, disc);
    } else if (neck === 'pearls') {
      // a string of beads round the neck, dipping in front
      const y0 = this.faceY - 0.37;
      const pearl = new THREE.MeshPhysicalMaterial({ color: this.pickedColor('neckColor', '#f7f0e4'), roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.1, sheen: 0.4, sheenColor: '#ffe7f0' });
      pearl.userData.rim = true;
      const at = (phi, off) => this.surface(y0 - 0.09 * Math.max(0, Math.cos(phi)) ** 1.6 + 0.02 * Math.min(0, Math.cos(phi)), phi, off + layer);
      // bead by bead, touching, the largest in front
      const beads = [];
      let phi = 0;
      const size = (a) => 0.027 + 0.016 * Math.max(0, Math.cos(a)) ** 3;
      for (const side of [1, -1]) {
        phi = side > 0 ? 0 : -(size(0) * 2) / this.radiusAt(y0 - 0.09);
        while (Math.abs(phi) < Math.PI) {
          const r = size(phi);
          const p = at(phi, r * 0.82);
          beads.push(sphereGeo(r, 18, 12).translate(p.x, p.y, p.z));
          phi += (side * r * 1.99) / this.radiusAt(p.y);
        }
      }
      const string = mergeGeometries(beads);
      for (const b of beads) b.dispose();
      this.acc.add(new THREE.Mesh(string, pearl));
    } else if (neck === 'cape') {
      const main = this.pickedColor(this.opts.capeColor ? 'capeColor' : 'neckColor', companionAccent(this.base));
      const collarCol = main.clone().offsetHSL(0, 0.04, -0.11);
      const gold = new THREE.MeshPhysicalMaterial({ color: '#f0b844', roughness: 0.28, metalness: 0.35, clearcoat: 0.55 });
      const yTop = this.faceY - 0.37;
      const yBot = Math.max(0.12 * H, yTop - 0.92);
      const rTop = this.radiusAt(yTop);
      const TAU = Math.PI * 2;

      // structured shoulder mantle / collar wrapping visibly around the sides
      const mantleGeo = sweep((u, v, out) => {
        const phi = Math.PI + (u - 0.5) * 2 * 2.3; // over both shoulders to the clasps in front
        const a = -v * TAU;
        // widest behind, narrowing to the clasps
        const w = 1 - .62 * THREE.MathUtils.smoothstep(Math.abs(u - .5) * 2, .5, 1);
        const dy = 0.062 * w * Math.sin(a);
        const dn = 0.045 * w * (0.65 + 0.5 * Math.cos(a));
        this.surface(yTop + dy, phi, Math.max(-0.005, dn) + layer, out);
      }, 96, 16, false, () => collarCol);
      const mantleMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.78, sheen: 0.85 });
      const mantle = new THREE.Mesh(mantleGeo, mantleMat);
      mantle.castShadow = true;
      this.acc.add(mantle);

      // Deep folds spread from the gathered shoulders into a gently uneven hem.
      const drape = (u, v, out) => {
        const across = v - .5;
        const phi = Math.PI + across * 2 * (1.36 + u * .20);
        const pleat = Math.cos(across * Math.PI * 11 + u * .88) + .38 * Math.sin(across * Math.PI * 19 - u * 1.2);
        const y = THREE.MathUtils.lerp(yTop, yBot, u)
          + u ** 2 * (.087 * Math.abs(across) + .036 * pleat);
        const body = this.radiusAt(y);
        const loose = .040 + layer + .040 * u + (.010 + .036 * u) * pleat;
        const r = Math.max(body + .025, Math.max(body, rTop + u * .10) + loose);
        out.set(r * Math.sin(phi), y, r * Math.cos(phi));
      };
      const capeGeo = sweep(drape, 40, 68, false, (u, v) => {
        const base = u > .96 ? collarCol : main;
        return base.clone().multiplyScalar(.92 + .10 * Math.cos((v - .5) * Math.PI * 11 + u * .88));
      });
      const capeMat = this.clothMaterial(null, '#ffffff', {
        vertexColors: true, bumpMap: textileMap('twill'), bumpScale: .42, roughness: .62,
        sheen: .85, sheenRoughness: .40, sheenColor: main.clone().lerp(new THREE.Color('#ffffff'), .38),
      });
      const hem = Array.from({ length: 57 }, (_, i) => {
        const out = new THREE.Vector3();
        drape(1, i / 56, out);
        return out;
      });
      this.acc.add(new THREE.Mesh(capeGeo, capeMat), new THREE.Mesh(
        tubeGeo(new THREE.CatmullRomCurve3(hem), 72, .011, 8),
        this.clothMaterial(null, collarCol),
      ));

      // front collar cord + gold clasps
      const cordPts = [];
      for (let i = 0; i <= 20; i++) {
        const phi = -.84 + (1.68 * i) / 20;
        cordPts.push(this.surface(yTop - 0.05 * Math.cos(phi * 1.8), phi, 0.018 + layer));
      }
      this.acc.add(new THREE.Mesh(tubeGeo(new THREE.CatmullRomCurve3(cordPts), 28, 0.017, 8), gold));
      for (const s of [-1, 1]) {
        const clasp = new THREE.Mesh(sphereGeo(0.048, 16, 12), gold);
        this.surface(yTop, s * 0.86, 0.034 + layer, clasp.position);
        clasp.scale.z = 0.65;
        this.acc.add(clasp);
      }
    }

    const frameColor = /^#[0-9a-f]{6}$/i.test(this.opts.faceColor || '') ? this.opts.faceColor : '';
    if (face === 'dive-mask') {
      this.buildDiveMask(frameColor);
    } else if (face === 'masquerade') {
      const mask = new THREE.Shape();
      mask.moveTo(0, 0.12);
      mask.bezierCurveTo(0.12, 0.23, 0.36, 0.23, 0.57, 0.27);
      mask.bezierCurveTo(0.53, 0.06, 0.46, -0.21, 0.26, -0.225);
      mask.quadraticCurveTo(0.10, -0.23, 0, -0.085);
      mask.quadraticCurveTo(-0.10, -0.23, -0.26, -0.225);
      mask.bezierCurveTo(-0.46, -0.21, -0.53, 0.06, -0.57, 0.27);
      mask.bezierCurveTo(-0.36, 0.23, -0.12, 0.23, 0, 0.12);
      for (const side of [-1, 1]) {
        const eye = new THREE.Path();
        eye.absellipse(side * 0.25, 0.002, 0.142, 0.166, 0, Math.PI * 2, true, 0);
        mask.holes.push(eye);
      }
      // Subdivide the flat pattern so that it can wrap smoothly around the face.
      const geometry = new TessellateModifier(0.055, 6).modify(new THREE.ShapeGeometry(mask, 30));
      const vertex = geometry.attributes.position;
      const radius = this.radiusAt(this.faceY);
      const point = new THREE.Vector3();
      for (let i = 0; i < vertex.count; i++) {
        this.surface(this.faceY + vertex.getY(i), vertex.getX(i) / radius, 0.03, point);
        vertex.setXYZ(i, point.x, point.y, point.z);
      }
      geometry.computeVertexNormals();
      const fabric = this.clothMaterial(null, '#643c99', { roughness: .56, sheen: .86, clearcoat: .24, bumpScale: .37 });
      const piping = this.clothMaterial(null, '#ab7ac0', { roughness: .48, sheen: .65 });
      const edges = [mask, ...mask.holes].map((path, i) => new THREE.CatmullRomCurve3(path.getPoints(i ? 24 : 11).slice(0, -1).map((p) =>
        this.surface(this.faceY + p.y, p.x / radius, .033)), true));
      this.faceAcc.add(new THREE.Mesh(geometry, fabric));
      for (const edge of edges) this.faceAcc.add(new THREE.Mesh(tubeGeo(edge, 96, .0085, 8, true), piping));
      // a satin ribbon ties it behind the head
      const ribbon = sweep((u, v, out) => {
        const phi = .50 / radius + u * (Math.PI * 2 - 1.0 / radius);
        this.surface(this.faceY + .125 + (v - .5) * .046, phi, .009, out);
      }, 96, 3);
      this.faceAcc.add(new THREE.Mesh(ribbon, piping));
      this.glasses = { shades: false, brow: 0.12 };
    } else if (face === 'glasses' || face === 'shades') {
      const shades = face === 'shades';
      const style = FRAME_STYLES.includes(this.opts.faceStyle) ? this.opts.faceStyle : 'round';
      const wire = style === 'aviator'; // thin metal
      const fc = frameColor || (wire ? '#d7a948' : shades ? '#1e1a24' : '#6e4329');
      const frame = new THREE.MeshPhysicalMaterial({ color: fc, roughness: wire ? 0.24 : 0.32, metalness: wire ? 0.5 : 0, clearcoat: 0.7, clearcoatRoughness: 0.2 });
      frame.userData.rim = wire;
      const lens = new THREE.MeshBasicMaterial({ map: lensTexture(shades), transparent: !shades, depthWrite: shades, side: THREE.DoubleSide });
      const RL = 0.172;
      const thick = wire ? 0.0135 : 0.0245;
      const hinges = [-1, 1].map((side) => this.buildLens(frameOutline(style, RL, side), side, frame, lens, thick));
      const at = (x, y, off) => this.surface(this.faceY + 0.005 + y, x / this.radiusAt(this.faceY), off);
      const bar = (pts, r, tip = r) => {
        const g = taperedTube(pts, r, tip);
        this.faceAcc.add(new THREE.Mesh(g, frame));
      };
      // the bridge rests on the face between the lenses
      const inner = Math.abs(hinges[0].inX);
      const bridge = (y, rise, r) => bar(Array.from({ length: 11 }, (_, i) => {
        const k = i / 5 - 1;
        return at(k * inner, y + rise * (1 - k * k), LENS_OFF + 0.012 * (1 - k * k));
      }), r);
      bridge(0.004, 0.034, wire ? 0.011 : 0.0195);
      if (wire) bridge(RL * 0.56, 0.006, 0.0095); // an aviator's second bar, straight across the top
      for (const h of hinges) {
        this.buildTemple(h.outX, h.outY, h.side, frame, wire ? 0.0115 : 0.0185);
        const hinge = new THREE.Mesh(sphereGeo(wire ? 0.017 : 0.0275, 16, 12), frame);
        hinge.position.copy(at(h.outX, h.outY, LENS_OFF));
        this.faceAcc.add(hinge);
        if (style === 'heart' || style === 'star') continue; // their points already meet the nose
        // a small soft pad where the frame rests beside the nose
        const pad = new THREE.Mesh(sphereGeo(0.016, 12, 10), frame);
        pad.position.copy(at(h.side * (inner + 0.004), -0.05, 0.022));
        pad.scale.set(0.8, 1.4, 1);
        this.faceAcc.add(pad);
      }
      this.glasses = { shades };
    } else if (face === 'monocle') {
      const gold = new THREE.MeshPhysicalMaterial({ color: frameColor || '#dba644', roughness: 0.25, metalness: 0.45, clearcoat: 0.6 });
      const lens = new THREE.MeshBasicMaterial({ map: lensTexture(false), transparent: true, side: THREE.DoubleSide });
      const h = this.buildLens(frameOutline('round', 0.165, 1), 1, gold, lens, 0.0225);
      const re = this.radiusAt(this.faceY);
      const lug = new THREE.Mesh(sphereGeo(0.026, 14, 10), gold);
      lug.position.copy(this.surface(this.faceY + 0.005, h.outX / re, LENS_OFF));
      this.faceAcc.add(lug);
      // a fine chain of links, lying on the cheek and falling to the chest
      const chain = new THREE.CatmullRomCurve3([[0, 0.005, LENS_OFF], [0.06, -0.09, 0.02], [0.12, -0.21, 0.014], [0.13, -0.33, 0.014], [0.07, -0.43, 0.014]]
        .map(([dx, y, off]) => this.surface(this.faceY + y, (h.outX + dx) / re, off)));
      const link = torusGeo(0.0105, 0.0036, 6, 12);
      const links = Math.round(chain.getLength() / 0.0165);
      const turn = new THREE.Quaternion();
      for (let i = 1; i <= links; i++) {
        const m = new THREE.Mesh(link, gold);
        const p = chain.getPointAt(i / links);
        m.position.copy(p);
        m.quaternion.setFromUnitVectors(Y, chain.getTangentAt(i / links));
        m.scale.y = 1.25;
        if (i % 2) m.quaternion.multiply(turn.setFromAxisAngle(Y, Math.PI / 2));
        this.faceAcc.add(m);
      }
      this.glasses = { shades: false };
    } else if (face === 'visor') {
      const frame = new THREE.MeshPhysicalMaterial({ color: '#272c3f', roughness: 0.26, metalness: 0.35, clearcoat: 0.8 });
      const shieldMat = new THREE.MeshPhysicalMaterial({
        color: '#46c6e8',
        emissive: '#103b52',
        emissiveIntensity: 0.35,
        roughness: 0.12,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const re = this.radiusAt(this.faceY);
      const w = 0.62, tall = 0.165;
      // one rounded shield, wrapped round the face and framed all the way round
      const outline = Array.from({ length: 80 }, (_, i) => {
        const a = (i / 80) * Math.PI * 2;
        const cx = Math.cos(a), cy = Math.sin(a);
        const x = Math.sign(cx) * Math.abs(cx) ** 0.36, y = Math.sign(cy) * Math.abs(cy) ** 0.5;
        const nose = y < 0 ? 0.045 * Math.exp(-((x / 0.2) ** 2)) : 0;
        return [x * w, y * tall * (1 - 0.16 * Math.abs(x) ** 3) + nose];
      });
      const off = (x) => 0.108 - 0.066 * Math.abs(x / w) ** 4;
      const shield = new THREE.Mesh(sweep((u, v, out) => {
        const [ox, oy] = outline[Math.round(u * 80) % 80];
        this.surface(this.faceY + 0.005 + oy * v, (ox * v) / re, off(ox * v), out);
      }, 80, 10, true), shieldMat);
      this.faceAcc.add(shield);
      const rim = new THREE.CatmullRomCurve3(outline.map(([x, y]) => this.surface(this.faceY + 0.005 + y, x / re, off(x))), true);
      this.faceAcc.add(new THREE.Mesh(tubeGeo(rim, 160, 0.0175, 10, true), frame));
      for (const s of [-1, 1]) this.buildTemple(s * w, 0.005, s, frame, 0.02, 0.042);
      this.glasses = { shades: true };
    }
  }

  /** Place a patch: local (x, y) around (yc, faceYaw) projected onto the body. */
  writePatch(patch, yc, phi0, off) {
    const pos = patch.mesh.geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i <= patch.n; i++) {
      const y = yc + patch.local[i * 2 + 1];
      const phi = phi0 + patch.local[i * 2] / this.radiusAt(y);
      const r = this.radiusAt(y) + off;
      v.set(r * Math.sin(phi), y, r * Math.cos(phi));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    patch.mesh.geometry.computeVertexNormals();
  }

  /** Apply current params to the rig (called every frame after the animator updated this.p). */
  pose(t) {
    const p = this.p;
    const { H } = this.shape;
    const breathe = 1 + 0.014 * (1 - p.sleep) * Math.sin(t * 2.1);
    const sq = p.squash * breathe;
    this.pivot.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    this.pivot.rotation.set(p.lean, 0, p.tilt);
    // Let the body settle into the existing slipper footbeds as it reclines.
    this.pivot.position.y = this.standingHeight - (this.opts.footwear.endsWith('slippers') ? p.sleep * .018 : 0);
    this.root.rotation.y = p.yaw;
    this.root.position.y = p.hop;

    const fy = p.faceYaw;
    const fp = p.facePitch;
    const ey = this.faceY + fp;
    const eyePhi = 0.25 / this.radiusAt(ey);
    const open = THREE.MathUtils.clamp(p.eyeOpen * (1 - p.happy), 0, 1.2);
    const closed = open < 0.3 && p.happy < 0.35;
    for (const e of this.eyes) {
      this.placeOnFace(e.g, ey, fy + e.side * eyePhi, 0.014);
      const s = p.eyeScale;
      e.shape.visible = !closed && p.happy < 0.35;
      e.shape.scale.set(s, s * 1.28 * Math.max(0.15, open), s * (this.opts.material === 'sewn' ? .34 : .5));
      e.irisPivot.rotation.set(-p.gazeY * 0.32, p.gazeX * 0.38, 0);
      e.hl1.visible = e.shape.visible && open > 0.5 && !this.glasses?.shades;
      e.hl1.position.set(-0.022 * s + p.gazeX * 0.012, 0.05 * s * Math.min(1, open) + p.gazeY * 0.012, 0.1 * s);
      e.hl2.visible = false;
      e.hl2.position.set(0.034 * s + p.gazeX * 0.012, -0.036 * s * Math.min(1, open) + p.gazeY * 0.012, 0.096 * s);
      e.closed.visible = closed;
      e.closed.position.set(0, -0.005, 0.03);
      e.happy.visible = p.happy > 0.35;
      e.happy.scale.setScalar(THREE.MathUtils.clamp((p.happy - 0.35) * 2, 0.01, 1));
      e.happy.position.set(0, -0.03, 0.03);
    }
    for (const b of this.brows) {
      const by = ey + 0.19 + (this.glasses ? this.glasses.brow ?? 0.06 : 0) + p.browRaise * 0.055 + (b.side > 0 ? p.browTilt * 0.03 : -p.browTilt * 0.03);
      this.placeOnFace(b.m, by, fy + b.side * (eyePhi + 0.01), -0.002, Math.PI / 2 + b.side * (0.12 - p.browRaise * 0.12) + p.browTilt * 0.25);
    }
    // glasses were built at the face centre; the body is round, so turning them with the face keeps them fitted
    this.faceAcc.rotation.y = fy;
    this.faceAcc.position.y = fp;
    const fit = this.radiusAt(ey) / this.radiusAt(this.faceY); // the head is narrower higher up: the frame closes in with it
    this.faceAcc.scale.set(fit, 1, fit);

    // Mouth shape → patch
    const w = 0.12 * p.mouthWidth * (1 - 0.4 * p.mouthRound);
    const h = Math.max(0.009, 0.115 * p.mouthOpen + 0.05 * p.mouthRound * p.mouthOpen);
    const m = this.mouth;
    m.local[0] = p.mouthShift;
    m.local[1] = -h * 0.2;
    for (let i = 0; i < m.n; i++) {
      const a = (i / m.n) * Math.PI * 2;
      const x = w * Math.cos(a);
      const sy = Math.sin(a);
      let y = sy > 0 ? h * 0.55 * sy : h * sy;
      y += p.smile * 0.05 * ((x / w) ** 2 - 0.35) * (1 - p.mouthRound);
      m.local[(i + 1) * 2] = x + p.mouthShift;
      m.local[(i + 1) * 2 + 1] = y - h * 0.2;
    }
    const my = ey - 0.24;
    this.writePatch(m, my, fy, 0.004);
    const tg = this.tongue;
    const tv = THREE.MathUtils.clamp((p.mouthOpen - 0.15) * 2.5, 0, 1);
    tg.local[0] = p.mouthShift;
    tg.local[1] = -h * 0.75;
    for (let i = 0; i < tg.n; i++) {
      const a = (i / tg.n) * Math.PI * 2;
      const x = Math.cos(a) * w * 0.55 * tv;
      tg.local[(i + 1) * 2] = x + p.mouthShift;
      tg.local[(i + 1) * 2 + 1] = -h * 0.75 + Math.sin(a) * h * 0.32 * tv + p.smile * 0.05 * ((x / w) ** 2 - 0.35);
    }
    this.writePatch(tg, my, fy, 0.006);
    this.cheeks.forEach((ch, k) => {
      const side = k ? 1 : -1;
      for (let i = 0; i < ch.n; i++) {
        const a = (i / ch.n) * Math.PI * 2;
        ch.local[(i + 1) * 2] = Math.cos(a) * 0.1;
        ch.local[(i + 1) * 2 + 1] = Math.sin(a) * 0.07;
      }
      ch.mesh.material.opacity = 0.55 + p.happy * 0.4;
      this.writePatch(ch, ey - 0.17, fy + side * (0.46 / this.radiusAt(ey - 0.17)), 0.003);
    });

    if (this.furry) {
      const { eyes, eyeFlat, mouth, mouthTall, cheeks } = this.furFace;
      this.eyes.forEach((e, i) => { eyes.value[i].set(e.g.position.x, e.g.position.y, e.g.position.z, 0.12 * p.eyeScale); });
      eyeFlat.value = THREE.MathUtils.lerp(0.72, 1.7, THREE.MathUtils.clamp(1.3 - open * 1.6, 0, 1)); // the fur closes in with the lids
      this.surface(my - h * 0.2, fy + p.mouthShift / this.radiusAt(my), 0, FACE);
      mouth.value.set(FACE.x, FACE.y, FACE.z, w * 1.05);
      mouthTall.value = h * 0.9 + 0.028;
      [-1, 1].forEach((side, i) => {
        this.surface(ey - 0.17, fy + side * (0.46 / this.radiusAt(ey - 0.17)), 0, FACE);
        cheeks.value[i].set(FACE.x, FACE.y, FACE.z, 0.2 + p.happy * 0.25);
      });
    }

    for (const e of this.ears) {
      const droop = (e.side > 0 ? p.earDroop : 0) + p.sleep * .38;
      const lop = e.type === 'lop' ? -1 : 1;
      e.pv.rotation.x = -p.earPerk * 0.35 * lop + droop * 0.5;
      e.pv.rotation.z = e.pv.userData.baseZ + e.side * (droop * 0.6 - p.earPerk * 0.12 * lop) + (e.side > 0 ? p.earTwitch : -p.earTwitch * 0.4) * 0.25;
    }
    // Arms: the right hand comes up to the chin when thinking
    this.arms[0].pv.rotation.z = -p.armL;
    this.arms[1].pv.rotation.z = p.armR + p.chin * 1.1;
    this.arms[1].pv.rotation.y = p.chin * 1.25;
    this.arms[1].pv.rotation.x = -p.chin * 0.5;
    this.dots.forEach((d, i) => {
      const s = p.think * (0.75 + 0.25 * Math.sin(t * 4 - i * 0.9));
      d.scale.setScalar(Math.max(0.001, s));
      d.position.set(0.82 + i * 0.2, H + 0.02 + i * 0.22 + Math.sin(t * 2 + i) * 0.03, 0.25);
    });
  }
}

// @ts-nocheck — plain JS, typed through ./index.ts
/**
 * Hollo's companion: a soft 3D creature built in code (Three.js), so every part can be animated and customized.
 * The body is a lathe of a chosen silhouette; the face slides across the body surface (like turning its head);
 * the mouth is a live mesh re-shaped every frame for lip-sync; accessories are fitted to the body's surface.
 */
import * as THREE from 'three';
import { Covered, furFace, furOf, growFur } from './fur';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintPrint, printBox, inkFor, resolveWear } from './wardrobe';
import { between, crocheted, FINE, KNIT_PART, roundsOf, stitchAt, STITCH } from './crochet';
import { capsuleGeo, fineness, latheGeo, setDetail, sphereGeo, steps, torusGeo, tubeGeo } from './geo';
import { grain, HOLLOWS, withFeel } from './finish';
import { FOOT_UP, footGeo, handGeo } from './paws';
import { HATS, NECKS, buildDungarees, buildSock, buildBow, stitches, woolOf } from './moreWear';
import { dressMore } from './outfits';
import { buildHeld, HOLDS } from './held';
import { label, labelPrint, piece, rounded, sign, Thread, yarnRelief } from './patches';
import { dropShape, feather, fluffBall, fluffRoll, joined, pillow, starShape, stones } from './trims';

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
    // for withFeel(). Always here: a material that changes its finish and changes back keeps the uniforms of the last one it was drawn with
    shader.uniforms.uGrain = { value: grain() };
    shader.uniforms.uPart = { value: m.userData.part ?? 1 };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${HOLLOWS}`)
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
/** Reliefs that all figures share */
let reliefs;
function shareReliefs() {
  const fuzz = fuzzTexture(), felt = fuzz.clone();
  felt.repeat.set(6, 3);
  return { fuzz, felt, knit: knitTexture() };
}
/** Felt and flannel: short fine fibres that lie every way */
function fuzzTexture() {
  const size = 256, [c, x] = canvas(size);
  x.fillStyle = '#6c6c6c';
  x.fillRect(0, 0, size, size);
  x.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const px = hash(i * 3) * size, py = hash(i * 3 + 1) * size, a = hash(i * 3 + 2) * Math.PI * 2, long = 4 + hash(i * 5 + 4) * 6, v = Math.floor(84 + 156 * (i / 5200) * (.55 + .45 * hash(i * 7 + 5)));
    const bend = a + (hash(i * 11 + 3) - .5) * 1.6, dx = Math.cos(a) * long / 2, dy = Math.sin(a) * long / 2;
    x.strokeStyle = `rgba(${v},${v},${v},.62)`;
    x.lineWidth = .9 + hash(i * 13 + 6);
    // a fibre that leaves the picture on one side comes in again on the other
    for (const ox of px < 16 ? [0, size] : px > size - 16 ? [0, -size] : [0]) for (const oy of py < 16 ? [0, size] : py > size - 16 ? [0, -size] : [0]) {
      x.beginPath();
      x.moveTo(px + ox - dx, py + oy - dy);
      x.quadraticCurveTo(px + ox + Math.cos(bend) * 2, py + oy + Math.sin(bend) * 2, px + ox + dx, py + oy + dy);
      x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 4);
  t.anisotropy = 8;
  return t;
}

/** How often the cloth repeats on the body and on the smaller parts: the threads are the same size on both */
export const WEAVE_BODY = [10, 6.5], WEAVE_PART = [3.6, 2.4];
let wovenMaps;
/** The relief of plain cloth: plump threads over and under each other, spun a little unevenly. Its colour comes from it too (finish.ts, 'weave'). */
function wovenCloth() {
  if (wovenMaps) return wovenMaps;
  const size = 256, threads = 16, [height, hx] = canvas(size), bumps = hx.createImageData(size, size), wave = Math.PI * 2 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * threads + .07 * Math.sin(y * wave * 3), v = y / size * threads + .07 * Math.sin(x * wave * 2);
      const column = Math.floor(u), row = Math.floor(v), over = (column + row) % 2 === 0;
      const across = (over ? u - column : v - row) * 2 - 1, along = (over ? v - row : u - column) * 2 - 1;
      const strand = ((over ? column : row) + threads) % threads, uneven = hash(strand + (over ? 203 : 405)) - .5;
      // each thread is round, bows over the one it crosses, and is spun of a few fibres that wind round it
      const round = Math.sqrt(Math.max(0, 1 - (across * (.96 - .05 * uneven)) ** 2)), bow = 1 - .62 * along * along;
      const twist = Math.sin((along * 2.2 + across * 1.5) * Math.PI) * .045, fuzz = (hash(x + y * size) - .5) * .09;
      const h = round * bow * (1 + .10 * uneven) + twist * round + fuzz, i = (y * size + x) * 4;
      bumps.data[i] = bumps.data[i + 1] = bumps.data[i + 2] = 30 + 212 * h;
      bumps.data[i + 3] = 255;
    }
  }
  hx.putImageData(bumps, 0, 0);
  const map = (x, y) => {
    const texture = new THREE.CanvasTexture(height);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(x, y);
    texture.anisotropy = 8;
    return texture;
  };
  return (wovenMaps = { body: map(...WEAVE_BODY), part: map(...WEAVE_PART) });
}
/** Checked cotton for a patch: two tones of one colour crossing on cream */
function checked(color) {
  const [c, x] = canvas(128);
  x.fillStyle = '#fff4e2';
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = `#${color.getHexString()}`;
  x.globalAlpha = .52;
  for (let i = 0; i < 4; i++) {
    x.fillRect(i * 32 + 8, 0, 16, 128);
    x.fillRect(0, i * 32 + 8, 128, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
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
    grad.addColorStop(0, '#5b4a78');
    grad.addColorStop(.42, '#2a2138');
    grad.addColorStop(.60, '#1a1522');
    grad.addColorStop(1, '#3a2b45');
    g.fillStyle = grad;
  } else g.fillStyle = 'rgba(235,245,255,0.006)';
  g.fillRect(0, 0, 128, 128);
  // the light of a window runs over the glass in two stripes and fades on its way down
  g.save();
  g.translate(64, 64);
  g.rotate(.62);
  const run = g.createLinearGradient(0, -64, 0, 60), much = dark ? .34 : .40;
  run.addColorStop(0, `rgba(255,255,255,${much})`);
  run.addColorStop(.55, `rgba(255,255,255,${much * .45})`);
  run.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = run;
  g.fillRect(-38, -90, 17, 180);
  g.fillRect(-15, -90, 6, 180);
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
  } else if (kind === 'mesh') {
    // sports cloth: rows of little round holes
    x.fillStyle = '#c4c4c4';
    x.fillRect(0, 0, 256, 256);
    for (let j = 0; j < 16; j++) for (let i = -1; i < 16; i++) {
      const cx = i * 16 + (j % 2 ? 16 : 8), cy = j * 16 + 8;
      const hole = x.createRadialGradient(cx, cy, 1, cx, cy, 5.5);
      hole.addColorStop(0, '#2c2c2c');
      hole.addColorStop(.6, '#4a4a4a');
      hole.addColorStop(1, '#c4c4c4');
      x.fillStyle = hole;
      x.fillRect(cx - 6, cy - 6, 12, 12);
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
  else if (kind === 'cotton') tex.repeat.set(9, 2);
  else if (kind === 'mesh') tex.repeat.set(9, 1.6);
  else tex.repeat.set(kind === 'fleece' ? 3 : 5, kind === 'fleece' ? 2 : 3);
  tex.anisotropy = 8;
  textileMaps.set(kind, tex);
  return tex;
}

/** A blush that melts away to all sides */
let blushTex = null;
function blushTexture() {
  if (blushTex) return blushTex;
  const [c, x] = canvas(128), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, `rgba(255,112,132,${(.86 * Math.cos((i / 12) * Math.PI / 2) ** 2.2).toFixed(3)})`);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  blushTex = new THREE.CanvasTexture(c);
  blushTex.colorSpace = THREE.SRGBColorSpace;
  return blushTex;
}
/** The light in an eye: a round glint above and a tiny one across from it, as one shape that lies on the eyeball. */
function glintGeo() {
  const big = new THREE.PlaneGeometry(.1, .1), small = new THREE.PlaneGeometry(.036, .036).translate(.054, -.088, -.013), g = mergeGeometries([big, small]);
  big.dispose();
  small.dispose();
  return g;
}
/** Turns the faces of a closed form outwards, whichever way round it was drawn */
function outwards(g) {
  const at = g.attributes.position, i = g.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let whole = 0;
  for (let k = 0; k < i.length; k += 3) whole += a.fromBufferAttribute(at, i[k]).dot(b.fromBufferAttribute(at, i[k + 1]).cross(c.fromBufferAttribute(at, i[k + 2])));
  if (whole < 0) {
    for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]];
    g.computeVertexNormals();
  }
  return g;
}
/** A lid closed over the eye or lifted in joy: a bow of soft yarn, fullest in the middle, with round ends. up = 1: ∩, -1: ‿ */
function lidGeo(r, thick, up) {
  const n = 28, around = 10;
  return outwards(sweep((u, v, out) => {
    const a = Math.PI * u, full = thick * (.62 + .38 * Math.sin(a)), end = Math.min(u, 1 - u) / .09, k = end < 1 ? Math.sqrt(1 - (1 - end) ** 2) : 1;
    const t = v * Math.PI * 2, rr = r + Math.cos(t) * full * k;
    out.set(-Math.cos(a) * rr, up * Math.sin(a) * rr, Math.sin(t) * full * k);
  }, n, around));
}
/** A brow: a little arch, full towards the nose and thinner towards its end */
function browGeo(side) {
  return outwards(sweep((u, v, out) => {
    const end = Math.min(u, 1 - u) / .2, k = end < 1 ? Math.sqrt(1 - (1 - end) ** 2) : 1, thick = THREE.MathUtils.lerp(.0155, .0205, side > 0 ? u : 1 - u) * k, a = v * Math.PI * 2;
    out.set(.02 * Math.sin(Math.PI * u) - .010 + Math.cos(a) * thick, (u - .5) * .128, Math.sin(a) * thick * .85);
  }, 20, 10));
}
/** A round white glint with a soft edge, like the concept's eye highlight. */
let glintTex = null;
function glintTexture() {
  if (glintTex) return glintTex;
  const [c, x] = canvas(64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.8, 'rgba(255,250,245,0.42)');
  g.addColorStop(1, 'rgba(255,250,245,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  glintTex = new THREE.CanvasTexture(c);
  glintTex.colorSpace = THREE.SRGBColorSpace;
  return glintTex;
}
const edgeTex = [];
/** Opaque in the middle, gone at the rim: what lets one tint melt into another. As a mask, or as white that is seen through (which every way of drawing knows). */
function softEdge(white = false) {
  if (edgeTex[+white]) return edgeTex[+white];
  const [c, x] = canvas(128), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, v] of [[0, 1], [.45, .97], [.7, .62], [.92, 0]]) g.addColorStop(at, white ? `rgba(255,255,255,${v})` : `rgb(${v * 255},${v * 255},${v * 255})`);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return (edgeTex[+white] = new THREE.CanvasTexture(c));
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
  x.globalAlpha = 0.5; // only a whisper of the iris colour: the concept's eye reads as one deep, even dark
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
  plush: { roughness: 0.7, sheen: 0.65, sheenRoughness: 0.3, clearcoat: 0, clearcoatRoughness: 0.55, bump: null, bumpScale: 0, feel: 'plush' },
  fur: { roughness: 0.8, sheen: 0.5, sheenRoughness: 0.45, clearcoat: 0, clearcoatRoughness: 1, bump: 'fuzz', bumpScale: 0.1 },
  sewn: { roughness: .92, sheen: .36, sheenRoughness: .62, clearcoat: 0, clearcoatRoughness: 1, bump: null, bumpScale: .17, env: .9, feel: 'weave' },
  // crocheted of thick soft yarn (crochet.ts)
  crochet: { roughness: .94, sheen: .42, sheenRoughness: .58, clearcoat: 0, clearcoatRoughness: 1, bump: null, bumpScale: .010, env: .92, feel: 'knit' },
  // hand-sculpted polymer clay: warm, tactile thumb-marks and soft satin volume (not chalky-dark)
  clay: { roughness: 0.66, sheen: 0.22, sheenRoughness: 0.62, clearcoat: 0.10, clearcoatRoughness: 0.55, bump: null, bumpScale: 0, env: 0.9, feel: 'clay' },
  // a gummy sweet one can half see through: soft light on it, much more light in it
  gummy: { roughness: 0.46, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.16, clearcoatRoughness: 0.36, bump: null, bumpScale: 0, env: 0.8, feel: 'gum' },
  // a wooden toy, turned and painted by hand, with inlays of bare wood
  wood: { roughness: 0.62, sheen: 0.12, sheenRoughness: 0.5, clearcoat: 0.16, clearcoatRoughness: 0.42, bump: null, bumpScale: 0, env: 0.9, feel: 'wood' },
  // a designer's vinyl toy: smooth and soft to the touch, with one broad quiet light and no mirror in it
  vinyl: { roughness: 0.56, sheen: 0.34, sheenRoughness: 0.42, clearcoat: 0.30, clearcoatRoughness: 0.50, bump: null, bumpScale: 0, env: 1 },
};

/** Finishes with a smooth body, on which markings lie as clean pieces with a rounded edge */
const MOULDED = new Set(['vinyl', 'gummy', 'wood']);
/** Finishes whose hands and feet are one plain rounded shape, without fingers and toes */
const MITTENS = new Set(['crochet', 'gummy', 'wood']);
/** The second flavour of a gummy sweet: the next colour on the wheel, lighter, on the side of the fruit: orange to lemon, raspberry to orange, blue to mint */
const flavourBeside = (color) => {
  const { h, s, l } = color.getHSL({ h: 0, s: 0, l: 0 });
  if (s < .30) return new THREE.Color().setHSL(.09, .55, Math.max(.16, Math.min(.72, l * 1.15))); // grey has no neighbour: honey, or cola
  return new THREE.Color().setHSL((h + (h > .62 || h < .13 ? .085 : -.085) + 1) % 1, Math.min(1, s * 1.1 + .05), Math.min(.72, l + .07));
};
/** Bare wood beside a paint of this colour: a light birch where honey would drown in it */
const bareWood = (paint) => new THREE.Color(Math.abs(paint.r - .77) + Math.abs(paint.g - .45) + Math.abs(paint.b - .19) < .36 ? '#f4dfba' : '#e3b27a');

/**
 * A patch projected onto the body (mouth, tongue, cheeks): a middle, a ring round it and an outline of n points.
 * `shades` makes the outline, the ring and the middle lighter or darker. Fixed vertex count, updated in place.
 */
function makePatch(n, material, shades = null) {
  const g = new THREE.BufferGeometry(), count = 2 * n + 1;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const uv = new Float32Array(count * 2), idx = [];
  uv[0] = uv[1] = 0.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, next = (i + 1) % n;
    for (const [at, r] of [[i + 1, .5], [n + i + 1, .5 * PATCH_RING]]) {
      uv[at * 2] = 0.5 + Math.cos(a) * r;
      uv[at * 2 + 1] = 0.5 + Math.sin(a) * r;
    }
    idx.push(0, n + i + 1, n + next + 1, n + i + 1, i + 1, next + 1, n + i + 1, next + 1, n + next + 1);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (shades) {
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => shades[i < 3 ? 2 : i < 3 * (n + 1) ? 0 : 1]), 3));
    material.vertexColors = true;
  }
  g.setIndex(idx);
  const m = new THREE.Mesh(g, material);
  m.frustumCulled = false;
  return { mesh: m, n, local: new Float32Array((n + 1) * 2) };
}
const PATCH_RING = .62, CLAY_CHEEK = [-.006, .017, .015];

/** The first and the last column of a lathe are the same line, and each end is one point: one light for both */
export function joinSides(g, rows) {
  const n = g.attributes.normal, around = n.count / (rows + 1) - 1, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    const k = around * (rows + 1) + j;
    a.fromBufferAttribute(n, j).add(b.fromBufferAttribute(n, k)).normalize();
    n.setXYZ(j, a.x, a.y, a.z);
    n.setXYZ(k, a.x, a.y, a.z);
  }
  for (let i = 0; i <= around; i++) {
    n.setXYZ(i * (rows + 1), 0, -1, 0);
    n.setXYZ(i * (rows + 1) + rows, 0, 1, 0);
  }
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
  // where a sweep comes back to its beginning, or runs together in one point, the light goes over it without a line
  const n = g.attributes.normal.array, row = nv + 1, last = nu * row, same = (a, b) => Math.abs(pos[a * 3] - pos[b * 3]) + Math.abs(pos[a * 3 + 1] - pos[b * 3 + 1]) + Math.abs(pos[a * 3 + 2] - pos[b * 3 + 2]) < 1e-5;
  const join = (all) => {
    const m = p.set(0, 0, 0).clone();
    for (const k of all) m.add(p.fromArray(n, k * 3));
    m.normalize();
    for (const k of all) m.toArray(n, k * 3);
  };
  for (let j = 0; j <= nv; j++) if (same(j, last + j)) join([j, last + j]);
  if (nu > 2) for (const j of [0, nv]) if (same(j, row + j) && same(j, 2 * row + j)) join(Array.from({ length: nu + 1 }, (_, i) => i * row + j));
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

/**
 * The same colour, deeper: k is how much of its light is left. A yellow that is only made darker turns olive and a
 * red one brown, so the colour also turns a little towards its warm (or, for blue and green, its cool) neighbour.
 */
export function deeper(color, k) {
  const hsl = {}, much = 1 - k;
  color.getHSL(hsl);
  const { h, s, l } = hsl, turn = h > .055 && h < .2 ? -.085 * Math.min(1, (h - .02) / .09) : h >= .2 && h < .47 ? .055 : h >= .47 && h < .72 ? .035 : h >= .72 && h < .93 ? .02 : -.012;
  return new THREE.Color().setHSL((h + turn * much * 1.6 + 1) % 1, Math.min(1, s * (1 + .22 * much) + (s > .12 ? .16 * much : 0)), l * (k + .10 * much * (1 - l)));
}

/** A form given by how far round it (u) and how far up (v), as a surface on which pieces can lie: see piece() */
const onForm = (form) => (v, u, off, out = new THREE.Vector3()) => {
  const e = .004, p = form(u, v, new THREE.Vector3()) ?? new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  form(u, v, p);
  form(u + e, v, a);
  form(u - e, v, b);
  form(u, v + e, c);
  form(u, Math.max(0, v - e), d);
  const n = a.sub(b).cross(c.sub(d)).normalize();
  if (n.x * p.x + n.y * .02 + n.z * (p.z - .03) < 0) n.negate();
  return out.copy(p).addScaledVector(n, off);
};
/** How long a whole turn (u) and the whole height (v) of a form would be at one place */
const formScale = (form, u, v, e = .01) => {
  const at = (x, y) => { const p = new THREE.Vector3(); form(x, y, p); return p; };
  return [at(u + e, v).distanceTo(at(u - e, v)) / e / 2, at(u, v + e).distanceTo(at(u, v - e)) / e / 2];
};

const KIT = { sweep, textileMap, withRim, taperedTube, companionAccent };

export const DEFAULTS = { shape: 'egg', color: '#f8886c', ears: 'bunny', material: 'plush', markings: 'belly', iris: 'ink', head: 'none', face: 'none', neck: 'none', capeColor: '', neckColor: '', shirt: 'none', footwear: 'none', footwearColor: '', shirtColor: '', headColor: '', capFit: '', faceStyle: '', faceColor: '', shirtText: '', markShade: '', held: 'none' };

/**
 * Join a group's still parts that share a material into one mesh each, so the figure costs a few draw
 * calls instead of a hundred. Only for looks that are built once and not taken apart again.
 */
export function joinParts(group) {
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

/** Light to the colour of a screen, looked up: a picture has very many points */
const SCREEN = Uint8ClampedArray.from({ length: 4096 }, (_, i) => 255 * new THREE.Color(i / 4095, 0, 0).convertLinearToSRGB().r + .5);
/** The picture of the markings of each kind of creature */
const KIND_MARKS = new WeakMap();

export class Companion {
  /**
   * detail: 'low' builds the same figure from about a sixth of the triangles, for figures far from the camera.
   * fur: how many layers of strands the plush finish has; 0 draws it smooth.
   * kind: what makes a creature of the family (creatures.ts) more than its look.
   * join: puts parts that share a material together, so a dressed figure takes few draw calls.
   */
  constructor({ detail = 'high', join = true, fur = detail === 'high' ? 20 : 5, locks = 1, kind = null } = {}) {
    this.kind = kind;
    this.furLayers = fur;
    this.locks = locks; // how many of the locks at the edge of the fur: less than 1 for weaker devices
    this.detail = detail;
    this.join = join;
    setDetail(detail);
    this.root = new THREE.Group();
    this.pivot = new THREE.Group(); // squash, lean
    this.root.add(this.pivot);
    this.opts = { ...DEFAULTS };
    this.p = {
      lean: 0, tilt: 0, yaw: 0, faceYaw: 0, facePitch: 0, squash: 1, hop: 0, sleep: 0,
      earPerk: 0, earDroop: 0, earFold: 0, earTwitch: 0, browRaise: 0, browTilt: 0, eyeOpen: 1, eyeScale: 1,
      gazeX: 0, gazeY: 0, happy: 0, armL: 0, armR: 0, armUp: 0, chin: 0,
      mouthOpen: 0, mouthWidth: 1, mouthRound: 0, smile: 0.6, mouthShift: 0, think: 0, raiseL: 0, raiseR: 0,
    };
    /** Where the hands lie on the body or in front of it, left and right: see touch() */
    this.hands = [null, null];
    this.tex = (reliefs ||= shareReliefs());

    this.bodyMat = withRim(new THREE.MeshPhysicalMaterial({ vertexColors: true }));
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.pivot.add(this.body);

    this.limbMat = withRim(new THREE.MeshPhysicalMaterial(), 1);
    this.limbMat.userData.part = 3; // hands and feet are small, so the grain of wood is finer there
    this.earMat = withRim(new THREE.MeshPhysicalMaterial(), 0.85);
    this.earMat.userData.part = 1.6;
    this.accentMat = withRim(new THREE.MeshPhysicalMaterial(), 0.8);
    this.darkMat = new THREE.MeshPhysicalMaterial({ color: '#2c1f2e', roughness: 0.55 });

    // ---- eyes: soft dark eyeball, iris colour glowing from below, one highlight; closed & happy curves ----
    this.irisMat = new THREE.MeshBasicMaterial({ map: irisTexture(IRIS.ink), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 });
    // the concept's eyes: a deep glossy oval, almost black with a warm plum cast, one soft white glint
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: '#1c1016', roughness: 1, specularIntensity: 0, envMapIntensity: 0 });
    this.eyeGlintMat = new THREE.MeshBasicMaterial({ map: glintTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    this.eyes = [-1, 1].map((side) => {
      const g = new THREE.Group();
      const shape = new THREE.Group(); // non-uniform scale: an oval eye
      const ball = new THREE.Mesh(sphereGeo(0.12, 40, 24), this.eyeMat);
      const irisPivot = new THREE.Group();
      const iris = new THREE.Mesh(capGeometry(0.1215, 0.92), this.irisMat);
      iris.renderOrder = -.5; // under the glint
      irisPivot.add(iris);
      shape.add(ball, irisPivot);
      const hl1 = new THREE.Mesh(glintGeo(), this.eyeGlintMat);
      const hl2 = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), this.eyeGlintMat); // kept for older looks; hidden
      const closed = new THREE.Mesh(lidGeo(.082, .0185, -1), this.darkMat); // ‿ a calm closed eye
      const happy = new THREE.Mesh(lidGeo(.078, .0215, 1), this.darkMat); // ∩
      g.add(shape, hl1, hl2, closed, happy);
      this.pivot.add(g);
      return { g, shape, irisPivot, hl1, hl2, closed, happy, side };
    });

    this.brows = [-1, 1].map((side) => {
      const m = new THREE.Mesh(browGeo(side), this.darkMat);
      this.pivot.add(m);
      return { m, side };
    });

    const near = fineness() > .5;
    this.mouth = makePatch(near ? 62 : 40, new THREE.MeshStandardMaterial({ color: '#3b1a2a', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }), [1.12, .95, .62]);
    this.tongue = makePatch(near ? 28 : 16, new THREE.MeshStandardMaterial({ color: '#ef7c93', roughness: 0.42, polygonOffset: true, polygonOffsetFactor: -4 }), [.84, 1, 1.08]);
    const cheekMat = this.blush = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
    this.cheeks = [-1, 1].map(() => makePatch(near ? 24 : 14, cheekMat));
    for (const p of [this.mouth, this.tongue, ...this.cheeks]) this.pivot.add(p.mesh);

    this.dots = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(sphereGeo(0.05 + i * 0.018, 20, 14), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.4, sheen: 1 }));
      this.root.add(m);
      return m;
    });

    this.limbs = new THREE.Group();
    this.earGroup = new THREE.Group();
    this.loose = new THREE.Group(); // what hangs and swings: see hang()
    this.trail = { t: NaN };
    /** How the app moves the whole figure, in body heights a second: up, and ahead. Ears and capes follow it. */
    this.drive = { up: 0, ahead: 0 };
    this.acc = new THREE.Group(); // body-fixed accessories
    this.stitching = new THREE.Group();
    this.marks = new THREE.Group(); // spots, stripes, a star: what is sewn or pressed on the body
    this.faceAcc = new THREE.Group(); // glasses: follow the face
    this.inHand = new THREE.Group(); // what it carries about: see hold()
    /** What the app knows of the world: how dark it is (0 to 1), how wet, and where north lies from where one looks */
    this.dark = 0;
    this.wet = undefined;
    this.north = undefined;
    /** How firmly it holds the thing in its hand: 0 puts it away, while the hands are needed for something else */
    this.grasp = 1;
    this.glows = [];
    this.pivot.add(this.limbs, this.earGroup, this.acc, this.loose, this.faceAcc, this.stitching, this.marks, this.inHand);
    this.feetGroup = new THREE.Group();
    this.root.add(this.feetGroup);
    this.configure(kind ? { ...DEFAULTS, ears: 'none', ...kind.look } : this.opts);
  }

  // ---------- surface ----------
  radiusAt(y) {
    const { H, R, f } = this.shape;
    const s = THREE.MathUtils.clamp((2 * y) / H - 1, -0.9999, 0.9999);
    return R * f(s, Math.sqrt(1 - s * s));
  }
  /** How far the body reaches at a height, in one direction. The same all round, unless a creature has a snout or clay was pressed by fingers. */
  reach(y, phi) {
    return this.presses ? this.radiusAt(y) - this.pressed(y, phi) : this.radiusAt(y);
  }
  /** Where fingers pressed the clay while it was being shaped: all over, gently on the face */
  pressClay() {
    this.presses = null;
    if (this.opts.material !== 'clay' || this.kind) return;
    const { H } = this.shape, n = 46, list = [];
    for (let i = 0; i < n; i++) {
      const up = 1 - (i + .5) / n * 2, y = H * (.5 + .47 * up) + (hash(i * 7 + 2) - .5) * .07;
      let phi = (i * 2.39996 + hash(i * 5 + 1) * .5) % (Math.PI * 2);
      if (phi > Math.PI) phi -= Math.PI * 2;
      const face = Math.max(0, 1 - Math.hypot(phi / .95, (y - this.shape.face * H + .05) / .42));
      list.push({ y, phi, r: .17 + hash(i * 3 + 9) * .10, deep: (.024 + hash(i * 11 + 4) * .020) * (1 - .75 * Math.min(1, face * 2)) });
    }
    this.presses = list;
  }
  pressed(y, phi) {
    const rr = this.radiusAt(y);
    let sum = .006 + .003 * (Math.sin(phi * 2 + y * 3.1) + Math.sin(phi * 3 - y * 4.3 + 1));
    for (const p of this.presses) {
      const dy = y - p.y;
      if (dy > p.r || dy < -p.r) continue;
      let turn = Math.abs(phi - p.phi) % (Math.PI * 2);
      if (turn > Math.PI) turn = Math.PI * 2 - turn;
      const d = (turn * turn * rr * rr + dy * dy) / (p.r * p.r);
      if (d < 1) sum += p.deep * (1 - d) ** 2;
    }
    return Math.min(sum, rr * .5);
  }
  surface(y, phi, off = 0, out = new THREE.Vector3()) {
    const n = this.normalAt(y, phi);
    const r = this.reach(y, phi);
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
    const { H, R, f } = this.shape, knit = this.opts.material === 'crochet' && fineness() > .5 ? roundsOf(this.shape) : null;
    // a crocheted body has four rows of points to a round, so its outline goes in between them
    const pts = [], heights = knit ? Array.from({ length: knit.list.length * 4 + 1 }, (_, i) => (i % (knit.list.length * 4) ? knit.back(i / 4) : i ? 1 : 0)) : Array.from({ length: 81 }, (_, i) => i / 80);
    for (const v of heights) {
      const th = (v - .5) * Math.PI;
      const s = Math.sin(th);
      pts.push(new THREE.Vector2(Math.max(0.0001, R * f(s, Math.max(0, Math.cos(th))) - (knit ? .013 * between(knit.at(v)) : 0)), (H / 2) * (1 + s)));
    }
    const g = latheGeo(pts, knit ? 96 : 112);
    if (knit) for (let i = 0, uv = g.attributes.uv; i < uv.count; i++) uv.setY(i, heights[i % heights.length]);
    if (this.presses) {
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) {
        const y = at.getY(i), phi = Math.atan2(at.getX(i), at.getZ(i)), far = this.reach(y, phi);
        at.setXYZ(i, Math.sin(phi) * far, y, Math.cos(phi) * far);
      }
      g.computeVertexNormals();
      joinSides(g, pts.length - 1);
    }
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
    // where a foot stands is kept with the foot: a figure that is dressed again in the middle of a step keeps it
    this.feetRest = this.feetGroup.children.map((f) => (f.userData.rest ??= { position: f.position.clone(), rotation: f.rotation.clone() }));
    this.root.traverse((n) => {
      for (const m of n.isMesh ? [n.material].flat() : []) {
        m.userData.figure = true; // an app with paints of its own knows by it what a figure wears
        if (HOOKS.shader && m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) m.onBeforeCompile = plainHook;
      }
    });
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
    this.shape = this.kind?.shape || SHAPES[this.opts.shape] || SHAPES.egg;
    const formed = ['clay', 'crochet'].includes(this.opts.material) ? this.opts.material : '';
    if (shapeChanged || formed !== this.formed) {
      this.formed = formed;
      this.pressClay();
      this.buildBody();
    }
    const { H } = this.shape;
    this.faceY = this.shape.face * H;

    const base = new THREE.Color(this.opts.color);
    this.base = base;
    const belly = base.clone().lerp(new THREE.Color('#fff5e6'), 0.64);
    const accent = deeper(base, .56);
    const shade = deeper(base, .68).lerp(base.clone().offsetHSL(.015, .04, 0).multiplyScalar(.68), .55); // rich, but never hot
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
    const ash = deeper(base, .26).lerp(new THREE.Color('#2b2522'), 0.45);
    const pale = base.clone().lerp(new THREE.Color('#fff8ee'), 0.7);
    const mkCol = shadeT < 0.35 ? ash.clone().lerp(accent, shadeT / 0.35) : shadeT < 0.7 ? accent.clone().lerp(light, (shadeT - 0.35) / 0.35) : light.clone().lerp(pale, (shadeT - 0.7) / 0.3);
    this.markCol = mkCol;
    this.markDark = (mkKind === 'spots' || mkKind === 'stripes') && shadeT < 0.5;

    // ---- body colors: gentle top light, soft shaded base, belly and markings ----
    const pos = this.body.geometry.attributes.position;
    const col = this.body.geometry.attributes.color;
    const c = new THREE.Color();
    const sewn = this.opts.material === 'sewn', tummy = this.clothTummy();
    // curated + hashed spots distributed on front-sides, forehead, and body (avoiding the center of the face)
    const spots = [
      { y: H * 0.88, phi: 0.34, r: 0.11 },
      { y: H * 0.84, phi: -0.45, r: 0.095 },
      { y: H * 0.40, phi: 0.62, r: 0.13 },
      { y: H * 0.30, phi: -0.56, r: 0.115 },
      { y: H * 0.20, phi: 0.18, r: 0.085 },
    ];
    // more of them all round, each with room about it
    for (let i = 0; i < 60 && spots.length < 20; i++) {
      const s = { y: H * (0.16 + 0.76 * ((i * .5698 + .1) % 1)), phi: (((i * .7549 + .43) % 1) * 2 - 1) * Math.PI, r: 0.045 + hash(i + 80) * 0.09 };
      const near = spots.some((o) => { const turn = Math.abs(o.phi - s.phi); return Math.hypot(Math.min(turn, 2 * Math.PI - turn) * this.radiusAt((o.y + s.y) / 2), o.y - s.y) < o.r + s.r + .055; });
      if (!near) spots.push(s);
    }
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
    const isVinyl = MOULDED.has(this.opts.material), gummy = this.opts.material === 'gummy';
    this.flavour = gummy ? flavourBeside(base) : null;
    const isClay = this.opts.material === 'clay';
    const isKnit = this.opts.material === 'crochet';
    const bodyLightDelta = isVinyl ? 0.015 : isClay ? -0.015 : sewn || isKnit ? -0.02 : -0.045;
    // The markings, at one point of the body. On cloth they are painted in the points of the mesh, softly;
    // on any other body in a picture of their own (markMap), so their edges are clean from close by too.
    const own = base.clone().offsetHSL(0, 0.06, bodyLightDelta);
    // on a cloth doll they are cut from felt and sewn on, on a clay one pressed on, on a vinyl toy moulded (layMarks): there the body itself stays plain
    const laid = (this.laid = (sewn || isClay || isVinyl || (isKnit && !['twotone', 'ombre'].includes(mk) && mkKind !== 'stripes')) && (this.detail === 'high' || (this.detail === 'low' && !sewn)) && !this.kind), painted = (k) => !laid && k.includes(mkKind);
    const inPicture = (this.detail === 'high' || this.detail === 'mid' || (this.kind && this.detail === 'low')) && (!!this.kind?.paint || mk === 'twotone' || ((isVinyl || isKnit) && !laid && mk === 'belly') || (isKnit && mk === 'ombre') || painted(['spots', 'stripes', 'patch', 'mask']));
    const clean = (d, r, w) => (inPicture ? 1 - THREE.MathUtils.smoothstep(d, r - w * .5, r + w * .5) : 1 - THREE.MathUtils.smoothstep(d, r - w * 2.2, r + w));
    const bandCol = base.clone().offsetHSL(-.015, .12, -.15); // the same colour, deeper and warmer: a mask and not a shadow
    const patchCol = deeper(base, .46);
    // the smaller tummy of a mask and of a patch: soft, and clean on vinyl, where it is sprayed on through a stencil
    const stencil = (y, phi) => Math.hypot((y - tummy.y) / tummy.h, phi / tummy.w);
    const tum = (y, phi, h, w) => 1 - (isVinyl || isKnit ? THREE.MathUtils.smoothstep(stencil(y, phi), .985, 1.015) : THREE.MathUtils.smoothstep(Math.hypot((y - 0.28 * H) / (h * H), phi / w), 0.7, 1.0));
    const mark = (c, y, phi, rr) => {
      const front = Math.abs(phi) < Math.PI / 2;
      if (laid) {
        // the cream tummy of a doll is a panel of the same cloth
        if (sewn && front && ['belly', 'mask', 'patch'].includes(mk)) c.lerp(belly, 1 - THREE.MathUtils.smoothstep(stencil(y, phi), .97, 1.04));
        if (mk !== 'twotone' && mk !== 'ombre') return;
      }
      if (mkKind === 'spots') {
        for (const s of spots) {
          let dphi = phi - s.phi;
          if (dphi > Math.PI) dphi -= 2 * Math.PI;
          else if (dphi < -Math.PI) dphi += 2 * Math.PI;
          const dx = dphi * rr, dy = y - s.y;
          if (Math.abs(dx) > s.r * 1.4 || Math.abs(dy) > s.r * 1.4) continue;
          // each spot is a little uneven, like one painted with a wet brush, and none lies on the eyes or the mouth
          const a = Math.atan2(dy, dx), r = s.r * (.92 + .07 * Math.sin(a * 2 + s.phi * 9) + .045 * Math.sin(a * 3 + s.y * 7)), clear = Math.hypot(phi / .5, (y - this.faceY + 0.06) / .28);
          c.lerp(mkCol, clean(Math.hypot(dx, dy), r, .022) * THREE.MathUtils.smoothstep(clear, .92, 1.05));
        }
      } else if (mkKind === 'stripes' && isKnit) {
        // whole rounds of another colour, from one side round the back to the other
        const wave = Math.sin((y / H) * 25);
        if (wave > .30 && y > .07 * H && Math.abs(phi) > (wave > .85 ? .62 : .80)) c.copy(mkCol);
      } else if (mkKind === 'stripes') {
        // tabby stripes on the sides and the back that run out in points towards the front
        const wide = THREE.MathUtils.smoothstep(Math.abs(phi), 0.42, 1.15), v = Math.sin((y / H) * 25 + Math.sin(phi * 3) * 0.7), least = 1.16 - .86 * wide;
        c.lerp(mkCol, (inPicture ? THREE.MathUtils.smoothstep(v, least - .07, least + .07) : THREE.MathUtils.smoothstep(v, least - .16, least + .16)) * THREE.MathUtils.smoothstep(y, .05 * H, .09 * H));
        // three strokes on the forehead, the middle one longest
        for (const k of [-1, 0, 1]) {
          const y0 = this.faceY + (k ? .27 : .215), y1 = H * (k ? .9 : .955), t = (y - y0) / (y1 - y0);
          if (t <= 0 || t >= 1) continue;
          const half = .033 * Math.sin(Math.PI * t ** .8) ** .7 * (k ? .85 : 1);
          c.lerp(mkCol, clean(Math.abs(phi * rr - k * (.092 + .03 * t)), half, .016));
        }
      } else if (mk === 'twotone') {
        // dipped in cream: the lower half all round, with a soft wavy edge
        const edgeY = 0.4 * H + (isKnit ? 0 : 0.035 * Math.sin(phi * 3 + 0.6)); // or a whole round of stitches
        c.lerp(cream, clean(y, edgeY, .02));
      } else if (mk === 'ombre') {
        // two neighbouring tones melting into each other from the feet up
        c.lerp(fade, 0.85 * (1 - THREE.MathUtils.smoothstep(y + 0.03 * Math.sin(phi * 2), 0.06 * H, 0.70 * H)));
      } else if (mk === 'patch' && front) {
        // a cream tummy and a dark patch round one eye, like a pup
        c.lerp(belly, tum(y, phi, .24, .8));
        const er = this.radiusAt(this.faceY);
        const ephi = 0.25 / er, x = (phi - ephi) * er, a = Math.atan2(y - this.faceY, x);
        c.lerp(patchCol, clean(Math.hypot(y - (this.faceY + 0.03), x), .195 * (1 + 0.10 * Math.sin(a * 3 + 1) + .03 * Math.sin(a * 5)), .02));
      } else if (mk === 'belly' && front) {
        // a big, softly blended cream belly (the concept's look), fading out at the sides
        const d = sewn || isVinyl || isClay || isKnit ? stencil(y, phi) : Math.hypot((y - 0.28 * H) / (0.3 * H), phi / 1.0);
        c.lerp(belly, 1 - (sewn || isClay ? THREE.MathUtils.smoothstep(d, .97, 1.04) : isVinyl || isKnit ? THREE.MathUtils.smoothstep(d, .985, 1.015) : THREE.MathUtils.smoothstep(d, 0.5, 1.05))); // on cloth and clay the tummy is a piece of its own, on vinyl it is sprayed on through a stencil
      } else if (mk === 'mask' && front) {
        // distinct eye-band mask + soft cream lower muzzle/belly
        c.lerp(belly, tum(y, phi, .2, .72));
        // the band dips between the eyes and runs out in a point at each side
        const x = Math.abs(phi), tall = .215 * Math.sqrt(Math.max(0, 1 - (x / .98) ** 2.4)) - .06 * Math.exp(-((x / .12) ** 2));
        c.lerp(bandCol, (1 - THREE.MathUtils.smoothstep(Math.abs(y - (this.faceY + .02 - .05 * x * x)) - tall, -.045, .03)) * THREE.MathUtils.smoothstep(tall, 0, .06));
      }
    };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const phi = Math.atan2(x, z);
      const rr = this.radiusAt(y);
      c.copy(own); // richer than swatch; vinyl & clay stay bright and never turn muddy
      if (gummy) c.lerp(this.flavour, .85 * (1 - THREE.MathUtils.smoothstep(y, .10 * H, .72 * H))); // one sweet of two flavours that run into each other
      if (!inPicture) {
        mark(c, y, phi, rr);
        this.kind?.paint?.(c, y, phi, this);
      }
      // painted volume, like the concept's figures: the sides and back turn a deeper, richer tone
      // (never grey), the top catches the warm light
      const edge = THREE.MathUtils.smoothstep(Math.abs(phi), 0.6, 2.1);
      c.lerp(deep, (isVinyl ? 0.22 : isClay ? 0.30 : 0.4) * edge);
      c.lerp(new THREE.Color('#fff1e4'), (isVinyl ? 0.08 : 0.05) * Math.pow(y / H, 2)); // top catches the warm light
      c.lerp(shade, (gummy ? .15 : isVinyl ? 0.65 : 1) * (1 - THREE.MathUtils.smoothstep(y, 0.0, 0.22 * H))); // contact shade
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
      if (this.presses) c.multiplyScalar(1.06 - 2.6 * this.pressed(y, phi)); // less light falls into the hollows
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
        c.multiplyScalar(1 - edge * (.26 * Math.exp(-((distance / .042) ** 2)) + .10 * pucker));
      }
      // with a picture, the points carry only light and shade, as a multiple of the colour
      if (inPicture) c.setRGB(...['r', 'g', 'b'].map((q) => Math.min(1.12, c[q] / Math.max(.004, own[q]))));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.paintMarks(inPicture ? (at, y, phi, rr) => { mark(at, y, phi, rr); this.kind?.paint?.(at, y, phi, this); } : null, own);

    const marks = this.laid ? { spots, mark: mkCol, band: bandCol, patch: patchCol, belly, cream } : null;
    if (onlyMarkShadeChanged) {
      this.bodyMat.map = this.markMap;
      this.layMarks(marks);
      this.accentMat.color = mk === 'plain' ? base.clone().lerp(new THREE.Color('#ff6a3d'), 0.62) : mk === 'belly' || mk === 'mask' || mk === 'patch' || mk === 'heart' || mk === 'star' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : (/^(spots|stripes)/.test(mk) && !this.markDark) || mk === 'twotone' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : accent;
      if (this.markDark !== prevMarkDark) {
        this.buildLimbs();
        this.shadeAll();
      }
      return;
    }

    const mat = MATERIALS[this.opts.material] || MATERIALS.plush;
    const bump = mat.bump ? this.tex[mat.bump] : null;
    const cloth = sewn ? wovenCloth() : isKnit ? crocheted(this.shape, this.detail === 'high') : null;
    for (const m of [this.bodyMat, this.limbMat, this.accentMat, this.earMat]) {
      const body = m === this.bodyMat;
      Object.assign(m, {
        roughness: mat.roughness, sheen: mat.sheen, sheenRoughness: mat.sheenRoughness, clearcoat: mat.clearcoat,
        clearcoatRoughness: mat.clearcoatRoughness, bumpMap: cloth ? body ? cloth.body : cloth.part : bump,
        map: body ? this.markMap : null, bumpScale: mat.bumpScale,
        envMapIntensity: mat.env ?? 1, envMap: null,
      });
      // a warm, saturated velvet glow at the rims (a white sheen washes the colour out)
      m.sheenColor = base.clone().lerp(new THREE.Color('#fff0e2'), cloth ? .32 : isVinyl ? .65 : .50);
      withRim(m, m === this.bodyMat ? cloth ? .62 : 1 : m === this.earMat ? .85 : m === this.accentMat ? .8 : 1);
      withFeel(m, mat.feel || 'none');
      m.transparent = this.opts.material === 'gummy';
      m.needsUpdate = true;
    }
    if (mat.clearcoat > .5) this.limbMat.roughness = this.limbMat.clearcoatRoughness = .36; // fingers and toes are small: sharp lights on them look like specks
    this.limbMat.color = this.opts.material === 'wood' ? bareWood(base) : base.clone().offsetHSL(0, 0.06, bodyLightDelta); // same tone as the body; only the joints are shaded
    this.earMat.color = base.clone().offsetHSL(0, 0.06, bodyLightDelta); // ears match the fur, so they read as one figure
    this.accentMat.color = mk === 'plain' ? base.clone().lerp(new THREE.Color('#ff6a3d'), 0.62) : mk === 'belly' || mk === 'mask' || mk === 'patch' || mk === 'heart' || mk === 'star' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : (/^(spots|stripes)/.test(mk) && !this.markDark) || mk === 'twotone' ? base.clone().lerp(new THREE.Color('#ff9fb2'), 0.5) : accent;
    this.irisMat.map = irisTexture(IRIS[this.opts.iris] || IRIS.ink);
    this.irisMat.opacity = sewn ? .78 : 1;
    this.irisMat.needsUpdate = true;
    this.eyeGlintMat.opacity = sewn ? .94 : 1;
    this.eyeMat.color.set(sewn ? '#2b1921' : '#1c1016');
    this.eyeMat.bumpMap = sewn ? cloth.part : null;
    this.eyeMat.bumpScale = sewn ? .071 : 0;
    this.eyeMat.sheen = sewn ? .15 : 0;
    this.eyeMat.needsUpdate = true;

    if (this.cheeks[0].mesh.material !== this.blush) this.cheeks[0].mesh.material.dispose();
    const cheek = this.presses ? this.bareSkin(.8, .2) : this.blush;
    if (this.presses) cheek.color = base.clone().lerp(new THREE.Color('#ff5f78'), .62);
    for (const ch of this.cheeks) {
      ch.mesh.material = cheek;
      ch.mesh.receiveShadow = !!this.presses;
    }

    this.glows = [];
    this.buildLimbs();
    this.buildEars();
    this.buildAccessories();
    this.takeInHand();
    this.buildClothSeams(sewn ? base : null);
    this.layMarks(marks);
    if ((mk === 'heart' || mk === 'star') && !this.laid) this.buildHeart(cream, mat);
    this.shadeAll();
    this.buildFur();
    if (this.join) for (const g of [this.acc, this.faceAcc, ...this.loose.children.filter((g) => !g.userData.keep), ...this.feetGroup.children.filter((f) => f.isGroup)]) if (g.children.length) joinParts(g);
  }

  /** The picture of the body's own colour with its markings. Without markings in a picture there is none. */
  paintMarks(mark, own) {
    // a hat or a shirt changes nothing here: the picture stays as long as all it is made of is the same
    const { shape, color, material, markings } = this.opts, key = mark ? [shape, color, material, markings, this.markCol?.getHexString(), own.getHexString()].join() : '';
    if (!this.kind && this.markMap && key === this.markKey) return;
    this.markKey = key;
    if (!this.kind) this.markMap?.dispose();
    this.markMap = null;
    if (!mark) return;
    // creatures of one kind all wear the same picture
    if (this.kind && KIND_MARKS.has(this.kind)) { this.markMap = KIND_MARKS.get(this.kind); return; }
    const { H } = this.shape, W = this.detail === 'high' ? 768 : this.kind ? 256 : 512, h = W / 2, c = document.createElement('canvas'), at = new THREE.Color();
    c.width = W;
    c.height = h;
    const x = c.getContext('2d'), image = x.createImageData(W, h);
    // on a crocheted figure each stitch has one colour
    const rounds = material === 'crochet' ? roundsOf(this.shape) : null, stitches = new Map();
    if (rounds) for (let j = 0; j < h; j++) for (let i = 0; i < W; i++) {
      const u0 = (i + .5) / W, v0 = 1 - (j + .5) / h, k = (j * W + i) * 4, { key: one, u, v } = stitchAt(rounds, u0, v0);
      let rgb = stitches.get(one);
      if (!rgb) {
        const y = (H / 2) * (1 + Math.sin((v - .5) * Math.PI));
        mark(at.copy(own), y, (u > .5 ? u - 1 : u) * Math.PI * 2, this.radiusAt(y));
        stitches.set(one, (rgb = [at.r, at.g, at.b].map((q) => SCREEN[Math.min(4095, q * 4095 | 0)])));
      }
      image.data.set(rgb, k);
      image.data[k + 3] = 255;
    } else for (let j = 0; j < h; j++) {
      const y = (H / 2) * (1 + Math.sin(-Math.PI / 2 + (1 - (j + .5) / h) * Math.PI)), rr = this.radiusAt(y);
      for (let i = 0; i < W; i++) {
        const u = (i + .5) / W, k = (j * W + i) * 4;
        mark(at.copy(own), y, (u > .5 ? u - 1 : u) * Math.PI * 2, rr);
        image.data[k] = SCREEN[Math.min(4095, at.r * 4095 | 0)];
        image.data[k + 1] = SCREEN[Math.min(4095, at.g * 4095 | 0)];
        image.data[k + 2] = SCREEN[Math.min(4095, at.b * 4095 | 0)];
        image.data[k + 3] = 255;
      }
    }
    x.putImageData(image, 0, 0);
    this.markMap = new THREE.CanvasTexture(c);
    this.markMap.colorSpace = THREE.SRGBColorSpace;
    this.markMap.wrapS = THREE.RepeatWrapping;
    this.markMap.anisotropy = 4;
    this.markMap.userData.pixels = image; // the locks of the fur take their colour from it
    if (this.kind) KIND_MARKS.set(this.kind, this.markMap);
  }

  /** Fur on the body, arms, ears and bare feet of a furry character. */
  buildFur() {
    for (const m of this.bodyFur || []) {
      m.removeFromParent();
      m.material.dispose();
      if (m.isInstancedMesh) m.dispose();
      else m.geometry.dispose();
    }
    this.bodyFur = null;
    furOf.delete(this.bodyMat);
    this.furry = this.opts.material === 'fur' && this.furLayers > 0;
    for (const ch of this.cheeks) ch.mesh.visible = !this.furry; // the blush is brushed into the fur instead
    if (!this.furry) return;
    // everything worn presses the fur under it down
    this.root.updateMatrixWorld(true);
    const home = this.body.matrixWorld.clone().invert(), inBody = (m) => home.clone().multiply(m.matrixWorld);
    const covered = new Covered();
    for (const group of [this.acc, this.faceAcc]) group.traverse((m) => { if (m.isMesh) covered.add(m, inBody(m)); });
    covered.spread();
    const many = ({ high: 1, mid: 0.36 }[this.detail] ?? 0.25) * this.locks, { length = 0.085, tuft = this.kind ? 0.1 : 0.13 } = this.kind?.fur || {};
    this.furFace ||= furFace();
    this.surface(this.faceY - 0.06, 0, 0, this.furFace.nose.value);
    this.bodyFur = growFur(this.body, { length, tuft, layers: this.furLayers, tufts: 5200 * many, face: this.furFace, covered });
    const part = (mesh, look) => {
      mesh.material = Object.assign(mesh.material.clone(), { onBeforeCompile: mesh.material.onBeforeCompile, customProgramCacheKey: mesh.material.customProgramCacheKey });
      growFur(mesh, { length: this.kind ? 0.04 : 0.05, tuft: this.kind ? 0.05 : 0.07, layers: Math.ceil(this.furLayers * (this.kind ? 0.5 : 0.75)), behind: !this.kind, covered, toBody: inBody(mesh), ...look, tufts: look.tufts * many });
    };
    for (const { pv } of this.arms) if (pv.children[0]) part(pv.children[0], { tufts: 500, ...(this.kind && { length: 0.03, tuft: 0.036 }), ...this.kind?.armFur });
    if (this.opts.ears !== 'antenna') for (const pv of this.earGroup.children) {
      const outer = pv.children.find((m) => m.material === this.earMat), inn = pv.children.find((m) => m !== outer);
      // the pink inside is brushed onto the same fur, so the whole ear is evenly furry
      inn.geometry.computeBoundingBox();
      const { min, max } = inn.geometry.boundingBox, k = 1 / outer.scale.x;
      const inner = { x: (inn.position.x - outer.position.x + ((min.x + max.x) / 2) * inn.scale.x) * k, y: inn.position.y - outer.position.y + (min.y + max.y) / 2,
        w: ((max.x - min.x) / 2) * inn.scale.x * k, h: (max.y - min.y) / 2, color: inn.material.color.clone() };
      inn.visible = false;
      part(outer, { tufts: 900, inner, comb: [0, this.opts.ears === 'lop' ? -1 : 1, 0] });
    }
    for (const foot of this.feetGroup.children) if (foot.isMesh) part(foot, { tufts: 600, comb: [0, 0, 1], sole: true });
    for (const [mesh, look] of this.furParts || []) part(mesh, look);
  }

  /** The panel sewn on a cloth tummy: its middle, half its height and half its width round the body. It stays clear of the mouth. */
  clothTummy() {
    const { H } = this.shape, top = Math.min(.50 * H, this.faceY - .36), bottom = .05 * H;
    return { y: (top + bottom) / 2, h: (top - bottom) / 2, w: .74 };
  }
  /** The markings of a cloth or a clay figure as real pieces: felt sewn on, or clay pressed on */
  layMarks(look) {
    this.clearGroup(this.marks);
    if (this.opts.material === 'crochet' && /^stripes/.test(this.opts.markings) && !this.kind && ['high', 'low'].includes(this.detail)) {
      // three long stitches of thick yarn on the forehead
      const strokes = new Thread(.024), at = (k, y) => this.surface(y, k * .115 * (1 + .3 * (y - this.faceY)) / this.radiusAt(y), .004).clone();
      for (const k of [-1, 0, 1]) {
        const y0 = this.faceY + (k ? .29 : .25), y1 = y0 + (k ? .15 : .22);
        strokes.add(at(k, y0), at(k, y1), this.normalAt((y0 + y1) / 2, k * .15).clone(), .030);
      }
      this.marks.add(this.yarn(strokes.done(), this.markCol));
    }
    if (!look) return;
    if (this.opts.material === 'wood') look = { ...look, belly: bareWood(this.base), cream: bareWood(this.base) };
    const { H } = this.shape, mk = this.opts.markings, kind = mk.replace(/-light$/, ''), thickly = ['gummy', 'wood'].includes(this.opts.material), knit = this.opts.material === 'crochet', sewn = this.opts.material === 'sewn', clay = this.opts.material === 'clay';
    const on = (y, phi, off, out) => this.surface(y, phi, off, out), thread = new Thread(.0108), pieces = new Map(), edge = sewn ? 'felt' : clay ? 'clay' : knit ? 'knit' : 'moulded', { faceY } = this, tau = Math.PI * 2;
    // a crocheted piece is worked in rows, or in rounds from its middle: so many stitches round it, and r from its middle to its edge
    const rows = (phi, y) => [phi * this.radiusAt(tummy.y) / STITCH[0] / FINE / KNIT_PART[0], y / STITCH[1] / FINE / KNIT_PART[1]], rounds = (count, r) => (phi, y, u, s) => [u * count / KNIT_PART[0], (s * r / STITCH[1] / FINE + .05) / KNIT_PART[1]];
    // under a shirt every piece lies thin and close to the body, or it would show through the cloth
    const tummy = this.clothTummy(), under = !!resolveWear(this.opts.shirt);
    const lay = (color, where, long, { around = 40, thick = sewn ? .011 : clay ? .021 : knit ? .022 : .010, round = true, press = 0, print = null, over = on, ...yarn } = {}) => {
      if (under) thick = Math.min(thick, .009);
      const key = color.getHexString();
      if (!pieces.has(key)) pieces.set(key, { color, list: [] });
      pieces.get(key).list.push(piece(over, where, { around, thick, edge, round, press: clay ? press : 0, print: knit ? print ?? rows : null }));
      if (!sewn) return;
      if (round) thread.over(on, where, long, yarn);
      else for (const e of [1, -1]) thread.over(on, (u, s) => where(u, e * s), long, yarn);
    };
    // a big sheet of clay lies in the hollows at its edge, but in its middle it stretches smoothly over them
    const sheet = (y, phi, off, out) => {
      const s = Math.hypot(phi / tummy.w, (y - tummy.y) / tummy.h), k = Math.min(1, Math.max(0, (.98 - s) / .4));
      return on(y, phi, off + (clay && !under ? .72 * this.pressed(y, phi) * k * k * (3 - 2 * k) : 0), out);
    };
    if (!sewn && ['belly', 'mask', 'patch'].includes(mk)) lay(look.belly, rounded(0, tummy.y, (a) => [tummy.w * Math.cos(a), tummy.y + tummy.h * Math.sin(a)]), 0, { around: clay ? 96 : 72, thick: clay ? .030 : thickly ? .022 : .012, press: 9, print: rounds(34, .43), over: sheet });
    if (kind === 'spots') {
      const seam = (phi, y) => Math.min(Math.PI - Math.abs(phi), Math.abs(Math.abs(phi) - clothSeamAngle(y / H)));
      // none lies on the face, and on cloth none on a seam or on the patch
      const free = (phi, y, r) => {
        const rr = this.radiusAt(y);
        if (Math.hypot(Math.max(0, Math.abs(phi) - r / rr) / .5, Math.max(0, Math.abs(y - faceY + .06) - r) / .28) < 1.02) return false;
        return !sewn || (seam(phi, y) * rr > r + .045 && Math.hypot((phi - .99) * rr, y - .30 * H) > r + .19);
      };
      const placed = [];
      for (const s of look.spots) {
        if (s.r < .062) continue;
        const apart = (phi, r) => placed.every((o) => { const turn = Math.abs(o.phi - phi); return Math.hypot(Math.min(turn, tau - turn) * this.radiusAt((o.y + s.y) / 2), o.y - s.y) > o.r + r + .05; });
        let at = null;
        for (const r of [s.r, s.r * .8]) for (let k = 0; k < 9 && !at; k++) {
          const phi = s.phi + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * .09;
          if (Math.abs(phi) < Math.PI && free(phi, s.y, r) && apart(phi, r)) at = { phi, y: s.y, r };
        }
        if (!at) continue;
        placed.push(at);
        const { phi, y, r } = at, rr = this.radiusAt(y);
        lay(look.mark, rounded(phi, y, (a) => {
          const k = r * (.95 + .06 * Math.sin(a * 2 + s.phi * 9) + .035 * Math.sin(a * 3 + s.y * 7));
          return [phi + Math.cos(a) * k / rr, y + Math.sin(a) * k];
        }), r * tau, { around: 32, every: .085, press: 1, print: rounds(Math.max(6, Math.round(r * tau / STITCH[0] / FINE)), r) });
      }
    } else if (kind === 'stripes') {
      // bands from one side round the back to the other that run out in points, and three strokes on the forehead
      const from = .60;
      for (let k = 1; k < 4; k++) {
        const y0 = H * (.0628 + .2513 * k);
        lay(look.mark, (u, s) => {
          const phi = from + u * (tau - from * 2), near = Math.min(phi, tau - phi), wide = THREE.MathUtils.smoothstep(near, .42, 1.15);
          const half = H * Math.acos(Math.min(1, 1.14 - .80 * wide)) / 25 * Math.min(1, (near - from) / .12 + .02) ** .5;
          return [phi, y0 - H * .028 * Math.sin(phi * 3) + s * half];
        }, tau * .62, { around: 84, round: false, every: .13 });
      }
      for (const k of [-1, 0, 1]) {
        const y0 = faceY + (k ? .27 : .215), y1 = H * (k ? .9 : .955);
        lay(look.mark, (u, s) => {
          const y = y0 + (y1 - y0) * u;
          return [(k * (.098 + .035 * u) + s * .034 * Math.sin(Math.PI * u ** .8) ** .7 * (k ? .85 : 1)) / this.radiusAt(y), y];
        }, y1 - y0, { around: 24, round: false, every: .10, out: .022, into: .020 });
      }
    } else if (mk === 'mask') {
      // it dips between the eyes and runs out in a point at each side
      lay(look.band, (u, s) => {
        const phi = (u * 2 - 1) * .98, x = Math.abs(phi), tall = .215 * Math.sqrt(Math.max(0, 1 - (x / .98) ** 2.4)) - .06 * Math.exp(-((x / .12) ** 2));
        return [phi, faceY + .02 - .05 * x * x + s * tall];
      }, 1.55, { around: 72, round: false, every: .092 });
    } else if (mk === 'patch') {
      const er = this.radiusAt(faceY), y0 = faceY + .03;
      lay(look.patch, rounded(.25 / er, y0, (a) => {
        const k = .195 * (1 + .09 * Math.sin(a * 3 + 1) + .03 * Math.sin(a * 5));
        return [(.25 + Math.cos(a) * k) / er, y0 + Math.sin(a) * k];
      }), 1.22, { around: 56, print: rounds(15, .195) });
    } else if (mk === 'heart' || mk === 'star') {
      // below the mouth on every body, also the short round ones
      const room = faceY - .31, half = room - .25 < .3 * H - .02 ? .21 : .25, y0 = Math.min(.3 * H, room - half), size = half * .95;
      lay(look.cream, rounded(0, y0, (a) => {
        const [x, y] = sign(mk, a);
        return [x * size / this.radiusAt(y0 + y * size), y0 + y * size];
      }), mk === 'heart' ? 1.36 : 1.45, { around: mk === 'heart' ? 72 : 90, thick: sewn ? .014 : clay || knit ? .030 : thickly ? .024 : .013, print: rounds(mk === 'heart' ? 16 : 20, size * .8) });
    } else if (mk === 'twotone' && sewn) {
      // the two halves are different cloth, joined with one row of big stitches
      const at = (phi, dy) => on(.4 * H + .035 * Math.sin(phi * 3 + .6) + dy, phi, .004), n = Math.round(tau * this.radiusAt(.4 * H) / .092);
      for (let i = 0; i < n; i++) { const phi = (i / n) * tau; thread.add(at(phi, -.040), at(phi + .034, .040), this.normalAt(.4 * H, phi).clone()); }
    }
    for (const { color, list } of pieces.values()) {
      const m = sewn
        ? withRim(new THREE.MeshPhysicalMaterial({ roughness: .96, sheen: .55, sheenRoughness: .5, sheenColor: color.clone().lerp(new THREE.Color('#fff0e2'), .35), bumpMap: this.tex.fuzz, bumpScale: .16 }), .6)
        : this.bareSkin(.9, .1);
      m.color.copy(color);
      m.transparent = false; // on a gummy sweet they are of white foam
      m.vertexColors = true;
      const mesh = new THREE.Mesh(joined(list), m);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.marks.add(mesh);
    }
    const yarn = thread.done(), first = [...pieces.values()][0]?.color ?? look.cream;
    // light thread on dark felt, dark thread on light felt
    if (yarn) this.marks.add(this.yarn(yarn, .2126 * first.r + .7152 * first.g + .0722 * first.b > .42 && mk !== 'twotone' ? deeper(this.base, .52) : this.threadColor()));
  }
  threadColor() {
    return this.base.clone().lerp(new THREE.Color('#fff3df'), .82);
  }
  yarn(geometry, color) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .9, bumpMap: yarnRelief(), bumpScale: .16 }));
    mesh.receiveShadow = true;
    return mesh;
  }
  /** What makes a sewn doll: seams with big stitches, a tummy panel sewn on, a patch, and the label in its side */
  buildClothSeams(base) {
    this.clearGroup(this.stitching);
    if (!base) return;
    const { H } = this.shape, V = THREE.Vector3, on = (y, phi, off, out) => this.surface(y, phi, off, out);
    const piping = [], stitches = new Thread(), bright = new Thread(.0112);
    const seam = (angle, from, to) => {
      const at = (t, offset = 0, height = .005) => this.surface(t * H, angle(t) + offset, height);
      piping.push(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 34 }, (_, i) => at(from + (to - from) * i / 33))), 60, .0085, 8));
      // slanted stitches that hold the two halves together
      for (let t = from + .03; t < to - .02; t += .088 / H) stitches.add(at(t, -.046 / this.radiusAt(t * H), .004), at(t + .036 / H, .046 / this.radiusAt(t * H), .004), this.normalAt((t + .018 / H) * H, angle(t)).clone(), .0125);
    };
    for (const side of [-1, 1]) seam((t) => side * clothSeamAngle(t), .10, .95);
    seam(() => Math.PI, .13, .96); // down the back
    const mk = this.opts.markings || 'belly';
    if (mk === 'belly' || (this.laid && ['mask', 'patch'].includes(mk))) {
      const { y, h, w } = this.clothTummy(), edge = rounded(0, y, (a) => [w * Math.cos(a), y + h * Math.sin(a)]);
      piping.push(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => { const [phi, at] = edge(i / 60, 1); return on(at, phi, .006); }), true), 120, .0085, 8, true));
      stitches.over(on, edge, 32 * .078, { out: .032, into: .034, lift: .005 });
    }
    // a patch of checked cloth low on one side, as if it had been mended with love
    const y0 = .30 * H, phi0 = .99, half = .118, tilt = .16;
    const place = (x, y, off, out = new V()) => {
      const px = x * Math.cos(tilt) - y * Math.sin(tilt), py = x * Math.sin(tilt) + y * Math.cos(tilt);
      return this.surface(y0 + py, phi0 + px / this.radiusAt(y0 + py), off, out);
    };
    const round = (a) => { // a square with soft corners
      const cs = Math.cos(a), sn = Math.sin(a), k = half / (Math.abs(cs) ** 5 + Math.abs(sn) ** 5) ** .2;
      return [k * cs, k * sn];
    };
    const patch = sweep((u, v, out) => {
      const [x, y] = round(u * Math.PI * 2);
      return place(x * (1 - v), y * (1 - v), .002 + .013 * Math.min(1, v * 7) ** .6, out);
    }, 64, 16, true);
    const uv = patch.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const [x, y] = round(uv.getX(i) * Math.PI * 2), k = 1 - uv.getY(i);
      uv.setXY(i, x * k / half * .5 + .5, y * k / half * .5 + .5);
    }
    const accent = companionAccent(base), print = checked(accent);
    print.userData.owned = true;
    const patchMesh = new THREE.Mesh(patch, new THREE.MeshStandardMaterial({ map: print, bumpMap: wovenCloth().part, bumpScale: .12, roughness: .95, side: THREE.DoubleSide }));
    patchMesh.receiveShadow = true;
    this.stitching.add(patchMesh);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2, [x, y] = round(a), middle = place(x, y, 0).clone();
      bright.add(place(x * 1.14, y * 1.14, .004).clone(), place(x * .83, y * .83, .014).clone(), place(x, y, 1).clone().sub(middle), .0125);
    }
    const dark = joined(piping), rope = new THREE.Mesh(dark, new THREE.MeshStandardMaterial({ color: deeper(base, .78), roughness: .9 }));
    rope.receiveShadow = true;
    this.stitching.add(rope, this.yarn(stitches.done(), this.threadColor()), this.yarn(bright.done(), new THREE.Color('#fff6e6')));
    if (this.kind) return;
    // the little label sewn into the seam at its side
    const t = .185, phi = -clothSeamAngle(t), out = this.normalAt(t * H, phi).clone().setY(.05).normalize();
    const tag = new THREE.Mesh(label(this.surface(t * H, phi, 0).clone(), out, new V(0, 1, 0)), new THREE.MeshStandardMaterial({ map: labelPrint(), roughness: .85, side: THREE.DoubleSide, bumpMap: wovenCloth().part, bumpScale: .05 }));
    tag.castShadow = tag.receiveShadow = true;
    this.stitching.add(tag);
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
    // pink pads on the palms and under the feet; a cloth doll has yarn stitched between its fingers and toes
    const sewn = this.opts.material === 'sewn', padCol = this.base.clone().lerp(new THREE.Color('#ffb6b0'), sewn ? .58 : .68), yarnCol = this.base.clone().offsetHSL(0, .05, 0).multiplyScalar(.36);
    const knit = MITTENS.has(this.opts.material);
    const over = (own) => { // the points carry their colour as a multiple of the material's
      const part = (c) => new THREE.Color(c.r / Math.max(.02, own.r), c.g / Math.max(.02, own.g), c.b / Math.max(.02, own.b));
      return { pads: part(padCol), thread: sewn ? part(yarnCol) : null, mesh: this.opts.material === 'fur' ? .7 : 1, knit };
    };
    const armMat = withFeel(withRim(this.limbMat.clone(), sewn ? .53 : 1.05, 0.3), this.limbMat.userData.feel); // the same lit edge as the body, so the arms belong to it
    armMat.vertexColors = true;
    this.arms = [-1, 1].map((side) => {
      const pv = new THREE.Group();
      // ensure the arm clears any wider lower curve (e.g. peanut/pear) so it's always visible in idle
      const shoulderR = Math.max(this.radiusAt(sy), this.radiusAt(Math.max(0.1 * H, sy - 0.18)) * 0.94);
      // a scarf adds a layer at the shoulders: the arms sit just outside it
      const scarf = this.opts.neck === 'scarf' ? .045 : 0;
      const sleeveClearance = cut === 'varsity' ? .140 : outerwear ? .174 : cut === 'knit' ? .067 : cut === 'camp' ? .058 : 0;
      pv.position.set(side * (shoulderR - .05 + scarf + sleeveClearance), sy + (outerwear ? .036 : 0), this.shape.armZ || .06);
      const m = new THREE.Mesh(handGeo(side, over(this.limbMat.color)), armMat);
      m.position.set(side * 0.065, -0.14, 0.03);
      m.rotation.set(-0.14, 0, side * 0.38, 'XZY'); // hugs the body a little, as in the concept; y turns the hand round the arm
      m.castShadow = true;
      pv.add(m);
      this.limbs.add(pv);
      return { pv, side, hand: m };
    });
    // feet: plump paws with three round toes that peek out in front of the body, a touch lighter than the fur
    // spots and stripes (dark or light) and two-tone colour the feet too, like socks
    const socks = !!this.markDark;
    const footMat = withFeel(withRim(socks ? this.accentMat.clone() : this.limbMat.clone(), 1.2, 0.5), this.limbMat.userData.feel);
    footMat.vertexColors = true;
    footMat.color = socks ? this.markCol.clone() : this.opts.material === 'wood' ? bareWood(this.base) : (this.flavour ?? this.base).clone().offsetHSL(0, 0.06, -0.045);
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
      const m = new THREE.Mesh(footGeo(side, over(footMat.color)), footMat);
      // set a little apart and forward, so they still show from the side and not only from the front
      m.position.set(side * 0.37 * R, FOOT_UP, 0.33 * R);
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
      // a thick rubber sole with a ribbed edge, and a lighter welt over it
      sole(bottom, 1.02, .008, .030, .008);
      add(sweep((u, v, out) => {
        const a = u * Math.PI * 2, t = v * Math.PI * 2;
        out.copy(solePoint(a, 1.075 + .035 * Math.cos(t) * (1 + .22 * Math.max(0, Math.cos(t)) * Math.cos(a * 34)), .050 + .017 * Math.sin(t)));
      }, 220, 12, true), new THREE.MeshPhysicalMaterial({ color: new THREE.Color(upper).lerp(new THREE.Color('#fff4e4'), .72), roughness: .45, clearcoat: .4 }));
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
      const thread = new THREE.MeshStandardMaterial({ color: '#e6c8a4', roughness: .92 });
      form(suede, [.154, .096, .202], [0, .122, .042]);
      form(suede, [.132, .106, .130], [0, .156, -.042]);
      form(lining, [.106, .028, .094], [0, .232, -.036]);
      // a deep collar of soft curly wool round the ankle
      const collar = (a, t, out) => {
        const r = .128 + .044 * Math.cos(t);
        return out.set(r * Math.sin(a), .212 + .046 * Math.sin(t) + .010 * Math.cos(a), -.018 + .94 * r * Math.cos(a));
      };
      add(fluffRoll(collar, sweep((u, v, out) => collar(u * Math.PI * 2, v * Math.PI * 2, out), 48, 14, true), 420, .026, .0165), woolOf(this, withRim, '#fbf0dc'));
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

      // everything on the upper follows it exactly: the rubber toe cap, the strip up the heel and the round patch at the ankle
      const on = onForm(upperPoint), white = rubber.clone();
      white.vertexColors = true;
      add(piece(on, (u, t) => {
        const a = u * Math.PI * 2;
        return [t * .19 * Math.cos(a), Math.max(0, .27 + t * .36 * Math.sin(a))];
      }, { around: 56, thick: .008, edge: 'clay', dark: .8 }), white);
      add(piece(on, (u, t) => [.5 + t * .034, .04 + .90 * u], { around: 20, thick: .006, round: false, dark: .8 }), Object.assign(heelTab.clone(), { vertexColors: true }));
      const thread = new THREE.MeshStandardMaterial({ color: '#f3e9d6', roughness: .9 });
      for (const e of [-1, 1]) stitch(thread, Array.from({ length: 12 }, (_, i) => on(.10 + .80 * i / 11, .5 + e * .050, .003)), .0026, .017);
      for (const e of [-1, 1]) stitch(thread, Array.from({ length: 14 }, (_, i) => { const t = i / 13; return on(.10 + .70 * t, e * (.205 - .075 * t * t), .003); }), .0026, .017);
      const patchAt = side * .285, scale = formScale(upperPoint, patchAt, .50), round = (r, off, shape, thick, material) => add(piece((v, u, high, out) => on(v, u, high + off, out), rounded(patchAt, .50, (a) => {
        const [x, y] = shape ? shape(a) : [Math.sin(a), Math.cos(a)];
        return [patchAt + side * x * r / scale[0], .50 + y * r / scale[1]];
      }), { around: 40, thick, edge: 'felt', dark: .86 }), material);
      round(.037, .001, null, .005, white);
      round(.026, .005, (a) => sign('star', a), .005, Object.assign(heelTab.clone(), { vertexColors: true, color: upper.clone() }));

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
      this.ankle(form, -.055);
    } else if (style === 'rain') {
      // one piece of shiny rubber: a round toe, an instep, and a wide shaft with a rolled edge
      const rubber = withRim(new THREE.MeshPhysicalMaterial({ color: upper, roughness: .26, clearcoat: .8, clearcoatRoughness: .16 }), .35);
      const light = withRim(new THREE.MeshPhysicalMaterial({ color: upper.clone().lerp(new THREE.Color('#fff4e4'), .72), roughness: .34, clearcoat: .55, clearcoatRoughness: .2 }), .3);
      const shaft = (a, y, out) => {
        const r = .118 + .10 * Math.max(0, y - .20);
        return out.set(r * Math.sin(a), y, -.058 + r * 1.04 * Math.cos(a));
      };
      const top = new THREE.Vector3(), end = .318; // the edge is up in the body while standing, and shows when a foot is lifted
      const boot = (u, v, out) => {
        const a = u * Math.PI * 2, front = Math.max(0, Math.cos(a)), base = solePoint(a, 1.01, .052);
        if (v > .74) return shaft(a, THREE.MathUtils.lerp(.196 + .010 * front, end, (v - .74) / .26), out);
        const t = v / .74, e = 1 - t, p = e ** 3, q = 3 * t * e * e, w = 3 * t * t * e, r = t ** 3;
        shaft(a, .196 + .010 * front, top);
        // a full, round toe; behind, the heel goes straight up; the instep runs into the shaft without a crease
        const k = 1.12 + .20 * front, cx = base.x * k, cz = .034 + (base.z - .034) * k, cy = .118 + .078 * front, near = 1 + .30 * front;
        return out.set(base.x * p + cx * q + top.x * near * w + top.x * r, base.y * p + cy * q + (top.y - .022) * w + top.y * r, base.z * p + cz * q + (-.058 + (top.z + .058) * near) * w + top.z * r);
      };
      add(sweep((u, v, out) => boot(1 - u, v, out), 72, 40, true), rubber);
      add(sweep((u, v, out) => {
        const a = u * Math.PI * 2, t = -v * Math.PI * 2;
        shaft(a, end + .019 * Math.sin(t), out);
        out.x += .011 * Math.cos(t) * Math.sin(a);
        return out.setZ(out.z + .011 * Math.cos(t) * Math.cos(a));
      }, 64, 14, true), light);
      // two loops to pull them on, a line round the instep, and drops of rain on the outside
      for (const s of [-1, 1]) {
        const loop = add(torusGeo(.026, .0085, 9, 24).scale(1, 1.25, 1), light);
        loop.rotation.y = Math.PI / 2;
        loop.position.set(s * .138, .329, -.056);
      }
      add(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 40 }, (_, i) => boot(i / 40, .16, new THREE.Vector3())), true), 90, .0052, 7, true), light);
      // round dots all over, two rows that stand between each other
      const on = onForm(boot), print = Object.assign(light.clone(), { vertexColors: true }), bits = [];
      for (const [v, count, r, turn] of [[.300, 9, .0205, 0], [.505, 8, .0185, .5]]) for (let i = 0; i < count; i++) {
        const u = (i + turn) / count, scale = formScale(boot, u, v);
        bits.push(piece(on, rounded(u, v, (a) => [u + r * Math.sin(a) / scale[0], v + r * Math.cos(a) / scale[1]]), { around: 28, thick: .0045, edge: 'clay', dark: .88 }));
      }
      add(joined(bits), print);
      const lining = add(new THREE.CircleGeometry(.118, 28).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: upper.clone().multiplyScalar(.42), roughness: .9 }));
      lining.position.set(0, .300, -.058);
      this.ankle(form, -.055);
    } else {
      const straps = withRim(this.clothMaterial(null, upper, { roughness: .81, bumpScale: .21, sheen: .27 }), .27);
      const edge = this.clothMaterial(null, upper.clone().multiplyScalar(.68), { roughness: .94, bumpScale: .13 });
      const cork = this.clothMaterial(null, '#bb8a63', { bumpMap: textileMap('fleece'), bumpScale: .25, roughness: .97, sheen: .17 });
      const bed = this.clothMaterial(null, '#dbb18b', { roughness: .92, bumpScale: .19 });
      const thread = new THREE.MeshStandardMaterial({ color: '#ebc6a7', roughness: .94 });
      const brass = new THREE.MeshStandardMaterial({ color: '#e0b774', metalness: .43, roughness: .34 });
      sole(cork, .95, .068, .013);
      form(bed, [.158, .024, .211], [0, .092, .039]);
      const foot = this.bareSkin();
      foot.color.copy(this.base);
      foot.vertexColors = true;
      const bare = add(footGeo(side, { knit: MITTENS.has(this.opts.material) }), foot);
      bare.scale.set(.86, .57, .90);
      bare.position.set(0, .104 + FOOT_UP * .57, .026);
      this.ankle(form, -.03);
      for (const z of [.004, .106]) {
        const arch = z > .1 ? .100 : .122;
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
    const cloth = withRim(this.clothMaterial(null, upper, { bumpMap: style === 'slippers' ? this.tex.fuzz : textileMap('fleece'), roughness: .95, sheen: .55, bumpScale: .16 }), .5);
    const fleece = withRim(this.clothMaterial(null, style === 'slippers' ? '#f0dfc4' : '#fff6ee', { bumpMap: textileMap('fleece'), bumpScale: .5, roughness: .97, sheen: .5 }), .38);
    // where the foot goes in: low behind, rising over the instep
    const mouth = (a, grow = 0) => new THREE.Vector3((.094 + grow) * Math.sin(a), .124 + .034 * Math.cos(a), -.052 + (.108 + grow) * Math.cos(a));
    const top = new THREE.Vector3();
    const skin = (u, v, out) => {
      const a = u * Math.PI * 2;
      const base = solePoint(a, 1.0, .026);
      top.copy(mouth(a));
      const front = Math.max(0, Math.cos(a));
      const cx = base.x * 1.05, cz = .034 + (base.z - .034) * 1.05, cy = top.y + .012 + .052 * front;
      const p = (1 - v) ** 2, q = 2 * v * (1 - v), r = v * v;
      return out.set(base.x * p + cx * q + top.x * r, base.y * p + cy * q + top.y * r, base.z * p + cz * q + top.z * r);
    };
    add(sweep(skin, 72, 22, true), cloth);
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
      // a moccasin: a rolled seam goes round over the toe, with big stitches across it
      const on = onForm(skin), over = (t, off, side = 0) => on(.44 + .36 * Math.abs(t) ** 2.2 + side, t * .235, off), seams = [];
      const roll = this.clothMaterial(null, upper.clone().multiplyScalar(.86), { roughness: .95 });
      add(tubeGeo(new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => over(i / 20 - 1, .003))), 90, .0078, 9), roll);
      for (let i = 0; i < 17; i++) {
        const t = (i / 16 - .5) * 1.86;
        seams.push(tubeGeo(new THREE.CatmullRomCurve3([over(t, .001, -.032), over(t, .0125, 0), over(t, .001, .032)]), 8, .0036, 6));
      }
      add(joined(seams), new THREE.MeshStandardMaterial({ color: '#fff0d8', roughness: .95 }));
      return;
    }
    // a little bunny on each toe
    const pink = this.clothMaterial(null, upper.clone().lerp(new THREE.Color('#ff8fa3'), .5), { roughness: .9 });
    const ink = new THREE.MeshPhysicalMaterial({ color: '#2b1921', roughness: .25, clearcoat: .8 });
    for (const s of [-1, 1]) {
      // long ears that flop to the sides, so the body never cuts them
      const ear = form(cloth, [.030, .074, .017], [s * .086, .186, .128]);
      ear.rotation.set(-.30, s * .30, -s * 1.02);
      const inner = form(pink, [.017, .054, .011], [s * .0885, .1905, .1355]);
      inner.rotation.copy(ear.rotation);
      form(ink, [.0125, .015, .009], [s * .044, .143, .2285]);
    }
    form(pink, [.013, .009, .010], [0, .124, .2495]);
  }
  /** The skin of the arms and feet for one more part, which may take a colour of its own */
  bareSkin(rim = 1, floor = .4) {
    return withFeel(withRim(this.limbMat.clone(), rim, floor), this.limbMat.userData.feel);
  }
  /** The leg between a shoe and the body, so a shoe is worn and never floats. */
  ankle(form, z = -.05) {
    const fur = this.bareSkin();
    fur.color.copy(deeper(this.base, .38)); // it stands in the shade of the body
    form(fur, [.080, .175, .084], [0, .200, z - .015]);
  }

  buildEars() {
    this.clearGroup(this.earGroup);
    const { H } = this.shape;
    // the inner ear is only a little pinker and lighter than the fur, matte, so it reads soft rather than striped
    const clay = ['clay', 'gummy', 'wood'].includes(this.opts.material), pink = this.opts.material === 'wood' ? bareWood(this.base) : this.flavour ? this.flavour.clone().lerp(new THREE.Color('#fff4e4'), .30) : this.base.clone().lerp(new THREE.Color('#ffb3a6'), 0.55);
    const innerMat = clay ? Object.assign(this.bareSkin(.8, .2), { color: pink }) : new THREE.MeshPhysicalMaterial({ color: pink, roughness: 0.85, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd2c2') });
    const sewn = this.opts.material === 'sewn', knit = this.opts.material === 'crochet', cloth = sewn || knit;
    if (cloth) withFeel(withRim(Object.assign(innerMat, { bumpMap: this.earMat.bumpMap, bumpScale: sewn ? .12 : .009, roughness: .97, sheen: .20 }), .5), sewn ? 'weave' : 'knit');
    innerMat.userData.flatTint = '#f8cfc2'; // the flat line-art style keeps a pink inner ear
    // the pink melts into the fur at its edges, like a brushed-on tint
    if (!cloth && !clay) Object.assign(innerMat, { transparent: true, depthWrite: false, map: softEdge(true) });
    /** Rows of stitches from the root of an ear to its tip, as big as those of the body */
    const worked = (geometry) => {
      if (knit) for (let i = 0, { position: at, uv } = geometry.attributes; i < at.count; i++) uv.setXY(i, (at.getX(i) / STITCH[0] / FINE + .5) / KNIT_PART[0], at.getY(i) / STITCH[1] / FINE / KNIT_PART[1]);
      return geometry;
    };
    const blend = (geometry) => {
      if (knit) return worked(geometry);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox, at = geometry.attributes.position, uv = geometry.attributes.uv;
      // on cloth the threads are as thick as those of the body
      for (let i = 0; i < at.count; i++) sewn ? uv.setXY(i, at.getX(i) / 1.8, at.getY(i) / 1.2) : uv.setXY(i, (at.getX(i) - min.x) / (max.x - min.x), (at.getY(i) - min.y) / (max.y - min.y));
      return geometry;
    };
    /** Stitches round the pink cloth in an ear */
    const hem = (outer, inn) => {
      const at = inn.geometry.attributes.position, far = new Float32Array(48), { min, max } = inn.geometry.boundingBox, cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, tau = Math.PI * 2;
      const index = inn.geometry.index, corners = index ? index.count : at.count, corner = (i) => (index ? index.getX(i) : i);
      for (let i = 0; i < corners; i++) {
        const a = corner(i), b = corner(i % 3 === 2 ? i - 2 : i + 1), n = Math.ceil(Math.hypot(at.getX(a) - at.getX(b), at.getY(a) - at.getY(b)) / .012) || 1;
        for (let q = 0; q < n; q++) {
          const x = THREE.MathUtils.lerp(at.getX(a), at.getX(b), q / n) - cx, y = THREE.MathUtils.lerp(at.getY(a), at.getY(b), q / n) - cy, k = Math.round((Math.atan2(y, x) / tau + 1) * 48) % 48;
          far[k] = Math.max(far[k], Math.hypot(x, y));
        }
      }
      // where the front of the ear is
      const ear = [outer, inn].map((m) => { const one = new THREE.Mesh(m.geometry); one.position.copy(m.position); one.scale.copy(m.scale); one.updateMatrixWorld(); return one; }), ray = new THREE.Raycaster(), dir = new THREE.Vector3(0, 0, -1), up = new THREE.Vector3(0, 0, 1);
      const point = (a, k) => {
        const i = ((a / tau) * 48 + 48) % 48, j = Math.floor(i), r = THREE.MathUtils.lerp(far[j % 48], far[(j + 1) % 48], i - j) * k, p = new THREE.Vector3(inn.position.x + (cx + Math.cos(a) * r) * inn.scale.x, inn.position.y + cy + Math.sin(a) * r, 1);
        ray.set(p, dir);
        const [hit] = ray.intersectObjects(ear);
        return hit ? hit.point.clone() : null;
      };
      const thread = new Thread(.0100);
      let long = 0;
      for (let a = 0; a < 48; a++) long += Math.hypot(far[(a + 1) % 48] - far[a], far[a] * tau / 48);
      // as many stitches along the long sides as along the short ones
      for (let a = 0, gone = 0, next = 0; a < 48; a++) {
        gone += Math.hypot(far[(a + 1) % 48] - far[a], far[a] * tau / 48);
        if (gone < next) continue;
        next += long / Math.round(long / .082);
        const from = point(a / 48 * tau, 1.10), to = point(a / 48 * tau, .84);
        if (from && to && Math.abs(from.z - to.z) < .05) thread.add(from, to, up, .012);
      }
      const g = thread.done();
      return g && this.yarn(g, this.threadColor());
    };
    /** A round ear, hollow in front: its size, how thick it is and how deep the hollow is */
    const dish = (r, depth, cup) => {
      const g = sphereGeo(r, 40, 26), gp = g.attributes.position;
      for (let i = 0; i < gp.count; i++) {
        const d = Math.min(1, Math.hypot(gp.getX(i), gp.getY(i)) / r), z = gp.getZ(i) * depth;
        gp.setZ(i, z > 0 ? z - cup * (1 - d * d) ** 1.4 : z);
      }
      g.computeVertexNormals();
      return g;
    };
    const type = this.opts.ears;
    this.ears = [];
    if (type === 'none') return;
    for (const side of [-1, 1]) {
      const pv = new THREE.Group();
      let baseZ = 0;
      if (type === 'bear') {
        // plump and round, with a soft hollow in front
        const y = 0.87 * H;
        pv.position.set(side * this.radiusAt(y) * 0.86, y, 0.02);
        const outer = new THREE.Mesh(worked(dish(0.19, 0.58, 0.075)), this.earMat);
        outer.position.y = 0.1;
        const inn = new THREE.Mesh(blend(dish(0.152, 0.60, 0.058)), innerMat);
        inn.position.set(0, 0.1, 0.012);
        outer.castShadow = true;
        pv.add(outer, inn);
        baseZ = -side * 0.28;
      } else if (type === 'mouse') {
        // big round dishes, thin and a little cupped
        const y = 0.86 * H;
        pv.position.set(side * this.radiusAt(y) * 0.84, y, 0.0);
        const outer = new THREE.Mesh(worked(dish(0.27, 0.34, 0.045)), this.earMat);
        const inn = new THREE.Mesh(blend(dish(0.225, 0.40, 0.045)), innerMat);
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
        const outer = new THREE.Mesh(worked(catEarGeo(0.145, 0.29)), this.earMat);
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
        const outer = new THREE.Mesh(worked(capsuleGeo(0.12, 0.42, 10, 18)), this.earMat);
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
            const x = gp.getX(i), z = gp.getZ(i) * depth, hollow = .034 * Math.exp(-((x / (r * .52)) ** 2)) * THREE.MathUtils.smoothstep(t, .1, .35) * (1 - THREE.MathUtils.smoothstep(t, .8, .97));
            gp.setXYZ(i, x * w, gp.getY(i), z > 0 ? z - hollow * Math.min(1, z / (r * depth * .5)) : z);
          }
          g.computeVertexNormals();
          return g;
        };
        const outer = new THREE.Mesh(worked(leaf(0.145, 0.44, 0.52)), this.earMat);
        outer.position.y = 0.34;
        const inn = new THREE.Mesh(blend(leaf(0.122, 0.40, 0.34)), innerMat);
        inn.position.set(0, 0.34, 0.042);
        outer.castShadow = true;
        pv.add(outer, inn);
        pv.rotation.x = -0.08;
        baseZ = -side * 0.33;
      }
      if (sewn && type !== 'antenna' && this.detail !== 'tiny' && !this.kind) {
        const yarn = hem(...pv.children);
        if (yarn) pv.add(yarn);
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
    return new THREE.Mesh(fluffBall(r, 320), woolOf(this, withRim, color));
  }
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
  /** The colour of a hat or neck piece nobody picked one for: it suits the body */
  suitingColor() {
    return companionAccent(this.base);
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
    const fabric = extra.bumpMap || this.tex.felt;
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
    const tee = !tailored && !knit;
    // a tee is low under the face and climbs over the shoulders to the back of the neck
    const rise = tee ? .15 : 0;
    const yTop = this.faceY - (tailored ? .12 : knit ? .265 : .34 - rise);
    const yBot = outerwear ? H * (rain ? .132 : .151) : Math.max((knit && !elf ? .145 : .12) * H, knit ? .14 : .17);
    const span = yTop - yBot;
    if (span < 0.2) return;
    const vee = Math.min(camp ? 0.14 : 0.1, span * (camp ? 0.27 : 0.16));
    const neckAt = (phi) => rise * Math.max(0, .5 + .5 * Math.cos(phi)) ** .8 + (jersey ? vee * Math.max(0, 1.03 - Math.hypot(phi, .04) / .55) : .06 * Math.max(0, Math.cos(phi)) ** 2);
    // the widest the body gets under the shirt: the hem hangs from there instead of hugging the tummy
    const belly = tee ? Math.max(...Array.from({ length: 24 }, (_, i) => this.radiusAt(yBot + (span - rise) * i / 23))) : 0;
    const teePoint = (y, phi, out, extra = 0) => {
      const t = THREE.MathUtils.clamp((y - yBot) / (span - rise), 0, 1), low = 1 - THREE.MathUtils.smoothstep(t, .05, .75);
      const body = this.radiusAt(y) + .020, hang = belly * (.88 + .10 * t) + .012 - body;
      const folds = low * (.0075 * Math.cos(phi * 6 + 1.1 * Math.sin(phi) + 1.6 * t) + .004 * Math.cos(phi * 11 - 2.4 * t));
      // under each arm the cloth gathers a little
      const gather = .007 * Math.sin(t * 15 + 2.5 * Math.cos(phi)) * Math.abs(Math.sin(phi)) ** 10 * Math.sin(Math.PI * t);
      const w = body + (t < .8 ? (hang + Math.hypot(hang, .05)) / 2 * (1 - THREE.MathUtils.smoothstep(t, .55, .8)) : 0) + folds + gather + extra;
      return out.set(Math.sin(phi) * w, y, Math.cos(phi) * w);
    };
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
        teePoint(yBot + (span - neckAt(phi > Math.PI ? phi - tau : phi)) * v, phi, out);
      }
    }, 144, 48);
    if (tee) {
      // the print and the stripes are measured from the ground, so they stay level under a dipping neck
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) - yBot) / span);
    }

    // the cloth: colour, hem, piping and the print, on a canvas
    const W = 2048, Hc = 1024;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hc;
    const x = cv.getContext('2d');
    const yc = yBot + (span - rise) * 0.6; // middle of the chest
    const rc = this.radiusAt(yc) + (knit ? .034 : .018);
    const sx = W / (Math.PI * 2 * rc), sy = Hc / span;
    const py = (y) => (1 - (y - yBot) / span) * Hc; // body height → canvas row
    const armY = (this.shape.arm || 0.45) * H;
    // fit a print into the room between the collar and the hem, so on a short or round body it
    // shrinks and keeps its spacing instead of running into the neckline
    const fitOnce = (layers, cx, collar) => {
      const box = printBox(layers), scene = !!layers?.length && layers.every((l) => String(l.value).startsWith('art:')); // a picture may fill the cloth from the neck to the hem
      const top = yTop - collar - (scene ? -.012 : .025), bottom = yBot + (scene ? .052 : .065);
      if (!box) return { k: 1, at: { cx, cy: py(yc), sx, sy, cloth: color, from: item.color } };
      const room = Math.max(0.08, top - bottom);
      const wide = rc * (scene ? 1.9 : 1.25); // what you see of the chest from the front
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
    if (!knit) tex.wrapS = THREE.RepeatWrapping;
    if (tailored) tex.offset.x = .25;
    const printed = [];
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
      } else if (!jersey) {
        // melange: a few lighter and darker threads, so the cotton is not one flat colour
        let seed = 4127;
        const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        const shade = new THREE.Color(color).offsetHSL(0, 0, -.12).getStyle();
        x.globalAlpha = .09;
        for (let i = 0; i < 9000; i++) {
          x.fillStyle = i % 2 ? '#ffffff' : shade;
          x.fillRect(random() * W, random() * Hc, 2, 6 + random() * 12);
        }
        x.globalAlpha = 1;
      }
      if (!tee) {
        // a soft rib at the hem
        x.fillStyle = new THREE.Color(color).offsetHSL(0, 0, -0.05).getStyle();
        x.fillRect(0, Hc - 0.05 * sy, W, 0.05 * sy);
      }
      if (jersey) {
        // a panel in the team's second colour down each side, with a thin line next to it
        x.fillStyle = trim;
        for (const cx of [W * 0.5, 0, W]) for (const [at, wide] of [[0, .10], [-.085, .016], [.085, .016]]) x.fillRect(cx + (at - wide / 2) * sx, 0, wide * sx, Hc);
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
        elf ? span * .39 : varsity ? .080 : jersey ? rise + vee + .035 : rise + .06 + (tee ? .025 : .03));
      // stripes are the cloth's own pattern: drawn at full size, under the print, placed from where
      // the print ended up (a sash under the word stays under it on a short body too)
      const stripes = (item.print || []).filter((l) => l.type === 'stripe');
      if (stripes.length) paintPrint(x, stripes, { cx: W * 0.25, cy: frontLayers.length ? front.at.cy : py(yc), sx, sy, cloth: color, from: item.color });
      paintPrint(x, front.layers, front.at, () => {
        paint();
        tex.needsUpdate = true;
      });
      const back = fit(backLayers, W * 0.75, elf ? span * .39 : tee ? .035 : .05);
      paintPrint(x, back.layers, back.at);
      printed.splice(0, 2, front, back);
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
    const weave = { bumpMap: textileMap(camp ? 'linen' : 'fleece'), roughness: .89, bumpScale: camp ? .59 : .14, sheen: .54 };
    const material = rain ? shell : weave;
    const teeCloth = jersey ? { bumpMap: textileMap('mesh'), bumpScale: .55, roughness: .62, sheen: .5 } : { bumpMap: textileMap('cotton'), bumpScale: .42, roughness: .92, sheen: .6 };
    const mat = this.clothMaterial(tex, color, tailored ? material : knit ? knitDetail : teeCloth);
    if (item.glow) this.glowPrint(geo, printed);
    if (elf || tee) withRim(mat, .30);
    const shirt = new THREE.Mesh(geo, mat);
    shirt.receiveShadow = true;
    this.acc.add(shirt);
    if (item.more) {
      const flat = (phi) => Math.atan2(Math.sin(phi), Math.cos(phi)), neck = knit ? (phi) => yTop - .189 * Math.max(0, Math.cos(phi)) ** 2.1 : (phi) => yTop - neckAt(flat(phi));
      dressMore(this, KIT, item, color, {
        low: yBot, top: neck,
        on: knit ? (y, phi, off, out) => sweaterPoint(phi / tau + .25, (y - yBot) / (neck(phi) - yBot), out, off) : (y, phi, off, out) => teePoint(y, flat(phi), out, off),
      });
    }

    if (tailored) {
      this.buildTailoredDetails({ camp, varsity, rain, color, trim, cutPoint, cutAngle, edge, material });
      return;
    }
    if (knit) {
      this.buildSweaterDetails(color, knitDetail, sweaterPoint, elf ? trim : undefined);
      return;
    }

    this.buildTeeDetails({ jersey, color, trim: jersey || item.trim ? trim : null, mat, teePoint, neckAt, yTop, yBot, span });
  }
  /** A second, very thin layer over the shirt, with the parts of its print that shine in the dark */
  glowPrint(geo, printed) {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 512;
    const x = cv.getContext('2d');
    x.scale(.5, .5);
    for (const { layers, at } of printed) paintPrint(x, layers, { ...at, glow: true });
    const map = ownedCanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const layer = new THREE.Mesh(geo.clone(), m);
    layer.userData.noShadow = true;
    layer.renderOrder = 2;
    this.acc.add(layer);
    this.glows.push({ m, k: 1, day: 0, beat: 1 });
  }
  /** What makes a tee a tee: a ribbed collar, a turned hem with two rows of stitches, and short sleeves that move with the arms */
  buildTeeDetails({ jersey, color, trim, mat, teePoint, neckAt, yTop, yBot, span }) {
    const tau = Math.PI * 2;
    const main = new THREE.Color(color), dark = inkFor(color) === '#fff8ee';
    const rib = withRim(this.clothMaterial(null, trim || main.clone().offsetHSL(0, 0, dark ? .045 : -.035), { bumpScale: .12, roughness: .9 }), .3);
    const thread = this.clothMaterial(null, trim && !jersey ? trim : main.clone().lerp(new THREE.Color(dark ? '#fff3df' : '#7a5b50'), dark ? .55 : .30), { bumpScale: 0 });
    const add = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = true;
      this.acc.add(m);
    };
    // a flat, soft-edged band that follows the cloth: `at` gives its height, `tall` and `thick` are half sizes
    const band = (at, tall, thick, ribs, around = 240) => sweep((u, v, out) => {
      const phi = u * tau - Math.PI, a = -v * tau, c = Math.cos(a), s = Math.sin(a);
      const flat = Math.sign(s) * Math.abs(s) ** .75;
      return teePoint(at(phi) + tall * flat, phi, out, thick * (c > 0 ? Math.sqrt(c) * (1 + (ribs ? .10 * Math.cos(phi * ribs) : 0)) : c) + .004);
    }, around, 14, true);
    // a scarf or bandana covers the neckline: the collar would poke through the knit
    if (!['scarf', 'bandana'].includes(this.opts.neck)) add(band((phi) => yTop - neckAt(phi) + .008, .031, .0155, jersey ? 0 : 130, jersey ? 240 : 520), rib);
    add(band(() => yBot + .012, .024, .012, 0, 144), jersey ? rib : mat.map ? withRim(this.clothMaterial(null, main, { bumpMap: mat.bumpMap, bumpScale: .3, roughness: .92 }), .3) : mat);

    const seams = [];
    for (const y of jersey ? [.050] : [.046, .060]) seams.push(stitches((u, out) => teePoint(yBot + y, u * tau, out, .003), 116, .0042));
    if (jersey) seams.push(stitches((u, out) => teePoint(yTop - neckAt((u % 1) * tau - Math.PI) - .036, (u % 1) * tau - Math.PI, out, .003), 116, .0042));
    add(mergeGeometries(seams), thread);
    for (const g of seams) g.dispose();

    for (const arm of this.arms || []) {
      const limb = arm.pv.children[0];
      if (!limb) continue;
      const shoulder = arm.pv.position.y + limb.position.y;
      // a full, loose sleeve: wide at the opening, round over the shoulder, where it goes into the body
      const sleevePoint = (a, v, out, extra = 0) => {
        const close = Math.max(0, (v - .45) / .55);
        const r = (.106 + .024 * Math.sin(Math.PI * Math.min(1, .12 + v * .95))) * Math.sqrt(Math.max(0, 1 - close ** 2.2)) + .003 * Math.sin(a * 3 + 1 + v * 3) * Math.sin(Math.PI * v) + extra;
        return out.set(r * Math.sin(a) - arm.side * .070 * Math.max(0, v) ** 1.4, -.030 + .270 * v, r * .92 * Math.cos(a));
      };
      const geometry = sweep((u, v, out) => sleevePoint(u * tau, v, out), 40, 20, true), uv = geometry.attributes.uv, p = geometry.attributes.position;
      // cut from the shirt's own cloth, away from its print, so stripes run on over the sleeve
      const plain = (arm.side > 0 ? .5 : 1) + (jersey ? .11 : 0);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, plain + .075 * Math.cos(uv.getX(i) * tau), THREE.MathUtils.clamp((shoulder + p.getY(i) - yBot) / span, .08, .98));
      const sleeve = new THREE.Mesh(geometry, mat);
      const cuff = new THREE.Mesh(sweep((u, v, out) => {
        const b = -v * tau, s = Math.sin(b);
        return sleevePoint(u * tau, .055 + .085 * Math.sign(s) * Math.abs(s) ** .75, out, .004 + .012 * Math.cos(b));
      }, 48, 12, true), jersey || trim ? rib : withRim(this.clothMaterial(null, main, { bumpMap: mat.bumpMap, bumpScale: .3, roughness: .92 }), .3));
      sleeve.castShadow = cuff.castShadow = true;
      limb.add(sleeve, cuff);
      limb.add(new THREE.Mesh(stitches((u, out) => sleevePoint(u * tau, .20, out, .002), 26, .0042), thread));
    }
  }
  paintElfYoke(ctx, width, height, color, trim) {
    // trees and snowflakes between two borders, and a row of little hearts: 16 stitches that repeat round the body
    const rows = [
      'c.c.c.c.c.c.c.c.', '.c.c.c.c.c.c.c.c', '................', '...*........c...', '...t......c.c.c.', '..ttt......ccc..', '...t......ccrcc.', '..ttt......ccc..',
      '.ttttt....c.c.c.', '...r........c...', '................', 'r.r.r.r.r.r.r.r.', 'rrr.rrr.rrr.rrr.', '.r...r...r...r..', '................', '.c.c.c.c.c.c.c.c', 'c.c.c.c.c.c.c.c.',
    ];
    const yarns = { '*': trim, t: new THREE.Color(color).lerp(new THREE.Color('#c3e3a2'), .72).getStyle(), c: '#fff4e0', r: '#e8574b' };
    const across = 11, wide = width / across / 16, tall = height * .0185;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = tall * .62;
    rows.forEach((row, j) => {
      for (let i = 0; i < 16 * across; i++) {
        const kind = row[i % 16], x = (i + .5) * wide, y = height * .085 + j * tall;
        if (kind === '.') continue;
        // each colour follows the V of the knitted stitch
        ctx.strokeStyle = yarns[kind];
        ctx.beginPath();
        ctx.moveTo(x - wide * .36, y);
        ctx.lineTo(x, y + tall * .58);
        ctx.lineTo(x + wide * .36, y);
        ctx.stroke();
      }
    });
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
      if (collar) out.y += (elfTrim ? .113 : .133) * v - .016 * (1 - v); // it overlaps the knit, so no body shows between them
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
    // one smooth pane that swells a little in the middle
    const lens = sweep((u, v, out) => {
      const p = outline[Math.round(u * 64) % 64];
      return out.copy(moveToFace({ x: p.x * v, y: p.y * v }, .122 + .026 * (1 - v ** 2.2)));
    }, 64, 12, true);
    const glass = new THREE.MeshPhysicalMaterial({ color: '#9ee9f0', transparent: true, opacity: .10, depthWrite: false, roughness: .14, clearcoat: .85, side: THREE.DoubleSide });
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
      : new THREE.MeshPhysicalMaterial({ color: tint, roughness: .34, clearcoat: .8, clearcoatRoughness: .16 });
    const pad = this.clothMaterial(null, '#f3e6d2', { bumpScale: .16, roughness: .6, sheen: .3 });
    const metal = new THREE.MeshPhysicalMaterial({ color: '#cfd6e2', metalness: .7, roughness: .28 }), glow = new THREE.MeshStandardMaterial({ color: '#c9f3ff', emissive: '#58cdf0', emissiveIntensity: .75, roughness: .4 });
    metal.userData.rim = glow.userData.rim = true;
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
    if (!earmuffs) {
      // it rests on a soft cushion, and slides on two bars of metal
      const soft = points.slice(13, 36).map((p) => p.clone().addScaledVector(this.normalAt(Math.min(p.y, H * .999), Math.atan2(p.x, p.z)), -.016));
      this.acc.add(new THREE.Mesh(sweep((u, v, out) => {
        const i = u * (soft.length - 1), k = Math.floor(i), p = out.copy(soft[k]).lerp(soft[Math.min(k + 1, soft.length - 1)], i - k), a = v * Math.PI * 2, end = Math.min(1, Math.min(u, 1 - u) / .06) ** .5;
        const n = p.clone().sub(new THREE.Vector3(0, H * .5, p.z)).normalize();
        return p.addScaledVector(n, Math.cos(a) * .026 * end).setZ(p.z + Math.sin(a) * .050 * end);
      }, 48, 14), pad));
      for (const part of [points.slice(1, 9), points.slice(-9, -1)]) this.acc.add(new THREE.Mesh(sweep((u, v, out) => {
        const i = u * (part.length - 1), k = Math.floor(i), p = out.copy(part[k]).lerp(part[Math.min(k + 1, part.length - 1)], i - k), a = v * Math.PI * 2, n = p.clone().sub(new THREE.Vector3(0, H * .5, p.z)).normalize();
        return p.addScaledVector(n, Math.cos(a) * .0385).setZ(p.z + Math.sin(a) * .0385);
      }, 16, 14), metal));
    }
    const fluff = earmuffs ? woolOf(this, withRim, tint.clone().lerp(new THREE.Color('#fff0e2'), .62)) : null;
    for (const side of [-1, 1]) {
      const phi = side * Math.acos(THREE.MathUtils.clamp(cupZ / this.radiusAt(y), 0, 1));
      const cup = new THREE.Group();
      this.surface(y, phi, earmuffs ? .023 : .035, cup.position);
      this.orientOn(cup, y, phi - side * (earmuffs ? .20 : .10), -side * .06);
      if (earmuffs) {
        // a big fluffy cushion of wool, with a small round button where the band holds it
        const wool = new THREE.Mesh(fluffBall(.205, 520, .62), fluff);
        wool.position.z = .046;
        const button = new THREE.Mesh(sphereGeo(1, 24, 16).scale(.056, .056, .030).translate(0, 0, .166), outer);
        cup.add(wool, button);
      } else {
        // a leather cushion with a seam, a shell with round edges, and a ring of light round a small star
        const lathe = (points, material) => { const m = new THREE.Mesh(latheGeo(points.map(([x, y]) => new THREE.Vector2(x, y)), 48).rotateX(Math.PI / 2).scale(1, 1.10, 1), material); cup.add(m); return m; };
        lathe([[.020, .030], [.085, .034], [.128, .046], [.158, .030], [.166, .002], [.158, -.028], [.128, -.050]].reverse(), pad);
        lathe([[.150, .036], [.153, .050], [.153, .086], [.149, .102], [.139, .114], [.124, .120], [.108, .119], [.104, .114], [.080, .117], [.001, .121]], outer);
        cup.add(new THREE.Mesh(torusGeo(.1535, .0052, 8, 48).scale(1, 1.10, 1).translate(0, 0, .046), metal), new THREE.Mesh(torusGeo(.106, .0060, 8, 48).scale(1, 1.10, 1).translate(0, 0, .1165), glow));
        cup.add(new THREE.Mesh(pillow(starShape(.050), .010, 50).translate(0, 0, .117), glow));
      }
      this.acc.add(cup);
    }
  }

  buildAccessories() {
    this.clearGroup(this.acc);
    this.clearGroup(this.loose);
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
      // a thick roll of soft wool
      const roll = (a, t, out) => {
        const r = radius + .054 * Math.cos(t);
        return out.set(r * Math.sin(a), y + .068 * Math.sin(t) + .012 * Math.sin(a), .015 + r * Math.cos(a));
      };
      const trim = new THREE.Mesh(fluffRoll(roll, sweep((u, v, out) => roll(u * Math.PI * 2, v * Math.PI * 2, out), 72, 18), 860, .034, .0205), woolOf(this, withRim, '#fbf1e2'));
      const pom = this.pompom(.118, '#fbf1e2');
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
    } else if (head === 'earmuffs' || head === 'headphones') {
      this.buildHeadset(head === 'earmuffs');
    }

    // what is worn round the neck lies over the shirt, not in it
    const layer = { knit: .045, camp: .045, varsity: .06, rain: .06, dungarees: .034 }[resolveWear(this.opts.shirt)?.cut] ?? (resolveWear(this.opts.shirt) ? .024 : 0);
    const bulk = { knit: .075, camp: .08, varsity: .125, rain: .155 }[resolveWear(this.opts.shirt)?.cut] ?? (layer && .085); // the shirt's thickness lower down, on the back and sides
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
    } else if (neck === 'bowtie') {
      const tint = this.pickedColor('neckColor', '#2f3650');
      const b = buildBow(KIT, tint);
      const y = this.faceY - 0.43;
      strap(y, .05, .042, .004, this.clothMaterial(null, tint.clone().offsetHSL(0, 0, -.03), { bumpMap: textileMap('twill'), bumpScale: .2 }));
      this.surface(y, 0, 0.042 + layer, b.position);
      this.orientOn(b, y, 0);
      b.scale.setScalar(1.05);
      this.acc.add(b);
    } else if (neck === 'medal') {
      // a gold medal with a star on enamel, hanging from a ribbon that falls to a V on the chest
      const ribbonCol = this.pickedColor('neckColor', companionAccent(this.base)), pale = ribbonCol.clone().lerp(new THREE.Color('#fff6e6'), .82);
      const gold = withRim(new THREE.MeshPhysicalMaterial({ color: '#f2b941', roughness: 0.27, metalness: 0.4, clearcoat: 0.6 }), .35);
      const satin = withRim(this.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .55, sheen: .6, bumpMap: textileMap('twill'), bumpScale: .12 }), .3);
      const y0 = this.faceY - 0.36, yd = Math.max(y0 - .17, Math.min(y0 - .05, .285 * H)), open = .80; // not too low on a short body, or the medal hangs under it
      // half the ribbon: from the middle of the chest over the shoulder to the back
      const lineAt = (t, out) => {
        const phi = -.045 + t * (Math.PI + .045), d = 1 - phi / open, f = Math.min(1, (d + Math.sqrt(d * d + .05)) / 2); // it bends softly over the side
        return out.set(phi, y0 + .05 * THREE.MathUtils.smoothstep(phi, open * .6, Math.PI) - (y0 - yd) * f ** 1.15, 0);
      };
      const p = new THREE.Vector3(), q = new THREE.Vector3();
      const half = (side) => sweep((u, v, out) => {
        lineAt(u, p);
        lineAt(Math.min(1, u + .004), q).sub(p);
        const re = this.radiusAt(p.y), len = Math.hypot(q.x * re, q.y) || 1, w = (v - .5) * .092 * -side;
        return this.surface(p.y + (w * q.x * re) / len, side * (p.x - (w * q.y) / len / re), .012 + layer + .008 * Math.sin(Math.PI * v) ** .4 + (side > 0 ? .004 : 0), out);
      }, 90, 12, false, (u, v) => (Math.abs(v - .5) > .24 && Math.abs(v - .5) < .40 ? pale : ribbonCol));
      this.acc.add(new THREE.Mesh(joined([half(1), half(-1)]), satin));
      const low = yd - .165, hinge = new THREE.Object3D(), R = .142;
      this.surface(low, 0, 0.040 + bulk * .6, hinge.position);
      this.orientOn(hinge, low, 0);
      hinge.rotateX(.10);
      hinge.translateY(R + .046);
      const disc = this.hang('bob', hinge.position, hinge.quaternion), put = (geometry, material) => {
        const m = new THREE.Mesh(geometry, material);
        disc.add(m);
        return m;
      };
      // the coin has a scalloped edge and a raised rim; the star lies on enamel in the ribbon's colour
      const edge = (a) => R * (1 + .028 * Math.cos(a * 20));
      const ribs = joined([
        pillow(edge, .020, 160, .35), pillow(edge, .020, 160, .35).rotateY(Math.PI),
        torusGeo(R * .80, .0125, 12, 56).translate(0, 0, .021),
        pillow(starShape(R * .66), .030, 90, .85).translate(0, 0, .022),
        torusGeo(.026, .0085, 10, 24).translate(0, R + .018, .004), capsuleGeo(.013, .062, 5, 10).rotateZ(Math.PI / 2).translate(0, R + .046, .006),
      ]);
      put(ribs.translate(0, -R - .046, 0), gold);
      put(new THREE.CircleGeometry(R * .80, 48).translate(0, -R - .046, .0225), withRim(new THREE.MeshPhysicalMaterial({ color: ribbonCol.clone().offsetHSL(0, .06, .03), roughness: .2, clearcoat: .9, clearcoatRoughness: .1 }), .2));
    } else if (neck === 'pearls') {
      // a string of beads round the neck, dipping in front
      const y0 = this.faceY - 0.37;
      const pearl = new THREE.MeshPhysicalMaterial({ color: this.pickedColor('neckColor', '#f7f0e4'), roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.1, sheen: 0.7, sheenRoughness: .35, sheenColor: '#ffd6ea', vertexColors: true });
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
          const bead = sphereGeo(r, 18, 12), up = bead.attributes.normal, shine = new Float32Array(up.count * 3);
          // the lustre of a pearl: cream above, a breath of rose at the side and of blue below
          for (let i = 0; i < up.count; i++) {
            const k = up.getY(i), side = 1 - Math.abs(k);
            shine.set([1 - .13 * Math.max(0, -k), .97 - .10 * side - .12 * Math.max(0, -k), .95 + .05 * side], i * 3);
          }
          bead.setAttribute('color', new THREE.BufferAttribute(shine, 3));
          beads.push(bead.translate(p.x, p.y, p.z));
          phi += (side * r * 1.99) / this.radiusAt(p.y);
        }
      }
      const string = mergeGeometries(beads);
      for (const b of beads) b.dispose();
      this.acc.add(new THREE.Mesh(string, pearl));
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
      const main = new THREE.Color(frameColor || '#6a3fa6'), hue = {};
      main.getHSL(hue);
      // velvet that is a little lighter over the brows, gold cord along every edge
      const shade = new Float32Array(vertex.count * 3), tone = new THREE.Color();
      const flat = new TessellateModifier(0.055, 6).modify(new THREE.ShapeGeometry(mask, 30)).attributes.position;
      for (let i = 0; i < vertex.count; i++) {
        const k = THREE.MathUtils.smoothstep(flat.getY(i), -.2, .26);
        tone.copy(main).offsetHSL(-.02 * k, 0, 0).multiplyScalar(.86 + .36 * k).toArray(shade, i * 3);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      const fabric = withRim(this.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .72, sheen: 1, sheenRoughness: .35, sheenColor: main.clone().lerp(new THREE.Color('#ffffff'), .45), bumpScale: .2 }), .4);
      const piping = withRim(new THREE.MeshPhysicalMaterial({ color: '#efbd55', roughness: .3, metalness: .35, clearcoat: .5 }), .3);
      const edges = [mask, ...mask.holes].map((path, i) => new THREE.CatmullRomCurve3(path.getPoints(i ? 24 : 11).slice(0, -1).map((p) =>
        this.surface(this.faceY + p.y, p.x / radius, .035)), true));
      this.faceAcc.add(new THREE.Mesh(geometry, fabric));
      const trims = edges.map((edge, i) => tubeGeo(edge, i ? 72 : 130, i ? .0095 : .0115, 9, true));
      // little curls and dots of gold on the velvet
      const on = (x, y, off = .036) => this.surface(this.faceY + y, x / radius, off);
      for (const side of [-1, 1]) {
        const curl = Array.from({ length: 16 }, (_, i) => {
          const t = i / 15, a = 1.1 + t * 5.2, r = .046 * (1 - t * .72);
          return on(side * (.452 + r * Math.cos(a)), .150 + r * Math.sin(a));
        });
        trims.push(tubeGeo(new THREE.CatmullRomCurve3(curl), 40, .0055, 7));
        for (const [x, y, r] of [[.33, .192, .0085], [.255, .195, .0070], [.185, .186, .0055], [.43, -.055, .0070], [.405, -.115, .0055]]) {
          const p = on(side * x, y);
          trims.push(sphereGeo(r, 10, 7).translate(p.x, p.y, p.z));
        }
      }
      this.faceAcc.add(new THREE.Mesh(joined(trims), piping));
      const holder = new THREE.Object3D(), seat = (x, y, off) => {
        this.surface(this.faceY + y, x / radius, off, holder.position);
        this.orientOn(holder, this.faceY + y, x / radius);
        holder.updateMatrix();
        return holder.matrix.clone();
      };
      const [gems, settings] = stones([{ at: seat(0, .055, .040), w: .026, h: .038, color: '#ff5f93' }, { at: seat(-.505, .225, .042), w: .017, h: .017, color: '#5fd0e8' }, { at: seat(.505, .225, .046), w: .025, h: .025, color: '#5fd0e8' }]);
      this.faceAcc.add(new THREE.Mesh(gems, new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: .1, clearcoat: 1, clearcoatRoughness: .05 })), new THREE.Mesh(settings, piping));
      // three soft feathers rise from one corner
      const plume = [[.10, .40, .062, main.clone().offsetHSL(.02, .02, .12)], [.34, .34, .056, new THREE.Color('#ffd27a')], [.60, .27, .048, main.clone().offsetHSL(.12, .05, .16)]].map(([turn, long, wide, color], k) => {
        const line = new THREE.CatmullRomCurve3([[0, 0, .012], [.10, .34, .040], [.26, .72, .030], [.52, 1, -.030]].map(([x, y, z]) => new THREE.Vector3(x * long * .8, y * long, z + k * .010)));
        return feather(line, wide, color).rotateZ(-turn);
      });
      seat(.500, .225, .030);
      this.faceAcc.add(new THREE.Mesh(joined(plume).applyMatrix4(holder.matrix), withRim(this.clothMaterial(null, '#ffffff', { vertexColors: true, roughness: .8, sheen: .8, sheenRoughness: .4, sheenColor: '#ffffff', bumpScale: .05 }), .45)));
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
  /** dome: how high its outline, its ring and its middle stand, for a patch that is a little cushion */
  writePatch(patch, yc, phi0, off, dome = null) {
    const { n, local } = patch, { position, normal } = patch.mesh.geometry.attributes, [cx, cy] = local;
    for (let i = 0; i <= 2 * n; i++) {
      const j = i <= n ? i : i - n, k = i <= n ? 1 : PATCH_RING;
      const dx = local[j * 2] - cx, dy = local[j * 2 + 1] - cy, y = yc + cy + dy * k, phi = phi0 + (cx + dx * k) / this.radiusAt(y), r = this.reach(y, phi) + off + (dome ? dome[i ? i <= n ? 0 : 1 : 2] : 0);
      position.setXYZ(i, r * Math.sin(phi), y, r * Math.cos(phi));
      this.normalAt(y, phi, FACE);
      if (dome && i) {
        // it leans outwards, most at its edge
        const lean = (i <= n ? 1.1 : .32) / Math.hypot(dx, dy);
        FACE.set(FACE.x + Math.cos(phi) * dx * lean, FACE.y + dy * lean, FACE.z - Math.sin(phi) * dx * lean).normalize();
      }
      normal.setXYZ(i, FACE.x, FACE.y, FACE.z);
    }
    position.needsUpdate = normal.needsUpdate = true;
  }

  /** Apply current params to the rig (called every frame after the animator updated this.p). */
  /** A hanging hand looks to the body; the higher the arm, the more its palm turns to whoever is in front, thumb towards the head. */
  /**
   * A place for something that hangs from the clothes and swings there: a 'cape' behind the back, a 'bob' on the
   * chest, a 'leaf' on the head, or something that 'float's over it. Its parts are added to the group it gives back.
   */
  hang(kind, at, turn = new THREE.Quaternion()) {
    const g = new THREE.Group();
    g.position.copy(at);
    g.quaternion.copy(turn);
    g.userData.sway = { kind, y: at.y, turn: turn.clone() };
    this.loose.add(g);
    return g;
  }
  /**
   * What is soft comes a moment after the body and swings on when it stops: ears, arms, a cape, a medal.
   * It follows from the clock and the parameters alone, so every app and every move has it. A single picture
   * (the clock stands still, or jumps) is drawn at rest.
   */
  follow(t) {
    const p = this.p, f = this.trail, { clamp } = THREE.MathUtils, dt = t - f.t;
    const now = { t, hop: p.hop / this.shape.H, tilt: p.tilt, lean: p.lean, yaw: p.yaw, squash: p.squash };
    if (!(dt > 0 && dt < .25)) {
      Object.assign(f, now, { back: 0, backV: 0, side: 0, sideV: 0, cape: 0, capeV: 0, bob: 0, bobV: 0, jelly: 0, jellyV: 0, armL: p.armL, armLV: 0, armR: p.armR, armRV: 0 });
      return;
    }
    const rate = (key, most) => clamp((now[key] - f[key]) / dt, -most, most);
    const up = clamp(rate('hop', 4) + this.drive.up, -4, 4), ahead = clamp(this.drive.ahead, 0, 6), tilt = rate('tilt', 3), yaw = rate('yaw', 4), lean = rate('lean', 3);
    Object.assign(f, now);
    const wind = Math.min(1, ahead / 3);
    const want = {
      back: -.075 * Math.max(0, up) + .03 * Math.max(0, -up) - .045 * ahead - .10 * lean,
      side: -.12 * tilt - .045 * yaw,
      cape: clamp(.10 * ahead + .16 * Math.max(0, -up) + .06 * Math.abs(yaw) + .055 * wind * Math.sin(t * 12) + .03 * wind * Math.sin(t * 19 + 1), 0, 1.1),
      bob: clamp(-.24 * tilt - .10 * yaw, -.45, .45),
      jelly: this.opts.material === 'gummy' ? clamp(.060 * up + .5 * rate('squash', .4), -.085, .085) : 0,
      armL: p.armL, armR: p.armR,
    };
    const spring = { back: [170, 11], side: [170, 9], cape: [70, 9], bob: [95, 5], jelly: [210, 6], armL: [480, 25], armR: [480, 25] };
    const n = Math.ceil(dt * 90), h = dt / n;
    for (const key in want) {
      const [pull, drag] = spring[key];
      for (let i = 0; i < n; i++) {
        f[key + 'V'] += ((want[key] - f[key]) * pull - f[key + 'V'] * drag) * h;
        f[key] += f[key + 'V'] * h;
      }
    }
  }
  /**
   * Lays a hand on a place of the body, or in front of it. phi: where round the body, 0 in front; y: the height in
   * body heights, or 'mouth' or 'cheek'; up: a little higher, or lower; off: how far from the body; k: how much of
   * the way, 0 to 1. The palm lies on the body, or with `meet` it looks at the other hand. The short arm slides
   * round the body as far as it needs to.
   */
  touch({ pv, side, hand }, { phi, y, up = 0, off = .04, k = 1, meet = false }, mouthY, faceYaw) {
    if (!hand) return;
    const face = y === 'mouth' || y === 'cheek', { H } = this.shape, turn = phi + (face ? faceYaw : 0);
    const high = (face ? mouthY + (y === 'cheek' ? .09 : 0) : y * H) + up, T = this.touching ??= Array.from({ length: 8 }, () => new THREE.Vector3()), [to, from, way, palm, rest, facing, across, zero] = T;
    this.surface(high, turn, off, to);
    const low = high - .13, open = turn + side * (.30 / Math.max(.3, this.radiusAt(low)));
    this.surface(low, open, -.085 + off * .5, from); // the shoulder stays inside the body, so the arm grows out of it
    way.copy(to).sub(from);
    const far = way.length();
    way.divideScalar(far);
    hand.rotation.y = 0;
    hand.updateMatrix();
    // the middle of the palm, and which way it looks, in the arm's own frame
    palm.set(side * -.045, -.115, 0).applyMatrix4(hand.matrix);
    const long = palm.length();
    palm.divideScalar(long);
    rest.set(-side, 0, 0).applyQuaternion(hand.quaternion);
    const q = (this.touchTurn ??= new THREE.Quaternion()).setFromUnitVectors(palm, way);
    rest.applyQuaternion(q);
    if (meet) facing.set(-side, .1, 0); else facing.copy(this.normalAt(high, turn, zero)).negate();
    rest.addScaledVector(way, -rest.dot(way)).normalize();
    facing.addScaledVector(way, -facing.dot(way)).normalize();
    const angle = Math.atan2(across.crossVectors(rest, facing).dot(way), rest.dot(facing));
    q.premultiply((this.touchTwist ??= new THREE.Quaternion()).setFromAxisAngle(way, angle));
    if (!pv.userData.home) pv.userData.home = pv.position.clone();
    pv.position.lerp(from, k);
    pv.quaternion.slerp(q, k);
    pv.scale.y = THREE.MathUtils.lerp(pv.scale.y, THREE.MathUtils.clamp(far / long, .8, 1.4), k);
  }
  /** Builds the thing it carries (held.ts), when it is another one than before */
  takeInHand() {
    if (this.carries === this.opts.held && this.thing?.from === this.detail) return;
    this.carries = this.opts.held;
    this.clearGroup(this.inHand);
    this.thing = this.carries && this.carries !== 'none' ? buildHeld(this, this.carries) : null;
    if (this.thing) {
      this.thing.from = this.detail;
      this.inHand.add(this.thing.group);
      // paper and jar glass have a paint of their own: the app's hook is added to it, or its light would be missing there
      this.thing.group.traverse(({ material: m }) => {
        if (!m?.isMaterial || !Object.hasOwn(m, 'onBeforeCompile') || m.onBeforeCompile === plainHook) return;
        const own = m.onBeforeCompile;
        m.onBeforeCompile = (shader) => {
          own(shader);
          HOOKS.shader?.(shader);
        };
        m.customProgramCacheKey = () => own.toString();
      });
    }
  }
  /**
   * The hand on its left side comes forward and holds the thing upright. Called at the end of pose(); an app that moves the
   * arms itself after pose() calls it once more, after that.
   */
  hold(t) {
    const it = this.thing, k = this.grasp;
    this.inHand.visible = !!it && k > .02;
    if (!this.inHand.visible) return;
    const { pv, side, hand } = this.arms[1], way = HOLDS[it.mode], { H } = this.shape, f = this.trail, stir = Math.min(1, Math.abs(this.drive.ahead) / 2);
    const home = (pv.userData.home ??= pv.position.clone()), y = home.y + way.up * H, to = (this.holdAt ??= new THREE.Vector3()).set(home.x + this.reach(y, Math.PI / 2) - this.reach(home.y, Math.PI / 2), y, home.z);
    pv.position.lerp(to, k);
    pv.quaternion.slerp((this.holdTurn ??= new THREE.Quaternion()).setFromEuler((this.holdWay ??= new THREE.Euler()).set(way.x + .05 * Math.sin(t * 1.6) + .10 * stir * Math.sin(t * 9), 0, side * way.z)), k);
    pv.scale.y = THREE.MathUtils.lerp(pv.scale.y, way.long, k);
    hand.rotation.y = THREE.MathUtils.lerp(hand.rotation.y, side * way.turn, k);
    pv.updateMatrix();
    hand.updateMatrix();
    const g = it.group;
    g.position.set(side * -.052, -.150, .012).applyMatrix4(hand.matrix).applyMatrix4(pv.matrix);
    g.scale.setScalar(k);
    if (it.mode === 'hang') g.rotation.set(-f.back * 2.2 - .10 * stir, 0, f.side * 2.4 + .035 * Math.sin(t * 1.7));
    else g.rotation.set((it.lean ?? .10) - f.back * 1.2, 0, -side * (it.out ?? .16) + f.side * 1.3);
    const dt = t - (this.holdT ?? t);
    this.holdT = t;
    it.tick?.({ t, dt: dt > 0 && dt < .25 ? dt : 0, dark: this.dark, wet: this.wet, ahead: this.drive.ahead, up: this.drive.up, trail: f });
  }
  turnHands() {
    for (const { pv, side, hand } of this.arms) {
      if (!hand) continue;
      const up = THREE.MathUtils.smoothstep(side * pv.rotation.z, .35, 1.5);
      hand.rotation.y = side * (up * 1.9 - .65);
    }
  }

  pose(t) {
    const p = this.p, trail = this.trail;
    const { H } = this.shape;
    this.follow(t);
    const breathe = 1 + 0.014 * (1 - p.sleep) * Math.sin(t * 2.1);
    const gummy = this.opts.material === 'gummy'; // it quivers after each step and each landing, and its top comes a moment after its feet
    const sq = p.squash * breathe * (gummy ? 1 + trail.jelly : 1);
    this.pivot.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    this.pivot.rotation.set(p.lean + (gummy ? trail.back * .30 : 0), 0, p.tilt + (gummy ? trail.side * .45 : 0));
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
      // the glint lies on the eyeball, so it never hangs beside the eye when one looks from the side
      const deep = .12 * s * (this.opts.material === 'sewn' ? .34 : .5), wide = .12 * s, tall = wide * 1.28 * Math.max(.15, open), gx = -.024 * s + p.gazeX * .012, gy = .05 * s * Math.min(1, open) + p.gazeY * .012;
      const gz = deep * Math.sqrt(Math.max(.1, 1 - (gx / wide) ** 2 - (gy / tall) ** 2));
      e.hl1.quaternion.setFromUnitVectors(UP, FACE.set(gx / wide ** 2, gy / tall ** 2, gz / deep ** 2).normalize());
      e.hl1.position.set(gx, gy, gz + .006);
      e.hl1.scale.set(s, s * Math.min(1, .35 + .65 * open), 1);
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
      this.placeOnFace(b.m, by, fy + b.side * (eyePhi + 0.01), this.furry ? .012 : this.laid && (this.opts.markings === 'mask' || this.opts.markings === 'patch') ? .021 : -0.002, Math.PI / 2 + b.side * (0.12 - p.browRaise * 0.12) + p.browTilt * 0.25);
    }
    // glasses were built at the face centre; the body is round, so turning them with the face keeps them fitted
    this.faceAcc.rotation.y = fy;
    this.faceAcc.position.y = fp;
    const fit = this.radiusAt(ey) / this.radiusAt(this.faceY); // the head is narrower higher up: the frame closes in with it
    this.faceAcc.scale.set(fit, 1, fit);

    // Mouth shape → patch
    const w = 0.12 * p.mouthWidth * (1 - 0.4 * p.mouthRound);
    const h = Math.max(0.009, 0.115 * p.mouthOpen + 0.05 * p.mouthRound * p.mouthOpen);
    const m = this.mouth, bend = p.smile * 0.05 * (1 - p.mouthRound);
    m.local[0] = p.mouthShift;
    m.local[1] = -h * 0.2 - bend * .35;
    // a line drawn with a soft round pen: it opens in the middle and its corners stay round
    const pen = .0095, cap = 9, along = (m.n - cap * 2) / 2;
    const line = (u, top) => {
      const x = w * Math.cos(Math.PI * u), full = Math.sin(Math.PI * u);
      return [x, bend * ((x / w) ** 2 - .35) + (top ? h * .55 : -h) * (p.mouthOpen > .04 ? full : full * .6)];
    };
    for (let i = 0; i < m.n; i++) {
      let x, y;
      const lower = i >= along + cap, k = lower ? i - along - cap : i;
      if (k < along) { // along the upper lip from right to left, then back along the lower one
        const u = k / (along - 1), e = .02, q = lower ? 1 - u : u, [x0, y0] = line(q, !lower), [x1, y1] = line(Math.min(1, q + e), !lower), [x2, y2] = line(Math.max(0, q - e), !lower);
        const l = Math.hypot(x1 - x2, y1 - y2) || 1, turn = lower ? -1 : 1;
        x = x0 + ((y1 - y2) / l) * pen * turn;
        y = y0 - ((x1 - x2) / l) * pen * turn;
      } else { // round a corner
        const side = lower ? 1 : -1, slope = Math.atan((bend * 2) / w), a = ((k - along + 1) / (cap + 1)) * Math.PI, from = lower ? -Math.PI / 2 + slope : Math.PI / 2 - slope, [x0, y0] = line(lower ? 0 : 1, true);
        x = side * w + (x0 - side * w) + Math.cos(from + a) * pen;
        y = y0 + Math.sin(from + a) * pen;
      }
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
    const pressed = !!this.presses;
    this.cheeks.forEach((ch, k) => {
      const side = k ? 1 : -1;
      for (let i = 0; i < ch.n; i++) {
        const a = (i / ch.n) * Math.PI * 2;
        // of clay it is a little ball, squashed on with a thumb
        const wide = pressed ? .074 * (1 + .10 * p.happy) * (1 + .03 * Math.sin(a * 2 + k)) : .1;
        ch.local[(i + 1) * 2] = Math.cos(a) * wide;
        ch.local[(i + 1) * 2 + 1] = Math.sin(a) * (pressed ? wide * .86 : .07);
      }
      if (!pressed) ch.mesh.material.opacity = 0.55 + p.happy * 0.4;
      this.writePatch(ch, ey - 0.17, fy + side * (0.46 / this.radiusAt(ey - 0.17)), 0.003, pressed ? CLAY_CHEEK : null);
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
        cheeks.value[i].set(FACE.x, FACE.y, FACE.z, 0.14 + p.happy * 0.18);
      });
    }

    const soft = { bunny: 1, lop: 1.25, antenna: 1.35, cat: .55, mouse: .6 }[this.opts.ears] ?? .4; // long ears swing more than small round ones
    for (const e of this.ears) {
      const droop = (e.side > 0 ? p.earDroop : 0) + p.sleep * .38;
      const lop = e.type === 'lop' ? -1 : 1;
      e.pv.rotation.x = trail.back * soft * lop - p.earPerk * 0.35 * lop + droop * 0.5 - p.earFold * (lop > 0 ? 1.25 : 0.5); // fold: both swept back, for turning over
      e.pv.rotation.z = trail.side * soft + e.pv.userData.baseZ + e.side * (droop * 0.6 - p.earPerk * 0.12 * lop) + (e.side > 0 ? p.earTwitch : -p.earTwitch * 0.4) * 0.25;
    }
    for (const g of this.loose.children) {
      const { kind, y, turn, move } = g.userData.sway;
      if (move) { // a part that knows by itself how it moves (outfits.ts)
        move(g, t, trail, this);
        continue;
      }
      if (kind === 'cape') { // it stays at the collar and leans out behind, the more the lower
        const k = Math.max(0, trail.cape + .012 * Math.sin(t * 1.3)), { x, z } = g.position;
        g.matrixAutoUpdate = false;
        g.matrix.set(1, 0, 0, x, 0, 1 - .32 * k, 0, y, 0, k, 1, z, 0, 0, 0, 1);
        g.matrixWorldNeedsUpdate = true;
        continue;
      }
      g.quaternion.copy(turn);
      if (kind === 'bob') g.rotateZ(trail.bob);
      else if (kind === 'leaf') g.rotateZ(trail.side * 1.5 + .035 * Math.sin(t * 1.6)).rotateX(trail.back);
      else {
        g.position.y = y + .02 * Math.sin(t * 1.7);
        g.rotateZ(t * .45);
      }
    }
    // Arms: the right hand comes up to the chin when thinking
    // armUp: short arms slide up the sides and stretch, so that raised hands reach out over the head
    for (const { pv, side } of this.arms) {
      const lift = Math.max(p.armUp, (side < 0 ? p.raiseL : p.raiseR) || 0);
      if (!lift && !pv.userData.home) continue;
      const home = (pv.userData.home ??= pv.position.clone()), y = THREE.MathUtils.lerp(home.y, Math.max(home.y, 0.84 * H), lift);
      const moved = side * (this.reach(y, Math.PI / 2) - this.reach(home.y, Math.PI / 2));
      pv.position.set(home.x + moved, y, home.z);
      pv.scale.y = 1 + 0.45 * lift;
    }
    this.arms[0].pv.rotation.set(0, 0, -trail.armL);
    this.arms[1].pv.rotation.set(0, 0, trail.armR);
    this.turnHands();
    // thinking, the right hand holds the chin
    this.arms.forEach((arm, i) => {
      const to = this.hands[i] ?? (i && p.chin > .01 ? { phi: .16, y: 'mouth', up: -.115, off: .035, k: p.chin } : null);
      if (to && to.k > .001) this.touch(arm, to, my, fy);
    });
    for (const { m, k, day, beat } of this.glows) {
      const now = k * (day + (1 - day) * this.dark) * (beat ? .84 + .16 * Math.sin(t * 1.9) : 1);
      if (m.isMeshBasicMaterial) m.opacity = now; else m.emissiveIntensity = now;
    }
    this.hold(t);
    this.dots.forEach((d, i) => {
      const s = p.think * (0.75 + 0.25 * Math.sin(t * 4 - i * 0.9));
      d.scale.setScalar(Math.max(0.001, s));
      d.position.set(0.82 + i * 0.2, H + 0.02 + i * 0.22 + Math.sin(t * 2 + i) * 0.03, 0.25);
    });
  }
}

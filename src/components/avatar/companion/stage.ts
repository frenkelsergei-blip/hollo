/**
 * Runs the companion inside the app: renderer, soft studio light, contact shadow, and the
 * behaviour that makes it feel alive — blinks, glances, following the pointer, a pose for each
 * of Hollo's states, and lip-sync to Hollo's real voice (see speechTap.ts).
 *
 * Pauses while the window is hidden or the avatar is scrolled out of view, and frees every GPU
 * resource on dispose.
 */
import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CompanionLook, OrbStatus } from '../../../types/hollo';
import { onWearChange } from './wardrobe';
import { Companion, RIM, withRim } from './companion';
import { buildHanukkiah } from './hanukkiahModel';
import { getSpeechAnalyser } from '../speechTap';

export interface CompanionLiveState {
  status: OrbStatus;
  audioLevel: number;
  reduced: boolean;
}

export interface CompanionHandle {
  configure(look: CompanionLook): void;
  setHanukkiah?(candles?: number): void;
  /** A happy little hop (on tap) */
  poke(): void;
  /** Optional: recolour the day contact shadow and the floor bounce to suit the page behind the stage
   *  (the website's palettes). Colours are 'r,g,b'; omit to go back to the warm defaults. */
  tint?(shadow?: string, bounce?: string): void;
  dispose(): void;
}

interface VoiceFeatures {
  vol: number;
  open: number;
  wide: number;
  round: number;
  sib: number;
}

/** Reads mouth features from the speech analyser (calibrated on Hollo's Azure voices). */
class LipReader {
  private freq: Float32Array<ArrayBuffer> = new Float32Array(0);
  private time: Float32Array<ArrayBuffer> = new Float32Array(0);
  readonly f: VoiceFeatures = { vol: 0, open: 0, wide: 0, round: 0, sib: 0 };

  read(an: AnalyserNode | null): VoiceFeatures | null {
    if (!an) return null;
    if (this.time.length !== an.fftSize) {
      this.time = new Float32Array(an.fftSize);
      this.freq = new Float32Array(an.frequencyBinCount);
    }
    an.getFloatTimeDomainData(this.time);
    let sum = 0;
    for (let i = 0; i < this.time.length; i++) sum += this.time[i] * this.time[i];
    const db = 20 * Math.log10(Math.sqrt(sum / this.time.length) + 1e-9);
    const f = this.f;
    f.vol = Math.min(1, Math.max(0, (db + 50) / 32));
    an.getFloatFrequencyData(this.freq);
    const hz = an.context.sampleRate / an.fftSize;
    const band = (a: number, b: number) => {
      let s = 0;
      let n = 0;
      for (let i = Math.floor(a / hz); i <= Math.min(this.freq.length - 1, Math.ceil(b / hz)); i++) {
        s += Math.max(-120, this.freq[i]);
        n++;
      }
      return s / Math.max(1, n);
    };
    const L = band(150, 700);
    const A = band(700, 1500);
    const E = band(1800, 3400);
    const S = band(4500, 9000);
    const c01 = (x: number) => Math.min(1, Math.max(0, x));
    const a = A - L;
    const e = E - A;
    f.open = c01((a + 22) / 16);
    f.wide = c01((e + 4) / 12);
    f.round = c01((-a - 14) / 10) * (1 - f.wide);
    f.sib = c01((S - E - 2) / 8);
    return f;
  }
}

function blobTexture(rgb?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  // a dark, tight core right under the feet that melts into a wide soft pool (the concept's stage shadow)
  const at = (a: number, warm: string) => `rgba(${rgb || warm},${a})`;
  g.addColorStop(0, at(0.8, '120,34,12'));
  g.addColorStop(0.38, at(0.6, '126,36,14'));
  g.addColorStop(0.58, at(0.26, '136,44,18'));
  g.addColorStop(0.8, at(0.07, '140,48,20'));
  g.addColorStop(1, at(0, '140,48,20'));
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


function glowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Small screen-facing props that stay readable even when the companion has no grasping hands. */
function makeStateCue(kind: 'working' | 'sleeping') {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = kind === 'working' ? 144 : 192;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.owned = true;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false,
  }));
  let lastFrame = -1;
  const drawWork = (row: number, progress: number) => {
    const step = Math.round(progress * 20);
    const frame = row * 21 + step;
    if (frame === lastFrame) return;
    lastFrame = frame;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.beginPath();
    ctx.roundRect(5, 5, 182, 134, 18);
    const glass = ctx.createLinearGradient(0, 0, 184, 144);
    glass.addColorStop(0, 'rgba(117,78,55,.88)');
    glass.addColorStop(1, 'rgba(57,36,34,.9)');
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = '#ecccad';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const y = 31 + i * 29;
      if (i === row) {
        ctx.beginPath();
        ctx.roundRect(17, y - 11, 158, 22, 8);
        ctx.fillStyle = 'rgba(255,205,132,.17)';
        ctx.fill();
      }
      ctx.fillStyle = i <= row ? '#ffdc9f' : '#d9bba6';
      ctx.beginPath();
      ctx.arc(32, y, i === row ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
      const width = 113 - 11 * i;
      ctx.fillStyle = '#aa8771';
      ctx.beginPath();
      ctx.roundRect(46, y - 2.5, width, 5, 2.5);
      ctx.fill();
      const fraction = i < row ? 1 : i === row ? step / 20 : 0;
      if (fraction > 0) {
        const filled = Math.max(5, width * fraction);
        ctx.beginPath();
        ctx.roundRect(46, y - 2.5, filled, 5, 2.5);
        ctx.fillStyle = i === row ? '#ffe3a8' : '#dfae80';
        ctx.fill();
        if (i === row) {
          ctx.beginPath();
          ctx.arc(46 + filled - 2, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.beginPath();
    ctx.roundRect(19, 117, 154, 5, 2.5);
    ctx.fillStyle = '#73534b';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(19, 117, Math.max(5, 154 * (row + step / 20) / 3), 5, 2.5);
    ctx.fillStyle = '#e8b38a';
    ctx.fill();
    texture.needsUpdate = true;
  };
  if (kind === 'sleeping') {
    ctx.font = '700 142px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#4b3548';
    ctx.strokeText('z', 96, 86);
    ctx.fillStyle = '#ffdecb';
    ctx.fillText('z', 96, 86);
    texture.needsUpdate = true;
  }
  return { sprite, drawWork };
}

function buildFanous(brass: THREE.Material, darkMetal: THREE.Material, amber: THREE.Texture) {
  const fanous = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#ce9349', metalness: .64, roughness: .31 });
  const panelMetal = new THREE.MeshStandardMaterial({ color: '#835021', metalness: .58, roughness: .38 });
  const metal = (geometry: THREE.BufferGeometry, y: number, material: THREE.Material = gold) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    fanous.add(mesh);
    return mesh;
  };
  const profile = (points: number[][], segments: number) => new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)), segments,
  );
  const bead = (radius: number, thickness: number, y: number) => {
    const ring = metal(new THREE.TorusGeometry(radius, thickness, 8, 48), y, brass);
    ring.rotation.x = Math.PI / 2;
  };
  const footRim = (width: number, y: number) => {
    metal(new THREE.CylinderGeometry(width, width, .005, 6), y, brass);
  };

  // The curved shoulder, rim and undercut foot give the lantern a distinct outline at chat size.
  metal(new THREE.TorusGeometry(.043, .0095, 12, 36), -.041);
  metal(profile([[0, -.104], [.029, -.104], [.033, -.094], [.026, -.078], [.018, -.075], [0, -.075]], 36), 0);
  metal(profile([[0, -.183], [.104, -.183], [.116, -.176], [.116, -.169],
    [.106, -.163], [.097, -.148], [.083, -.134], [.062, -.124], [.037, -.110], [.024, -.098], [0, -.098]], 48), 0);
  bead(.096, .0035, -.152);
  bead(.031, .0040, -.107);
  metal(new THREE.CylinderGeometry(.106, .108, .012, 6), -.184, darkMetal);
  footRim(.107, -.190);
  metal(profile([[0, -.374], [.108, -.374], [.119, -.370], [.119, -.363],
    [.115, -.358], [.108, -.354], [.104, -.342], [.105, -.336], [0, -.336]], 6), 0);
  footRim(.107, -.344);
  footRim(.116, -.359);

  const glass = new THREE.MeshPhysicalMaterial({
    color: '#8a4e22', emissive: '#f8ac55', emissiveMap: amber, emissiveIntensity: .78,
    roughness: .32, clearcoat: .43,
  });
  metal(new THREE.CylinderGeometry(.100, .100, .162, 6, 1, true), -.262, glass);

  // Recess the glass behind real openings so the amber light reads through the ornament.
  const grille = new THREE.Shape();
  grille.moveTo(-.052, -.078);
  grille.lineTo(.052, -.078);
  grille.lineTo(.052, .078);
  grille.lineTo(-.052, .078);
  grille.closePath();
  const flower = new THREE.Path();
  for (let i = 0; i <= 64; i++) {
    const a = i / 64 * Math.PI * 2;
    const r = .027 + .0085 * Math.cos(a * 4);
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) flower.moveTo(x, y);
    else flower.lineTo(x, y);
  }
  grille.holes.push(flower);
  const petal = (x: number, y: number, w: number, h: number, tilt: number) => {
    const hole = new THREE.Path();
    hole.absellipse(x, y, w, h, 0, Math.PI * 2, true, tilt);
    grille.holes.push(hole);
  };
  for (const side of [-1, 1]) {
    petal(side * .029, .040, .0075, .013, -side * .48);
    petal(side * .029, -.040, .0075, .013, side * .48);
  }
  petal(0, .057, .0085, .011, 0);
  petal(0, -.057, .0085, .011, 0);
  const cutBrass = new THREE.ExtrudeGeometry(grille, {
    depth: .003, bevelEnabled: true, bevelSize: .0008, bevelThickness: .001, bevelSegments: 1, curveSegments: 12,
  });
  const edge = new THREE.CylinderGeometry(.0060, .0060, .157, 9);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const post = metal(edge, -.262);
    post.position.x = Math.sin(a) * .106;
    post.position.z = Math.cos(a) * .106;
    const phi = a + Math.PI / 6;
    const panel = new THREE.Mesh(cutBrass, panelMetal);
    panel.rotation.y = phi;
    panel.position.set(Math.sin(phi) * .091, -.262, Math.cos(phi) * .091);
    fanous.add(panel);
  }
  fanous.scale.set(1.10, 1.02, 1.10);
  return fanous;
}

/**
 * Lantern mode (night): a small brass lantern hanging from the companion's hand, with a warm flame
 * light. Built once; re-attached to the hand whenever the body is rebuilt.
 */
function buildLantern() {
  const g = new THREE.Group();
  const enamel = new THREE.MeshPhysicalMaterial({ color: '#e0bd89', metalness: .17, roughness: .39, clearcoat: .51 });
  const metal = new THREE.MeshStandardMaterial({ color: '#523622', metalness: 0.75, roughness: 0.36 });
  const brass = new THREE.MeshStandardMaterial({ color: '#b98a4a', metalness: 0.85, roughness: 0.3 });
  // amber glass that glows by itself (lit glass washed out to white under tone mapping): deep at
  // the top and bottom, golden round the flame
  const glassTex = (() => {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const x = c.getContext('2d')!;
    const gr = x.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#c4480e'); gr.addColorStop(0.36, '#ffa232'); gr.addColorStop(0.55, '#ffd06a'); gr.addColorStop(0.75, '#ff9a2a'); gr.addColorStop(1, '#b23c0a');
    x.fillStyle = gr; x.fillRect(0, 0, 4, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const glass = new THREE.MeshPhysicalMaterial({ color: '#e2a85c', emissive: '#ed9635', emissiveMap: glassTex, emissiveIntensity: .47, roughness: .22, clearcoat: .75, transparent: true, opacity: .49, depthWrite: false });
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffd67b', toneMapped: false });
  // hangs from the origin (the hand): bail ring, cap, glass, posts, base
  // a full handle loop: the hand closes round its top
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.011, 10, 32), brass);
  bail.position.y = -0.04;
  const capProfile = [[0, 0.068], [0.037, 0.068], [0.050, 0.052], [0.079, 0.029], [0.097, 0.009], [0.095, 0]].map(([r, y]) => new THREE.Vector2(r, y));
  const cap = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 36), enamel);
  cap.position.y = -0.134;
  const capRim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.016, 24), brass);
  capRim.position.y = -0.138;
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0.056, -.080], [0.064, -.070], [0.072, -.040], [0.071, .045], [0.062, .078]].map(([r, y]) => new THREE.Vector2(r, y)), 36), glass);
  body.position.y = -0.225;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.083, 0.097, 0.041, 32), enamel);
  base.position.y = -0.315;
  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.091, 0.006, 12, 36), brass);
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = -0.333;
  const latch = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), metal);
  latch.position.set(0, -0.313, 0.089);
  const posts = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.17, 6), brass);
    post.position.set(Math.cos(a) * 0.072, -0.225, Math.sin(a) * 0.072);
    posts.add(post);
  }
  const flameGeo = new THREE.LatheGeometry([[0, -.031], [.012, -.022], [.019, -.005], [.015, .011], [.006, .032], [0, .047]]
    .map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.y = -.242;
  const flameCore = new THREE.Mesh(new THREE.SphereGeometry(.010, 18, 12),
    new THREE.MeshBasicMaterial({ color: '#fff2bf', toneMapped: false }));
  flameCore.scale.y = 1.82;
  flameCore.position.set(0, -.248, .013);
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(.004, .005, .027, 12), metal);
  wick.position.y = -.273;
  const burner = new THREE.Mesh(new THREE.CylinderGeometry(.036, .047, .011, 30), brass);
  burner.position.y = -.287;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,122,26,0.42)', 'rgba(255,84,14,0.16)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.55);
  halo.position.y = -0.225;
  // the flame's light: warm, short reach, so it lights the hand and floor more than the face
  const light = new THREE.PointLight('#ffb04a', 3, 3.4, 1.6);
  light.position.set(0, -0.22, 0.12);
  // the lantern lights the scene but casts no shadow of its own: a hard point-light shadow read as a black slab at night
  light.castShadow = false;
  light.shadow.mapSize.set(512, 512);
  light.shadow.radius = 6;
  light.shadow.bias = -0.002;
  for (const m of [cap, capRim, base, bail]) m.castShadow = true;
  const classic = new THREE.Group();
  classic.add(bail, cap, capRim, body, base, baseRing, latch, posts, burner, wick, flame, flameCore);
  const moon = new THREE.Group();
  const silver = new THREE.MeshStandardMaterial({ color: '#c2d0e5', metalness: 0.72, roughness: 0.27 });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.012, 12, 32), silver);
  loop.position.y = -0.044;
  const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.047, 0.028, 30), silver);
  clasp.position.y = -0.098;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.135, 48, 32),
    new THREE.MeshPhysicalMaterial({
      color: '#727eae', emissive: '#596ab1', emissiveIntensity: 0.22, roughness: 0.39,
      metalness: 0.14, clearcoat: 0.48, clearcoatRoughness: 0.35,
    }));
  orb.position.y = -0.233;
  const moonBase = new THREE.Mesh(new THREE.LatheGeometry([
    [0, -.387], [.062, -.387], [.073, -.382], [.073, -.373], [.065, -.367],
    [.049, -.359], [.039, -.348], [0, -.345],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 32),
  new THREE.MeshStandardMaterial({ color: '#7d789c', metalness: .46, roughness: .38 }));
  const rimBand = new THREE.Mesh(new THREE.TorusGeometry(0.117, 0.0038, 12, 48), silver);
  rimBand.rotation.x = Math.PI / 2;
  rimBand.position.y = -0.304;
  const crescent = new THREE.Shape();
  crescent.moveTo(0.017, 0.077);
  crescent.bezierCurveTo(-0.073, 0.08, -0.103, -0.018, -0.047, -0.063);
  crescent.bezierCurveTo(0.003, -0.103, 0.073, -0.068, 0.079, -0.015);
  crescent.bezierCurveTo(0.037, -0.038, -0.022, -0.018, -0.012, 0.032);
  crescent.quadraticCurveTo(-0.004, 0.062, 0.017, 0.077);
  const moonFace = new THREE.MeshPhysicalMaterial({ color: '#ffe5a1', emissive: '#ffc878', emissiveIntensity: 0.35, roughness: 0.28 });
  const flatRelief = new THREE.ShapeGeometry(crescent, 28);
  const relief = new TessellateModifier(0.017, 5).modify(flatRelief);
  flatRelief.dispose();
  const points = relief.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i) + 0.023;
    points.setXYZ(i, x, y, Math.sqrt(Math.max(0.003, 0.135 ** 2 - x * x - y * y)) + 0.003);
  }
  relief.computeVertexNormals();
  for (const side of [-1, 1]) {
    const core = new THREE.Mesh(relief, moonFace);
    core.position.y = -0.233;
    core.rotation.y = side < 0 ? Math.PI : 0;
    moon.add(core);
  }
  moon.add(loop, clasp, orb, moonBase, rimBand);
  const fireflies = new THREE.Group();
  const jarBail = new THREE.Mesh(new THREE.TorusGeometry(.091, .006, 12, 40, Math.PI), brass);
  jarBail.position.set(0, -.096, 0);
  const capMaterial = new THREE.MeshStandardMaterial({ color: '#ab814a', metalness: .73, roughness: .32 });
  const lid = new THREE.Mesh(new THREE.LatheGeometry([[0, .027], [.065, .027], [.082, .022], [.094, .015],
    [.102, .007], [.102, -.014], [.095, -.021], [.082, -.021]].map(([r, y]) => new THREE.Vector2(r, y)), 40), capMaterial);
  lid.position.y = -.122;
  for (const x of [-.093, .093]) {
    const eyelet = new THREE.Mesh(new THREE.TorusGeometry(.012, .004, 8, 22), brass);
    eyelet.position.set(x, -.103, 0);
    fireflies.add(eyelet);
  }
  const jarProfile = [[0, -.233], [.084, -.233], [.099, -.228], [.117, -.214], [.124, -.199], [.124, -.066],
    [.121, -.050], [.109, -.031], [.087, -.020], [.085, 0]];
  const jarGlass = new THREE.MeshPhysicalMaterial({ color: '#a7ac6b', emissive: '#5a481d', emissiveIntensity: .24,
    transparent: true, opacity: .41, depthWrite: false, roughness: .16, clearcoat: .92, clearcoatRoughness: .16 });
  jarGlass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float glassEdge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
      diffuseColor.a = mix(.14, .70, glassEdge);
      outgoingLight += vec3(.12, .087, .033) * glassEdge;
      #include <opaque_fragment>`);
  };
  const jar = new THREE.Mesh(new THREE.LatheGeometry(jarProfile.map(([r, y]) => new THREE.Vector2(r, y)), 56), jarGlass);
  jar.position.y = -.132;
  const glassEdge = new THREE.MeshPhysicalMaterial({ color: '#87935d', roughness: .25, clearcoat: .7 });
  for (const [r, y] of [[.092, -.151], [.111, -.356]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, .007, 10, 48), glassEdge);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    fireflies.add(ring);
  }
  const bottomGlass = new THREE.Mesh(new THREE.CylinderGeometry(.114, .108, .014, 44), glassEdge);
  bottomGlass.position.y = -.357;
  fireflies.add(jarBail, lid, jar, bottomGlass);
  const bugMaterial = new THREE.MeshBasicMaterial({ color: '#fff3ba', toneMapped: false });
  const bugGlow = glowTexture('rgba(255,215,107,.85)', 'rgba(255,183,49,.24)');
  const bugs = [new THREE.Vector3(-.052, -.218, .038), new THREE.Vector3(.052, -.252, .049), new THREE.Vector3(-.013, -.304, .069)]
    .map((origin) => {
      const bug = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(.012, 14, 10), bugMaterial);
      const glimmer = new THREE.Sprite(new THREE.SpriteMaterial({
        map: bugGlow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }));
      glimmer.scale.setScalar(.094);
      bug.add(core, glimmer);
      bug.position.copy(origin);
      fireflies.add(bug);
      return { bug, origin };
    });

  const paper = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.TorusGeometry(.066, .010, 12, 34), brass);
  handle.position.y = -.064;
  const paperGeometry = new THREE.SphereGeometry(1, 96, 40);
  const vertices = paperGeometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i);
    const fluting = 1 + .054 * Math.cos(Math.atan2(x, z) * 12);
    vertices.setXYZ(i, x * .129 * fluting, vertices.getY(i) * .115, z * .129 * fluting);
  }
  paperGeometry.computeVertexNormals();
  const paperMaterial = new THREE.MeshPhysicalMaterial({ color: '#b7453e', roughness: .96, sheen: .10 });
  paperMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 lanternPaperPosition;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lanternPaperPosition = position;');
    shader.fragmentShader = 'varying vec3 lanternPaperPosition;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float lanternHeat = exp(-pow((lanternPaperPosition.y + .025) / .072, 2.0));
      float lanternPleats = .78 + .22 * cos(12.0 * atan(lanternPaperPosition.x, lanternPaperPosition.z));
      totalEmissiveRadiance += mix(vec3(.22, .027, .016), vec3(.88, .27, .067), lanternHeat) * lanternPleats;
    `);
  };
  const shade = new THREE.Mesh(paperGeometry, paperMaterial);
  shade.position.y = -.242;
  paper.add(handle, shade);
  for (const [r, y] of [[.081, -.139], [.074, -.342]]) {
    const trim = new THREE.Mesh(new THREE.CylinderGeometry(r, r + .003, .027, 36), brass);
    trim.position.y = y;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r - .002, .006, 10, 42), metal);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = y - .014;
    paper.add(trim, lip);
  }

  const fanous = buildFanous(brass, metal, glassTex);
  moon.visible = fireflies.visible = paper.visible = fanous.visible = false;
  g.add(classic, moon, fireflies, paper, fanous, halo, light);
  g.traverse((n) => { n.userData.styleSkip = true; });
  return { group: g, light, flame, halo, classic, moon, fireflies, paper, fanous, bugs, bugGlow, glassTex };
}


export type CompanionStyle = 'soft' | 'hybrid' | 'flat';

/** Soft two-tone light ramp for the hybrid (cel) style: a lit side and a shaded side with a soft edge. */
function toonRamp(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255, 150, 150, 150, 255, 236, 236, 236, 255, 255, 255, 255, 255]), 4, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const FLAT_FILL = new THREE.Color('#fffaf2');
const FLAT_INK = new THREE.Color('#5b3421');

function outlineMaterial(color: THREE.Color, width: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${width.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => `outline${width}`;
  return m;
}

/**
 * Draws the companion in one of three styles (Settings → Appearance → Character style), after concept 06:
 * - soft: the soft 3D clay figure as built;
 * - hybrid: cel shading (a lit side and a shade, with the warm rim) and a thin outline in each part's
 *   own darker tone, like a coloured drawing — never a black line added onto the 3D;
 * - flat: line art, cream fill with a brown ink line round every part; eyes, lenses and the inner ear keep
 *   their colour.
 * Every part is restyled, so hats, glasses and other accessories follow automatically.
 * Outlines are inverted hulls: the mesh drawn again, back faces only, pushed out along its normals.
 */
function makeStyler() {
  const ramp = toonRamp();
  const outlines: THREE.Mesh[] = [];
  const made: THREE.Material[] = [];
  const inks = new Map<string, THREE.MeshBasicMaterial>();
  const ink = (color: THREE.Color, width: number) => {
    const key = `${color.getHexString()}_${width}`;
    let m = inks.get(key);
    if (!m) { m = outlineMaterial(color, width); inks.set(key, m); }
    return m;
  };
  const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return {
    apply(root: THREE.Object3D, style: CompanionStyle) {
      for (const o of outlines.splice(0)) o.removeFromParent();
      for (const m of made.splice(0)) m.dispose();
      const meshes: THREE.Mesh[] = [];
      root.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (mesh.isMesh && !mesh.userData.styleSkip) meshes.push(mesh);
      });
      for (const mesh of meshes) {
        const ud = mesh.userData;
        if (!ud.softMat) ud.softMat = mesh.material;
        const soft = ud.softMat as THREE.MeshStandardMaterial;
        mesh.material = soft;
        if (style === 'soft' || Array.isArray(soft) || !soft.color) continue;
        // decals (eyes' irises and glints, mouth, cheeks, lenses) and see-through parts stay as they are
        const decal = soft.transparent || soft.polygonOffset || soft.type === 'MeshBasicMaterial';
        if (decal) continue;
        const dark = lum(soft.color) < 0.06 && !soft.vertexColors;
        // the part's own colour (vertex-painted parts carry it in the geometry, so sample the first vertex)
        const own = soft.color.clone();
        const vc = mesh.geometry.getAttribute('color');
        if (soft.vertexColors && vc) own.multiply(new THREE.Color(vc.getX(0), vc.getY(0), vc.getZ(0)));
        let line: THREE.Color;
        let width: number;
        if (style === 'flat') {
          const tint = soft.userData.flatTint as string | undefined;
          const fill = dark ? FLAT_INK.clone().multiplyScalar(0.7) : tint ? new THREE.Color(tint) : FLAT_FILL;
          const m = new THREE.MeshBasicMaterial({ color: fill, side: soft.side });
          made.push(m);
          mesh.material = m;
          line = FLAT_INK;
          width = 0.03;
        } else {
          if (!dark) {
            const toon = withRim(new THREE.MeshToonMaterial({ color: soft.color, map: soft.map ?? null, vertexColors: soft.vertexColors, gradientMap: ramp, side: soft.side }), 0.7);
            // the concept's painted gloss: one soft-edged highlight high on the lit side of each round part
            const rim = toon.onBeforeCompile;
            toon.onBeforeCompile = (shader, r) => {
              rim(shader, r);
              shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
                float gloss = smoothstep(0.9, 0.95, dot(normalize(normal), normalize(vec3(-0.42, 0.62, 0.66))));
                outgoingLight = mix(outgoingLight, vec3(1.0, 0.97, 0.92), gloss * 0.45);
                #include <opaque_fragment>`);
            };
            toon.customProgramCacheKey = () => 'toon_gloss_rim';
            made.push(toon);
            mesh.material = toon;
          }
          // a darker, richer shade of the part's own colour
          const hsl = { h: 0, s: 0, l: 0 };
          own.getHSL(hsl);
          line = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.9 + 0.12), Math.max(0.12, hsl.l * 0.42));
          width = 0.024;
        }
        if (dark) continue; // eyes and dark lenses are already a line of their own
        mesh.geometry.computeBoundingSphere();
        if ((mesh.geometry.boundingSphere?.radius ?? 0) < 0.03) continue;
        const outline = new THREE.Mesh(mesh.geometry, ink(line, width));
        outline.userData.styleSkip = true;
        outline.userData.outlineOf = mesh;
        outline.castShadow = false;
        mesh.add(outline);
        outlines.push(outline);
      }
    },
    /** live meshes swap geometry: keep their outlines in step */
    sync() {
      for (const o of outlines) {
        const src = o.userData.outlineOf as THREE.Mesh;
        if (o.geometry !== src.geometry) o.geometry = src.geometry;
      }
    },
    dispose() {
      ramp.dispose();
      for (const m of inks.values()) m.dispose();
      for (const m of made) m.dispose();
    },
  };
}

/** The parts of the (untyped, ported) Companion class this runtime uses. */
interface CompanionRig {
  root: THREE.Group;
  pivot: THREE.Group;
  arms: Array<{ pv: THREE.Group; side: number }>;
  shape: { H: number };
  faceY: number;
  radiusAt(y: number): number;
  p: Record<string, number>;
  opts: CompanionLook;
  configure(look: Partial<CompanionLook>): void;
  pose(t: number): void;
}

const SPEED: Record<string, number> = { yaw: 2.5, faceYaw: 3.5, facePitch: 3.5, mouthOpen: 30, mouthWidth: 22, mouthRound: 18, eyeOpen: 40, hop: 30, squash: 26, gazeX: 14, gazeY: 14 };
const damp = (cur: number, tgt: number, k: number, dt: number) => cur + (tgt - cur) * (1 - Math.exp(-k * dt));

export function mountCompanion(host: HTMLElement, look: CompanionLook, getState: () => CompanionLiveState): CompanionHandle {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    console.warn('[Hollo companion] WebGL unavailable', err);
    return { configure() {}, poke() {}, dispose() {} };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  host.innerHTML = '';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.34;

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  const key = new THREE.DirectionalLight('#fff1de', 3.2);
  key.position.set(-2.2, 5.2, 2.6); // high and frontal: the shadow pools under the feet, as in the concept
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = key.shadow.camera.bottom = -2;
  key.shadow.camera.right = key.shadow.camera.top = 2.5;
  key.shadow.radius = 14;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0006;
  const rim = new THREE.DirectionalLight('#fff0e0', 1.9);
  const rim2 = new THREE.DirectionalLight('#fff0e0', 1.6);
  rim2.position.set(3.2, 2.2, -2.6);
  rim.position.set(-3, 2.6, -3.2);
  // warm bounce from the orange floor below, so the lower body is a deeper, richer tone (concept)
  const fill = new THREE.HemisphereLight('#fff4ea', '#e7835a', 0.6);
  scene.add(key, rim, rim2, fill);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 1.0),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, toneMapped: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.set(0, 0.003, 0.17); // pooled under the feet, which stand in front of the body
  scene.add(blob);
  let blobBase = 1;
  // night: the lantern's warm light spread on the floor round the figure, so its shadow reads
  const floorGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.4),
    new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,150,60,0.34)', 'rgba(255,110,40,0.1)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.set(0.25, 0.0008, 0.25);
  floorGlow.renderOrder = -1;
  floorGlow.visible = false;
  scene.add(floorGlow);
  blob.renderOrder = 1;

  // Night (the v3 Companion's Lantern mode): a lantern in the hand, its warm pool on the floor, a
  // soft back light that keeps the silhouette off the dark background, and a real shadow.
  const lantern = buildLantern();
  lantern.group.visible = false;
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 1.48),
    new THREE.MeshBasicMaterial({ map: glowTexture('rgba(252,184,79,.60)', 'rgba(230,114,31,.16)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  const lanternLooks = {
    classic: { group: lantern.classic, color: '#ffae62', y: -.24, strength: 1.98, halo: lantern.halo.material.map, pool: pool.material.map },
    moon: {
      group: lantern.moon, color: '#a9bcff', y: -.23, strength: 1.85,
      halo: glowTexture('rgba(167,195,255,.29)', 'rgba(92,132,255,.08)'),
      pool: glowTexture('rgba(139,173,255,.53)', 'rgba(102,131,255,.13)'),
    },
    fireflies: {
      group: lantern.fireflies, color: '#f3d586', y: -.257, strength: 1.55,
      halo: glowTexture('rgba(247,218,122,.20)', 'rgba(186,155,69,.07)'),
      pool: glowTexture('rgba(244,205,111,.41)', 'rgba(161,136,70,.13)'),
    },
    paper: {
      group: lantern.paper, color: '#ff956f', y: -.242, strength: 1.85,
      halo: glowTexture('rgba(255,114,94,.31)', 'rgba(235,90,111,.10)'),
      pool: glowTexture('rgba(255,132,105,.46)', 'rgba(205,82,102,.15)'),
    },
    fanous: {
      group: lantern.fanous, color: '#ffbb62', y: -.254, strength: 2.13,
      halo: glowTexture('rgba(255,172,66,.28)', 'rgba(233,121,45,.08)'),
      pool: glowTexture('rgba(255,172,82,.46)', 'rgba(201,111,48,.12)'),
    },
  };
  type LanternStyle = keyof typeof lanternLooks;
  const lanternBase = new Map(Object.values(lanternLooks).map(({ group }) => [group, new THREE.Box3().setFromObject(group).min.y]));
  let lanternStyle: LanternStyle = 'classic';
  const styleLantern = (look: CompanionLook) => {
    const chosen = look.lantern;
    lanternStyle = chosen && Object.prototype.hasOwnProperty.call(lanternLooks, chosen) ? chosen as LanternStyle : 'classic';
    const variant = lanternLooks[lanternStyle];
    for (const style of Object.values(lanternLooks)) style.group.visible = style === variant;
    lantern.light.color.set(variant.color);
    lantern.light.position.y = variant.y;
    lantern.halo.position.y = variant.y;
    lantern.halo.material.map = variant.halo;
    pool.material.map = variant.pool;
  };
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0.55, 0.001, 0.2); // under the lantern, not the whole figure
  pool.visible = false;
  scene.add(pool);
  // the lantern's own soft shadow on the floor, thrown a little forward by the low key light
  const lanternShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.24),
    new THREE.MeshBasicMaterial({ map: blobTexture('8,3,12'), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })
  );
  lanternShadow.rotation.x = -Math.PI / 2;
  lanternShadow.visible = false;
  scene.add(lanternShadow);
  let hanukkiah: ReturnType<typeof buildHanukkiah> | undefined;
  let candleAura: THREE.CanvasTexture | undefined;
  let hanukkiahShadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
  let hanukkiahGlow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
  const lanternAt = new THREE.Vector3();
  const lanternRest = new THREE.Vector3();
  const lanternRotation = new THREE.Quaternion();
  const lanternScale = new THREE.Vector3();
  const restingScale = new THREE.Vector3(1.4, 1.4, 1.4);
  const lanternTransform = new THREE.Matrix4();
  // The chat, rail, and phone all use differently sized transparent canvases.
  // Feather the lighting at their boundaries, so only the surrounding light fades.
  const framePixels = { value: new THREE.Vector2() };
  for (const material of [floorGlow.material, pool.material, lanternShadow.material, blob.material, lantern.halo.material]) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.holloFramePixels = framePixels;
      shader.fragmentShader = 'uniform vec2 holloFramePixels;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 frameUV = gl_FragCoord.xy / holloFramePixels;
        vec2 frameEdge = min(frameUV, 1.0 - frameUV);
        diffuseColor.a *= smoothstep(0.0, 0.13, frameEdge.x) * smoothstep(0.0, 0.12, frameEdge.y);
        #include <opaque_fragment>`);
    };
  }
  const backLight = new THREE.DirectionalLight('#ffb070', 0);
  backLight.position.set(1.5, 2.4, -3);
  scene.add(backLight);
  let night = false;
  let dayBounce = '#e7835a'; // the warm floor bounce by day (the website tints it to its palette)
  const envIntensity = (isFlat: boolean, isNightMode: boolean) => (isFlat ? 0 : isNightMode ? 0.16 : 0.34);
  const applyNight = (next: boolean, force = false) => {
    if (next === night && !force) return;
    night = next;
    lantern.group.visible = pool.visible = lanternShadow.visible = floorGlow.visible = night;
    // night is lit warmly (the lantern, a low amber key and a soft fill): the companion glows, it is never a dark silhouette
    // night: a soft warm top light that shapes the body (the cap shades the brow), the lantern on one
    // side, a dim fill and a thin back rim — modelled, not a flat orange glow
    key.intensity = night ? 1.5 : 3.2;
    key.color.set(night ? '#ffd6ae' : '#fff1de');
    rim.intensity = night ? 0.9 : 1.9;
    rim.color.set(night ? '#ffc890' : '#fff0e0');
    rim2.intensity = night ? 0.25 : 1.6; // the lantern side is lit by the lantern
    rim2.color.set(night ? '#ffb070' : '#fff0e0');
    fill.intensity = night ? 0.46 : 0.6;
    fill.color.set(night ? '#d9b4a4' : '#fff4ea');
    fill.groundColor.set(night ? '#6a3218' : dayBounce); // warm bounce keeps shaded yellow amber, never olive
    backLight.intensity = night ? 0.9 : 0;
    // the contact shadow: warm brown by day, a soft near-black pool at night
    (blob.material as THREE.MeshBasicMaterial).color.set(night ? '#2a120a' : '#ffffff');
    blob.position.x = night ? -0.14 : 0;
    blobBase = night ? 1.4 : 1; // at night the figure stands in a bigger, deeper pool of shadow
    scene.environmentIntensity = envIntensity(document.documentElement.dataset.companionStyle === 'flat', night);
    // the floor takes no cast shadow: only the round contact shadow under the feet, as in the concept
    ground.material.opacity = hanukkiah?.group.visible ? 0.14 : 0;
    renderer.toneMappingExposure = night ? 1.06 : 1.02;
  };
  // Lantern mode follows the companion layout's night palette (<div class="cmp-app" data-night>)
  const shell = host.closest('.cmp-app');
  const preview = host.closest('[data-orbit], [data-preview-light]');
  const isNight = () => preview?.hasAttribute('data-preview-light')
    ? preview.getAttribute('data-preview-light') === 'night'
    : Boolean(shell?.hasAttribute('data-night'));
  // Rain, snow and storms bring a cool sky of their own: the contact shadow turns slate instead of warm
  // brown (a red shadow on a blue-grey floor looked wrong), and the floor bounce cools with it.
  const warmBlob = (blob.material as THREE.MeshBasicMaterial).map;
  let coolBlob: THREE.CanvasTexture | null = null;
  const applyWeather = () => {
    const cool = Boolean(shell?.hasAttribute('data-wx')) && !night;
    const mat = blob.material as THREE.MeshBasicMaterial;
    if (cool) coolBlob ??= blobTexture('44,52,78');
    const map = cool ? coolBlob : warmBlob;
    if (mat.map !== map) { mat.map = map; mat.needsUpdate = true; }
    if (!night) fill.groundColor.set(cool ? '#9aa8c4' : dayBounce);
  };
  const nightObserver = shell || preview ? new MutationObserver(() => {
    const wasNight = night;
    applyNight(isNight());
    applyWeather();
    if (night !== wasNight) resize(); // the weather alone never refits the camera (the figure would jump)
    if (!running) render(0);
  }) : null;
  if (shell) nightObserver?.observe(shell, { attributes: true, attributeFilter: ['data-night', 'data-wx'] });
  if (preview) nightObserver?.observe(preview, { attributes: true, attributeFilter: ['data-preview-light'] });
  const attachLantern = () => {
    const arm = buddy.arms?.[1];
    if (!arm) return;
    // held in the hand on the viewer's right, as in the concept (the hand sits ~0.3 below the shoulder pivot)
    lantern.group.matrixAutoUpdate = true;
    lantern.group.position.set(arm.side * 0.155, -0.31, 0.037);
    lantern.group.scale.setScalar(1.40);
    arm.pv.add(lantern.group);
  };

  const buddy = new Companion() as unknown as CompanionRig;
  buddy.configure(look);
  styleLantern(look);
  scene.add(buddy.root);
  attachLantern();
  applyNight(isNight(), true);
  applyWeather();

  // Character style follows <html data-companion-style> (set by applyAppearanceToDocument)
  const styler = makeStyler();
  // The owner chose the soft 3D look only (6 Dec 2026): the hybrid and line-art styles are switched off
  // (the styler stays for now, unused, in case they come back)
  const styleOf = (): CompanionStyle => 'soft';
  let style = styleOf();
  const restyle = () => {
    styler.apply(buddy.root, style);
    const flat = style === 'flat';
    // flat 2D: no soft studio shading or cast shadows on the body, just the contact shadow
    renderer.shadowMap.enabled = !flat;
    // Keep the exact same environment intensity as applyNight() so configure()/restyle() never washes out bump textures & shading
    scene.environmentIntensity = envIntensity(flat, night);
  };
  restyle();
  const styleObserver = new MutationObserver(() => {
    const next = styleOf();
    if (next === style) return;
    style = next;
    restyle();
    if (!running) render(0);
  });
  styleObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-companion-style'] });

  const chatBuddy = host.closest<HTMLElement>('.cmp-buddy');
  const nameTagHost = chatBuddy ?? host.closest<HTMLElement>('.ob-buddy');
  const tight = Boolean(chatBuddy || host.closest('.cmp-rail__buddy'));
  // the creature's bounds at rest (relative to where it stands), so framing never cuts ears, feet or the lantern
  const box = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  const measure = () => {
    const y = buddy.root.position.y;
    const ry = buddy.root.rotation.y;
    buddy.root.position.y = 0;
    buddy.root.rotation.y = 0; // turning to look at you must not move the frame
    buddy.root.updateMatrixWorld(true);
    box.makeEmpty();
    buddy.root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmpBox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      box.union(tmpBox);
    });
    if (hanukkiah?.group.visible) box.expandByObject(hanukkiah.group);
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.8, 0, -0.5), new THREE.Vector3(0.8, buddy.shape.H + 0.4, 0.5));
    buddy.root.position.y = y;
    buddy.root.rotation.y = ry;
    buddy.root.updateMatrixWorld(true);
    return box;
  };
  let lastFit = '';
  let frames = 0;
  // ---------- turn and zoom (Settings → Character: <div data-orbit>) ----------
  // drag to turn the figure round, wheel or pinch to come closer; zooming in moves towards the face
  const orbitHost = host.closest<HTMLElement>('[data-orbit]');
  type FocusZone = 'full' | 'face' | 'body' | 'feet';
  const view = { spin: 0, spinTo: 0, zoom: 1, zoomTo: 1, focusY: 0, focusYTo: 0, useFocus: false };
  const ZOOM_MAX = 2.6;
  const lookAt = new THREE.Vector3();
  const baseCam = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  const tmpLook = new THREE.Vector3();
  const zoneTargetY = (zone: FocusZone) => {
    if (zone === 'face') return buddy.faceY + 0.08;
    if (zone === 'body') return buddy.shape.H * 0.44;
    if (zone === 'feet') return 0.24;
    return baseCam.look.y;
  };
  const applyView = () => {
    const k = (view.zoom - 1) / (ZOOM_MAX - 1);
    tmpLook.copy(baseCam.look);
    const tgtY = view.useFocus ? view.focusY : buddy.faceY + 0.05;
    tmpLook.y = THREE.MathUtils.lerp(baseCam.look.y, tgtY, 0.88 * Math.sqrt(Math.max(0, k)));
    camera.position.copy(baseCam.pos).sub(baseCam.look).divideScalar(view.zoom).add(tmpLook);
    camera.lookAt(tmpLook);
  };
  const setView = (spin: number, zoom: number, focus?: FocusZone) => {
    view.spinTo = spin;
    view.zoomTo = THREE.MathUtils.clamp(zoom, 1, ZOOM_MAX);
    if (focus) {
      view.useFocus = focus !== 'full';
      view.focusYTo = zoneTargetY(focus);
    } else if (view.zoomTo <= 1.02) {
      view.useFocus = false;
      view.focusYTo = baseCam.look.y;
    }
    if (!running) {
      view.spin = view.spinTo;
      view.zoom = view.zoomTo;
      view.focusY = view.focusYTo;
      applyView();
      render(0);
    }
  };
  const drag = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const onDown = (e: PointerEvent) => {
    drag.set(e.pointerId, { x: e.clientX, y: e.clientY });
    renderer.domElement.setPointerCapture?.(e.pointerId);
    if (drag.size === 2) {
      const [a, b] = [...drag.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onMove = (e: PointerEvent) => {
    const prev = drag.get(e.pointerId);
    if (!prev) return;
    const now = { x: e.clientX, y: e.clientY };
    drag.set(e.pointerId, now);
    if (drag.size === 1) setView(view.spinTo + (now.x - prev.x) * 0.012, view.zoomTo);
    else if (drag.size === 2) {
      const [a, b] = [...drag.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) setView(view.spinTo, view.zoomTo * (d / pinch));
      pinch = d;
    }
  };
  const onUp = (e: PointerEvent) => {
    drag.delete(e.pointerId);
    pinch = 0;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    setView(view.spinTo, view.zoomTo * Math.exp(-e.deltaY * 0.0016));
  };
  const onViewEvent = (e: Event) => {
    const d = (e as CustomEvent<{ turn?: number; zoom?: number; reset?: boolean; focus?: FocusZone }>).detail || {};
    if (d.reset) setView(0, 1, 'full');
    else if (d.focus === 'full') setView(view.spinTo, 1, 'full');
    else if (d.focus) setView(view.spinTo, d.zoom || (d.focus === 'feet' ? 1.72 : 1.58), d.focus);
    else setView(view.spinTo + (d.turn || 0), view.zoomTo * (d.zoom || 1));
  };
  if (orbitHost) {
    const el = renderer.domElement;
    el.style.touchAction = 'pan-y'; // a sideways drag turns the figure; the page still scrolls up and down
    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('dblclick', () => setView(0, 1));
    orbitHost.addEventListener('hollo-view', onViewEvent);
  }
  const resize = () => {
    const w = host.clientWidth || 300;
    const h = host.clientHeight || 270;
    renderer.setSize(w, h);
    renderer.getDrawingBufferSize(framePixels.value);
    camera.aspect = w / h;
    // keep the whole creature, with its hat or ears, in frame at any box shape
    // at night the lantern hangs to the left: frame a little to that side so it isn't cut off
    // (the website keeps the body itself centred: <div data-center-body>)
    const cx = night && !host.hasAttribute('data-center-body') ? 0.32 : 0;
    if (tight || hanukkiah?.group.visible) {
      // Companion layout: frame the creature by its real bounds (ears, hat, antennae, feet, lantern),
      // with headroom for a hop and the ear sway, and room under the feet for the contact shadow.
      const b = measure();
      const top = b.max.y + 0.2;
      const bottom = Math.min(b.min.y, 0) - 0.34;
      const midX = (b.min.x + b.max.x) / 2;
      const halfW = (b.max.x - b.min.x) / 2 + (night ? 0.20 : 0.12);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max((top - bottom) / 2 / half, halfW / half / camera.aspect);
      const cy = (top + bottom) / 2;
      // a little above, looking slightly down, as in the concept: hats and the top of the head read,
      // and the floor under the feet is seen in perspective
      camera.position.set(midX, cy + (top - bottom) * 0.42, dist * 1.04);
      lookAt.set(midX, cy, 0);
    } else {
      const tall = buddy.shape.H + 0.6;
      const dist = Math.max(6.4, 6.4 * (0.95 / camera.aspect)) * (tall / 2.3);
      camera.position.set(cx, tall * 0.55, dist);
      lookAt.set(cx, tall * 0.43, 0);
    }
    baseCam.pos.copy(camera.position);
    baseCam.look.copy(lookAt);
    applyView();
    camera.updateProjectionMatrix();
    if (nameTagHost) {
      // Aim both arrowheads at the cheek in screen coordinates, clear of hats, eyes and floor props.
      camera.updateMatrixWorld();
      const y = buddy.faceY - .055;
      const cheek = buddy.radiusAt(y) + .037;
      const target = (side: number) => new THREE.Vector3(side * cheek, y + buddy.pivot.position.y, .12).project(camera);
      const canvasBounds = host.getBoundingClientRect();
      const tagBounds = nameTagHost.getBoundingClientRect();
      const screenX = (tip: THREE.Vector3) => canvasBounds.left + (tip.x + 1) * canvasBounds.width / 2;
      const right = target(1);
      const left = target(-1);
      const nameWidth = nameTagHost.querySelector('.cmp-nametag__name')?.getBoundingClientRect().width ?? 64;
      const room = Math.max(46, nameWidth + 27);
      const mirror = screenX(right) + room > document.documentElement.clientWidth - 8 && screenX(left) > room;
      const tip = mirror ? left : right;
      nameTagHost.toggleAttribute('data-label-left', mirror);
      nameTagHost.style.setProperty('--buddy-label-x', `${screenX(tip) - tagBounds.left}px`);
      nameTagHost.style.setProperty('--buddy-label-y', `${canvasBounds.top - tagBounds.top + (1 - tip.y) * canvasBounds.height / 2}px`);
    }
  };
  const ro = new ResizeObserver(() => {
    resize();
    if (!running) render(0);
  });
  ro.observe(host);
  resize();

  // ---------- behaviour ----------
  const p = buddy.p;
  const target: Record<string, number> = { ...p };
  const lips = new LipReader();
  const pointer = { x: 0, y: 0, at: -10 };
  let clock = 0;
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return; // a finger scrolling the chat isn't something to look at: it made the figure jerk about
    const r = host.getBoundingClientRect();
    if (!r.width) return;
    pointer.x = THREE.MathUtils.clamp((e.clientX - (r.left + r.width / 2)) / Math.max(r.width, 360), -1, 1);
    pointer.y = THREE.MathUtils.clamp(-(e.clientY - (r.top + r.height * 0.42)) / Math.max(r.height, 320), -1, 1);
    pointer.at = clock;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  let hopT = -1;
  let happyUntil = 0;
  let nextBlink = 1.5;
  let blinkT = -1;
  let nextSaccade = 0;
  let saccade = { x: 0, y: 0 };
  let nextTwitch = 3;
  let twitchT = -1;
  let env = 0;
  let nodT = -1;
  let nextGesture = 0;
  let gestureArm = 0;
  let gestureAmt = 0;
  let prevStatus: OrbStatus = 'idle';
  let statusAt = 0;
  let workCue: ReturnType<typeof makeStateCue> | undefined;
  let sleepCue: ReturnType<typeof makeStateCue> | undefined;
  let dreamLights: THREE.Sprite[] | undefined;

  const render = (dt: number) => {
    // Refit only in the first seconds (late-built parts); after that only a new look refits (configure).
    // A refit every second used the animated pose (arm gestures, ear sway, the lantern swinging), so the
    // camera snapped sideways now and then: that was the figure jumping left and right.
    if (tight && frames < 150 && (frames++ % 30 === 0)) {
      const k = measure();
      const key = [k.min.x, k.max.x, k.max.y].map((v) => v.toFixed(1)).join();
      if (key !== lastFit) { lastFit = key; resize(); }
    }
    const cur = getState();
    const t = clock;
    const status = cur.status === 'delegating' ? 'thinking' : cur.status;
    const calm = cur.reduced;
    const sleeping = status === 'sleeping';
    const working = status === 'working';
    if (status !== prevStatus) {
      statusAt = t;
      if (status === 'listening' && !calm) hopT = 0; // perk up when you start talking
      if (sleeping) {
        hopT = -1;
        happyUntil = 0;
      }
      prevStatus = status;
    }
    const elapsed = t - statusAt;
    const settle = calm ? 1 : THREE.MathUtils.smoothstep(elapsed, .4, 1.65);
    const yawn = calm ? 0 : Math.sin(Math.PI * THREE.MathUtils.smoothstep(elapsed, .02, 1.35));
    const sleepTime = Math.max(0, elapsed - 1.65);
    const breath = calm ? 0 : Math.sin(sleepTime * 1.43);
    const dreamTime = (sleepTime + 3.6) % 8.8;
    const dreamSmile = calm ? 0 : Math.sin(Math.PI * THREE.MathUtils.smoothstep(dreamTime, .35, 2.4));
    const earFlick = calm ? 0
      : Math.sin(Math.PI * THREE.MathUtils.smoothstep(dreamTime, .48, .72))
        + .45 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(dreamTime, .72, 1.05));
    const workTime = calm ? .75 : elapsed % 5.7;
    const workRow = Math.min(2, Math.floor(workTime / 1.45));
    const workProgress = THREE.MathUtils.smoothstep(workTime - workRow * 1.45, .10, 1.25);
    const lookUp = THREE.MathUtils.smoothstep(workTime, 4.34, 4.92) * (1 - THREE.MathUtils.smoothstep(workTime, 5.26, 5.7));
    let eyeRest = 1;

    Object.assign(target, {
      lean: 0, tilt: Math.sin(t * 0.7) * 0.02, earPerk: 0, earDroop: 0, browRaise: 0.05, browTilt: 0, eyeScale: 1, chin: 0, think: 0, sleep: 0,
      mouthShift: 0, mouthOpen: 0, mouthWidth: 1, mouthRound: 0, smile: 0.6, armL: 0, armR: 0,
    });

    if (t > nextSaccade) {
      // calm, occasional glances (big, frequent ones read as the figure twitching side to side)
      saccade = { x: (Math.random() - 0.5) * 0.5, y: (Math.random() - 0.4) * 0.35 };
      nextSaccade = t + 2.6 + Math.random() * 3.2;
    }
    const followPointer = t - pointer.at < 2.5;
    let gx = followPointer ? pointer.x : calm ? 0 : saccade.x;
    let gy = followPointer ? pointer.y : calm ? 0 : saccade.y;
    const level = Math.max(0, Math.min(1, cur.audioLevel || 0));

    if (sleeping) {
      Object.assign(target, {
        sleep: settle, lean: .045 * yawn - (.086 + .019 * breath) * settle, tilt: (.043 + .012 * breath + .014 * dreamSmile) * settle,
        browRaise: .24 * yawn - .28 * settle + .14 * dreamSmile, smile: (.56 + .35 * dreamSmile) * (1 - yawn),
        mouthWidth: .58 + .18 * yawn + .14 * dreamSmile, mouthOpen: .055 + .035 * breath * settle + .53 * yawn,
        mouthRound: .72 - .49 * dreamSmile, armL: -.15 * settle,
      });
      gx = 0;
      gy = -.18 - .64 * settle;
    } else if (working) {
      const nod = calm ? 0 : Math.sin(Math.PI * THREE.MathUtils.smoothstep(workTime - workRow * 1.45, 1.05, 1.48));
      Object.assign(target, {
        lean: .12 + .105 * nod - .12 * lookUp, tilt: -.075 - .045 * workProgress + .1 * lookUp,
        earPerk: .23 + .38 * lookUp, browRaise: .10 + .25 * (1 - workProgress) + .68 * lookUp,
        browTilt: -.48 + .45 * workProgress + .08 * lookUp,
        smile: .04 + .2 * workProgress + .65 * lookUp, mouthWidth: .60 + .36 * lookUp, mouthShift: .029 * (1 - lookUp),
      });
      gx = (.71 + .39 * workProgress) * (1 - lookUp);
      gy = THREE.MathUtils.lerp(-.52 - .18 * workRow - .18 * nod, .06, lookUp);
      eyeRest = .94 - .16 * workProgress + .24 * lookUp;
    } else if (status === 'listening') {
      Object.assign(target, { lean: 0.13 + level * 0.06, earPerk: 1, eyeScale: 1.08, browRaise: 0.5, smile: 0.35 });
      target.earTwitch = level * 0.8;
      gx *= 0.35;
      gy = gy * 0.3 + 0.05;
    } else if (status === 'thinking') {
      Object.assign(target, { tilt: -0.1, browTilt: 0.7, chin: 1, think: 1, smile: 0.1, mouthWidth: 0.5, mouthShift: 0.035, mouthOpen: 0.05, earDroop: 0.7, browRaise: 0.2 });
      gx = 0.75 + Math.sin(t * 1.3) * 0.08;
      gy = 0.85;
    } else if (status === 'speaking') {
      // real sound when we can hear it; otherwise a believable mouth from the level meter
      let f = lips.read(getSpeechAnalyser());
      if (!f || (f.vol < 0.03 && level > 0.12)) {
        f = { vol: level, open: 0.45 + 0.4 * Math.abs(Math.sin(t * 9.7)), wide: Math.sin(t * 5.3) > 0.55 ? 0.6 : 0.1, round: Math.sin(t * 3.1) > 0.7 ? 0.6 : 0, sib: 0 };
      }
      const v = f.vol;
      if (v > 0.06) {
        target.mouthOpen = Math.min(1, 1.4 * Math.pow(v, 0.9) * (0.22 + 0.78 * f.open) * (1 - 0.35 * f.wide));
        target.mouthRound = f.round;
        target.mouthWidth = 0.95 + 0.4 * f.wide - 0.15 * f.round;
        if (f.sib > 0.5) Object.assign(target, { mouthOpen: Math.min(target.mouthOpen, 0.16), mouthWidth: 1.15, mouthRound: 0 });
      }
      target.smile = 0.45;
      const onset = v - env;
      env = damp(env, v, 6, Math.max(dt, 1e-3));
      if (!calm && onset > 0.22 && nodT < 0) nodT = 0;
      if (nodT >= 0) {
        nodT += dt;
        target.lean = Math.sin(Math.min(1, nodT / 0.22) * Math.PI) * 0.07;
        target.browRaise = 0.35;
        if (nodT > 0.26) nodT = -1;
      }
      if (!calm && v > 0.1 && t > nextGesture) {
        gestureArm = night ? 0 : Math.random() < 0.5 ? 0 : 1; // at night the right hand holds the lantern
        gestureAmt = 0.5 + Math.random() * 0.5;
        nextGesture = t + 1.6 + Math.random() * 2.2;
      }
      gestureAmt = damp(gestureAmt, 0, 1.6, dt);
      if (gestureArm === 0) target.armL = gestureAmt;
      else target.armR = gestureAmt;
      gx *= 0.25;
      gy = gy * 0.2 + 0.05;
    }

    if (night) {
      // the lantern arm is held out at chest height; the other one does the talking
      target.armR = sleeping ? THREE.MathUtils.lerp(.95, .05, settle) : 0.95 + Math.sin(t * 1.1) * 0.03;
      target.chin = 0;
    }

    if (t < happyUntil) Object.assign(target, { armL: 1.2, armR: night ? 0.95 : 1.2, smile: 1 });
    target.happy = t < happyUntil ? 1 : 0;
    if (hopT >= 0) {
      hopT += dt;
      const k = hopT / 0.55;
      target.hop = k < 1 ? Math.sin(k * Math.PI) * 0.32 : 0;
      target.squash = hopT < 0.07 ? 0.84 : k < 1 ? 1.07 : hopT < 0.7 ? 0.9 : 1;
      if (hopT > 0.8) hopT = -1;
    } else {
      target.hop = 0;
      target.squash = sleeping ? 1 - (.116 - .025 * breath) * settle + .025 * yawn : 1;
    }

    if (sleeping) {
      target.eyeOpen = calm ? 0 : 1 - THREE.MathUtils.smoothstep(elapsed, .05, .88);
      blinkT = -1;
      nextBlink = t + 1;
    } else if (t > nextBlink && blinkT < 0) {
      blinkT = 0;
    }
    if (!sleeping && blinkT >= 0) {
      blinkT += dt;
      target.eyeOpen = blinkT < 0.075 ? 0 : 1;
      if (blinkT > 0.14) {
        blinkT = -1;
        nextBlink = t + (Math.random() < 0.2 ? 0.25 : 1.8 + Math.random() * 3.6);
      }
    } else if (!sleeping) target.eyeOpen = status === 'thinking' ? .85 : eyeRest;
    if (sleeping) {
      target.earTwitch = 1.1 * earFlick * settle;
    } else if (working) {
      target.earTwitch = 0;
    } else if (status !== 'listening') {
      if (!calm && t > nextTwitch && twitchT < 0) twitchT = 0;
      if (twitchT >= 0) {
        twitchT += dt;
        target.earTwitch = Math.sin(Math.min(1, twitchT / 0.25) * Math.PI);
        if (twitchT > 0.25) {
          twitchT = -1;
          nextTwitch = t + 4 + Math.random() * 6;
        }
      } else target.earTwitch = 0;
    }

    target.gazeX = gx;
    target.gazeY = gy;
    target.faceYaw = gx * (working ? .22 : .15);
    target.facePitch = gy * (working ? .085 : .045);
    target.yaw = gx * (working ? .11 : .06);

    if (dt > 0) {
      for (const k of Object.keys(target)) p[k] = damp(p[k], target[k], sleeping && k === 'eyeOpen' ? 4 : SPEED[k] || 7, dt);
      if (target.mouthOpen < p.mouthOpen) p.mouthOpen = damp(p.mouthOpen, target.mouthOpen, 40, dt);
    }

    buddy.pose(t);
    if (night) {
      const arm = buddy.arms?.[1];
      const flicker = calm ? 1 : 1 + Math.sin(t * 9) * 0.035 + Math.sin(t * 5 + 1) * 0.035;
      lantern.light.intensity = lanternLooks[lanternStyle].strength * flicker * (1 - .28 * p.sleep);
      pool.material.opacity = 1 - .28 * p.sleep;
      lantern.halo.scale.setScalar((lanternStyle === 'moon' ? 0.63 : 0.53) * flicker);
      if (lanternStyle === 'fireflies') {
        lantern.bugs.forEach(({ bug, origin }, i) => {
          bug.position.set(origin.x + (calm ? 0 : .013 * Math.sin(t * 1.5 + i * 2)),
            origin.y + (calm ? 0 : .011 * Math.sin(t * 2.1 + i)), origin.z);
          bug.scale.setScalar(calm ? 1 : .94 + .16 * Math.sin(t * 3.6 + i * 2));
        });
      }
      lantern.flame.scale.y = 1.25 * flicker;
      if (arm) {
        // Bring the grip, sleeve and prop forward together, clear of shirts and capes.
        arm.pv.rotation.x -= 0.48;
        lantern.group.matrixAutoUpdate = true;
        lantern.group.quaternion.copy(arm.pv.quaternion).invert();
      }
    }
    if (orbitHost) {
      if (dt > 0) {
        view.spin = damp(view.spin, view.spinTo, 12, dt);
        view.zoom = damp(view.zoom, view.zoomTo, 12, dt);
        view.focusY = damp(view.focusY, view.focusYTo, 12, dt);
        applyView();
      }
      buddy.root.rotation.y += view.spin;
    }
    if (night && lantern.group.parent) {
      const parent = lantern.group.parent;
      const rest = p.sleep;
      if (rest > .001) {
        // Blend from the grip to an upright floor pose based on the selected lantern's real bottom.
        lantern.group.updateWorldMatrix(true, false);
        lantern.group.matrixWorld.decompose(lanternAt, lanternRotation, lanternScale);
        const bottom = lanternBase.get(lanternLooks[lanternStyle].group) ?? 0;
        lanternRest.set(buddy.radiusAt(buddy.shape.H * .44) + .29, 0, .56);
        lanternRest.applyQuaternion(buddy.root.quaternion);
        lanternRest.y = -bottom * restingScale.y + .003;
        lanternAt.lerp(lanternRest, rest);
        lanternRotation.slerp(buddy.root.quaternion, rest);
        lanternScale.lerp(restingScale, rest);
        lanternTransform.compose(lanternAt, lanternRotation, lanternScale);
        lantern.group.matrixAutoUpdate = false;
        lantern.group.matrix.copy(parent.matrixWorld).invert().multiply(lanternTransform);
        lantern.group.matrixWorldNeedsUpdate = true;
      } else {
        lantern.group.getWorldPosition(lanternAt);
      }
      pool.position.set(lanternAt.x, 0.001, lanternAt.z);
      lanternShadow.position.set(lanternAt.x + .025 * (1 - rest), .006, lanternAt.z + .035 * (1 - rest));
      lanternShadow.scale.set(1 + .12 * rest, 1 + .08 * rest, 1);
      lanternShadow.material.opacity = .57 + .37 * rest - p.hop * .45;
    }
    if (working && !workCue) {
      workCue = makeStateCue('working');
      scene.add(workCue.sprite);
    }
    if (workCue) {
      const { sprite } = workCue;
      sprite.visible = working;
      if (working) {
        workCue.drawWork(workRow, workProgress);
        sprite.scale.set(.72, .54, 1);
        sprite.material.rotation = -.09 + .04 * lookUp;
        sprite.position.set(buddy.radiusAt(buddy.faceY) + .44, buddy.faceY - .38 + .04 * lookUp, .7);
      }
    }
    if (sleeping && !sleepCue) {
      sleepCue = makeStateCue('sleeping');
      scene.add(sleepCue.sprite);
    }
    if (sleepCue) {
      const { sprite } = sleepCue;
      const drift = (sleepTime + 6.1) % 8.8;
      sprite.visible = sleeping && (calm || (sleepTime > 0 && drift < 2.5));
      if (sprite.visible) {
        const rise = calm ? 0 : drift / 2.5;
        const size = .26 + .18 * rise;
        sprite.position.set(-buddy.radiusAt(buddy.faceY) - .03 - .21 * rise, buddy.faceY - .11 + .48 * rise, .53);
        sprite.scale.set(size, size, 1);
        sprite.material.rotation = .17;
        sprite.material.opacity = calm ? .82 : .9 * Math.sin(Math.PI * rise) ** .6;
      }
    }
    if (sleeping && !calm && !dreamLights) {
      dreamLights = [
        ['rgba(255,225,181,0.98)', 'rgba(255,186,108,0.38)'],
        ['rgba(232,211,255,0.98)', 'rgba(170,133,255,0.38)'],
        ['rgba(255,234,215,0.98)', 'rgba(239,167,198,0.38)'],
      ].map(([core, glow]) => {
        const map = glowTexture(core, glow);
        map.userData.owned = true;
        const light = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
        scene.add(light);
        return light;
      });
    }
    dreamLights?.forEach((light, i) => {
      // Staggered points drift up from the cheek during the sleepy smile.
      const rise = (dreamTime - .16 - i * .29) / 1.85;
      light.visible = sleeping && !calm && rise > 0 && rise < 1;
      if (!light.visible) return;
      const cheek = buddy.radiusAt(buddy.faceY);
      light.position.set(-cheek - .03 - rise * (.27 + i * .10), buddy.faceY - .19 + rise * (.7 + i * .08), .62);
      light.scale.setScalar((.12 + .025 * i) * (1 + rise * .4));
      light.material.opacity = .9 * Math.sin(rise * Math.PI) ** .75;
    });
    if (hanukkiah?.group.visible) hanukkiah.animate(t, calm);
    if (style !== 'soft') styler.sync();
    blob.scale.setScalar(blobBase * (1 - p.hop * 0.9));
    (blob.material as THREE.MeshBasicMaterial).opacity = 1 - p.hop * 1.4;
    // The preview can use different lighting from the chat while both share this shader.
    RIM.color.value.set(night ? '#ffb070' : '#ffcf98');
    RIM.strength.value = night ? 0.48 : 0.55;
    renderer.render(scene, camera);
  };

  // ---------- loop (paused when hidden or off screen) ----------
  let raf = 0;
  let running = false;
  let visible = !document.hidden;
  let onScreen = true;
  let last = performance.now();
  let disposed = false;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    clock += dt;
    render(dt);
  };
  const start = () => {
    if (running || disposed || !visible || !onScreen) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const sync = () => (visible && onScreen ? start() : stop());
  const onVisibility = () => {
    visible = !document.hidden;
    sync();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          const e = entries[entries.length - 1];
          onScreen = !!e && e.isIntersecting;
          sync();
        })
      : null;
  io?.observe(host);
  render(0);
  start();
  // your own shirts and caps arrive from the bridge after the first frame: redraw when they change
  const offWear = onWearChange(() => {
    buddy.configure({});
    attachLantern();
    lastFit = '';
    resize();
    if (!running) render(0);
  });

  return {
    configure(next) {
      buddy.configure(next);
      styleLantern(next);
      attachLantern();
      restyle();
      lastFit = '';
      resize(); // a new hat, ears or lantern changes the bounds
      if (!running) render(0);
    },
    setHanukkiah(candles) {
      if (!hanukkiah && candles !== undefined) {
        candleAura = glowTexture('rgba(255,199,104,.52)', 'rgba(255,130,38,.18)');
        hanukkiah = buildHanukkiah(candleAura);
        const placement = new THREE.Vector3(-1.69, 0, .36);
        hanukkiah.group.position.copy(placement);
        hanukkiah.group.rotation.y = .035;
        scene.add(hanukkiah.group);
        hanukkiahShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.08, .60),
          new THREE.MeshBasicMaterial({ map: blobTexture(), color: '#25192a', opacity: .66, transparent: true, depthWrite: false }));
        hanukkiahShadow.position.copy(placement).y = .004;
        hanukkiahShadow.rotation.x = -Math.PI / 2;
        hanukkiahGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.64, .81),
          new THREE.MeshBasicMaterial({ map: glowTexture('rgba(248,185,105,.25)', 'rgba(244,129,46,.09)'),
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        hanukkiahGlow.position.copy(placement).y = .002;
        hanukkiahGlow.rotation.x = -Math.PI / 2;
        scene.add(hanukkiahShadow, hanukkiahGlow);
      }
      if (!hanukkiah) return;
      const visible = candles !== undefined;
      hanukkiah.group.visible = visible;
      if (hanukkiahShadow) hanukkiahShadow.visible = visible;
      if (hanukkiahGlow) hanukkiahGlow.visible = visible;
      ground.material.opacity = visible ? .14 : 0;
      if (candles !== undefined) hanukkiah.setCandles(candles);
      resize();
      if (!running) render(0);
    },
    poke() {
      if (getState().status === 'sleeping' || getState().status === 'working') return;
      hopT = 0;
      happyUntil = clock + 1.4;
    },
    tint(shadow, bounce) {
      const mat = blob.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = blobTexture(shadow);
      mat.needsUpdate = true;
      dayBounce = bounce ? `rgb(${bounce})` : '#e7835a';
      if (!night) fill.groundColor.set(dayBounce);
      if (!running) render(0);
    },
    dispose() {
      disposed = true;
      offWear();
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointer);
      orbitHost?.removeEventListener('hollo-view', onViewEvent);
      io?.disconnect();
      ro.disconnect();
      nightObserver?.disconnect();
      styleObserver.disconnect();
      styler.dispose();
      for (const { pool, halo } of Object.values(lanternLooks)) {
        pool?.dispose();
        halo?.dispose();
      }
      scene.traverse((node) => {
        const n = node as THREE.Mesh;
        n.geometry?.dispose();
        const mats = Array.isArray(n.material) ? n.material : n.material ? [n.material] : [];
        for (const m of mats) {
          const mat = m as THREE.MeshStandardMaterial;
          for (const tex of [mat.map, mat.alphaMap, mat.emissiveMap]) {
            if (tex?.userData?.owned) {
              const img = tex.image as HTMLCanvasElement | undefined;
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
      lantern.bugGlow.dispose();
      lantern.glassTex.dispose();
      hanukkiahShadow?.material.map?.dispose();
      hanukkiahGlow?.material.map?.dispose();
      candleAura?.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    },
  };
}

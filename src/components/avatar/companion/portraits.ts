/**
 * Renders still portraits of each COMPANION_PRESETS character using the live 3D Companion rig,
 * cached in memory for the session so preset cards always match the current 3D models & colours.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Companion } from './companion';
import { COMPANION_PRESETS } from './looks';
import { wearVersion } from './wardrobe';

let cachedPortraits: Record<string, string> | null = null;

/**
 * The contact shadow under the feet, exactly as Hollo's on the stage (stage.ts): a dark core right under
 * the feet that melts into a soft pool. By day it is warm brown; at night the stage tints it near-black,
 * moves it a little to the side and makes it bigger, and so do the portraits below.
 */
function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(120,34,12,0.8)');
  g.addColorStop(0.38, 'rgba(126,36,14,0.6)');
  g.addColorStop(0.58, 'rgba(136,44,18,0.26)');
  g.addColorStop(0.8, 'rgba(140,48,20,0.07)');
  g.addColorStop(1, 'rgba(140,48,20,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function getPresetPortraits(): Record<string, string> {
  if (cachedPortraits) return cachedPortraits;
  const out = renderPortraits(COMPANION_PRESETS as unknown as Record<string, Record<string, string>>);
  if (Object.keys(out).length) cachedPortraits = out;
  return out;
}

/**
 * How a helper's picture is cut: `face` puts the character in the middle of a square (round faces),
 * `stand` puts its shadow at the bottom edge, so it stands on whatever is under the picture.
 */
export type PortraitCut = 'face' | 'stand';

const helperPortraits = new Map<string, Record<string, string>>();

/** The preset characters for helpers, cut as asked, with Hollo's day or night shadow. */
export function getHelperPortraits(cut: PortraitCut, night: boolean): Record<string, string> {
  const key = `${cut}:${night ? 'n' : 'd'}`;
  const hit = helperPortraits.get(key);
  if (hit) return hit;
  const out = renderPortraits(COMPANION_PRESETS as unknown as Record<string, Record<string, string>>, { cut, night });
  if (Object.keys(out).length) helperPortraits.set(key, out);
  return out;
}

const lookCache = new Map<string, string>();

/** A portrait of any look (a helper's own character), cached by its parts. Empty when WebGL is off. */
export function getLookPortrait(look: Record<string, string | undefined>, cut?: PortraitCut, night = false): string {
  const clean = Object.fromEntries(Object.entries(look).filter(([k, v]) => k !== 'preset' && typeof v === 'string')) as Record<string, string>;
  const key = `${cut || 'raw'}:${night ? 'n' : 'd'}:${wearVersion()}:${JSON.stringify(Object.keys(clean).sort().map((k) => [k, clean[k]]))}`;
  const hit = lookCache.get(key);
  if (hit) return hit;
  const url = renderPortraits({ look: clean }, cut ? { cut, night } : undefined).look || '';
  if (url) lookCache.set(key, url);
  return url;
}

/** Where anything is drawn on a canvas (alpha above a threshold), or null when it is empty. */
function boundsOf(src: HTMLCanvasElement, min: number): { top: number; bottom: number; left: number; right: number } | null {
  const w = src.width;
  const h = src.height;
  const read = document.createElement('canvas');
  read.width = w;
  read.height = h;
  const rx = read.getContext('2d', { willReadFrequently: true });
  if (!rx) return null;
  rx.drawImage(src, 0, 0);
  const px = rx.getImageData(0, 0, w, h).data;
  let top = h, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > min) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  return bottom < 0 ? null : { top, bottom, left, right };
}

/**
 * The character cut out of the render, with its whole soft shadow (nothing cut off with a straight edge).
 * `face`: in the middle of a square with the same margin on every side, so tall and short characters
 * sit at the same height in a round face. `stand`: centred left to right, the bottom of its shadow on the
 * bottom edge, so the character stands on what is under the picture instead of floating above it.
 */
function cutPortrait(src: HTMLCanvasElement, figure: { top: number; bottom: number; left: number; right: number } | null, cut: PortraitCut): string {
  const all = boundsOf(src, 1);
  if (!figure || !all) return src.toDataURL('image/png');
  const cx = (figure.left + figure.right + 1) / 2;
  const fw = figure.right - figure.left + 1;
  const fh = figure.bottom - figure.top + 1;
  // wide enough for the shadow on both sides of the figure's middle
  const halfW = Math.max(cx - all.left, all.right + 1 - cx) + 2;
  let x0: number, y0: number, side: number;
  if (cut === 'face') {
    const cy = (figure.top + figure.bottom + 1) / 2;
    const half = Math.max(Math.max(fw, fh) * 0.56, halfW, cy - all.top + 2, all.bottom + 1 - cy + 2);
    side = half * 2;
    x0 = cx - half;
    y0 = cy - half;
  } else {
    const bottom = all.bottom + 2;
    side = Math.max(halfW * 2, bottom - Math.min(figure.top, all.top) + Math.max(fw, fh) * 0.06);
    x0 = cx - side / 2;
    y0 = bottom - side;
  }
  const out = document.createElement('canvas');
  out.width = out.height = src.width;
  out.getContext('2d')!.drawImage(src, x0, y0, side, side, 0, 0, src.width, src.width);
  return out.toDataURL('image/png');
}

function renderPortraits(looks: Record<string, Record<string, string>>, helper?: { cut: PortraitCut; night: boolean }): Record<string, string> {

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return {};
  }

  const size = 280;
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  const key = new THREE.DirectionalLight('#fff0db', 2.4);
  key.position.set(2.6, 4.2, 3.4);
  const rim = new THREE.DirectionalLight('#a9c8ff', 1.6);
  rim.position.set(-3, 2.6, -3.2);
  const fill = new THREE.HemisphereLight('#fff7ec', '#d9c2a6', 0.7);
  scene.add(key, rim, fill);

  // One shadow only, like Hollo's: no cast shadow from the key light (it fell sideways as a second,
  // upright smear), just the contact pool right under the feet.
  const blobTex = blobTexture();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 1.0),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.set(0, 0.003, 0.17); // pooled under the feet, as on the stage
  if (helper?.night) {
    // Hollo's night shadow: near-black, a little to the side, a bigger, deeper pool
    (blob.material as THREE.MeshBasicMaterial).color.set('#2a120a');
    blob.position.x = -0.14;
    blob.scale.setScalar(1.4);
  } else if (helper) {
    // by day a helper is drawn much smaller than Hollo on the stage, so its pool is a little wider
    // to read the same: the soft edge shows past the body on both sides, not only under the feet
    blob.scale.set(1.3, 1, 1.3);
  }
  scene.add(blob);

  const buddy = new Companion() as unknown as {
    root: THREE.Group;
    shape: { H: number };
    configure(look: Record<string, string>): void;
    pose(t: number): void;
  };
  scene.add(buddy.root);

  const out: Record<string, string> = {};
  for (const [name, preset] of Object.entries(looks)) {
    buddy.configure(preset);
    buddy.pose(0);
    if (helper) {
      // the stage's own framing (stage.ts, tight): a little above, looking slightly down, so the
      // contact shadow is seen in the same perspective as Hollo's: a wide relaxed pool, not a thin line
      const b = new THREE.Box3().setFromObject(buddy.root);
      const top = b.max.y + 0.2;
      const bottom = Math.min(b.min.y, 0) - 0.34;
      const midX = (b.min.x + b.max.x) / 2;
      const halfW = Math.max((b.max.x - b.min.x) / 2 + 0.12, 1.6);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max((top - bottom) / 2 / half, halfW / half);
      const cy = (top + bottom) / 2;
      camera.position.set(midX, cy + (top - bottom) * 0.42, dist * 1.04);
      camera.lookAt(midX, cy, 0);
    } else {
      const tall = buddy.shape.H + 0.6;
      const dist = 6.4 * (tall / 2.3);
      camera.position.set(0, tall * 0.55, dist);
      camera.lookAt(0, tall * 0.43, 0);
    }
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (helper) {
      // where the character itself is (without its shadow), then the picture with the shadow
      blob.visible = false;
      renderer.render(scene, camera);
      const figure = boundsOf(renderer.domElement, 24);
      blob.visible = true;
      renderer.render(scene, camera);
      out[name] = cutPortrait(renderer.domElement, figure, helper.cut);
    } else {
      out[name] = renderer.domElement.toDataURL('image/png');
    }
  }

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) m.dispose?.();
  });
  blobTex.dispose();
  envRT.dispose();
  pmrem.dispose();
  renderer.dispose();

  return out;
}

/**
 * Renders still portraits of each COMPANION_PRESETS character using the live 3D Companion rig,
 * cached in memory for the session so preset cards always match the current 3D models & colours.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Companion } from './companion';
import { COMPANION_PRESETS } from './looks';

let cachedPortraits: Record<string, string> | null = null;

/**
 * The contact shadow under the feet: the same soft pool as Hollo's on the stage (a dark core that melts
 * away), in the near-black brown Hollo's shadow has at night, so it is never a red smear on any background.
 */
function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(34,16,10,0.72)');
  g.addColorStop(0.38, 'rgba(34,16,10,0.52)');
  g.addColorStop(0.58, 'rgba(34,16,10,0.22)');
  g.addColorStop(0.8, 'rgba(34,16,10,0.06)');
  g.addColorStop(1, 'rgba(34,16,10,0)');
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

let centeredPortraits: Record<string, string> | null = null;

/** The preset portraits cut to the character and centred, for the helpers' round faces and pop-ups. */
export function getCenteredPresetPortraits(): Record<string, string> {
  if (centeredPortraits) return centeredPortraits;
  const out = renderPortraits(COMPANION_PRESETS as unknown as Record<string, Record<string, string>>, true);
  if (Object.keys(out).length) centeredPortraits = out;
  return out;
}

const lookCache = new Map<string, string>();

/** A portrait of any look (a helper's own character), cached by its parts. Empty when WebGL is off. */
export function getLookPortrait(look: Record<string, string | undefined>, centered = false): string {
  const clean = Object.fromEntries(Object.entries(look).filter(([k, v]) => k !== 'preset' && typeof v === 'string')) as Record<string, string>;
  const key = `${centered ? 'c:' : ''}${JSON.stringify(Object.keys(clean).sort().map((k) => [k, clean[k]]))}`;
  const hit = lookCache.get(key);
  if (hit) return hit;
  const url = renderPortraits({ look: clean }, centered).look || '';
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

/** The character alone (its shadow is drawn by the page), set in a square: see FEET_AT. */
function centerOnFigure(src: HTMLCanvasElement, figure: { top: number; bottom: number; left: number; right: number } | null): string {
  if (!figure) return src.toDataURL('image/png');
  // Centred across; up and down the feet always stand on the same line (FEET_AT of the height), so the
  // shadow the page draws under them (helpers.css) touches every character's feet, never floats.
  const w = figure.right - figure.left + 1;
  const h = figure.bottom - figure.top + 1;
  const cx = (figure.left + figure.right + 1) / 2;
  const half = Math.max(w * 0.56, h / (2 * FEET_AT - 0.08));
  const top = figure.bottom + 1 - half * 2 * FEET_AT;
  const out = document.createElement('canvas');
  out.width = out.height = src.width;
  out.getContext('2d')!.drawImage(src, cx - half, top, half * 2, half * 2, 0, 0, src.width, src.width);
  return out.toDataURL('image/png');
}

/** Where the feet stand in a helper's picture, from the top (helpers.css puts the shadow there). */
const FEET_AT = 0.86;

function renderPortraits(looks: Record<string, Record<string, string>>, centered = false): Record<string, string> {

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
    const tall = buddy.shape.H + 0.6;
    const dist = 6.4 * (tall / 2.3);
    camera.position.set(0, tall * 0.55, dist);
    camera.lookAt(0, tall * 0.43, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (centered) {
      // The helpers' faces: the character alone, centred. Their shadow is drawn by the page under the
      // feet (helpers.css), so it can be Hollo's warm pool by day and its lantern-lit pool at night.
      blob.visible = false;
      renderer.render(scene, camera);
      const figure = boundsOf(renderer.domElement, 24);
      out[name] = centerOnFigure(renderer.domElement, figure);
      blob.visible = true;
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

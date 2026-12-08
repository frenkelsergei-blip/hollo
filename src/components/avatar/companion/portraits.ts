/**
 * Renders still portraits of each COMPANION_PRESETS character using the live 3D Companion rig,
 * cached in memory for the session so preset cards always match the current 3D models & colours.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Companion } from './companion';
import { COMPANION_PRESETS } from './looks';

let cachedPortraits: Record<string, string> | null = null;

function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(40,24,22,0.45)');
  g.addColorStop(1, 'rgba(40,24,22,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function getPresetPortraits(): Record<string, string> {
  if (cachedPortraits) return cachedPortraits;
  const out = renderPortraits(COMPANION_PRESETS as unknown as Record<string, Record<string, string>>);
  if (Object.keys(out).length) cachedPortraits = out;
  return out;
}

const lookCache = new Map<string, string>();

/** A portrait of any look (a helper's own character), cached by its parts. Empty when WebGL is off. */
export function getLookPortrait(look: Record<string, string | undefined>): string {
  const clean = Object.fromEntries(Object.entries(look).filter(([k, v]) => k !== 'preset' && typeof v === 'string')) as Record<string, string>;
  const key = JSON.stringify(Object.keys(clean).sort().map((k) => [k, clean[k]]));
  const hit = lookCache.get(key);
  if (hit) return hit;
  const url = renderPortraits({ look: clean }).look || '';
  if (url) lookCache.set(key, url);
  return url;
}

function renderPortraits(looks: Record<string, Record<string, string>>): Record<string, string> {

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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  const key = new THREE.DirectionalLight('#fff0db', 2.4);
  key.position.set(2.6, 4.2, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.camera.left = key.shadow.camera.bottom = -2;
  key.shadow.camera.right = key.shadow.camera.top = 2.5;
  key.shadow.radius = 6;
  key.shadow.bias = -0.0006;
  const rim = new THREE.DirectionalLight('#a9c8ff', 1.6);
  rim.position.set(-3, 2.6, -3.2);
  const fill = new THREE.HemisphereLight('#fff7ec', '#d9c2a6', 0.7);
  scene.add(key, rim, fill);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const blobTex = blobTexture();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 1.6),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.set(0, 0.003, 0.08);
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
    out[name] = renderer.domElement.toDataURL('image/png');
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

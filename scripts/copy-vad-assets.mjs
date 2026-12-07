// Copies the Silero VAD model, its audio worklet and the ONNX runtime wasm into public/vad/,
// so voice calls load them locally (the packaged renderer runs from file://, no CDN).
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vad');
mkdirSync(out, { recursive: true });

const vadDist = join(root, 'node_modules', '@ricky0123', 'vad-web', 'dist');
const ortDist = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const files = [
  [vadDist, 'vad.worklet.bundle.min.js'],
  [vadDist, 'silero_vad_v5.onnx'],
  // onnxruntime-web/wasm loads this pair at run time from ort.env.wasm.wasmPaths
  ...readdirSync(ortDist)
    .filter((f) => /^ort-wasm-simd-threaded\.(mjs|wasm)$/.test(f))
    .map((f) => [ortDist, f]),
];
let copied = 0;
for (const [dir, name] of files) {
  const src = join(dir, name);
  if (!existsSync(src)) {
    console.warn(`[vad assets] missing ${src}`);
    continue;
  }
  copyFileSync(src, join(out, name));
  copied += 1;
}
console.log(`[vad assets] ${copied} files in public/vad`);

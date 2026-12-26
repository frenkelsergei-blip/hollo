#!/usr/bin/env node
/**
 * Hollo's characters as plain JavaScript modules, for apps that have no build step (the Magnet World game).
 *
 *   npm run build:characters -- <folder>        default: dist-characters/
 *
 * The characters are made in hollo-engine, and src/components/avatar/companion/ is the app's copy of their source
 * (scripts/engine.mjs). The Hollo games take them from the engine and not from here. Never edit the output.
 * The page that uses it maps 'three' and 'three/examples/jsm/' to three's own files (an import map).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'src/components/avatar/companion');
const out = path.resolve(process.argv[2] || path.join(root, 'dist-characters'));
const FILES = ['backpack', 'ballcap', 'companion', 'costumes', 'creature-kinds', 'creature-parts', 'creature-rares', 'creatures', 'crochet', 'extras', 'fancy', 'finish', 'forms', 'fur', 'geo', 'gifts', 'gloves', 'hair', 'hats', 'held', 'heroes', 'jackets', 'lanterns', 'looks', 'moreWear', 'moves', 'outfits', 'parts', 'patches', 'patterns', 'paws', 'people', 'shoes', 'traits', 'trims', 'wardrobe'];

let commit = '';
try {
  commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  if (execFileSync('git', ['-C', root, 'status', '--porcelain', '--', from], { encoding: 'utf8' }).trim()) commit += ' with changes not committed yet';
} catch {
  /* not a git checkout: the copy just doesn't say which version it is */
}
const three = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/three/package.json'), 'utf8')).version;

fs.mkdirSync(out, { recursive: true });
for (const name of FILES) {
  const { code } = await transform(fs.readFileSync(path.join(from, `${name}.ts`), 'utf8'), { loader: 'ts', format: 'esm', target: 'es2022' });
  const js = code.replace(/(from\s+|import\s+)"(\.\/[\w-]+)"/g, '$1"$2.js"');
  const missing = [...js.matchAll(/from\s+"\.\/([\w-]+)\.js"/g)].map((m) => m[1]).filter((f) => !FILES.includes(f));
  if (missing.length) throw new Error(`${name}.ts imports ${missing.join(', ')}, which is not in the list of files to copy (FILES)`);
  fs.writeFileSync(path.join(out, `${name}.js`), `// Made by hollo/scripts/build-characters.mjs${commit ? ` from ${commit}` : ''} (three ${three}). Don't edit: change the source in Hollo.\n// (c) 2026 The Hollo authors. All rights reserved: see LICENSE-CHARACTERS.md in Hollo.\n${js}`);
}
console.log(`${FILES.length} files in ${out}`);

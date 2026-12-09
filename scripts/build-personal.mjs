#!/usr/bin/env node
/**
 * Your own plugins with code, kept next to the source but never published.
 *
 * Put them in `personal/` at the top of this repo (git ignores that folder). If `personal/build.mjs`
 * exists it runs first; it should leave one folder per plugin in `personal/dist/<id>/`
 * (extension.json + main.js / renderer.js / renderer.css, see docs/PLUGINS.md). Each folder is then
 * packed into `personal/dist/<id>.hollo-plugin`: install it in Hollo with
 * Plugins → Store → "Add a plugin file someone shared", like any shared plugin.
 *
 *   npm run build:personal                 build and pack
 *   npm run build:personal -- <folder>     pack one extension folder from anywhere
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// fileURLToPath: a folder with a space in its name ("git repos") once came out as git%20repos
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { packExtensionFolder } = require(path.join(root, 'dist-electron', 'extensions.js'));

function pack(folder) {
  const text = packExtensionFolder(folder);
  const meta = JSON.parse(text).extension;
  const out = path.join(path.dirname(folder), `${meta.id}.hollo-plugin`);
  fs.writeFileSync(out, text);
  console.log(`packed ${meta.name} ${meta.version} → ${path.relative(process.cwd(), out)}`);
  return out;
}

const arg = process.argv[2];
if (arg) {
  pack(path.resolve(arg));
  process.exit(0);
}
const personal = path.join(root, 'personal');
if (!fs.existsSync(personal)) {
  console.log('No personal/ folder: nothing to build. Put your own plugins there (git ignores it).');
  process.exit(0);
}
const build = path.join(personal, 'build.mjs');
if (fs.existsSync(build)) execFileSync(process.execPath, [build], { stdio: 'inherit', cwd: personal });
const dist = path.join(personal, 'dist');
const folders = fs.existsSync(dist) ? fs.readdirSync(dist).map((n) => path.join(dist, n)).filter((p) => fs.existsSync(path.join(p, 'extension.json'))) : [];
if (!folders.length) console.log('personal/dist has no plugin folders (each needs an extension.json).');
for (const f of folders) pack(f);

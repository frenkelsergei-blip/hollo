#!/usr/bin/env node
/**
 * The characters are made in the engine that all the Hollo games share (hollo-engine, a private repository). The app keeps
 * a copy of their source, so that anybody can build it. scripts/engine.json says which version that is and what each file
 * looked like when it came.
 *
 *   npm run engine              brings the version that scripts/engine.json names
 *   npm run engine -- <commit>  moves to another version, and notes it there
 *   npm run engine -- --over    also over files that somebody changed here
 *   npm run engine -- --check   only looks whether somebody changed them here; needs no access to the engine
 *
 * A folder ../hollo-engine beside this one is used when it knows that commit; otherwise git fetches it from GitHub.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const noteFile = path.join(root, 'scripts/engine.json');
const read = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const sum = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const note = () => JSON.parse(read(noteFile));

/** The files that are not as they came: changed or missing */
export function changedHere() {
  const { to, files } = note();
  return Object.keys(files).filter((f) => !fs.existsSync(path.join(root, to, f)) || sum(read(path.join(root, to, f))) !== files[f]);
}

export const warning = (list) =>
  `Changed here and not in the engine: ${list.join(', ')}. The characters are made in hollo-engine (characters/); the next npm run engine would undo this change, so make it there too.`;

/** Runs `use` with git on a copy of the engine that knows the commit */
function withEngine({ repository, commit }, use) {
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] });
  const beside = path.join(root, '../hollo-engine');
  const knows = () => {
    try {
      git(beside, 'cat-file', '-e', `${commit}^{commit}`);
      return true;
    } catch {
      return false;
    }
  };
  if (fs.existsSync(beside) && knows()) return use((...args) => git(beside, ...args));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-engine-'));
  try {
    git(dir, 'init', '-q');
    git(dir, 'fetch', '-q', '--depth', '1', `https://github.com/${repository}.git`, commit);
    return use((...args) => git(dir, ...args));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function bring(want, over) {
  const now = note();
  const mine = changedHere().filter((f) => fs.existsSync(path.join(root, now.to, f)));
  if (mine.length && !over) throw new Error(`${warning(mine)} To let it go: npm run engine -- --over`);
  const commit = want || now.commit;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`A version is a whole commit number of 40 signs: ${commit}`);
  const files = withEngine({ ...now, commit }, (git) =>
    git('ls-tree', '--name-only', `${commit}:${now.from}`).split('\n').filter((f) => f.endsWith('.ts')).map((f) => [f, git('show', `${commit}:${now.from}/${f}`)]),
  );
  const folder = path.join(root, now.to);
  // a file with the same name that the app made itself is never written over
  const own = files.map(([f]) => f).filter((f) => !now.files[f] && fs.existsSync(path.join(folder, f)));
  if (own.length && !over) throw new Error(`Already here, and not from the engine: ${own.join(', ')}. To write over them: npm run engine -- --over`);
  for (const f of Object.keys(now.files)) if (!files.some(([g]) => g === f)) fs.rmSync(path.join(folder, f), { force: true });
  for (const [f, text] of files) fs.writeFileSync(path.join(folder, f), text);
  fs.writeFileSync(noteFile, `${JSON.stringify({ ...now, commit, files: Object.fromEntries(files.map(([f, text]) => [f, sum(text)])) }, null, 2)}\n`);
  console.log(`${files.length} files from ${now.repository} ${commit.slice(0, 7)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    if (args.includes('--check')) {
      const list = changedHere();
      console.log(list.length ? warning(list) : 'The characters are as they came from the engine.');
      process.exitCode = list.length ? 1 : 0;
    } else bring(args.find((a) => !a.startsWith('--')), args.includes('--over'));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

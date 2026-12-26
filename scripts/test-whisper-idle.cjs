const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// The idle-unload part of the speech server, run on its own (the rest needs MLX and a Mac GPU)
const src = fs.readFileSync(path.join(__dirname, 'whisper-server.py'), 'utf8');
const part = src.slice(src.indexOf('# --- idle unload ---'), src.indexOf('# --- end idle unload ---'));

function python(body) {
  return execFileSync('python3', ['-c', `import time\n${part}\n${body}`], { encoding: 'utf8' }).trim();
}

test('the speech models unload after the idle time, once, and count as loaded again after a request', () => {
  const out = python(`
now = [0.0]
calls = []
u = IdleUnloader(600, lambda: calls.append(now[0]), clock=lambda: now[0])
r = []
now[0] = 599; r.append(u.tick())
now[0] = 600; r.append(u.tick())
now[0] = 900; r.append(u.tick())
r.append(u.loaded)
u.used(); r.append(u.loaded)
now[0] = 1199; r.append(u.tick())
now[0] = 1500; r.append(u.tick())
print(r, calls)
`);
  assert.equal(out, '[False, True, False, False, True, False, True] [600, 1500]');
});

test('0 minutes keeps the models loaded', () => {
  const out = python(`
u = IdleUnloader(0, lambda: print('unloaded'), clock=lambda: 10**9)
print(u.tick(), u.loaded)
`);
  assert.equal(out, 'False True');
});

test('the server takes the idle time as a flag and says when a request had to load the models again', () => {
  assert.match(src, /--idle-minutes/);
  assert.match(src, /out\["reloaded"\] = True/);
  assert.match(src, /idle\.used\(\)/);
  // With the unload on, nothing is loaded at start either
  assert.match(src, /preload = args\.test is not None or args\.idle_minutes <= 0/);
  assert.match(src, /idle\.loaded = preload/);
});

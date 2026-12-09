// Weather around the companion: which scene the weather right now calls for (src/components/companion/weather/scene.ts).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const esbuild = require('esbuild');

const load = (file) => {
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', file)], bundle: true, format: 'cjs', platform: 'node', write: false });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
};
const { sceneOf, skyOf, weatherModeOf, isAutumn } = load('src/components/companion/weather/scene.ts');

const dec = new Date(2026, 11, 9, 12);
const oct = new Date(2026, 9, 15, 12);
const now = (current, extra = {}) => ({ current: { temperature: 18, feelsLike: 18, windKmh: 5, ...current }, unit: '°C', latitude: 32, ...extra });

test('rain only when it is raining right now', () => {
  assert.equal(sceneOf(now({ code: 63, precipMm: 1.2 }), dec), 'rain');
  assert.equal(sceneOf(now({ code: 61, precipMm: 0.2 }), dec), 'drizzle');
  // a rain code with nothing falling in the last 15 minutes is just grey sky
  assert.equal(sceneOf(now({ code: 63, precipMm: 0 }), dec), 'none');
});

test('older data without amounts trusts the condition text', () => {
  assert.equal(sceneOf(now({ condition: 'Moderate rain' }), dec), 'rain');
  assert.equal(sceneOf(now({ condition: 'Slight snow' }), dec), 'snow');
  assert.equal(sceneOf(now({ condition: 'Thunderstorm' }), dec), 'storm');
  assert.equal(sceneOf(now({ condition: 'Fog' }), dec), 'fog');
  assert.equal(sceneOf(now({ condition: 'Mainly clear' }), dec), 'none');
});

test('snow, storm and fog', () => {
  assert.equal(sceneOf(now({ code: 73, precipMm: 0.4, snowCm: 0.3 }), dec), 'snow');
  assert.equal(sceneOf(now({ code: 95, precipMm: 0 }), dec), 'storm');
  assert.equal(sceneOf(now({ code: 45 }), dec), 'fog');
});

test('heat from 35°, frost from 2° down, wind from 30 km/h', () => {
  assert.equal(sceneOf(now({ code: 0, temperature: 33, feelsLike: 36 }), dec), 'hot');
  assert.equal(sceneOf(now({ code: 0, temperature: 33, feelsLike: 33 }), dec), 'none');
  assert.equal(sceneOf(now({ code: 0, temperature: 3, feelsLike: 1 }), dec), 'cold');
  assert.equal(sceneOf(now({ code: 1, windKmh: 34 }), dec), 'wind');
  // Fahrenheit: 97°F feels is hot
  assert.equal(sceneOf({ current: { code: 0, temperature: 95, feelsLike: 97 }, unit: '°F' }, dec), 'hot');
});

test('autumn by the season and the hemisphere, only on a mild day', () => {
  assert.equal(sceneOf(now({ code: 1 }), oct), 'autumn');
  assert.equal(sceneOf(now({ code: 1 }, { latitude: -33 }), oct), 'none');
  assert.equal(isAutumn(new Date(2026, 3, 10), -33), true);
  assert.equal(sceneOf(now({ code: 1, temperature: 30, feelsLike: 30 }), oct), 'none');
});

test('backgrounds and modes', () => {
  assert.equal(skyOf('drizzle'), 'rain');
  assert.equal(skyOf('storm'), 'storm');
  assert.equal(skyOf('hot'), null);
  assert.equal(skyOf('autumn'), null);
  assert.equal(weatherModeOf(undefined), 'moments');
  assert.equal(weatherModeOf('off'), 'off');
  assert.equal(weatherModeOf('nonsense'), 'moments');
  assert.equal(sceneOf(null), 'none');
});

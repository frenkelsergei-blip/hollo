const assert = require('node:assert/strict');
const { test } = require('node:test');
require.cache[require.resolve('../dist-electron/engine/providers')] = { exports: { buildExecEnv: () => process.env, resolveCliBinary: () => '/bin/claude' } };
const { wantsDeepResearch, splitSources, researchPrompt, deepResearchAvailable, dropNarration, researchArgs } = require('../dist-electron/engine/deepResearch');

test('asking for research in depth is recognised, ordinary questions are not', () => {
  assert.ok(wantsDeepResearch('תחקור לי לעומק מה ההבדל בין רכב חשמלי להיברידי'));
  assert.ok(wantsDeepResearch('Can you do a deep research on home batteries in Israel?'));
  assert.ok(!wantsDeepResearch('מה מזג האוויר מחר?'));
  assert.ok(!wantsDeepResearch('what is the score of the game'));
});

test('the sources list becomes source chips', () => {
  const r = splitSources('התשובה [1] ועוד [2].\n\nSources:\n[1] Ynet — https://www.ynet.co.il/a\n[2] https://gov.il/b\n');
  assert.equal(r.text, 'התשובה [1] ועוד [2].');
  assert.deepEqual(r.sources, [{ title: 'Ynet', url: 'https://www.ynet.co.il/a' }, { title: 'gov.il', url: 'https://gov.il/b' }]);
  assert.equal(splitSources('no list here').sources.length, 0);
});

test('Hebrew questions get a Hebrew answer; local-only and the opt-out keep it off', () => {
  assert.match(researchPrompt('תחקור משהו'), /in Hebrew/);
  const base = { modelRoutingMode: 'auto', credentials: { claudeCliPath: '' }, connectorConfigs: {} };
  assert.equal(deepResearchAvailable(base), true);
  assert.equal(deepResearchAvailable({ ...base, modelRoutingMode: 'local_only' }), false);
  assert.equal(deepResearchAvailable({ ...base, connectorConfigs: { web_search: { noDeepResearch: true } } }), false);
});

test('a sentence about the work itself is dropped from the answer', () => {
  const a = 'אישרתי את המחיר מול ההודעה הרשמית ולא מצאתי עדכון מאוחר יותר, ועכשיו אני מנסח את התשובה. **בדצמבר 2026 ליטר בנזין 95 עולה 7.61 ₪.** המחיר בתוקף מ-1 בדצמבר.';
  assert.match(dropNarration(a), /^\*\*בדצמבר 2026/);
  const plain = 'The price is 7.61 shekels per liter as of December 1, according to the ministry.';
  assert.equal(dropNarration(plain), plain);
});

test('Haiku with a small cap unless you choose otherwise', () => {
  const a = researchArgs('q');
  assert.equal(a[a.indexOf('--model') + 1], 'haiku');
  assert.equal(a[a.indexOf('--max-budget-usd') + 1], '0.25');
  const b = researchArgs('q', { deepResearchModel: 'sonnet', deepResearchMaxUsd: 1 });
  assert.equal(b[b.indexOf('--model') + 1], 'sonnet');
  assert.equal(b[b.indexOf('--max-budget-usd') + 1], '1');
});

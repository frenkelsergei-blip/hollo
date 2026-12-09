const assert = require('node:assert/strict');
const { test } = require('node:test');
const S = require('../dist-electron/engine/suggestions');
const { BUILTIN_PLUGINS } = require('../dist-electron/engine/plugins');

const needsYou = BUILTIN_PLUGINS.find((p) => p.id === 'needs-you');
const family = { id: 'family-hub', name: 'Family hub', suggestions: [{ id: 'pickup', label: 'Pickups', importance: 'high', words: ['pickup', 'איסוף'] }, { id: 'chores', label: 'Chores' }] };
const quiet = { id: 'old-plugin', name: 'Old plugin', suggests: 'Things from it' };
const groups = S.suggestionGroups([needsYou, family, quiet, { id: 'silent', name: 'Silent' }], [{ id: 'zip', name: 'Zip', role: 'Flight hunter' }]);
const kinds = S.allKinds(groups);
const noon = new Date(2026, 11, 9, 12, 0);

test('groups: Hollo first, then each plugin with its own kinds, then helpers', () => {
  assert.deepEqual(groups.map((g) => g.id), ['hollo', 'needs-you', 'family-hub', 'old-plugin', 'helper-zip']);
  assert.deepEqual(groups[1].kinds.map((k) => k.id), ['needs-you:reply', 'needs-you:event', 'needs-you:deal', 'needs-you:post']);
  assert.equal(groups[2].kinds[0].importance, 'high');
  // a plugin that only says `suggests` gets one row
  assert.deepEqual(groups[3].kinds.map((k) => [k.id, k.label]), [['old-plugin:all', 'Everything from Old plugin']]);
  assert.equal(groups[4].kinds[0].id, 'helper-zip:reports');
});

test('manifest kinds are checked, not trusted', () => {
  const k = S.cleanKindSpecs([{ id: 'OK-1', label: 'Fine' }, { id: 'bad id', label: 'x' }, { id: 'ok-1', label: 'dup' }, { id: 'x' }, 'nope', { id: 'hi', label: 'Hi', importance: 'urgent!!' }]);
  assert.deepEqual(k.map((x) => [x.id, x.importance]), [['ok-1', 'normal'], ['hi', 'normal']]);
});

test('levels: Off hides all, Only important needs 75, Lots shows anything', () => {
  const c = { kind: 'needs-you:post', importance: 40 };
  assert.equal(S.judge(c, { level: 'off' }, undefined, noon).show, false);
  assert.equal(S.judge(c, { level: 'balanced' }, undefined, noon).show, false);
  assert.equal(S.judge(c, { level: 'lots' }, undefined, noon).show, true);
  assert.equal(S.judge({ kind: 'needs-you:reply', importance: 90 }, { level: 'important' }, undefined, noon).show, true);
  assert.equal(S.judge({ kind: 'needs-you:event', importance: 70 }, { level: 'important' }, undefined, noon).show, false);
});

test('the old Personality setting still counts until you pick a level', () => {
  assert.equal(S.levelOf(undefined, 'few'), 'important');
  assert.equal(S.levelOf(undefined, 'often'), 'balanced');
  assert.equal(S.levelOf(undefined, 'off'), 'off');
  assert.equal(S.levelOf({ level: 'lots' }, 'off'), 'lots');
});

test('Always beats the level, Never beats everything, Less takes points, a group default applies to its kinds', () => {
  assert.equal(S.judge({ kind: 'needs-you:post', importance: 10 }, { level: 'important', kinds: { 'needs-you:post': 'always' } }, undefined, noon).show, true);
  assert.equal(S.judge({ kind: 'needs-you:reply', importance: 99 }, { level: 'lots', kinds: { 'needs-you:reply': 'never' } }, undefined, noon).show, false);
  assert.equal(S.judge({ kind: 'needs-you:event', importance: 60 }, { level: 'balanced', kinds: { 'needs-you:event': 'less' } }, undefined, noon).show, false);
  assert.equal(S.judge({ kind: 'family-hub:chores', importance: 90 }, { level: 'lots', groups: { 'family-hub': 'never' } }, undefined, noon).show, false);
  // the kind's own setting wins over its group
  assert.equal(S.judge({ kind: 'family-hub:pickup', importance: 90 }, { groups: { 'family-hub': 'never' }, kinds: { 'family-hub:pickup': 'normal' } }, undefined, noon).show, true);
});

test('"…" menu: not from this source hides only that source, with Undo', () => {
  const deal = { kind: 'needs-you:deal', source: 'Hot deals', importance: 70 };
  const r = S.applyFeedback({ level: 'lots' }, deal, 'Deals', 'not-source', noon);
  assert.match(r.said, /No more deals from Hot deals/);
  assert.equal(S.judge(deal, r.prefs, undefined, noon).show, false);
  assert.equal(S.judge({ ...deal, source: 'hot DEALS' }, r.prefs, undefined, noon).show, false);
  assert.equal(S.judge({ ...deal, source: 'Amazon' }, r.prefs, undefined, noon).show, true);
  const undone = S.removeRule(r.prefs, r.rule.id);
  assert.equal(S.judge(deal, undone, undefined, noon).show, true);
});

test('"…" menu: Stop sets the kind to Never; Fewer and More replace each other', () => {
  const c = { kind: 'needs-you:post', importance: 50 };
  assert.equal(S.applyFeedback({}, c, 'Channel posts', 'never', noon).prefs.kinds['needs-you:post'], 'never');
  const less = S.applyFeedback({}, c, 'Channel posts', 'less', noon);
  const more = S.applyFeedback(less.prefs, c, 'Channel posts', 'more', noon);
  assert.deepEqual(more.prefs.rules.map((r) => r.effect), ['more']);
});

test('"…" menu: Later hides it until tonight, then it comes back', () => {
  const c = { kind: 'hollo:games', importance: 60, key: 'game:x' };
  const r = S.applyFeedback({}, c, 'Games', 'later', noon);
  assert.match(r.said, /tonight/);
  assert.equal(new Date(r.rule.until).getHours(), 19);
  assert.equal(S.judge({ ...c, source: '#game:x' }, r.prefs, undefined, noon).show, false);
  assert.equal(S.judge({ ...c, source: '#game:x' }, r.prefs, undefined, new Date(2026, 11, 9, 20)).show, true);
  // in the evening, later means tomorrow morning
  assert.match(S.applyFeedback({}, c, 'Games', 'later', new Date(2026, 11, 9, 21)).said, /tomorrow/);
});

test('learning: six skips in a row from one channel → fewer from it, said once; a yes resets', () => {
  const c = { kind: 'needs-you:post', source: 'Tech news', importance: 50 };
  let stats = {};
  let prefs = {};
  let said;
  for (let i = 0; i < 5; i++) ({ stats, prefs, said } = S.learn(stats, prefs, c, 'Channel posts', 'skipped', 1000 + i));
  assert.equal(said, undefined);
  ({ stats, prefs, said } = S.learn(stats, prefs, c, 'Channel posts', 'skipped', 2000));
  assert.match(said, /fewer channel posts from Tech news/);
  assert.equal(prefs.rules.length, 1);
  assert.equal(prefs.rules[0].by, 'learned');
  // not learned twice
  for (let i = 0; i < 8; i++) ({ stats, prefs } = S.learn(stats, prefs, c, 'Channel posts', 'skipped', 3000 + i));
  assert.equal(prefs.rules.filter((r) => r.source === 'Tech news').length, 1);
  // a yes resets the streak
  let s2 = {};
  for (let i = 0; i < 5; i++) ({ stats: s2 } = S.learn(s2, {}, { kind: 'hollo:games', importance: 60 }, 'Games', 'skipped'));
  ({ stats: s2 } = S.learn(s2, {}, { kind: 'hollo:games', importance: 60 }, 'Games', 'acted'));
  assert.equal(s2['hollo:games'].streak, 0);
});

test('learning: four yes in a row → more; never over a choice you made', () => {
  const c = { kind: 'hollo:games', importance: 50 };
  let stats = {};
  let prefs = {};
  let said;
  for (let i = 0; i < 4; i++) ({ stats, prefs, said } = S.learn(stats, prefs, c, 'Games', 'acted'));
  assert.match(said, /more/);
  assert.equal(S.judge(c, prefs, undefined, noon).score, 65);
  let p2 = { kinds: { 'hollo:games': 'never' } };
  let s2 = {};
  for (let i = 0; i < 6; i++) ({ stats: s2, prefs: p2, said } = S.learn(s2, p2, c, 'Games', 'acted'));
  assert.equal(said, undefined);
});

test('chat: "stop suggesting deals, and in the evening only important things" (Hebrew and English)', () => {
  const he = S.parseSuggestionCommand('תפסיק להציע לי מבצעים, ובערב רק דברים ממש חשובים', kinds);
  assert.equal(he.kinds['needs-you:deal'], 'never');
  assert.equal(he.rules[0].effect, 'important');
  assert.deepEqual(he.rules[0].window, { from: '19:00', to: '23:59' });
  const en = S.parseSuggestionCommand("Don't suggest channel posts anymore", kinds);
  assert.equal(en.kinds['needs-you:post'], 'never');
  const p = S.applyCommand({}, he, noon.getTime());
  assert.equal(S.judge({ kind: 'needs-you:event', importance: 60 }, p, undefined, new Date(2026, 11, 9, 20)).show, false);
  assert.equal(S.judge({ kind: 'needs-you:event', importance: 60 }, p, undefined, noon).show, true);
});

test('chat: level words, fewer/more, plugin kinds by their words', () => {
  assert.equal(S.parseSuggestionCommand('בלי הצעות', kinds).level, 'off');
  assert.equal(S.parseSuggestionCommand('no suggestions', kinds).level, 'off');
  assert.equal(S.parseSuggestionCommand('only suggest really important things', kinds).level, 'important');
  assert.equal(S.parseSuggestionCommand('פחות משחקים בבקשה', kinds).kinds['hollo:games'], 'less');
  assert.equal(S.parseSuggestionCommand('suggest more games', kinds).rules[0].effect, 'more');
  assert.equal(S.parseSuggestionCommand('אל תציע לי איסוף', kinds).kinds['family-hub:pickup'], 'never');
});

test('chat: ordinary sentences are not commands', () => {
  for (const s of ['what deals are on today?', 'מה המבצעים היום?', 'show me the games tonight', 'I need more time', 'tell me about the event', 'תזכיר לי לענות לדנה']) {
    assert.equal(S.parseSuggestionCommand(s, kinds), null, s);
  }
});

test('hours window, including past midnight', () => {
  assert.equal(S.inSuggestHours({}, new Date(2026, 11, 9, 6, 30)), false);
  assert.equal(S.inSuggestHours({}, noon), true);
  assert.equal(S.inWindow({ from: '22:00', to: '02:00' }, new Date(2026, 11, 9, 1)), true);
  assert.equal(S.inWindow({ from: '22:00', to: '02:00' }, noon), false);
});

test('helpers: the level does not silence what you asked for; their own row does', () => {
  assert.equal(S.helperMayReport({ level: 'off' }, 'zip', false), true);
  assert.equal(S.helperMayReport({ kinds: { 'helper-zip:reports': 'never' } }, 'zip', true), false);
  assert.equal(S.helperMayReport({ kinds: { 'helper-zip:reports': 'less' } }, 'zip', false), false);
  assert.equal(S.helperMayReport({ kinds: { 'helper-zip:reports': 'less' } }, 'zip', true), true);
});

test('a plugin\'s suggestion is cleaned; unknown kind falls to its first; old ones expire', () => {
  const now = 1_000_000;
  const s = S.cleanPluginSuggestion('family-hub', { kind: 'nope', text: ' Practice ends at 18:00 ', actions: [{ label: 'Remind me', prompt: 'remind me at 17:45' }, { label: '' }], importance: 'high' }, family.suggestions, now);
  assert.equal(s.kind, 'pickup');
  assert.equal(s.text, 'Practice ends at 18:00');
  assert.equal(s.actions.length, 1);
  assert.equal(S.cleanPluginSuggestion('x', { text: '' }, [], now), null);
  const list = S.addPluginSuggestion([{ ...s, id: 'old', at: 0, expires: now - 1 }], s, now);
  assert.deepEqual(list.map((x) => x.id), [s.id]);
});

test('saved settings are cleaned', () => {
  const p = S.cleanPrefs({ level: 'loud', kinds: { a: 'never', b: 'maybe' }, rules: [{ id: 'x', effect: 'never', label: 'L', at: 1, by: 'hacker' }, { id: 'y', effect: 'boom', label: 'L', at: 1 }], hours: { from: '25:00', to: '1' }, holdInDnd: 'yes' });
  assert.equal(p.level, undefined);
  assert.deepEqual(p.kinds, { a: 'never' });
  assert.deepEqual(p.rules.map((r) => [r.id, r.by]), [['x', 'you']]);
  assert.equal(p.hours, undefined);
  assert.equal(p.holdInDnd, undefined);
});

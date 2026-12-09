const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  FEATURES, PERMISSIONS, PRESETS, permissionFor, gateAction, needsOk, featureMode, permissionMode, hiddenScreens, refusedForPrompt, cleanCapabilities,
} = require('../dist-electron/engine/capabilities');

test('defaults: everyday things run, sending and deleting ask', () => {
  assert.equal(gateAction(undefined, 'mac_system', 'open_app', 'write').verdict, 'run');
  assert.equal(gateAction(undefined, 'whatsapp', 'send_message', 'send').verdict, 'ask');
  assert.equal(gateAction(undefined, 'computer', 'trash_file', 'destructive').verdict, 'ask');
  assert.equal(gateAction(undefined, 'weather', 'get_weather', 'read').verdict, 'run');
});

test('Never refuses, with the place to change it', () => {
  const caps = { permissions: { 'files.delete': 'never' } };
  const g = gateAction(caps, 'computer', 'trash_file', 'destructive');
  assert.equal(g.verdict, 'refuse');
  assert.match(g.setting, /Permissions → Delete files/);
  // an undeclared delete in some other connector falls under the same switch
  assert.equal(gateAction(caps, 'spaces', 'delete_everything', 'destructive').verdict, 'refuse');
});

test('a feature switched off refuses its tools; hidden keeps them', () => {
  assert.equal(gateAction({ features: { watches: 'off' } }, 'watches', 'create_watch', 'write').verdict, 'refuse');
  assert.equal(gateAction({ features: { watches: 'hidden' } }, 'watches', 'create_watch', 'write').verdict, 'run');
  assert.deepEqual(hiddenScreens({ features: { watches: 'hidden', helpers: 'off' } }, ['usage']).sort(), ['helpers', 'usage', 'watches']);
});

test('Chats/Help/Usage can be hidden but not switched off', () => {
  assert.equal(featureMode({ features: { help: 'off' } }, 'help'), 'hidden');
});

test('Allow on sending skips the card, except from the phone or after reading web text', () => {
  const caps = { permissions: { 'messages.send': 'allow' } };
  assert.equal(needsOk(caps, 'whatsapp', 'send_message', 'send', {}), false);
  assert.equal(needsOk(caps, 'whatsapp', 'send_message', 'send', { origin: 'phone' }), true);
  assert.equal(needsOk(caps, 'whatsapp', 'send_message', 'send', { untrustedContent: true }), true);
  assert.equal(needsOk(undefined, 'whatsapp', 'send_message', 'send', {}), true);
  assert.equal(needsOk({ permissions: { 'calendar.write': 'ask' } }, 'mac_system', 'add_event', 'write', {}), true);
  // unmapped actions keep the built-in rules
  assert.equal(needsOk(undefined, 'some_thing', 'do_it', 'destructive', {}), true);
});

test('third-party plugins fall under one switch', () => {
  assert.equal(permissionFor('mcp:github', 'create_issue'), 'plugins.third_party');
  assert.equal(permissionFor('local-x', 'run'), 'plugins.third_party');
  assert.equal(gateAction({ permissions: { 'plugins.third_party': 'never' } }, 'mcp:x', 'list_things', 'read').verdict, 'refuse');
});

test('the model is told what is off', () => {
  assert.equal(refusedForPrompt(undefined), '');
  const t = refusedForPrompt({ features: { helpers: 'off' }, permissions: { 'messages.send': 'never' } });
  assert.match(t, /Helpers/);
  assert.match(t, /send messages for you/);
  assert.match(t, /Never turn a permission on yourself/);
});

test('presets cover every permission; ids are unique', () => {
  for (const p of PRESETS) assert.equal(Object.keys(p.permissions).length, PERMISSIONS.length);
  assert.equal(new Set(PERMISSIONS.map((p) => p.id)).size, PERMISSIONS.length);
  assert.equal(new Set(FEATURES.map((f) => f.id)).size, FEATURES.length);
  assert.equal(permissionMode(undefined, 'web'), 'allow');
});

test('settings from IPC are cleaned', () => {
  assert.deepEqual(cleanCapabilities({ features: { watches: 'off', nope: 'off', today: 'maybe' }, permissions: { web: 'never', 'x.y': 'allow' } }), { features: { watches: 'off' }, permissions: { web: 'never' } });
  assert.deepEqual(cleanCapabilities(null), { features: {}, permissions: {} });
});

test('screens hidden in the old Navigation move to Features once', () => {
  const { migrateHiddenNavigation } = require('../dist-electron/engine/capabilities');
  assert.equal(migrateHiddenNavigation(undefined, []), null);
  const m = migrateHiddenNavigation(undefined, ['watches', 'plugin:family', 'usage']);
  assert.deepEqual(m.capabilities.features, { watches: 'hidden', usage: 'hidden' });
  assert.deepEqual(m.hidden, ['plugin:family']);
  // a choice already made in Features wins
  assert.equal(migrateHiddenNavigation({ features: { watches: 'on' } }, ['watches']), null);
});

test('a source turned off refuses every way in to it', () => {
  const { gateAction: gate } = require('../dist-electron/engine/capabilities');
  const off = { sources: { mail: { on: false } } };
  assert.equal(gate(off, 'mac_system', 'read_mail', 'read').verdict, 'refuse');
  assert.equal(gate(off, 'google_workspace', 'search_gmail', 'read').verdict, 'refuse');
  assert.equal(gate(off, 'microsoft365', 'read_mail', 'read').verdict, 'refuse');
  assert.match(gate(off, 'mac_system', 'read_mail', 'read').setting, /Connections → Mail/);
  // calendar still works
  assert.equal(gate(off, 'mac_system', 'calendar_events', 'read').verdict, 'run');
});

test('a chosen way in is the only one used', () => {
  const { gateAction: gate } = require('../dist-electron/engine/capabilities');
  const viaApple = { sources: { mail: { method: 'apple_mail' } } };
  assert.equal(gate(viaApple, 'mac_system', 'read_mail', 'read').verdict, 'run');
  assert.equal(gate(viaApple, 'google_workspace', 'search_gmail', 'read').verdict, 'refuse');
});

test('mail has its own permissions; send keeps what you chose for messages until set', () => {
  const { permissionMode: mode, gateAction: gate } = require('../dist-electron/engine/capabilities');
  assert.equal(mode(undefined, 'mail.read'), 'allow');
  assert.equal(mode(undefined, 'mail.send'), 'ask');
  assert.equal(mode({ permissions: { 'messages.send': 'never' } }, 'mail.send'), 'never');
  assert.equal(mode({ permissions: { 'messages.send': 'never', 'mail.send': 'ask' } }, 'mail.send'), 'ask');
  assert.equal(gate({ permissions: { 'mail.read': 'never' } }, 'mac_system', 'read_mail', 'read').verdict, 'refuse');
});

test('signing out or sharing a sign-in is never done from chat', () => {
  const { isAccountAction } = require('../dist-electron/engine/capabilities');
  assert.equal(isAccountAction('use_youtube_signin'), true);
  assert.equal(isAccountAction('sign_out'), true);
  assert.equal(isAccountAction('sign_in'), false);
  assert.equal(isAccountAction('read_mail'), false);
});

test('source settings are cleaned', () => {
  assert.deepEqual(
    cleanCapabilities({ sources: { mail: { on: false, method: 'apple_mail' }, calendar: { on: true, method: 'nope' }, bogus: { on: false } } }).sources,
    { mail: { on: false, method: 'apple_mail' } },
  );
});

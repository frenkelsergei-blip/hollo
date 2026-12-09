const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseUserPlugin } = require('../dist-electron/engine/userPluginManifest');
const { reviewPlugin } = require('../dist-electron/engine/pluginWizard');
const cap = require('../dist-electron/engine/pluginCapabilities');

const base = { apiVersion: 1, id: 'family', name: 'Family', screen: { label: 'Family' } };

test('capabilities in plugin.json: known ones kept, unknown ones and screen-less ones left out, shown in the review', () => {
  const p = parseUserPlugin({ ...base, capabilities: ['notify', 'remind', 'remind', 'sms'] }, '/x/plugin.json').plugin;
  assert.deepEqual(p.capabilities, ['notify', 'remind']);
  assert.match(p.ignored.join(' '), /"sms"/);
  const access = reviewPlugin(p).access.join('\n');
  assert.match(access, /may show notifications/);
  assert.match(access, /may set reminders that come even when it is closed/);
  const noScreen = parseUserPlugin({ apiVersion: 1, id: 'topics', name: 'Topics', discoverTopics: ['Tech'], capabilities: ['notify'] }, '/x/p.json').plugin;
  assert.equal(noScreen.capabilities, undefined);
  assert.match(noScreen.ignored.join(' '), /for a screen/);
  assert.match(parseUserPlugin({ ...base, capabilities: 'notify' }, '/x/p.json').error, /must be a list/);
  assert.doesNotMatch(reviewPlugin(parseUserPlugin(base, '/x/p.json').plugin).access.join('\n'), /notifications|reminders/);
});

function world(now = 1_000_000) {
  const reminders = [];
  const shown = [];
  let n = 0;
  return {
    reminders, shown,
    deps: {
      now,
      notify: (t, b) => shown.push([t, b]),
      createReminder: (params) => {
        if (!params.text) return { error: 'What should I remind you about?' };
        const r = { id: `r${++n}`, text: params.text, at: now + 60_000, status: 'scheduled', pluginId: 'family', pluginName: 'Family', params };
        reminders.push(r);
        return r;
      },
      reminders: () => reminders,
      cancelReminder: (id) => { const r = reminders.find((x) => x.id === id); if (r) r.status = 'cancelled'; return r || null; },
    },
  };
}

test('a screen gets only what its plugin named', () => {
  cap.resetCapabilityLimits();
  const w = world();
  const plain = { id: 'family', name: 'Family' };
  assert.match(cap.runCapability(plain, { op: 'notify', title: 'Hi' }, w.deps).error, /didn't ask to show notifications/);
  assert.match(cap.runCapability(plain, { op: 'remind', reminder: { text: 'x', inMinutes: 5 } }, w.deps).error, /didn't ask to set reminders/);
  assert.match(cap.runCapability({ ...plain, capabilities: ['notify'] }, { op: 'reminders' }, w.deps).error, /reminders/);
  assert.match(cap.runCapability(plain, { op: 'run' }, w.deps).error, /Unknown/);
  assert.equal(w.shown.length + w.reminders.length, 0);
});

test('notify: clipped, rate-limited per plugin', () => {
  cap.resetCapabilityLimits();
  const w = world();
  const p = { id: 'family', name: 'Family', capabilities: ['notify'] };
  assert.ok(cap.runCapability(p, { op: 'notify', title: 'Bins', body: 'x'.repeat(500) }, w.deps).ok);
  assert.equal(w.shown[0][1].length, 240);
  assert.ok(cap.runCapability(p, { op: 'notify', body: 'only a body' }, w.deps).ok);
  assert.equal(w.shown[1][0], 'Family');
  assert.match(cap.runCapability(p, { op: 'notify' }, w.deps).error, /title or a body/);
  for (let i = 0; i < 4; i++) cap.runCapability(p, { op: 'notify', title: `n${i}` }, w.deps);
  assert.match(cap.runCapability(p, { op: 'notify', title: 'one more' }, w.deps).error, /Too many/);
  assert.equal(w.shown.length, cap.NOTIFY_PER_10_MIN);
  // another plugin has its own count; 10 minutes later it's free again
  assert.ok(cap.runCapability({ ...p, id: 'other' }, { op: 'notify', title: 'x' }, w.deps).ok);
  assert.ok(cap.runCapability(p, { op: 'notify', title: 'later' }, { ...w.deps, now: w.deps.now + 11 * 60_000 }).ok);
});

test('remind: only reminder params pass; the plugin lists and cancels only its own; capped', () => {
  cap.resetCapabilityLimits();
  const w = world();
  const p = { id: 'family', name: 'Family', capabilities: ['remind'] };
  const made = cap.runCapability(p, { op: 'remind', reminder: { text: 'Bins out', at: '2026-12-13 20:00', repeat: 'weekly', days: ['sun'], conversationId: 'conv-x', pluginId: 'someone-else' } }, w.deps);
  assert.ok(made.ok);
  assert.deepEqual(Object.keys(w.reminders[0].params).sort(), ['at', 'days', 'repeat', 'text']);
  assert.match(cap.runCapability(p, { op: 'remind', reminder: {} }, w.deps).error, /remind you about/);
  w.reminders.push({ id: 'mine', text: 'Your own', at: 1, status: 'scheduled' });
  const list = cap.runCapability(p, { op: 'reminders' }, w.deps).data;
  assert.deepEqual(list.map((x) => x.id), [made.data.id]);
  assert.match(cap.runCapability(p, { op: 'cancel', id: 'mine' }, w.deps).error, /No reminder of this plugin/);
  assert.equal(w.reminders.find((x) => x.id === 'mine').status, 'scheduled');
  assert.ok(cap.runCapability(p, { op: 'cancel', id: made.data.id }, w.deps).ok);
  assert.equal(cap.runCapability(p, { op: 'reminders' }, w.deps).data.length, 0);
  for (let i = 0; i < cap.MAX_PLUGIN_REMINDERS; i++) cap.runCapability(p, { op: 'remind', reminder: { text: `r${i}`, inMinutes: 5 } }, w.deps);
  assert.match(cap.runCapability(p, { op: 'remind', reminder: { text: 'too many', inMinutes: 5 } }, w.deps).error, /at most 30/);
});

test('calendar requests need the calendar capability and a name', () => {
  const P = require(require('path').join(__dirname, '..', 'dist-electron', 'engine', 'pluginCapabilities.js'));
  const plain = { id: 'p', name: 'Plain', capabilities: ['notify'] };
  const teams = { id: 'my-teams', name: 'My teams', capabilities: ['calendar'] };
  assert.equal(P.calendarRequest(teams, { op: 'notify' }), null);
  assert.match(P.calendarRequest(plain, { op: 'calendar.list' }).error, /calendar/);
  assert.deepEqual(P.calendarRequest(teams, { op: 'calendar.list' }), { op: 'list' });
  assert.match(P.calendarRequest(teams, { op: 'calendar.set', events: [] }).error, /name/);
  assert.deepEqual(P.calendarRequest(teams, { op: 'calendar.set', name: ' Blazers  games ', events: [1], color: '#c8102e' }), { op: 'set', name: 'Blazers games', events: [1], color: '#c8102e' });
  assert.deepEqual(P.calendarRequest(teams, { op: 'calendar.remove', name: 'Blazers games' }), { op: 'remove', name: 'Blazers games' });
  assert.ok(P.capabilityLines(['calendar'])[0].includes('calendars of its own'));
});

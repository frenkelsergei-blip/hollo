const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkParams, paramsPreview } = require('../dist-electron/engine/toolParams');

test('required fields, optional ones and type slips', () => {
  const schema = { minutes: 'number', label: 'string?' };
  assert.deepEqual(checkParams(schema, { minutes: '10', label: 'Pasta' }), { ok: true, params: { minutes: 10, label: 'Pasta' } });
  assert.equal(checkParams(schema, { label: 'Pasta' }).ok, false);
  assert.match(checkParams(schema, { label: 'Pasta' }).problem, /missing "minutes"/);
  assert.match(checkParams(schema, { minutes: 'ten' }).problem, /minutes must be a number/);
  assert.equal(checkParams({ untilHit: 'boolean?' }, { untilHit: 'yes' }).params.untilHit, true);
  assert.deepEqual(checkParams({ chats: 'string[] (chat ids or names)' }, { chats: 'Family, Work' }).params.chats, ['Family', 'Work']);
  assert.equal(checkParams({ request: 'string (in the user’s words)' }, {}).ok, false, 'a note in brackets does not make it optional');
});

test('common other names are accepted; placeholders and extra params pass', () => {
  assert.equal(checkParams({ text: 'string', at: 'string?' }, { title: 'Call mom', at: '09:00' }).params.text, 'Call mom');
  assert.equal(checkParams({ id: 'string (id or words of its text)' }, { text: 'bins' }).params.id, 'bins');
  assert.equal(checkParams({ collection: 'string', '<field>': 'value' }, { collection: 'bills', amount: 40 }).ok, true);
  assert.equal(checkParams(undefined, { anything: 1 }).ok, true);
  assert.equal(checkParams({ to: 'string', subject: 'string', text: 'string' }, { to: 'a@b.c', subject: 'Hi', text: '' }).ok, false);
});

test('approval cards show readable lines, not JSON', () => {
  assert.equal(paramsPreview({ entityId: 'light.kitchen', command: 'turn_on', brightness: 80, conversationId: 'c1' }), 'Entity Id: light.kitchen\nCommand: turn_on\nBrightness: 80');
});

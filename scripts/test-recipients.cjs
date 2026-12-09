const assert = require('node:assert/strict');
const { test } = require('node:test');
const { classifyRecipient, recipientNote } = require('../dist-electron/engine/recipients');

test('numbers and chat ids are addresses; names need a lookup; nothing is never a default', () => {
  assert.equal(classifyRecipient('+972 50-123-4567', 'whatsapp'), 'address');
  assert.equal(classifyRecipient('972501234567@s.whatsapp.net', 'whatsapp'), 'address');
  assert.equal(classifyRecipient('Dani', 'whatsapp'), 'name');
  assert.equal(classifyRecipient('דני', 'whatsapp'), 'name');
  assert.equal(classifyRecipient('', 'whatsapp'), 'missing');
  assert.equal(classifyRecipient(undefined, 'email'), 'missing');
  assert.equal(classifyRecipient('me', 'whatsapp'), 'self');
  assert.equal(classifyRecipient('לעצמי', 'whatsapp'), 'self');
  assert.equal(classifyRecipient('dani@example.com', 'email'), 'address');
  assert.equal(classifyRecipient('the accountant', 'email'), 'name');
});

test('the notes ask for what is missing, in the request language', () => {
  assert.match(recipientNote('missing', 'whatsapp', '', true), /למי לשלוח/);
  assert.match(recipientNote('name', 'email', 'Dani', false), /couldn't find a sure email address for "Dani"/);
});

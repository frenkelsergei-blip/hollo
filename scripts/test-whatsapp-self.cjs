const assert = require('node:assert/strict');
const { test } = require('node:test');
const mock = (p, exports) => { require.cache[require.resolve(p)] = { exports }; };
mock('../dist-electron/store', { getStore: () => ({ getState: () => ({ connectorConfigs: {}, conversations: [] }), updateState: () => undefined }) });
mock('../dist-electron/engine/codingJobs', { onJobFinished: () => undefined });
mock('../dist-electron/engine/telegramChat', { jobReport: () => '', toPlainText: (s) => s });
const { normalizeNumber, findSelfChat, requestOf, approvalOf } = require('../dist-electron/engine/whatsappSelf');

test('numbers: Israeli local form becomes international', () => {
  assert.equal(normalizeNumber('050-123 4567'), '972501234567');
  assert.equal(normalizeNumber('+972 50 123 4567'), '972501234567');
});

test('the self chat: by number, else the chat WhatsApp marks (You)', () => {
  const chats = [{ id: '972501111111@s.whatsapp.net', name: 'Dana' }, { id: '123@lid', name: 'Alex (You)' }, { id: 'x@g.us', name: 'Family', isGroup: true }];
  assert.equal(findSelfChat(chats, '050-1111111').name, 'Dana');
  assert.equal(findSelfChat(chats, '').id, '123@lid');
  assert.equal(findSelfChat(chats, '0529999999').id, '123@lid');
});

test('only messages that call Hollo are requests; its own answers never are', () => {
  const names = ['Orion', 'אוריון'];
  assert.equal(requestOf('אוריון, מה יש מחר ביומן?', names), 'מה יש מחר ביומן?');
  assert.equal(requestOf('היי אוריון תבנה לי X בפרויקט Y', names), 'תבנה לי X בפרויקט Y');
  assert.equal(requestOf('orion: weather?', names), 'weather?');
  assert.equal(requestOf('לקנות חלב', names), null);
  assert.equal(requestOf('אוריונה זה שם יפה', names), null);
  assert.equal(requestOf('🤖 אוריון: הנה התשובה', names), null);
});

test('yes / no for a waiting approval', () => {
  assert.equal(approvalOf('כן'), true);
  assert.equal(approvalOf('הולו, כן!'), true);
  assert.equal(approvalOf('no'), false);
  assert.equal(approvalOf('כן אבל קודם תבדוק'), null);
});

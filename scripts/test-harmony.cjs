// gpt-oss tool calls in its "harmony" form become the [[ORION_ACTION:…]] tags Hollo runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { stripThinking } = require(path.join(__dirname, '../dist-electron/engine/providers.js'));
const { extractAndStripActions } = require(path.join(__dirname, '../dist-electron/engine/actionExecutor.js'));

const read = (raw) => extractAndStripActions(stripThinking(raw));

test('a call named by its tool', () => {
  const { actions, cleanText } = read('<|channel|>commentary to=memory.search <|constrain|>json<|message|>{"query":"my work"}');
  assert.deepEqual(actions, [{ connector: 'memory', action: 'search', params: { query: 'my work' } }]);
  assert.equal(cleanText, '');
});

test('a call sent to ORION_ACTION with the whole tag inside', () => {
  const { actions } = read('<|channel|>commentary to=ORION_ACTION <|constrain|>json<|message|>{"connector":"weather","action":"get_weather","params":{"city":"חיפה"}}');
  assert.deepEqual(actions, [{ connector: 'weather', action: 'get_weather', params: { city: 'חיפה' } }]);
});

test('action= after a general recipient, and a functions. prefix', () => {
  assert.deepEqual(read('<|channel|>commentary to=orion action=memory.search <|constrain|>json<|message|>{"query":"Dani birthday"}').actions,
    [{ connector: 'memory', action: 'search', params: { query: 'Dani birthday' } }]);
  assert.deepEqual(read('<|channel|>commentary to=functions.mac_system.open_app<|message|>{"appName":"Spotify"}').actions,
    [{ connector: 'mac_system', action: 'open_app', params: { appName: 'Spotify' } }]);
});

test('reasoning and markers never reach the chat; plain answers are untouched', () => {
  const { actions, cleanText } = read('<|channel|>analysis<|message|>User wants a greeting.<|end|><|start|>assistant<|channel|>final<|message|>שלום! מה שלומך?');
  assert.deepEqual(actions, []);
  assert.equal(cleanText, 'שלום! מה שלומך?');
  assert.equal(stripThinking('15% of 240 is 36. {not json}'), '15% of 240 is 36. {not json}');
  assert.equal(read('Done [[ORION_ACTION:{"connector":"mac_system","action":"open_app","params":{"appName":"Spotify"}}]]').actions.length, 1);
});

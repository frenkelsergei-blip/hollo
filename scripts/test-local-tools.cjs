// Local models are asked for actions as a declared function, and their calls become Hollo's tags.
const test = require('node:test');
const assert = require('node:assert/strict');
const { declareActions, toolCallsToTags, collectToolCalls } = require('../dist-electron/engine/localTools.js');
const { extractAndStripActions } = require('../dist-electron/engine/actionExecutor.js');

const call = (name, args) => [{ function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }];
const read = (calls) => extractAndStripActions(toolCallsToTags(calls)).actions;
const LIST = [
  'fetch missing live data, emit ONE OR MORE tags using this EXACT JSON schema (connector name MUST NOT include a dot):',
  '[[ORION_ACTION:{"connector":"web_search","action":"search","params":{"query":"Arsenal next match"}}]]',
  'Available connectors & actions:',
  '- connector="weather", action="get_weather", params={"city":"Haifa"} — Live weather.',
  '- connector="calendar", action="move_event" {"event":"words"} | "cancel_event" {"event"} — Change an event.',
  'Only emit [[ORION_ACTION:...]] when performing an actual action.',
].join('\n');

test('a prompt that lists the tools gets the function, with the list written its way', () => {
  const out = declareActions([{ role: 'system', content: LIST }, { role: 'user', content: 'hi' }]);
  assert.equal(out.tools.length, 1);
  const sys = out.messages[0].content;
  assert.doesNotMatch(sys, /ORION_ACTION|connector="/);
  assert.match(sys, /hollo_action \{"tool":"web_search\.search","params":\{"query":"Arsenal next match"\}\}/);
  assert.match(sys, /- weather\.get_weather \{"city":"Haifa"\} — Live weather\./);
  assert.match(sys, /- calendar\.move_event \{"event":"words"\} \| calendar\.cancel_event \{"event"\}/);
  assert.deepEqual(out.messages[1], { role: 'user', content: 'hi' });
});

test('a prompt with no tool list is left alone', () => {
  assert.equal(declareActions([{ role: 'system', content: 'Sum up this group. Answer in JSON.' }, { role: 'user', content: 'Available connectors & actions:' }]), null);
});

test('calls become tags, in every form the models write them', () => {
  const want = [{ connector: 'reminders', action: 'remind_at', params: { text: 'לשלם', at: '2026-12-15 09:00' } }];
  const params = want[0].params;
  assert.deepEqual(read(call('hollo_action', { tool: 'reminders.remind_at', params })), want);
  assert.deepEqual(read(call('hollo_action', { tool: 'reminders.remind_at', params: JSON.stringify(params) })), want);
  assert.deepEqual(read(call('hollo_action', { tool: 'reminders.remind_at', ...params })), want);
  assert.deepEqual(read(call('reminders', { action: 'remind_at', params })), want);
  assert.deepEqual(read(call('functions.reminders.remind_at', params)), want);
  assert.deepEqual(read(call('hollo_action', { connector: 'reminders', action: 'remind_at', params })), want);
  assert.deepEqual(read(call('hollo_action', { tool: 'weather.get_weather', 'params={city': '"Haifa"}' })), [{ connector: 'weather', action: 'get_weather', params: { city: 'Haifa' } }]);
  assert.deepEqual(read(call('hollo_action', { tool: '"reminders.remind_at<|"|>}', params })), want);
  assert.deepEqual(read(call('hollo_action', { params: { ...params, tool: 'reminders.remind_at' } })), want);
  assert.deepEqual(read(call('hollo_action', { tool: 'mcp:my.server.do_it', params: {} })), [{ connector: 'mcp:my.server', action: 'do_it', params: {} }]);
});

test('a call that names no tool, or is not JSON, runs nothing', () => {
  assert.equal(toolCallsToTags(call('activity', { days: 1 })), '');
  assert.equal(toolCallsToTags(call('hollo_action', 'not json')), '');
  assert.equal(toolCallsToTags(undefined), '');
});

test('a streamed call arrives in pieces', () => {
  const calls = [];
  collectToolCalls(calls, [{ index: 0, function: { name: 'hollo_action', arguments: '' } }]);
  collectToolCalls(calls, [{ index: 0, function: { arguments: '{"tool":"weather.get_weather",' } }]);
  collectToolCalls(calls, undefined);
  collectToolCalls(calls, [{ index: 0, function: { arguments: '"params":{"city":"Haifa"}}' } }]);
  assert.deepEqual(read(calls), [{ connector: 'weather', action: 'get_weather', params: { city: 'Haifa' } }]);
});

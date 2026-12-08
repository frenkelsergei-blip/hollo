const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  parseCodingIntent, matchProject, parseAgentLine, buildAgentArgs, branchName, consonantSkeleton, describeToolUse,
} = require('../dist-electron/engine/codingAgents');

const projects = [
  { folder: 'home-helper', title: 'Orion — personal assistant', path: '/p/home-helper' },
  { folder: 'living-users', path: '/p/living-users' },
  { folder: 'pantrypal', title: 'PantryPal', path: '/p/pantrypal' },
];

test('a build request naming a project and an agent becomes a job', () => {
  const i = parseCodingIntent('תבנה לי מסך הגדרות חדש בפרויקט pantrypal עם קודקס', projects);
  assert.equal(i.project.folder, 'pantrypal');
  assert.equal(i.tool, 'codex');
});

test('the project can be named in Hebrew letters', () => {
  assert.equal(matchProject('תוסיף כפתור באוריון', projects)?.folder, 'home-helper');
  assert.equal(consonantSkeleton('אוריון'), consonantSkeleton('Orion'));
});

test('the product name from the README counts', () => {
  const i = parseCodingIntent('Fix the login bug in Orion with Claude Code', projects);
  assert.equal(i.project.folder, 'home-helper');
  assert.equal(i.tool, 'claude');
});

test('naming the agent without a known project still asks which project', () => {
  const i = parseCodingIntent('build me a landing page with codex', projects);
  assert.equal(i.project, null);
  assert.equal(i.tool, 'codex');
});

test('ordinary chat is not a coding job', () => {
  assert.equal(parseCodingIntent('מה מזג האוויר מחר?', projects), null);
  assert.equal(parseCodingIntent('what does claude think about the weather', projects), null);
  assert.equal(parseCodingIntent('I had a great project meeting today', projects), null);
});

test('Claude Code stream: session, steps, text and the result', () => {
  const ev = [
    '{"type":"system","subtype":"init","session_id":"s1"}',
    '{"type":"assistant","message":{"content":[{"type":"text","text":"Looking at it"},{"type":"tool_use","name":"Edit","input":{"file_path":"/x/src/App.tsx"}}]}}',
    '{"type":"result","subtype":"success","is_error":false,"result":"Done: added it","total_cost_usd":0.12,"session_id":"s1"}',
  ].flatMap((l) => parseAgentLine('claude', l));
  assert.deepEqual(ev[0], { kind: 'session', id: 's1' });
  assert.deepEqual(ev[1], { kind: 'text', text: 'Looking at it' });
  assert.deepEqual(ev[2], { kind: 'step', text: 'Edit src/App.tsx' });
  const done = ev.find((e) => e.kind === 'done');
  assert.equal(done.text, 'Done: added it');
  assert.equal(done.costUsd, 0.12);
  assert.equal(done.error, undefined);
});

test('Codex stream: thread, commands, files and failure', () => {
  const ev = [
    '{"type":"thread.started","thread_id":"t9"}',
    '{"type":"item.completed","item":{"type":"command_execution","command":"npm test","exit_code":1}}',
    '{"type":"item.completed","item":{"type":"file_change","changes":[{"path":"a/b/c.ts","kind":"update"}]}}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"All good"}}',
    '{"type":"turn.failed","error":{"message":"quota"}}',
  ].flatMap((l) => parseAgentLine('codex', l));
  assert.deepEqual(ev[0], { kind: 'session', id: 't9' });
  assert.equal(ev[1].text, 'Run npm test (exit 1)');
  assert.equal(ev[2].text, 'Edit b/c.ts');
  assert.equal(ev[3].text, 'All good');
  assert.equal(ev[4].error, 'quota');
  assert.deepEqual(parseAgentLine('codex', 'not json'), []);
});

test('commands: resume and safe defaults', () => {
  const c = buildAgentArgs('claude', { prompt: 'p', workdir: '/w', resumeId: 's1' });
  assert.ok(c.includes('--resume') && c.includes('s1'));
  assert.equal(c[c.indexOf('--permission-mode') + 1], 'acceptEdits');
  assert.ok(!c.join(' ').includes('dangerously'));
  const x = buildAgentArgs('codex', { prompt: 'p', workdir: '/w', resumeId: 't9' });
  assert.deepEqual(x.slice(0, 6), ['exec', '--json', '--sandbox', 'workspace-write', '-C', '/w']);
  assert.ok(x.indexOf('resume') > x.indexOf('-C'));
  assert.equal(x.at(-1), 'p');
  const a = buildAgentArgs('antigravity', { prompt: 'p', workdir: '/w' });
  assert.ok(!a.includes('--dangerously-skip-permissions'));
  assert.ok(buildAgentArgs('antigravity', { prompt: 'p', workdir: '/w', allowAll: true }).includes('--dangerously-skip-permissions'));
});

test('branch names are short and git-friendly', () => {
  const b = branchName('Add a dark mode toggle to settings', new Date(2026, 11, 7, 9, 5));
  assert.equal(b, 'orion/dark-mode-toggle-settings-1207-0905');
  assert.match(branchName('תבנה לי משהו'), /^orion\/job-\d{4}-\d{4}$/);
  assert.equal(describeToolUse('Bash', { command: 'npm   run  build' }), 'Run npm run build');
});

test('plugin workshop jobs may read the web to check their API; other jobs may not', () => {
  const { buildAgentArgs } = require('../dist-electron/engine/codingAgents');
  const tools = (o) => buildAgentArgs('claude', { prompt: 'x', workdir: '/w', ...o })[buildAgentArgs('claude', { prompt: 'x', workdir: '/w', ...o }).indexOf('--allowedTools') + 1];
  assert.ok(!/WebFetch|curl/.test(tools({})));
  assert.ok(/WebFetch/.test(tools({ allowWeb: true })) && /Bash\(curl \*\)/.test(tools({ allowWeb: true })));
});

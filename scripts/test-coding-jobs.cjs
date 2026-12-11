// A coding job end to end with a stand-in agent: worktree on a new branch, live steps, the agent's
// summary, Hollo committing what was left, the change list, and continuing the same session.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-jobs-'));
process.env.HOME = tmp; // worktrees go under ~/.hollo
process.env.USERPROFILE = tmp; // (os.homedir() reads this one on Windows)
const projectsDir = path.join(tmp, 'projects');
const repo = path.join(projectsDir, 'demo');
fs.mkdirSync(repo, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf-8' }).trim();
git('init', '-q', '-b', 'main');
git('config', 'user.email', 't@example.com');
git('config', 'user.name', 'T');
fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n');
git('add', '.');
git('commit', '-qm', 'init');

// The stand-in "claude": prints Claude Code's stream-json and writes a file in its folder
const fake = path.join(tmp, 'fake-claude.js');
fs.writeFileSync(fake, `#!/usr/bin/env node
const fs = require('fs');
const resumed = process.argv.includes('--resume');
if (process.argv[process.argv.indexOf('--model') + 1] !== 'sonnet' ||
    process.argv[process.argv.indexOf('--effort') + 1] !== 'high') process.exit(9);
fs.writeFileSync(resumed ? 'second.txt' : 'feature.txt', 'made by the agent\\n');
const out = (o) => console.log(JSON.stringify(o));
out({ type: 'system', subtype: 'init', session_id: 'sess-1' });
out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: process.cwd() + '/feature.txt' } }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: resumed ? 'Second turn done' : 'Added the feature', total_cost_usd: 0.01, session_id: 'sess-1' });
`);
fs.chmodSync(fake, 0o755);

let state = {
  brain: { projectsFolder: projectsDir, folder: path.join(tmp, 'brain'), includedLocalProjects: ['demo'] },
  credentials: { claudeCliPath: fake, codexCliPath: '', lmstudioUrl: '' },
  connectorConfigs: {},
  conversations: [{ id: 'c1', messages: [], updatedAt: 0 }],
  activeConversationId: 'c1',
  codingJobs: [],
};
const store = { getState: () => state, updateState: (fn) => { fn(state); return state; } };
require.cache[require.resolve('../dist-electron/store')] = { exports: { getStore: () => store } };
require.cache[require.resolve('../dist-electron/engine/providers')] = { exports: {
  buildExecEnv: () => process.env,
  resolveCliBinary: (preferred, fallbacks) => (preferred && fs.existsSync(preferred) ? preferred : (fallbacks.includes('claude') ? null : null)),
} };

const jobs = require('../dist-electron/engine/codingJobs');
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out');
};

test('a job runs on its own branch and reports back', async () => {
  const r = await jobs.startJob({ project: 'demo', task: 'Add the feature', tool: 'claude', model: 'sonnet', reasoningEffort: 'high', conversationId: 'c1' });
  assert.equal(r.ok, true, r.summary);
  const job = state.codingJobs[0];
  assert.match(job.branch, /^orion\/feature-/);
  assert.ok(job.workdir.startsWith(path.join(tmp, '.hollo', 'worktrees')));
  await waitFor(() => state.codingJobs[0].status !== 'running');
  const done = state.codingJobs[0];
  assert.equal(done.status, 'done', JSON.stringify(done.steps));
  assert.equal(done.summary, 'Added the feature');
  assert.equal(done.sessionId, 'sess-1');
  assert.equal(done.model, 'sonnet');
  assert.equal(done.reasoningEffort, 'high');
  assert.match(done.changes, /1 file changed/);
  assert.ok(done.steps.some((s) => s.text === 'Write feature.txt' || s.text.startsWith('Write')));
  // the user's folder is untouched; the work is a commit on the job's branch
  assert.equal(fs.existsSync(path.join(repo, 'feature.txt')), false);
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.match(git('log', '-1', '--format=%s', done.branch), /^Hollo job: Add the feature/);
  // the chat shows it
  const msg = state.conversations[0].messages.find((m) => m.id === done.messageId);
  assert.equal(msg.codingJob.status, 'done');

  const c = jobs.continueJob(done.id, 'Now add a second file');
  assert.equal(c.ok, true);
  await waitFor(() => state.codingJobs[0].status !== 'running');
  assert.equal(state.codingJobs[0].summary, 'Second turn done');
  assert.equal(state.codingJobs[0].turns, 2);
  assert.match(state.codingJobs[0].changes, /2 files changed/);

  const rm = await jobs.removeWorktree(done.id);
  assert.equal(rm.ok, true, rm.summary);
  assert.equal(fs.existsSync(done.workdir), false);
  assert.ok(git('branch', '--list', done.branch).includes(done.branch));
});

test('a second job on a busy project, or an unknown project, is refused', async () => {
  state.codingJobs.unshift({ ...state.codingJobs[0], id: 'job-busy', status: 'running' });
  const busy = await jobs.startJob({ project: 'demo', task: 'x', tool: 'claude' });
  assert.equal(busy.ok, false);
  state.codingJobs.shift();
  const missing = await jobs.startJob({ project: 'nope', task: 'x', tool: 'claude' });
  assert.equal(missing.ok, false);
});

test('jobs cut off by a quit are marked stopped', () => {
  state.codingJobs.unshift({ ...state.codingJobs[0], id: 'job-old', status: 'running', steps: [] });
  jobs.markInterruptedJobs();
  assert.equal(state.codingJobs[0].status, 'stopped');
});

test('Projects reports current Git status with untracked directories grouped', async () => {
  const original = await jobs.listProjects();
  assert.deepEqual(original.projects[0].localChanges, []);
  fs.appendFileSync(path.join(repo, 'README.md'), 'More detail\n');
  fs.mkdirSync(path.join(repo, 'drafts'));
  fs.writeFileSync(path.join(repo, 'drafts', 'one.md'), 'One');
  fs.writeFileSync(path.join(repo, 'drafts', 'two.md'), 'Two');
  const refreshed = await jobs.listProjects();
  assert.deepEqual(refreshed.projects[0].localChanges, [' M README.md', '?? drafts/']);
  assert.equal(refreshed.projects[0].changedFiles, 2);
});

test('asking with a local model reports local unavailability without a cloud fallback', async (t) => {
  const routerPath = require.resolve('../dist-electron/engine/modelRouter');
  const prior = require.cache[routerPath];
  let material;
  require.cache[routerPath] = { exports: {
    quickLocalComplete: async (_state, _system, context) => { material = context; return null; },
    quickComplete: async () => assert.fail('A local project question must not fall back to cloud'),
  } };
  t.after(() => {
    if (prior) require.cache[routerPath] = prior;
    else delete require.cache[routerPath];
  });
  const result = await jobs.askProject('demo', 'What is this project?', 'local');
  assert.equal(result.ok, false);
  assert.match(result.answer, /No local model answered/);
  assert.match(material, /Question: What is this project\?/);
});

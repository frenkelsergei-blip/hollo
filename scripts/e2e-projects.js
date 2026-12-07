/**
 * End-to-end check of Projects + coding jobs + deep research inside Electron, on a COPY of your
 * settings and a throwaway demo project (your real projects are not touched).
 *
 *   mkdir -p /tmp/orion-e2e && cp ~/Library/Application\ Support/orion-personal-assistant/orion-state.json /tmp/orion-e2e/
 *   npm run build:electron && E2E_DATA=/tmp/orion-e2e ./node_modules/.bin/electron scripts/e2e-projects.js
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
app.setName('orion-personal-assistant');
app.setPath('userData', process.env.E2E_DATA || '/tmp/orion-e2e');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

app.whenReady().then(async () => {
  try {
    const { getStore } = require(path.join(ROOT, 'dist-electron/store.js'));
    const { executeConnectorAction } = require(path.join(ROOT, 'dist-electron/connectors/registry.js'));
    const jobs = require(path.join(ROOT, 'dist-electron/engine/codingJobs.js'));
    const deep = require(path.join(ROOT, 'dist-electron/engine/deepResearch.js'));
    const store = getStore();

    // 1. Your real projects folder: list (read-only)
    const real = await executeConnectorAction('projects', 'list_projects', { refresh: true });
    check('list your projects', real.ok && real.data.projects.length > 0, real.summary);
    if (real.ok) {
      const d = real.data;
      check('GitHub repos via gh', !d.githubError, d.githubError || `${d.githubOnly.length} only on GitHub`);
      check('agents found', d.tools.claude || d.tools.codex, JSON.stringify(d.tools));
      const top = d.projects.slice(0, 5).map((p) => `${p.name} [${p.branch || '-'}${p.changedFiles ? `, ${p.changedFiles} uncommitted` : ''}${p.github ? ', GitHub' : ''}]`);
      results.push(`      top projects: ${top.join(' · ')}`);
    }

    // 2. A throwaway demo project for questions and a real job
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orion-e2e-'));
    const repo = path.join(tmp, 'demo-app');
    fs.mkdirSync(repo);
    const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf-8' }).trim();
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'README.md'), '# Demo App\nA tiny calculator library.\n');
    fs.writeFileSync(path.join(repo, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'demo-app', scripts: { test: 'node test.js' } }, null, 2));
    fs.writeFileSync(path.join(repo, 'test.js'), "const c = require('./calc'); if (c.add(2, 3) !== 5) throw new Error('add'); console.log('ok');\n");
    git('add', '.');
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init'], { cwd: repo });
    store.updateState((d) => {
      d.brain.projectsFolder = tmp;
    });

    const askLocal = await executeConnectorAction('projects', 'ask_project', { project: 'demo-app', question: 'מה הפרויקט הזה עושה?', via: 'local' });
    check('ask (local model)', askLocal.ok, askLocal.summary.slice(0, 160).replace(/\n/g, ' '));
    const askClaude = await executeConnectorAction('projects', 'ask_project', { project: 'demo-app', question: 'Which functions does calc.js export?', via: 'claude' });
    check('ask (Claude reads the code)', askClaude.ok && /add/.test(askClaude.summary), askClaude.summary.slice(0, 160).replace(/\n/g, ' '));

    // 3. A real coding job with Claude Code on Haiku (cheap)
    store.updateState((d) => {
      d.connectorConfigs.projects = { ...(d.connectorConfigs.projects || {}) };
    });
    const started = await jobs.startJob({ project: 'demo-app', task: 'Add a multiply(a, b) function to calc.js and a test for it in test.js. Run npm test.', tool: 'claude' });
    check('start a job', started.ok, started.summary);
    if (started.ok) {
      const end = Date.now() + 6 * 60 * 1000;
      while (Date.now() < end && ['running', 'starting'].includes(store.getState().codingJobs.find((j) => j.id === started.job.id).status)) {
        await new Promise((r) => setTimeout(r, 2000));
      }
      const job = store.getState().codingJobs.find((j) => j.id === started.job.id);
      check('job finished', job.status === 'done', `${job.status} in ${Math.round(((job.endedAt || Date.now()) - job.startedAt) / 1000)} s${job.costUsd ? `, $${job.costUsd.toFixed(3)}` : ''}`);
      check('job made a commit on its branch', /file/.test(job.changes || ''), (job.changes || '').split('\n')[0]);
      check('project folder untouched', !fs.readFileSync(path.join(repo, 'calc.js'), 'utf-8').includes('multiply'));
      const wt = fs.existsSync(path.join(job.workdir, 'calc.js')) ? fs.readFileSync(path.join(job.workdir, 'calc.js'), 'utf-8') : '';
      check('multiply exists in the job folder', /multiply/.test(wt));
      results.push(`      steps: ${job.steps.map((s) => s.text).slice(-6).join(' | ').slice(0, 400)}`);
      results.push(`      summary: ${(job.summary || '').replace(/\s+/g, ' ').slice(0, 300)}`);
      const cont = jobs.continueJob(job.id, 'Also add a subtract(a, b) function with a test.');
      check('continue the job', cont.ok, cont.summary);
      const end2 = Date.now() + 5 * 60 * 1000;
      while (Date.now() < end2 && store.getState().codingJobs.find((j) => j.id === job.id).status === 'running') await new Promise((r) => setTimeout(r, 2000));
      const after = store.getState().codingJobs.find((j) => j.id === job.id);
      check('second round done', after.status === 'done' && after.turns === 2, `${after.status}, ${(after.changes || '').split('\n')[0]}`);
      const rm = await jobs.removeWorktree(job.id);
      check('clean up the job folder', rm.ok, rm.summary);
    }

    // 4. Deep research (Haiku)
    const t0 = Date.now();
    const r = await deep.deepResearch(store.getState(), 'תחקור לעומק: מה שער הדולר היציג היום?');
    check('deep research', r.ok && r.sources.length > 0, `${Math.round((Date.now() - t0) / 1000)} s, ${r.sources.length} sources: ${(r.text || r.error || '').replace(/\s+/g, ' ').slice(0, 200)}`);

    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (err) {
    check('script', false, err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : String(err));
  }
  console.log(`\n===== Orion e2e =====\n${results.join('\n')}\n=====================`);
  app.exit(0);
});

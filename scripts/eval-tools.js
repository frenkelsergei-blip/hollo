/**
 * Tool-choice evaluation: does each model pick the right tool for everyday requests?
 * Sends every case in scripts/tool-eval-cases.json with Hollo's real tool instructions (built from
 * your settings) to each model, and checks the first action tag it writes. Nothing is run: the
 * tags are only read.
 *
 * Run (uses a COPY of your settings, never the live file):
 *   mkdir -p /tmp/hollo-eval && cp ~/Library/Application\ Support/orion-personal-assistant/orion-state.json /tmp/hollo-eval/
 *   npm run build:electron && EVAL_DATA=/tmp/hollo-eval ./node_modules/.bin/electron scripts/eval-tools.js
 * EVAL_MODELS=lmstudio:gemma-3-12b,claude:haiku picks models by id (default: every enabled model,
 * local first). EVAL_CASES=holdout runs the second set (never used while changing prompts).
 * EVAL_DIST=<folder> tests another build. EVAL_ONLY=3,7 runs some cases. EVAL_OUT=/tmp/tools.json writes the rows.
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const DIST = path.resolve(ROOT, process.env.EVAL_DIST || 'dist-electron');
const { cases } = require(process.env.EVAL_CASES === 'holdout' ? './tool-eval-cases-holdout.json' : './tool-eval-cases.json');

app.setName('orion-personal-assistant');
app.setPath('userData', process.env.EVAL_DATA || '/tmp/hollo-eval');

function grade(c, actions) {
  const first = actions[0];
  if (!c.expect.length) return first ? { ok: false, why: `called ${first.connector}.${first.action}` } : { ok: true };
  if (!first) return { ok: false, why: 'no tool' };
  const name = `${first.connector}.${first.action}`;
  if (!c.expect.includes(name)) return { ok: false, why: `called ${name}` };
  for (const [k, re] of Object.entries(c.params || {})) {
    if (!c.expect[0] || name !== c.expect[0]) continue; // params are checked on the main expected tool only
    const v = first.params?.[k];
    if (v === undefined || !new RegExp(re, 'i').test(typeof v === 'string' ? v : JSON.stringify(v))) return { ok: false, why: `${k}=${JSON.stringify(v)}` };
  }
  for (const [k, day] of Object.entries(c.weekday || {})) {
    const d = new Date(`${String(first.params?.[k] || '').slice(0, 10)}T12:00`);
    if (d.getDay() !== day) return { ok: false, why: `wrong day: ${k}=${JSON.stringify(first.params?.[k])}` };
  }
  return { ok: true };
}

// What the local server really sent back, before Hollo reads it: an empty answer in Hollo may be a
// tool call or reasoning in another field of the reply
let lastReply = null;
const realFetch = globalThis.fetch;
const bodies = [];
globalThis.fetch = async (...args) => {
  // EVAL_BODIES=/path.json: keeps the exact requests Hollo sent, to replay them for timing
  if (process.env.EVAL_BODIES && /\/v1\/chat\/completions/.test(String(args[0]))) try { bodies.push(JSON.parse(args[1].body)); } catch {}
  const res = await realFetch(...args);
  if (/\/v1\/chat\/completions/.test(String(args[0]))) {
    lastReply = await res.clone().json().then((j) => ({ finish: j?.choices?.[0]?.finish_reason, message: j?.choices?.[0]?.message, usage: j?.usage }), () => null);
  }
  return res;
};

app.whenReady().then(async () => {
  const { getStore } = require(path.join(DIST, 'store.js'));
  const { buildAgentToolInstructions, extractAndStripActions } = require(path.join(DIST, 'engine/actionExecutor.js'));
  const { localZoneText } = require(path.join(DIST, 'engine/modelRouter.js'));
  const { invokeModel } = require(path.join(DIST, 'engine/providers.js'));
  const alignDays = fs.existsSync(path.join(DIST, 'engine/actionDays.js')) ? require(path.join(DIST, 'engine/actionDays.js')).alignToRequestedDay : null;
  const state = getStore().getState();
  const wanted = (process.env.EVAL_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const local = (m) => /^(lmstudio|ollama)/.test(m.provider || m.id);
  const models = (wanted.length ? wanted.map((id) => state.models.find((m) => m.id === id)).filter(Boolean) : state.models.filter((m) => m.enabled !== false))
    .sort((a, b) => Number(local(b)) - Number(local(a)));
  if (!models.length) {
    console.log('No models: set EVAL_MODELS to model ids from your settings.');
    return app.quit();
  }
  const only = (process.env.EVAL_ONLY || '').split(',').map(Number).filter((n) => n > 0);
  const picked = cases.map((c, i) => ({ ...c, n: i + 1 })).filter((c) => !only.length || only.includes(c.n));
  const now = new Date();
  const clock = `Current local date & time: ${now.toLocaleString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })} (${localZoneText(now)})`;
  // EVAL_ORDER=late: the clock after the tool list, as Hollo sends it from Dec 15 on (the prompt cache survives the minute)
  const late = process.env.EVAL_ORDER === 'late';
  // EVAL_ORDER=user: the clock with the message, as Hollo sends it from Dec 15 on
  const inTurn = process.env.EVAL_ORDER === 'user';
  const system = [
    `You are ${state.assistantName || 'Hollo'}, the user's personal assistant.`,
    late || inTurn ? '' : clock,
    buildAgentToolInstructions(state),
    late ? clock : '',
  ].filter(Boolean).join('\n\n');

  const rows = [];
  for (const model of models) {
    let pass = 0;
    console.log(`\n=== ${model.id} ===`);
    for (const c of picked) {
      const t = Date.now();
      lastReply = null;
      let text = '';
      try {
        const r = await invokeModel(model, [{ role: 'system', content: system }, { role: 'user', content: inTurn ? `[From Hollo, not written by the user]\n${clock}\n\n[The user's message]\n${c.say}` : c.say }], state.credentials, [], 'low');
        text = r.text || '';
      } catch (e) {
        text = `ERROR ${e instanceof Error ? e.message : String(e)}`;
      }
      const { actions } = extractAndStripActions(text);
      // What Hollo does with them before they run: the day you named wins (builds from Dec 15 on)
      if (alignDays && !process.env.EVAL_RAW) for (const a of actions) alignDays(a.params, c.say, new Date());
      const g = text.startsWith('ERROR') ? { ok: false, why: text.slice(0, 120) } : grade(c, actions);
      if (g.ok) pass += 1;
      const got = actions.map((a) => `${a.connector}.${a.action} ${JSON.stringify(a.params || {})}`).join(' | ') || '(no tool)';
      rows.push({ reply: lastReply, text: text.slice(0, 600), model: model.id, n: c.n, say: c.say, ok: g.ok, why: g.why, got, secs: Math.round((Date.now() - t) / 100) / 10 });
      console.log(`${g.ok ? 'PASS' : 'FAIL'} ${String(c.n).padStart(2)} ${c.say}\n        ${got.slice(0, 220)}${g.ok ? '' : `\n        → ${g.why}; expected ${c.expect.join(' or ') || 'no tool'}`}`);
    }
    console.log(`RESULT ${model.id}: ${pass}/${picked.length}`);
  }
  if (process.env.EVAL_OUT) fs.writeFileSync(process.env.EVAL_OUT, JSON.stringify(rows, null, 2));
  if (process.env.EVAL_BODIES) fs.writeFileSync(process.env.EVAL_BODIES, JSON.stringify(bodies));
  app.exit(0); // quit() can hang on the store
});

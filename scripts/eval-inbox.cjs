/**
 * How well does each local model read group messages and tell which chats wait for an answer?
 * Runs Hollo's real inbox scan (electron/private/inbox.ts) on the invented chats in
 * eval-cases-inbox.cjs, with the clock set to each case's day, and checks the cards that come out.
 * Your settings, your chats and the running Hollo are not touched.
 *
 *   npm run build:electron && EVAL_MODELS=qwen/qwen3.5-9b,google/gemma-4-12b node scripts/eval-inbox.cjs
 *
 * EVAL_SPLIT=dev|test|all (default all)   EVAL_TASK=groups|replies|all   EVAL_ONLY=d1,t4
 * EVAL_URL=http://127.0.0.1:1234 (LM Studio or any OpenAI-style server on this computer)
 * EVAL_REPEAT=3 (asks every case again)   EVAL_OUT=/path/rows.json
 * EVAL_CASES=/private/file.cjs: your own examples, same shape, kept out of the repo
 * EVAL_QUIET=1: only ids and scores, no message text on screen (for real messages)
 * EVAL_DUMP=/path/prompts.json: asks no model, only writes the prompts Hollo would send (to prepare training data)
 * EVAL_DIST=/path: another build of Hollo (tsc -p tsconfig.electron.json --outDir /path), to compare two versions
 * Change a prompt while looking at "dev"; "test" only tells whether the change really helped.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const URL_BASE = process.env.EVAL_URL || 'http://127.0.0.1:1234';
if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(URL_BASE)) throw new Error('EVAL_URL must be on this computer');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-eval-'));
const load = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') {
    const fn = new Proxy(function () {}, { get: () => () => {}, construct: () => ({ on() {}, show() {} }) });
    const app = { getPath: () => dir, getAppPath: () => dir, getName: () => 'eval', getVersion: () => '0', isPackaged: false, on() {}, whenReady: () => Promise.resolve() };
    return new Proxy({}, { get: (_t, k) => (k === 'app' ? app : k === 'safeStorage' ? { isEncryptionAvailable: () => false } : fn) });
  }
  return load.call(this, req, ...rest);
};
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

// The clock of the case; real time is kept for timing
const RealDate = Date;
let fixed = 0;
global.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(fixed || RealDate.now()); }
  static now() { return fixed || RealDate.now(); }
};
const at = (s) => new RealDate(s.replace(' ', 'T') + ':00').getTime();

const ROOT = path.resolve(process.env.EVAL_DIST || path.join(__dirname, '..', 'dist-electron'));
const router = require(path.join(ROOT, 'engine/modelRouter.js'));
const { stripThinking } = require(path.join(ROOT, 'engine/providers.js'));
const { getStore } = require(path.join(ROOT, 'store.js'));
const inbox = require(path.join(ROOT, 'private/inbox.js'));

let model = '';
// EVAL_BODIES=/path.json: keeps the exact requests, to replay them for timing
const bodies = [];
const sent = (b) => { if (process.env.EVAL_BODIES) bodies.push(b); return b; };
process.on('exit', () => { if (process.env.EVAL_BODIES) fs.writeFileSync(process.env.EVAL_BODIES, JSON.stringify(bodies)); });
let calls = [];
router.quickLocalComplete = async (_state, system, user, timeoutMs = 12000, temperature) => {
  if (process.env.EVAL_DUMP) { calls.push({ system, user, text: '{"items":[]}', secs: 0 }); return '{"items":[]}'; }
  const t = performance.now();
  const effort = process.env.EVAL_EFFORT || 'none';
  let text = null;
  let error;
  // Too little free memory at this moment says nothing about the model: wait and ask again (counted as an error)
  for (let tries = 0; tries < 6 && text === null; tries++) try {
    if (tries) await new Promise((r) => setTimeout(r, 5000));
    const res = await fetch(`${URL_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // A wrong turn can loop for minutes: the cap is far above any good answer
      body: JSON.stringify(sent({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: temperature ?? 0.7, reasoning_effort: effort, max_tokens: 2500 })),
      signal: AbortSignal.timeout(Math.max(timeoutMs, 120000)),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(JSON.stringify(body).slice(0, 200));
    text = stripThinking(body.choices?.[0]?.message?.content || '') || null;
    if (!text) break;
  } catch (e) { error = String(e.message || e); if (!/memory/i.test(error)) break; }
  calls.push({ system, user, text, error, secs: (performance.now() - t) / 1000 });
  return text;
};

async function scan(chat, msgs, now, watched) {
  fixed = at(now);
  const store = getStore();
  store.updateState((d) => {
    d.privacy = { ...d.privacy, whatsappEnabled: true, telegramEnabled: false, watchedGroups: watched ? [chat.id] : [], importantChats: [], offChats: [], pickChannels: [], replyPaused: false, replyReminders: { whatsapp: 'everyone' }, replyNudgeHours: 3, notify: false, mailInbox: false };
    d.inbox = { ...d.inbox, chats: [], items: [], groupCursor: { [chat.id]: fixed - 4 * 86400_000 }, groupScanVersion: 99 };
  });
  const last = msgs[msgs.length - 1];
  inbox.setTestSources([{
    id: 'whatsapp', label: 'WhatsApp',
    access: async () => ({ status: 'ok', detail: '' }),
    readChats: async () => [{ ...chat, source: 'whatsapp', unread: 0, lastAt: last.at, lastFromMe: last.fromMe }],
    readMessages: async (_id, o = {}) => msgs.filter((x) => x.at > (o.sinceMs || 0)),
  }]);
  await inbox.scanPrivateInbox({ notify: false, byYou: true });
  const items = store.getState().inbox.items;
  fixed = 0;
  return items;
}

const dayOf = (i) => i.event?.date || i.due || null;
const textOf = (i) => [i.title, i.detail, ...(i.bring || [])].join('\n');
const fits = (w, i) => [].concat(w.day).includes(dayOf(i)) && w.about.test(textOf(i));

/** found: the right cards that came; bring: share of the things named; extra: false alarms */
function gradeGroup(c, items) {
  const left = [...items];
  let found = 0, things = 0, named = 0;
  const why = [];
  for (const w of c.want) {
    things += (w.bring || []).length;
    const k = left.findIndex((i) => fits(w, i));
    if (k < 0) { why.push(`missing ${[].concat(w.day)[0]} ${w.about}`); continue; }
    found += 1;
    const [card] = left.splice(k, 1);
    for (const b of w.bring || []) b.test(textOf(card)) ? (named += 1) : why.push(`not named ${b}`);
    for (const n of w.not || []) if (n.test([card.title, ...(card.bring || []).map((b) => `להביא ${b}`)].join('\n'))) why.push(`told not to: ${n}`);
  }
  const extra = left.filter((i) => !(c.maybe || []).some((w) => fits(w, i)));
  for (const i of extra) why.push(`extra: ${dayOf(i)} ${i.title}`);
  return { ok: !why.length, want: c.want.length, found, things, named, extra: extra.length, why };
}

(async () => {
  const cases = { groups: [], replies: [] };
  for (const f of process.env.EVAL_CASES ? process.env.EVAL_CASES.split(',') : ['./eval-cases-inbox.cjs']) {
    const c = require(f.startsWith('.') ? f : path.resolve(f));
    cases.groups.push(...(c.groups || []));
    cases.replies.push(...(c.replies || []).map((r, i) => ({ id: `r${i + 1}`, split: r[0], answer: r[1], lines: r[2] })));
  }
  const split = process.env.EVAL_SPLIT || 'all';
  const task = process.env.EVAL_TASK || 'all';
  const only = (process.env.EVAL_ONLY || '').split(',').filter(Boolean);
  const take = (c) => (split === 'all' || c.split === split) && (!only.length || only.includes(c.id));
  const quiet = Boolean(process.env.EVAL_QUIET);
  const rows = [];
  if (process.env.EVAL_DUMP) {
    for (const c of cases.groups.filter(take)) {
      calls = [];
      await scan({ id: 'g1@g.us', name: c.chat, isGroup: true }, c.msgs.map((x) => ({ at: at(x.at), sender: x.from, fromMe: false, text: x.text })), c.now, true);
      const seen = new Set();
      for (const { system, user } of calls) if (!seen.has(user)) { seen.add(user); rows.push({ id: c.id, system, user }); }
    }
    fs.writeFileSync(process.env.EVAL_DUMP, JSON.stringify(rows, null, 1));
    console.log(`${rows.length} prompts`);
    process.exit(0);
  }
  for (model of (process.env.EVAL_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    console.log(`\n=== ${model} ===`);
    // Loading the model is not part of the timing
    await router.quickLocalComplete(null, 'Answer OK.', 'OK?', 180000);
    for (let round = 1; round <= Number(process.env.EVAL_REPEAT || 1); round++) {
      if (task !== 'replies') for (const c of cases.groups.filter(take)) {
        calls = [];
        const items = await scan({ id: 'g1@g.us', name: c.chat, isGroup: true }, c.msgs.map((x) => ({ at: at(x.at), sender: x.from, fromMe: false, text: x.text })), c.now, true);
        const g = gradeGroup(c, items);
        const errors = calls.filter((x) => x.error).length;
        rows.push({ task: 'groups', model, round, id: c.id, split: c.split, kind: c.kind, ...g, errors, secs: calls.reduce((n, x) => n + x.secs, 0), cards: items.map((i) => ({ day: dayOf(i), title: i.title, detail: i.detail, bring: i.bring })), raw: calls.map((x) => x.text ?? `ERROR ${x.error}`) });
        console.log(`${g.ok ? 'PASS' : 'FAIL'} ${c.id} ${c.kind}${g.ok || quiet ? '' : `\n      ${g.why.join('\n      ')}`}`);
      }
      if (task !== 'groups') for (const c of cases.replies.filter(take)) {
        calls = [];
        const t0 = at('2026-12-14 12:00');
        const msgs = c.lines.map((l, i) => ({ at: t0 + i * 60_000, fromMe: l.startsWith('me:'), sender: l.startsWith('me:') ? 'Me' : 'Dana', text: l.replace(/^(me|them):\s*/, '') }));
        const items = await scan({ id: '972500000000@s.whatsapp.net', name: 'Dana', isGroup: false }, msgs, '2026-12-14 17:00', false);
        const said = items.length ? items[0].status === 'new' : null;
        const ok = said === c.answer;
        rows.push({ task: 'replies', model, round, id: c.id, split: c.split, ok, said, answer: c.answer, errors: calls.filter((x) => x.error).length, secs: calls.reduce((n, x) => n + x.secs, 0), raw: calls.map((x) => x.text) });
        if (!ok) console.log(`FAIL ${c.id} said ${said}, right is ${c.answer}${quiet ? '' : `: ${c.lines.join(' / ')}`}`);
      }
    }
    for (const s of ['dev', 'test']) {
      const g = rows.filter((r) => r.model === model && r.task === 'groups' && r.split === s);
      const r = rows.filter((x) => x.model === model && x.task === 'replies' && x.split === s);
      const sum = (k) => g.reduce((n, x) => n + x[k], 0);
      const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] || 0;
      if (g.length) console.log(`RESULT ${model} ${s} groups: ${g.filter((x) => x.ok).length}/${g.length} all right · cards ${sum('found')}/${sum('want')} · things to bring ${sum('named')}/${sum('things')} · false alarms ${sum('extra')} · median ${median(g.map((x) => x.secs)).toFixed(1)}s${sum('errors') ? ` · ${sum('errors')} errors` : ''}`);
      if (r.length) console.log(`RESULT ${model} ${s} replies: ${r.filter((x) => x.ok).length}/${r.length} · median ${median(r.map((x) => x.secs)).toFixed(1)}s`);
    }
  }
  if (process.env.EVAL_OUT) fs.writeFileSync(process.env.EVAL_OUT, JSON.stringify(rows, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

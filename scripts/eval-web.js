/**
 * Web-answer evaluation: runs a fixed set of live questions through Orion's real search + local
 * model pipeline and grades each answer (Claude Haiku as judge: did it give a concrete answer?).
 *
 * Run (uses a COPY of your settings — never the live file):
 *   mkdir -p /tmp/orion-eval && cp ~/Library/Application\ Support/orion-personal-assistant/orion-state.json /tmp/orion-eval/
 *   npm run build:electron && EVAL_DATA=/tmp/orion-eval ./node_modules/.bin/electron scripts/eval-web.js
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const QUESTIONS = [
  'מה משודר כעת בערוץ 12',
  'What place in the Premier League are Manchester United',
  'מה התוצאה של המשחק האחרון של מכבי חיפה',
  'What was the score of the last Portland Trail Blazers game',
  'כמה עולה ביטקוין עכשיו בדולרים',
  'What is the USD to ILS exchange rate today',
  'מתי נכנסת שבת השבוע בירושלים',
  'Who is the current CEO of OpenAI',
  'What is the latest version of Node.js',
  'מה הכותרת הראשית ב-ynet עכשיו',
  'מי מוביל בטבלת ליגת העל בכדורגל',
  'Who won the most recent Formula 1 race',
  'כמה עולה ליטר בנזין 95 בישראל החודש',
  'What are the top movies at the US box office this weekend',
  'When does IKEA Rishon LeZion close on Friday',
  'What is the weather like in Tokyo right now',
];

app.setName('orion-personal-assistant');
app.setPath('userData', process.env.EVAL_DATA || '/tmp/orion-eval');

app.whenReady().then(async () => {
  const { getStore } = require(path.join(ROOT, 'dist-electron/store.js'));
  const { classifyTask } = require(path.join(ROOT, 'dist-electron/engine/taskClassifier.js'));
  const { planWebSearch, routeAndExecute } = require(path.join(ROOT, 'dist-electron/engine/modelRouter.js'));
  const { executeConnectorAction } = require(path.join(ROOT, 'dist-electron/connectors/registry.js'));
  const { invokeModel } = require(path.join(ROOT, 'dist-electron/engine/providers.js'));
  const state = () => getStore().getState();
  const haiku = state().models.find((m) => m.id === 'claude:haiku');

  const search = async (q, deep = false) => {
    const plan = await planWebSearch(state(), q, deep ? 'A first search did not find the answer. Use different wording, include likely site names.' : undefined);
    const r = await executeConnectorAction('web_search', 'search', { query: q, deep, ...(plan ? { queries: plan.queries, recencyDays: plan.recencyDays } : {}) });
    if (!r.ok || !r.data?.formatted) return null;
    return [
      'Live Web Search Results (numbered sources). Rules for using them:',
      '- Base your answer only on these sources and cite them like [1].',
      `- Today is ${new Date().toString()}.`,
      '- If the sources do not show it clearly, say what you could and could not find. Never guess.',
      '',
      r.data.formatted,
    ].join('\n');
  };

  const rows = [];
  for (const q of QUESTIONS) {
    const t = Date.now();
    let ctx = null;
    let searches = 0;
    if (classifyTask(q).suggestedConnectors.includes('web_search')) {
      ctx = await search(q);
      searches += 1;
    }
    const res = await routeAndExecute(q, [], state(), {
      extraSystemContext: ctx || undefined,
      cloudFirst: Boolean(ctx),
      onWeakLocal: async () => {
        searches += 1;
        return search(q, searches > 1);
      },
    });
    const secs = Math.round((Date.now() - t) / 1000);
    let grade = '?';
    try {
      const j = await invokeModel(
        haiku,
        [
          { role: 'system', content: 'You grade an assistant answer. Reply with exactly one word: ANSWERED (gives a concrete, specific answer to the question), PARTIAL (some useful specifics but not the actual answer), or FAILED (refuses, says it could not find it, or only points elsewhere).' },
          { role: 'user', content: `Today: ${new Date().toDateString()}\nQuestion: ${q}\nAnswer: ${res.text}` },
        ],
        state().credentials,
        [],
        'low'
      );
      grade = (j.text.match(/ANSWERED|PARTIAL|FAILED/) || ['?'])[0];
    } catch (e) {
      grade = 'judge-error';
    }
    rows.push({ q, grade, model: res.routing.selectedModel.id, secs, searches, answer: res.text.replace(/\s+/g, ' ').slice(0, 220) });
    console.log(`${grade.padEnd(8)} ${String(secs).padStart(3)}s  ${res.routing.selectedModel.id.padEnd(22)} ${q}\n         ${res.text.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  const score = rows.filter((r) => r.grade === 'ANSWERED').length;
  const partial = rows.filter((r) => r.grade === 'PARTIAL').length;
  const local = rows.filter((r) => r.model.startsWith('lmstudio') || r.model.startsWith('ollama')).length;
  console.log(`\nRESULT: ${score}/${rows.length} answered, ${partial} partial · ${local}/${rows.length} answered by the local model · avg ${Math.round(rows.reduce((a, r) => a + r.secs, 0) / rows.length)}s`);
  if (process.env.EVAL_OUT) fs.writeFileSync(process.env.EVAL_OUT, JSON.stringify(rows, null, 2));
  app.quit();
});

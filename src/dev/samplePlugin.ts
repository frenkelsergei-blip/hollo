/**
 * A sample plugin you made, with a screen of its own, for the preview (?sample=plugin): how a
 * plugin built by "Make your own" looks in Plugins → Yours and as a screen. Fictional data.
 */
import { parseUserPlugin } from '../../electron/engine/userPluginManifest';

export const SAMPLE_MANIFEST = {
  apiVersion: 1,
  id: 'league-table',
  name: 'League table',
  icon: 'trophy',
  description: 'The league table, the next match and the latest results, on a screen of its own.',
  version: '1.0.0',
  screen: { label: 'League', file: 'screen.html' },
  http: {
    baseUrl: 'https://example-sports.test',
    actions: [{ name: 'table', description: 'The league table', method: 'GET', path: '/table' }],
  },
};

export const samplePlugin = () => {
  const r = parseUserPlugin(SAMPLE_MANIFEST, '~/.hollo/plugins/league-table/plugin.json');
  return 'plugin' in r ? r.plugin : null;
};

export const SAMPLE_DATA = {
  next: { home: 'Harbor City FC', away: 'Northgate United', when: 'Saturday 19:30' },
  table: [
    { team: 'Harbor City FC', p: 14, pts: 33 }, { team: 'Northgate United', p: 14, pts: 30 }, { team: 'Riverside Athletic', p: 14, pts: 27 },
    { team: 'Eastport Rovers', p: 14, pts: 24 }, { team: 'Millbrook Town', p: 14, pts: 19 },
  ],
  results: ['Harbor City FC 2–1 Eastport Rovers', 'Northgate United 0–0 Millbrook Town', 'Riverside Athletic 3–2 Lakeside City'],
};

export const SAMPLE_SCREEN = `<main class="h-page">
  <p class="h-eyebrow">Season 2026-27</p>
  <h1 class="h-title">League</h1>
  <p class="h-lede">The table, the next match and the latest results.</p>
  <div id="app"><p class="h-empty">Loading…</p></div>
</main>
<script>
hollo.call('table').then(function(d){
  var h='<section class="h-hero"><p class="h-eyebrow">Next match</p><h2>'+d.next.home+' vs '+d.next.away+'</h2><span>'+d.next.when+'</span></section>';
  h+='<div class="h-grid">'+[['1st',d.table[0].team],['Points',d.table[0].pts],['Played',d.table[0].p]].map(function(s){return '<div class="h-card h-stat"><b>'+s[1]+'</b><span>'+s[0]+'</span></div>'}).join('')+'</div>';
  h+='<p class="h-section">Table</p><section class="h-card">'+d.table.map(function(t,i){return '<div class="h-row"><span class="h-muted">'+(i+1)+'</span><div class="h-row__main"><b>'+t.team+'</b><span>'+t.p+' played</span></div><span class="h-row__end">'+t.pts+'</span></div>'}).join('')+'</section>';
  h+='<p class="h-section">Latest results</p><section class="h-card"><ul class="h-list">'+d.results.map(function(r){return '<li>'+r+'</li>'}).join('')+'</ul></section>';
  document.getElementById('app').innerHTML=h;
}).catch(function(e){document.getElementById('app').innerHTML='<p class="h-empty">Couldn\\u2019t load the table. <button class="h-button h-button--ghost" onclick="location.reload()">Try again</button></p>'});
</script>`;

/** A sample Space (?sample=space): a half-marathon tracker with a ready-made screen and fictional runs */
export const SAMPLE_SPACE = {
  apiVersion: 1,
  id: 'half-marathon',
  name: 'Half marathon',
  icon: 'trophy',
  description: 'Training for the city half marathon in March.',
  version: '1.0.0',
  data: { collections: [{ name: 'runs', label: 'Runs', fields: [
    { name: 'date', type: 'date', default: 'today' },
    { name: 'km', type: 'number', unit: 'km', required: true },
    { name: 'minutes', type: 'number', unit: 'min' },
    { name: 'feeling', type: 'choice', options: ['great', 'ok', 'hard'] },
  ] }] },
  screen: { label: 'Half marathon', template: 'tracker', views: [
    { type: 'stat', collection: 'runs', field: 'km', agg: 'max', goal: 21.1, label: 'Longest run' },
    { type: 'stat', collection: 'runs', field: 'km', agg: 'sum', period: 'week', label: 'Distance' },
    { type: 'stat', collection: 'runs', agg: 'count', label: 'Runs' },
    { type: 'chart', collection: 'runs', field: 'km', agg: 'sum', by: 'week', label: 'Km per week' },
    { type: 'table', collection: 'runs', label: 'Runs' },
  ] },
};

export const sampleSpace = () => {
  const r = parseUserPlugin(SAMPLE_SPACE, '~/.hollo/plugins/half-marathon/plugin.json');
  return 'plugin' in r ? r.plugin : null;
};

/** Fictional runs over the last ten weeks */
export function sampleRuns(now = Date.now()): Array<Record<string, unknown>> {
  const day = 86400_000;
  const iso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const plan: Array<[number, number, number, string]> = [
    [68, 5, 33, 'ok'], [65, 6, 38, 'ok'], [61, 5.5, 34, 'great'], [58, 7, 44, 'hard'], [54, 6, 37, 'ok'], [51, 8, 50, 'ok'],
    [47, 6.5, 40, 'great'], [44, 9, 56, 'hard'], [40, 7, 43, 'ok'], [37, 10, 62, 'ok'], [33, 7.5, 45, 'great'], [30, 11, 68, 'hard'],
    [26, 8, 48, 'ok'], [23, 12, 74, 'ok'], [19, 8, 47, 'great'], [16, 13, 80, 'hard'], [12, 9, 53, 'ok'], [9, 14, 86, 'ok'], [5, 8, 46, 'great'], [2, 15, 92, 'ok'],
  ];
  return plan.map(([ago, km, minutes, feeling], i) => ({ id: `s${i}`, createdAt: now - ago * day, updatedAt: now - ago * day, date: iso(now - ago * day), km, minutes, feeling }));
}

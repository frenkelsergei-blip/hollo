/**
 * A sample plugin you made, with a screen of its own, for the preview (?sample=plugin): how a
 * plugin built by "Make your own" looks in Installed → Personal and as a screen. Fictional data.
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

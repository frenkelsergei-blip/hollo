/**
 * Hollo's design kit for plugin screens (manifest "screen"). Put into every plugin page, so a
 * screen an agent writes looks like Hollo without knowing the app: Hollo's fonts (inlined, the page
 * has no network), its day and night colours as --hollo-* variables, and ready classes:
 *   .h-page  .h-eyebrow  .h-title  .h-lede  .h-section          page and headings
 *   .h-card  .h-hero  .h-grid  .h-stat (b + span)               cards and numbers
 *   .h-list (> li or .h-row)  .h-row  .h-row__main  .h-row__end  rows of a list
 *   .h-button  .h-button--ghost  .h-chip  .h-chip--on          actions
 *   .h-muted  .h-accent  .h-empty  .h-note                      text
 * The workshop guide (electron/engine/pluginWorkshop.ts) and docs/PLUGINS.md describe them.
 */
import fraunces from '@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2?inline';
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline';
import heebo from '@fontsource-variable/heebo/files/heebo-hebrew-wght-normal.woff2?inline';

const FONTS = `@font-face{font-family:"Hollo Serif";src:url(${fraunces}) format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:"Hollo Sans";src:url(${inter}) format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:"Hollo Sans";src:url(${heebo}) format("woff2");font-weight:100 900;unicode-range:U+0590-05FF,U+FB1D-FB4F;font-display:block}`;

const KIT = `
*{box-sizing:border-box}
html,body{margin:0;background:var(--hollo-bg);color:var(--hollo-ink);font:400 15px/1.5 var(--hollo-font);-webkit-font-smoothing:antialiased}
body{padding:28px 32px 40px}
@media (max-width:560px){body{padding:18px 16px 32px}}
h1,h2,h3{margin:0;font-weight:600}
.h-page{max-width:980px;margin:0 auto}
.h-eyebrow{margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--hollo-muted)}
.h-title{margin:0 0 6px;font:600 40px/1.08 var(--hollo-serif);letter-spacing:-.022em}
@media (max-width:560px){.h-title{font-size:32px}}
.h-lede{margin:0 0 22px;color:var(--hollo-muted);font-size:16px}
.h-section{margin:26px 0 10px;font-size:12px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--hollo-muted)}
.h-card{background:var(--hollo-card);border-radius:22px;padding:18px 20px;box-shadow:var(--hollo-shadow);margin-bottom:16px}
.h-card>h2,.h-card>h3{font:600 20px/1.2 var(--hollo-serif);margin:0 0 10px}
.h-hero{background:var(--hollo-accent);color:var(--hollo-on-accent);border-radius:24px;padding:22px 24px;margin-bottom:18px}
.h-hero .h-eyebrow,.h-hero .h-muted{color:inherit;opacity:.82}
.h-hero h2,.h-hero h3{font:600 26px/1.15 var(--hollo-serif);margin:4px 0}
.h-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
@media (max-width:560px){.h-stat b{font-size:26px}.h-card{padding:16px}}
.h-grid>.h-card{margin:0}
.h-stat b{display:block;font:600 34px/1.05 var(--hollo-serif);letter-spacing:-.02em}
.h-stat span{color:var(--hollo-muted);font-size:13px}
.h-list{list-style:none;margin:0;padding:0}
.h-list>li,.h-row{display:flex;align-items:center;gap:12px;padding:11px 0;min-width:0}
.h-list>li+li,.h-row+.h-row{border-top:1px solid var(--hollo-rule)}
.h-row__main{flex:1;min-width:0;overflow-wrap:anywhere}
.h-row__main b{display:block;font-weight:600}
.h-row__main span{color:var(--hollo-muted);font-size:13px}
.h-row__end{flex:none;font-variant-numeric:tabular-nums;font-weight:600}
.h-button{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:9px 18px;font:600 14px/1 var(--hollo-font);cursor:pointer;background:var(--hollo-accent);color:var(--hollo-on-accent);transition:filter .15s}
.h-button:hover{filter:brightness(1.06)}
.h-button--ghost{background:var(--hollo-tint);color:var(--hollo-ink)}
.h-chip{display:inline-flex;align-items:center;gap:5px;border:0;border-radius:999px;padding:6px 12px;font:500 13px/1 var(--hollo-font);background:var(--hollo-tint);color:var(--hollo-muted);cursor:pointer}
.h-chip--on,.h-chip[aria-pressed=true]{background:var(--hollo-accent);color:var(--hollo-on-accent)}
.h-muted{color:var(--hollo-muted)}
.h-accent{color:var(--hollo-accent)}
.h-empty{margin:48px 0;text-align:center;color:var(--hollo-muted)}
.h-note{padding:12px 14px;border-radius:14px;background:var(--hollo-tint);color:var(--hollo-muted);font-size:13px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{font-size:12px;font-weight:600;color:var(--hollo-muted);text-align:start;padding:8px 6px}
td{padding:10px 6px;border-top:1px solid var(--hollo-rule)}
button:focus,button:focus-visible{outline:none}
`;

export function screenKitCss(night: boolean, accent: string): string {
  const v = night
    ? { bg: '#1f1613', card: '#2b201b', ink: '#fff4e8', muted: '#bfa898', rule: 'rgba(255,228,200,0.12)', tint: 'rgba(255,228,200,0.1)', shadow: 'none', onAccent: '#1b1210' }
    : { bg: '#fbf6ef', card: '#ffffff', ink: '#2b1d14', muted: '#86705f', rule: 'rgba(53,39,26,0.1)', tint: 'rgba(53,39,26,0.06)', shadow: '0 1px 3px rgba(53,39,26,0.06)', onAccent: '#ffffff' };
  return `${FONTS}
:root{color-scheme:${night ? 'dark' : 'light'};--hollo-bg:${v.bg};--hollo-card:${v.card};--hollo-ink:${v.ink};--hollo-muted:${v.muted};--hollo-accent:${accent};--hollo-on-accent:${v.onAccent};--hollo-rule:${v.rule};--hollo-tint:${v.tint};--hollo-shadow:${v.shadow};--hollo-font:"Hollo Sans",-apple-system,"Segoe UI",system-ui,sans-serif;--hollo-serif:"Hollo Serif",Georgia,serif}
${KIT}`;
}

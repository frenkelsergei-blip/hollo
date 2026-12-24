#!/usr/bin/env node
/**
 * The guides as pages of the website: docs/USER_GUIDE.md → docs/guide.html and
 * docs/PLUGINS.md → docs/plugins.html, in the landing page's look (assets/site.css).
 *
 *   node site/build-docs.mjs [docsDir]      (default: ./docs)
 *
 * No dependencies: a small Markdown reader that covers what the guides use (headings, paragraphs,
 * nested lists, tables, code blocks, quotes, rules, links, bold, italics, inline code).
 */
import fs from 'node:fs';
import path from 'node:path';

const docs = path.resolve(process.argv[2] || 'docs');
const REPO = 'https://github.com/frenkelsergei-blip/hollo';

const PAGES = [
  { md: 'USER_GUIDE.md', out: 'guide.html', key: 'guide', label: 'User guide', eyebrow: 'User guide',
    blurb: 'Everything from the first launch to your phone, plugins and settings.' },
  { md: 'PLUGINS.md', out: 'plugins.html', key: 'plugins', label: 'Plugin guide', eyebrow: 'Plugin guide',
    blurb: 'Manifests, the Add plugin wizard, MCP servers and extensions: every way to make it yours.' },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');

function href(url) {
  if (/^(https?:|mailto:|#)/.test(url)) return url;
  const [file, hash] = url.split('#');
  const tail = hash ? '#' + hash : '';
  const page = PAGES.find((p) => p.md === file || file.endsWith('/' + p.md));
  if (page) return page.out + tail;
  if (file === 'README.md' || file === '../README.md') return REPO + '#readme';
  if (file.startsWith('../')) return `${REPO}/blob/main/${file.slice(3)}${tail}`;
  return url; // a file next to the guides, served by the site as it is
}

function inline(src) {
  const codes = [];
  let s = src.replace(/`([^`]+)`/g, (_, c) => { codes.push(`<code>${esc(c)}</code>`); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, u) => `<img src="${href(u)}" alt="${alt}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    const h = href(u.replace(/&amp;/g, '&'));
    const ext = /^https?:/.test(h) ? ' target="_blank" rel="noopener"' : '';
    return `<a href="${esc(h)}"${ext}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
}

function render(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  const toc = [];
  let title = '';
  let intro = '';
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6}\s|```|>|\s*([-*+]|\d+\.)\s|\|.*\||---\s*$)/.test(l);

  function list(indent) {
    const ordered = /^\s*\d+\.\s/.test(lines[i]);
    const items = [];
    while (i < lines.length) {
      const l = lines[i];
      const m = l.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) { items[items.length - 1].push(list(m[1].length)); continue; }
      let raw = m[3];
      i++;
      // continuation lines of the same item
      while (i < lines.length && lines[i].trim() && !/^\s*([-*+]|\d+\.)\s/.test(lines[i]) && /^\s+/.test(lines[i])) { raw += ' ' + lines[i].trim(); i++; }
      const item = [inline(raw)];
      items.push(item);
      if (i < lines.length && !lines[i].trim() && i + 1 < lines.length && /^\s*([-*+]|\d+\.)\s/.test(lines[i + 1])) {
        const n = lines[i + 1].match(/^(\s*)/)[1].length;
        if (n >= indent) i++;
      }
    }
    const tag = ordered ? 'ol' : 'ul';
    return `<${tag}>${items.map((it) => `<li>${it.join('')}</li>`).join('')}</${tag}>`;
  }

  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^```(\w*)/))) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre${m[1] ? ` data-lang="${m[1]}"` : ''}><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
      const level = m[1].length;
      const text = m[2].trim();
      i++;
      if (level === 1 && !title) { title = text; continue; }
      const id = slug(text);
      if (level === 2) toc.push({ id, text: text.replace(/^\d+\.\s*/, ''), n: (text.match(/^(\d+)\./) || [])[1] || '' });
      const shown = level === 2 && /^\d+\.\s/.test(text)
        ? `<span class="num">${text.match(/^(\d+)\./)[1]}</span>${inline(text.replace(/^\d+\.\s*/, ''))}`
        : inline(text);
      out.push(`<h${level} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${shown}</h${level}>`);
      continue;
    }
    if (/^---\s*$/.test(l)) { i++; out.push('<hr>'); continue; }
    if (/^>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${render(buf.join('\n')).html}</blockquote>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')));
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s/.test(l)) { out.push(list(l.match(/^(\s*)/)[1].length)); continue; }
    // a paragraph
    const buf = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) buf.push(lines[i++].trim());
    const text = buf.join(' ');
    // the hand-written contents list is replaced by the sidebar
    if (text === '**Contents**') {
      while (i < lines.length && (!lines[i].trim() || /^\s*([-*+]|\d+\.)\s/.test(lines[i]))) i++;
      if (i < lines.length && /^---\s*$/.test(lines[i])) i++;
      continue;
    }
    const html = `<p>${inline(text)}</p>`;
    if (title && !intro && !toc.length) { intro = inline(text); continue; }
    out.push(html);
  }
  return { title, intro, toc, html: out.join('\n') };
}

const LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M24 17.4C24 23.03 27.17 26.2 32.8 26.2C27.17 26.2 24 29.37 24 35C24 29.37 20.83 26.2 15.2 26.2C20.83 26.2 24 23.03 24 17.4Z" fill="currentColor"/></svg>';
const SW = [['ember', '#d5603b,#f19466 55%,#fbe1c8'], ['rose', '#b3334a,#e4776f 55%,#fbe2d8'], ['dusk', '#3d2b6e,#bb5c80 55%,#fde1ca'], ['sage', '#355c45,#6e9a72 55%,#eaf1de'], ['ocean', '#1c4774,#4a86b4 55%,#e3eff8']];
const wordmark = (s) => s.replace(/\bHollo\b/, '<span class="wm">Hollo<i>.</i></span>');

function page(p, doc) {
  const other = PAGES.find((o) => o !== p);
  const plain = doc.title.replace(/<[^>]+>/g, '');
  return `<!DOCTYPE html>
<html lang="en" data-theme="day" data-palette="ember">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(plain)} · Hollo</title>
<meta name="description" content="${esc(p.blurb)}">
<meta name="theme-color" content="#d5603b">
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<!-- Made from ${p.md} by site/build-docs.mjs: edit the Markdown, then run it again. -->
<script>
  (function () {
    var r = document.documentElement, saved = null, pal = null;
    r.classList.add('js');
    try { saved = localStorage.getItem('hollo-site-theme'); pal = localStorage.getItem('hollo-site-palette'); } catch (e) {}
    r.dataset.theme = (saved ? saved === 'night' : window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'night' : 'day';
    r.dataset.palette = /^(ember|rose|dusk|sage|ocean)$/.test(pal || '') ? pal : 'ember';
  })();
</script>
<link rel="stylesheet" href="assets/site.css">
<link rel="stylesheet" href="assets/docs.css">
</head>
<body class="doc-page">
<div class="topbar">
  <div class="wrap">
    <nav class="nav">
      <a class="brand" href="./" aria-label="Hollo home">${LOGO}<span class="wm">Hollo<i>.</i></span></a>
      <div class="nav-links">
        <a href="./#features">Features</a>
        <a href="./#plugins">Plugins</a>
        <a href="guide.html"${p.key === 'guide' ? ' aria-current="page"' : ''}>Guide</a>
        <a href="plugins.html"${p.key === 'plugins' ? ' aria-current="page"' : ''}>Build</a>
        <a class="keep gh" href="${REPO}" aria-label="Hollo on GitHub"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg><span>GitHub</span></a>
        <span class="swatches" role="group" aria-label="Background colour">${SW.map(([k, g]) => `<button type="button" data-pal="${k}" aria-label="${k[0].toUpperCase() + k.slice(1)} background" title="${k[0].toUpperCase() + k.slice(1)}" style="--sw: linear-gradient(160deg,${g})"></button>`).join('')}</span>
        <button class="chip-btn" type="button" id="theme" aria-label="Switch between day and night">
          <span class="theme-ico" aria-hidden="true"><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></span>
          <span class="lbl" id="theme-label">Night</span>
        </button>
      </div>
    </nav>
  </div>
</div>

<header class="doc-head on-grad">
  <div class="wrap">
    <div class="eyebrow rv">${p.eyebrow}</div>
    <h1 class="words">${wordmark(esc(plain))}</h1>
    ${doc.intro ? `<p class="lede rv" style="--i:2">${doc.intro}</p>` : ''}
    <div class="cta rv" style="--i:3">
      <a class="btn btn-glass" href="${other.out}">${other.label} <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
      <a class="btn btn-glass" href="${REPO}/blob/main/docs/${p.md}" target="_blank" rel="noopener">Edit on GitHub</a>
    </div>
  </div>
  <div class="hills small" aria-hidden="true">
    <svg class="h1" viewBox="0 0 1440 120" preserveAspectRatio="none"><path d="M0 120V58C190 22 380 18 560 44S900 92 1100 60 1350 26 1440 40V120Z"/></svg>
    <svg class="h3" viewBox="0 0 1440 120" preserveAspectRatio="none"><path d="M0 120V88C260 66 520 70 760 86S1200 104 1440 80V120Z"/></svg>
  </div>
</header>

<div class="doc wrap">
  <aside class="toc" aria-label="On this page">
    <div class="toc-in">
      <b>On this page</b>
      <ol>${doc.toc.map((t) => `<li><a href="#${t.id}">${t.n ? `<span>${t.n}</span>` : ''}${inline(t.text)}</a></li>`).join('')}</ol>
    </div>
  </aside>
  <article class="prose">
${doc.html}
    <nav class="next">
      <a href="${other.out}"><small>Next</small><b>${other.label}</b><span>${other.blurb}</span></a>
      <a href="./"><small>Back to</small><b>The home page</b><span>Meet the cast, a day with your companion, and what's new.</span></a>
    </nav>
  </article>
</div>

<footer>
  <div class="wrap">
    <span><span class="wm">Hollo<i>.</i></span> Open-source personal AI companion · code under the MIT license, characters © The Hollo authors</span>
    <span class="links"><a href="guide.html">Guide</a><a href="plugins.html">Plugins</a><a href="${REPO}">GitHub</a></span>
  </div>
</footer>
<script src="assets/site.js"></script>
<script src="assets/docs.js"></script>
</body>
</html>
`;
}

for (const p of PAGES) {
  const src = path.join(docs, p.md);
  if (!fs.existsSync(src)) { console.warn('skip', src); continue; }
  const doc = render(fs.readFileSync(src, 'utf8'));
  fs.writeFileSync(path.join(docs, p.out), page(p, doc));
  console.log(`${p.md} → ${p.out} (${doc.toc.length} sections)`);
}

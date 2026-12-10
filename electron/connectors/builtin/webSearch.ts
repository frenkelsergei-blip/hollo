import dns from 'dns/promises';
import { googleNewsLocale, localNewsCountry } from '../../engine/newsLocale';
import net from 'net';
import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { embedTexts } from '../../engine/providers';
import { assistantNamePattern } from '../../engine/assistantNames';


export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  /** Main text of the page, when Hollo read it */
  content?: string;
  published?: string;
}

function isHebrew(text: string): boolean {
  return /[֐-׿]/.test(text);
}

/**
 * Turn a chat message into a search query: drop greetings, the assistant's name and filler
 * ("can you tell me…", "תבדוק לי…") so the search engine sees only the subject.
 */
export function buildSearchQuery(message: string, assistantName?: string): string {
  // The user may have renamed the assistant ("Hey Nova, …") — drop that name too.
  const custom = (assistantName || '').trim();
  const namesRe = new RegExp(`(^|\\s)(?:${assistantNamePattern(custom)})[,:]?\\s*`, 'giu');
  let q = message.replace(namesRe, '$1')
    .replace(/\b(hey|hi|hello|ok|okay)\b[, ]*/gi, '')
    .replace(/\b(can|could|would) you( please)?\b/gi, '')
    .replace(/\b(please|pls|for me|right now|real quick)\b/gi, '')
    .replace(/\b(tell me|let me know|search( the web)?( for)?|look up|google|find( me)?|check( for me)?|i want to know|i'd like to know|do you know)\b/gi, '')
    .replace(/(תבדוק|תחפש|תגיד|תספר|תמצא|בבקשה|אתה יכול|תוכל|לי)\s*/g, '')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (q.length < 3) q = message.trim();
  return q.slice(0, 160);
}

/** Strip corrupted special tokens (e.g. Gemma `<image|>`, `<|...|>`), excess punctuation and whitespace. */
export function sanitizeSearchQuery(q: string): string {
  return String(q || '')
    .replace(/<\|?[^<>\s]{1,32}\|?>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/** True when a search result is predominantly CJK (Chinese/Japanese/Korean) while the query is not. */
const CJK_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;
const CJK_DOMAINS = /(^|\.)(dongqiudi\.com|sina\.com\.cn|sohu\.com|163\.com|qq\.com|baidu\.com|zhihu\.com|bilibili\.com|hupu\.com|weibo\.com|yahoo\.co\.jp)$/i;

export function isWrongScriptHit(hit: Pick<WebSearchHit, 'title' | 'url' | 'snippet'>, queries: string[]): boolean {
  const joinedQueries = queries.join(' ');
  if (CJK_RE.test(joinedQueries)) {
    CJK_RE.lastIndex = 0;
    return false;
  }
  CJK_RE.lastIndex = 0;
  const host = domainOf(hit.url);
  if (CJK_DOMAINS.test(host)) return true;
  const title = hit.title || '';
  const cjkTitle = (title.match(CJK_RE) || []).length;
  // Reject Chinese/Japanese/Korean headlines or publishers like "… - 懂球帝" for EN/HE queries
  if (cjkTitle >= 2) return true;
  const snip = (hit.snippet || '').slice(0, 200);
  const cjkSnip = (snip.match(CJK_RE) || []).length;
  if (cjkSnip >= 8 && cjkSnip > snip.replace(/\s/g, '').length * 0.2) return true;
  return false;
}

// ---------- Optional higher-quality providers ----------

let lastProviderError: { engine: string; error: string; at: number } | null = null;

async function searchTavily(
  query: string,
  apiKey: string,
  limit: number,
  opts: { timeSensitive?: boolean; recencyDays?: number | null; deep?: boolean } = {}
): Promise<WebSearchHit[]> {
  const run = async (topic: 'news' | 'general') => {
    const body: Record<string, unknown> = {
      query,
      max_results: limit,
      search_depth: opts.deep ? 'advanced' : 'basic',
      topic,
      include_answer: 'basic',
      include_raw_content: 'markdown',
    };
    if (topic === 'news') {
      body.days = opts.recencyDays ? Math.max(1, Math.min(30, opts.recencyDays)) : 5;
    } else if (opts.recencyDays) {
      body.time_range = opts.recencyDays <= 1 ? 'day' : opts.recencyDays <= 7 ? 'week' : 'month';
    }
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.deep ? 14000 : 10000),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 120);
      throw new Error(`Tavily HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    return (await res.json()) as {
      answer?: string;
      results?: Array<{ title: string; url: string; content?: string; raw_content?: string; published_date?: string }>;
    };
  };

  let data = await run(opts.timeSensitive ? 'news' : 'general');
  if (opts.timeSensitive && (!data.results || data.results.length === 0)) {
    data = await run('general');
  }
  const hits: WebSearchHit[] = (data.results || []).map((r) => {
    const full = (r.raw_content || r.content || '').trim();
    return {
      title: r.title,
      url: r.url,
      snippet: (r.content || full).slice(0, 320),
      content: full.slice(0, 6000),
      published: r.published_date,
    };
  });
  if (data.answer && hits.length > 0 && !hits[0].content?.includes(data.answer.slice(0, 60))) {
    hits[0].content = `Summary: ${data.answer}\n\n${hits[0].content || hits[0].snippet}`.slice(0, 6000);
  }
  return hits;
}

async function searchBrave(
  query: string,
  apiKey: string,
  limit: number,
  opts: { recencyDays?: number | null } = {}
): Promise<WebSearchHit[]> {
  const params = new URLSearchParams({
    q: query,
    count: String(Math.max(3, Math.min(10, limit))),
    search_lang: isHebrew(query) ? 'he' : 'en',
  });
  if (opts.recencyDays) {
    params.set('freshness', opts.recencyDays <= 1 ? 'pd' : opts.recencyDays <= 7 ? 'pw' : 'pm');
  }
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${params.toString()}`, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Brave Search HTTP ${res.status}`);
  const data = (await res.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string; page_age?: string; extra_snippets?: string[] }> };
  };
  return (data.web?.results || [])
    .filter((r) => r.title && r.url)
    .map((r) => ({
      title: decodeHtml(r.title || ''),
      url: String(r.url),
      snippet: decodeHtml(r.description || ''),
      content: r.extra_snippets?.length ? [decodeHtml(r.description || ''), ...r.extra_snippets.map(decodeHtml)].join('\n') : undefined,
      published: r.page_age,
    }));
}

async function searchSearxng(baseUrl: string, query: string, limit: number): Promise<WebSearchHit[]> {
  const base = baseUrl.replace(/\/$/, '');
  const lang = isHebrew(query) ? 'he' : 'en';
  const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&format=json&language=${lang}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`SearXNG HTTP ${res.status}`);
  const data = (await res.json()) as { results?: Array<{ title: string; url: string; content?: string; publishedDate?: string }> };
  return (data.results || []).slice(0, limit).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: (r.content || '').slice(0, 300),
    published: r.publishedDate,
  }));
}

// ---------- Reading pages ----------

const SKIP_READ = /(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|news\.google\.com)/i;

/** Extract the readable main text of an HTML page (article/main first, then dense paragraphs). */
export function extractMainText(html: string): string {
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form|svg|figure)[\s\S]*?<\/\1>/gi, ' ');
  const article = body.match(/<article[\s\S]*?<\/article>/i) || body.match(/<main[\s\S]*?<\/main>/i);
  if (article) body = article[0];
  const paragraphs = Array.from(body.matchAll(/<(p|h1|h2|h3|li|tr)[^>]*>([\s\S]*?)<\/\1>/gi))
    .map((m) =>
      // table rows: keep cells apart so results/standings stay readable
      m[1].toLowerCase() === 'tr' ? decodeHtml(m[2].replace(/<\/t[dh]>/gi, ' | ')) : decodeHtml(m[2])
    )
    .filter((t) => t.length > 25);
  const text = paragraphs.length >= 3 ? paragraphs.join('\n') : decodeHtml(body);
  return text.replace(/\n{2,}/g, '\n').trim();
}

export async function readPage(url: string, maxChars = 1600): Promise<string> {
  if (SKIP_READ.test(url)) return '';
  try {
    // Search results are links someone else chose: the same public-only check as fetch_url
    const res = await fetchPublicUrl(url, 3, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      timeoutMs: 5500,
    });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return '';
    const html = (await res.text()).slice(0, 600_000);
    return extractMainText(html).slice(0, maxChars);
  } catch {
    return '';
  }
}

/**
 * Fallback for pages built with JavaScript (live-score sites, SPAs): Jina Reader renders the page
 * in a real browser and returns text. Only the public page URL is sent.
 */
async function readPageRendered(url: string, maxChars = 20000): Promise<string> {
  try {
    const res = await fetch(`https://r.jina.ai/${url}`, {
      headers: { 'X-Return-Format': 'text', Accept: 'text/plain' },
      signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) return '';
    const text = (await res.text()).replace(/\n{2,}/g, '\n').trim();
    return text.length > 200 ? text.slice(0, maxChars) : '';
  } catch {
    return '';
  }
}

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'is', 'are', 'what', 'who', 'how', 'and', 'to', 'for', 'now', 'today', 'מה', 'של', 'את', 'על', 'עם', 'זה', 'כעת', 'עכשיו', 'היום', 'יש']);

function queryTerms(queries: string[]): string[] {
  const words = queries.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return Array.from(new Set(words.filter((w) => w.length >= 2 && !STOP.has(w))));
}

/** Menus and boilerplate instead of content: few sentences, few of the question's words, no times/numbers. */
function lowSignal(text: string, terms: string[]): boolean {
  if (!text || text.length < 200) return true;
  const low = text.toLowerCase();
  const hits = terms.filter((t) => low.includes(t)).length;
  const sentences = (text.match(/[.!?](\s|$)/g) || []).length;
  const pipes = (text.match(/\|/g) || []).length;
  const data = (text.match(/\b\d{1,2}:\d{2}\b|\b\d+\s*[-–]\s*\d+\b|\d+(\.\d+)?%/g) || []).length;
  const navLike = pipes > 6 && sentences < text.length / 500;
  return navLike || (hits < Math.min(2, terms.length) && data < 3);
}

/** From a long page, keep the lines about the question (and times/numbers), with a little context. */
function focusText(text: string, terms: string[], max: number): string {
  if (text.length <= max) return text;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const score = lines.map((l) => {
    const low = l.toLowerCase();
    return terms.filter((t) => low.includes(t)).length * 2 + (/\b\d{1,2}:\d{2}\b/.test(l) ? 2 : 0) + (/\d/.test(l) ? 0.5 : 0);
  });
  const keep = new Set<number>();
  score.forEach((sc, i) => {
    if (sc >= 2) for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 3); j++) keep.add(j);
  });
  const out = [...keep].sort((a, b) => a - b).map((i) => lines[i]).join('\n');
  return (out.length > 200 ? out : text).slice(0, max);
}

/**
 * Schedules (TV guides, timetables): mark the row that is on right now, so even a small model
 * answers "what's on now" correctly. Only when a run of times spans the current time.
 */
function markNow(text: string, now = new Date()): string {
  const lines = text.split('\n');
  const mins = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const timed = lines
    .map((l, i) => ({ i, t: l.match(/^\s*(\d{1,2}:\d{2})\b/)?.[1] }))
    .filter((x): x is { i: number; t: string } => Boolean(x.t));
  if (timed.length < 3) return text;
  for (let k = 0; k < timed.length - 1; k++) {
    const a = mins(timed[k].t);
    let b = mins(timed[k + 1].t);
    if (b < a) b += 24 * 60; // past midnight
    if (cur >= a && cur < b) {
      const label = `  ← NOW (it is ${now.toTimeString().slice(0, 5)}; on until ${timed[k + 1].t})`;
      lines[timed[k].i] = lines[timed[k].i] + label;
      return lines.join('\n');
    }
  }
  return text;
}

/** Split a page into ~500-char passages along line breaks. */
function toPassages(text: string, size = 520): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (cur && (cur + '\n' + line).length > size) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n${line}` : line;
    while (cur.length > size * 1.6) {
      out.push(cur.slice(0, size));
      cur = cur.slice(size);
    }
  }
  if (cur) out.push(cur);
  return out.slice(0, 50);
}

const cosine = (a: number[], b: number[]) => {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return d / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

/**
 * Keep, from every page, the passages that answer the question — ranked by meaning (local
 * embeddings), with a nudge for the question's words and for times/numbers. Pages are re-ordered
 * so the most relevant comes first. Falls back to keyword focus if no embedding model is running.
 */
async function selectPassages(question: string, hits: WebSearchHit[], pageTexts: Map<WebSearchHit, string>, terms: string[]): Promise<void> {
  const wantsNumbers = /\b(score|result|price|cost|how much|how many|when|what time|rate|place|position|table|version|close|open)\b|כמה|מתי|באיזה|תוצאה|מחיר|שעה|מקום|טבלה|גרסה/i.test(question);
  const items: Array<{ hit: WebSearchHit; idx: number; text: string }> = [];
  for (const [hit, text] of pageTexts) toPassages(text).forEach((p, idx) => items.push({ hit, idx, text: p }));
  if (items.length === 0) return;
  let sims: number[] | null = null;
  try {
    const state = getStore().getState();
    const q = await embedTexts([question], state, 'query');
    const docs = q ? await embedTexts(items.map((i) => i.text.slice(0, 800)), state, 'document') : null;
    if (q && docs && docs.length === items.length) sims = docs.map((d) => cosine(q[0], d));
  } catch {
    sims = null;
  }
  const scored = items.map((it, i) => {
    const low = it.text.toLowerCase();
    const kw = terms.filter((t) => low.includes(t)).length / Math.max(1, terms.length);
    const nums = (it.text.match(/\b\d{1,2}:\d{2}\b|\d+\s*[-–:]\s*\d+|\d[\d,.]*\s*(%|₪|\$|€|points?|pts|נק)/g) || []).length;
    const score = (sims ? sims[i] : 0) + kw * (sims ? 0.25 : 1) + (wantsNumbers ? Math.min(3, nums) * 0.04 : 0);
    return { ...it, score };
  });
  const best = new Map<WebSearchHit, number>();
  for (const [hit] of pageTexts) {
    const mine = scored.filter((x) => x.hit === hit).sort((a, b) => b.score - a.score);
    const top = mine.slice(0, 3).sort((a, b) => a.idx - b.idx);
    if (!top.length) continue;
    hit.content = markNow(top.map((x) => x.text).join('\n…\n').slice(0, 2600));
    best.set(hit, mine[0].score);
  }
  // most relevant pages first (pages without content keep their snippet, after the read ones)
  hits.sort((a, b) => (best.get(b) ?? -1) - (best.get(a) ?? -1));
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Numbered sources block for the model — it is told to cite them as [1], [2]… */
export function formatSourcesForModel(hits: WebSearchHit[]): string {
  return hits
    .map((h, i) => {
      const meta = [domainOf(h.url), h.published ? `published ${h.published}` : ''].filter(Boolean).join(', ');
      const body = (h.content || h.snippet || '').trim();
      return `[${i + 1}] ${h.title} (${meta})\n${body}`;
    })
    .join('\n\n');
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function searchDuckDuckGoHtml(query: string, limit = 5): Promise<WebSearchHit[]> {
  const region = isHebrew(query) ? '&kl=il-he' : '';
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}${region}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': isHebrew(query) ? 'he-IL,he;q=0.9,en;q=0.7' : 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const html = await res.text();
  const hits: WebSearchHit[] = [];

  const blockRegex = /<div class="result results_links[\s\S]*?<\/div>\s*<\/div>/g;
  const blocks = html.match(blockRegex) || [];

  for (const block of blocks) {
    if (hits.length >= limit) break;
    const titleMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/);
    if (!titleMatch) continue;
    let href = titleMatch[1];
    const uddg = href.match(/uddg=([^&]+)/);
    if (uddg) {
      try {
        href = decodeURIComponent(uddg[1]);
      } catch {
        // keep original
      }
    }
    const title = decodeHtml(titleMatch[2]);
    const snippet = snippetMatch ? decodeHtml(snippetMatch[1]) : '';
    if (title) {
      hits.push({ title, url: href, snippet });
    }
  }
  return hits;
}

export async function searchGoogleNewsRss(query: string, limit = 5, recencyDays?: number | null): Promise<WebSearchHit[]> {
  try {
    // Your country's edition, in the query's language (was always the US edition for English)
    const locale = googleNewsLocale(isHebrew(query) ? 'he' : 'en', localNewsCountry());
    const q = recencyDays ? `${query} when:${Math.max(1, Math.min(30, recencyDays))}d` : query;
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${locale}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Hollo-Personal-Assistant/1.0' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const hits: WebSearchHit[] = [];
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
    for (const item of items) {
      if (hits.length >= limit) break;
      const titleMatch = item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
      const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/);
      const pubMatch = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const descMatch = item.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/);
      const title = titleMatch ? decodeHtml(titleMatch[1]) : '';
      const link = linkMatch ? linkMatch[1].trim() : '';
      const pub = pubMatch ? pubMatch[1].trim() : '';
      const desc = descMatch ? decodeHtml(descMatch[1]) : '';
      if (title) {
        hits.push({
          title,
          url: link,
          snippet: desc.slice(0, 260),
          published: pub ? new Date(pub).toISOString().slice(0, 16).replace('T', ' ') : undefined,
        });
      }
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchDuckDuckGoLite(query: string, limit = 5): Promise<WebSearchHit[]> {
  try {
    const res = await fetch('https://lite.duckduckgo.com/lite/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
      body: `q=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const hits: WebSearchHit[] = [];
    const links = Array.from(html.matchAll(/<a[^>]*class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/g));
    const snippets = Array.from(html.matchAll(/<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g));
    for (let i = 0; i < Math.min(links.length, limit); i++) {
      let href = links[i][1];
      const uddg = href.match(/uddg=([^&]+)/);
      if (uddg) {
        try {
          href = decodeURIComponent(uddg[1]);
        } catch {
          // keep
        }
      }
      hits.push({
        title: decodeHtml(links[i][2]),
        url: href,
        snippet: snippets[i] ? decodeHtml(snippets[i][1]) : '',
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchWikipediaFallback(query: string, limit = 3): Promise<WebSearchHit[]> {
  try {
    const wiki = isHebrew(query) ? 'he' : 'en';
    const url = `https://${wiki}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&format=json&srlimit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
    };
    return (data.query?.search || []).map((item) => ({
      title: item.title,
      url: `https://${wiki}.wikipedia.org/?curid=${item.pageid}`,
      snippet: decodeHtml(item.snippet),
    }));
  } catch {
    return [];
  }
}

// ---------- fetch_url: public web only ----------

function privateV4(v4: string): boolean {
  const [a, b] = v4.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/** An IPv6 address as 8 numbers, or null ("::ffff:127.0.0.1" and "::ffff:7f00:1" give the same) */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/%.*$/, '');
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    if (!net.isIPv4(dotted[1])) return null;
    const [a, b, c, d] = dotted[1].split('.').map(Number);
    s = s.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const parts = [...head, ...Array(Math.max(fill, 0)).fill('0'), ...tail];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.map((p) => parseInt(p, 16));
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/**
 * Loopback, private, link-local and other non-public addresses, IPv4 and IPv6, including IPv4 hidden
 * inside IPv6 (mapped, compatible, NAT64 and 6to4), which reach the same machines.
 */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return privateV4(ip);
  const g = v6Groups(ip);
  if (!g) return true; // can't tell: treat as private
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeros(8) || (zeros(7) && g[7] === 1)) return true; // :: and ::1
  if (zeros(5) && (g[5] === 0xffff || g[5] === 0)) return privateV4(v4From(g[6], g[7])); // ::ffff:a.b.c.d, ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return privateV4(v4From(g[6], g[7])); // NAT64
  if (g[0] === 0x2002) return privateV4(v4From(g[1], g[2])); // 6to4
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00;
}

/**
 * Pages Hollo fetches can be named by text on a web page the model read: never let them reach this
 * computer, the home network (router, Home Assistant, LM Studio…) or cloud metadata. Every redirect
 * is checked the same way.
 */
async function fetchPublicUrl(url: string, redirects = 3, init: { headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<Response> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) addresses can be fetched');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.localhost$|\.internal$|\.lan$|\.home$|\.arpa$/i.test(host)) throw new Error('Local addresses are not fetched');
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw new Error('Local and private-network addresses are not fetched');
  const res = await fetch(u, {
    headers: init.headers || { 'User-Agent': 'Hollo-Personal-Assistant/1.0' },
    redirect: 'manual',
    signal: AbortSignal.timeout(init.timeoutMs || 7000),
  });
  const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
  if (next) {
    if (redirects <= 0) throw new Error('Too many redirects');
    return fetchPublicUrl(new URL(next, u).toString(), redirects - 1, init);
  }
  return res;
}

export const webSearchConnector: HolloConnector = {
  id: 'web_search',
  name: 'Live Web Search',
  category: 'productivity',
  description: 'Searches the web, reads the top articles and answers with numbered sources. Works without a key; add Tavily or SearXNG for better results.',
  configSchema: [
    { key: 'maxResults', label: 'Results per search', type: 'number', placeholder: '5' },
    { key: 'tavilyApiKey', label: 'Tavily API key (optional — AI-grade search & page extract, 1,000 free/month)', type: 'password', placeholder: 'tvly-…' },
    { key: 'braveApiKey', label: 'Brave Search API key (optional — 2,000 free/month, clean regional results)', type: 'password', placeholder: 'BSA…' },
    { key: 'deepResearchModel', label: 'Model for “research it in depth” (haiku = cheapest)', type: 'select', options: ['haiku', 'sonnet', 'opus'] },
    { key: 'deepResearchMaxUsd', label: 'Most one deep research may cost, in $ (default 0.25 on Haiku, 0.75 otherwise)', type: 'number', placeholder: '0.25' },
    { key: 'noDeepResearch', label: 'Keep “research it in depth” off the cloud (otherwise Claude Code researches it with its own web search)', type: 'boolean' },
    { key: 'searxngUrl', label: 'SearXNG URL (optional — your own private search server)', type: 'url', placeholder: 'http://localhost:8888' },
    { key: 'renderJsPages', label: 'Read JavaScript-heavy pages (live scores etc.) via Jina Reader — sends only the page URL', type: 'boolean' },
  ],
  actions: [
    {
      name: 'search', permission: 'read',
      description: 'Search the web for real-time information',
      paramsSchema: { query: 'string' },
    },
    {
      name: 'fetch_url', permission: 'read',
      description: 'Read text content from a public web URL',
      paramsSchema: { url: 'string' },
    },
    {
      name: 'test_search', permission: 'read',
      description: 'Run a quick live check of your configured search engine (Tavily / Brave / SearXNG / DuckDuckGo)',
    },
  ],
  promptInstructions: () => [
    '- connector="web_search", action="search", params={"query":"..."} — Search the live web for current facts, news, or prices.',
    '- connector="web_search", action="fetch_url", params={"url":"https://..."} — Read the text content of a specific web page URL.',
  ],
  async healthCheck(config) {
    const active: string[] = [];
    if (String(config.tavilyApiKey || '').trim()) active.push('Tavily');
    if (String(config.braveApiKey || '').trim()) active.push('Brave');
    if (String(config.searxngUrl || '').trim()) active.push('SearXNG');
    if (lastProviderError && Date.now() - lastProviderError.at < 15 * 60_000 && active.includes(lastProviderError.engine)) {
      return { status: 'error', detail: `${lastProviderError.engine} failed (${lastProviderError.error}) · using fallback` };
    }
    if (active.length) {
      return { status: 'online', detail: `Using ${active.join(' → ')} (with DuckDuckGo backup)` };
    }
    return { status: 'online', detail: 'DuckDuckGo + Google News (add Tavily or Brave key for much better results)' };
  },
  async execute(action, params, config) {
    if (action === 'test_search') {
      const tavilyKey = String(config.tavilyApiKey || '').trim();
      const braveKey = String(config.braveApiKey || '').trim();
      const searxUrl = String(config.searxngUrl || '').trim();
      const probe = 'UEFA Champions League latest results';
      const checks: string[] = [];
      let sampleHits: WebSearchHit[] = [];
      if (tavilyKey) {
        try {
          sampleHits = await searchTavily(probe, tavilyKey, 3, { timeSensitive: true, recencyDays: 5 });
          lastProviderError = null;
          checks.push(`Tavily OK (${sampleHits.length} results)`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          lastProviderError = { engine: 'Tavily', error: msg, at: Date.now() };
          return { ok: false, summary: `Tavily key failed: ${msg}` };
        }
      }
      if (braveKey) {
        try {
          const bh = await searchBrave(probe, braveKey, 3, { recencyDays: 7 });
          if (!sampleHits.length) sampleHits = bh;
          checks.push(`Brave OK (${bh.length} results)`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          lastProviderError = { engine: 'Brave', error: msg, at: Date.now() };
          return { ok: false, summary: `Brave key failed: ${msg}` };
        }
      }
      if (searxUrl) {
        try {
          const sh = await searchSearxng(searxUrl, probe, 3);
          if (!sampleHits.length) sampleHits = sh;
          checks.push(`SearXNG OK (${sh.length} results)`);
        } catch (err) {
          return { ok: false, summary: `SearXNG failed: ${err instanceof Error ? err.message : String(err)}` };
        }
      }
      if (!checks.length) {
        sampleHits = await searchDuckDuckGoHtml(probe, 3);
        checks.push(`DuckDuckGo OK (${sampleHits.length} results)`);
      }
      return {
        ok: sampleHits.length > 0,
        summary: checks.join(' · '),
        data: sampleHits.map((h) => ({ title: h.title, url: h.url, snippet: h.snippet })),
      };
    }

    if (action === 'search') {
      const raw = sanitizeSearchQuery(String(params.query || ''));
      if (!raw) return { ok: false, summary: 'Search query is required' };
      // A search plan (from the model) may provide several sharp queries and a recency window
      const planned = Array.isArray(params.queries)
        ? (params.queries as unknown[]).map((q) => sanitizeSearchQuery(String(q))).filter((q) => q.length > 1)
        : [];
      const queries = (planned.length > 0 ? planned : [buildSearchQuery(raw, getStore().getState().assistantName)]).slice(0, 3);
      const recencyDays = typeof params.recencyDays === 'number' && params.recencyDays > 0 ? params.recencyDays : null;
      const timeSensitive =
        Boolean(recencyDays) ||
        /\b(score|scores|game|games|match|matches|news|today|yesterday|last night|latest|won|election|price|results?)\b|היום|אתמול|חדשות|תוצא(ה|ות)|מחיר|משחק/i.test(raw);
      const deep = params.deep === true;
      const limit = Math.max(3, Math.min(8, Number(config.maxResults || 5)));
      const tavilyKey = String(config.tavilyApiKey || '').trim();
      const braveKey = String(config.braveApiKey || '').trim();
      const searxUrl = String(config.searxngUrl || '').trim();

      const engines: string[] = [];
      const providerWarnings: string[] = [];
      const webSearch = async (query: string): Promise<WebSearchHit[]> => {
        const tries: Array<[string, () => Promise<WebSearchHit[]>]> = [];
        if (tavilyKey) tries.push(['Tavily', () => searchTavily(query, tavilyKey, limit, { timeSensitive, recencyDays, deep })]);
        if (braveKey) tries.push(['Brave', () => searchBrave(query, braveKey, limit, { recencyDays })]);
        if (searxUrl) tries.push(['SearXNG', () => searchSearxng(searxUrl, query, limit)]);
        tries.push(['DuckDuckGo', () => searchDuckDuckGoHtml(query, limit)]);
        tries.push(['DuckDuckGo Lite', () => searchDuckDuckGoLite(query, limit)]);
        for (const [name, fn] of tries) {
          try {
            const hits = (await fn()).filter((h) => !isWrongScriptHit(h, queries));
            if (hits.length > 0) {
              if (name === 'Tavily' || name === 'Brave') lastProviderError = null;
              engines.push(name);
              return hits;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (name === 'Tavily' || name === 'Brave' || name === 'SearXNG') {
              lastProviderError = { engine: name, error: msg, at: Date.now() };
              providerWarnings.push(`${name}: ${msg.slice(0, 80)}`);
              console.warn(`[Hollo web_search] ${name} failed, falling back:`, msg);
            }
          }
        }
        return [];
      };

      const [webLists, newsLists] = await Promise.all([
        Promise.all(queries.map((q) => webSearch(q))),
        timeSensitive ? Promise.all(queries.map((q) => searchGoogleNewsRss(q, 4, recencyDays || 3).catch(() => []))) : Promise.resolve([] as WebSearchHit[][]),
      ]);

      // Interleave results from each query so every angle is represented; dedupe by URL & drop wrong-script (e.g. CJK) hits
      const seen = new Set<string>();
      let hits: WebSearchHit[] = [];
      const take = (lists: WebSearchHit[][], perList: number) => {
        for (let i = 0; i < perList; i++) {
          for (const list of lists) {
            const h = list[i];
            if (h && !seen.has(h.url) && !isWrongScriptHit(h, queries)) {
              seen.add(h.url);
              hits.push(h);
            }
          }
        }
      };
      take(webLists, limit);
      const web = hits.slice(0, limit);
      hits = web;
      take(newsLists, 4);
      if (newsLists.some((l) => l.length > 0)) engines.push('Google News');
      if (hits.length === 0) {
        hits = await searchWikipediaFallback(queries[0], Math.min(4, limit));
        if (hits.length > 0) engines.push('Wikipedia');
      }
      if (hits.length === 0) {
        return { ok: false, summary: `No web results found for "${queries.join(' / ')}"` };
      }
      hits = hits.slice(0, limit + 4);

      // Read the pages so the answer comes from the pages, not one-line snippets.
      // Tavily already returns clean raw_content markdown on many results — only fetch pages that still lack rich content.
      const terms = queryTerms([raw, ...queries]);
      const pageTexts = new Map<WebSearchHit, string>();
      for (const h of hits) {
        if (h.content && h.content.length >= 450 && !lowSignal(h.content, terms)) {
          pageTexts.set(h, h.content);
        }
      }
      const toRead = hits.filter((h) => !pageTexts.has(h) && /^https?:/i.test(h.url) && !SKIP_READ.test(h.url)).slice(0, deep ? 10 : 6);
      const texts = await Promise.all(toRead.map((h) => readPage(h.url, 20000)));
      toRead.forEach((h, i) => {
        if (texts[i] && !lowSignal(texts[i], terms)) pageTexts.set(h, texts[i]);
      });
      if (config.renderJsPages !== false) {
        const toRender = toRead.filter((h) => deep || !pageTexts.has(h)).slice(0, deep ? 6 : 3);
        const rendered = await Promise.all(toRender.map((h) => readPageRendered(h.url, 20000)));
        toRender.forEach((h, i) => {
          if (rendered[i] && !lowSignal(rendered[i], terms)) {
            const prev = pageTexts.get(h);
            if (!prev || rendered[i].length > prev.length * 1.2) pageTexts.set(h, rendered[i]);
          }
        });
      }
      await selectPassages(raw, hits, pageTexts, terms);
      const readCount = pageTexts.size;
      hits = hits.slice(0, limit + 2);

      const engine = Array.from(new Set(engines)).join(' + ');
      const warnSuffix = providerWarnings.length ? ` (${providerWarnings[0]})` : '';
      return {
        ok: true,
        summary: `Searched ${engine} for ${queries.map((q) => `"${q}"`).join(', ')} — ${hits.length} results${readCount ? `, read ${readCount} pages` : ''}${warnSuffix}`,
        data: {
          query: queries.join(' | '),
          engine,
          hits,
          sources: hits.map((h) => ({ title: h.title, url: h.url })),
          formatted: formatSourcesForModel(hits),
        },
      };
    }

    if (action === 'fetch_url') {
      const url = String(params.url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        return { ok: false, summary: 'Valid http(s) URL required' };
      }
      try {
        const res = await fetchPublicUrl(url);
        if (!res.ok) return { ok: false, summary: `HTTP ${res.status} fetching ${url}` };
        const html = await res.text();
        const cleaned = extractMainText(html).slice(0, 4000);
        return { ok: true, summary: `Fetched ${cleaned.length} chars from ${url}`, data: { url, text: cleaned } };
      } catch (err) {
        return { ok: false, summary: 'Failed to fetch URL', error: err instanceof Error ? err.message : String(err) };
      }
    }

    return { ok: false, summary: `Unknown web_search action: ${action}` };
  },
};

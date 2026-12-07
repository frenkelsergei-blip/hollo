/**
 * Deep answers: for a question that needs real research ("תחקור לעומק…", "deep research…"), Hollo
 * hands it to Claude Code with its own web search and page reading, instead of a local model
 * reading scraped snippets. Read-only: Claude may only search and read the web. Never used for
 * private conversations or in Local only mode.
 */
import { execCli } from '../platform';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { HolloAppState } from '../types';
import { buildExecEnv, resolveCliBinary } from './providers';

const execFileAsync = promisify(execFile);

/** "Research", "dig into", "תחקור", "לעומק", "מחקר": a request for a thorough, sourced answer. */
const DEEP = /\b(deep[- ]?research|research (this|it|deeply|thoroughly)|dig (deep|into)|in[- ]depth|thorough(ly)? research)\b|(תחקור|תחקרי|חקור|מחקר מעמיק|מחקר על|לעומק|בהעמקה|תעמיק|תבדוק היטב|תבדוק ממש)/i;

export function wantsDeepResearch(message: string): boolean {
  return DEEP.test(message);
}

/** The research instructions around the user's question. */
export function researchPrompt(question: string, today = new Date()): string {
  const he = /[֐-׿]/.test(question);
  return [
    `Today is ${today.toDateString()}. Research this question on the web before answering:`,
    '',
    question.trim(),
    '',
    'Search several times with different wording, open and read the best pages (official sites first), and check that dates and numbers are current.',
    'Then answer clearly and concretely: the answer first, then the key details. Say plainly what you could not confirm.',
    'Your final message is shown to the user as is: start directly with the answer, never with what you did or are about to do.',
    he ? 'Write the answer in Hebrew.' : 'Answer in the language of the question.',
    'Cite sources inline as [1], [2]… and end with a line "Sources:" followed by one numbered line per source: "[n] Title — URL".',
  ].join('\n');
}

/**
 * The Claude Code call. Haiku by default (cheap, good at search-and-summarize); Sonnet or Opus when
 * you choose them in Connections → Web Search. A spending cap stops a runaway search.
 */
export function researchArgs(question: string, cfg: Record<string, unknown> = {}): string[] {
  const model = ['haiku', 'sonnet', 'opus'].includes(String(cfg.deepResearchModel)) ? String(cfg.deepResearchModel) : 'haiku';
  const cap = Number(cfg.deepResearchMaxUsd);
  return [
    '-p', researchPrompt(question), '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'WebSearch,WebFetch',
    '--model', model, '--max-budget-usd', String(cap > 0 ? cap : model === 'haiku' ? 0.25 : 0.75),
  ];
}

/** Split the answer from its "Sources:" list → text + sources for the chat's source chips. */
export function splitSources(answer: string): { text: string; sources: Array<{ title: string; url: string }> } {
  const m = answer.match(/\n\s*(?:\*\*)?(?:Sources|מקורות)(?:\*\*)?\s*:?\s*\n([\s\S]+)$/i);
  if (!m) return { text: answer.trim(), sources: [] };
  const sources: Array<{ title: string; url: string }> = [];
  for (const line of m[1].split('\n')) {
    const url = line.match(/https?:\/\/[^\s)>\]]+/)?.[0];
    if (!url) continue;
    const title = line
      .replace(url, '')
      .replace(/^\s*(?:[-*•]\s*)?(?:\[\d+\]|\d+[.)])\s*/, '')
      .replace(/[—–-]\s*$/, '')
      .replace(/[()[\]<>]/g, '')
      .trim();
    sources.push({ title: title || new URL(url).host, url });
  }
  return sources.length ? { text: answer.slice(0, m.index).trim(), sources } : { text: answer.trim(), sources: [] };
}

/** A first sentence about the work itself ("I confirmed it… now I'm writing the answer.") is dropped. */
export function dropNarration(answer: string): string {
  const m = answer.match(/^([^\n]{0,300}?(?:now I(?:'m| am) (?:writing|drafting|putting)|let me (?:write|put|summari[sz]e)|here(?:'s| is) (?:the|my) (?:answer|summary)|ועכשיו אני (?:מנסח|כותב|מסכם)|עכשיו אני (?:מנסח|כותב|מסכם)|הנה התשובה)[^.:!\n]*[.:!]?)\s*/i);
  return m && answer.length - m[0].length > 40 ? answer.slice(m[0].length).trim() : answer;
}

/** Can a deep answer run now? (Claude Code installed, cloud allowed) */
export function deepResearchAvailable(state: HolloAppState): boolean {
  if (state.modelRoutingMode === 'local_only') return false;
  if (state.connectorConfigs?.web_search?.noDeepResearch === true) return false;
  return Boolean(resolveCliBinary(state.credentials.claudeCliPath || '', ['claude']));
}

export async function deepResearch(state: HolloAppState, question: string): Promise<{ ok: boolean; text: string; sources: Array<{ title: string; url: string }>; error?: string }> {
  const bin = resolveCliBinary(state.credentials.claudeCliPath || '', ['claude']);
  if (!bin) return { ok: false, text: '', sources: [], error: 'Claude Code is not installed' };
  try {
    const p = execCli(
      bin,
      researchArgs(question, state.connectorConfigs?.web_search || {}),
      { timeout: 5 * 60 * 1000, maxBuffer: 8 * 1024 * 1024, env: buildExecEnv() }
    );
    p.child.stdin?.end();
    const { stdout } = await p;
    let answer = stdout.trim();
    try {
      const j = JSON.parse(stdout) as { result?: string; is_error?: boolean };
      if (j.is_error) return { ok: false, text: '', sources: [], error: String(j.result || 'Claude could not finish') };
      answer = String(j.result || '').trim();
    } catch {
      // plain text
    }
    if (!answer) return { ok: false, text: '', sources: [], error: 'No answer came back' };
    return { ok: true, ...splitSources(dropNarration(answer)) };
  } catch (err) {
    return { ok: false, text: '', sources: [], error: err instanceof Error ? err.message.split('\n')[0] : String(err) };
  }
}

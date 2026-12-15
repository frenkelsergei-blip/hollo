/**
 * Which of the models someone has installed should Hollo use for everyday chat, voice and the
 * small jobs it does on this computer? Nobody has to have a particular model: Hollo looks at what
 * LM Studio or Ollama lists and takes the best one for an assistant that calls tools.
 *
 * Pure (no Node or Electron), so Settings can show the same choice the router makes.
 */

/** Not for chat: embeddings, speech, rerankers, tiny models, Ollama's cloud tags */
const NOT_CHAT = /embed|whisper|tts|rerank|phonon|guard|\b\d{1,3}m\b|[:-]cloud\b/i;

/**
 * Best first. Families that, in Dec 2026, follow tool instructions well at a size a laptop runs.
 * Measured on a 24 GB Mac (58 everyday Hebrew/English requests, 64 group messages): Qwen 3.5 9B,
 * gpt-oss 20B and Gemma 4 12B picked the right tool 47 to 50 times; Qwen and gpt-oss read 60 group
 * messages right, Gemma 57. Qwen needs half of gpt-oss's memory, so it still loads beside the
 * apps people keep open, and comes first.
 */
const FAMILIES: RegExp[] = [
  /qwen3\.5(?!.*(?:coder|-vl))/i,
  /gpt-oss/i,
  /gemma-?4/i,
  /qwen3(?!.*(?:coder|-vl))/i,
  /gemma-?3/i,
  /llama-?4/i,
  /llama-?3/i,
  /mistral|ministral/i,
  /phi-?4/i,
];

/** Coding-only and see-only models answer chat worse: used only when nothing else is there */
const LAST = /coder|code|-vl\b|-vl-|vision|llava|ocr/i;

/** Rank installed model names for everyday chat, best first (non-chat models dropped). */
export function rankLocalChatModels(names: string[]): string[] {
  const chat = [...new Set(names)].filter((n) => n && !NOT_CHAT.test(n));
  const score = (n: string) => {
    const family = FAMILIES.findIndex((re) => re.test(n));
    return (LAST.test(n) ? 100 : 0) + (family < 0 ? FAMILIES.length : family);
  };
  return chat
    .map((n, i) => ({ n, i, s: score(n) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.n);
}

/** The model Hollo uses when a route says "best local model", or null when there is none. */
export function bestLocalChatModel(names: string[] | undefined): string | null {
  return rankLocalChatModels(names || [])[0] || null;
}

/** The model name a route uses for "the best local model on this computer" */
export const BEST_LOCAL = 'local-model';

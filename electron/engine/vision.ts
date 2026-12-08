import fs from 'fs';
import os from 'os';
import path from 'path';
import type { HolloAppState } from '../types';
import { absorbUsage, resolveCliBinary, resolveLiveLmStudio, runCli, stripThinking, type TokenMeter } from './providers';
import { recordModelCall } from './usageLog';
import { hasLocalModelEndpoint } from './modelMode';
import { DEFAULT_FREE_OPENROUTER_MODEL, isFreeOpenRouterModel } from './openrouterFree';
import { buildPersonaPrompt } from './persona';

/**
 * Pictures in the chat: you attach a photo (button, paste, drag, phone camera) and ask about it.
 * A local model that can see (LM Studio / Ollama vision models, e.g. Gemma 4) looks first; only when
 * there is none, and the conversation is not private, does the picture go to a cloud model you set up.
 */

export interface ChatImageInput {
  /** image/jpeg, image/png, image/webp or image/gif */
  mime: string;
  /** base64, no data: prefix */
  data: string;
}

export interface VisionTarget {
  kind: 'lmstudio' | 'ollama' | 'gemini' | 'claude' | 'openai' | 'openrouter' | 'claude-cli' | 'codex-cli';
  model: string;
  local: boolean;
  /** Short name shown under the answer */
  label: string;
  baseUrl?: string;
}

export interface VisionAnswer {
  text: string;
  model: string;
  label: string;
  local: boolean;
}

const MIME_OK = /^image\/(jpeg|png|webp|gif)$/;
/** ~9 MB of base64 per picture; the app sends them scaled down to ~1600 px so this is far more than needed */
const MAX_B64 = 12_000_000;
export const MAX_IMAGES = 4;

/** Keep only well-formed pictures (the phone sends these over the network). */
export function cleanImages(input: unknown): ChatImageInput[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((x): x is ChatImageInput => Boolean(x) && typeof x === 'object' &&
      typeof (x as ChatImageInput).mime === 'string' && MIME_OK.test((x as ChatImageInput).mime) &&
      typeof (x as ChatImageInput).data === 'string' && (x as ChatImageInput).data.length > 0 &&
      (x as ChatImageInput).data.length <= MAX_B64 && /^[A-Za-z0-9+/=]+$/.test((x as ChatImageInput).data.slice(0, 200)))
    .slice(0, MAX_IMAGES)
    .map((x) => ({ mime: x.mime, data: x.data }));
}

/** Local model names that can see pictures, when the server does not say (older LM Studio, plain lists). */
const VISION_NAME = /gemma-?[34](?!.*\b(?:1b|270m)\b)|[-_.]vl\b|-vl-|llava|vision|pixtral|minicpm-?v|moondream|bakllava|internvl|smolvlm|granite.*vision|llama-?4|mistral-small-3\.[12]/i;
export function looksVisionCapable(name: string): boolean {
  return VISION_NAME.test(name) && !/embed|whisper|tts/i.test(name);
}

async function getJson(url: string, timeoutMs = 2500, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, redirect: 'error' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** LM Studio's vision models, loaded ones first. Uses the REST API's `capabilities.vision` when it is there. */
async function lmStudioVision(state: HolloAppState): Promise<VisionTarget[]> {
  if (!hasLocalModelEndpoint(state, 'lmstudio')) return [];
  const live = await resolveLiveLmStudio(state.credentials.lmstudioUrl).catch(() => null);
  if (!live) return [];
  type V1 = { models?: Array<{ key?: string; type?: string; capabilities?: { vision?: boolean }; loaded_instances?: Array<{ id?: string }> }> };
  type V0 = { data?: Array<{ id?: string; type?: string; state?: string }> };
  const v1 = (await getJson(`${live.baseUrl}/api/v1/models`)) as V1 | null;
  let found: Array<{ id: string; loaded: boolean }> = [];
  if (v1?.models?.length) {
    found = v1.models
      .filter((m) => m.capabilities?.vision && m.key)
      .map((m) => ({ id: m.loaded_instances?.[0]?.id || String(m.key), loaded: Boolean(m.loaded_instances?.length) }));
  } else {
    const v0 = (await getJson(`${live.baseUrl}/api/v0/models`)) as V0 | null;
    if (v0?.data?.length) {
      found = v0.data.filter((m) => m.type === 'vlm' && m.id).map((m) => ({ id: String(m.id), loaded: m.state === 'loaded' }));
    } else {
      found = live.models.filter(looksVisionCapable).map((id) => ({ id, loaded: true }));
    }
  }
  found.sort((a, b) => Number(b.loaded) - Number(a.loaded));
  return found.slice(0, 2).map((m) => ({ kind: 'lmstudio', model: m.id, local: true, label: m.id, baseUrl: live.baseUrl }));
}

/** Ollama models whose `capabilities` include vision. */
async function ollamaVision(state: HolloAppState): Promise<VisionTarget[]> {
  if (!hasLocalModelEndpoint(state, 'ollama')) return [];
  const base = (state.credentials.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const tags = (await getJson(`${base}/api/tags`, 1500)) as { models?: Array<{ name?: string }> } | null;
  const names = (tags?.models || []).map((m) => String(m.name || '')).filter((n) => n && !/(?:^|[:-])cloud(?:$|[:-])/i.test(n));
  const out: VisionTarget[] = [];
  for (const name of names.slice(0, 12)) {
    const show = (await getJson(`${base}/api/show`, 2500, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }),
    })) as { capabilities?: string[] } | null;
    const vision = show?.capabilities ? show.capabilities.includes('vision') : looksVisionCapable(name);
    if (vision) out.push({ kind: 'ollama', model: name, local: true, label: name, baseUrl: base });
    if (out.length >= 2) break;
  }
  return out;
}

/** Cloud models that can see, from the keys and CLIs you set up (cheapest fast ones). */
export function cloudVisionTargets(state: HolloAppState): VisionTarget[] {
  const c = state.credentials;
  const out: VisionTarget[] = [];
  if (c.geminiApiKey) out.push({ kind: 'gemini', model: 'gemini-2.5-flash', local: false, label: 'Gemini 2.5 Flash' });
  if (c.anthropicApiKey) out.push({ kind: 'claude', model: 'claude-haiku-5-5', local: false, label: 'Claude Haiku' });
  if (c.openaiApiKey) out.push({ kind: 'openai', model: 'gpt-4.1-mini', local: false, label: 'GPT-4.1 mini' });
  if (c.openrouterApiKey) {
    const chosen = c.openrouterCustomModel?.trim();
    const model = chosen && isFreeOpenRouterModel(chosen) && looksVisionCapable(chosen) ? chosen : DEFAULT_FREE_OPENROUTER_MODEL;
    out.push({ kind: 'openrouter', model, local: false, label: `OpenRouter ${model.replace(/:free$/, '')}` });
  }
  if (resolveCliBinary(c.claudeCliPath, ['claude'])) out.push({ kind: 'claude-cli', model: 'haiku', local: false, label: 'Claude (Claude Code)' });
  if (resolveCliBinary(c.codexCliPath, ['codex'])) out.push({ kind: 'codex-cli', model: '', local: false, label: 'Codex' });
  return out;
}

/** Who looks at the picture, in order. Private chats and "local only" never reach the cloud. */
export async function findVisionTargets(state: HolloAppState, opts: { privateOnly?: boolean } = {}): Promise<VisionTarget[]> {
  const mode = state.modelRoutingMode;
  const local = mode === 'cloud_only' && !opts.privateOnly ? [] : [...(await lmStudioVision(state)), ...(await ollamaVision(state))];
  if (opts.privateOnly || mode === 'local_only') return local;
  const cloud = cloudVisionTargets(state);
  return mode === 'cloud_only' ? cloud : [...local, ...cloud];
}

function systemFor(state: HolloAppState): string {
  return [
    buildPersonaPrompt(state, { voiceMode: false }),
    `Current local date & time: ${new Date().toLocaleString('en-US')}.`,
    'The user attached one or more pictures (photos, screenshots, documents). Look at them carefully and answer the question about them.',
    'Read any text in them exactly. If something is unclear or cut off, say so instead of guessing. Reply in the language the user wrote in (Hebrew if they wrote Hebrew).',
  ].join('\n\n');
}

function defaultQuestion(prompt: string): string {
  return prompt.trim() || 'What is in this picture? Describe what matters in it briefly.';
}

async function postJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number, meter?: TokenMeter): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
    const json = await res.json();
    if (meter) absorbUsage(meter, json);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

type Turn = { role: 'user' | 'assistant'; content: string };

/** OpenAI-style message list (LM Studio, OpenAI, OpenRouter): the pictures go with the newest question. */
export function openAiMessages(system: string, history: Turn[], prompt: string, images: ChatImageInput[]) {
  return [
    { role: 'system', content: system },
    ...history,
    {
      role: 'user',
      content: [
        { type: 'text', text: defaultQuestion(prompt) },
        ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } })),
      ],
    },
  ];
}

function writeTemp(images: ChatImageInput[]): { files: string[]; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-img-'));
  const files = images.map((img, i) => {
    const file = path.join(dir, `picture-${i + 1}.${img.mime.split('/')[1].replace('jpeg', 'jpg')}`);
    fs.writeFileSync(file, Buffer.from(img.data, 'base64'));
    return file;
  });
  return { files, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

async function askTarget(t: VisionTarget, state: HolloAppState, system: string, history: Turn[], prompt: string, images: ChatImageInput[], meter: TokenMeter = {}): Promise<string> {
  const c = state.credentials;
  const question = defaultQuestion(prompt);
  switch (t.kind) {
    case 'lmstudio': {
      const data = (await postJson(`${t.baseUrl}/v1/chat/completions`, {
        model: t.model, messages: openAiMessages(system, history, prompt, images), temperature: 0.4, reasoning_effort: 'none',
      }, {}, 180_000, meter)) as { choices?: Array<{ message?: { content?: string } }> };
      return stripThinking(data.choices?.[0]?.message?.content || '');
    }
    case 'ollama': {
      const data = (await postJson(`${t.baseUrl}/api/chat`, {
        model: t.model, stream: false, keep_alive: '30m', think: false,
        messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: question, images: images.map((i) => i.data) }],
        options: { num_ctx: 16384 },
      }, {}, 180_000, meter)) as { message?: { content?: string } };
      return stripThinking(data.message?.content || '');
    }
    case 'openai':
    case 'openrouter': {
      const url = t.kind === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
      const key = t.kind === 'openai' ? c.openaiApiKey : c.openrouterApiKey;
      const data = (await postJson(url, { model: t.model, messages: openAiMessages(system, history, prompt, images), temperature: 0.4 }, {
        Authorization: `Bearer ${key}`, ...(t.kind === 'openrouter' ? { 'X-Title': 'Hollo Personal Assistant' } : {}),
      }, 90_000, meter)) as { choices?: Array<{ message?: { content?: string } }> };
      return stripThinking(data.choices?.[0]?.message?.content || '');
    }
    case 'gemini': {
      const data = (await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${t.model}:generateContent?key=${encodeURIComponent(c.geminiApiKey)}`,
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [
            ...history.map((h) => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }] })),
            { role: 'user', parts: [{ text: question }, ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } }))] },
          ],
        }, {}, 90_000, meter)) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
    }
    case 'claude': {
      const data = (await postJson('https://api.anthropic.com/v1/messages', {
        model: t.model, max_tokens: 2048, system,
        messages: [
          ...history,
          { role: 'user', content: [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: question }] },
        ],
      }, { 'x-api-key': c.anthropicApiKey, 'anthropic-version': '2023-06-01' }, 90_000, meter)) as { content?: Array<{ type: string; text?: string }> };
      return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text || '').join('\n');
    }
    case 'claude-cli':
    case 'codex-cli': {
      const tmp = writeTemp(images);
      try {
        const talk = history.map((h) => `${h.role.toUpperCase()}: ${h.content}`).join('\n\n');
        const text = `${system}\n\n${talk ? `${talk}\n\n` : ''}USER: ${question}`;
        if (t.kind === 'claude-cli') {
          const bin = resolveCliBinary(c.claudeCliPath, ['claude'])!;
          return await runCli(bin, ['-p', `${text}\n\n(The pictures are these files; open them with the Read tool: ${tmp.files.join(', ')})`,
            '--output-format', 'text', '--allowedTools', 'Read', '--model', t.model], 120_000);
        }
        const bin = resolveCliBinary(c.codexCliPath, ['codex'])!;
        return await runCli(bin, ['exec', '--skip-git-repo-check', ...tmp.files.flatMap((f) => ['-i', f]), text], 120_000);
      } finally {
        tmp.cleanup();
      }
    }
  }
}

/** Ask about the pictures: tries each model that can see, in order, until one answers. */
export async function answerAboutImages(
  state: HolloAppState,
  prompt: string,
  images: ChatImageInput[],
  history: Turn[],
  opts: { privateOnly?: boolean } = {},
): Promise<VisionAnswer | { text: ''; error: 'none' | 'failed'; detail?: string }> {
  const targets = await findVisionTargets(state, opts);
  if (!targets.length) return { text: '', error: 'none' };
  const system = systemFor(state);
  const errors: string[] = [];
  const PROVIDER: Record<VisionTarget['kind'], string> = { lmstudio: 'lmstudio', ollama: 'ollama', openai: 'codex', openrouter: 'openrouter', gemini: 'gemini', claude: 'claude', 'claude-cli': 'claude', 'codex-cli': 'codex' };
  const turns = history.slice(-6);
  // for the usage log: the words sent, plus ~1,000 tokens a picture when the model doesn't say
  const inputText = [system, ...turns.map((h) => h.content), prompt].join('\n');
  for (const t of targets) {
    const meter: TokenMeter = {};
    const started = Date.now();
    const note = (outputText: string, error?: string) => {
      recordModelCall({ provider: PROVIDER[t.kind], model: t.model, kind: 'vision', feature: 'vision', inputText, outputText, usage: meter,
        latencyMs: Date.now() - started, ok: !error, error, viaPlan: t.kind.endsWith('-cli'), estimatedExtraIn: images.length * 1000 });
    };
    try {
      const text = (await askTarget(t, state, system, turns, prompt, images, meter)).trim();
      note(text, text ? undefined : 'empty answer');
      if (text) return { text, model: t.model, label: t.label, local: t.local };
      errors.push(`${t.label}: empty answer`);
    } catch (err) {
      note('', err instanceof Error ? err.message : String(err));
      errors.push(`${t.label}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
    }
  }
  return { text: '', error: 'failed', detail: errors.join(' · ') };
}

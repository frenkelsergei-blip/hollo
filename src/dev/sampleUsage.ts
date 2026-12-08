/** Preview only: about six weeks of made-up model calls for the Usage screen (fixed seed, so screenshots repeat). */
import { estimateTokens, priceCall, type UsageEvent, type UsageFeature, type UsageStep } from '../../electron/engine/usageStats';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

type Pick = { provider: string; model: string; viaPlan?: boolean; w: number };
const MIX: Record<string, { w: number; kind?: UsageEvent['kind']; route?: string; in: [number, number]; out: [number, number]; ms: [number, number]; models: Pick[] }> = {
  chat: { w: 34, route: 'chat', in: [1800, 5200], out: [60, 420], ms: [900, 3400], models: [
    { provider: 'lmstudio', model: 'google/gemma-4-12b', w: 62 }, { provider: 'ollama', model: 'qwen3.5:9b', w: 10 },
    { provider: 'gemini', model: 'gemini-2.5-flash', w: 16 }, { provider: 'claude', model: 'sonnet', w: 8 }, { provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free', w: 4 },
  ] },
  voice: { w: 10, route: 'chat', in: [1500, 3800], out: [30, 160], ms: [600, 1600], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 85 }, { provider: 'gemini', model: 'gemini-2.5-flash', w: 15 }] },
  watches: { w: 14, route: 'research', in: [2400, 7000], out: [80, 300], ms: [1500, 6000], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 70 }, { provider: 'gemini', model: 'gemini-2.5-flash', w: 30 }] },
  helpers: { w: 8, route: 'research', in: [3000, 9000], out: [120, 500], ms: [2000, 9000], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 55 }, { provider: 'claude', model: 'claude-cli', viaPlan: true, w: 30 }, { provider: 'gemini', model: 'gemini-2.5-flash', w: 15 }] },
  brief: { w: 2, route: 'writing', in: [6000, 14000], out: [400, 900], ms: [4000, 12000], models: [{ provider: 'gemini', model: 'gemini-2.5-pro', w: 60 }, { provider: 'lmstudio', model: 'google/gemma-4-12b', w: 40 }] },
  memory: { w: 9, in: [800, 2600], out: [40, 200], ms: [400, 1400], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 90 }, { provider: 'ollama', model: 'qwen3.5:9b', w: 10 }] },
  messages: { w: 6, in: [2000, 8000], out: [60, 300], ms: [1200, 5000], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 100 }] },
  vision: { w: 3, kind: 'vision', in: [1200, 2600], out: [80, 260], ms: [2200, 4200], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 80 }, { provider: 'gemini', model: 'gemini-2.5-flash', w: 20 }] },
  discover: { w: 5, in: [3000, 9000], out: [200, 600], ms: [2000, 7000], models: [{ provider: 'gemini', model: 'gemini-2.5-flash', w: 60 }, { provider: 'lmstudio', model: 'google/gemma-4-12b', w: 40 }] },
  coding: { w: 1.4, kind: 'agent', route: 'coding', in: [40000, 260000], out: [3000, 22000], ms: [60000, 600000], models: [{ provider: 'claude', model: 'claude-cli', viaPlan: true, w: 70 }, { provider: 'codex', model: 'codex-cli', viaPlan: true, w: 30 }] },
  meetings: { w: 1, in: [9000, 30000], out: [500, 1400], ms: [8000, 30000], models: [{ provider: 'lmstudio', model: 'google/gemma-4-12b', w: 100 }] },
  stt: { w: 7, kind: 'stt', in: [0, 0], out: [0, 0], ms: [300, 900], models: [{ provider: 'whisper', model: 'whisper-large-v3-turbo', w: 92 }, { provider: 'azure', model: 'he-IL', w: 8 }] },
  tts: { w: 7, kind: 'tts', in: [0, 0], out: [0, 0], ms: [200, 800], models: [{ provider: 'azure', model: 'he-IL-HilaNeural', w: 55 }, { provider: 'kokoro', model: 'af_heart', w: 45 }] },
};

export function sampleUsageEvents(now = Date.now()): UsageEvent[] {
  const r = rng(7);
  const between = ([a, b]: [number, number]) => Math.round(a + (b - a) * r());
  const choose = <T extends { w: number }>(list: T[]): T => {
    const total = list.reduce((s, x) => s + x.w, 0);
    let x = r() * total;
    for (const it of list) { if ((x -= it.w) <= 0) return it; }
    return list[list.length - 1];
  };
  const features = Object.entries(MIX).map(([k, v]) => ({ key: k as UsageFeature, ...v }));
  const out: UsageEvent[] = [];
  for (let day = 44; day >= 0; day--) {
    const date = new Date(now);
    date.setDate(date.getDate() - day);
    const weekend = date.getDay() === 5 || date.getDay() === 6;
    const n = Math.round((weekend ? 28 : 52) * (0.7 + r() * 0.7) * (day > 30 ? 0.8 : 1));
    for (let i = 0; i < n; i++) {
      // busier in the morning and evening
      const hour = choose([{ h: 7, w: 6 }, { h: 8, w: 9 }, { h: 9, w: 8 }, { h: 10, w: 6 }, { h: 11, w: 5 }, { h: 12, w: 4 }, { h: 13, w: 4 }, { h: 14, w: 4 }, { h: 15, w: 4 },
        { h: 16, w: 5 }, { h: 17, w: 5 }, { h: 18, w: 4 }, { h: 19, w: 5 }, { h: 20, w: 7 }, { h: 21, w: 8 }, { h: 22, w: 6 }, { h: 23, w: 3 }, { h: 2, w: 1 }, { h: 5, w: 1 }]).h;
      const at = new Date(date);
      at.setHours(hour, Math.floor(r() * 60), Math.floor(r() * 60), 0);
      if (at.getTime() > now) continue;
      const f = choose(features);
      const m = choose(f.models);
      const kind = f.kind || 'text';
      const step: UsageStep = r() < 0.06 ? 'escalation' : r() < 0.05 ? 'retry' : r() < 0.03 ? 'fallback' : 'main';
      const ok = r() > 0.025;
      const e: UsageEvent = {
        at: at.getTime(), provider: m.provider, model: m.model, feature: f.key, kind, route: f.route, step: f.route ? step : undefined,
        tokensIn: kind === 'stt' || kind === 'tts' ? 0 : between(f.in), tokensOut: kind === 'stt' || kind === 'tts' ? 0 : between(f.out),
        estimated: m.viaPlan ? true : undefined, latencyMs: between(f.ms), ok, costUsd: 0, viaPlan: m.viaPlan,
        audioSec: kind === 'stt' ? between([2, 14]) : undefined, chars: kind === 'tts' ? between([40, 380]) : undefined,
      };
      Object.assign(e, priceCall(e));
      out.push(e);
    }
  }
  void estimateTokens;
  return out.sort((a, b) => a.at - b.at);
}

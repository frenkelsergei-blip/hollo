import type { ModelConfig, ModelRoutingMode, HolloAppState, ProviderId } from '../types';
import { assistantNames } from './assistantNames';

export function isModelRoutingMode(value: unknown): value is ModelRoutingMode {
  return value === 'auto' || value === 'local_only' || value === 'cloud_only';
}

export function isLocalProvider(provider: ProviderId): provider is 'ollama' | 'lmstudio' {
  return provider === 'ollama' || provider === 'lmstudio';
}

export function hasLocalModelEndpoint(state: HolloAppState, provider: 'ollama' | 'lmstudio'): boolean {
  const address = provider === 'ollama' ? state.credentials.ollamaUrl : state.credentials.lmstudioUrl;
  if (!address?.trim()) return true; // The adapters default to loopback.
  try {
    const url = new URL(address);
    return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function canUseModel(state: HolloAppState, model: ModelConfig, requiresLocal = false): boolean {
  const provider = model.provider;
  if (state.modelRoutingMode === 'cloud_only') return !requiresLocal && !isLocalProvider(provider);
  if (requiresLocal || state.modelRoutingMode === 'local_only') {
    return isLocalProvider(provider) && hasLocalModelEndpoint(state, provider) &&
      (provider !== 'ollama' || !isOllamaCloudTag(model.modelName));
  }
  return true;
}

export function isOllamaCloudTag(name: string): boolean {
  return /(?:^|[:-])cloud(?:$|[:-])/i.test(name);
}

/** Standalone commands only, so a question about changing modes never changes settings. */
export function parseModelModeCommand(text: string, assistantName?: string): ModelRoutingMode | null {
  let command = text.trim().toLowerCase().replace(/[’'״"׳]/g, '').replace(/[.!]+$/, '').trim();
  const wake = assistantNames(assistantName).find((name) =>
    name && command.startsWith(name) && /[ ,:]/.test(command.charAt(name.length)));
  if (wake) command = command.slice(wake.length).replace(/^[,:\s]+/, '');
  if (/^(?:בבקשה\s+)?(?:תחזור|חזור|תעבור|עבור|תעביר|העבר)\s+(?:למצב\s+|ל)?(?:אוטומטי|אוטומט|auto)(?:\s+בבקשה)?$/i.test(command) ||
    /^(?:please )?(?:(?:switch|go|return|set routing) (?:back )?to |(?:use|enable) )(?:automatic(?: routing| mode)?|auto(?: mode)?)(?: please)?$/.test(command)) return 'auto';

  const hebrew = /^(?:בבקשה\s+)?(?:מעכשיו\s+)?(?:(?:תעבור|עבור|תעביר|העבר)\s+(?:למצב\s+(?:של\s+)?)?|(?:תתחיל\s+)?(?:ת?(?:עבוד|שתמש)|להשתמש|לעבוד)\s+|(?=רק\s+))(?:מעכשיו\s+)?(?:על\s+)?(?:רק\s+)?(?:עם\s+)?(?:במודלים\s+|למודלים\s+|מודלים\s+|במצב\s+)?(?:ב|ל)?(לוק(?:א)?לי(?:ים|ת)?|מקומי(?:ים|ת)?|פנימי(?:ים)?|חיצוני(?:ים)?|ענן|קלאוד|local|cloud)(?:\s+בלבד|\s+רק)?(?:\s+(?:עכשיו|מעכשיו|בבקשה))*$/i.exec(command);
  if (hebrew) return /^(?:חיצוני|ענן|קלאוד|cloud)/i.test(hebrew[1]) ? 'cloud_only' : 'local_only';

  const english = /^(?:please )?(?:from now on )?(?:(?:switch|go|set routing) to|use|work with|start using) (?:only )?(local|cloud|online|external)(?: (?:models?|mode))?(?: only)?(?: (?:from now on|please))*$/.exec(command);
  if (english) return english[1] === 'local' ? 'local_only' : 'cloud_only';
  return null;
}

export function modelModeReply(mode: ModelRoutingMode, hebrew: boolean): string {
  if (mode === 'local_only') return hebrew
    ? 'עברתי למודלים מקומיים בלבד. המצב יישאר כך עד שתשנה אותו.'
    : 'Switched to local models only. This stays active until you change it.';
  if (mode === 'cloud_only') return hebrew
    ? 'עברתי למודלי ענן בלבד. המצב יישאר כך עד שתשנה אותו.'
    : 'Switched to cloud models only. This stays active until you change it.';
  return hebrew
    ? 'חזרתי לניתוב אוטומטי. אבחר מודל לפי הבקשה והזמינות.'
    : 'Automatic routing is active. I’ll choose a model based on the request and availability.';
}

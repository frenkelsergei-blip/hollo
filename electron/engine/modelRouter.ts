import { BEST_LOCAL, bestLocalChatModel } from './localPick';
import { limits as deadlineLimits, withDeadline } from './deadline';
import {
  ModelConfig,
  HolloAppState,
  ProviderHealth,
  ProviderId,
  ReasoningEffort,
  RoutingDecision,
  RoutingPolicy,
} from '../types';
import { connectedSourcesNote } from './connectedSources';
import { holdsSecrets, scanPromptPrivacy } from './privacyGuard';
import { classifyTask } from './taskClassifier';
import { checkProviderHealth, invokeModel, ProviderMessage } from './providers';
import { currentUsageTag, withUsage, type UsageTag } from './usageLog';
import { buildPersonaPrompt } from './persona';
import { pageExcerpt, recallMemories } from './brain';
import { canUseModel, hasLocalModelEndpoint, isLocalProvider, isOllamaCloudTag } from './modelMode';


export { weakAnswerReason } from './weakAnswer';
import { weakAnswerReason } from './weakAnswer';
import { modelJson } from './modelJson';

const ALL_PROVIDERS: ProviderId[] = ['ollama', 'lmstudio', 'openrouter', 'claude', 'codex', 'gemini'];

const cachedHealth = new Map<ProviderId, { timestamp: number; credentials: HolloAppState['credentials']; health: ProviderHealth }>();

export async function getAllProviderHealth(
  state: HolloAppState,
  forceRefresh = false
): Promise<Record<ProviderId, ProviderHealth>> {
  return await getProviderHealth(state, ALL_PROVIDERS, forceRefresh) as Record<ProviderId, ProviderHealth>;
}

type HealthMap = Partial<Record<ProviderId, ProviderHealth>>;

/**
 * A CLI provider whose last call failed because it isn't signed in or set up counts as not
 * configured for a while: `--version` works without sign-in, so the health check alone would keep
 * sending requests to it.
 */
const CLI_PROVIDERS = new Set<ProviderId>(['claude', 'codex', 'gemini']);
const SETUP_ERROR = /not (logged|signed) in|log ?in|sign ?in|auth|unauthori[sz]ed|forbidden|\b40[13]\b|api key|credential|not configured|no access|permission denied|quota/i;
const providerFailures = new Map<ProviderId, { until: number; detail: string }>();
const PROVIDER_FAILURE_MS = 10 * 60_000;

export function noteProviderResult(provider: ProviderId, error?: string, now = Date.now()): void {
  if (!CLI_PROVIDERS.has(provider)) return;
  if (!error) providerFailures.delete(provider);
  else if (SETUP_ERROR.test(error)) providerFailures.set(provider, { until: now + PROVIDER_FAILURE_MS, detail: error.replace(/\s+/g, ' ').slice(0, 160) });
}

export function withProviderFailures(health: ProviderHealth, now = Date.now()): ProviderHealth {
  const failed = providerFailures.get(health.provider);
  if (!failed || failed.until <= now || health.status !== 'online') return health;
  return { ...health, status: 'unconfigured', detail: `Last call failed: ${failed.detail}` };
}

async function getProviderHealth(state: HolloAppState, providers: ProviderId[], forceRefresh = false): Promise<HealthMap> {
  const credentials = state.credentials;
  const results = await Promise.all(providers.map(async (provider) => {
    const cached = cachedHealth.get(provider);
    if (!forceRefresh && cached?.credentials === credentials && Date.now() - cached.timestamp < 15000) return withProviderFailures(cached.health);
    const health = await checkProviderHealth(provider, credentials);
    cachedHealth.set(provider, { credentials, health, timestamp: Date.now() });
    return withProviderFailures(health);
  }));
  return Object.fromEntries(results.map((health) => [health.provider, health]));
}

export function getRoutingProviderHealth(state: HolloAppState, prompt: string, privateData = false): Promise<HealthMap> {
  const requiresLocal = privateData || scanPromptPrivacy(prompt, false).forceLocal || state.modelRoutingMode === 'local_only';
  return getProviderHealth(state, ALL_PROVIDERS.filter((provider) => {
    if (state.modelRoutingMode === 'cloud_only') return !requiresLocal && !isLocalProvider(provider);
    return !requiresLocal || (isLocalProvider(provider) && hasLocalModelEndpoint(state, provider));
  }));
}

function buildDynamicModelConfig(provider: ProviderId, modelName: string): ModelConfig {
  const isLocal = provider === 'ollama' || provider === 'lmstudio';
  return {
    id: `${provider}:${modelName}`,
    provider,
    modelName,
    displayName: `${modelName} (${provider})`,
    tier: isLocal ? 'local' : provider === 'codex' ? 'coding' : 'frontier',
    enabled: true,
    contextWindow: 128000,
    costPer1kTokens: isLocal ? 0 : 0.002,
    strengths: [],
  };
}

function discoveredLocalModels(state: HolloAppState, health?: HealthMap): ModelConfig[] {
  return (['ollama', 'lmstudio'] as const).flatMap((provider) =>
    [...new Set(health?.[provider]?.discoveredModels ?? [])]
      .filter((name) => !/embed|whisper|tts/i.test(name) &&
        !state.models.some((m) => m.provider === provider && (m.modelName === name || m.id === `${provider}:${name}`)))
      .map((name) => buildDynamicModelConfig(provider, name)));
}

function modelIsEligible(state: HolloAppState, model: ModelConfig, requiresLocal: boolean, health?: HealthMap): boolean {
  if (!canUseModel(state, model, requiresLocal)) return false;
  if ((requiresLocal || state.modelRoutingMode === 'local_only') && model.provider === 'ollama') {
    return !health?.ollama?.remoteModels?.includes(model.modelName);
  }
  return true;
}

function ollamaModelNames(state: HolloAppState, health: HealthMap, requiresLocal: boolean): string[] | undefined {
  const names = health.ollama?.discoveredModels;
  if (!requiresLocal && state.modelRoutingMode !== 'local_only') return names;
  return names?.filter((name) => !isOllamaCloudTag(name) && !health.ollama?.remoteModels?.includes(name));
}

function discoveredOrProviderModel(model: ModelConfig, health?: HealthMap): boolean {
  const names = health?.[model.provider]?.discoveredModels;
  if (model.modelName === BEST_LOCAL) return !names || bestLocalChatModel(names) !== null;
  if (!isLocalProvider(model.provider) || !names?.length) return true;
  return names.includes(model.modelName) ||
    (model.provider === 'ollama' && names.some((name) => name.split(':')[0] === model.modelName.split(':')[0]));
}

/**
 * Models whose last call failed (CLI not signed in, model name unknown, server down): tried last
 * for a while, so a dead Task-rule primary doesn't cost a failed attempt on every message.
 */
const recentFailures = new Map<string, number>();
const FAILURE_COOLDOWN_MS = 10 * 60_000;

/** Forget recent model failures (tests, or after the user changes provider settings). */
export function clearRecentModelFailures(): void {
  recentFailures.clear();
  providerFailures.clear();
}

export function planRoute(
  prompt: string,
  state: HolloAppState,
  healthMap?: HealthMap,
  overrideModelId?: string,
  overrideProvider?: ProviderId,
  overrideModelName?: string,
  overrideEffort?: ReasoningEffort,
  privateData = false,
): RoutingDecision {
  const policy: RoutingPolicy = state.routingPolicy;
  const privacy = scanPromptPrivacy(prompt, false);
  if (privateData) {
    privacy.forceLocal = privacy.hasSensitiveData = true;
    privacy.reasons.push('This conversation contains private messages');
  }
  const classification = classifyTask(prompt);
  const rule = state.routingRules.find((r) => r.category === classification.category) || state.routingRules[0];
  const requiresLocal = privacy.forceLocal || rule?.allowCloud === false;
  const canRoute = (model: ModelConfig) => modelIsEligible(state, model, requiresLocal, healthMap);

  const enabledModels = [...state.models.filter((m) => m.enabled), ...discoveredLocalModels(state, healthMap)];
  const byId = new Map(enabledModels.map((m) => [m.id, m]));
  // A pinned model (your pick in chat, an automation's model, an agent's model) is tried first;
  // if it fails, the request goes on through the normal chain instead of ending with no answer
  const thenTheRest = (pinnedId: string) => [
    pinnedId,
    ...planRoute(prompt, state, healthMap, undefined, undefined, undefined, overrideEffort, privateData).candidateChain.filter((id) => id !== pinnedId),
  ];

  // Explicit Provider + Model override (cascading selector)
  if (overrideProvider && ALL_PROVIDERS.includes(overrideProvider)) {
    const discovered = healthMap?.[overrideProvider]?.discoveredModels || [];
    const chosenModelName =
      overrideModelName?.trim() ||
      discovered[0] ||
      enabledModels.find((m) => m.provider === overrideProvider)?.modelName ||
      'default';
    const dynamicModel = buildDynamicModelConfig(overrideProvider, chosenModelName);
    if (canRoute(dynamicModel)) {
      return {
        selectedModel: dynamicModel,
        candidateChain: thenTheRest(dynamicModel.id),
        fallbacksAttempted: [],
        policy,
        reasoningEffort: overrideEffort || 'medium',
        classification,
        privacy,
        reason: `Pinned to ${overrideProvider} / ${chosenModelName}${overrideEffort ? ` (${overrideEffort} effort)` : ''}`,
        manualOverride: true,
      };
    }
  }

  // Manual override takes precedence unless Privacy-Strict blocks cloud
  if (overrideModelId && byId.has(overrideModelId)) {
    const manual = byId.get(overrideModelId)!;
    if (canRoute(manual)) {
      return {
        selectedModel: manual,
        candidateChain: thenTheRest(manual.id),
        fallbacksAttempted: [],
        policy,
        reasoningEffort: overrideEffort || 'medium',
        classification,
        privacy,
        reason: `Manually pinned to ${manual.displayName}`,
        manualOverride: true,
      };
    }
  }

  const ruleEffort: ReasoningEffort = overrideEffort || rule?.reasoningEffort || 'medium';

  // Build rule's primary model (supports custom provider + exact discovered model)
  let customPrimary: ModelConfig | null = null;
  if (rule?.primaryProvider && rule?.primaryModelName) {
    customPrimary = buildDynamicModelConfig(rule.primaryProvider, rule.primaryModelName);
  }

  let candidateIds = rule
    ? [rule.primaryModelId, ...rule.fallbackModelIds]
    : enabledModels.map((m) => m.id);

  // Add all remaining enabled models as last-resort safety net
  for (const m of enabledModels) {
    if (!candidateIds.includes(m.id)) {
      candidateIds.push(m.id);
    }
  }

  // Filter & reorder according to policy + privacy guard
  let candidates: ModelConfig[] = candidateIds
    .map((id) => byId.get(id))
    .filter((m): m is ModelConfig => Boolean(m));

  if (customPrimary) {
    candidates = [customPrimary, ...candidates.filter((c) => c.id !== customPrimary!.id)];
  }

  candidates = candidates.filter(canRoute);
  if (privateData) {
    const everyday = state.routingRules.find((r) => r.category === 'quick_chat')?.primaryModelId;
    const rank = (id: string) => (id === everyday ? 0 : /coder|code/i.test(id) ? 2 : 1);
    candidates.sort((a, b) => rank(a.id) - rank(b.id));
  } else if (policy === 'local_first') {
    candidates = [
      ...candidates.filter((m) => m.tier === 'local'),
      ...candidates.filter((m) => m.tier !== 'local'),
    ];
  } else if (policy === 'frontier_max') {
    candidates = [
      ...candidates.filter((m) => m.tier === 'frontier' || m.tier === 'coding'),
      ...candidates.filter((m) => m.tier === 'fast'),
      ...candidates.filter((m) => m.tier === 'local'),
    ];
  } else if (policy === 'cost_saver') {
    candidates = [...candidates].sort((a, b) => a.costPer1kTokens - b.costPer1kTokens);
  }

  // Prefer currently healthy providers first without discarding fallbacks
  if (healthMap) {
    const online = candidates.filter((m) => healthMap[m.provider]?.status === 'online' && discoveredOrProviderModel(m, healthMap));
    const others = candidates.filter((m) => !online.includes(m));
    if (online.length > 0) {
      candidates = [...online, ...others];
    }
  }

  const selectedModel = candidates[0] ?? null;

  const reasonParts: string[] = [];
  if (privacy.forceLocal) {
    reasonParts.push(`Privacy Guard enforced local-only (${privacy.reasons[0] || 'policy'})`);
  } else {
    reasonParts.push(
      `Classified as ${classification.category.replace('_', ' ')} (${classification.complexity} complexity · ${ruleEffort} effort)`
    );
    reasonParts.push(`Policy: ${policy.replace('_', ' ')}`);
  }
  if (state.modelRoutingMode === 'local_only') reasonParts.push('Local only');
  if (state.modelRoutingMode === 'cloud_only') reasonParts.push('Cloud only');
  if (!selectedModel) reasonParts.push('No model allowed by the current routing settings');
  if (selectedModel && healthMap?.[selectedModel.provider]?.status === 'online') {
    reasonParts.push(`${selectedModel.provider} verified online`);
  }

  return {
    selectedModel,
    candidateChain: candidates.map((c) => c.id),
    fallbacksAttempted: [],
    policy,
    reasoningEffort: ruleEffort,
    classification,
    privacy,
    reason: reasonParts.join(' · '),
  };
}

export async function routeAndExecute(
  prompt: string,
  history: ProviderMessage[],
  state: HolloAppState,
  options?: {
    overrideModelId?: string;
    overrideProvider?: ProviderId;
    overrideModelName?: string;
    reasoningEffort?: ReasoningEffort;
    extraSystemContext?: string;
    /** Instructions that are the same from one message to the next (the tool list): placed before
     *  anything that changes, so a local server can reuse what it already read of the prompt */
    stableSystemContext?: string;
    /** Dedicated activity instructions with context supplied by that activity. */
    activityInstructions?: string;
    /** Prefer quicker conversational turns over extended model reasoning. */
    lowLatency?: boolean;
    jsonOutput?: boolean;
    /** The reply will be spoken aloud — use spoken style (no markdown, short). */
    voiceMode?: boolean;
    /** Stream the reply: called with each new piece of text. */
    onDelta?: (delta: string) => void;
    /** A streamed attempt failed and the next model will start over — discard what was streamed. */
    onStreamReset?: () => void;
    /** A local answer looked weak: fetch more context (e.g. a web search) so the local model can retry. */
    onWeakLocal?: (reason: string) => Promise<string | null>;
    /** Answers from live web results: a fast cloud model writes them when one is available (local stays the backup). */
    cloudFirst?: boolean;
    /**
     * The prompt or context holds private messages (WhatsApp…): ONLY local models may see it —
     * never a cloud model, whatever the policy, pinned model or fallback says.
     */
    privateData?: boolean;
  }
): Promise<{ text: string; routing: RoutingDecision; usedOfflineFallback: boolean }> {
  const healthMap = await getRoutingProviderHealth(state, prompt, options?.privateData);
  let decision = planRoute(
    prompt,
    state,
    healthMap,
    options?.overrideModelId,
    options?.overrideProvider,
    options?.overrideModelName,
    options?.reasoningEffort ?? (options?.lowLatency ? 'low' : undefined),
    options?.privateData,
  );
  if (options?.cloudFirst) decision = preferFastCloud(state, decision, healthMap);
  const requiresLocal = decision.privacy.forceLocal ||
    (state.routingRules.find((rule) => rule.category === decision.classification.category) ?? state.routingRules[0])?.allowCloud === false;

  const pinnedMemories = !decision.selectedModel || options?.activityInstructions ? '' : state.memories
    .filter((m) => m.pinned)
    .map((m) => `- ${m.title}: ${m.content}`)
    .join('\n');
  // Second brain: bring in what Hollo knows that is relevant to this message
  const recalled = !decision.selectedModel || options?.activityInstructions ? [] : await recallMemories(state, prompt).catch(() => []);
  // Wiki pages can be long — bring only the lines that matter for this message
  const recalledText = recalled.map((m) => `- ${m.title}: ${pageExcerpt(m.content, prompt)}`).join('\n');

  const nowStr = new Date().toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const systemPrompt = options?.activityInstructions || [
    buildPersonaPrompt(state, { voiceMode: Boolean(options?.voiceMode) }),
    [
      'Capabilities & grounding:',
      '- Hollo gives you live tools: web search, live weather, your calendar when one is connected, computer telemetry, memory, and connected MCP servers.',
      '- If the Live Tool Context that comes with the message already contains the data you need, answer from it directly.',
      '- If the user needs live external information (news, scores, prices, current events) and it is NOT there, request it with [[ORION_ACTION:{"connector":"web_search","action":"search","params":{"query":"<short search query>"}}]].',
      '- Never fabricate live data or use placeholders like [Temperature]. If a lookup failed, say so.',
      '- Only report calendar or family data when a snapshot of it is provided with the message; if it says STANDBY / LOCAL DEMO CACHE, say that it is not live.',
    ].join('\n'),
    connectedSourcesNote(state.connectorEnabled || {}, {
      messages: [state.privacy?.whatsappEnabled && 'WhatsApp', state.privacy?.telegramEnabled && 'Telegram'].filter((x): x is string => Boolean(x)),
      mcp: (state.mcpServers || []).filter((m) => m.enabled).map((m) => m.name),
    }),
    pinnedMemories ? `Persistent Memory:\n${pinnedMemories}` : '',
    options?.stableSystemContext || '',
  ]
    .filter(Boolean)
    .join('\n\n');
  // What changes from one message to the next (the clock, what memory recalled, live data) goes with
  // the message, not in the instructions: a local server keeps what it read of the instructions only
  // while they stay the same, and the clock changes every minute (Dec 2026, Qwen 3.5 9B in LM Studio:
  // an 8,000-token prompt took 9-12 s to read again after the minute changed, 0.3 s with the clock here)
  const turnContext = options?.activityInstructions ? '' : [
    `Current local date & time: ${nowStr} (${localZoneText()}).`,
    recalledText ? `Relevant things you know about the user (from memory — use naturally, don't recite):\n${recalledText}` : '',
    options?.extraSystemContext ? `Live Tool Context:\n${options.extraSystemContext}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const messages: ProviderMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10),
    { role: 'user', content: turnContext ? `[From Hollo, not written by the user]\n${turnContext}\n\n[The user's message]\n${prompt}` : prompt },
  ];

  const byId = new Map(state.models.map((m) => [m.id, m]));
  // Ensure dynamic selected model is resolvable
  if (decision.selectedModel) byId.set(decision.selectedModel.id, decision.selectedModel);
  if (options?.lowLatency && !decision.manualOverride) {
    decision = preferResponsiveOllama(decision, byId, ollamaModelNames(state, healthMap, requiresLocal) ?? []);
  }
  const fallbacksAttempted: Array<{ modelId: string; error: string }> = [];

  const coolingDown = (id: string) => (recentFailures.get(id) ?? 0) > Date.now();
  const chain = [
    ...decision.candidateChain.filter((id) => !coolingDown(id)),
    ...decision.candidateChain.filter(coolingDown),
  ];
  // Usage log: the rule category, and "voice chat" when the reply is spoken (unless a feature already said what this is)
  const usageTag: UsageTag = {
    route: decision.classification?.category,
    feature: currentUsageTag().feature ?? (options?.voiceMode ? 'voice' : undefined),
  };
  let tried = 0;
  const { attemptMs, answerMs } = deadlineLimits();
  const routeStarted = Date.now();
  let outOfTime = false;
  for (const modelId of chain) {
    // All the fallbacks together get a limit too: a local-only answer once waited 15+ minutes
    if (Date.now() - routeStarted > answerMs) {
      outOfTime = true;
      break;
    }
    let model = byId.get(modelId);
    if (!model && modelId.includes(':')) {
      const idx = modelId.indexOf(':');
      const prov = modelId.slice(0, idx) as ProviderId;
      const mName = modelId.slice(idx + 1);
      model = buildDynamicModelConfig(prov, mName);
    }
    if (!model || !modelIsEligible(state, model, requiresLocal, healthMap)) continue;

    // Skip obviously offline/unconfigured providers quickly to keep latency low
    const h = healthMap[model.provider];
    if (h && (h.status === 'offline' || h.status === 'unconfigured')) {
      fallbacksAttempted.push({ modelId: model.id, error: h.detail });
      continue;
    }

    try {
      const allowedOllamaModels = ollamaModelNames(state, healthMap, requiresLocal);
      if (model.provider === 'ollama' && (requiresLocal || state.modelRoutingMode === 'local_only') && !allowedOllamaModels?.length) {
        throw new Error('No installed local Ollama model was found');
      }
      // A local model with a cloud fallback waiting behind it gets a tighter cap (45s) so a
      // stalled local server never blocks the user for minutes.
      const hasCloudBackup = !requiresLocal && state.modelRoutingMode === 'auto' && chain.some((id) => {
        const m = byId.get(id);
        return m && !isLocalProvider(m.provider) && healthMap[m.provider]?.status === 'online';
      });
      const thisAttemptMs = isLocalProvider(model.provider) && hasCloudBackup ? Math.min(attemptMs, 45_000) : attemptMs;
      // A try that runs out of time is left behind: its late words must not reach the chat
      let gaveUp = false;
      const onDelta = options?.onDelta ? (d: string) => { if (!gaveUp) options.onDelta!(d); } : undefined;
      const result = await withDeadline(withUsage({ ...usageTag, step: tried > 0 ? 'fallback' : 'main' }, () => invokeModel(
        model,
        messages,
        state.credentials,
        allowedOllamaModels,
        decision.reasoningEffort || 'medium',
        onDelta,
        options,
      )), Math.max(5_000, Math.min(thisAttemptMs, answerMs - (Date.now() - routeStarted))), model.modelName || model.id).catch((err) => {
        gaveUp = true;
        throw err;
      });
      if (result.text) {
        recentFailures.delete(model.id);
        noteProviderResult(model.provider);
        // Quality gate: a weak local answer gets a second opinion from a fast cloud model
        const weak =
          !options?.activityInstructions && isLocalProvider(model.provider) && !decision.manualOverride && !decision.privacy.forceLocal
            ? weakAnswerReason(result.text, prompt)
            : null;
        // First: give the local model the missing live data (web search) and let it try again
        if (weak && options?.onWeakLocal) {
          const more = await options.onWeakLocal(weak).catch(() => null);
          if (more && modelIsEligible(state, model, requiresLocal, healthMap)) {
            options.onStreamReset?.();
            const retryMessages: ProviderMessage[] = [
              { role: 'system', content: `${systemPrompt}\n\nLive Tool Context (fetched just now):\n${more}` },
              ...messages.slice(1),
            ];
            try {
              const localNames = ollamaModelNames(state, healthMap, requiresLocal);
              if (model.provider === 'ollama' && (requiresLocal || state.modelRoutingMode === 'local_only') && !localNames?.length) {
                throw new Error('No installed local Ollama model was found');
              }
              const again = await withUsage({ ...usageTag, step: 'retry' }, () => invokeModel(model, retryMessages, state.credentials, localNames, decision.reasoningEffort || 'medium', options?.onDelta, options));
              if (again.text && !weakAnswerReason(again.text, prompt)) {
                return {
                  text: again.text,
                  routing: {
                    ...decision,
                    selectedModel: { ...model, modelName: again.modelUsed },
                    fallbacksAttempted,
                    latencyMs: result.latencyMs + again.latencyMs,
                    reason: `${decision.reason} · searched the web and answered locally`,
                  },
                  usedOfflineFallback: false,
                };
              }
            } catch {
              // fall through to the stronger model
            }
            messages[0] = retryMessages[0]; // the backup model gets the search results too
          }
        }
        const backup = weak && !requiresLocal ? pickEscalationModel(state, decision, healthMap, model.id) : null;
        if (weak && backup) {
          options?.onStreamReset?.();
          try {
            const better = await withUsage({ ...usageTag, step: 'escalation' }, () => invokeModel(
              backup,
              messages,
              state.credentials,
              healthMap.ollama?.discoveredModels,
              decision.reasoningEffort || 'medium',
              options?.onDelta,
              options,
            ));
            if (better.text && !weakAnswerReason(better.text, prompt)) {
              return {
                text: better.text,
                routing: {
                  ...decision,
                  selectedModel: { ...backup, modelName: better.modelUsed },
                  fallbacksAttempted,
                  latencyMs: result.latencyMs + better.latencyMs,
                  escalatedFrom: { modelId: model.id, reason: weak },
                  reason: `${decision.reason} · ${model.displayName} ${weak} → asked ${backup.displayName}`,
                },
                usedOfflineFallback: false,
              };
            }
          } catch (err) {
            fallbacksAttempted.push({ modelId: backup.id, error: err instanceof Error ? err.message : String(err) });
          }
          // The backup did not do better — show the local answer after all
          options?.onStreamReset?.();
          options?.onDelta?.(result.text);
        }
        return {
          text: result.text,
          routing: {
            ...decision,
            selectedModel: { ...model, modelName: result.modelUsed },
            fallbacksAttempted,
            latencyMs: result.latencyMs,
          },
          usedOfflineFallback: false,
        };
      }
      fallbacksAttempted.push({ modelId: model.id, error: 'Empty response returned' });
      tried++;
      options?.onStreamReset?.();
    } catch (err) {
      tried++;
      options?.onStreamReset?.();
      recentFailures.set(model.id, Date.now() + FAILURE_COOLDOWN_MS);
      noteProviderResult(model.provider, err instanceof Error ? err.message : String(err));
      fallbacksAttempted.push({
        modelId: model.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (outOfTime || fallbacksAttempted.some((f) => /took too long|stopped answering/.test(f.error)) && !fallbacksAttempted.some((f) => !/took too long|stopped answering/.test(f.error))) {
    const he = /[\u05D0-\u05EA]/.test(prompt);
    const local = requiresLocal || state.modelRoutingMode === 'local_only';
    return {
      text: he
        ? `המודל${local ? ' המקומי' : ''} לא ענה בזמן, אז עצרתי. ${local ? 'אולי LM Studio או Ollama עסוקים בטעינת מודל. ' : ''}נסה שוב בעוד רגע.`
        : `The ${local ? 'local ' : ''}model didn't answer in time, so I stopped. ${local ? 'LM Studio or Ollama may be busy loading a model. ' : ''}Try again in a moment.`,
      routing: { ...decision, selectedModel: null, fallbacksAttempted },
      usedOfflineFallback: true,
    };
  }

  if (state.modelRoutingMode !== 'auto' || requiresLocal) {
    const he = /[\u05D0-\u05EA]/.test(prompt);
    const cloud = state.modelRoutingMode === 'cloud_only';
    const text = cloud && requiresLocal
      ? (he ? 'הבקשה הזאת דורשת מודל מקומי. עבור למצב מקומי בלבד או אוטומטי ונסה שוב.' : 'This request requires a local model. Switch to Local only or Auto and try again.')
      : cloud
        ? (he ? 'אין כרגע מודל ענן זמין. אפשר לבדוק את חיבור הספק בהגדרות המודלים.' : 'No cloud model is available. Check your provider connection in AI Models.')
        : (he ? 'אין כרגע מודל מקומי זמין. הפעל את Ollama או LM Studio במחשב ונסה שוב.' : 'No local model is available. Start Ollama or LM Studio on this computer and try again.');
    return {
      text,
      routing: { ...decision, selectedModel: null, fallbacksAttempted },
      usedOfflineFallback: true,
    };
  }

  // No model is connected yet: say so in plain words, and what to do about it.
  const text = /[\u05D0-\u05EA]/.test(prompt)
    ? [
        'אני עוד לא יכול לענות, כי לא מחובר אף מודל בינה מלאכותית.',
        '',
        'פותחים **Settings → AI models** ובוחרים אחת מהאפשרויות:',
        '- **חינם ופרטי:** מתקינים [LM Studio](https://lmstudio.ai) או [Ollama](https://ollama.com) ומורידים מודל.',
        '- **בענן:** מדביקים מפתח. ב-OpenRouter יש גם מודלים חינמיים.',
      ].join('\n')
    : [
        'I can’t answer yet, because no AI model is connected.',
        '',
        'Open **Settings → AI models** and pick one:',
        '- **Free and private:** install [LM Studio](https://lmstudio.ai) or [Ollama](https://ollama.com) and download a model.',
        '- **Cloud:** paste a key. OpenRouter has free models.',
      ].join('\n');

  return {
    text,
    routing: {
      ...decision,
      selectedModel: null,
      fallbacksAttempted,
      reason: `${decision.reason} · Fallback guidance (no active model backend detected)`,
      latencyMs: 12,
    },
    usedOfflineFallback: true,
  };
}

/** Qwen3-VL thinking variants can ignore Ollama's think toggle. Keep the same
 * provider and policy, and prefer an installed responsive model already in the route. */
function preferResponsiveOllama(decision: RoutingDecision, models: Map<string, ModelConfig>, installed: string[]): RoutingDecision {
  const alwaysThinks = (name: string) => /^qwen3-vl(?:[:]|$)/i.test(name) && !/-instruct(?:-|$)/i.test(name);
  const selected = decision.selectedModel;
  if (selected?.provider !== 'ollama' || !alwaysThinks(selected.modelName)) return decision;

  for (const id of decision.candidateChain) {
    const model = models.get(id);
    if (model?.provider !== 'ollama' || alwaysThinks(model.modelName) || !installed.includes(model.modelName)) continue;
    return {
      ...decision,
      selectedModel: model,
      candidateChain: [id, ...decision.candidateChain.filter((candidate) => candidate !== id)],
      reason: `${decision.reason} · preferred a responsive local model for voice`,
    };
  }
  return decision;
}

/** Fast cloud models for everyday answers, best first: Claude Haiku (signed-in CLI), then OpenRouter's free models. */
const FAST_CLOUD_IDS = ['claude:haiku', 'openrouter:free'];

function fastCloudModels(state: HolloAppState, healthMap: HealthMap): ModelConfig[] {
  return FAST_CLOUD_IDS.map((id) => state.models.find((m) => m.id === id && m.enabled)).filter(
    (m): m is ModelConfig => Boolean(m) && healthMap[m!.provider]?.status === 'online'
  );
}

/**
 * Put the fast cloud models at the front of the chain (the local model stays as the backup).
 * Never when the user pinned a model, or when privacy keeps this question on the computer.
 */
function preferFastCloud(state: HolloAppState, decision: RoutingDecision, healthMap: HealthMap): RoutingDecision {
  if (decision.manualOverride || decision.privacy.forceLocal || state.modelRoutingMode !== 'auto') return decision;
  const rule = state.routingRules.find((r) => r.category === decision.classification.category) ?? state.routingRules[0];
  if (rule && !rule.allowCloud) return decision;
  const front = fastCloudModels(state, healthMap);
  if (front.length === 0) return decision;
  const ids = front.map((m) => m.id);
  return {
    ...decision,
    selectedModel: front[0],
    candidateChain: [...ids, ...decision.candidateChain.filter((id) => !ids.includes(id))],
    reason: `${decision.reason} · web answer written by ${front[0].displayName} (local model as backup)`,
  };
}

/** The stronger model to ask when a local answer is weak: Haiku first (fast), then the rule's cloud fallbacks. */
function pickEscalationModel(
  state: HolloAppState,
  decision: RoutingDecision,
  healthMap: HealthMap,
  failedId: string
): ModelConfig | null {
  const online = (m?: ModelConfig): m is ModelConfig =>
    Boolean(m && m.enabled && !isLocalProvider(m.provider) && canUseModel(state, m) && m.id !== failedId && healthMap[m.provider]?.status === 'online');
  const byId = new Map(state.models.map((m) => [m.id, m]));
  const heavy = ['architecture', 'coding', 'mission_delegation', 'creative'].includes(decision.classification.category);
  const preferred = heavy ? [] : FAST_CLOUD_IDS;
  for (const id of [...preferred, ...decision.candidateChain]) {
    const m = byId.get(id);
    if (online(m)) return m;
  }
  return null;
}

/**
 * Small, fast completion on the best available local model (no persona, no tools) — used for
 * internal helper steps like planning a web search. Returns null if nothing local answers quickly.
 */
// A local model that just timed out or failed (LM Studio still loading it, the Mac busy) is skipped
// for helper steps for a while, instead of making every question wait for it again (it cost ~8 s a
// question: the search planner waited for it each time before giving up)
let localSlowUntil = 0;
const LOCAL_COOLDOWN_MS = 10 * 60_000;

/** temperature: 0 for reading facts out of a text; leave it out for writing */
export async function quickLocalComplete(state: HolloAppState, system: string, user: string, timeoutMs = 12000, temperature?: number): Promise<string | null> {
  if (state.modelRoutingMode === 'cloud_only') return null;
  if (Date.now() < localSlowUntil) return null;
  const healthMap = await getRoutingProviderHealth(state, user, true);
  const rule = state.routingRules.find((r) => r.category === 'quick_chat');
  const ids = [rule?.primaryModelId, ...(rule?.fallbackModelIds || []), ...state.models.map((m) => m.id)].filter(Boolean) as string[];
  const configured = ids
    .map((id) => state.models.find((m) => m.id === id && m.enabled))
    .filter((m): m is ModelConfig => Boolean(m));
  const allowedOllamaModels = ollamaModelNames(state, healthMap, true);
  const model = [...configured, ...discoveredLocalModels(state, healthMap)].find((m) =>
    modelIsEligible(state, m, true, healthMap) && healthMap[m.provider]?.status === 'online' &&
    (m.provider === 'ollama'
      ? allowedOllamaModels?.some((name) => name.split(':')[0] === m.modelName.split(':')[0])
      : discoveredOrProviderModel(m, healthMap)));
  if (!model) return null;
  try {
    const result = await Promise.race([
      invokeModel(model, [{ role: 'system', content: system }, { role: 'user', content: user }], state.credentials, allowedOllamaModels, 'low', undefined, temperature === undefined ? undefined : { temperature }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (!result) {
      console.warn(`[local] ${model.id} took longer than ${timeoutMs}ms; skipping local helpers for 10 min`);
      localSlowUntil = Date.now() + LOCAL_COOLDOWN_MS;
    }
    return result ? result.text : null;
  } catch (err) {
    console.warn(`[local] ${model.id} failed:`, err instanceof Error ? err.message : err);
    localSlowUntil = Date.now() + LOCAL_COOLDOWN_MS;
    return null;
  }
}

/**
 * Like quickLocalComplete, but dependable: one retry on the local model, then Claude Haiku
 * (signed-in CLI) when the local model gives nothing. For internal steps where quality matters.
 */
export async function quickComplete(
  state: HolloAppState,
  system: string,
  user: string,
  timeoutMs = 45000,
  prefer: 'local' | 'cloud' = 'local',
  accept: (text: string) => boolean = (text) => Boolean(text.trim()),
  opts: {
    /** Tries on the local model before the cloud (each can take timeoutMs) */
    localTries?: number;
    /** Built by Hollo from data that holds no private messages: skip the keyword scan, whose
     *  words ("private", "offline"…) appear in ordinary notes and blocked the cloud backup */
    internalContext?: boolean;
  } = {},
): Promise<string | null> {
  const cloud = async (): Promise<string | null> => {
    const rule = state.routingRules.find((r) => r.category === 'quick_chat');
    if (state.modelRoutingMode === 'local_only' || rule?.allowCloud === false || (opts.internalContext ? holdsSecrets(user) : scanPromptPrivacy(user, false).forceLocal)) return null;
    const health = await getProviderHealth(state, ALL_PROVIDERS.filter((provider) => !isLocalProvider(provider)));
    const ordered = [rule?.primaryModelId, ...(rule?.fallbackModelIds || []), ...state.models.map((model) => model.id)];
    const candidates = state.modelRoutingMode === 'cloud_only'
      ? Array.from(new Set(ordered)).flatMap((id) => state.models.filter((model) => model.id === id && model.enabled))
      : fastCloudModels(state, health);
    for (const model of candidates) {
      if (isLocalProvider(model.provider) || !canUseModel(state, model) || health[model.provider]?.status !== 'online') continue;
      try {
        const r = await invokeModel(model, [{ role: 'system', content: system }, { role: 'user', content: user }], state.credentials, [], 'low');
        if (r.text && accept(r.text)) return r.text;
      } catch {
        // over its limit or offline — try the next one
      }
    }
    return null;
  };
  if (state.modelRoutingMode === 'cloud_only') return cloud();
  if (prefer === 'cloud') {
    const out = await cloud();
    if (out) return out;
  }
  for (let i = 0; i < (opts.localTries ?? 2); i++) {
    const out = await quickLocalComplete(state, system, user, timeoutMs);
    if (out && accept(out)) return out;
  }
  return prefer === 'cloud' ? null : cloud();
}

export interface SearchPlan {
  queries: string[];
  recencyDays: number | null;
}

/** Turn a chat message into 1–3 sharp search queries (+ a Hebrew one for Israeli topics) and a recency window. */
export async function planWebSearch(
  state: HolloAppState,
  message: string,
  hint?: string,
  recentHistory?: Array<{ role: string; content: string }>
): Promise<SearchPlan | null> {
  const today = new Date();
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // local date
  const yesterday = new Date(today.getTime() - 86400000);
  const contextLines = (recentHistory || [])
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${String(m.content || '').replace(/\s+/g, ' ').slice(0, 220)}`)
    .filter(Boolean);
  const system = [
    `Today is ${fmt(today)} (yesterday was ${fmt(yesterday)}).`,
    state.profile?.teams?.length ? `Followed teams: ${state.profile.teams.map((t) => t.name + (t.nameHe ? ` (${t.nameHe})` : '')).join(', ')}.` : '',
    state.profile?.city ? `The user lives in ${state.profile.city}.` : '',
    contextLines.length ? `Recent conversation (resolve follow-ups like "the day before", "what about them", "and Tuesday?" from this context):\n${contextLines.join('\n')}` : '',
    'Turn the user request into web search queries. Reply with ONLY a JSON object: {"queries": ["..."], "recencyDays": number or null}.',
    'Rules:',
    '- 1 to 3 short keyword queries (no filler words, no questions, plain text only).',
    '- If the user is following up on the previous turn (e.g. "the day before", "Tuesday games", "and their price?"), ALWAYS include the actual subject/league/team/entity from the recent conversation.',
    '- If the topic involves Israel (Israeli teams, leagues, places, politicians, companies, news) include one query written in Hebrew.',
    '- For sports results include words like "result"/"score" ("תוצאה" in Hebrew) and the team/league names and exact date if asked.',
    '- recencyDays: 2 for today/yesterday/last night/latest, 7 for this week, 30 for this month, otherwise null.',
    '- Prefer queries that land on pages holding the answer itself (schedules, tables, official pages, live scores), not on news about it.',
    hint ? `- ${hint}` : '',
  ].filter(Boolean).join('\n');
  const raw = state.modelRoutingMode === 'cloud_only'
    ? await quickComplete(state, system, message)
    : await quickLocalComplete(state, system, message);
  if (!raw) return null;
  try {
    const parsed = modelJson<{ queries?: unknown; recencyDays?: unknown }>(raw);
    if (!parsed) return null;
    const queries = Array.isArray(parsed.queries)
      ? parsed.queries
          .map((q) => String(q).replace(/<\|?[^<>\s]{1,32}\|?>/g, '').replace(/\s+/g, ' ').trim())
          .filter((q) => q.length > 1)
          .slice(0, 3)
      : [];
    if (queries.length === 0) return null;
    const recency = typeof parsed.recencyDays === 'number' && parsed.recencyDays > 0 ? Math.min(30, parsed.recencyDays) : null;
    return { queries, recencyDays: recency };
  } catch {
    return null;
  }
}

/** "time zone Asia/Jerusalem, UTC+02:00": the model must never guess the offset */
export function localZoneText(now = new Date()): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  const off = -now.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `time zone ${zone}, UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

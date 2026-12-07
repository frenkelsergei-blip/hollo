import React, { useState } from 'react';
import { ShieldCheck, RefreshCw, ArrowRight, Monitor, Cloud, Compass, Lock, Play } from 'lucide-react';
import {
  HolloAppState,
  ProviderHealth,
  ProviderId,
  ReasoningEffort,
  RoutingDecision,
  RoutingPolicy,
} from '../../types/hollo';
import { getModelsForProvider, ModelCascader } from '../ModelCascader';
import { ModelModeSwitch } from '../ModelModeSwitch';
import { Button, PageHeader, Tone } from '../ui';
import { Chip, IC, ICs, Panel, Row, Rows, Toggle, toneChip } from '../settings/SettingsKit';
import { assistantNameOf } from '../../utils/assistantName';

interface ModelRouterViewProps {
  state: HolloAppState;
  providerHealth: Record<ProviderId, ProviderHealth> | null;
  onRefreshHealth: () => void;
  /** Rendered inside another scrolling page (Settings → Routing): no own scroll wrapper or padding. */
  embedded?: boolean;
}

const POLICIES: Array<{ id: RoutingPolicy; title: string; desc: string }> = [
  { id: 'balanced', title: 'Balanced', desc: 'Local for quick or private tasks, cloud models for deep work.' },
  { id: 'local_first', title: 'Local first', desc: 'Try local models first; use the cloud only as a fallback.' },
  { id: 'frontier_max', title: 'Best quality', desc: 'Prefer the strongest cloud models for maximum accuracy.' },
  { id: 'cost_saver', title: 'Cost saver', desc: 'Pick the cheapest model that can do the job, with a cloud safety net.' },
];

const PROVIDERS: Array<{ id: ProviderId; name: string; local: boolean }> = [
  { id: 'ollama', name: 'Ollama', local: true },
  { id: 'lmstudio', name: 'LM Studio', local: true },
  { id: 'openrouter', name: 'OpenRouter', local: false },
  { id: 'claude', name: 'Claude', local: false },
  { id: 'codex', name: 'Codex', local: false },
  { id: 'gemini', name: 'Gemini', local: false },
];

const STATUS_TONE: Record<string, Tone> = {
  online: 'ok',
  degraded: 'warn',
  unconfigured: 'off',
  offline: 'error',
};

const STATUS_LABEL: Record<string, string> = {
  online: 'Online',
  degraded: 'Degraded',
  unconfigured: 'Not set up',
  offline: 'Offline',
};

export const ModelRouterView: React.FC<ModelRouterViewProps> = ({
  state,
  providerHealth,
  onRefreshHealth,
  embedded,
}) => {
  const assistant = assistantNameOf(state);
  const [simPrompt, setSimPrompt] = useState(
    'Refactor our TypeScript WebSocket client and check if my sk-ant-1234567890123456789012 key is leaked'
  );
  const [simResult, setSimResult] = useState<RoutingDecision | null>(null);
  const [simulating, setSimulating] = useState(false);

  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simPrompt.trim() || !window.hollo) return;
    setSimulating(true);
    try {
      const decision = await window.hollo.simulateRoute(simPrompt.trim());
      setSimResult(decision);
    } finally {
      setSimulating(false);
    }
  };

  const engineRow = ({ id: pid, name, local }: (typeof PROVIDERS)[number]) => {
    const h = providerHealth?.[pid];
    const status = h?.status || 'offline';
    const models = h?.discoveredModels || [];
    return (
      <Row
        key={pid}
        className="s2-stack-sm"
        icon={local ? <Monitor {...IC} /> : <Cloud {...IC} />}
        tone={status === 'online' ? (local ? 'sage' : 'lilac') : 'plain'}
        title={name}
        hint={
          <>
            <span className="line-clamp-2" title={h?.detail}>
              {h?.detail || 'Checking…'}
            </span>
            {models.length > 0 && (
              <span className="s2-models">
                {models.slice(0, 2).map((m) => (
                  <code key={m} className="s2-mono" dir="ltr" title={m}>
                    {m}
                  </code>
                ))}
                {models.length > 2 && <span className="s2-muted self-center">+{models.length - 2}</span>}
              </span>
            )}
          </>
        }
      >
        {pid === 'lmstudio' && status === 'offline' && (
          <Button
            variant="ghost"
            size="sm"
            icon={<Play {...ICs} />}
            onClick={async () => {
              await window.hollo?.startLmStudio();
              onRefreshHealth();
            }}
          >
            Start
          </Button>
        )}
        <Chip tone={toneChip(STATUS_TONE[status] || 'off')} dot={status === 'online'}>
          {STATUS_LABEL[status] || status}
        </Chip>
      </Row>
    );
  };

  const policy = POLICIES.find((p) => p.id === state.routingPolicy) || POLICIES[0];

  const content = (
    <div className="s2-stack">
      {!embedded && (
        <PageHeader
          title="Routing"
          subtitle="Which model answers which kind of request. Local models stay private; cloud models are used as fallbacks or for heavy tasks."
        />
      )}

      {/* Routing policy */}
      <Panel title="Default route">
        <Rows>
          <Row icon={<Compass {...IC} />} tone="rose" title="Strategy" hint={policy.desc}>
            <select
              className="s2-select"
              aria-label="Routing strategy"
              value={policy.id}
              onChange={(e) => window.hollo?.updateRoutingPolicy(e.target.value as RoutingPolicy)}
            >
              {POLICIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </Row>
          <Row
            icon={<Lock {...IC} />}
            tone="plain"
            title="Model mode"
            hint="Automatic routing uses your strategy. Local only and Cloud only keep fallbacks within the selected group."
          >
            <ModelModeSwitch mode={state.modelRoutingMode} />
          </Row>
        </Rows>
      </Panel>

      {/* Engines */}
      <div className="s2-two">
        <Panel title="On this computer" aside={<Button size="sm" variant="ghost" icon={<RefreshCw {...ICs} />} onClick={onRefreshHealth}>Probe engines</Button>}>
          <Rows>{PROVIDERS.filter((p) => p.local).map(engineRow)}</Rows>
        </Panel>
        <Panel title="Cloud">
          <Rows>{PROVIDERS.filter((p) => !p.local).map(engineRow)}</Rows>
        </Panel>
      </div>

      {/* Simulator */}
      <Panel title="Try a request" description={`Type a prompt to see which model ${assistant} would pick, and whether the privacy guard keeps it local.`}>
        <form onSubmit={runSimulation} className="s2-try">
          <input className="s2-input" value={simPrompt} onChange={(e) => setSimPrompt(e.target.value)} placeholder="Type any request…" aria-label="Request to try" dir="auto" />
          <Button type="submit" variant="primary" disabled={simulating} className="shrink-0">
            {simulating ? 'Checking…' : 'Try it'}
          </Button>
        </form>

        {simResult && (
          <div className="s2-result">
            <div className="s2-actions">
              <strong>{simResult.selectedModel?.displayName ?? 'No eligible model'}</strong>
              <Chip>{simResult.classification.category}</Chip>
              <Chip>{simResult.classification.complexity} complexity</Chip>
              {simResult.privacy.forceLocal && (
                <Chip tone="sage" dot title={simResult.privacy.reasons.join(', ')}>
                  Kept local: {simResult.privacy.reasons.join(', ')}
                </Chip>
              )}
            </div>
            <div className="s2-muted">
              {simResult.privacy.forceLocal && <ShieldCheck {...ICs} className="inline w-[15px] h-[15px] mr-1 -mt-0.5" style={{ color: 'var(--on-sage, var(--accent-primary))' }} />}
              {simResult.reason}
            </div>
            <div className="s2-chain">
              <span>Fallbacks</span>
              {simResult.candidateChain.slice(0, 5).map((id, i) => (
                <React.Fragment key={id}>
                  {i > 0 && <ArrowRight className="w-3 h-3" strokeWidth={1.7} />}
                  <code className="s2-mono" dir="ltr" style={i === 0 ? { color: 'var(--ink, var(--text-primary))', fontWeight: 650 } : undefined}>
                    {id}
                  </code>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </Panel>

      {/* Rule matrix */}
      <Panel title="Task rules" description="Pick the provider, model and reasoning effort for each kind of task. Models are discovered live.">
        <Rows className="s2-rules">
          {state.routingRules.map((rule) => {
            const legacyModel = state.models.find((m) => m.id === rule.primaryModelId);
            const activeProvider: ProviderId = rule.primaryProvider || legacyModel?.provider || 'ollama';
            const providerModels = getModelsForProvider(activeProvider, providerHealth, state.models);
            const activeModelName = rule.primaryModelName || legacyModel?.modelName || providerModels[0] || '';
            const activeEffort: ReasoningEffort = rule.reasoningEffort || 'medium';

            return (
              <Row
                key={rule.category}
                wide
                title={rule.label}
                hint={
                  <span className="s2-rule-chain">
                    <span className="font-mono" dir="ltr">
                      {rule.category}
                    </span>
                    {/* The whole chain: if the primary fails, these are tried in order */}
                    <span className="s2-rule-fallbacks" dir="ltr" title="If the model above fails, these are tried in order">
                      Then:{' '}
                      {rule.fallbackModelIds
                        .filter((id) => id !== `${activeProvider}:${activeModelName}`)
                        .map((id) => {
                          const prov = id.split(':')[0] as ProviderId;
                          const up = providerHealth?.[prov]?.status === 'online';
                          const label = state.models.find((m) => m.id === id)?.displayName || id;
                          return (
                            <span key={id} className="s2-rule-fallback" data-up={up || undefined} title={up ? 'Available' : providerHealth?.[prov]?.detail || 'Not available right now'}>
                              {label} →{' '}
                            </span>
                          );
                        })}
                      {rule.allowCloud ? 'any other enabled model' : 'any other local model'}
                    </span>
                  </span>
                }
              >
                <div className="s2-rule-end">
                  <ModelCascader
                    provider={activeProvider}
                    modelName={activeModelName}
                    effort={activeEffort}
                    providerHealth={providerHealth}
                    models={state.models}
                    onChange={({ provider: nextProv, modelName: nextModel, effort: nextEff }) => {
                      if (nextProv === 'auto') return;
                      window.hollo?.updateRoutingRule({
                        ...rule,
                        primaryModelId: `${nextProv}:${nextModel}`,
                        primaryProvider: nextProv,
                        primaryModelName: nextModel,
                        reasoningEffort: nextEff,
                      });
                    }}
                  />
                  <span className="s2-cloud" title={rule.allowCloud ? 'Cloud models allowed for this task' : 'Local models only for this task'}>
                    Cloud
                    <Toggle checked={rule.allowCloud} onChange={(v) => window.hollo?.updateRoutingRule({ ...rule, allowCloud: v })} label={`Allow cloud models for ${rule.label}`} />
                  </span>
                </div>
              </Row>
            );
          })}
        </Rows>
      </Panel>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="h-full overflow-y-auto orion-scroll">
      <div className="px-8 py-7 max-w-5xl">{content}</div>
    </div>
  );
};

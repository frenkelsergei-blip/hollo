import React from 'react';
import {
  ModelConfig,
  ModelRoutingMode,
  ProviderHealth,
  ProviderId,
  ReasoningEffort,
} from '../types/hollo';
import { isLocalProvider } from '../../electron/engine/modelMode';

export function providerFitsMode(provider: ProviderId | 'auto', mode: ModelRoutingMode = 'auto'): boolean {
  if (provider === 'auto' || mode === 'auto') return true;
  return isLocalProvider(provider) === (mode === 'local_only');
}

export const PROVIDER_META: Array<{ id: ProviderId; label: string }> = [
  { id: 'ollama', label: 'Ollama (Local)' },
  { id: 'lmstudio', label: 'LM Studio (Local)' },
  { id: 'claude', label: 'Claude (CLI / API)' },
  { id: 'codex', label: 'Codex (CLI / API)' },
  { id: 'gemini', label: 'Gemini (CLI / API)' },
  { id: 'openrouter', label: 'OpenRouter' },
];

export function getModelsForProvider(
  provider: ProviderId,
  providerHealth: Record<ProviderId, ProviderHealth> | null,
  fallbackModels: ModelConfig[]
): string[] {
  const discovered = providerHealth?.[provider]?.discoveredModels || [];
  const configured = fallbackModels
    .filter((m) => m.provider === provider)
    .map((m) => m.modelName)
    .filter((n) => n && n !== 'local-model');

  const merged = Array.from(new Set([...discovered, ...configured]));
  if (merged.length > 0) return merged;
  return ['default'];
}

interface ModelCascaderProps {
  allowAuto?: boolean;
  provider: ProviderId | 'auto';
  modelName: string;
  effort: ReasoningEffort;
  providerHealth: Record<ProviderId, ProviderHealth> | null;
  models: ModelConfig[];
  mode?: ModelRoutingMode;
  compact?: boolean;
  onChange: (next: {
    provider: ProviderId | 'auto';
    modelName: string;
    effort: ReasoningEffort;
  }) => void;
}

export const ModelCascader: React.FC<ModelCascaderProps> = ({
  allowAuto = false,
  provider,
  modelName,
  effort,
  providerHealth,
  models,
  mode,
  compact = false,
  onChange,
}) => {
  const activeModels =
    provider === 'auto' ? [] : getModelsForProvider(provider, providerHealth, models);
  const currentModelValue =
    provider === 'auto'
      ? ''
      : activeModels.includes(modelName)
      ? modelName
      : activeModels[0] || '';

  const selectClass = compact
    ? 'text-[11px] rounded-full px-2.5 py-1.5 outline-none cursor-pointer'
    : 'text-xs rounded-lg px-2.5 py-1.5 outline-none cursor-pointer';

  const selectStyle: React.CSSProperties = {
    background: compact ? 'var(--pill-bg)' : 'var(--bg-input)',
    border: '1px solid var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  return (
    <div className={`orion-cascader ${compact ? 'orion-cascader--compact' : ''} flex flex-wrap items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
      {/* 1. Provider Selector */}
      <select
        value={provider}
        onChange={(e) => {
          const nextProv = e.target.value as ProviderId | 'auto';
          if (nextProv === 'auto') {
            onChange({ provider: 'auto', modelName: '', effort });
          } else {
            const list = getModelsForProvider(nextProv, providerHealth, models);
            onChange({ provider: nextProv, modelName: list[0] || '', effort });
          }
        }}
        style={selectStyle}
        className={`${selectClass} ${compact ? 'max-w-[128px]' : 'min-w-[138px]'}`}
        title="Select AI Provider"
      >
        {allowAuto && <option value="auto">Auto-Route</option>}
        {PROVIDER_META.filter((p) => providerFitsMode(p.id, mode)).map((p) => {
          const st = providerHealth?.[p.id]?.status;
          const dot = st === 'online' ? '● ' : st === 'degraded' ? '◐ ' : '○ ';
          return (
            <option key={p.id} value={p.id}>
              {dot}
              {p.label}
            </option>
          );
        })}
      </select>

      {/* 2. Per-Provider Model Selector */}
      {provider !== 'auto' && (
        <select
          value={currentModelValue}
          onChange={(e) =>
            onChange({ provider, modelName: e.target.value, effort })
          }
          style={selectStyle}
          className={`${selectClass} ${compact ? 'max-w-[155px]' : 'flex-1 min-w-[165px]'}`}
          title={`Choose ${provider} model`}
        >
          {activeModels.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      )}

      {/* 3. Reasoning Effort Selector */}
      {provider !== 'auto' && (
        <select
          value={effort}
          onChange={(e) =>
            onChange({
              provider,
              modelName: currentModelValue,
              effort: e.target.value as ReasoningEffort,
            })
          }
          style={selectStyle}
          className={`${selectClass} ${compact ? 'max-w-[82px]' : 'w-[96px]'}`}
          title="Reasoning Effort"
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      )}
    </div>
  );
};

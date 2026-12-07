import { useState } from 'react';
import { ChevronDown, Cloud, Cpu, Sparkles } from 'lucide-react';
import type { ModelRoutingMode } from '../types/hollo';

const MODES = {
  auto: { label: 'Auto', icon: Sparkles, description: 'Use your routing strategy and configured fallbacks.' },
  local_only: { label: 'Local only', icon: Cpu, description: 'Use text models on this computer. Audio and integrations have separate settings.' },
  cloud_only: { label: 'Cloud only', icon: Cloud, description: 'Use configured cloud text models. Private requests that require a local model are paused.' },
};

export function ModelModeSwitch({ mode = 'auto' }: { mode?: ModelRoutingMode }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { icon: Icon, description } = MODES[mode];

  return (
    <div className="model-mode-switch orion-no-drag" data-mode={mode}>
      <Icon size={14} aria-hidden="true" />
      <select aria-label="Model routing mode" title={description} value={mode} disabled={saving}
        onChange={async (event) => {
          const next = event.target.value as ModelRoutingMode;
          setError('');
          setSaving(true);
          try {
            const bridge = window.hollo;
            if (!bridge?.setModelRoutingMode) throw new Error('Model mode is unavailable');
            await bridge.setModelRoutingMode(next);
          } catch {
            setError('Could not change model mode.');
          } finally {
            setSaving(false);
          }
        }}>
        {Object.entries(MODES).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
      </select>
      <ChevronDown size={12} aria-hidden="true" />
      {error && <span className="model-mode-switch__error" role="alert">{error}</span>}
    </div>
  );
}

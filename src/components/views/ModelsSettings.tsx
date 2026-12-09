import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, Cloud, Lock, Monitor, Play, RefreshCw, Sparkles, Code2, Route } from 'lucide-react';
import { HolloAppState, ProviderCredentials, ProviderHealth, ProviderId } from '../../types/hollo';
import { Button, Tone } from '../ui';
import { Chip, ChipTone, IC, ICs, Panel, Row, Rows, Toggle, toneChip } from '../settings/SettingsKit';
import { assistantNameOf } from '../../utils/assistantName';
import { bestLocalChatModel } from '../../../electron/engine/localPick';

interface Props {
  state: HolloAppState;
  providerHealth: Record<ProviderId, ProviderHealth> | null;
  onRefreshHealth: () => void;
}

type ModelCreds = Pick<
  ProviderCredentials,
  | 'ollamaUrl'
  | 'lmstudioUrl'
  | 'openrouterApiKey'
  | 'openrouterCustomModel'
  | 'anthropicApiKey'
  | 'claudeCliPath'
  | 'preferClaudeCli'
  | 'openaiApiKey'
  | 'codexCliPath'
  | 'preferCodexCli'
  | 'geminiApiKey'
  | 'antigravityCliPath'
  | 'preferAntigravityCli'
>;

function pickModelCreds(c: ProviderCredentials): ModelCreds {
  return {
    ollamaUrl: c.ollamaUrl,
    lmstudioUrl: c.lmstudioUrl,
    openrouterApiKey: c.openrouterApiKey,
    openrouterCustomModel: c.openrouterCustomModel,
    anthropicApiKey: c.anthropicApiKey,
    claudeCliPath: c.claudeCliPath,
    preferClaudeCli: c.preferClaudeCli,
    openaiApiKey: c.openaiApiKey,
    codexCliPath: c.codexCliPath,
    preferCodexCli: c.preferCodexCli,
    geminiApiKey: c.geminiApiKey,
    antigravityCliPath: c.antigravityCliPath,
    preferAntigravityCli: c.preferAntigravityCli,
  };
}

function healthTone(h?: ProviderHealth): { tone: Tone; label: string } {
  if (!h) return { tone: 'off', label: 'Checking…' };
  if (h.status === 'online') return { tone: 'ok', label: h.mode === 'cli' ? 'Ready (CLI)' : h.mode === 'local' ? 'Running' : 'Ready (API)' };
  if (h.status === 'degraded') return { tone: 'warn', label: 'Partly working' };
  if (h.status === 'unconfigured') return { tone: 'off', label: 'Not set up' };
  return { tone: 'error', label: 'Offline' };
}

/** One provider as a ruled row; its keys and paths open in a drawer underneath. */
const ProviderRow: React.FC<{
  name: string;
  description: string;
  icon: React.ReactNode;
  tone: ChipTone;
  health?: ProviderHealth;
  extra?: React.ReactNode;
  /** A local runner: name the model it uses for everyday chat */
  local?: boolean;
  children: React.ReactNode;
}> = ({ name, description, icon, tone, health, extra, local, children }) => {
  const st = healthTone(health);
  const [open, setOpen] = useState(false);
  const models = (health?.discoveredModels || []).slice(0, 6);
  const more = (health?.discoveredModels?.length || 0) - models.length;
  const setUp = health?.status === 'unconfigured';
  return (
    <Row
      className="s2-stack-sm"
      icon={icon}
      tone={tone}
      title={name}
      hint={
        <>
          {health?.detail || description}
          {models.length > 0 && (
            <span className="s2-models">
              {models.map((m) => (
                <code key={m} className="s2-mono" dir="ltr">
                  {m}
                </code>
              ))}
              {more > 0 && <span className="s2-muted self-center">+{more}</span>}
            </span>
          )}
          {local && health?.status === 'online' && (
            <span className="s2-small s2-muted block">
              {bestLocalChatModel(health.discoveredModels) ? (
                <>
                  Used for everyday chat:{' '}
                  <code className="s2-mono" dir="ltr">
                    {bestLocalChatModel(health.discoveredModels)}
                  </code>{' '}
                  (the best of the models you have)
                </>
              ) : (
                'No chat model yet: download one, such as gpt-oss, Qwen or Gemma.'
              )}
            </span>
          )}
        </>
      }
      below={open ? <div className="s2-drawer">{children}</div> : undefined}
    >
      {extra}
      <Chip tone={toneChip(st.tone)} dot={st.tone === 'ok'}>
        {st.label}
      </Chip>
      <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)} icon={<ChevronRight {...ICs} className="w-[15px] h-[15px] s2-chev" data-open={open} />}>
        {setUp ? 'Set up' : open ? 'Close' : 'Edit'}
      </Button>
    </Row>
  );
};

const F: React.FC<{ label: string; hint?: React.ReactNode; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="s2-field">
    <label>{label}</label>
    {children}
    {hint && <small>{hint}</small>}
  </div>
);

export const ModelsSettings: React.FC<Props> = ({ state, providerHealth, onRefreshHealth }) => {
  const assistant = assistantNameOf(state);
  const [c, setC] = useState<ModelCreds>(pickModelCreds(state.credentials));
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [lmsNote, setLmsNote] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setC(pickModelCreds(state.credentials));
  }, [state.credentials, dirty]);

  const set = <K extends keyof ModelCreds>(key: K, value: ModelCreds[K]) => {
    setC((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const save = async () => {
    await window.hollo?.updateCredentials(c);
    setDirty(false);
    setSaved(true);
    onRefreshHealth();
    setTimeout(() => setSaved(false), 2200);
  };

  const h = providerHealth || ({} as Record<ProviderId, ProviderHealth>);
  const key = (k: keyof ModelCreds, placeholder: string, label: string) => (
    <input className="s2-input s2-input--mono" type="password" dir="ltr" aria-label={label} value={String(c[k] || '')} placeholder={placeholder} onChange={(e) => set(k, e.target.value as never)} />
  );
  const path = (k: keyof ModelCreds, placeholder: string, label: string) => (
    <input className="s2-input s2-input--mono" dir="ltr" aria-label={label} value={String(c[k] || '')} placeholder={placeholder} onChange={(e) => set(k, e.target.value as never)} />
  );
  const preferCli = (k: 'preferClaudeCli' | 'preferCodexCli' | 'preferAntigravityCli') => (
    <label className="s2-inline-toggle">
      <Toggle checked={Boolean(c[k])} onChange={(v) => set(k, v)} label="Prefer the CLI over the API key" />
      Prefer the CLI over the API key
    </label>
  );

  return (
    <div className="s2-stack">
      <div className="s2-toolbar">
        <span>
          <Lock {...ICs} /> Keys and paths stay on this computer.
        </span>
        <div className="s2-actions">
          <Button variant="ghost" icon={<RefreshCw {...ICs} />} onClick={onRefreshHealth}>
            Check again
          </Button>
          <Button variant="primary" disabled={!dirty} icon={saved ? <Check {...ICs} /> : undefined} onClick={save}>
            {saved ? 'Saved' : 'Save changes'}
          </Button>
        </div>
      </div>

      <Panel title="On this computer" aside={<Chip tone="sage">Free and private</Chip>} description="Used first for everyday chat and voice.">
        <Rows>
          <ProviderRow
            name="LM Studio"
            description="Runs gpt-oss, Qwen, Gemma and other local models."
            local
            icon={<Monitor {...IC} />}
            tone="sage"
            health={h.lmstudio}
            extra={
              h.lmstudio?.status !== 'online' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Play {...ICs} />}
                  title={lmsNote || undefined}
                  onClick={async () => {
                    const res = await window.hollo?.startLmStudio();
                    setLmsNote(res?.detail || null);
                    onRefreshHealth();
                  }}
                >
                  Start server
                </Button>
              ) : undefined
            }
          >
            <F label="Server address" hint={`${assistant} also finds the port automatically.`}>
              {path('lmstudioUrl', 'http://127.0.0.1:1234', 'LM Studio server address')}
            </F>
            {lmsNote && <small className="s2-small s2-muted">{lmsNote}</small>}
          </ProviderRow>
          <ProviderRow name="Ollama" description="Local model runner." icon={<Monitor {...IC} />} tone="sage" health={h.ollama} local>
            <F label="Server address">{path('ollamaUrl', 'http://127.0.0.1:11434', 'Ollama server address')}</F>
          </ProviderRow>
        </Rows>
      </Panel>

      <Panel title="Cloud" aside={<Chip>Fallback</Chip>} description="For heavy tasks and as a fallback. Use an API key, or the provider’s command-line tool you’re already signed in to.">
        <Rows>
          <ProviderRow name="Claude" description="Anthropic — strong reasoning and writing." icon={<Sparkles {...IC} />} tone="rose" health={h.claude}>
            <div className="s2-grid2">
              <F label="API key">{key('anthropicApiKey', 'sk-ant-…', 'Anthropic API key')}</F>
              <F label="Claude Code CLI">{path('claudeCliPath', 'claude', 'Claude Code CLI path')}</F>
            </div>
            {preferCli('preferClaudeCli')}
          </ProviderRow>
          <ProviderRow name="OpenAI / Codex" description="GPT models — great for code." icon={<Code2 {...IC} />} tone="plain" health={h.codex}>
            <div className="s2-grid2">
              <F label="API key">{key('openaiApiKey', 'sk-…', 'OpenAI API key')}</F>
              <F label="Codex CLI">{path('codexCliPath', 'codex', 'Codex CLI path')}</F>
            </div>
            {preferCli('preferCodexCli')}
          </ProviderRow>
          <ProviderRow name="Gemini" description="Google — long context, fast Flash models." icon={<Cloud {...IC} />} tone="lilac" health={h.gemini}>
            <div className="s2-grid2">
              <F label="API key">{key('geminiApiKey', 'AIza…', 'Gemini API key')}</F>
              <F label="Gemini / Antigravity CLI">{path('antigravityCliPath', 'gemini or agy', 'Gemini or Antigravity CLI path')}</F>
            </div>
            {preferCli('preferAntigravityCli')}
          </ProviderRow>
          <ProviderRow name="OpenRouter" description={`Free models only — ${assistant} never uses a paid OpenRouter model.`} icon={<Route {...IC} />} tone="sand" health={h.openrouter}>
            <F
              label="API key"
              hint="OpenRouter's free models back up Claude Haiku for web answers and everyday questions. 50 calls a day, or 1000 once you have bought $10 of credit. Free models may keep prompts for training."
            >
              {key('openrouterApiKey', 'sk-or-v1-…', 'OpenRouter API key')}
            </F>
            <F label="Free model" hint="If it is busy, OpenRouter moves on to another free model by itself.">
              <select className="s2-select s2-input--mono" dir="ltr" aria-label="OpenRouter free model" value={c.openrouterCustomModel || ''} onChange={(e) => set('openrouterCustomModel', e.target.value)}>
                <option value="">Recommended — Nemotron 3.5 Super (best free model in our test)</option>
                {(h.openrouter?.discoveredModels || [])
                  .filter((m) => m.endsWith(':free') || m === 'openrouter/free')
                  .map((m) => (
                    <option key={m} value={m}>
                      {m === 'openrouter/free' ? 'openrouter/free — a random free model each time' : m}
                    </option>
                  ))}
              </select>
            </F>
          </ProviderRow>
        </Rows>
      </Panel>
    </div>
  );
};

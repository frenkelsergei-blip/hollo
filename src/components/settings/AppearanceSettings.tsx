/**
 * Settings → Appearance. Light or dark, the background colour, the companion character, text size,
 * density and motion. Every change previews instantly (applied to <html>
 * locally) and is persisted through window.hollo.updateAppearance (debounced while dragging sliders).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AppearanceSettings as Appearance, HolloAppState, VoiceSettings } from '../../types/hollo';
import { useI18n, type UiLang } from '../../i18n';
import { ExperienceScenes } from './ExperienceScenes';
import { holidayBackgroundsOn, nightStyleOf } from '../avatar/companion/holidayScenes';
import { Switch } from '../ui';
import { APPEARANCE_LIMITS, DEFAULT_APPEARANCE, applyAppearanceToDocument, normalizeAppearance } from '../../utils/themeColors';
import { COMPANION_PALETTES, paletteOf, paletteSwatch } from '../companion/palettes';
import { WEATHER_MODES, type WeatherKind } from '../companion/weather/scene';
import { previewWeather, useWeatherScene } from '../companion/weather/WeatherFx';

const WEATHER_TRY: Array<{ kind: WeatherKind; label: string }> = [
  { kind: 'rain', label: 'Rain' }, { kind: 'storm', label: 'Storm' }, { kind: 'snow', label: 'Snow' }, { kind: 'fog', label: 'Fog' },
  { kind: 'wind', label: 'Wind' }, { kind: 'hot', label: 'Heat' }, { kind: 'cold', label: 'Frost' }, { kind: 'autumn', label: 'Autumn' },
];
import { QUICK_JUMPS } from '../WidgetView';
import { extensionPlugins, extensionScreens } from '../../extensions';
import { BUILTIN_PLUGINS, pluginHiddenViews } from '../../../electron/engine/plugins';

// ---------------------------------------------------------------------------------------
// Static option metadata
// ---------------------------------------------------------------------------------------

const MODES: Array<{ id: NonNullable<Appearance['mode']>; label: string; hint: string }> = [
  { id: 'light', label: 'Light', hint: 'Day' },
  { id: 'dark', label: 'Dark', hint: 'Night' },
  { id: 'auto', label: 'Auto', hint: 'By time of day' },
  { id: 'system', label: 'Match system', hint: 'Follows your system' },
];
/** Opened from a paired phone: "match the system" means the phone's own setting there. */
const ON_PHONE = typeof window !== 'undefined' && Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
const modeLabel = (m: (typeof MODES)[number]) => (m.id === 'system' && ON_PHONE ? { label: 'Match phone', hint: 'Follows this phone' } : m);
/** Day (Ember) and night (Lantern) colours for the light/dark previews. */
const DAY_SAMPLE = { bg: '#f7f2e7', block: '#f3c4a8', accent: '#d9603f' };
const NIGHT_SAMPLE = { bg: '#24201c', block: '#504135', accent: '#f0a28a' };


const DENSITIES: Array<{ id: Appearance['density']; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'spacious', label: 'Spacious' },
];

// ---------------------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------------------

type SampleColors = { bg: string; block: string; accent: string };

const sampleVars = (c: SampleColors, c2?: SampleColors) =>
  ({
    '--s-bg': c.bg,
    '--s-block': c.block,
    '--s-accent': c.accent,
    ...(c2 ? { '--s-bg2': c2.bg, '--s-block2': c2.block } : {}),
  }) as React.CSSProperties;

/** Flat mini window: paper, a sidebar block, an accent bar and a content block. */
const ThemeSample: React.FC<{ colors: SampleColors; split?: SampleColors }> = ({ colors, split }) => (
  <span className={`st-sample${split ? ' st-sample--split' : ''}`} style={sampleVars(colors, split)} aria-hidden>
    <i />
    <i />
    <i />
  </span>
);

/** The mode as the Companion looks in it: the background's gradient with a chat line, and the paper panel. */
const ModeSample: React.FC<{ canvas?: string; mode: NonNullable<Appearance['mode']> }> = ({ canvas, mode }) => {
  const half = (night: boolean) => (
    <span className="st-mode__half" data-night={night ? '' : undefined} style={{ background: night ? `linear-gradient(176deg, ${paletteOf(canvas).night.join(', ')})` : paletteSwatch(canvas || 'ember') }}>
      <i className="st-mode__line" /><i className="st-mode__line st-mode__line--short" /><i className="st-mode__dot" />
      <b className="st-mode__panel"><i /><i /><i /></b>
    </span>
  );
  return (
    <span className="st-mode" data-split={mode === 'auto' || mode === 'system' ? '' : undefined} aria-hidden>
      {mode === 'dark' ? half(true) : half(false)}
      {(mode === 'auto' || mode === 'system') && half(true)}
    </span>
  );
};

const Row: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; wide?: boolean }> = ({ title, hint, children, wide }) => (
  <div className={`st-row${wide ? ' st-row--wide' : ''}`}>
    <div className="st-row__copy">
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
    <div className="st-row__end">{children}</div>
  </div>
);

const RangeRow: React.FC<{
  title: string;
  hint?: React.ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  minLabel?: string;
  maxLabel?: string;
}> = ({ title, hint, value, min, max, step, format, onChange, minLabel, maxLabel }) => (
  <Row title={title} hint={hint}>
    <div className="st-range-field">
      <input
        type="range"
        className="st-range"
        aria-label={title}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {(minLabel || maxLabel) && (
        <span className="st-range-field__ends" aria-hidden>
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </span>
      )}
    </div>
    <span className="st-value">{format(value)}</span>
  </Row>
);

/** Live preview of the companion, with a state switcher and a simulated voice level. */

// ---------------------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------------------

export const AppearanceSettings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Appearance>(() => normalizeAppearance(state.appearance));
  const lastLocalEdit = useRef(0);
  const pending = useRef<Partial<Appearance>>({});
  const timer = useRef<number | null>(null);

  // Follow external changes (other window, reset from elsewhere) unless the user is mid-edit.
  const incomingKey = JSON.stringify(state.appearance ?? null);
  useEffect(() => {
    if (Date.now() - lastLocalEdit.current < 700) return;
    setDraft(normalizeAppearance(state.appearance));
  }, [incomingKey]);

  // Live preview: apply the draft to the document immediately.
  useEffect(() => {
    applyAppearanceToDocument(draft);
  }, [draft]);

  const flush = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length === 0) return;
    const bridge = window.hollo;
    if (bridge && typeof bridge.updateAppearance === 'function') {
      void bridge.updateAppearance(patch).catch(() => {
        /* keep local preview; next state broadcast will reconcile */
      });
    }
  }, []);

  // Persist whatever is pending when leaving the page.
  useEffect(() => () => flush(), [flush]);

  const update = useCallback(
    (patch: Partial<Appearance>, immediate = false) => {
      lastLocalEdit.current = Date.now();
      setDraft((prev) => normalizeAppearance({ ...prev, ...patch }));
      pending.current = { ...pending.current, ...patch };
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, immediate ? 0 : 160);
    },
    [flush]
  );

  const isDefault = Object.entries(DEFAULT_APPEARANCE).every(([key, value]) => draft[key as keyof Appearance] === value)
    && holidayBackgroundsOn(draft) && nightStyleOf(draft) === 'moonlit' && draft.canvas === 'ember' && draft.weather === 'moments';
  const L = APPEARANCE_LIMITS;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const weatherScene = useWeatherScene(state);
  const activeTry = weatherScene.previewing ? weatherScene.kind : null;
  const activeTryLabel = WEATHER_TRY.find((w) => w.kind === activeTry)?.label;
  const mode = draft.mode || 'dark';
  const uiLang: UiLang = draft.uiLanguage === 'he' ? 'he' : 'en';
  const sttLang = state.voice?.sttLang || 'auto';
  const chooseUiLang = (next: UiLang) => {
    update({ uiLanguage: next }, true);
    if (next === 'he') {
      if (state.profile?.newsEdition !== 'he') void window.hollo?.updateProfile?.({ newsEdition: 'he' });
      if (state.voice?.sttLang === 'en-US') void window.hollo?.updateVoice?.({ sttLang: 'he-IL' });
    }
  };
  const chooseSttLang = (next: VoiceSettings['sttLang']) => {
    void window.hollo?.updateVoice?.({ sttLang: next });
  };
  return (
    <div className="st-stack">
      {/* ---------- Interface language & default speech ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>{t('Language')}</h2>
        </div>
        <div className="st-list">
          <Row
            title={t('App language')}
            hint={t('Switches menus, buttons and layout direction (RTL for Hebrew). Also sets Hebrew as default for briefings and replies.')}
            wide
          >
            <div className="st-seg" role="radiogroup" aria-label={t('App language')}>
              {([['en', 'English'], ['he', 'עברית']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={uiLang === id}
                  onClick={() => chooseUiLang(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </Row>
          <Row title={t('Default speech recognition')} wide>
            <div className="st-seg" role="radiogroup" aria-label={t('Default speech recognition')}>
              {([
                ['auto', t('Auto (English + Hebrew)')],
                ['he-IL', 'עברית'],
                ['en-US', 'English'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={sttLang === id}
                  onClick={() => chooseSttLang(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </Row>
        </div>
      </section>

      <ExperienceScenes state={state} draft={draft} onChange={(patch) => update(patch, true)} />
      {/* ---------- Light or dark, and the background ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>{t('Appearance')}</h2>
          <div className="st-head__end">
            <button
              type="button"
              className="st-btn st-btn--quiet"
              disabled={isDefault}
              onClick={() => {
                update({ ...DEFAULT_APPEARANCE, uiLanguage: uiLang, canvas: 'ember', weather: 'moments',
                  companionHolidayBackgrounds: true, companionNightStyle: 'moonlit' }, true);
              }}
            >
              <RotateCcw strokeWidth={1.6} />
              {t('Reset appearance')}
            </button>
          </div>
        </div>
        <div className="st-themes" role="radiogroup" aria-label="Light or dark">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              aria-pressed={mode === m.id}
              className="st-theme"
              onClick={() => update({ mode: m.id }, true)}
            >
              <ModeSample canvas={draft.canvas} mode={m.id} />
              <span>
                {t(modeLabel(m).label)}
                <small>{t(modeLabel(m).hint)}</small>
              </span>
            </button>
          ))}
        </div>

        {/* ---------- Background gradient ---------- */}
        <div className="st-sub">
          <div className="st-head">
            <h3>Background</h3>
          </div>
          <p className="st-desc">The base colour behind the conversation. Classic night uses a dark version of this palette.</p>
          <div className="cmp-swatches" role="radiogroup" aria-label="Background">
            {COMPANION_PALETTES.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={(draft.canvas || 'ember') === p.id}
                onClick={() => update({ canvas: p.id }, true)} title={p.label}>
                <i style={{ background: paletteSwatch(p.id) }} />
                <span>{p.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Weather around the companion ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Weather</h2>
        </div>
        <p className="st-desc">
          The weather where you are, around the character: rain with puddles, snow on the input, a warm sun, leaves in autumn.
          Rain, storms, snow and fog take over ordinary backgrounds. Holiday scenes keep their artwork and show the weather in front.
        </p>
        <div className="st-list">
          <Row title="Show the weather" hint={WEATHER_MODES.find((m) => m.id === (draft.weather || 'moments'))?.hint} wide>
            <div className="st-seg" role="radiogroup" aria-label="Show the weather">
              {WEATHER_MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={(draft.weather || 'moments') === m.id} onClick={() => update({ weather: m.id }, true)}>
                  {m.label}
                </button>
              ))}
            </div>
          </Row>
          <Row
            title="Try it"
            hint={
              activeTryLabel
                ? `Previewing ${activeTryLabel} beside the chat for 20 seconds — click again or Stop to clear.`
                : 'Preview any weather for 20 seconds beside the chat, whatever the weather outside.'
            }
            wide
          >
            <div className="st-toggles" role="group" aria-label="Try a weather">
              {WEATHER_TRY.map((w) => {
                const active = activeTry === w.kind;
                return (
                  <button
                    key={w.kind}
                    type="button"
                    aria-pressed={active}
                    onClick={() => previewWeather(active ? null : w.kind)}
                  >
                    {w.label}
                  </button>
                );
              })}
              {activeTry && (
                <button type="button" className="st-toggles__stop" onClick={() => previewWeather(null)}>
                  Stop preview
                </button>
              )}
            </div>
          </Row>
        </div>
      </section>

      {/* ---------- Text & layout ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Text & layout</h2>
        </div>
        <div className="st-list">
          <RangeRow
            title="Text size"
            hint="Scales every page."
            value={draft.textScale}
            min={L.textScale.min}
            max={L.textScale.max}
            step={0.05}
            format={pct}
            minLabel="Smaller"
            maxLabel="Larger"
            onChange={(v) => update({ textScale: Math.round(v * 100) / 100 })}
          />
          <Row title="Density" hint="Spacing inside cards and lists.">
            <div className="st-seg" role="radiogroup" aria-label="Density">
              {DENSITIES.map((d) => (
                <button key={d.id} type="button" role="radio" aria-checked={draft.density === d.id} onClick={() => update({ density: d.id }, true)}>
                  {d.label}
                </button>
              ))}
            </div>
          </Row>
          <RangeRow
            title="Card roundness"
            hint="Corner radius of cards and panels."
            value={draft.radius}
            min={L.radius.min}
            max={L.radius.max}
            step={1}
            format={(v) => `${Math.round(v)}px`}
            minLabel="Sharp"
            maxLabel="Round"
            onChange={(v) => update({ radius: Math.round(v) })}
          />
        </div>
      </section>

      {/* ---------- Motion ---------- */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Motion</h2>
        </div>
        <div className="st-list">
          <Row title="Reduce motion" hint={`Calms the character and decorative animations. Also follows ${ON_PHONE ? 'this phone’s' : 'the system'} setting.`}>
            <Switch checked={draft.motion === 'reduced'} onChange={(v) => update({ motion: v ? 'reduced' : 'full' }, true)} />
          </Row>
        </div>
      </section>

      {!ON_PHONE && <WidgetSettings state={state} />}
    </div>
  );
};

/** The menu-bar widget: whether Hollo suggests things there, and which shortcuts its footer shows. */
const WidgetSettings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [widget, setWidget] = useState(state.appearance.widget || {});
  const shortcuts = [...QUICK_JUMPS, ...extensionScreens().map((x) => ({ label: x.label, view: x.view }))]
    .filter((x) => !pluginHiddenViews(state, [...BUILTIN_PLUGINS, ...extensionPlugins()]).includes(x.view));
  const save = (next: NonNullable<Appearance['widget']>) => {
    setWidget(next);
    void window.hollo?.updateAppearance({ widget: next });
  };
  const chosen = widget.shortcuts || shortcuts.map((x) => x.view);
  return (
    <section className="st-panel">
      <div className="st-head">
        <h2>Menu bar widget</h2>
      </div>
      <div className="st-list">
        <Row title="Suggestions" hint="Hollo’s suggestions for your day (a reply that waits, a game tonight) show in the widget too.">
          <Switch checked={widget.suggestions !== false} onChange={(v) => save({ ...widget, suggestions: v })} />
        </Row>
        <Row title="Shortcuts" hint="The screens you can open from the bottom of the widget." wide>
          <div className="st-toggles" role="group" aria-label="Widget shortcuts">
            {shortcuts.map((x) => (
              <button key={x.view} type="button" aria-pressed={chosen.includes(x.view)}
                onClick={() => save({ ...widget, shortcuts: chosen.includes(x.view) ? chosen.filter((c) => c !== x.view) : [...chosen, x.view] })}>
                {x.label}
              </button>
            ))}
          </div>
        </Row>
      </div>
    </section>
  );
};

export default AppearanceSettings;

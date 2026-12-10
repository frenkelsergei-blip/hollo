import React, { useState } from 'react';
import type { AppearanceSettings, HolloAppState } from '../../types/hollo';
import { Character } from '../Character';
import { HolidayBackdrop } from '../avatar/companion/HolidayBackdrop';
import { DEFAULT_COMPANION } from '../avatar/companion/looks';
import {
  HOLIDAY_SCENES, NIGHT_STYLES, holidayBackgroundsOn, nightBackdropOf, nightStyleOf, useHolidayScene,
  type HolidaySceneId,
} from '../avatar/companion/holidayScenes';
import { Switch } from '../ui';
import { paletteOf } from '../companion/palettes';
import { useWeatherScene } from '../companion/weather/WeatherFx';
import { skyBackground } from '../companion/weather/scene';

interface Props {
  state: HolloAppState;
  draft: AppearanceSettings;
  onChange: (patch: Partial<AppearanceSettings>) => void;
}

export function ExperienceScenes({ state, draft, onChange }: Props) {
  const [preview, setPreview] = useState<'night' | 'calendar' | HolidaySceneId>('night');
  const [candles, setCandles] = useState(4);
  const followsCalendar = holidayBackgroundsOn(draft);
  const active = useHolidayScene(state.calendar, followsCalendar && preview === 'calendar');
  const weather = useWeatherScene(state);
  const nightStyle = nightStyleOf(draft);
  const holiday = preview === 'calendar' ? active?.id : preview !== 'night' ? preview : undefined;
  const weatherSky = preview === 'calendar' || weather.previewing ? weather.sky : null;
  const backdrop = holiday ?? (weatherSky ? undefined : nightBackdropOf(draft));
  const gradient = `linear-gradient(176deg, ${paletteOf(draft.canvas).night.join(', ')})`;
  const background = !holiday && weatherSky ? skyBackground(weatherSky, true) : gradient;
  const candleCount = holiday === 'hanukkah' ? active?.candles ?? candles : undefined;
  const previewLook = holiday === 'ramadan' || holiday === 'eid'
    ? { ...(draft.companion ?? DEFAULT_COMPANION), lantern: 'fanous' }
    : draft.companion;

  return (
    <section className="st-panel st-experience">
      <div className="st-head"><h2>Scenes</h2></div>
      <div className="st-experience__preview" data-preview-light="night" style={{ background }}>
        {backdrop && <HolidayBackdrop scene={{ id: backdrop }} />}
        <Character className="st-experience__avatar" status="idle" companion={previewLook} candles={candleCount} />
      </div>
      <div className="st-experience__section">
        <h3>Night background</h3>
        <div className="st-experience__looks" role="radiogroup" aria-label="Night background">
          {NIGHT_STYLES.map(([id, label]) => {
            const sample = nightBackdropOf({ companionNightStyle: id });
            return (
              <button key={id} type="button" role="radio" aria-checked={nightStyle === id}
                onClick={() => { onChange({ companionNightStyle: id }); setPreview('night'); }}>
                <span className="st-experience__sample" style={{ background: gradient }}>
                  {sample && <HolidayBackdrop scene={{ id: sample }} sample />}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="st-experience__section">
        <div className="st-experience__setting">
          <div><h3>Holiday backgrounds</h3><p>Automatically follow the holidays shown in Calendar.</p></div>
          <Switch ariaLabel="Holiday backgrounds" checked={followsCalendar} onChange={(value) => onChange({ companionHolidayBackgrounds: value })} />
        </div>
        <label className="st-experience__setting">
          <span>Preview scene</span>
          <select value={preview} onChange={(event) => {
            const value = event.target.value;
            if (value === 'night' || value === 'calendar') setPreview(value);
            else {
              const scene = HOLIDAY_SCENES.find(([id]) => id === value);
              if (scene) setPreview(scene[0]);
            }
          }}>
            <option value="night">Night background</option>
            <option value="calendar">Current calendar scene</option>
            {HOLIDAY_SCENES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {preview === 'hanukkah' && (
          <label className="st-experience__setting">
            <span>Candles</span>
            <input className="st-range" type="range" min={1} max={8} value={candles} onChange={(event) => setCandles(Number(event.target.value))} />
            <output>{candles} + shamash</output>
          </label>
        )}
      </div>
    </section>
  );
}

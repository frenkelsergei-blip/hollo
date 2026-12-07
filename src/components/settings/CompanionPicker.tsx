/**
 * Pick and dress Hollo's companion: a grid of ready-made characters (portraits of the 3D renders),
 * then — folded away — any part: shape, colour, markings, ears, eyes, feel and accessories.
 * Changes apply live to every avatar in the app.
 */
import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CompanionLook } from '../../types/hollo';
import { COMPANION_OPTIONS, COMPANION_PRESETS, IRIS_SWATCH, matchingPreset } from '../avatar/companion/looks';
import { getPresetPortraits } from '../avatar/companion/portraits';

type Part = keyof typeof COMPANION_OPTIONS;

const GROUPS: Array<{ key: Part; label: string; swatch?: boolean }> = [
  { key: 'shape', label: 'Shape' },
  { key: 'color', label: 'Colour', swatch: true },
  { key: 'markings', label: 'Markings' },
  { key: 'ears', label: 'Ears' },
  { key: 'iris', label: 'Eyes', swatch: true },
  { key: 'material', label: 'Feel' },
  { key: 'head', label: 'On the head' },
  { key: 'face', label: 'Face' },
  { key: 'neck', label: 'Neck' },
];

/**
 * Still portraits of each preset (renders of the existing 3D character). Bundled when the design
 * folder is present; otherwise each card falls back to a small drawn likeness in the preset's colour.
 */
const PORTRAIT_FILES = import.meta.glob('../../assets/companions/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
const PORTRAITS: Record<string, string> = Object.fromEntries(
  Object.entries(PORTRAIT_FILES).map(([path, url]) => [path.split('/').pop()!.replace(/\.png$/, ''), url])
);

const Likeness: React.FC<{ color: string; ears: string }> = ({ color, ears }) => (
  <span className="st-critter" style={{ '--c': color } as React.CSSProperties} aria-hidden>
    <span className="st-critter__body" />
    {ears !== 'none' ? <span className="st-critter__ear" /> : <span />}
    {ears !== 'none' ? <span className="st-critter__ear" /> : <span />}
    <span className="st-critter__eye" />
    <span className="st-critter__eye" />
  </span>
);

export const CompanionPicker: React.FC<{ look: CompanionLook; onChange: (look: CompanionLook) => void }> = ({ look, onChange }) => {
  const [livePortraits, setLivePortraits] = useState<Record<string, string>>({});
  useEffect(() => {
    const rendered = getPresetPortraits();
    if (Object.keys(rendered).length) setLivePortraits(rendered);
  }, []);

  const portraits = { ...PORTRAITS, ...livePortraits };
  const preset = matchingPreset(look);
  const set = (key: Part, value: string) => {
    const next = { ...look, [key]: value };
    onChange({ ...next, preset: matchingPreset(next) });
  };

  return (
    <div>
      <div className="st-presets" role="radiogroup" aria-label="Companion characters">
        {Object.entries(COMPANION_PRESETS).map(([name, p]) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={preset === name}
            aria-pressed={preset === name}
            onClick={() => onChange({ preset: name, ...p })}
            className="st-preset"
          >
            <span className="st-preset__art">
              {portraits[name] ? <img src={portraits[name]} alt="" loading="lazy" /> : <Likeness color={p.color} ears={p.ears} />}
            </span>
            <strong>{name}</strong>
          </button>
        ))}
      </div>

      <details className="st-parts">
        <summary>
          <ChevronRight strokeWidth={1.8} />
          Change any part
        </summary>
        <div className="st-list">
          {GROUPS.map((g) => (
            <div key={g.key} className="st-row st-row--wide">
              <div className="st-row__copy">
                <strong>{g.label}</strong>
              </div>
              <div className="st-row__end">
                <div className="st-pills">
                  {COMPANION_OPTIONS[g.key].map(([id, label]) => {
                    const on = look[g.key] === id;
                    if (g.swatch) {
                      const color = g.key === 'iris' ? IRIS_SWATCH[id] : id;
                      return (
                        <button
                          key={id}
                          type="button"
                          title={label}
                          aria-label={label}
                          aria-pressed={on}
                          onClick={() => set(g.key, id)}
                          className="st-dot"
                          style={{ background: color }}
                        />
                      );
                    }
                    return (
                      <button key={id} type="button" aria-pressed={on} onClick={() => set(g.key, id)} className="st-pill">
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
};

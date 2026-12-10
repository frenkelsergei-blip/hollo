/**
 * Pick and dress the companion, in clear groups: Characters (ready-made and yours), Body, Face,
 * Clothes and Accessories. Every change applies live; where the page shows a stage it stays in view
 * while you scroll (Settings → Character), so you always see what changed.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Color } from 'three';
import { companionAccent } from '../avatar/companion/companion';
import type { CompanionLook, UserCharacter } from '../../types/hollo';
import { CLOTH_COLORS, COMPANION_OPTIONS, COMPANION_PRESETS, FRAME_COLORS, FRAME_STYLES, IRIS_SWATCH, matchingPreset, wornItems } from '../avatar/companion/looks';
import { getLookPortrait, getPresetPortraits } from '../avatar/companion/portraits';
import { useCharacterLibrary } from '../avatar/companion/library';
import { BUILTIN_WEAR } from '../avatar/companion/wardrobe';

type Part = keyof typeof COMPANION_OPTIONS;
export type PickerGroup = 'characters' | 'body' | 'face' | 'clothes' | 'accessories';

const GROUPS: Array<{ id: PickerGroup; label: string }> = [
  { id: 'characters', label: 'Characters' },
  { id: 'body', label: 'Body' },
  { id: 'face', label: 'Face' },
  { id: 'clothes', label: 'Clothes' },
  { id: 'accessories', label: 'Accessories' },
];

const PARTS: Record<Exclude<PickerGroup, 'characters' | 'clothes'>, Array<{ key: Part; label: string; hint: string; swatch?: boolean }>> = {
  body: [
    { key: 'shape', label: 'Shape', hint: 'The outline of the body.' },
    { key: 'color', label: 'Colour', hint: 'Fur colour. Markings and shading follow it.', swatch: true },
    { key: 'markings', label: 'Markings', hint: 'A pattern on the fur.' },
    { key: 'ears', label: 'Ears', hint: 'On top of the head.' },
    { key: 'material', label: 'Feel', hint: 'Soft plush, matte clay or a shiny toy.' },
  ],
  face: [
    { key: 'iris', label: 'Eyes', hint: 'Eye colour.', swatch: true },
    { key: 'face', label: 'On the face', hint: 'Glasses and the like.' },
  ],
  accessories: [
    { key: 'head', label: 'On the head', hint: 'Hats and headphones. A cap can take any colour.' },
    { key: 'neck', label: 'Round the neck', hint: 'Scarves, ties and capes.' },
    { key: 'lantern', label: 'Night light', hint: 'Held when the companion is in night mode.' },
  ],
};

/** Still portraits of the presets bundled with the app, when the design folder is present. */
const PORTRAIT_FILES = import.meta.glob('../../assets/companions/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const PORTRAITS: Record<string, string> = Object.fromEntries(Object.entries(PORTRAIT_FILES).map(([path, url]) => [path.split('/').pop()!.replace(/\.png$/, ''), url]));

const Likeness: React.FC<{ color: string; ears: string }> = ({ color, ears }) => (
  <span className="st-critter" style={{ '--c': color } as React.CSSProperties} aria-hidden>
    <span className="st-critter__body" />
    {ears !== 'none' ? <span className="st-critter__ear" /> : <span />}
    {ears !== 'none' ? <span className="st-critter__ear" /> : <span />}
    <span className="st-critter__eye" />
    <span className="st-critter__eye" />
  </span>
);

export const Pills: React.FC<{ options: ReadonlyArray<readonly [string, string]>; value?: string; onPick: (id: string) => void; swatch?: (id: string) => string }> = ({ options, value, onPick, swatch }) => (
  <div className={swatch ? "st-pills" : "st-part-options"}>
    {options.map(([id, label]) =>
      swatch ? (
        <button key={id} type="button" title={label} aria-label={label} aria-pressed={value === id} onClick={() => onPick(id)} className="st-dot" style={{ background: swatch(id) }} />
      ) : (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onPick(id)} className="st-part-option">
          {label}
        </button>
      )
    )}
  </div>
);

const ColorRow: React.FC<{ label: string; hint: string; value: string; onPick: (hex: string) => void; colors?: ReadonlyArray<readonly [string, string]> }> = ({ label, hint, value, onPick, colors = CLOTH_COLORS }) => (
  <div className="st-row st-row--wide">
    <div className="st-row__copy">
      <strong>{label}</strong>
      <span>{hint}</span>
    </div>
    <div className="st-row__end">
      <div className="st-pills">
        {colors.map(([hex, name]) => (
          <button key={hex} type="button" title={name} aria-label={name} aria-pressed={value.toLowerCase() === hex} onClick={() => onPick(hex)} className="st-dot" style={{ background: hex }} />
        ))}
        <label className="st-dot st-dot--any" title="Any colour">
          <input type="color" value={value} onChange={(e) => onPick(e.target.value)} aria-label="Any colour" />
        </label>
      </div>
    </div>
  </div>
);

/** Your own words on the shirt: typed here, saved a moment after you stop typing */
const WordsRow: React.FC<{ look: CompanionLook; onChange: (patch: Partial<CompanionLook>) => void }> = ({ look, onChange }) => {
  const [words, setWords] = useState(look.shirtText || '');
  useEffect(() => setWords(look.shirtText || ''), [look.shirtText]);
  useEffect(() => {
    if (words.trim() === (look.shirtText || '')) return;
    const id = window.setTimeout(() => onChange({ shirtText: words.trim() || undefined }), 450);
    return () => window.clearTimeout(id);
  }, [words]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="st-row st-row--wide">
      <div className="st-row__copy">
        <strong>Your words</strong>
        <span>Up to 16 letters. On the front they take the place of the shirt's own word.</span>
      </div>
      <div className="st-row__end st-words">
        <input className="st-words__input" value={words} maxLength={16} placeholder="Your name" onChange={(e) => setWords(e.target.value)} aria-label="Words on the shirt" />
        <div className="st-pills">
          {(['front', 'back'] as const).map((at) => (
            <button key={at} type="button" className="st-pill" aria-pressed={(look.shirtTextAt || 'front') === at} onClick={() => onChange({ shirtTextAt: at })}>
              {at === 'front' ? 'Front' : 'Back'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

interface Props {
  look: CompanionLook;
  onChange: (look: CompanionLook) => void;
  /** Open the character maker ("Make your own") */
  onMake?: (kind: 'character' | 'wear') => void;
  /** Leave out the Characters group (the maker edits one character) */
  partsOnly?: boolean;
  onPreviewNight?: () => void;
  group?: PickerGroup;
  onGroup?: (g: PickerGroup) => void;
}

export const CompanionPicker: React.FC<Props> = ({ look, onChange, onMake, partsOnly, onPreviewNight, group: controlled, onGroup }) => {
  const [own, setOwn] = useState<PickerGroup>(partsOnly ? 'body' : 'characters');
  const group = controlled || own;
  const pickGroup = (g: PickerGroup) => (onGroup ? onGroup(g) : setOwn(g));
  const { characters, wardrobe } = useCharacterLibrary();
  const [livePortraits, setLivePortraits] = useState<Record<string, string>>({});
  useEffect(() => {
    const rendered = getPresetPortraits();
    if (Object.keys(rendered).length) setLivePortraits(rendered);
  }, []);
  const portraits = { ...PORTRAITS, ...livePortraits };
  const preset = matchingPreset(look);
  const worn = wornItems(look);
  const yourShirts = wardrobe.filter((w) => w.style !== 'baseball');
  const yourCaps = wardrobe.filter((w) => w.style === 'baseball');

  const set = (patch: Partial<CompanionLook>) => {
    const next = { ...look, ...patch };
    onChange({ ...next, preset: matchingPreset(next) });
  };
  const yoursPortraits = useMemo(
    () => Object.fromEntries(characters.map((c) => [c.id, getLookPortrait(c.look, 'stand')])),
    [characters.map((c) => JSON.stringify(c.look)).join('|')] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const wearing = (c: UserCharacter) => (Object.keys(c.look) as Array<keyof CompanionLook>).every((k) => (look[k] || '') === (c.look[k] || ''));
  const groups = GROUPS.filter((g) => g.id !== 'characters' || !partsOnly);

  return (
    <div className="st-dress">
      <div className="st-dress__tabs" role="tablist" aria-label="What to change">
        {groups.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={group === g.id} onClick={() => pickGroup(g.id)}>
            {g.label}
          </button>
        ))}
      </div>

      {group === 'characters' && (
        <div className="st-dress__body">
          <p className="st-dress__label">Comes with Hollo</p>
          <div className="st-presets" role="radiogroup" aria-label="Ready-made characters">
            {Object.entries(COMPANION_PRESETS).map(([name, p]) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={preset === name}
                aria-pressed={preset === name}
                // a new character keeps the clothes you picked
                onClick={() => onChange({ preset: name, ...p, footwear: look.footwear, lantern: look.lantern, shirt: look.shirt, shirtColor: look.shirtColor, shirtText: look.shirtText, shirtTextAt: look.shirtTextAt })}
                className="st-preset"
              >
                <span className="st-preset__art">{portraits[name] ? <img src={portraits[name]} alt="" loading="lazy" /> : <Likeness color={p.color} ears={p.ears} />}</span>
                <strong>{name}</strong>
              </button>
            ))}
          </div>
          <div className="st-dress__your-heading">
            <p className="st-dress__label">Yours</p>
            {onMake && (
              <button type="button" className="st-dress__make" onClick={() => onMake('character')}>
                <Plus strokeWidth={1.8} /> Create a character
              </button>
            )}
          </div>
          <div className="st-presets">
            {characters.map((c) => (
              <button key={c.id} type="button" aria-pressed={wearing(c)} onClick={() => onChange({ ...(c.look as unknown as CompanionLook), preset: undefined })} className="st-preset" title={c.personality}>
                <span className="st-preset__art">{yoursPortraits[c.id] ? <img src={yoursPortraits[c.id]} alt="" /> : <Likeness color={c.look.color} ears={c.look.ears || 'none'} />}</span>
                <strong>{c.name}</strong>
              </button>
            ))}
          </div>
        </div>
      )}

      {(group === 'body' || group === 'face' || group === 'accessories') && (
        <div className="st-list st-dress__body">
          {PARTS[group].map((g) => (
            <React.Fragment key={g.key}>
              <div className="st-row st-row--wide">
                <div className="st-row__copy">
                  <strong>{g.label}</strong>
                  <span>{g.hint}</span>
                </div>
                <div className="st-row__end">
                  <Pills
                    options={g.key === 'head' ? [...COMPANION_OPTIONS.head, ...yourCaps.map((w) => [`w:${w.id}`, w.name] as const)] : COMPANION_OPTIONS[g.key]}
                    value={look[g.key] ?? (g.key === 'lantern' ? 'classic' : undefined)}
                    onPick={(v) => {
                      if (g.key === 'lantern') onPreviewNight?.();
                      set(g.key === 'markings' ? { markings: v, markShade: undefined } : ({ [g.key]: v } as Partial<CompanionLook>));
                    }}
                    swatch={g.swatch ? (id) => (g.key === 'iris' ? IRIS_SWATCH[id] : id) : undefined}
                  />
                </div>
              </div>
              {g.key === 'markings' && /^(spots|stripes)/.test(look.markings || '') && (
                <div className="st-row st-row--wide">
                  <div className="st-row__copy">
                    <strong>Shade</strong>
                    <span>From dark ash to soft cream.</span>
                  </div>
                  <div className="st-row__end">
                    <div className="st-range-field st-shade">
                      <input
                        type="range"
                        className="st-range"
                        aria-label="Shade of the markings"
                        min={0}
                        max={100}
                        step={5}
                        value={Number(look.markShade ?? (look.markings?.endsWith('-light') ? 70 : 35))}
                        onChange={(e) => set({ markShade: e.target.value })}
                      />
                      <span className="st-range-field__ends" aria-hidden>
                        <span>Dark</span>
                        <span>Light</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}
              {g.key === 'face' && (look.face === 'glasses' || look.face === 'shades') && (
                <div className="st-row st-row--wide">
                  <div className="st-row__copy">
                    <strong>Frame shape</strong>
                    <span>For glasses and sunglasses.</span>
                  </div>
                  <div className="st-row__end">
                    <Pills options={FRAME_STYLES} value={look.faceStyle || 'round'} onPick={(v) => set({ faceStyle: v })} />
                  </div>
                </div>
              )}
              {g.key === 'face' && (look.face === 'glasses' || look.face === 'shades' || look.face === 'monocle') && (
                <ColorRow
                  label="Frame colour"
                  hint="Any colour you like."
                  colors={FRAME_COLORS}
                  value={look.faceColor || (look.face === 'monocle' || look.faceStyle === 'aviator' ? '#d7a948' : look.face === 'shades' ? '#1e1a24' : '#6e4329')}
                  onPick={(hex) => set({ faceColor: hex })}
                />
              )}
              {g.key === 'face' && look.face === 'dive-mask' && (
                <ColorRow label="Mask colour" hint="The rubber frame around the lens." value={look.faceColor || '#59b7ad'}
                  onPick={(faceColor) => set({ faceColor })} />
              )}
              {g.key === 'neck' && look.neck === 'cape' && (
                <ColorRow label="Cape colour" hint="The fabric and its matching trim." value={look.capeColor || `#${companionAccent(new Color(look.color)).getHexString()}`}
                  onPick={(capeColor) => set({ capeColor })} />
              )}
              {g.key === 'head' && worn.cap && (
                <>
                  <div className="st-row st-row--wide">
                    <div className="st-row__copy">
                      <strong>Cap size</strong>
                      <span>Small sits on top, between the ears. Big covers the whole top of the head.</span>
                    </div>
                    <div className="st-row__end">
                      <div className="st-pills">
                        {(['small', 'big'] as const).map((f) => (
                          <button key={f} type="button" className="st-pill" aria-pressed={(look.capFit || (worn.cap?.fit === 'full' ? 'big' : 'small')) === f} onClick={() => set({ capFit: f })}>
                            {f === 'small' ? 'Small' : 'Big'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <ColorRow label="Cap colour" hint={`${worn.cap.name}: any colour you like.`} value={look.headColor || worn.cap.color} onPick={(hex) => set({ headColor: hex })} />
                </>
              )}
            </React.Fragment>
          ))}
          {group === 'accessories' && onMake && (
            <button type="button" className="st-dress__make" onClick={() => onMake('wear')}>
              <Plus strokeWidth={1.8} /> Make a cap of your own
            </button>
          )}
        </div>
      )}

      {group === 'clothes' && (
        <div className="st-list st-dress__body">
          <div className="st-row st-row--wide">
            <div className="st-row__copy">
              <strong>Shirt</strong>
              <span>Comes with Hollo, or one you made.</span>
            </div>
            <div className="st-row__end">
              <Pills
                options={[['none', 'Nothing'], ...BUILTIN_WEAR.filter((w) => w.slot === 'shirt').map((w) => [w.id, w.name] as const), ...yourShirts.map((w) => [`w:${w.id}`, w.name] as const)]}
                value={look.shirt || 'none'}
                onPick={(v) => set({ shirt: v, shirtColor: undefined })}
              />
            </div>
          </div>
          <div className="st-row st-row--wide">
            <div className="st-row__copy"><strong>Footwear</strong></div>
            <div className="st-row__end">
              <Pills options={COMPANION_OPTIONS.footwear} value={look.footwear || 'none'} onPick={(v) => set({ footwear: v })} />
            </div>
          </div>
          {worn.shirt && <ColorRow label="Shirt colour" hint="The print changes to stay readable." value={look.shirtColor || worn.shirt.color} onPick={(hex) => set({ shirtColor: hex })} />}
          {worn.shirt && <WordsRow look={look} onChange={set} />}
          {onMake && (
            <button type="button" className="st-dress__make" onClick={() => onMake('wear')}>
              <Plus strokeWidth={1.8} /> Make something to wear
            </button>
          )}
        </div>
      )}
    </div>
  );
};

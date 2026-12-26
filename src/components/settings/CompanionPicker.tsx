/**
 * Pick and dress the companion, in clear grouped cards: Characters (ready-made and yours), Body,
 * Face, Clothes and Accessories. Every option and its colour/sub-controls live together inside one
 * crisp card; every change applies live while the studio stage stays in view.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Crown, Palette, Plus, RotateCcw, Shirt, Smile, Sparkles, Wand2 } from 'lucide-react';
import { Color } from 'three';
import { companionAccent } from '../avatar/companion/companion';
import type { CompanionLook, UserCharacter } from '../../types/hollo';
import {
  CLOTH_COLORS,
  COMPANION_OPTIONS,
  STITCHES,
  COMPANION_PRESETS,
  FOOTWEAR_COLORS,
  FOOTWEAR_DEFAULT_COLORS,
  GLOVES_DEFAULT_COLORS,
  FRAME_COLORS,
  FRAME_STYLES,
  HEAD_DEFAULT_COLORS,
  IRIS_SWATCH,
  NECK_DEFAULT_COLORS,
  matchingPreset,
  wornItems,
} from '../avatar/companion/looks';
import { getLookPortrait, getPresetPortraits } from '../avatar/companion/portraits';
import { useCharacterLibrary } from '../avatar/companion/library';
import { BUILTIN_WEAR } from '../avatar/companion/wardrobe';

type Part = keyof typeof COMPANION_OPTIONS;
export type PickerGroup = 'characters' | 'body' | 'face' | 'clothes' | 'accessories';

const GROUPS: Array<{ id: PickerGroup; label: string; icon: React.ReactNode }> = [
  { id: 'characters', label: 'Characters', icon: <Sparkles size={14} strokeWidth={1.9} /> },
  { id: 'body', label: 'Body', icon: <Palette size={14} strokeWidth={1.9} /> },
  { id: 'face', label: 'Face', icon: <Smile size={14} strokeWidth={1.9} /> },
  { id: 'clothes', label: 'Clothes', icon: <Shirt size={14} strokeWidth={1.9} /> },
  { id: 'accessories', label: 'Accessories', icon: <Crown size={14} strokeWidth={1.9} /> },
];

const MATERIAL_META: Record<string, { title: string; subtitle: string }> = {
  plush: { title: 'Plush', subtitle: 'Soft velvet glow' },
  fur: { title: 'Fur', subtitle: 'Fluffy, like a teddy bear' },
  sewn: { title: 'Sewn cloth', subtitle: 'Woven fabric and stitched seams' },
  crochet: { title: 'Crochet', subtitle: 'Thick yarn, stitch by stitch' },
  clay: { title: 'Clay', subtitle: 'Shaped and pressed by hand' },
  vinyl: { title: 'Vinyl toy', subtitle: 'Smooth, soft to the touch' },
  gummy: { title: 'Gummy candy', subtitle: 'Two flavours, dusted with sugar' },
  wood: { title: 'Wooden toy', subtitle: 'Painted by hand, with bare inlays' },
};

const PRESET_VIBE: Record<string, string> = {
  Hollo: 'Warm coral',
  Pixel: 'Cozy cat',
  Moss: 'Clay spirit',
  Plum: 'Lop bunny',
  Professor: 'Scholar bear',
  Zip: 'Sunny spark',
  Nori: 'Berry bear',
};

const PARTS: Record<Exclude<PickerGroup, 'characters' | 'clothes'>, Array<{ key: Part; label: string; hint: string; swatch?: boolean }>> = {
  body: [
    { key: 'shape', label: 'Shape', hint: 'The silhouette of the body.' },
    { key: 'color', label: 'Body colour', hint: 'Base colour. Markings and shading adapt automatically.', swatch: true },
    { key: 'markings', label: 'Markings', hint: 'Patterns on the body.' },
    { key: 'ears', label: 'Ears', hint: 'On top of the head.' },
    { key: 'material', label: 'Finish & feel', hint: 'Choose the surface texture and shine.' },
  ],
  face: [
    { key: 'iris', label: 'Eye colour', hint: 'A subtle glow inside the eyes.', swatch: true },
    { key: 'face', label: 'Eyewear & masks', hint: 'Glasses, sunglasses, visor and masks.' },
  ],
  accessories: [
    { key: 'head', label: 'Headwear', hint: 'Hats, beanies, caps and headphones.' },
    { key: 'neck', label: 'Neckwear', hint: 'Scarves, ties, beads and capes.' },
    { key: 'lantern', label: 'Night light', hint: 'Held when Hollo switches to night mode.' },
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

export const Pills: React.FC<{
  options: ReadonlyArray<readonly [string, string]>;
  value?: string;
  onPick: (id: string) => void;
  swatch?: (id: string) => string;
  segmented?: boolean;
}> = ({ options, value, onPick, swatch, segmented }) => (
  <div className={swatch ? 'st-char-swatches' : segmented ? 'st-char-seg' : 'st-part-options'} role={segmented ? 'radiogroup' : undefined}>
    {options.map(([id, label]) =>
      swatch ? (
        <button
          key={id}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={value === id}
          onClick={() => onPick(id)}
          className="st-dot"
          style={{ background: swatch(id) }}
        />
      ) : (
        <button
          key={id}
          type="button"
          role={segmented ? 'radio' : undefined}
          aria-checked={segmented ? value === id : undefined}
          aria-pressed={segmented ? undefined : value === id}
          onClick={() => onPick(id)}
          className={segmented ? 'st-char-seg__btn' : 'st-part-option'}
        >
          {label}
        </button>
      )
    )}
  </div>
);

const ColorSubRow: React.FC<{
  label: string;
  hint?: string;
  value: string;
  onPick: (hex: string) => void;
  onReset?: () => void;
  canReset?: boolean;
  colors?: ReadonlyArray<readonly [string, string]>;
}> = ({ label, hint, value, onPick, onReset, canReset, colors = CLOTH_COLORS }) => (
  <div className="st-char-sub">
    <div className="st-char-sub__head">
      <div>
        <strong className="st-char-sub__title">{label}</strong>
        {hint && <span className="st-char-sub__hint">{hint}</span>}
      </div>
      {canReset && onReset && (
        <button type="button" className="st-char-reset" onClick={onReset} title="Reset to default colour">
          <RotateCcw size={12} strokeWidth={2} /> Default
        </button>
      )}
    </div>
    <div className="st-char-swatches">
      {colors.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          title={name}
          aria-label={name}
          aria-pressed={value.toLowerCase() === hex.toLowerCase()}
          onClick={() => onPick(hex)}
          className="st-dot"
          style={{ background: hex }}
        />
      ))}
      <label className="st-dot st-dot--any" title="Pick any colour">
        <input type="color" value={value} onChange={(e) => onPick(e.target.value)} aria-label="Any colour" />
      </label>
    </div>
  </div>
);

/** Your own words on the shirt: typed here, saved a moment after you stop typing */
const WordsSubRow: React.FC<{ look: CompanionLook; onChange: (patch: Partial<CompanionLook>) => void }> = ({ look, onChange }) => {
  const [words, setWords] = useState(look.shirtText || '');
  useEffect(() => setWords(look.shirtText || ''), [look.shirtText]);
  useEffect(() => {
    if (words.trim() === (look.shirtText || '')) return;
    const id = window.setTimeout(() => onChange({ shirtText: words.trim() || undefined }), 450);
    return () => window.clearTimeout(id);
  }, [words]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="st-char-sub">
      <div className="st-char-sub__head">
        <div>
          <strong className="st-char-sub__title">Custom text on shirt</strong>
          <span className="st-char-sub__hint">Up to 16 letters on the front or back.</span>
        </div>
      </div>
      <div className="st-words">
        <input
          className="st-words__input"
          value={words}
          maxLength={16}
          placeholder="Your name or word…"
          onChange={(e) => setWords(e.target.value)}
          aria-label="Words on the shirt"
        />
        <div className="st-char-seg st-char-seg--compact" role="radiogroup" aria-label="Text placement">
          {(['front', 'back'] as const).map((at) => (
            <button
              key={at}
              type="button"
              role="radio"
              aria-checked={(look.shirtTextAt || 'front') === at}
              className="st-char-seg__btn"
              onClick={() => onChange({ shirtTextAt: at })}
            >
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
  const bodyAccent = `#${companionAccent(new Color(look.color)).getHexString()}`;
  const activeFootwear = look.footwear && look.footwear !== 'none' ? look.footwear : null;
  const defaultFootwearHex = activeFootwear ? FOOTWEAR_DEFAULT_COLORS[activeFootwear] || '#7551a5' : '#7551a5';

  return (
    <div className="st-dress">
      <div className="st-dress__tabs" role="tablist" aria-label="What to change">
        {groups.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={group === g.id} onClick={() => pickGroup(g.id)}>
            {g.icon}
            <span>{g.label}</span>
          </button>
        ))}
      </div>

      {group === 'characters' && (
        <div className="st-dress__cards">
          {onMake && (
            <div className="st-char-card st-char-create-banner">
              <div className="st-char-create-banner__icon" aria-hidden>
                <Wand2 size={20} strokeWidth={1.9} />
              </div>
              <div className="st-char-create-banner__copy">
                <strong>Create your own character or outfit</strong>
                <span>Describe any creature, jersey or cap — Hollo builds it in live 3D and saves it to your library.</span>
              </div>
              <div className="st-char-create-banner__actions">
                <button type="button" className="st-dress__make st-dress__make--primary" onClick={() => onMake('character')}>
                  <Plus size={15} strokeWidth={2.1} /> Create character
                </button>
                <button type="button" className="st-dress__make" onClick={() => onMake('wear')}>
                  <Shirt size={14} strokeWidth={1.9} /> Design outfit
                </button>
              </div>
            </div>
          )}

          <div className="st-char-card">
            <div className="st-char-card__head">
              <div>
                <h3>Comes with Hollo</h3>
                <p>Switch characters anytime — your current clothes and shoes stay on.</p>
              </div>
            </div>
            <div className="st-presets" role="radiogroup" aria-label="Ready-made characters">
              {Object.entries(COMPANION_PRESETS).map(([name, p]) => {
                const active = preset === name;
                return (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-pressed={active}
                    style={{ '--char-c': p.color } as React.CSSProperties}
                    onClick={() =>
                      onChange({
                        preset: name,
                        ...p,
                        footwear: look.footwear,
                        footwearColor: look.footwearColor,
                        gloves: look.gloves,
                        glovesColor: look.glovesColor,
                        lantern: look.lantern,
                        shirt: look.shirt,
                        shirtColor: look.shirtColor,
                        shirtText: look.shirtText,
                        shirtTextAt: look.shirtTextAt,
                      })
                    }
                    className="st-preset"
                  >
                    {active && (
                      <span className="st-preset__badge" aria-hidden>
                        <Check size={11} strokeWidth={3} />
                      </span>
                    )}
                    <span className="st-preset__art">
                      {portraits[name] ? <img src={portraits[name]} alt="" loading="lazy" /> : <Likeness color={p.color} ears={p.ears} />}
                    </span>
                    <span className="st-preset__meta">
                      <strong>{name}</strong>
                      {PRESET_VIBE[name] && <small>{PRESET_VIBE[name]}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {characters.length > 0 && (
            <div className="st-char-card">
              <div className="st-char-card__head">
                <div>
                  <h3>Your characters</h3>
                  <p>Saved in your personal Hollo library.</p>
                </div>
                {onMake && (
                  <button type="button" className="st-dress__make" onClick={() => onMake('character')}>
                    <Plus size={14} strokeWidth={2} /> New
                  </button>
                )}
              </div>
              <div className="st-presets">
                {characters.map((c) => {
                  const active = wearing(c);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      style={{ '--char-c': c.look.color || '#f8886c' } as React.CSSProperties}
                      onClick={() => onChange({ ...(c.look as unknown as CompanionLook), preset: undefined })}
                      className="st-preset"
                      title={c.personality}
                    >
                      {active && (
                        <span className="st-preset__badge" aria-hidden>
                          <Check size={11} strokeWidth={3} />
                        </span>
                      )}
                      <span className="st-preset__art">
                        {yoursPortraits[c.id] ? <img src={yoursPortraits[c.id]} alt="" /> : <Likeness color={c.look.color} ears={c.look.ears || 'none'} />}
                      </span>
                      <span className="st-preset__meta">
                        <strong>{c.name}</strong>
                        {c.personality && <small>{c.personality}</small>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {(group === 'body' || group === 'face' || group === 'accessories') && (
        <div className="st-dress__cards">
          {PARTS[group].map((g) => (
            <div key={g.key} className="st-char-card">
              <div className="st-char-card__head">
                <div>
                  <h3>{g.label}</h3>
                  <p>{g.hint}</p>
                </div>
                {g.key === 'head' && onMake && (
                  <button type="button" className="st-dress__make" onClick={() => onMake('wear')}>
                    <Plus size={14} strokeWidth={2} /> Custom cap
                  </button>
                )}
              </div>

              {g.key === 'material' ? (
                <div className="st-char-materials" role="radiogroup" aria-label="Surface finish">
                  {COMPANION_OPTIONS.material.map(([id, label]) => {
                    const meta = MATERIAL_META[id];
                    const active = (look.material || 'plush') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className="st-char-mat"
                        onClick={() => set({ material: id })}
                      >
                        <span className={`st-char-mat__orb st-char-mat__orb--${id}`} style={{ '--c': look.color } as React.CSSProperties} aria-hidden />
                        <span className="st-char-mat__copy">
                          <strong>{meta?.title || label}</strong>
                          <span>{meta?.subtitle || ''}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Pills
                  options={g.key === 'head' ? [...COMPANION_OPTIONS.head, ...yourCaps.map((w) => [`w:${w.id}`, w.name] as const)] : COMPANION_OPTIONS[g.key]}
                  value={look[g.key] ?? (g.key === 'lantern' ? 'classic' : undefined)}
                  onPick={(v) => {
                    if (g.key === 'lantern') onPreviewNight?.();
                    // a colour belongs to the piece it was picked for: another hat comes in its own
                    const patch = { [g.key]: v } as Partial<CompanionLook>;
                    if (g.key === 'markings') patch.markShade = undefined;
                    if (g.key === 'head' && v !== look.head) patch.headColor = undefined;
                    if (g.key === 'neck' && v !== look.neck) patch.neckColor = undefined;
                    set(patch);
                  }}
                  swatch={g.swatch ? (id) => (g.key === 'iris' ? IRIS_SWATCH[id] : id) : undefined}
                />
              )}

              {g.key === 'material' && look.material === 'sewn' && (
                <div className="st-char-sub">
                  <div className="st-char-sub__head">
                    <div>
                      <strong className="st-char-sub__title">Stitching</strong>
                      <span className="st-char-sub__hint">Quiet blends into the cloth, Soft shows a little, Bold white stands out.</span>
                    </div>
                  </div>
                  <div className="st-char-seg st-char-seg--compact" role="radiogroup" aria-label="Stitching">
                    {STITCHES.map(([id, label]) => (
                      <button key={id} type="button" role="radio" aria-checked={(look.stitch || 'soft') === id} className="st-char-seg__btn" onClick={() => set({ stitch: id })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {g.key === 'markings' && /^(spots|stripes)/.test(look.markings || '') && (
                <div className="st-char-sub">
                  <div className="st-char-sub__head">
                    <div>
                      <strong className="st-char-sub__title">Markings shade</strong>
                      <span className="st-char-sub__hint">Slide from dark ash to soft cream.</span>
                    </div>
                  </div>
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
              )}

              {g.key === 'face' && (look.face === 'glasses' || look.face === 'shades') && (
                <div className="st-char-sub">
                  <div className="st-char-sub__head">
                    <div>
                      <strong className="st-char-sub__title">Frame shape</strong>
                      <span className="st-char-sub__hint">Applies to glasses and sunglasses.</span>
                    </div>
                  </div>
                  <Pills options={FRAME_STYLES} value={look.faceStyle || 'round'} onPick={(v) => set({ faceStyle: v })} />
                </div>
              )}

              {g.key === 'face' && (look.face === 'glasses' || look.face === 'shades' || look.face === 'monocle') && (
                <ColorSubRow
                  label="Frame colour"
                  hint="Pick a finish or any custom shade."
                  colors={FRAME_COLORS}
                  value={look.faceColor || (look.face === 'monocle' || look.faceStyle === 'aviator' ? '#d7a948' : look.face === 'shades' ? '#1e1a24' : '#6e4329')}
                  canReset={Boolean(look.faceColor)}
                  onReset={() => set({ faceColor: undefined })}
                  onPick={(hex) => set({ faceColor: hex })}
                />
              )}

              {g.key === 'face' && look.face === 'dive-mask' && (
                <ColorSubRow
                  label="Mask colour"
                  hint="The rubber frame around the lens."
                  value={look.faceColor || '#59b7ad'}
                  canReset={Boolean(look.faceColor)}
                  onReset={() => set({ faceColor: undefined })}
                  onPick={(faceColor) => set({ faceColor })}
                />
              )}

              {g.key === 'neck' && look.neck === 'cape' && (
                <ColorSubRow
                  label="Cape colour"
                  hint="The fabric and matching trim."
                  value={look.capeColor || bodyAccent}
                  canReset={Boolean(look.capeColor)}
                  onReset={() => set({ capeColor: undefined })}
                  onPick={(capeColor) => set({ capeColor })}
                />
              )}

              {g.key === 'neck' && look.neck in NECK_DEFAULT_COLORS && (
                <ColorSubRow
                  label="Its colour"
                  hint="Pick any colour you like."
                  value={look.neckColor || NECK_DEFAULT_COLORS[look.neck] || bodyAccent}
                  canReset={Boolean(look.neckColor)}
                  onReset={() => set({ neckColor: undefined })}
                  onPick={(neckColor) => set({ neckColor })}
                />
              )}

              {g.key === 'head' && look.head in HEAD_DEFAULT_COLORS && (
                <ColorSubRow
                  label="Its colour"
                  hint="Pick any colour you like."
                  value={look.headColor || HEAD_DEFAULT_COLORS[look.head] || bodyAccent}
                  canReset={Boolean(look.headColor)}
                  onReset={() => set({ headColor: undefined })}
                  onPick={(headColor) => set({ headColor })}
                />
              )}

              {g.key === 'head' && worn.cap && (
                <>
                  <div className="st-char-sub">
                    <div className="st-char-sub__head">
                      <div>
                        <strong className="st-char-sub__title">Cap size</strong>
                        <span className="st-char-sub__hint">Small perches between the ears; big covers the crown.</span>
                      </div>
                    </div>
                    <div className="st-char-seg st-char-seg--compact" role="radiogroup" aria-label="Cap size">
                      {(['small', 'big'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          role="radio"
                          aria-checked={(look.capFit || (worn.cap?.fit === 'full' ? 'big' : 'small')) === f}
                          className="st-char-seg__btn"
                          onClick={() => set({ capFit: f })}
                        >
                          {f === 'small' ? 'Small' : 'Big'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <ColorSubRow
                    label="Cap colour"
                    hint={`${worn.cap.name}: pick any colour you like.`}
                    value={look.headColor || worn.cap.color}
                    canReset={Boolean(look.headColor)}
                    onReset={() => set({ headColor: undefined })}
                    onPick={(hex) => set({ headColor: hex })}
                  />
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {group === 'clothes' && (
        <div className="st-dress__cards">
          <div className="st-char-card">
            <div className="st-char-card__head">
              <div>
                <h3>Shirt & outerwear</h3>
                <p>Built-in wardrobe or custom pieces you designed.</p>
              </div>
              {onMake && (
                <button type="button" className="st-dress__make" onClick={() => onMake('wear')}>
                  <Plus size={14} strokeWidth={2} /> Custom shirt
                </button>
              )}
            </div>
            <Pills
              options={[
                ['none', 'Nothing'],
                ...BUILTIN_WEAR.filter((w) => w.slot === 'shirt').map((w) => [w.id, w.name] as const),
                ...yourShirts.map((w) => [`w:${w.id}`, w.name] as const),
              ]}
              value={look.shirt || 'none'}
              onPick={(v) => set({ shirt: v, shirtColor: undefined })}
            />
            {worn.shirt && (
              <>
                <ColorSubRow
                  label="Shirt colour"
                  hint="The print automatically adapts to stay readable."
                  value={look.shirtColor || worn.shirt.color}
                  canReset={Boolean(look.shirtColor)}
                  onReset={() => set({ shirtColor: undefined })}
                  onPick={(hex) => set({ shirtColor: hex })}
                />
                <WordsSubRow look={look} onChange={set} />
              </>
            )}
          </div>

          <div className="st-char-card">
            <div className="st-char-card__head">
              <div>
                <h3>Footwear</h3>
                <p>Slippers, boots, sneakers and sandals.</p>
              </div>
            </div>
            <Pills
              options={COMPANION_OPTIONS.footwear}
              value={look.footwear || 'none'}
              onPick={(v) => set({ footwear: v, footwearColor: v === look.footwear ? look.footwearColor : undefined })}
            />
            {activeFootwear && (
              <ColorSubRow
                label="Footwear colour"
                hint="Pick a colour for the upper or straps."
                colors={FOOTWEAR_COLORS}
                value={look.footwearColor || defaultFootwearHex}
                canReset={Boolean(look.footwearColor)}
                onReset={() => set({ footwearColor: undefined })}
                onPick={(hex) => set({ footwearColor: hex })}
              />
            )}
          </div>

          <div className="st-char-card">
            <div className="st-char-card__head">
              <div>
                <h3>Gloves</h3>
                <p>Mittens, paws and gloves with something on the back of the hand.</p>
              </div>
            </div>
            <Pills
              options={COMPANION_OPTIONS.gloves}
              value={look.gloves || 'none'}
              onPick={(v) => set({ gloves: v, glovesColor: v === look.gloves ? look.glovesColor : undefined })}
            />
            {look.gloves && look.gloves !== 'none' && (
              <ColorSubRow
                label="Glove colour"
                hint="Pick a colour for the cloth."
                colors={FOOTWEAR_COLORS}
                value={look.glovesColor || GLOVES_DEFAULT_COLORS[look.gloves] || '#3f86c9'}
                canReset={Boolean(look.glovesColor)}
                onReset={() => set({ glovesColor: undefined })}
                onPick={(hex) => set({ glovesColor: hex })}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

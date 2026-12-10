/**
 * Settings → Character: the companion, dressed in clear groups, with a live stage that stays in view
 * while you scroll. "Make your own" opens the maker: describe a character or something to wear and an
 * AI model picks the parts or draws the print, then you tweak it and save it to your Hollo folder.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FolderOpen, ImagePlus, LocateFixed, RotateCcw, RotateCw, Sparkles, Trash2, Wand2, ZoomIn, ZoomOut } from 'lucide-react';
import type { CompanionLook, HolloAppState, OrbStatus, PrintLayer, UserCharacter, WardrobeItem } from '../../types/hollo';
import { Character } from '../Character';
import { CompanionPicker, Pills, type PickerGroup } from './CompanionPicker';
import { CLOTH_COLORS, COMPANION_OPTIONS, normalizeCompanion } from '../avatar/companion/looks';
import { reloadCharacterLibrary, useCharacterLibrary } from '../avatar/companion/library';
import { MARK_PATHS, setUserWear } from '../avatar/companion/wardrobe';
import { normalizeAppearance } from '../../utils/themeColors';
import { holidayOutfitModeOf } from '../avatar/companion/holidayScenes';
import { assistantNameOf } from '../../utils/assistantName';

const STATES: Array<{ id: OrbStatus; label: string }> = [
  { id: 'idle', label: 'Idle' },
  { id: 'listening', label: 'Listening' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'working', label: 'Working' },
  { id: 'speaking', label: 'Speaking' },
  { id: 'sleeping', label: 'Sleeping' },
];

type PreviewLight = 'day' | 'night';
type StageFocus = 'full' | 'face' | 'feet';

interface StageProps {
  look: CompanionLook;
  caption?: React.ReactNode;
  light?: PreviewLight;
}

/** The live figure, kept in view while the parts below scroll */
const Stage: React.FC<StageProps> = ({ look, caption, light }) => {
  const [status, setStatus] = useState<OrbStatus>('idle');
  const [focus, setFocus] = useState<StageFocus>('full');
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (status !== 'listening' && status !== 'speaking') {
      setLevel(0);
      return;
    }
    let t = 0;
    const id = window.setInterval(() => {
      t += 0.08;
      const v = Math.max(0, Math.sin(t * 5.3) * 0.5 + Math.sin(t * 2.1 + 1) * 0.35 + Math.sin(t * 11.7) * 0.15);
      setLevel(Math.min(1, v * (status === 'speaking' ? 1 : 0.75)));
    }, 80);
    return () => window.clearInterval(id);
  }, [status]);
  const box = useRef<HTMLDivElement | null>(null);
  // turn and zoom the figure (stage.ts listens on [data-orbit]); dragging and the wheel do the same
  const view = (detail: { turn?: number; zoom?: number; reset?: boolean; focus?: StageFocus }) =>
    box.current?.dispatchEvent(new CustomEvent('hollo-view', { detail }));
  const pickFocus = (next: StageFocus) => {
    setFocus(next);
    view({ focus: next });
  };
  return (
    <div className="st-charstage" data-orbit data-preview-light={light ?? (status === 'sleeping' ? 'night' : undefined)} ref={box}>
      <div className="st-charstage__backdrop" aria-hidden />
      <Character status={status} audioLevel={level} companion={look} className="st-charstage__avatar" />
      {caption && <div className="st-charstage__caption">{caption}</div>}
      <div className="st-charstage__focus st-char-seg st-char-seg--glass" role="radiogroup" aria-label="Camera framing">
        {([['full', 'Full'], ['face', 'Face'], ['feet', 'Shoes']] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={focus === id} className="st-char-seg__btn" onClick={() => pickFocus(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="st-charstage__view" role="group" aria-label="Turn and zoom">
        <button type="button" title="Turn left" aria-label="Turn left" onClick={() => view({ turn: -Math.PI / 4 })}><RotateCcw strokeWidth={1.8} /></button>
        <button type="button" title="Turn right" aria-label="Turn right" onClick={() => view({ turn: Math.PI / 4 })}><RotateCw strokeWidth={1.8} /></button>
        <button type="button" title="Closer" aria-label="Zoom in" onClick={() => view({ zoom: 1.35 })}><ZoomIn strokeWidth={1.8} /></button>
        <button type="button" title="Further" aria-label="Zoom out" onClick={() => view({ zoom: 1 / 1.35 })}><ZoomOut strokeWidth={1.8} /></button>
        <button type="button" title="Reset view" aria-label="Front view" onClick={() => { setFocus('full'); view({ reset: true }); }}><LocateFixed strokeWidth={1.8} /></button>
      </div>
      <div className="st-charstage__states st-char-seg st-char-seg--glass" role="radiogroup" aria-label="Preview a state">
        {STATES.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={status === p.id} className="st-char-seg__btn" onClick={() => setStatus(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
};

const PARTS_CATALOG = () => ({
  shape: COMPANION_OPTIONS.shape.map(([id]) => id),
  ears: COMPANION_OPTIONS.ears.map(([id]) => id),
  material: COMPANION_OPTIONS.material.map(([id]) => id),
  markings: COMPANION_OPTIONS.markings.map(([id]) => id),
  iris: COMPANION_OPTIONS.iris.map(([id]) => id),
  head: COMPANION_OPTIONS.head.map(([id]) => id),
  face: COMPANION_OPTIONS.face.map(([id]) => id),
  neck: COMPANION_OPTIONS.neck.map(([id]) => id),
  shirt: COMPANION_OPTIONS.shirt.map(([id]) => id),
  footwear: COMPANION_OPTIONS.footwear.map(([id]) => id),
  lantern: COMPANION_OPTIONS.lantern.map(([id]) => id),
  colors: COMPANION_OPTIONS.color.map(([id]) => id),
});

const pick = <T,>(xs: ReadonlyArray<T>): T => xs[Math.floor(Math.random() * xs.length)];
const NAMES = ['Juniper', 'Biscuit', 'Comet', 'Pip', 'Mochi', 'Fig', 'Clover', 'Bean', 'Sprout', 'Maple', 'Pebble', 'Nova'];

/** A random character from the parts, no model needed */
function surprise(): { name: string; look: CompanionLook } {
  const one = (k: keyof typeof COMPANION_OPTIONS) => pick(COMPANION_OPTIONS[k])[0];
  const maybe = (k: keyof typeof COMPANION_OPTIONS) => (Math.random() < 0.45 ? one(k) : 'none');
  return {
    name: pick(NAMES),
    look: normalizeCompanion({ shape: one('shape'), color: one('color'), ears: one('ears'), material: Math.random() < 0.7 ? 'plush' : one('material'), markings: one('markings'), iris: one('iris'), head: maybe('head'), face: Math.random() < 0.25 ? one('face') : 'none', neck: maybe('neck'), shirt: maybe('shirt'), footwear: maybe('footwear'), lantern: one('lantern') }),
  };
}

const CHARACTER_IDEAS = ['A sleepy teal fox with a warm scarf', 'A tiny space explorer with a visor and a cape', 'A cosy bear who loves basketball'];
const WEAR_IDEAS = ['A sky-blue tee with a rocket', 'A green basketball jersey, number 7, "TURTLES"', 'A red cap with a gold star'];

const DRAFT_ID = 'maker-draft';

const blankWear = (style: WardrobeItem['style']): WardrobeItem =>
  style === 'baseball'
    ? { id: '', name: 'My cap', slot: 'head', style, color: '#34507d', print: [{ type: 'logo', value: 'mark:star', size: 0.18 }] }
    : style === 'jersey'
      ? { id: '', name: 'My jersey', slot: 'shirt', style, color: '#1f6b4f', trim: '#f7f1e8', print: [{ type: 'text', value: 'TEAM', y: 0.04, size: 0.08, font: 'block', arc: 0.35 }, { type: 'number', value: '7', y: -0.14, size: 0.22, font: 'block' }], back: [{ type: 'number', value: '7', size: 0.32, font: 'block' }] }
      : { id: '', name: 'My tee', slot: 'shirt', style, color: '#f7f1e8', print: [{ type: 'logo', value: 'mark:heart', y: 0.04, size: 0.22, color: '#ec5a32' }] };

/** A picture as a small PNG data URL, for a logo of your own */
function pictureToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const max = 256;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('That picture could not be read.'));
    img.src = URL.createObjectURL(file);
  });
}

const LAYER_LABEL: Record<PrintLayer['type'], string> = { logo: 'Symbol', text: 'Words', number: 'Number', stripe: 'Stripe' };

/** Edit what is printed: each symbol, word or number, its colour, size and place */
const PrintEditor: React.FC<{ layers: PrintLayer[]; onChange: (l: PrintLayer[]) => void; cap?: boolean }> = ({ layers, onChange, cap }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const setAt = (i: number, patch: Partial<PrintLayer>) => onChange(layers.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const add = (layer: PrintLayer) => onChange([...layers, layer].slice(0, 8));
  return (
    <div className="st-print">
      {layers.map((l, i) => (
        <div key={i} className="st-print__layer">
          <span className="st-print__kind">{LAYER_LABEL[l.type]}</span>
          {l.type === 'logo' ? (
            <div className="st-print__marks">
              {Object.keys(MARK_PATHS)
                .concat('hollo')
                .map((m) => (
                  <button key={m} type="button" aria-pressed={l.value === `mark:${m}`} onClick={() => setAt(i, { value: `mark:${m}` })} title={m}>
                    <svg viewBox="0 0 48 48" aria-hidden>
                      {m === 'hollo' ? <path d="M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8" stroke="currentColor" strokeWidth="4" fill="none" strokeLinecap="round" /> : <path d={MARK_PATHS[m]} fill="currentColor" />}
                    </svg>
                  </button>
                ))}
              <input
                className="st-print__emoji"
                aria-label="Or an emoji"
                placeholder="😀"
                value={l.value.startsWith('emoji:') ? l.value.slice(6) : ''}
                onChange={(e) => e.target.value.trim() && setAt(i, { value: `emoji:${[...e.target.value.trim()].slice(-2).join('')}` })}
              />
              {l.value.startsWith('image:') && <img className="st-print__pic" src={l.value.slice(6)} alt="" />}
            </div>
          ) : l.type === 'stripe' ? (
            <div className="st-print__stripes">
              {l.value.split(',').map((c, k, all) => (
                <input key={k} type="color" aria-label={`Band ${k + 1}`} value={c} onChange={(e) => setAt(i, { value: all.map((x, j) => (j === k ? e.target.value : x)).join(',') })} />
              ))}
            </div>
          ) : (
            <input className="st-print__text" value={l.value} maxLength={l.type === 'number' ? 3 : 24} onChange={(e) => setAt(i, { value: e.target.value })} aria-label={LAYER_LABEL[l.type]} />
          )}
          <div className="st-print__tools">
            {l.type !== 'stripe' && <input type="color" aria-label="Colour" value={l.color || '#fff8ee'} onChange={(e) => setAt(i, { color: e.target.value })} />}
            <button type="button" aria-label="Smaller" onClick={() => setAt(i, { size: Math.max(0.04, (l.size ?? 0.15) * 0.85) })}>−</button>
            <button type="button" aria-label="Bigger" onClick={() => setAt(i, { size: Math.min(0.5, (l.size ?? 0.15) * 1.18) })}>+</button>
            <button type="button" aria-label="Up" onClick={() => setAt(i, { y: Math.min(0.5, (l.y ?? 0) + 0.03) })}>↑</button>
            <button type="button" aria-label="Down" onClick={() => setAt(i, { y: Math.max(-0.5, (l.y ?? 0) - 0.03) })}>↓</button>
            <button type="button" aria-label="Remove" onClick={() => onChange(layers.filter((_, j) => j !== i))}>
              <Trash2 strokeWidth={1.7} />
            </button>
          </div>
        </div>
      ))}
      <div className="st-print__add">
        <button type="button" className="st-pill" onClick={() => add({ type: 'logo', value: 'mark:star', size: cap ? 0.16 : 0.2 })}>+ Symbol</button>
        <button type="button" className="st-pill" onClick={() => add({ type: 'text', value: 'HELLO', size: cap ? 0.07 : 0.08, font: 'rounded' })}>+ Words</button>
        {!cap && <button type="button" className="st-pill" onClick={() => add({ type: 'number', value: '8', size: 0.22, font: 'block', y: -0.12 })}>+ Number</button>}
        {!cap && <button type="button" className="st-pill" onClick={() => onChange([{ type: 'stripe' as const, value: '#e03a3e,#ffffff', size: 0.05 }, ...layers].slice(0, 8))}>+ Stripe</button>}
        <button type="button" className="st-pill" onClick={() => fileRef.current?.click()}>
          <ImagePlus strokeWidth={1.7} /> Your picture
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setError('');
              add({ type: 'logo', value: `image:${await pictureToDataUrl(f)}`, size: cap ? 0.18 : 0.24 });
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      </div>
      {error && <p className="st-maker__error">{error}</p>}
    </div>
  );
};

const ModelHint: React.FC<{ state: HolloAppState }> = ({ state }) => (
  <p className="st-maker__hint">
    <Sparkles strokeWidth={1.7} />
    {state.modelRoutingMode === 'local_only'
      ? 'Hollo is set to local models only. They can pick parts, but for good logos and new designs switch on a cloud model (Claude, ChatGPT or Gemini) in AI models.'
      : 'Uses your AI models. Picking parts works with any model; for new logos and designs Claude, ChatGPT or Gemini do best.'}
  </p>
);

/** Make a character or something to wear */
const Maker: React.FC<{
  state: HolloAppState;
  kind: 'character' | 'wear';
  base: CompanionLook;
  onKind: (k: 'character' | 'wear') => void;
  onPreview: (look: CompanionLook) => void;
  onPreviewNight: () => void;
  onDone: (look?: CompanionLook) => void;
}> = ({ state, kind, base, onKind, onPreview, onPreviewNight, onDone }) => {
  const assistant = assistantNameOf(state);
  const { characters, wardrobe } = useCharacterLibrary();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  // character draft
  const [name, setName] = useState('');
  const [personality, setPersonality] = useState('');
  const [look, setLook] = useState<CompanionLook>(base);
  const [group, setGroup] = useState<PickerGroup>('body');
  const [editingId, setEditingId] = useState<string | undefined>();
  // wear draft
  const [wear, setWear] = useState<WardrobeItem>(() => blankWear('tee'));

  // show the draft on the stage: a draft item is lent to the figure under a temporary id
  useEffect(() => {
    if (kind === 'character') {
      setUserWear(wardrobe);
      onPreview(look);
      return;
    }
    setUserWear([...wardrobe, { ...wear, id: DRAFT_ID }]);
    onPreview(normalizeCompanion(wear.style === 'baseball' ? { ...base, head: `w:${DRAFT_ID}`, headColor: undefined } : { ...base, shirt: `w:${DRAFT_ID}`, shirtColor: undefined }));
  }, [kind, JSON.stringify(look), JSON.stringify(wear), wardrobe.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setUserWear(wardrobe), []); // eslint-disable-line react-hooks/exhaustive-deps

  const design = async () => {
    const bridge = window.hollo;
    if (!bridge?.designCharacter || busy) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const r = await bridge.designCharacter(kind, text, PARTS_CATALOG());
      if (!r.ok || !r.result) {
        setError(r.error || 'That didn’t work. Try again.');
        return;
      }
      if (kind === 'character') {
        const c = r.result as UserCharacter;
        setName(c.name);
        setPersonality(c.personality || '');
        setLook(normalizeCompanion(c.look as Partial<CompanionLook>));
      } else {
        setWear(r.result as WardrobeItem);
      }
    } finally {
      setBusy(false);
    }
  };

  const save = async (use: boolean) => {
    const bridge = window.hollo;
    setError('');
    if (kind === 'character') {
      const clean = Object.fromEntries(Object.entries(look).filter(([k, v]) => k !== 'preset' && typeof v === 'string' && v)) as Record<string, string>;
      const r = await bridge?.saveCharacter?.({ id: editingId || '', name: name.trim() || 'My character', personality: personality.trim() || undefined, look: clean });
      if (!r?.ok) return setError(r?.error || 'Couldn’t save it.');
      setEditingId(r.character?.id);
      await reloadCharacterLibrary();
      setSaved(`${r.character?.name} is saved.`);
      if (use) onDone(look);
    } else {
      const r = await bridge?.saveWear?.({ ...wear, id: wear.id || '' });
      if (!r?.ok || !r.item) return setError(r?.error || 'Couldn’t save it.');
      setWear(r.item);
      await reloadCharacterLibrary();
      setSaved(`${r.item.name} is in your wardrobe.`);
      if (use) onDone(normalizeCompanion(r.item.style === 'baseball' ? { ...base, head: `w:${r.item.id}` } : { ...base, shirt: `w:${r.item.id}` }));
    }
  };

  const remove = async () => {
    const id = kind === 'character' ? editingId : wear.id;
    if (!id) return;
    await window.hollo?.deleteCharacterItem?.(kind, id);
    await reloadCharacterLibrary();
    setSaved('Deleted.');
    if (kind === 'character') setEditingId(undefined);
    else setWear(blankWear(wear.style));
  };

  const ideas = kind === 'character' ? CHARACTER_IDEAS : WEAR_IDEAS;
  const editable = kind === 'character' ? characters : wardrobe;

  return (
    <div className="st-maker">
      <div className="st-seg st-maker__kind" role="radiogroup" aria-label="What to make">
        <button type="button" role="radio" aria-checked={kind === 'character'} onClick={() => onKind('character')}>
          A character
        </button>
        <button type="button" role="radio" aria-checked={kind === 'wear'} onClick={() => onKind('wear')}>
          Something to wear
        </button>
      </div>

      <section className="st-panel">
        <div className="st-head">
          <h2>{kind === 'character' ? 'Describe your character' : 'Describe what to wear'}</h2>
        </div>
        <textarea className="st-maker__ask" rows={2} value={text} placeholder={pick(ideas)} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && design()} />
        <div className="st-maker__ideas">
          {ideas.map((i) => (
            <button key={i} type="button" className="st-pill" onClick={() => setText(i)}>
              {i}
            </button>
          ))}
        </div>
        <div className="st-maker__actions">
          <button type="button" className="st-btn st-btn--primary" disabled={busy || text.trim().length < 3} onClick={design}>
            <Wand2 strokeWidth={1.8} /> {busy ? 'Making it…' : 'Make it'}
          </button>
          {kind === 'character' ? (
            <button type="button" className="st-btn" onClick={() => { const s = surprise(); setName(s.name); setLook(s.look); }}>
              Surprise me
            </button>
          ) : (
            (['tee', 'jersey', 'baseball'] as const).map((st) => (
              <button key={st} type="button" className="st-btn" onClick={() => setWear(blankWear(st))}>
                {st === 'tee' ? 'Start from a tee' : st === 'jersey' ? 'A jersey' : 'A cap'}
              </button>
            ))
          )}
        </div>
        <ModelHint state={state} />
        {error && <p className="st-maker__error">{error}</p>}
      </section>

      <section className="st-panel">
        <div className="st-head">
          <h2>{kind === 'character' ? 'Make it yours' : 'Colours and print'}</h2>
        </div>
        {kind === 'character' ? (
          <>
            <div className="st-maker__fields">
              <label>
                <span>Name</span>
                <input value={name} maxLength={40} placeholder="Juniper" onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                <span>Who they are</span>
                <input value={personality} maxLength={200} placeholder="Calm and a little dreamy" onChange={(e) => setPersonality(e.target.value)} />
              </label>
            </div>
            <CompanionPicker look={look} onChange={setLook} partsOnly group={group} onGroup={setGroup} onPreviewNight={onPreviewNight} />
          </>
        ) : (
          <div className="st-list">
            <div className="st-maker__fields">
              <label>
                <span>Name</span>
                <input value={wear.name} maxLength={40} onChange={(e) => setWear({ ...wear, name: e.target.value })} />
              </label>
            </div>
            <div className="st-row st-row--wide">
              <div className="st-row__copy">
                <strong>Kind</strong>
                <span>A tee has sleeves; a jersey has a V collar; a cap sits on the head.</span>
              </div>
              <div className="st-row__end">
                <div className="st-pills">
                  {(['tee', 'jersey', 'baseball'] as const).map((st) => (
                    <button key={st} type="button" className="st-pill" aria-pressed={wear.style === st} onClick={() => setWear({ ...wear, style: st, slot: st === 'baseball' ? 'head' : 'shirt' })}>
                      {st === 'tee' ? 'Tee' : st === 'jersey' ? 'Jersey' : 'Cap'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {wear.style === 'baseball' && (
              <div className="st-row st-row--wide">
                <div className="st-row__copy">
                  <strong>Size</strong>
                  <span>Small sits on top, between the ears; big covers the top of the head.</span>
                </div>
                <div className="st-row__end">
                  <div className="st-pills">
                    {(['small', 'full'] as const).map((f) => (
                      <button key={f} type="button" className="st-pill" aria-pressed={(wear.fit || 'small') === f} onClick={() => setWear({ ...wear, fit: f === 'full' ? 'full' : undefined })}>
                        {f === 'small' ? 'Small' : 'Big'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {(['color', 'trim'] as const).map((k) => (
              <div key={k} className="st-row st-row--wide">
                <div className="st-row__copy">
                  <strong>{k === 'color' ? 'Colour' : 'Trim'}</strong>
                  <span>{k === 'color' ? 'The cloth.' : 'Collar and piping.'}</span>
                </div>
                <div className="st-row__end">
                  <div className="st-pills">
                    {CLOTH_COLORS.map(([hex, label]) => (
                      <button key={hex} type="button" title={label} aria-label={label} aria-pressed={(wear[k] || '').toLowerCase() === hex} onClick={() => setWear({ ...wear, [k]: hex })} className="st-dot" style={{ background: hex }} />
                    ))}
                    <label className="st-dot st-dot--any" title="Any colour">
                      <input type="color" value={wear[k] || '#ffffff'} onChange={(e) => setWear({ ...wear, [k]: e.target.value })} aria-label="Any colour" />
                    </label>
                  </div>
                </div>
              </div>
            ))}
            <div className="st-row st-row--wide">
              <div className="st-row__copy">
                <strong>On the front</strong>
                <span>Symbols, words and numbers. Use your own picture for a logo of your own.</span>
              </div>
              <div className="st-row__end">
                <PrintEditor layers={wear.print || []} onChange={(print) => setWear({ ...wear, print })} cap={wear.style === 'baseball'} />
              </div>
            </div>
            {wear.style !== 'baseball' && (
              <div className="st-row st-row--wide">
                <div className="st-row__copy">
                  <strong>On the back</strong>
                  <span>A name and a number, say.</span>
                </div>
                <div className="st-row__end">
                  <PrintEditor layers={wear.back || []} onChange={(back) => setWear({ ...wear, back })} />
                </div>
              </div>
            )}
          </div>
        )}
        <div className="st-maker__actions st-maker__actions--save">
          <button type="button" className="st-btn st-btn--primary" onClick={() => save(true)}>
            {kind === 'character' ? `Save and use as ${assistant}` : `Save and put it on ${assistant}`}
          </button>
          <button type="button" className="st-btn" onClick={() => save(false)}>
            Save
          </button>
          {(kind === 'character' ? editingId : wear.id) && (
            <button type="button" className="st-btn st-btn--quiet" onClick={remove}>
              <Trash2 strokeWidth={1.7} /> Delete
            </button>
          )}
        </div>
        {saved && <p className="st-maker__saved">{saved}</p>}
      </section>

      {editable.length > 0 && (
        <section className="st-panel">
          <div className="st-head">
            <h2>{kind === 'character' ? 'Your characters' : 'Your wardrobe'}</h2>
          </div>
          <div className="st-pills">
            {kind === 'character'
              ? characters.map((c) => (
                  <button key={c.id} type="button" className="st-pill" aria-pressed={editingId === c.id} onClick={() => { setEditingId(c.id); setName(c.name); setPersonality(c.personality || ''); setLook(normalizeCompanion(c.look as Partial<CompanionLook>)); }}>
                    {c.name}
                  </button>
                ))
              : wardrobe.map((w) => (
                  <button key={w.id} type="button" className="st-pill" aria-pressed={wear.id === w.id} onClick={() => setWear(w)}>
                    {w.name}
                  </button>
                ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const CharacterSettings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const assistant = assistantNameOf(state);
  const saved = normalizeAppearance(state.appearance).companion || normalizeCompanion(null);
  const [look, setLook] = useState<CompanionLook>(saved);
  const [making, setMaking] = useState<'character' | 'wear' | null>(null);
  const [preview, setPreview] = useState<CompanionLook | null>(null);
  const [light, setLight] = useState<PreviewLight>();
  const outfitMode = holidayOutfitModeOf(state.appearance);
  const { folder } = useCharacterLibrary();
  const lastEdit = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const pendingLook = useRef<CompanionLook | null>(null);
  const savedKey = JSON.stringify(state.appearance?.companion ?? null);
  useEffect(() => {
    if (Date.now() - lastEdit.current > 900) setLook(normalizeAppearance(state.appearance).companion || normalizeCompanion(null));
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const flushLook = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const next = pendingLook.current;
    pendingLook.current = null;
    if (next) void window.hollo?.updateAppearance?.({ companion: next });
  }, []);

  useEffect(() => flushLook, [flushLook]);

  const apply = useCallback((next: CompanionLook) => {
    lastEdit.current = Date.now();
    setLook(next);
    pendingLook.current = next;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flushLook, 120);
  }, [flushLook]);

  return (
    <div className="st-character">
      <div className="st-character__stick">
        <Stage
          look={making && preview ? preview : look}
          light={light}
          caption={
            making ? (
              <button type="button" className="st-character__back" onClick={() => { setMaking(null); setPreview(null); }}>
                <ArrowLeft strokeWidth={1.8} /> Back to {assistant}
              </button>
            ) : (
              <div className="st-char-seg st-char-seg--glass st-charstage__lighting" aria-label="Character preview lighting" role="radiogroup">
                {([['auto', 'Auto'], ['day', 'Day'], ['night', 'Night']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={(light ?? 'auto') === id}
                    className="st-char-seg__btn"
                    onClick={() => setLight(id === 'auto' ? undefined : id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )
          }
        />
      </div>
      {making ? (
        <Maker
          state={state}
          kind={making}
          base={look}
          onKind={setMaking}
          onPreview={setPreview}
          onPreviewNight={() => setLight('night')}
          onDone={(next) => {
            if (next) apply(next);
            setMaking(null);
            setPreview(null);
          }}
        />
      ) : (
        <div className="st-character__body">
          <CompanionPicker look={look} onChange={apply} onMake={setMaking} onPreviewNight={() => setLight('night')} />
          <div className="st-char-card st-character__outfits">
            <div className="st-character__outfits-copy">
              <h3>Holiday outfits</h3>
              <p>Choose when {assistant} changes clothes for a holiday or celebration.</p>
            </div>
            <Pills
              segmented
              options={[['off', 'Off'], ['ask', 'Ask first'], ['full', 'Automatic']]}
              value={outfitMode}
              onPick={(id) => {
                if (id === 'off' || id === 'ask' || id === 'full') void window.hollo?.updateAppearance({ companionHolidayOutfits: id });
              }}
            />
          </div>
          {folder && window.hollo?.openCharactersFolder && (
            <button type="button" className="st-character__folder" onClick={() => void window.hollo?.openCharactersFolder?.()}>
              <FolderOpen strokeWidth={1.7} /> Saved characters & wardrobe in {folder}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

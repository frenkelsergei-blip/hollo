/**
 * Small building blocks for the system settings tabs (Brain & learning, AI Models, Routing, Messages,
 * Phone, This computer) in the Studio language: paper panels with serif titles, ruled rows with a label,
 * a hint and a control on the right, and soft status chips. Styles live in `styles/studio/settings2.css`.
 */
import React from 'react';
import type { Tone } from '../ui';

export type ChipTone = 'sage' | 'sand' | 'rose' | 'lilac' | 'plain';

/** Map the app's status tones onto Studio chip colours: sage = fine, sand = needs attention. */
export const toneChip = (t: Tone): ChipTone => (t === 'ok' ? 'sage' : t === 'warn' ? 'sand' : t === 'error' || t === 'info' ? 'rose' : 'plain');

export const Panel: React.FC<{
  title?: React.ReactNode;
  aside?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  id?: string;
}> = ({ title, aside, description, children, className, id }) => (
  <section id={id} className={`s2-panel ${className || ''}`}>
    {(title || aside) && (
      <div className="s2-head">
        {title && <h2 className="s2-title">{title}</h2>}
        {aside && <div className="s2-head-aside">{aside}</div>}
      </div>
    )}
    {description && <p className="s2-desc">{description}</p>}
    {children}
  </section>
);

export const Rows: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={`s2-list ${className || ''}`}>{children}</div>
);

export const Glyph: React.FC<{ tone?: ChipTone; children: React.ReactNode; small?: boolean }> = ({ tone = 'plain', children, small }) => (
  <span className={`s2-glyph s2-tone-${tone} ${small ? 's2-glyph--sm' : ''}`} aria-hidden="true">
    {children}
  </span>
);

/** Label + hint on the left, control(s) on the right; `below` renders full-width under the row. */
export const Row: React.FC<{
  icon?: React.ReactNode;
  tone?: ChipTone;
  title: React.ReactNode;
  hint?: React.ReactNode;
  children?: React.ReactNode;
  below?: React.ReactNode;
  className?: string;
  wide?: boolean;
}> = ({ icon, tone, title, hint, children, below, className, wide }) => (
  <div className={`s2-row-wrap ${className || ''}`}>
    <div className={`s2-row ${wide ? 's2-row--wide' : ''}`}>
      {icon && <Glyph tone={tone}>{icon}</Glyph>}
      <div className="s2-copy">
        <strong dir="auto">{title}</strong>
        {hint && <span>{hint}</span>}
      </div>
      {children && <div className="s2-end">{children}</div>}
    </div>
    {below && <div className={`s2-below ${icon ? 's2-below--indent' : ''}`}>{below}</div>}
  </div>
);

export const Chip: React.FC<{ tone?: ChipTone; children: React.ReactNode; title?: string; dot?: boolean }> = ({ tone = 'plain', children, title, dot }) => (
  <span className={`s2-chip s2-tone-${tone}`} title={title}>
    {dot && <i className="s2-chip-dot" />}
    {children}
  </span>
);

/** The concept's switch: 40×23, accent when on. */
export const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }> = ({ checked, onChange, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    title={label}
    disabled={disabled}
    className="s2-switch"
    onClick={() => onChange(!checked)}
  >
    <span />
  </button>
);

/** Segmented control (the concept's `.segmented`). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ id: T; label: React.ReactNode; title?: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="s2-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} title={o.title} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Inset note under a row (instructions, errors, sign-in steps). */
export const Note: React.FC<{ tone?: ChipTone; children: React.ReactNode; className?: string }> = ({ tone = 'plain', children, className }) => (
  <div className={`s2-note s2-tone-${tone} ${className || ''}`}>{children}</div>
);

export const Mono: React.FC<{ children: React.ReactNode; title?: string }> = ({ children, title }) => (
  <code className="s2-mono" dir="ltr" title={title}>
    {children}
  </code>
);

/** Lucide icon stroke that matches the concept's 1.55-unit line icons. */
export const IC = { strokeWidth: 1.6, className: 'w-[18px] h-[18px]' } as const;
export const ICs = { strokeWidth: 1.7, className: 'w-[15px] h-[15px]' } as const;

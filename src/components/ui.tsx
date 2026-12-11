/**
 * Hollo's shared UI primitives. Every page uses these so headers, cards, fields, switches and
 * status badges look and behave the same everywhere.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { useIsPhone } from '../hooks/useIsPhone';

export const ModalOverlay: React.FC<{ title: string; className: string; onClose: () => void; children: React.ReactNode }> = ({ title, className, onClose, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    const initialFocus = dialog.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)') ?? dialog;
    initialFocus.setAttribute('autofocus', '');
    dialog.showModal();
    initialFocus.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={ref} className={`modal-overlay phone-sheet-scrim ${className}`} aria-label={title}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      {children}
    </dialog>
  );
};

export const ResponsiveMenu: React.FC<{
  title: string;
  className: string;
  children: React.ReactNode;
  onClose: () => void;
  style?: React.CSSProperties;
  contentRef?: React.Ref<HTMLDivElement>;
  role?: 'menu' | 'dialog';
}> = ({ title, className, children, onClose, style, contentRef, role = 'menu' }) => {
  const phone = useIsPhone();
  const contentRole = phone && role === 'dialog' ? undefined : role;
  const menu = (
    <div ref={contentRef} className={`${className}${phone ? ' phone-sheet' : ''}`}
      role={contentRole} aria-label={contentRole ? title : undefined} style={phone ? undefined : style}>
      {children}
    </div>
  );
  return phone ? <ModalOverlay title={title} className="phone-menu-scrim" onClose={onClose}>{menu}</ModalOverlay> : menu;
};

// ---------- Page layout ----------

export const Page: React.FC<{ children: React.ReactNode; wide?: boolean; className?: string }> = ({ children, wide, className }) => (
  <div className="h-full overflow-y-auto orion-scroll">
    <div className={`orion-page px-8 py-7 space-y-6 ${wide ? 'max-w-[1400px]' : 'max-w-5xl'} ${className || ''}`}>{children}</div>
  </div>
);

export const PageHeader: React.FC<{ title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }> = ({
  title,
  subtitle,
  actions,
  eyebrow,
}) => (
  <div className="orion-page-header flex items-start justify-between gap-4 flex-wrap">
    <div className="min-w-0">
      {eyebrow && <div className="orion-page-eyebrow">{eyebrow}</div>}
      <h1 className="orion-page-title text-[22px] font-semibold tracking-tight leading-tight">{title}</h1>
      {subtitle && (
        <p className="orion-page-subtitle text-[13px] mt-1 max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
          {subtitle}
        </p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

// ---------- Sections & cards ----------

export const Section: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}> = ({ title, description, actions, children, className }) => (
  <section className={`orion-section glass-panel rounded-2xl p-5 space-y-4 ${className || ''}`}>
    {(title || actions) && (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title && <h2 className="orion-section-title text-sm font-semibold">{title}</h2>}
          {description && (
            <p className="orion-section-desc text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

/** Quiet label above a group of cards. */
export const GroupLabel: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="flex items-center justify-between pt-1">
    <div className="orion-eyebrow text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
      {children}
    </div>
    {right}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string; onClick?: () => void }> = ({ children, className, onClick }) => (
  <div
    onClick={onClick}
    className={`glass-panel rounded-2xl p-4 ${onClick ? 'glass-panel-hover cursor-pointer' : ''} ${className || ''}`}
  >
    {children}
  </div>
);

export const EmptyState: React.FC<{ title: string; hint?: string; action?: React.ReactNode }> = ({ title, hint, action }) => (
  <div className="orion-empty glass-panel rounded-2xl p-8 text-center space-y-2">
    <div className="text-sm font-medium">{title}</div>
    {hint && (
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
        {hint}
      </div>
    )}
    {action && <div className="pt-2 flex justify-center">{action}</div>}
  </div>
);

// ---------- Controls ----------

type ButtonVariant = 'primary' | 'soft' | 'ghost' | 'danger';


export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; icon?: React.ReactNode; size?: 'sm' | 'md' }
> = ({ variant = 'ghost', icon, size = 'md', className, style, children, ...rest }) => (
  <button
    {...rest}
    style={style}
    data-size={size}
    className={`orion-btn orion-btn--${variant} inline-flex items-center justify-center gap-1.5 rounded-xl font-medium cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-default ${
      size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-xs'
    } ${className || ''}`}
  >
    {icon}
    {children}
  </button>
);

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode; hint?: React.ReactNode; disabled?: boolean; ariaLabel?: string }> = ({
  checked,
  onChange,
  label,
  hint,
  disabled,
  ariaLabel,
}) => (
  <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <button
      type="button"
      role="switch"
      aria-label={ariaLabel}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="orion-switch relative shrink-0 w-9 h-5 rounded-full transition-colors mt-0.5"
    >
      <span className="orion-switch__knob absolute top-0.5 w-4 h-4 rounded-full shadow transition-all" />
    </button>
    {(label || hint) && (
      <span className="min-w-0">
        {label && <span className="orion-switch-label block text-xs font-medium">{label}</span>}
        {hint && (
          <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {hint}
          </span>
        )}
      </span>
    )}
  </label>
);

export const inputStyle: React.CSSProperties = {
  background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

export const inputClass = 'orion-input w-full rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--border-strong)]';

export const Field: React.FC<{ label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  label,
  hint,
  children,
  className,
}) => (
  <div className={className}>
    <label className="orion-field-label block mb-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </label>
    {children}
    {hint && (
      <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {hint}
      </div>
    )}
  </div>
);

export const TextInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className, style, ...rest }) => (
  <input {...rest} dir={rest.dir || 'auto'} style={{ ...inputStyle, ...style }} className={`${inputClass} ${className || ''}`} />
);

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, style, ...rest }) => (
  <textarea {...rest} dir={rest.dir || 'auto'} style={{ ...inputStyle, ...style }} className={`${inputClass} resize-none ${className || ''}`} />
);

export const SelectInput: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, style, children, ...rest }) => (
  <select {...rest} style={{ ...inputStyle, ...style }} className={`${inputClass} ${className || ''}`}>
    {children}
  </select>
);

// ---------- Status ----------

export type Tone = 'ok' | 'warn' | 'off' | 'error' | 'info';

const TONE: Record<Tone, { dot: string; bg: string; fg: string }> = {
  ok: { dot: 'var(--tone-ok-dot, #34d399)', bg: 'var(--tone-ok-bg, rgba(52,211,153,0.12))', fg: 'var(--tone-ok-fg, #6ee7b7)' },
  warn: { dot: 'var(--tone-warn-dot, #fbbf24)', bg: 'var(--tone-warn-bg, rgba(251,191,36,0.12))', fg: 'var(--tone-warn-fg, #fcd34d)' },
  error: { dot: 'var(--tone-error-dot, #f87171)', bg: 'var(--tone-error-bg, rgba(248,113,113,0.12))', fg: 'var(--tone-error-fg, #fca5a5)' },
  off: { dot: 'var(--text-muted)', bg: 'var(--pill-bg)', fg: 'var(--text-muted)' },
  info: { dot: 'var(--accent-primary)', bg: 'var(--accent-glow)', fg: 'var(--accent-primary)' },
};

export const StatusBadge: React.FC<{ tone: Tone; children: React.ReactNode; title?: string }> = ({ tone, children, title }) => (
  <span
    title={title}
    className="orion-badge inline-flex items-center gap-1.5 text-[10.5px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap max-w-full"
    style={{ background: TONE[tone].bg, color: TONE[tone].fg }}
  >
    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: TONE[tone].dot }} />
    <span className="truncate">{children}</span>
  </span>
);

/** "0 8 * * *" → "Every day at 08:00" (common patterns; falls back to the raw expression). */
export function describeCron(expr: string): string {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return expr;
  const [min, hour, dom, mon, dow] = parts;
  const time = /^\d+$/.test(min) && /^\d+$/.test(hour) ? `${hour.padStart(2, '0')}:${min.padStart(2, '0')}` : null;
  const days: Record<string, string> = { '1-5': 'weekdays', '0,6': 'weekends', '6,0': 'weekends' };
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (time && dom === '*' && mon === '*') {
    if (dow === '*') return `Every day at ${time}`;
    if (days[dow]) return `Every ${days[dow].slice(0, -1)} at ${time}`.replace('Every weekday', 'Weekdays').replace('Every weekend', 'Weekends');
    if (/^\d$/.test(dow)) return `Every ${dayNames[Number(dow)]} at ${time}`;
  }
  if (min.startsWith('*/') && hour === '*') return `Every ${min.slice(2)} minutes`;
  if (min === '0' && hour.startsWith('*/')) return `Every ${hour.slice(2)} hours`;
  return expr;
}

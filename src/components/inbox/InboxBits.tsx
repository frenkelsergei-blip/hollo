import React from 'react';
import { sourceMetaFor } from '../../../electron/engine/inboxSources';
import { useI18n } from '../../i18n';

/** Small shared pieces of the Inbox screen (styles: styles/inbox.css, .ib-*) */

const AVATAR_COLORS = ['#c4577a', '#4f8f7a', '#8a6bc4', '#d79a2b', '#ec6236', '#3c82c8', '#7d6a5e'];

/** A round initial, its colour taken from the name so it stays the same */
export const Avatar: React.FC<{ name: string; size?: number }> = ({ name, size }) => {
  const clean = (name || '?').replace(/^[^\p{L}\p{N}]+/u, '');
  const n = [...(name || '')].reduce((a, c) => a + c.charCodeAt(0), 0);
  return (
    <span className="ib-avatar" style={{ background: AVATAR_COLORS[n % AVATAR_COLORS.length], ...(size ? { width: size, height: size } : {}) }} aria-hidden="true">
      {[...clean][0]?.toUpperCase() || '?'}
    </span>
  );
};

export const SourceTag: React.FC<{ source?: string; label?: string }> = ({ source, label }) => {
  const { lang } = useI18n();
  const id = (source || 'whatsapp').toLowerCase();
  const meta = sourceMetaFor(id);
  const text = label || (lang === 'he' ? meta.labelHe : meta.label);
  const knownCss = id === 'whatsapp' || id === 'telegram';
  return (
    <span
      className="ib-src"
      data-src={knownCss ? id : 'custom'}
      style={knownCss ? undefined : { background: `color-mix(in srgb, ${meta.color} 15%, transparent)`, color: meta.color }}
    >
      {text}
    </span>
  );
};

/** A section label: small capitals, an icon, and a note on the right */
export const SectionLabel: React.FC<{ icon: React.ReactNode; label: string; note?: React.ReactNode; action?: React.ReactNode }> = ({ icon, label, note, action }) => (
  <div className="ib-label">
    {icon}
    <span>{label}</span>
    {note && <small>{note}</small>}
    {action}
  </div>
);

/**
 * Swipe left to remove (phone and touch screens): the row slides, a coloured strip says what will
 * happen, and past a third of the width it goes. A mouse never starts it, so clicks stay clicks.
 */
export const Swipe: React.FC<{ label: string; onSwipe: () => void; disabled?: boolean; children: React.ReactNode }> = ({ label, onSwipe, disabled, children }) => {
  const [dx, setDx] = React.useState(0);
  const [gone, setGone] = React.useState(false);
  const start = React.useRef<{ x: number; y: number; id: number; locked?: 'x' | 'y'; w: number; dx: number } | null>(null);
  const reset = () => { start.current = null; setDx(0); setGone(false); };
  React.useEffect(() => {
    if (!gone) return;
    // If the action failed or took too long and the row is still mounted, bring it back
    const t = window.setTimeout(() => { setGone(false); setDx(0); }, 2200);
    return () => window.clearTimeout(t);
  }, [gone]);
  return (
    <div className="ib-swipe" data-moving={dx ? '' : undefined} data-gone={gone ? '' : undefined}>
      <div className="ib-swipe__under" aria-hidden="true" style={{ opacity: Math.min(1, Math.abs(dx) / 72) }}>{label}</div>
      <div
        className="ib-swipe__top"
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onPointerDown={(e) => {
          if (disabled || e.pointerType === 'mouse') return;
          if ((e.target as HTMLElement | null)?.closest('button, a, input, select')) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, w: e.currentTarget.offsetWidth || 320, dx: 0 };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const mx = e.clientX - s.x;
          const my = e.clientY - s.y;
          if (!s.locked && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
            s.locked = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
            if (s.locked === 'x') {
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            }
          }
          if (s.locked === 'x') {
            const next = Math.min(0, mx);
            s.dx = next;
            setDx(next);
          }
        }}
        onPointerUp={() => {
          const s = start.current;
          const threshold = s ? Math.min(88, Math.max(56, s.w * 0.24)) : 88;
          if (s?.locked === 'x' && -s.dx >= threshold) {
            setGone(true);
            setDx(-s.w);
            window.setTimeout(onSwipe, 160);
            start.current = null;
            return;
          }
          reset();
        }}
        onPointerCancel={reset}
      >
        {children}
      </div>
    </div>
  );
};

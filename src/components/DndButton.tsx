import React, { useEffect, useState } from 'react';
import { BellOff, X } from 'lucide-react';
import type { HolloAppState } from '../types/hollo';
import { dndActive, untilText } from '../../electron/engine/dnd';
import { useIsPhone } from '../hooks/useIsPhone';
import { ResponsiveMenu } from './ui';

const tomorrowMorning = (wake?: string) => {
  const [h, m] = (wake && /^\d{1,2}:\d{2}$/.test(wake) ? wake : '07:00').split(':').map(Number);
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m).getTime();
};

/**
 * Do not disturb on Today: off → a button with 1 h / 2 h / until tomorrow; on → "Quiet until 16:30"
 * and an ✕ to end it (what was held comes as one summary).
 */
export const DndButton: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [, tick] = useState(0);
  const phone = useIsPhone();
  const [menuOpen, setMenuOpen] = useState(false);
  // Re-check once a minute so the pill goes away when the time is up
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const on = dndActive(state.dnd);
  if (!window.hollo?.setDnd) return null;
  if (on && state.dnd) {
    const held = state.dnd.held?.length || 0;
    return (
      <span className="dnd-pill" role="status">
        <BellOff size={13} strokeWidth={1.9} aria-hidden="true" />
        <span>Quiet {untilText(state.dnd.until, false)}{held ? ` · ${held} held` : ''}</span>
        <button type="button" onClick={() => void window.hollo?.setDnd?.({ off: true })} aria-label="End do not disturb" title="End do not disturb">
          <X size={13} strokeWidth={2} />
        </button>
      </span>
    );
  }
  const set = (opts: { minutes?: number; until?: number }) => void window.hollo?.setDnd?.(opts);
  const pick = (e: React.MouseEvent<HTMLButtonElement>, opts: { minutes?: number; until?: number }) => {
    set(opts);
    setMenuOpen(false);
    const details = e.currentTarget.closest('details');
    if (details) details.open = false;
  };
  const choices = (
    <>
      <button type="button" role="menuitem" onClick={(e) => pick(e, { minutes: 60 })}>For 1 hour</button>
      <button type="button" role="menuitem" onClick={(e) => pick(e, { minutes: 120 })}>For 2 hours</button>
      <button type="button" role="menuitem" onClick={(e) => pick(e, { until: tomorrowMorning(state.profile?.wakeTime) })}>Until tomorrow morning</button>
      <small>Reminders you set and urgent things still come through. The rest waits for one summary.</small>
    </>
  );
  const label = <><BellOff size={14} strokeWidth={1.8} aria-hidden="true" /> Do not disturb</>;
  const triggerClass = 'orion-btn orion-btn--ghost inline-flex items-center justify-center gap-1.5 rounded-xl font-medium cursor-pointer px-2.5 py-1 text-[11px]';
  if (phone) {
    return (
      <>
        <button type="button" data-size="sm" className={triggerClass} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>{label}</button>
        {menuOpen && <ResponsiveMenu className="dnd-menu__list" title="Do not disturb" onClose={() => setMenuOpen(false)}>{choices}</ResponsiveMenu>}
      </>
    );
  }
  return (
    <details className="dnd-menu">
      <summary data-size="sm" className={triggerClass} title="Hold everything but reminders and urgent things">
        {label}
      </summary>
      <div className="dnd-menu__list" role="menu">{choices}</div>
    </details>
  );
};

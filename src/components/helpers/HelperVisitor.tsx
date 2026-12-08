/**
 * When a helper reports, it pops up next to Hollo for a few seconds: its character, its name, and a
 * short "Found it! $236" — then goes back to work. The full report stays in the chat as a card.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../types/hollo';
import { useHelperPortrait } from './HelperAvatar';

/** How long a helper stays next to Hollo */
const STAY_MS = 14_000;
/** Reports older than this (from before you opened the app) don't pop up */
const FRESH_MS = 90_000;

const he = (s: string) => /[֐-׿]/.test(s);

export function visitorLine(r: NonNullable<ChatMessage['helperReport']>): string {
  const hebrew = he(`${r.name} ${r.summary} ${r.value || ''}`);
  const what = (r.value || r.summary || '').split(/[.·]/)[0].trim();
  const short = what.length > 34 ? `${what.slice(0, 32)}…` : what;
  return `${hebrew ? 'מצאתי!' : 'Found it!'}${short ? ` ${short}` : ''}`;
}

export const HelperVisitor: React.FC<{ messages: ChatMessage[] }> = ({ messages }) => {
  const shown = useRef(new Set<string>());
  const [visit, setVisit] = useState<{ id: string; report: NonNullable<ChatMessage['helperReport']> } | null>(null);

  const newest = [...messages].reverse().find((m) => m.helperReport?.status === 'reported');
  useEffect(() => {
    if (!newest?.helperReport || shown.current.has(newest.id)) return;
    shown.current.add(newest.id);
    if (Date.now() - newest.timestamp > FRESH_MS) return;
    setVisit({ id: newest.id, report: newest.helperReport });
    const t = window.setTimeout(() => setVisit((v) => (v?.id === newest.id ? null : v)), STAY_MS);
    return () => window.clearTimeout(t);
  }, [newest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = visit?.report;
  const { src, transparent } = useHelperPortrait(r?.look, r?.lookParts);
  if (!r) return null;
  const line = visitorLine(r);
  return (
    <div className="hlp-visitor" role="status" aria-label={`${r.name}: ${line}`} onClick={(e) => { e.stopPropagation(); setVisit(null); }}>
      {/* Just its name, like Hollo's own label: the report itself is the card in the chat, so nothing here covers it */}
      <span className="hlp-visitor__tag" dir="auto">{r.name}</span>
      {src
        ? <img className="hlp-visitor__body" data-cut={transparent ? 'true' : undefined} src={src} alt="" draggable={false} />
        : <span className="hlp-visitor__body hlp-visitor__initial">{(r.name.trim()[0] || '?').toUpperCase()}</span>}
    </div>
  );
};

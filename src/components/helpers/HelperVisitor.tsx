/**
 * When a helper reports, it pops up next to Hollo for a few seconds: its character, its name, and a
 * short "Found it! $236" — then goes back to work. The full report stays in the chat as a card.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../types/hollo';
import { CompanionNameTag } from '../avatar/companion/CompanionNameTag';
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

function alignPortraitArrow(event: React.SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0, size, size);
  const pixels = context.getImageData(0, 0, size, size).data;
  const solid = (x: number, y: number) => pixels[(y * size + x) * 4 + 3] > 210;
  let top = size;
  let bottom = -1;
  for (let y = 0; y < size; y++) {
    let count = 0;
    for (let x = 0; x < size && count < 4; x++) {
      if (solid(x, y)) count++;
    }
    if (count < 4) continue;
    top = Math.min(top, y);
    bottom = y;
  }
  if (bottom <= top) return;
  // Aim at the side of the head, clear of antennae and the foot shadow.
  const row = Math.round(top + (bottom - top) * .59);
  let left = 0;
  let right = size - 1;
  while (left < size && !solid(left, row)) left++;
  while (right >= 0 && !solid(right, row)) right--;
  if (left > right) return;
  const tagHost = image.parentElement;
  tagHost?.style.setProperty('--visitor-left', `${(left - 1) / size * 100}%`);
  tagHost?.style.setProperty('--visitor-right', `${(right + 2) / size * 100}%`);
  tagHost?.style.setProperty('--visitor-y', `${row / size * 100}%`);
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
  const { src, transparent } = useHelperPortrait(r?.look, r?.lookParts, 'stand');
  if (!r) return null;
  const line = visitorLine(r);
  return (
    <div className="hlp-visitor" data-portrait={transparent || undefined} role="status" aria-label={`${r.name}: ${line}`}
      onClick={(e) => { e.stopPropagation(); setVisit(null); }}>
      <CompanionNameTag name={r.name} />
      {src
        ? <img className="hlp-visitor__body" data-cut={transparent ? 'true' : undefined} src={src} alt="" draggable={false}
            onLoad={transparent ? alignPortraitArrow : undefined} />
        : <span className="hlp-visitor__body hlp-visitor__initial">{(r.name.trim()[0] || '?').toUpperCase()}</span>}
    </div>
  );
};

import React from 'react';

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

export const SourceTag: React.FC<{ source?: 'whatsapp' | 'telegram' }> = ({ source }) => (
  <span className="ib-src" data-src={source === 'telegram' ? 'telegram' : 'whatsapp'}>{source === 'telegram' ? 'Telegram' : 'WhatsApp'}</span>
);

/** A section label: small capitals, an icon, and a note on the right */
export const SectionLabel: React.FC<{ icon: React.ReactNode; label: string; note?: React.ReactNode; action?: React.ReactNode }> = ({ icon, label, note, action }) => (
  <div className="ib-label">
    {icon}
    <span>{label}</span>
    {note && <small>{note}</small>}
    {action}
  </div>
);

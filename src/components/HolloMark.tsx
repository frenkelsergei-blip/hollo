import React from 'react';

/**
 * Hollo's mark, "Threshold": a doorway drawn in one line, holding a star — home kept private, with a
 * guide inside. Reads at 16 px; drawn in the current accent.
 */
export const HolloMark: React.FC<{ size?: number; className?: string; color?: string }> = ({ size = 28, className, color = 'var(--accent-primary)' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} style={{ color }} aria-hidden>
    <path d="M11.5 40.3V20.5a12.5 12.5 0 0 1 25 0v19.8" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M24 17.4C24 23.03 27.17 26.2 32.8 26.2C27.17 26.2 24 29.37 24 35C24 29.37 20.83 26.2 15.2 26.2C20.83 26.2 24 23.03 24 17.4Z" fill="currentColor" />
  </svg>
);

/** Serif wordmark with the accent full stop — set like the board's "Studio." title. */
export const HolloWordmark: React.FC<{ name?: string; className?: string }> = ({ name = 'Hollo', className = '' }) => (
  <span className={`orion-wordmark ${className}`}>
    {name}
    <span className="orion-wordmark__dot">.</span>
  </span>
);

/** Mark + serif wordmark, as on the Studio board. */
export const HolloLogo: React.FC<{ size?: number }> = ({ size = 30 }) => (
  <span className="inline-flex items-center gap-[7px]">
    <HolloMark size={size} />
    <HolloWordmark />
  </span>
);

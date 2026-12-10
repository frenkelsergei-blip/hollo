import React from 'react';
import type { BackdropId } from './holidayScenes';
import './holidayBackdrop.css';

const PARTICLES = [
  [9, 13, 1, 12], [16, 54, 3, 17], [22, 34, 2, 14], [26, 72, 1, 10],
  [33, 15, 2, 19], [40, 43, 1, 16], [49, 8, 1, 12], [58, 22, 2, 13],
  [65, 54, 1, 18], [73, 15, 3, 16], [80, 42, 2, 15], [88, 66, 1, 18],
  [92, 24, 3, 21], [60, 70, 2, 16],
] as const;

export function HolidayBackdrop({ scene, showParticles = true, sample = false }: {
  scene: { id: BackdropId };
  sample?: boolean;
  showParticles?: boolean;
}) {
  const stars = scene.id === 'night' || scene.id === 'starfield';
  return (
    <div className="companion-holiday" data-sample={sample || undefined} data-scene={scene.id} aria-hidden="true">
      <div className="companion-holiday__art">
        {scene.id === 'night' && <i className="companion-holiday__moonlight" />}
      </div>
      {showParticles && (!sample || stars) && (
        <div className="companion-holiday__particles" data-stars={stars || undefined}>
          {PARTICLES.map(([x, y, size, speed], i) => (
            <i key={x} style={{
              '--x': `${x}%`, '--y': `${y}%`, '--size': `${size}px`,
              '--drift': `${i % 2 ? 22 : -15}px`, '--time': `${speed}s`, '--delay': `${-i * 2.47}s`,
            } as React.CSSProperties} />
          ))}
        </div>
      )}
    </div>
  );
}

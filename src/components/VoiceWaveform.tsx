import React from 'react';

interface VoiceWaveformProps {
  active: boolean;
  level: number;
  bars?: number;
  className?: string;
}

export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  active,
  level,
  bars = 11,
  className = '',
}) => {
  return (
    <div className={`flex items-center justify-center gap-[3px] h-7 ${className}`}>
      {Array.from({ length: bars }).map((_, idx) => {
        const centerDist = Math.abs(idx - (bars - 1) / 2) / ((bars - 1) / 2);
        const envelope = 1 - centerDist * 0.65;
        const heightPct = active
          ? Math.max(18, Math.min(100, Math.round((0.22 + level * 0.95) * envelope * 100)))
          : Math.round(16 + (1 - centerDist) * 14);
        return (
          <span
            key={idx}
            style={{
              height: `${heightPct}%`,
              background: active ? 'var(--accent-primary)' : 'var(--text-muted)',
              opacity: active ? 0.95 : 0.45,
              transition: 'height 90ms ease-out, background 200ms ease',
            }}
            className="w-[3px] rounded-full"
          />
        );
      })}
    </div>
  );
};

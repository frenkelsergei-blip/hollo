import React, { useEffect, useRef } from 'react';
import type { CompanionLook, OrbStatus } from '../../../types/hollo';
import { mountCompanion, type CompanionHandle, type CompanionLiveState } from './stage';
import { useAssistantName } from '../../../utils/assistantName';

interface Props {
  look: CompanionLook;
  status: OrbStatus;
  audioLevel: number;
  reduced: boolean;
  candles?: number;
}

/** Hollo's soft 3D companion. Fills its parent; the look can change without remounting. */
export const CompanionAvatar: React.FC<Props> = ({ look, status, audioLevel, reduced, candles }) => {
  const name = useAssistantName();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<CompanionHandle | null>(null);
  const liveRef = useRef<CompanionLiveState>({ status, audioLevel, reduced });
  liveRef.current.status = status;
  liveRef.current.audioLevel = audioLevel;
  liveRef.current.reduced = reduced;
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountCompanion(host, lookRef.current, () => liveRef.current);
    handleRef.current = handle;
    return () => {
      handle.dispose();
      handleRef.current = null;
    };
  }, []);

  const lookKey = JSON.stringify(look);
  useEffect(() => {
    handleRef.current?.configure(lookRef.current);
  }, [lookKey]);

  useEffect(() => {
    handleRef.current?.setHanukkiah?.(candles);
  }, [candles]);

  return (
    <div
      ref={hostRef}
      className="absolute inset-0"
      role="img"
      aria-label={candles ? `${name} with a hanukkiah, ${candles} candles and the shamash` : name}
      onPointerDown={(e) => (downAt.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        // a tap makes it hop; a drag (turning it round in Settings) doesn't
        const d = downAt.current;
        downAt.current = null;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) handleRef.current?.poke();
      }}
    />
  );
};

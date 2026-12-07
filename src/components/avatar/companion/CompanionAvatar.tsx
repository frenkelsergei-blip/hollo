import React, { useEffect, useRef } from 'react';
import type { CompanionLook, OrbStatus } from '../../../types/hollo';
import { mountCompanion, type CompanionHandle, type CompanionLiveState } from './stage';
import { useAssistantName } from '../../../utils/assistantName';

interface Props {
  look: CompanionLook;
  status: OrbStatus;
  audioLevel: number;
  reduced: boolean;
}

/** Hollo's soft 3D companion. Fills its parent; the look can change without remounting. */
export const CompanionAvatar: React.FC<Props> = ({ look, status, audioLevel, reduced }) => {
  const name = useAssistantName();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<CompanionHandle | null>(null);
  const liveRef = useRef<CompanionLiveState>({ status, audioLevel, reduced });
  liveRef.current.status = status;
  liveRef.current.audioLevel = audioLevel;
  liveRef.current.reduced = reduced;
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

  return (
    <div
      ref={hostRef}
      className="absolute inset-0"
      role="img"
      aria-label={name}
      onPointerDown={() => handleRef.current?.poke()}
    />
  );
};

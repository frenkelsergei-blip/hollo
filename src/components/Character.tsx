import React from 'react';
import type { CompanionLook, OrbStatus } from '../types/hollo';
import { CompanionAvatar } from './avatar/companion/CompanionAvatar';
import { DEFAULT_COMPANION, normalizeCompanion } from './avatar/companion/looks';
import { useCharacterEnvironment } from './avatar/useCharacterEnvironment';

interface CharacterProps {
  status: OrbStatus;
  audioLevel?: number;
  className?: string;
  onClick?: () => void;
  /** Force a look (setup and the Appearance preview); otherwise follows Settings → Appearance */
  companion?: CompanionLook;
}

/**
 * The assistant's character: a small 3D companion that listens, thinks and speaks with you.
 * Its look comes from Settings → Appearance (written to <html data-companion> by applyAppearanceToDocument).
 */
export const Character: React.FC<CharacterProps> = ({ status, audioLevel = 0, className = '', onClick, companion }) => {
  const env = useCharacterEnvironment();
  let look = companion;
  if (!look) {
    try {
      look = env.companion ? normalizeCompanion(JSON.parse(env.companion)) : DEFAULT_COMPANION;
    } catch {
      look = DEFAULT_COMPANION;
    }
  }
  return (
    <div onClick={onClick} className={`relative select-none ${onClick ? 'cursor-pointer' : ''} ${className}`} data-character="companion">
      <CompanionAvatar look={look} status={status} audioLevel={audioLevel} reduced={env.reducedMotion} />
    </div>
  );
};

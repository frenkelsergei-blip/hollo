/**
 * Your own characters and clothes, loaded once from the bridge and shared by every screen: the wardrobe
 * goes to the 3D figure (setUserWear), the characters to Settings → Character and Helpers.
 */
import { useEffect, useState } from 'react';
import type { UserCharacter, WardrobeItem } from '../../../types/hollo';
import { setUserWear } from './wardrobe';

let characters: UserCharacter[] = [];
let wardrobe: WardrobeItem[] = [];
let folder = '';
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function reloadCharacterLibrary(): Promise<void> {
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  if (!bridge?.characterLibrary) return Promise.resolve();
  loading = bridge
    .characterLibrary()
    .then((lib) => {
      characters = lib.characters || [];
      wardrobe = lib.wardrobe || [];
      folder = lib.folder || '';
      setUserWear(wardrobe);
      emit();
    })
    .catch(() => undefined);
  return loading;
}

export function ensureCharacterLibrary(): Promise<void> {
  return loading || reloadCharacterLibrary();
}

export function useCharacterLibrary(): { characters: UserCharacter[]; wardrobe: WardrobeItem[]; folder: string } {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    void ensureCharacterLibrary();
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return { characters, wardrobe, folder };
}

/**
 * Platform words for the screens. The keyboard belongs to the device you type on (the phone or the
 * computer), so it is read from the browser; the computer the app runs on comes from the state.
 */
import type { HolloAppState } from '../types/hollo';

const typingOnApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** The modifier key on this keyboard: ⌘ on Apple devices, Ctrl elsewhere */
export const MOD_KEY = typingOnApple ? '⌘' : 'Ctrl';
/** The Shift key as it is printed on this keyboard */
export const SHIFT_KEY = typingOnApple ? '⇧' : 'Shift';

/** The app runs on a Mac (true when not known yet, as on older saved states) */
export const onMacHost = (state?: Pick<HolloAppState, 'hostPlatform'> | null) => !state?.hostPlatform || state.hostPlatform === 'darwin';

/** "Finder", "File Explorer" or "your file manager" */
export const fileManagerName = (state?: Pick<HolloAppState, 'hostPlatform'> | null) =>
  onMacHost(state) ? 'Finder' : state?.hostPlatform === 'win32' ? 'File Explorer' : 'your file manager';

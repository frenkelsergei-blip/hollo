import path from 'path';

/** What a computer-care card says before you OK it: exactly what goes, and whether it can come back. */
export function describeCareAction(action: string, p: Record<string, unknown>, platform: NodeJS.Platform = process.platform): { label: string; preview: string } {
  const trash = platform === 'win32' ? 'Recycle Bin' : 'Trash';
  const item = String(p.item ?? p.id ?? '');
  const file = String(p.path ?? '');
  if (action === 'clean') {
    if (item === 'trash') return { label: `Empty the ${trash}`, preview: `Everything in the ${trash} is deleted for good. This can't be undone.` };
    const what: Record<string, string> = {
      downloads_old: 'Old downloads (not opened for 90 days)',
      installers: platform === 'win32' ? 'Installers (.exe, .msi) in Downloads' : 'Installers (.dmg, .pkg) in Downloads',
      caches: 'App caches',
      temp: 'Temporary files',
      xcode: 'Xcode build files (DerivedData)',
    };
    return { label: `Clean up: ${what[item] || item}`, preview: `They move to the ${trash}, where you can still put them back.` };
  }
  if (action === 'remove_app') return { label: `Remove ${path.basename(file, '.app')}`, preview: `The app moves to the Trash. Its settings stay; you can put it back from the Trash.\n${file}` };
  return { label: `Move to the ${trash}: ${path.basename(file)}`, preview: `${file}\nYou can put it back from the ${trash}.` };
}

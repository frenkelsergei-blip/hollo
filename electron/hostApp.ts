/**
 * The name macOS shows for the running app in Privacy & Security lists: "Hollo" for the built app,
 * "Electron" when running from source. Windows/Linux: the executable's name.
 */
export function hostAppName(execPath: string = process.execPath): string {
  const bundle = execPath.match(/^(.*?\.app)[\\/]/)?.[1];
  const last = (p: string) => p.split(/[\\/]/).pop() || '';
  if (bundle) return last(bundle).replace(/\.app$/i, '');
  const base = last(execPath).replace(/\.exe$/i, '');
  return base || 'Hollo';
}

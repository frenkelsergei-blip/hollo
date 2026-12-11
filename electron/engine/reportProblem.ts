/**
 * "Report a problem": a GitHub issue filled in ahead, opened in the browser. Nothing is sent until the
 * person presses Submit there. It carries the version, the system and the error, with anything that
 * looks personal (home folder, email, keys, phone numbers) taken out first.
 */
const NEW_ISSUE = 'https://github.com/frenkelsergei-blip/hollo/issues/new';

export function scrub(text: string): string {
  return text
    .replace(/(\/Users\/|\/home\/)[^/\n:)]+/g, '~')
    .replace(/[A-Za-z]:\\Users\\[^\\\n:)]+/g, '~')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b(sk|ghp|gho|xox[abp]|AIza)[-_A-Za-z0-9]{12,}/g, '<key>')
    .replace(/\+?\d[\d -]{7,}\d/g, '<number>');
}

export function problemReportUrl(info: { version: string; system: string; error?: string }): string {
  const body = [
    '**What happened?**',
    '',
    '',
    '**What were you doing?**',
    '',
    '',
    `Hollo ${info.version} · ${info.system}`,
    ...(info.error ? ['', '```', scrub(info.error).slice(0, 1200), '```'] : []),
  ].join('\n');
  return `${NEW_ISSUE}?body=${encodeURIComponent(body)}`;
}

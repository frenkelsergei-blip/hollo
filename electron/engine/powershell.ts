/**
 * PowerShell single-quoted strings. PowerShell ends such a string on any single quote, including the
 * typographic ones (‘ ’ ‚ ‛) that Word, Outlook and phones type, so all of them are doubled. A
 * doubled quote is one literal quote inside the string; nothing in it is expanded.
 */
const PS_QUOTES = /['‘’‚‛]/g;

/** Text safe inside '…' in a PowerShell script */
export function psEscape(v: unknown): string {
  return String(v ?? '').replace(PS_QUOTES, '$&$&');
}

/** A PowerShell string literal */
export function psLit(v: unknown): string {
  return `'${psEscape(v)}'`;
}

/**
 * Pure formatting, text sanitization, and native deep-link helpers for Inbox items.
 * Shared by both Electron backend (extraction & opening) and React renderer (display & detail view)
 * so existing saved items also render cleanly without needing a rescan.
 */

const PROMO_PATTERNS: RegExp[] = [
  // Hebrew channel promo footers ("*לעוד חדשות הצטרפו*", "להצטרפות לערוץ...", etc.)
  /\*?\s*לעוד\s+(?:חדשות|עדכונים|דילים|מבצעים|הטבות|פרטים)[^.\n!?]*\*?/gu,
  /\*?\s*(?:להצטרפות|הצטרפו|הירשמו)\s+(?:לערוץ|לקבוצה|אלינו|לוואטסאפ|לטלגרם|לעמוד)[^.\n!?]*\*?/gu,
  /\*?\s*(?:לערוץ\s+ה(?:טלגרם|וואטסאפ)|עקבו\s+אחרינו|שתפו\s+עם\s+חברים)[^.\n!?]*\*?/gu,
  // English channel promo footers
  /\*?\s*(?:Join our (?:channel|group)|Subscribe for more|Follow us on)[^.\n!?]*\*?/gi,
];

const URL_PATTERNS: RegExp[] = [
  // Full URLs and broken/truncated scheme fragments like "ps://s.flylinking.com/g" or "ttps://..."
  /\b[a-z]{0,5}s?:\/\/\S+/gi,
  // Bare invite / shortener domains without scheme ("chat.whatsapp.com/DoHf...", "t.me/...", "s.flylinking.com/...")
  /\b(?:chat\.whatsapp\.com|wa\.me|t\.me|telegram\.me|bit\.ly|tinyurl\.com|s\.flylinking\.com|flylinking\.com|amzn\.to|s\.click\.aliexpress\.com|ali\.ski|k\.ksp\.co\.il|youtu\.be)\/\S*/gi,
  // Bare www. links
  /\bwww\.\S+/gi,
];

/**
 * Strips raw URLs, truncated link fragments (e.g. `ps://s.flylinking.com/g`),
 * WhatsApp/Telegram invite links (`chat.whatsapp.com/...`), channel promo footers
 * (`*לעוד חדשות הצטרפו*`), and stray markdown asterisks from a card snippet.
 */
export function cleanInboxText(raw?: string): string {
  if (!raw) return '';
  let s = raw;
  for (const re of URL_PATTERNS) s = s.replace(re, ' ');
  for (const re of PROMO_PATTERNS) s = s.replace(re, ' ');
  // Remove WhatsApp/Telegram bold/italic markers and backticks
  s = s.replace(/[*_`~]+/g, '');
  // Normalize whitespace
  s = s.replace(/\s+/g, ' ').trim();
  // Trim stray separators left at start/end after removing footers/links
  s = s.replace(/^[\s|•·—–\-:]+/, '').replace(/[\s|•·—–\-:]+$/, '').trim();
  // Remove trailing "צילום: ..." orphan only if empty, keep real attribution cleanly
  return s;
}

const SELF_PROMO_HOSTS = new Set([
  'chat.whatsapp.com',
  'wa.me',
  't.me',
  'telegram.me',
  'telegram.dog',
]);

/**
 * Extracts the first real external URL (deal / product / article) from a post,
 * ignoring self-promotional WhatsApp/Telegram invite links.
 */
export function extractDealUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const matches = raw.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi);
  if (!matches) return undefined;
  for (const m of matches) {
    const cleaned = m.replace(/[),.;*!?'"\]]+$/, '');
    try {
      const u = new URL(cleaned);
      if (SELF_PROMO_HOSTS.has(u.hostname.toLowerCase())) continue;
      return u.toString();
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * Converts web `https://t.me/...` post/channel links into native `tg://` deep links
 * so clicking "Open post" opens the Telegram app directly instead of bouncing through a browser.
 */
export function nativePostUrl(link?: string): string | undefined {
  if (!link) return undefined;
  const trimmed = link.trim();
  if (!trimmed) return undefined;
  if (/^(tg|whatsapp):\/\//i.test(trimmed)) return trimmed;
  // Private channel / supergroup post: https://t.me/c/<channelId>/<msgId>
  const priv = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/c\/(\d+)\/(\d+)(?:[/?#].*)?$/i);
  if (priv) return `tg://privatepost?channel=${priv[1]}&post=${priv[2]}`;
  // Public channel / user post: https://t.me/<username>/<msgId>
  const pub = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,})\/(\d+)(?:[/?#].*)?$/i);
  if (pub && pub[1].toLowerCase() !== 'c' && pub[1].toLowerCase() !== 'joinchat') {
    return `tg://resolve?domain=${pub[1]}&post=${pub[2]}`;
  }
  // Public channel / user profile: https://t.me/<username>
  const prof = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,})(?:[/?#].*)?$/i);
  if (prof && prof[1].toLowerCase() !== 'c' && prof[1].toLowerCase() !== 'joinchat') {
    return `tg://resolve?domain=${prof[1]}`;
  }
  return trimmed;
}

/**
 * Clear posted date + time for every Inbox card:
 * EN: "Today · 09:14", "Yesterday · 19:20", "Wed 9 Dec · 14:30"
 * HE: "היום · 09:14", "אתמול · 19:20", "יום ד׳, 9 בדצמ׳ · 14:30"
 */
export function formatInboxDateTime(at?: number, now = Date.now(), lang: 'en' | 'he' = 'en'): string {
  if (!at || !Number.isFinite(at)) return '';
  const d = new Date(at);
  const cur = new Date(now);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(cur) - startOfDay(d)) / 86400_000);
  const hhmm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (diffDays === 0) return `${lang === 'he' ? 'היום' : 'Today'} · ${hhmm}`;
  if (diffDays === 1) return `${lang === 'he' ? 'אתמול' : 'Yesterday'} · ${hhmm}`;
  const locale = lang === 'he' ? 'he-IL' : 'en-GB';
  if (diffDays > 1 && diffDays < 7) {
    const day = d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} · ${hhmm}`;
  }
  const sameYear = d.getFullYear() === cur.getFullYear();
  const datePart = d.toLocaleDateString(locale, sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
  return `${datePart} · ${hhmm}`;
}

/**
 * Formats an ISO YYYY-MM-DD due date cleanly: "Today" / "היום", "Tomorrow" / "מחר", or "Fri, 12 Dec".
 */
export function formatDueDate(ymd?: string, now = Date.now(), lang: 'en' | 'he' = 'en'): string {
  if (!ymd) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const cur = new Date(now);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOfDay(d) - startOfDay(cur)) / 86400_000);
  if (diff === 0) return lang === 'he' ? 'היום' : 'Today';
  if (diff === 1) return lang === 'he' ? 'מחר' : 'Tomorrow';
  const locale = lang === 'he' ? 'he-IL' : 'en-GB';
  return `${d.toLocaleDateString(locale, { weekday: 'short' })}, ${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`;
}

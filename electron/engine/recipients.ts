/**
 * Who a message goes to. A message for "Dani" must reach Dani's number, never a default one: the model
 * looks the person up in the contacts first and sends to the number or address it found. Pure, tested.
 */

export type RecipientKind = 'missing' | 'self' | 'address' | 'name';

const SELF = /^(?:me|myself|self|to me|my (?:own )?(?:number|phone|chat)|אני|לי|אליי|אלי|לעצמי|עצמי)$/i;

/** whatsapp: a phone number or a WhatsApp chat id; email: an address */
export function classifyRecipient(to: unknown, channel: 'whatsapp' | 'email'): RecipientKind {
  const s = String(to ?? '').trim();
  if (!s) return 'missing';
  if (SELF.test(s)) return 'self';
  if (channel === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? 'address' : 'name';
  if (/@(?:s\.whatsapp\.net|g\.us|c\.us)$/i.test(s)) return 'address';
  const digits = s.replace(/[\s\-().]/g, '');
  return /^\+?\d{7,15}$/.test(digits) ? 'address' : 'name';
}

export function recipientNote(kind: 'missing' | 'name' | 'self-unset', channel: 'whatsapp' | 'email', name: string, he: boolean): string {
  const app = channel === 'whatsapp' ? 'WhatsApp' : he ? 'המייל' : 'the email';
  if (kind === 'missing') return he ? `למי לשלוח את ${app}? תן שם מאנשי הקשר או מספר.` : `Who should ${app} go to? Give a contact's name or a number.`;
  if (kind === 'self-unset') return he ? 'אין מספר ברירת מחדל שלך בהגדרות WhatsApp, אז לא אשלח. תן מספר.' : "There's no default number of yours in the WhatsApp settings, so I won't send it. Give a number.";
  return he
    ? `לא מצאתי ל"${name}" ${channel === 'email' ? 'כתובת מייל' : 'מספר'} בטוח, אז לא הכנתי את ההודעה. תן לי את ה${channel === 'email' ? 'כתובת' : 'מספר'}.`
    : `I couldn't find a sure ${channel === 'email' ? 'email address' : 'number'} for "${name}", so I didn't prepare the message. Give me the ${channel === 'email' ? 'address' : 'number'}.`;
}

/** Email addresses written in any text (a message, a contact card, a tool result) */
export function emailsIn(text: unknown): string[] {
  const s = typeof text === 'string' ? text : JSON.stringify(text ?? '');
  return [...new Set((s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map((a) => a.toLowerCase()))];
}

/** Domains reserved for examples and tests (RFC 2606 / 6761): a model that made up an address used one */
export function isReservedEmail(address: string): boolean {
  const domain = address.trim().toLowerCase().split('@')[1] || '';
  return /(^|\.)example\.(com|net|org)$/.test(domain) || /\.(test|invalid|example|localhost|local)$/.test(domain) || /^(domain|email|mail|yourdomain|company)\.com$/.test(domain);
}

/** The addresses of a send / draft (to and cc), one by one */
export function addressList(v: unknown): string[] {
  return (Array.isArray(v) ? v : String(v ?? '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean);
}

/**
 * Which address the model may write to. Only one the user typed, or one a tool showed in this answer
 * (a contact found, a mail read). Anything else, an example.com one above all, is made up.
 * Returns the first address that isn't allowed, or null.
 */
export function madeUpAddress(addresses: string[], trusted: Set<string>): string | null {
  for (const a of addresses) {
    if (!/@/.test(a)) continue;
    if (!trusted.has(a.toLowerCase())) return a;
  }
  return null;
}

export function madeUpNote(address: string, he: boolean): string {
  return isReservedEmail(address)
    ? (he ? `"${address}" היא כתובת לדוגמה, לא אמיתית, אז לא הכנתי את המייל. תן לי את הכתובת הנכונה.` : `"${address}" is an example address, not a real one, so I didn't prepare the email. Give me the right address.`)
    : (he ? `את "${address}" לא כתבת ולא מצאתי באנשי הקשר, אז לא הכנתי את המייל. תן לי את הכתובת או שם מאנשי הקשר.` : `"${address}" isn't in your message or your contacts, so I didn't prepare the email. Give me the address, or a contact's name.`);
}

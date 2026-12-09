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

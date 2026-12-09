/**
 * A reminder in the chat: the one Hollo just set (with a way to cancel it) and the one that came due.
 */
import React, { useState } from 'react';
import { BellRing, Clock, Loader2, X } from 'lucide-react';
import type { ChatMessage } from '../../types/hollo';
import { repeatText, whenText } from '../../../electron/engine/reminders';
import '../../styles/reminders.css';

const HE = /[֐-׿]/;

export const ReminderCard: React.FC<{ reminder: NonNullable<ChatMessage['reminder']>; live?: boolean }> = ({ reminder, live }) => {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const he = HE.test(reminder.text);
  const due = reminder.status === 'due';
  const cancel = async () => {
    setBusy(true);
    try {
      const r = await window.hollo?.executeConnector('reminders', 'cancel_reminder', { id: reminder.id });
      setNote(r?.ok ? (he ? 'בוטלה' : 'Cancelled') : r?.summary || '');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rem-card" data-due={due ? 'true' : undefined} data-cancelled={note && !busy ? 'true' : undefined} dir={he ? 'rtl' : 'ltr'}>
      <span className="rem-card__glyph" aria-hidden>{due ? <BellRing size={18} strokeWidth={1.7} /> : <Clock size={18} strokeWidth={1.7} />}</span>
      <span className="rem-card__copy">
        <span className="rem-card__kicker">{due ? (he ? 'תזכורת' : 'Reminder') : reminder.repeat ? (he ? 'תזכורת חוזרת נקבעה' : 'Repeating reminder set') : (he ? 'תזכורת נקבעה' : 'Reminder set')}</span>
        <b dir="auto">{reminder.text}</b>
        <span className="rem-card__when">{reminder.repeat && !due ? `${repeatText(reminder.repeat, reminder.at, he)} · ${he ? 'הבאה' : 'next'} ${whenText(reminder.at, he)}` : whenText(reminder.at, he)}{reminder.eventAt ? (he ? ` · האירוע ב־${hm(reminder.eventAt)}` : ` · event at ${hm(reminder.eventAt)}`) : ''}</span>
      </span>
      {!due && live !== false && !note && (
        <button type="button" className="rem-card__cancel" disabled={busy} onClick={() => void cancel()} aria-label={he ? 'לבטל את התזכורת' : 'Cancel reminder'} title={he ? 'לבטל' : 'Cancel'}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <X size={15} />}
        </button>
      )}
      {note && <span className="rem-card__note">{note}</span>}
    </div>
  );
};

function hm(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

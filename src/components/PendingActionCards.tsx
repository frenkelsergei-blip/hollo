import React, { useState } from 'react';
import { Lock, Check, Loader2, AlertCircle, Ban } from 'lucide-react';
import { ChatMessage } from '../types/hollo';
import { Button } from './ui';
import { CodingJobCard } from './CodingJobCard';

/** "Yes, send" from "Send a Telegram message" — the confirm button names the action. */
function yesLabel(label: string): string {
  const verb = label.trim().split(/\s+/)[0] || '';
  return /^[a-z]+$/i.test(verb) && verb.length < 14 ? `Yes, ${verb.toLowerCase()}` : 'Yes, go ahead';
}

/** Approve / cancel cards for actions Hollo wants to take on the user's behalf (sending messages etc.). */
export const PendingActionCards: React.FC<{ message: ChatMessage; conversationId: string }> = ({ message, conversationId }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const actions = message.pendingActions || [];
  if (actions.length === 0 && !message.codingJob) return null;

  const resolve = async (actionId: string, approve: boolean) => {
    setBusy(actionId);
    setError('');
    try {
      await window.hollo?.resolveAction(conversationId, message.id, actionId, approve);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your decision. Try again.');
    } finally {
      setBusy(null);
    }
  };

  if (actions.length === 0 && message.codingJob) return <CodingJobCard job={message.codingJob} compact />;

  return (
    <div className="orion-confirm-list">
      {error && <p className="orion-confirm__note" role="alert">{error}</p>}
      {actions.map((a) => {
        const pending = a.status === 'pending';
        const tone = a.status === 'done' ? 'sage' : a.status === 'error' ? 'rose' : a.status === 'cancelled' ? '' : 'rose';
        const Icon = a.status === 'done' ? Check : a.status === 'error' ? AlertCircle : a.status === 'cancelled' ? Ban : a.status === 'running' ? Loader2 : Lock;
        const title = pending
          ? `${a.label.replace(/[.?]$/, '')}?`
          : a.status === 'done'
          ? `Done · ${a.label}`
          : a.status === 'error'
          ? `Couldn’t finish · ${a.label}`
          : a.status === 'cancelled'
          ? `Cancelled · ${a.label}`
          : `Working · ${a.label}`;
        return (
          <div key={a.id} className={`orion-confirm${pending ? ' is-pending' : ''}`}>
            <span className={`orion-confirm__glyph ${tone ? `is-${tone}` : ''}`} aria-hidden>
              <Icon size={17} strokeWidth={1.6} className={a.status === 'running' ? 'animate-spin' : undefined} />
            </span>
            <div className="orion-confirm__body">
              <strong dir="auto">{title}</strong>
              {a.preview && (
                <pre dir="auto" className="orion-confirm__preview orion-scroll">
                  {a.preview}
                </pre>
              )}
              {a.result && !pending && (
                <p dir="auto" className="orion-confirm__note">
                  {a.result}
                </p>
              )}
              {pending && (
                <div className="orion-confirm__buttons">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy !== null}
                    icon={busy === a.id ? <Loader2 className="w-3 h-3 animate-spin" /> : undefined}
                    onClick={() => resolve(a.id, true)}
                  >
                    {yesLabel(a.label)}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => resolve(a.id, false)}>
                    No
                  </Button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

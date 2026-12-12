import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, Mail, RefreshCw, X } from 'lucide-react';
import type { HolloAppState } from '../types/hollo';
import { Button } from './ui';
import { InboxEmpty } from './PrivateInboxCard';
import { formatInboxDateTime } from '../../electron/engine/inboxFormat';
import { mailNeedsYou, mailRelevant, skippedLine, type MailItem } from '../../electron/engine/mailTriage';
import { localDay } from '../utils/brief';
import { assistantNameOf } from '../utils/assistantName';
import { useI18n } from '../i18n';

const ACCOUNT_LABEL: Record<MailItem['account'], string> = { apple: 'Mail', outlook: 'Outlook', gmail: 'Gmail' };

/** How many emails need you now (for badges) */
export function mailNeedsCount(state: HolloAppState | null | undefined): number {
  return state?.privacy?.mailInbox ? mailNeedsYou(state.mailInbox?.items || []).length : 0;
}

const MailRow: React.FC<{ item: MailItem; busy: boolean; lang: 'en' | 'he'; onAct: (item: MailItem, action: 'done' | 'dismiss') => void }> = ({ item, busy, lang, onAct }) => (
  <li className="reply-row mail-row" data-verdict={item.verdict}>
    <div className="reply-row__main">
      <span className="reply-row__src mail-row__glyph" aria-label={item.verdict === 'reply' ? 'Waiting for your reply' : item.verdict === 'important' ? 'Important' : 'Email'}>
        {item.verdict === 'important' ? <AlertCircle size={13} strokeWidth={2} /> : <Mail size={13} strokeWidth={2} />}
      </span>
      <span className="reply-row__text">
        <strong dir="auto">{item.from}</strong>
        <span dir="auto">{item.why || item.subject}</span>
      </span>
      <time dateTime={new Date(item.at).toISOString()} title={`${ACCOUNT_LABEL[item.account]} · ${new Date(item.at).toLocaleString()}`}>{formatInboxDateTime(item.at, Date.now(), lang)}</time>
    </div>
    <button type="button" className="reply-row__done" disabled={busy} onClick={() => onAct(item, 'done')} aria-label={`Mark the email from ${item.from} as handled`} title="Handled">
      <Check size={15} strokeWidth={2} />
    </button>
    <button type="button" className="reply-row__done mail-row__dismiss" disabled={busy} onClick={() => onAct(item, 'dismiss')} aria-label="Not important" title="Not important">
      <X size={14} strokeWidth={2} />
    </button>
  </li>
);

/**
 * Email in "Needs you": only what waits for your reply or is important; the noise is one line
 * ("Skipped today: 14 newsletters…"). Off until you turn it on (it reads your mail, on this computer).
 */
export const MailNeeds: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const on = Boolean(state.privacy?.mailInbox);
  const box = state.mailInbox;
  const needs = useMemo(() => mailNeedsYou(box?.items || []), [box]);
  const fyi = useMemo(() => (box?.items || []).filter((i) => i.verdict === 'fyi' && mailRelevant(i)).sort((a, b) => b.at - a.at), [box]);
  const he = /[֐-׿]/.test(needs.map((n) => n.why || '').join(''));
  const skipped = box?.skipped?.date === localDay() ? skippedLine(box.skipped.counts, he) : '';
  const accounts = Object.entries(box?.accounts || {}) as Array<[MailItem['account'], { status: string; detail: string; checkedAt: number }]>;
  const failed = accounts.filter(([, a]) => a.status === 'error');
  const checkedAt = Math.max(0, ...accounts.map(([, a]) => a.checkedAt || 0));

  const act = async (item: MailItem, action: 'done' | 'dismiss') => {
    setBusy(item.id);
    try {
      await window.hollo?.mailAction?.(item.id, action);
    } finally {
      setBusy(null);
    }
  };
  const check = async () => {
    setChecking(true);
    try {
      await window.hollo?.mailScan?.();
    } finally {
      setChecking(false);
    }
  };

  const isRemote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const needsAutomationGrant = failed.some(([, a]) => /Automation|Mail didn't answer/i.test(a.detail));

  if (!on) {
    return (
      <section className="needs-block mail-needs mail-needs--off">
        <InboxEmpty
          icon={Mail}
          title="Add your email"
          detail={`${assistantNameOf(state)} reads your newest mail on this computer (Mail or Outlook, and Gmail if it’s connected) and shows only what waits for your reply or is important. Newsletters, deals and codes are skipped. Read by a local model, nothing is sent.`}
        >
          <Button variant="primary" onClick={() => void window.hollo?.updateMessagePreferences?.({ mailInbox: true })}>
            {t('Turn on smart inbox')}
          </Button>
        </InboxEmpty>
      </section>
    );
  }

  return (
    <section className="needs-block mail-needs">
      <div className="needs-block__head">
        <div className="needs-block__title">
          <Mail size={15} strokeWidth={1.9} />
          <h2>{t('Email')}</h2>
          <span className="needs-count">{needs.length}</span>
          <small>{t('Waiting for your reply')}</small>
        </div>
        <Button size="sm" variant="ghost" disabled={checking} onClick={() => void check()} title={checkedAt ? `Checked ${new Date(checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : t('Check now')}>
          {checking ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} strokeWidth={1.8} />} {t('Check now')}
        </Button>
      </div>
      {needs.length > 0 ? (
        <ul className="reply-list">
          {needs.map((item) => <MailRow key={item.id} item={item} busy={busy === item.id} lang={lang} onAct={(it, a) => void act(it, a)} />)}
        </ul>
      ) : (
        <p className="mail-needs__empty">{accounts.length ? t('No email needs you right now.') : t('Checking your mail…')}</p>
      )}
      {skipped && <p className="mail-needs__skipped" dir="auto">{skipped}</p>}
      {failed.length > 0 && (
        <div className="needs-error" style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
          <span>{failed.map(([k, a]) => `${ACCOUNT_LABEL[k]}: ${a.detail}`).join(' · ')}</span>
          {needsAutomationGrant && !isRemote && (
            <Button size="sm" variant="soft" onClick={() => void window.hollo?.openAutomationSettings?.()}>
              {t('Open Automation settings')}
            </Button>
          )}
        </div>
      )}
      {fyi.length > 0 && (
        <details className="needs-older">
          <summary>{t('Also arrived')} ({fyi.length})</summary>
          <ul className="reply-list">
            {fyi.slice(0, 30).map((item) => <MailRow key={item.id} item={item} busy={busy === item.id} lang={lang} onAct={(it, a) => void act(it, a)} />)}
          </ul>
        </details>
      )}
    </section>
  );
};

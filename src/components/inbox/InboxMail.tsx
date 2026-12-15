import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, Mail, RefreshCw, Trash2, X } from 'lucide-react';
import type { HolloAppState } from '../../types/hollo';
import { formatInboxDateTime } from '../../../electron/engine/inboxFormat';
import { mailNeedsYou, mailRelevant, skippedLine, type MailItem } from '../../../electron/engine/mailTriage';
import { localDay } from '../../utils/brief';
import { useI18n } from '../../i18n';
import { Avatar, SectionLabel, SourceTag, Swipe } from './InboxBits';

/**
 * Email in Inbox → For you, drawn like every other source: a section label, the same rows, and
 * "Also arrived" folded like "Older", with one "Clear all". In All it shows only when there is something;
 * under the Email filter it always shows, and says so when nothing needs you.
 */

const ACCOUNT_LABEL: Record<MailItem['account'], string> = { apple: 'Mail', outlook: 'Outlook', gmail: 'Gmail' };

const MailRow: React.FC<{ item: MailItem; busy: boolean; onAct: (item: MailItem, action: 'done' | 'dismiss') => void }> = ({ item, busy, onAct }) => {
  const { t, lang } = useI18n();
  const stamp = formatInboxDateTime(item.at, Date.now(), lang);
  const full = `${ACCOUNT_LABEL[item.account]} · ${new Date(item.at).toLocaleString()}`;
  const line = item.why || item.subject;
  return (
    <Swipe label={t('Remove')} disabled={busy} onSwipe={() => onAct(item, 'dismiss')}>
      <div className="ib-row" data-verdict={item.verdict}>
        <Avatar name={item.from} />
        <div className="ib-row__body">
          <div className="ib-row__t1">
            <bdi>{item.from}</bdi>
            <SourceTag source="mail" />
            {item.verdict === 'important' && <AlertCircle size={13} aria-label={t('Important')} />}
            {stamp && <time className="ib-time" dateTime={new Date(item.at).toISOString()} title={full}>{stamp}</time>}
          </div>
          {item.subject && item.why && <div className="ib-row__t3" dir="auto"><bdi>{item.subject}</bdi></div>}
          {line && <div className="ib-row__t2" dir="auto"><bdi>{line}</bdi></div>}
        </div>
        <div className="ib-row__acts">
          <button type="button" className="ib-icon" disabled={busy} onClick={() => onAct(item, 'done')} title={t('Handled')} aria-label={t('Handled')}>
            <Check size={16} />
          </button>
          <button type="button" className="ib-icon" disabled={busy} onClick={() => onAct(item, 'dismiss')} title={t('Not important')} aria-label={t('Not important')}>
            <X size={16} />
          </button>
        </div>
      </div>
    </Swipe>
  );
};

/** How many emails the section would show (needs + also arrived), so All can leave it out when empty */
export function mailSectionCount(state: HolloAppState): number {
  const items = state.mailInbox?.items || [];
  return mailNeedsYou(items).length + items.filter((i) => i.verdict === 'fyi' && mailRelevant(i)).length;
}

export const InboxMail: React.FC<{ state: HolloAppState; alwaysShow: boolean }> = ({ state, alwaysShow }) => {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const box = state.mailInbox;
  const needs = useMemo(() => mailNeedsYou(box?.items || []), [box]);
  const fyi = useMemo(() => (box?.items || []).filter((i) => i.verdict === 'fyi' && mailRelevant(i)).sort((a, b) => b.at - a.at), [box]);
  const he = /[֐-׿]/.test(needs.map((n) => n.why || '').join(''));
  const skipped = box?.skipped?.date === localDay() ? skippedLine(box.skipped.counts, he) : '';
  const accounts = Object.entries(box?.accounts || {}) as Array<[MailItem['account'], { status: string; detail: string; checkedAt: number }]>;
  const failed = accounts.filter(([, a]) => a.status === 'error');
  const isRemote = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);

  if (!alwaysShow && !needs.length && !fyi.length && !failed.length) return null;

  const act = async (item: MailItem, action: 'done' | 'dismiss') => {
    setBusy(item.id);
    try {
      await window.hollo?.mailAction?.(item.id, action);
    } finally {
      setBusy(null);
    }
  };
  const clearAll = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      for (const item of fyi) await window.hollo?.mailAction?.(item.id, 'dismiss');
    } finally {
      setClearing(false);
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

  return (
    <section className="ib-section">
      <SectionLabel
        icon={<Mail size={15} />}
        label={t('Email')}
        note={skipped || undefined}
        action={
          <button type="button" className="ib-link" disabled={checking} onClick={() => void check()}>
            {checking ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {t('Check now')}
          </button>
        }
      />
      {needs.map((item) => <MailRow key={item.id} item={item} busy={busy === item.id} onAct={(it, a) => void act(it, a)} />)}
      {!needs.length && (
        <div className="ib-note">{accounts.length ? t('No email needs you right now.') : t('Checking your mail…')}</div>
      )}
      {failed.length > 0 && (
        <div className="ib-note ib-blocked" role="alert">
          <span>{failed.map(([k, a]) => `${ACCOUNT_LABEL[k]}: ${a.detail}`).join(' · ')}</span>
          {failed.some(([, a]) => /Automation/i.test(a.detail)) && !isRemote && (
            <button type="button" className="ib-btn ib-btn--pri" onClick={() => void window.hollo?.openAutomationSettings?.()}>
              {t('Open Automation settings')}
            </button>
          )}
        </div>
      )}
      {fyi.length > 0 && (
        <details className="ib-older">
          <summary>
            {t('Also arrived')} ({fyi.length})
            <button
              type="button"
              className="ib-link ib-older__clear"
              disabled={clearing}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); void clearAll(); }}
            >
              {clearing ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} {t('Clear all')}
            </button>
          </summary>
          {fyi.slice(0, 30).map((item) => <MailRow key={item.id} item={item} busy={busy === item.id || clearing} onAct={(it, a) => void act(it, a)} />)}
        </details>
      )}
    </section>
  );
};

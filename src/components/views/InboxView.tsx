import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Lock, RefreshCw } from 'lucide-react';
import type { HolloAppState, NavView } from '../../types/hollo';
import { Page } from '../ui';
import { FilesTab, useChatFiles } from '../inbox/InboxFiles';
import { InboxForYou } from '../inbox/InboxForYou';
import { InboxFollowing } from '../inbox/InboxFollowing';
import { pendingInbox } from '../PrivateInboxCard';
import { mailNeedsCount } from '../MailNeeds';
import { type InboxTab, takeRequestedInboxTab } from '../../utils/inboxTab';
import {
  collectTrackedInboxEntries,
  discoverInboxSources,
  filterByInboxLayers,
  inboxCategoriesKicker,
} from '../../../electron/engine/inboxSources';
import { useI18n } from '../../i18n';
import '../../styles/usage.css';
import '../../styles/inbox.css';

/**
 * Core Inbox: one unified, source-agnostic hub for messages, email, tracked feeds, files,
 * and routine updates from any connected service — with per-source visibility layers
 * (just like Calendar layers).
 *
 *  For you   unified feed across all visible sources, with dynamic source filters & layers
 *  Files     photos and documents from your chats
 *  Sources   layers (what shows in Inbox), followed conversations, and tracked feeds/watches
 */

export const InboxView: React.FC<{ state: HolloAppState; onNavigate: (v: NavView) => void; initialTab?: InboxTab; onOpenChat?: () => void }> = ({ state, onNavigate, initialTab, onOpenChat }) => {
  const { t, lang } = useI18n();
  const isHe = lang === 'he';
  const [tab, setTab] = useState<InboxTab>(() => takeRequestedInboxTab() || initialTab || 'foryou');
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  const files = useChatFiles(state);
  const cfg = files.view?.config;
  const [looking, setLooking] = useState(false);
  const p = state.privacy;

  const sources = useMemo(() => discoverInboxSources(state), [state]);
  const kicker = useMemo(() => inboxCategoriesKicker(sources, lang), [sources, lang]);
  const connectedCount = useMemo(() => sources.filter((s) => s.connected).length, [sources]);
  const totalFollowed = useMemo(() => {
    const chatIds = new Set([...(p?.importantChats || []), ...(p?.watchedGroups || []), ...(p?.pickChannels || [])]);
    for (const [id, m] of Object.entries(cfg?.perChat || {})) if (m !== 'off') chatIds.add(id);
    const chatsCount = (state.inbox?.chats || []).filter((c) => chatIds.has(c.id)).length;
    const nonChatCount = sources.filter((s) => s.category !== 'messages' && s.category !== 'mail').reduce((sum, s) => sum + s.followedCount, 0);
    return chatsCount + nonChatCount;
  }, [p, cfg, state.inbox?.chats, sources]);

  const waitingFiles = (files.view?.items || []).filter((i) => i.status === 'new').length;
  const visibleMessages = filterByInboxLayers(pendingInbox(state), p?.hiddenSources).length;
  const mailVisible = !(p?.hiddenSources || []).includes('mail');
  const trackedCount = collectTrackedInboxEntries(state).length;
  const forYouCount = visibleMessages + (mailVisible ? mailNeedsCount(state) : 0) + trackedCount;

  const lookNow = async () => {
    setLooking(true);
    try {
      await window.hollo?.inboxScan?.();
      if (p?.mailInbox) await window.hollo?.mailScan?.();
      if (files.view?.active) await files.run('scan', 'scan');
    } finally {
      setLooking(false);
    }
  };

  const tabs: Array<[InboxTab, string, number]> = [
    ['foryou', t('For you'), forYouCount],
    ['files', t('Files'), waitingFiles],
    ['following', isHe ? 'מקורות ומעקבים' : 'Sources', totalFollowed],
  ];

  return (
    <Page wide className="inbox-page">
      <header className="usg-head inbox-head">
        <div>
          <span className="usg-kicker">{kicker}</span>
          <h2>{t('Inbox')}</h2>
        </div>
        <div className="inbox-head__btns">
          <span className="ib-lock" title={t('Read by your local model on this computer only')}>
            <Lock size={15} strokeWidth={1.7} /> {t('Read on this computer')}
          </span>
          {connectedCount > 0 && (
            <button type="button" className="ib-btn" disabled={looking} onClick={() => void lookNow()}>
              {looking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {t('Look now')}
            </button>
          )}
        </div>
      </header>
      {files.note && <p className="ib-note" dir="auto">{files.note}</p>}

      <div className="ib-tabs" role="tablist" aria-label={t('Inbox')}>
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? '' : undefined} onClick={() => setTab(id)}>
            {label}{n > 0 && <small>{n}</small>}
          </button>
        ))}
      </div>

      {tab === 'foryou' && <InboxForYou state={state} onNavigate={onNavigate} files={files} onOpenFiles={() => setTab('files')} onOpenFollowing={() => setTab('following')} />}
      {tab === 'files' && <FilesTab state={state} files={files} onOpenFollowing={() => setTab('following')} />}
      {tab === 'following' && <InboxFollowing state={state} files={files} onOpenChat={onOpenChat} onOpenSettings={() => onNavigate('messages_settings')} onOpenConnections={() => onNavigate('connections')} />}
    </Page>
  );
};

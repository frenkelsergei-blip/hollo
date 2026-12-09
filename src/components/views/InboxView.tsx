import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Lock, RefreshCw } from 'lucide-react';
import type { HolloAppState, NavView } from '../../types/hollo';
import { Page } from '../ui';
import { NeedsView } from './NeedsView';
import { InboxFollowing, type FilesControl } from '../settings/PrivateSettings';
import { FilesForYou, FilesTab, useChatFiles, useFilesModeOf } from '../inbox/InboxFiles';
import { pendingInbox } from '../PrivateInboxCard';
import { mailNeedsCount } from '../MailNeeds';
import { type InboxTab, takeRequestedInboxTab } from '../../utils/inboxTab';
import '../../styles/usage.css';
import '../../styles/inbox.css';

/**
 * Inbox (a plugin): your WhatsApp and Telegram in one place. It used to be two plugins, Needs you
 * and Chat files, that read the same chats with settings of their own; now one list of chats says
 * what to follow in each and what happens to its files.
 *
 *  For you    who waits for your reply, dates from groups, deals, files (and what looked important
 *             in chats you don't follow)
 *  Files      what waits to be kept, what was kept, and the settings for all chats
 *  Following  every chat: what to follow it for, and its files (Auto-save / Ask me / Off)
 */

export const InboxView: React.FC<{ state: HolloAppState; onNavigate: (v: NavView) => void; initialTab?: InboxTab; onOpenChat?: () => void }> = ({ state, onNavigate, initialTab, onOpenChat }) => {
  const [tab, setTab] = useState<InboxTab>(() => takeRequestedInboxTab() || initialTab || 'foryou');
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  const files = useChatFiles(state);
  const cfg = files.view?.config;
  const modeOf = useFilesModeOf(state, cfg);
  const [looking, setLooking] = useState(false);
  const p = state.privacy;
  const apps = [p?.whatsappEnabled && 'WhatsApp', p?.telegramEnabled && 'Telegram'].filter(Boolean) as string[];

  const waitingFiles = (files.view?.items || []).filter((i) => i.status === 'new').length;
  const messages = pendingInbox(state).length + mailNeedsCount(state);
  const following = useMemo(() => {
    const ids = new Set([...(p?.importantChats || []), ...(p?.watchedGroups || []), ...(p?.pickChannels || [])]);
    for (const [id, m] of Object.entries(cfg?.perChat || {})) if (m !== 'off') ids.add(id);
    return (state.inbox?.chats || []).filter((c) => ids.has(c.id)).length;
  }, [p, cfg, state.inbox?.chats]);
  const dayAgo = Date.now() - 86400000;
  const hasFiles = Boolean(files.view?.active) && (waitingFiles > 0 || (files.view?.items || []).some((i) => i.status === 'kept' && i.auto && (i.decidedAt || 0) > dayAgo));

  const filesControl: FilesControl | undefined = cfg?.on && files.view?.inboxOn
    ? {
        modeOf,
        ownOf: (id) => cfg.perChat?.[id],
        set: (chat, mode) => void files.run(`m-${chat.id}`, 'setChatMode', { chatId: chat.id, mode }),
        busy: files.busy.startsWith('m-'),
        whatsappHere: files.view.whatsappHere,
      }
    : undefined;

  const lookNow = async () => {
    setLooking(true);
    try {
      await window.hollo?.inboxScan?.();
      if (files.view?.active) await files.run('scan', 'scan');
    } finally {
      setLooking(false);
    }
  };

  const tabs: Array<[InboxTab, string, number]> = [
    ['foryou', 'For you', messages],
    ['files', 'Files', waitingFiles],
    ['following', 'Following', following],
  ];

  return (
    <Page wide className="inbox-page">
      <header className="usg-head inbox-head">
        <div>
          <span className="usg-kicker">{['Plugin', ...apps].join(' · ')}</span>
          <h2>Inbox</h2>
        </div>
        <div className="inbox-head__btns">
          <span className="needs-privacy" title="Read by your local model on this computer only">
            <Lock size={15} strokeWidth={1.7} /> Read on this computer
          </span>
          {apps.length > 0 && (
            <button type="button" className="usg-btn usg-btn--ghost" disabled={looking} onClick={() => void lookNow()}>
              {looking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Look now
            </button>
          )}
        </div>
      </header>
      {files.note && tab !== 'following' && <p className="usg-note" dir="auto">{files.note}</p>}

      <div className="usg-seg inbox-tabs" role="tablist" aria-label="Inbox">
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? '' : undefined} onClick={() => setTab(id)}>
            {label}{n > 0 && <small>{n}</small>}
          </button>
        ))}
      </div>

      {tab === 'foryou' && (
        <NeedsView
          state={state}
          onNavigate={onNavigate}
          embedded
          hasFiles={hasFiles}
          onOpenFollowing={() => setTab('following')}
          filesSlot={<FilesForYou state={state} files={files} onOpenFiles={() => setTab('files')} />}
        />
      )}
      {tab === 'files' && <FilesTab state={state} files={files} onOpenFollowing={() => setTab('following')} />}
      {tab === 'following' && <InboxFollowing state={state} onOpenChat={onOpenChat} files={filesControl} onOpenSettings={() => onNavigate('messages_settings')} />}
    </Page>
  );
};

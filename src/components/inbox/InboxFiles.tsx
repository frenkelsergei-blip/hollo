import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileText, Film, FolderOpen, Image as ImageIcon, Loader2, MoreHorizontal, Plus, Smartphone, Sparkles, X } from 'lucide-react';
import type { ChatFileItem, ChatFilesConfig, ChatFilesMode, ChatFilesState, ChatFileKind } from '../../../electron/engine/chatFiles';
import type { HolloAppState } from '../../types/hollo';
import { bytesText } from '../views/ComputerView';
import { Avatar, SectionLabel, SourceTag, Swipe } from './InboxBits';
import { useIsPhone } from '../../hooks/useIsPhone';
import { ResponsiveMenu } from '../ui';
import '../../styles/usage.css';

/**
 * Inbox → Files: photos and documents people sent on WhatsApp and Telegram. Each chat's Files setting
 * (Inbox → Following) says Auto-save, Ask me or Off; chats you don't follow bring up only files that
 * look important. The engine is electron/engine/chatFiles.ts; reading the chats is
 * private/chatFilesRunner.ts, behind the one check in engine/inboxAccess.ts.
 */

type Cfg = Required<Omit<ChatFilesConfig, 'folder'>> & { folder?: string };
export type FilesView = ChatFilesState & { folder: string; config: Cfg; active: boolean; inboxOn: boolean; readOff?: string; whatsappHere: boolean; result?: string; error?: string };

const call = (op: string, arg?: unknown) => (window.hollo?.chatFiles ? window.hollo.chatFiles(op, arg) : Promise.resolve(null));
export const onPhone = () => Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
const when = (t: number) => {
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
};
const appLabel = (s: ChatFileItem['source']) => (s === 'whatsapp' ? 'WhatsApp' : 'Telegram');
const KindIcon: React.FC<{ kind: ChatFileItem['kind']; size?: number }> = ({ kind, size = 20 }) => (kind === 'photo' ? <ImageIcon size={size} /> : kind === 'video' ? <Film size={size} /> : <FileText size={size} />);

/** The files list and its settings, shared by the For you and Files tabs */
export function useChatFiles(state: HolloAppState) {
  const [view, setView] = useState<FilesView | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const noteTimer = useRef<number | undefined>(undefined);
  const load = useCallback(async () => setView((await call('state')) as FilesView | null), []);
  useEffect(() => { void load(); }, [load, state.chatFiles, state.connectorConfigs?.chat_files]);
  const run = async (label: string, op: string, arg?: unknown) => {
    setBusy(label);
    try {
      const r = (await call(op, arg)) as FilesView | null;
      if (r) {
        setView(r);
        setNote(r.error || r.result || '');
      }
      window.clearTimeout(noteTimer.current);
      // Keep permission/error messages visible longer so the user can read and click Open Full Disk Access
      const duration = r?.error || /Full Disk Access|blocked/i.test(r?.result || '') ? 15000 : 6000;
      noteTimer.current = window.setTimeout(() => setNote(''), duration);
    } finally {
      setBusy('');
    }
  };
  return { view, busy, note, run };
}
export type ChatFilesApi = ReturnType<typeof useChatFiles>;

const Thumb: React.FC<{ item: ChatFileItem; small?: boolean }> = ({ item, small }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (item.kind !== 'photo' || !(item.localFile || item.savedTo)) return;
    let live = true;
    void call('thumb', item.key).then((r) => live && typeof r === 'string' && setSrc(r));
    return () => { live = false; };
  }, [item.key, item.kind, item.localFile, item.savedTo]);
  return <span className={`ib-thumb${small ? ' ib-thumb--sm' : ''}`} data-kind={item.kind}>{src ? <img src={src} alt="" /> : <KindIcon kind={item.kind} size={small ? 16 : 20} />}</span>;
};

const ModePill: React.FC<{ mode: ChatFilesMode | 'important' }> = ({ mode }) => (
  <span className="ib-mode" data-mode={mode}>{mode === 'auto' ? 'Auto-save' : mode === 'ask' ? 'Ask me' : mode === 'off' ? 'Off' : 'Only important'}</span>
);

/** The "…" menu on a file from a chat you don't follow: follow it for files, or never again */
const NoticedMenu: React.FC<{ item: ChatFileItem; files: ChatFilesApi }> = ({ item, files }) => {
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open || phone) return;
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - 268, r.right - 260)) });
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open, phone]);
  const pick = (mode: ChatFilesMode) => { setOpen(false); void files.run(`m-${item.key}`, 'setChatMode', { chatId: item.chatId, mode }); };
  return (
    <>
      <button ref={btn} type="button" className="ib-icon" aria-haspopup="menu" aria-expanded={open} aria-label="More" onClick={() => setOpen((v) => !v)}><MoreHorizontal size={16} /></button>
      {open && (phone || pos) && createPortal(
        <>
          {!phone && <div className="ib-menu-scrim" onClick={() => setOpen(false)} />}
          <ResponsiveMenu className="ib-menu" title="File options" style={pos ?? undefined} onClose={() => setOpen(false)}>
            <button type="button" role="menuitem" onClick={() => pick('ask')}><Plus size={15} /> Ask me about every file from this chat</button>
            <button type="button" role="menuitem" onClick={() => pick('auto')}><Check size={15} /> Save every file from this chat</button>
            <button type="button" role="menuitem" onClick={() => pick('off')}><X size={15} /> Nothing from this chat again</button>
          </ResponsiveMenu>
        </>,
        document.body,
      )}
    </>
  );
};

/** One waiting file, with Keep and Skip */
const FileRow: React.FC<{ item: ChatFileItem; files: ChatFilesApi; showChat?: boolean; flat?: boolean }> = ({ item: i, files, showChat, flat }) => {
  const onPhoneOnly = i.source === 'whatsapp' && !i.localFile;
  const { busy, run } = files;
  return (
    <Swipe label="Skip" disabled={Boolean(busy)} onSwipe={() => void run(`s-${i.key}`, 'skip', [i.key])}>
    <div className={`ib-row${flat ? ' ib-row--flat' : ''}${i.noticed ? ' ib-row--noticed' : ''}`}>
      <Thumb item={i} />
      <div className="ib-row__body">
        <div className="ib-row__t1"><bdi>{i.name || i.caption || (i.kind === 'photo' ? 'Photo' : i.kind === 'video' ? 'Video' : 'Document')}</bdi></div>
        <div className="ib-row__t2">{showChat && <><bdi>{i.chatName}</bdi> · {appLabel(i.source)} · </>}<bdi>{i.sender}</bdi> · {when(i.at)}{i.size ? ` · ${bytesText(i.size)}` : ''}</div>
        {i.noticed && <div className="ib-why"><Sparkles size={13} /> {i.noticed}</div>}
        {onPhoneOnly && <div className="ib-warn"><Smartphone size={13} /> Only on your phone so far: open this chat in WhatsApp on the Mac to download it.</div>}
      </div>
      <div className="ib-row__acts">
        <button type="button" className="ib-btn" disabled={Boolean(busy) || onPhoneOnly} onClick={() => void run(i.key, 'keep', [i.key])}>
          {busy === i.key ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Keep
        </button>
        <button type="button" className="ib-btn ib-btn--ghost" disabled={Boolean(busy)} onClick={() => void run(`s-${i.key}`, 'skip', [i.key])}>Skip</button>
        {i.noticed && <NoticedMenu item={i} files={files} />}
      </div>
    </div>
    </Swipe>
  );
};

function byChat(items: ChatFileItem[]): ChatFileItem[][] {
  const m = new Map<string, ChatFileItem[]>();
  for (const i of items) m.set(`${i.source}:${i.chatId}`, [...(m.get(`${i.source}:${i.chatId}`) || []), i]);
  return [...m.values()];
}

const countText = (items: ChatFileItem[]) => {
  const n = (k: ChatFileKind) => items.filter((i) => i.kind === k).length;
  return [n('photo') && `${n('photo')} photo${n('photo') === 1 ? '' : 's'}`, n('video') && `${n('video')} video${n('video') === 1 ? '' : 's'}`, n('document') && `${n('document')} document${n('document') === 1 ? '' : 's'}`].filter(Boolean).join(', ');
};

/** Files from the chats you follow: one card per chat, the newest three inside, the rest behind "Show more" */
const ChatGroup: React.FC<{ items: ChatFileItem[]; files: ChatFilesApi; mode: ChatFilesMode | 'important' }> = ({ items, files, mode }) => {
  const [all, setAll] = useState(false);
  const first = items[0];
  const keys = items.map((i) => i.key);
  const keepable = items.filter((i) => !(i.source === 'whatsapp' && !i.localFile)).map((i) => i.key);
  const shown = all ? items : items.slice(0, 3);
  return (
    <div className="ib-group">
      <div className="ib-group__head">
        <Avatar name={first.chatName} size={30} />
        <span className="ib-group__name">
          <strong><bdi>{first.chatName}</bdi></strong>
          <small>{countText(items)} · <SourceTag source={first.source} /> <ModePill mode={mode} /></small>
        </span>
        <span className="ib-row__acts">
          <button type="button" className="ib-btn" disabled={Boolean(files.busy) || !keepable.length} onClick={() => void files.run(`keep-${first.chatId}`, 'keep', keepable)}>
            {files.busy === `keep-${first.chatId}` ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Keep{keepable.length > 1 ? ` ${keepable.length}` : ''}
          </button>
          <button type="button" className="ib-btn ib-btn--ghost" disabled={Boolean(files.busy)} onClick={() => void files.run(`skip-${first.chatId}`, 'skip', keys)}>
            {files.busy === `skip-${first.chatId}` ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />} Skip{items.length > 1 ? ' all' : ''}
          </button>
        </span>
      </div>
      {shown.map((i) => <FileRow key={i.key} item={i} files={files} flat />)}
      {items.length > 3 && (
        <button type="button" className="ib-more" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show ${items.length - 3} more`}</button>
      )}
    </div>
  );
};

const ChatGroups: React.FC<{ groups: ChatFileItem[][]; files: ChatFilesApi; modeOf: (chatId: string) => ChatFilesMode | 'important' }> = ({ groups, files, modeOf }) => (
  <>{groups.map((items) => <ChatGroup key={`${items[0].source}:${items[0].chatId}`} items={items} files={files} mode={modeOf(items[0].chatId)} />)}</>
);

/** The mode a chat has now (the same rule as engine/chatFiles.ts filesModeFor) */
export function useFilesModeOf(state: HolloAppState, cfg: Cfg | undefined) {
  return useMemo(() => {
    const p = state.privacy;
    const followed = new Set([...(p?.importantChats || []), ...(p?.watchedGroups || []), ...(p?.pickChannels || [])]);
    const off = new Set(p?.offChats || []);
    const chats = new Map((state.inbox?.chats || []).map((c) => [c.id, c]));
    return (chatId: string): ChatFilesMode | 'important' => {
      if (off.has(chatId)) return 'off';
      const own = cfg?.perChat?.[chatId];
      if (own) return own;
      if (chats.get(chatId)?.isChannel && !cfg?.channels) return 'off';
      if (followed.has(chatId)) return 'ask';
      return cfg?.others === 'off' ? 'off' : 'important';
    };
  }, [state.privacy, state.inbox?.chats, cfg]);
}

/**
 * For you: the files part, as in the concept. One line per chat you follow (what was saved on its
 * own today, with small pictures; what waits, with Keep all), then what came up from other chats.
 */
export const FilesForYou: React.FC<{ state: HolloAppState; files: ChatFilesApi; onOpenFiles: () => void }> = ({ state, files, onOpenFiles }) => {
  const { view, busy, run } = files;
  const modeOf = useFilesModeOf(state, view?.config);
  const waiting = (view?.items || []).filter((i) => i.status === 'new');
  const followed = byChat(waiting.filter((i) => !i.noticed));
  const noticed = waiting.filter((i) => i.noticed);
  const dayAgo = Date.now() - 86400000;
  const saved = byChat((view?.items || []).filter((i) => i.status === 'kept' && i.auto && (i.decidedAt || 0) > dayAgo));
  if (!view?.active || (!followed.length && !noticed.length && !saved.length)) return null;
  const phone = onPhone();
  return (
    <>
      {(followed.length > 0 || saved.length > 0) && (
        <section className="ib-section">
          <SectionLabel icon={<ImageIcon size={15} />} label="Files from chats you follow" note={`Saved to ${view.folder}`}
            action={<button type="button" className="ib-link" onClick={onOpenFiles}>All files</button>} />
          {saved.map((items) => {
            const newest = Math.max(...items.map((i) => i.at || 0));
            return (
            <div key={`saved-${items[0].chatId}`} className="ib-row ib-row--top">
              <span className="ib-ico"><ImageIcon size={17} /></span>
              <div className="ib-row__body">
                <div className="ib-row__t1"><bdi>{items[0].chatName}</bdi> <ModePill mode="auto" />{newest > 0 && <time className="ib-time" dateTime={new Date(newest).toISOString()}>{when(newest)}</time>}</div>
                <div className="ib-row__t2">{countText(items)} saved today</div>
                <div className="ib-strip">{items.slice(0, 5).map((i) => <Thumb key={i.key} item={i} small />)}{items.length > 5 && <span className="ib-thumb ib-thumb--sm ib-more-n">+{items.length - 5}</span>}</div>
              </div>
              {!phone && <div className="ib-row__acts"><button type="button" className="ib-btn ib-btn--ghost" onClick={() => void call('openFolder')}><FolderOpen size={14} /> Open folder</button></div>}
            </div>
            );
          })}
          {followed.map((items) => {
            const first = items[0];
            const newest = Math.max(...items.map((i) => i.at || 0));
            const keys = items.map((i) => i.key);
            const docs = items.every((i) => i.kind === 'document');
            return (
              <Swipe key={`wait-${first.chatId}`} label="Skip" disabled={Boolean(busy)} onSwipe={() => void run(`skip-${first.chatId}`, 'skip', keys)}>
              <div className="ib-row">
                <span className="ib-ico">{docs ? <FileText size={17} /> : <ImageIcon size={17} />}</span>
                <div className="ib-row__body">
                  <div className="ib-row__t1"><bdi>{first.chatName}</bdi> <ModePill mode={modeOf(first.chatId)} />{newest > 0 && <time className="ib-time" dateTime={new Date(newest).toISOString()}>{when(newest)}</time>}</div>
                  <div className="ib-row__t2">{countText(items)}{docs && items.length <= 3 ? <>: <bdi>{items.map((i) => i.name || 'Document').join(', ')}</bdi></> : ' waiting'}</div>
                </div>
                <div className="ib-row__acts">
                  <button type="button" className="ib-btn" disabled={Boolean(busy)} onClick={() => void run(`keep-${first.chatId}`, 'keep', keys)}><Check size={14} /> Keep {items.length > 1 ? items.length : ''}</button>
                  <button type="button" className="ib-btn ib-btn--ghost" disabled={Boolean(busy)} onClick={() => void run(`skip-${first.chatId}`, 'skip', keys)}>Skip</button>
                </div>
              </div>
              </Swipe>
            );
          })}
        </section>
      )}
      {noticed.length > 0 && (
        <section className="ib-section">
          <SectionLabel
            icon={<Sparkles size={15} />}
            label="Noticed in other chats"
            note="Important files · never ads"
            action={
              <button
                type="button"
                className="ib-link"
                disabled={Boolean(busy)}
                onClick={() => void run('skip-noticed', 'skip', noticed.map((i) => i.key))}
              >
                {busy === 'skip-noticed' ? 'Clearing…' : `Skip all (${noticed.length})`}
              </button>
            }
          />
          {noticed.map((i) => <FileRow key={i.key} item={i} files={files} showChat />)}
        </section>
      )}
    </>
  );
};

const Switch: React.FC<{ on: boolean; label: string; detail?: string; disabled?: boolean; onChange: (on: boolean) => void }> = ({ on, label, detail, disabled, onChange }) => (
  <div className="ib-set">
    <span><b>{label}</b>{detail && <small>{detail}</small>}</span>
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="ib-switch" data-on={on ? '' : undefined} disabled={disabled} onClick={() => onChange(!on)}><i /></button>
  </div>
);

type Sub = 'waiting' | 'kept' | 'settings';

/** Inbox → Files: what waits, what was kept, and the settings for all chats */
export const FilesTab: React.FC<{ state: HolloAppState; files: ChatFilesApi; onOpenFollowing: () => void }> = ({ state, files, onOpenFollowing }) => {
  const { view, busy, run } = files;
  const [sub, setSub] = useState<Sub>('waiting');
  const phone = onPhone();
  const modeOf = useFilesModeOf(state, view?.config);
  const waiting = useMemo(() => (view?.items || []).filter((i) => i.status === 'new'), [view]);
  const kept = useMemo(() => (view?.items || []).filter((i) => i.status === 'kept'), [view]);
  const followedGroups = useMemo(() => byChat(waiting.filter((i) => !i.noticed)), [waiting]);
  const noticed = waiting.filter((i) => i.noticed);
  const cfg = view?.config;
  const setCfg = (patch: Partial<ChatFilesConfig>) => void run('cfg', 'setConfig', patch);

  if (!view) return <p className="ib-muted"><Loader2 size={14} className="animate-spin inline" /> Loading…</p>;
  if (!view.config.on) {
    return (
      <section className="ib-card ib-empty">
        <h3>Keep the files people send you</h3>
        <p>
          Photos and documents from WhatsApp and Telegram, saved to a folder on this computer, sorted by chat. You choose per chat: save them on their own, ask you first, or nothing.
          From chats you don’t follow, only files that look important come up (a form, a ticket, a receipt), never ads or greetings.
          {view.whatsappHere ? ' WhatsApp files come from WhatsApp for Mac.' : ' On this computer it uses Telegram; WhatsApp files can be read on a Mac only.'}
        </p>
        {phone
          ? <p>Turn it on in Inbox → Files on the computer.</p>
          : <button type="button" className="ib-btn ib-btn--pri" disabled={Boolean(busy)} onClick={() => setCfg({ on: true })}><Check size={14} /> Turn on files</button>}
      </section>
    );
  }

  return (
    <div className="ib-feed">
      {view.readOff && <p className="ib-note">{view.readOff}</p>}
      {files.note && (
        <div className="ib-note ib-toast" role="status">
          <span>{files.note}</span>
          {!phone && /Full Disk Access/i.test(files.note) && (
            <button type="button" className="ib-btn ib-btn--pri" onClick={() => void window.hollo?.openFullDiskAccess?.()}>
              Open Full Disk Access
            </button>
          )}
        </div>
      )}
      <div className="ib-filters">
        {([['waiting', 'Waiting', waiting.length], ['kept', 'Kept', kept.length], ['settings', 'Settings', 0]] as Array<[Sub, string, number]>).map(([id, label, n]) => (
          <button key={id} type="button" className="ib-chip" aria-pressed={sub === id} onClick={() => setSub(id)}>{label}{n > 0 && <small>{n}</small>}</button>
        ))}
        {sub === 'waiting' && waiting.length > 1 && (() => {
          const keepableFollowed = waiting.filter((i) => !i.noticed && !(i.source === 'whatsapp' && !i.localFile));
          return (
            <div className="ib-filters__acts">
              {keepableFollowed.length > 1 && (
                <button type="button" className="ib-btn" disabled={Boolean(busy)} onClick={() => void run('all-keep', 'keep', keepableFollowed.map((i) => i.key))}>
                  {busy === 'all-keep' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Keep all {keepableFollowed.length}
                </button>
              )}
              <button type="button" className="ib-btn ib-btn--ghost" disabled={Boolean(busy)} onClick={() => void run('all-skip', 'skip', waiting.map((i) => i.key))}>
                {busy === 'all-skip' ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />} Skip all ({waiting.length})
              </button>
            </div>
          );
        })()}
      </div>

      {sub === 'waiting' ? (
        waiting.length ? (
          <>
            {followedGroups.length > 0 && (
              <section className="ib-section">
                <SectionLabel
                  icon={<ImageIcon size={15} />}
                  label="From chats you follow"
                  note={<>Saves to <bdi>{view.folder}</bdi></>}
                  action={!phone ? <button type="button" className="ib-link" onClick={() => void call('openFolder')}>Open folder</button> : undefined}
                />
                <ChatGroups groups={followedGroups} files={files} modeOf={modeOf} />
              </section>
            )}
            {noticed.length > 0 && (
              <section className="ib-section">
                <SectionLabel
                  icon={<Sparkles size={15} />}
                  label="Noticed in other chats"
                  note="Important files · never ads"
                  action={
                    <button
                      type="button"
                      className="ib-link"
                      disabled={Boolean(busy)}
                      onClick={() => void run('skip-noticed-tab', 'skip', noticed.map((i) => i.key))}
                    >
                      {busy === 'skip-noticed-tab' ? 'Clearing…' : `Skip all (${noticed.length})`}
                    </button>
                  }
                />
                {noticed.map((i) => <FileRow key={i.key} item={i} files={files} showChat />)}
              </section>
            )}
          </>
        ) : (
          <section className="ib-card ib-empty">
            <h3>Nothing waiting</h3>
            <p>{view.lastScan ? `Last looked ${when(view.lastScan)}.` : 'It hasn’t looked yet.'} {cfg?.autoScan ? `It looks every ${cfg.everyHours} hours on its own.` : 'Press Look now to check the chats.'} You can also ask in chat: “what files did I get on WhatsApp?”</p>
          </section>
        )
      ) : sub === 'kept' ? (
        <section className="ib-section">
          <SectionLabel icon={<FolderOpen size={15} />} label="Kept" note={<bdi>{view.folder}</bdi>}
            action={!phone ? <button type="button" className="ib-link" onClick={() => void call('openFolder')}>Open folder</button> : undefined} />
          {kept.map((i) => (
            <div key={i.key} className="ib-row">
              <Thumb item={i} />
              <div className="ib-row__body">
                <div className="ib-row__t1"><bdi>{i.savedTo ? i.savedTo.split(/[\\/]/).pop() : i.name || 'File'}</bdi>{i.auto && <ModePill mode="auto" />}</div>
                <div className="ib-row__t2"><bdi>{i.chatName}</bdi> · {appLabel(i.source)} · {when(i.at)}</div>
              </div>
              {!phone && <div className="ib-row__acts"><button type="button" className="ib-btn ib-btn--ghost" onClick={() => void call('reveal', i.key)}><FolderOpen size={14} /> Show</button></div>}
            </div>
          ))}
          {!kept.length && <section className="ib-card ib-empty"><p>Nothing kept yet.</p></section>}
        </section>
      ) : (
        <>
          <section className="ib-card ib-settings">
            <h3>Which chats</h3>
            <div className="ib-set">
              <span><b>Each chat</b><small>Auto-save, Ask me or Off: set it in Following, next to what you follow the chat for.</small></span>
              <button type="button" className="ib-btn" onClick={onOpenFollowing}>Open Following</button>
            </div>
            <div className="ib-set">
              <span><b>Chats you don’t follow</b><small>Only files that look important (a form, a ticket, a receipt). How much comes up follows your suggestion level. Ads, greetings and memes never do.</small></span>
              <span className="ib-seg" role="group" aria-label="Chats you don’t follow">
                {(['important', 'off'] as const).map((m) => (
                  <button key={m} type="button" disabled={phone} aria-pressed={cfg?.others === m} onClick={() => setCfg({ others: m })}>{m === 'important' ? 'Only important' : 'Off'}</button>
                ))}
              </span>
            </div>
          </section>
          {cfg && (
            <section className="ib-card ib-settings">
              <h3>What to keep</h3>
              {(['photo', 'document', 'video'] as ChatFileKind[]).map((k) => (
                <Switch key={k} on={cfg.kinds.includes(k)} disabled={phone} label={k === 'photo' ? 'Photos' : k === 'document' ? 'Documents' : 'Videos'} detail={k === 'video' ? 'Videos are big: off unless you want them. A chat can have its own.' : 'For every chat, unless the chat has its own'}
                  onChange={(on) => setCfg({ kinds: on ? [...cfg.kinds, k] : cfg.kinds.filter((x) => x !== k) })} />
              ))}
              <Switch on={cfg.autoKeepDocuments} disabled={phone} label="Save documents without asking" detail="In chats set to Ask me, PDFs and other documents are saved on their own; photos still ask" onChange={(on) => setCfg({ autoKeepDocuments: on })} />
            </section>
          )}
          {cfg && (
            <section className="ib-card ib-settings">
              <h3>When and where</h3>
              <Switch on={cfg.autoScan} disabled={phone} label="Look on its own" detail={`Every ${cfg.everyHours} hours, and tell me once what came`} onChange={(on) => setCfg({ autoScan: on })} />
              {cfg.autoScan && (
                <div className="ib-set">
                  <span><b>How often</b></span>
                  <span className="ib-seg" role="group" aria-label="How often">
                    {[1, 3, 6, 12, 24].map((h) => (
                      <button key={h} type="button" disabled={phone} aria-pressed={cfg.everyHours === h} onClick={() => setCfg({ everyHours: h })}>{h < 24 ? `${h}h` : 'Daily'}</button>
                    ))}
                  </span>
                </div>
              )}
              <div className="ib-set">
                <span><b>Folder</b><small><bdi>{view.folder}</bdi>, then by app and chat</small></span>
                {!phone && <button type="button" className="ib-btn" onClick={() => void run('folder', 'pickFolder')}><FolderOpen size={14} /> Change</button>}
              </div>
              {!phone && <Switch on={cfg.on} label="Files in Inbox" detail="Off: Inbox stops looking for files. What you kept stays in the folder." onChange={(on) => setCfg({ on })} />}
            </section>
          )}
          <p className="ib-foot">
            {phone ? 'These are changed on the computer. ' : ''}Read on this computer by local models only, as Settings → Permissions → Read your messages allows. Telegram files are downloaded when you keep them.
            {view.whatsappHere ? ' WhatsApp files come from WhatsApp for Mac: only what it already downloaded can be kept.' : ' WhatsApp files can be read on a Mac only; on this computer Inbox uses Telegram.'}
          </p>
        </>
      )}
    </div>
  );
};

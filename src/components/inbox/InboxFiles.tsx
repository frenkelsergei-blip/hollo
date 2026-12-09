import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileText, Film, FolderOpen, Image as ImageIcon, Loader2, MoreHorizontal, Plus, Smartphone, Sparkles, X } from 'lucide-react';
import type { ChatFileItem, ChatFilesConfig, ChatFilesMode, ChatFilesState, ChatFileKind } from '../../../electron/engine/chatFiles';
import type { HolloAppState } from '../../types/hollo';
import { bytesText } from '../views/ComputerView';
import '../../styles/usage.css';
import '../../styles/care.css';
import '../../styles/chatfiles.css';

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
  return <span className={`cf-thumb${small ? ' cf-thumb--sm' : ''}`} data-kind={item.kind}>{src ? <img src={src} alt="" /> : <KindIcon kind={item.kind} size={small ? 16 : 20} />}</span>;
};

const ModePill: React.FC<{ mode: ChatFilesMode | 'important' }> = ({ mode }) => (
  <span className="cf-mode" data-mode={mode}>{mode === 'auto' ? 'Auto-save' : mode === 'ask' ? 'Ask me' : mode === 'off' ? 'Off' : 'Only important'}</span>
);

/** The "…" menu on a file from a chat you don't follow: follow it for files, or never again */
const NoticedMenu: React.FC<{ item: ChatFileItem; files: ChatFilesApi }> = ({ item, files }) => {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, r.right - 260) });
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  const pick = (mode: ChatFilesMode) => { setOpen(false); void files.run(`m-${item.key}`, 'setChatMode', { chatId: item.chatId, mode }); };
  return (
    <>
      <button ref={btn} type="button" className="usg-btn usg-btn--ghost care-btn cf-more" aria-haspopup="menu" aria-expanded={open} aria-label="More" onClick={() => setOpen((v) => !v)}><MoreHorizontal size={15} /></button>
      {open && pos && createPortal(
        <>
          <div className="cf-menu-scrim" onClick={() => setOpen(false)} />
          <div className="cf-menu" role="menu" style={{ top: pos.top, left: pos.left }}>
            <button type="button" role="menuitem" onClick={() => pick('ask')}><Plus size={15} /> Ask me about every file from this chat</button>
            <button type="button" role="menuitem" onClick={() => pick('auto')}><Check size={15} /> Save every file from this chat</button>
            <button type="button" role="menuitem" onClick={() => pick('off')}><X size={15} /> Nothing from this chat again</button>
          </div>
        </>,
        document.body,
      )}
    </>
  );
};

/** One waiting file, with Keep and Skip */
const FileRow: React.FC<{ item: ChatFileItem; files: ChatFilesApi; showChat?: boolean }> = ({ item: i, files, showChat }) => {
  const onPhoneOnly = i.source === 'whatsapp' && !i.localFile;
  const { busy, run } = files;
  return (
    <li className="cf-row">
      <Thumb item={i} />
      <div className="care-row__text">
        <strong><bdi>{i.name || i.caption || (i.kind === 'photo' ? 'Photo' : i.kind === 'video' ? 'Video' : 'Document')}</bdi></strong>
        <span className="usg-muted">{showChat && <><bdi>{i.chatName}</bdi> · {appLabel(i.source)} · </>}<bdi>{i.sender}</bdi> · {when(i.at)}{i.size ? ` · ${bytesText(i.size)}` : ''}</span>
        {i.noticed && <span className="cf-why"><Sparkles size={12} /> {i.noticed}</span>}
        {onPhoneOnly && <span className="cf-phone"><Smartphone size={12} /> Only on your phone so far: open this chat in WhatsApp on the Mac to download it.</span>}
      </div>
      <div className="cf-btns">
        <button type="button" className="usg-btn care-btn" disabled={Boolean(busy) || onPhoneOnly} onClick={() => void run(i.key, 'keep', [i.key])}>
          {busy === i.key ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Keep
        </button>
        <button type="button" className="usg-btn usg-btn--ghost care-btn" disabled={Boolean(busy)} onClick={() => void run(`s-${i.key}`, 'skip', [i.key])}>Skip</button>
        {i.noticed && <NoticedMenu item={i} files={files} />}
      </div>
    </li>
  );
};

function byChat(items: ChatFileItem[]): ChatFileItem[][] {
  const m = new Map<string, ChatFileItem[]>();
  for (const i of items) m.set(`${i.source}:${i.chatId}`, [...(m.get(`${i.source}:${i.chatId}`) || []), i]);
  return [...m.values()];
}

/** Files from the chats you follow, one card per chat */
const ChatGroups: React.FC<{ groups: ChatFileItem[][]; files: ChatFilesApi; modeOf: (chatId: string) => ChatFilesMode | 'important' }> = ({ groups, files, modeOf }) => (
  <>
    {groups.map((items) => {
      const first = items[0];
      const keys = items.map((i) => i.key);
      return (
        <section key={`${first.source}:${first.chatId}`} className="usg-card cf-chat">
          <div className="usg-card__head">
            <h3><bdi>{first.chatName}</bdi></h3>
            <span className="cf-app" data-app={first.source}>{appLabel(first.source)}</span>
            <ModePill mode={modeOf(first.chatId)} />
            {items.length > 1 && (
              <span className="cf-chat-btns">
                <button type="button" className="usg-btn care-btn" disabled={Boolean(files.busy)} onClick={() => void files.run(`keep-${first.chatId}`, 'keep', keys)}><Check size={14} /> Keep {items.length}</button>
                <button type="button" className="usg-btn usg-btn--ghost care-btn" disabled={Boolean(files.busy)} onClick={() => void files.run(`skip-${first.chatId}`, 'skip', keys)}>Skip</button>
              </span>
            )}
          </div>
          <ul className="care-list">{items.map((i) => <FileRow key={i.key} item={i} files={files} />)}</ul>
        </section>
      );
    })}
  </>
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
 * For you: the files part. Files from chats you follow (waiting, and what was saved on its own
 * today), then what came up from other chats, each with why.
 */
export const FilesForYou: React.FC<{ state: HolloAppState; files: ChatFilesApi; onOpenFiles: () => void }> = ({ state, files, onOpenFiles }) => {
  const { view } = files;
  const modeOf = useFilesModeOf(state, view?.config);
  const waiting = (view?.items || []).filter((i) => i.status === 'new');
  const followed = byChat(waiting.filter((i) => !i.noticed));
  const noticed = waiting.filter((i) => i.noticed);
  const dayAgo = Date.now() - 86400000;
  const saved = byChat((view?.items || []).filter((i) => i.status === 'kept' && i.auto && (i.decidedAt || 0) > dayAgo));
  if (!view?.active || (!followed.length && !noticed.length && !saved.length)) return null;
  const phone = onPhone();
  return (
    <div className="cf cf-foryou">
      {(followed.length > 0 || saved.length > 0) && (
        <section className="needs-block">
          <div className="needs-block__head">
            <div className="needs-block__title"><ImageIcon size={15} strokeWidth={1.9} /><h2>Files from chats you follow</h2><small>Saved to {view.folder}</small></div>
            <button type="button" className="usg-btn usg-btn--ghost care-btn" onClick={onOpenFiles}>All files</button>
          </div>
          {saved.map((items) => (
            <section key={`saved-${items[0].chatId}`} className="usg-card cf-chat cf-saved">
              <div className="usg-card__head">
                <h3><bdi>{items[0].chatName}</bdi></h3>
                <ModePill mode="auto" />
                <span className="usg-muted">{items.length} saved on {items.length === 1 ? 'its' : 'their'} own</span>
                {!phone && <span className="cf-chat-btns"><button type="button" className="usg-btn usg-btn--ghost care-btn" onClick={() => void call('openFolder')}><FolderOpen size={14} /> Open folder</button></span>}
              </div>
              <div className="cf-strip">{items.slice(0, 6).map((i) => <Thumb key={i.key} item={i} small />)}{items.length > 6 && <span className="cf-thumb cf-thumb--sm cf-more-n">+{items.length - 6}</span>}</div>
            </section>
          ))}
          <ChatGroups groups={followed} files={files} modeOf={modeOf} />
        </section>
      )}
      {noticed.length > 0 && (
        <section className="needs-block">
          <div className="needs-block__head">
            <div className="needs-block__title"><Sparkles size={15} strokeWidth={1.9} /><h2>Noticed in other chats</h2><small>Only what looks important to you, never ads or greetings</small></div>
          </div>
          <section className="usg-card cf-noticed"><ul className="care-list">{noticed.map((i) => <FileRow key={i.key} item={i} files={files} showChat />)}</ul></section>
        </section>
      )}
    </div>
  );
};

const Switch: React.FC<{ on: boolean; label: string; detail?: string; disabled?: boolean; onChange: (on: boolean) => void }> = ({ on, label, detail, disabled, onChange }) => (
  <label className="cf-set">
    <span className="care-row__text"><strong>{label}</strong>{detail && <span className="usg-muted">{detail}</span>}</span>
    <button type="button" role="switch" aria-checked={on} className="cf-switch" data-on={on ? '' : undefined} disabled={disabled} onClick={() => onChange(!on)}><i /></button>
  </label>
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

  if (!view) return <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Loading…</p>;
  if (!view.config.on) {
    return (
      <div className="usg care cf">
        <section className="usg-card cf-empty cf-turnon">
          <h3>Keep the files people send you</h3>
          <p className="usg-muted">
            Photos and documents from WhatsApp and Telegram, saved to a folder on this computer, sorted by chat. You choose per chat: save them on their own, ask you first, or nothing.
            From chats you don’t follow, only files that look important come up (a form, a ticket, a receipt), never ads or greetings.
            {view.whatsappHere ? ' WhatsApp files come from WhatsApp for Mac.' : ' On this computer it uses Telegram; WhatsApp files can be read on a Mac only.'}
          </p>
          {phone
            ? <p className="usg-muted">Turn it on in Inbox → Files on the computer.</p>
            : <button type="button" className="usg-btn" disabled={Boolean(busy)} onClick={() => setCfg({ on: true })}><Check size={14} /> Turn on files</button>}
        </section>
      </div>
    );
  }

  return (
    <div className="usg care cf">
      {view.readOff && <p className="usg-note">{view.readOff}</p>}
      <div className="usg-seg care-seg-sm" role="tablist" aria-label="Files">
        {([['waiting', `Waiting${waiting.length ? ` · ${waiting.length}` : ''}`], ['kept', 'Kept'], ['settings', 'Settings']] as Array<[Sub, string]>).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={sub === id} data-on={sub === id ? '' : undefined} onClick={() => setSub(id)}>{label}</button>
        ))}
      </div>

      {sub === 'waiting' ? (
        waiting.length ? (
          <>
            {followedGroups.length > 1 && (
              <div className="cf-all">
                <span className="usg-muted">{waiting.length - noticed.length} from {followedGroups.length} chats</span>
                <button type="button" className="usg-btn" disabled={Boolean(busy)} onClick={() => void run('all-keep', 'keep', waiting.filter((i) => !i.noticed).map((i) => i.key))}><Check size={14} /> Keep all</button>
                <button type="button" className="usg-btn usg-btn--ghost" disabled={Boolean(busy)} onClick={() => void run('all-skip', 'skip', waiting.filter((i) => !i.noticed).map((i) => i.key))}><X size={14} /> Skip all</button>
              </div>
            )}
            <ChatGroups groups={followedGroups} files={files} modeOf={modeOf} />
            {noticed.length > 0 && (
              <section className="usg-card cf-noticed">
                <div className="usg-card__head"><h3>Noticed in other chats</h3><span className="usg-muted">Only what looks important</span></div>
                <ul className="care-list">{noticed.map((i) => <FileRow key={i.key} item={i} files={files} showChat />)}</ul>
              </section>
            )}
          </>
        ) : (
          <section className="usg-card cf-empty">
            <h3>Nothing waiting</h3>
            <p className="usg-muted">{view.lastScan ? `Last looked ${when(view.lastScan)}.` : 'It hasn’t looked yet.'} {cfg?.autoScan ? `It looks every ${cfg.everyHours} hours on its own.` : 'Press Look now to check the chats.'} You can also ask in chat: “what files did I get on WhatsApp?”</p>
          </section>
        )
      ) : sub === 'kept' ? (
        <section className="usg-card">
          <div className="usg-card__head"><h3>Kept</h3><span className="usg-muted" dir="auto">In {view.folder}</span></div>
          <ul className="care-list">
            {kept.map((i) => (
              <li key={i.key} className="cf-row">
                <Thumb item={i} />
                <div className="care-row__text">
                  <strong><bdi>{i.savedTo ? i.savedTo.split(/[\\/]/).pop() : i.name || 'File'}</bdi></strong>
                  <span className="usg-muted"><bdi>{i.chatName}</bdi> · {appLabel(i.source)} · {when(i.at)}{i.auto ? ' · saved on its own' : ''}</span>
                </div>
                {!phone && <button type="button" className="usg-btn usg-btn--ghost care-btn" onClick={() => void call('reveal', i.key)}><FolderOpen size={14} /> Show</button>}
              </li>
            ))}
            {!kept.length && <li className="usg-muted">Nothing kept yet.</li>}
          </ul>
        </section>
      ) : (
        <section className="usg-card">
          <div className="usg-card__head"><h3>Settings for all chats</h3>{phone && <span className="usg-muted">Changed on the computer</span>}</div>
          <div className="cf-set">
            <span className="care-row__text"><strong>Each chat</strong><span className="usg-muted">Auto-save, Ask me or Off: set it in Following, next to what you follow the chat for.</span></span>
            <button type="button" className="usg-btn care-btn" onClick={onOpenFollowing}>Open Following</button>
          </div>
          <div className="cf-set">
            <span className="care-row__text"><strong>Chats you don’t follow</strong><span className="usg-muted">Only important: a document that says what it is (a form, a ticket, a receipt). How much comes up follows your suggestion level. Ads, greetings and memes never do.</span></span>
            <div className="usg-seg care-seg-sm">
              {(['important', 'off'] as const).map((m) => (
                <button key={m} type="button" disabled={phone} data-on={cfg?.others === m ? '' : undefined} onClick={() => setCfg({ others: m })}>{m === 'important' ? 'Only important' : 'Off'}</button>
              ))}
            </div>
          </div>
          <div className="cf-set">
            <span className="care-row__text"><strong>Folder</strong><span className="usg-muted" dir="auto">{view.folder}, then by app and chat</span></span>
            {!phone && <button type="button" className="usg-btn care-btn" onClick={() => void run('folder', 'pickFolder')}><FolderOpen size={14} /> Change</button>}
          </div>
          {cfg && (
            <>
              <Switch on={cfg.autoScan} disabled={phone} label="Look on its own" detail={`Every ${cfg.everyHours} hours, and tell me once what came`} onChange={(on) => setCfg({ autoScan: on })} />
              {cfg.autoScan && (
                <div className="cf-set">
                  <span className="care-row__text"><strong>How often</strong></span>
                  <div className="usg-seg care-seg-sm">
                    {[1, 3, 6, 12, 24].map((h) => (
                      <button key={h} type="button" disabled={phone} data-on={cfg.everyHours === h ? '' : undefined} onClick={() => setCfg({ everyHours: h })}>{h < 24 ? `${h}h` : 'Daily'}</button>
                    ))}
                  </div>
                </div>
              )}
              {(['photo', 'document', 'video'] as ChatFileKind[]).map((k) => (
                <Switch key={k} on={cfg.kinds.includes(k)} disabled={phone} label={k === 'photo' ? 'Photos' : k === 'document' ? 'Documents' : 'Videos'} detail={k === 'video' ? 'Videos are big: off unless you want them. A chat can have its own.' : 'For every chat, unless the chat has its own'}
                  onChange={(on) => setCfg({ kinds: on ? [...cfg.kinds, k] : cfg.kinds.filter((x) => x !== k) })} />
              ))}
              <Switch on={cfg.autoKeepDocuments} disabled={phone} label="Save documents without asking" detail="In chats set to Ask me, PDFs and other documents are saved on their own; photos still ask" onChange={(on) => setCfg({ autoKeepDocuments: on })} />
              {!phone && <Switch on={cfg.on} label="Files in Inbox" detail="Off: Inbox stops looking for files. What you kept stays in the folder." onChange={(on) => setCfg({ on })} />}
            </>
          )}
          <p className="usg-muted cf-foot">
            Read on this computer by local models only, as Settings → Permissions → Read your messages allows. Telegram files are downloaded when you keep them.
            {view.whatsappHere ? ' WhatsApp files come from WhatsApp for Mac: only what it already downloaded can be kept.' : ' WhatsApp files can be read on a Mac only; on this computer Inbox uses Telegram.'}
          </p>
        </section>
      )}
    </div>
  );
};

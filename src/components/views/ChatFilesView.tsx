import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, FileText, Film, FolderOpen, Image as ImageIcon, Loader2, RefreshCw, Smartphone, X } from 'lucide-react';
import type { ChatFileItem, ChatFilesConfig, ChatFilesState } from '../../../electron/engine/chatFiles';
import type { HolloAppState } from '../../types/hollo';
import { Page } from '../ui';
import { bytesText } from './ComputerView';
import '../../styles/usage.css';
import '../../styles/care.css';
import '../../styles/chatfiles.css';

/**
 * Chat files (a plugin from the store): photos and documents people sent on WhatsApp and Telegram.
 * Each waits here until you keep it (a copy goes to a folder on the computer, by app and chat) or
 * skip it. The engine is electron/engine/chatFiles.ts; reading the chats is private/chatFilesRunner.ts.
 */

type View = ChatFilesState & { folder: string; config: Required<Omit<ChatFilesConfig, 'folder'>> & { folder?: string }; active: boolean; whatsappHere: boolean; result?: string; error?: string };
type Tab = 'waiting' | 'kept' | 'settings';

const call = (op: string, arg?: unknown) => (window.hollo?.chatFiles ? window.hollo.chatFiles(op, arg) : Promise.resolve(null));
const onPhone = () => Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
const when = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
};
const KindIcon: React.FC<{ kind: ChatFileItem['kind'] }> = ({ kind }) => (kind === 'photo' ? <ImageIcon size={20} /> : kind === 'video' ? <Film size={20} /> : <FileText size={20} />);

const Thumb: React.FC<{ item: ChatFileItem }> = ({ item }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (item.kind !== 'photo' || !item.localFile) return;
    let live = true;
    void call('thumb', item.key).then((r) => live && typeof r === 'string' && setSrc(r));
    return () => { live = false; };
  }, [item.key, item.kind, item.localFile]);
  return <span className="cf-thumb" data-kind={item.kind}>{src ? <img src={src} alt="" /> : <KindIcon kind={item.kind} />}</span>;
};

const Switch: React.FC<{ on: boolean; label: string; detail?: string; disabled?: boolean; onChange: (on: boolean) => void }> = ({ on, label, detail, disabled, onChange }) => (
  <label className="cf-set">
    <span className="care-row__text"><strong>{label}</strong>{detail && <span className="usg-muted">{detail}</span>}</span>
    <button type="button" role="switch" aria-checked={on} className="cf-switch" data-on={on ? '' : undefined} disabled={disabled} onClick={() => onChange(!on)}><i /></button>
  </label>
);

export const ChatFilesView: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [view, setView] = useState<View | null>(null);
  const [tab, setTab] = useState<Tab>('waiting');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const phone = onPhone();

  const load = useCallback(async () => setView((await call('state')) as View | null), []);
  useEffect(() => { void load(); }, [load, state.chatFiles]);

  const run = async (label: string, op: string, arg?: unknown) => {
    setBusy(label);
    try {
      const r = (await call(op, arg)) as View | null;
      if (r) {
        setView(r);
        setNote(r.error || r.result || '');
      }
    } finally {
      setBusy('');
    }
  };

  const waiting = useMemo(() => (view?.items || []).filter((i) => i.status === 'new'), [view]);
  const kept = useMemo(() => (view?.items || []).filter((i) => i.status === 'kept'), [view]);
  const groups = useMemo(() => {
    const m = new Map<string, ChatFileItem[]>();
    for (const i of waiting) m.set(`${i.source}:${i.chatId}`, [...(m.get(`${i.source}:${i.chatId}`) || []), i]);
    return [...m.values()];
  }, [waiting]);
  const cfg = view?.config;
  const setCfg = (patch: Partial<ChatFilesConfig>) => void run('cfg', 'setConfig', patch);

  return (
    <Page wide>
      <div className="usg care cf">
        <header className="usg-head">
          <div>
            <span className="usg-kicker">Plugin</span>
            <h2>Chat files</h2>
            <p className="usg-muted">Photos and documents people sent you on WhatsApp and Telegram. Keep the ones you want: a copy goes to a folder on your computer, sorted by chat. Nothing is copied until you choose.</p>
          </div>
          <div className="cf-head-btns">
            <button type="button" className="usg-btn usg-btn--ghost" disabled={Boolean(busy) || !view?.active} onClick={() => void run('scan', 'scan')}>
              {busy === 'scan' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Look now
            </button>
            {!phone && <button type="button" className="usg-btn usg-btn--ghost" onClick={() => void call('openFolder')}><FolderOpen size={14} /> Open folder</button>}
          </div>
        </header>

        {view && !view.active && <p className="usg-note">Turn on WhatsApp or Telegram in Settings → Messages, and Chat files starts looking.</p>}
        {note && <p className="usg-note" dir="auto">{note}</p>}

        <div className="usg-seg" role="tablist" aria-label="Chat files">
          {([['waiting', `Waiting${waiting.length ? ` · ${waiting.length}` : ''}`], ['kept', 'Kept'], ['settings', 'Settings']] as Array<[Tab, string]>).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? '' : undefined} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>

        {!view ? (
          <p className="usg-muted"><Loader2 size={14} className="animate-spin inline" /> Loading…</p>
        ) : tab === 'waiting' ? (
          groups.length ? (
            <>
              {groups.length > 1 && (
                <div className="cf-all">
                  <span className="usg-muted">{waiting.length} from {groups.length} chats</span>
                  <button type="button" className="usg-btn" disabled={Boolean(busy)} onClick={() => void run('all-keep', 'keep', 'all')}><Check size={14} /> Keep all</button>
                  <button type="button" className="usg-btn usg-btn--ghost" disabled={Boolean(busy)} onClick={() => void run('all-skip', 'skip', 'all')}><X size={14} /> Skip all</button>
                </div>
              )}
              {groups.map((items) => {
                const first = items[0];
                const keys = items.map((i) => i.key);
                return (
                  <section key={`${first.source}:${first.chatId}`} className="usg-card cf-chat">
                    <div className="usg-card__head">
                      <h3 dir="auto">{first.chatName}</h3>
                      <span className="cf-app" data-app={first.source}>{first.source === 'whatsapp' ? 'WhatsApp' : 'Telegram'}</span>
                      {items.length > 1 && (
                        <span className="cf-chat-btns">
                          <button type="button" className="usg-btn care-btn" disabled={Boolean(busy)} onClick={() => void run(`keep-${first.chatId}`, 'keep', keys)}><Check size={14} /> Keep {items.length}</button>
                          <button type="button" className="usg-btn usg-btn--ghost care-btn" disabled={Boolean(busy)} onClick={() => void run(`skip-${first.chatId}`, 'skip', keys)}>Skip</button>
                        </span>
                      )}
                    </div>
                    <ul className="care-list">
                      {items.map((i) => {
                        const onPhoneOnly = i.source === 'whatsapp' && !i.localFile;
                        return (
                          <li key={i.key} className="cf-row">
                            <Thumb item={i} />
                            <div className="care-row__text">
                              <strong dir="auto">{i.name || i.caption || (i.kind === 'photo' ? 'Photo' : i.kind === 'video' ? 'Video' : 'Document')}</strong>
                              <span className="usg-muted" dir="auto">
                                {i.sender} · {when(i.at)}{i.size ? ` · ${bytesText(i.size)}` : ''}
                              </span>
                              {onPhoneOnly && <span className="cf-phone"><Smartphone size={12} /> Only on your phone so far: open this chat in WhatsApp on the Mac to download it.</span>}
                            </div>
                            <div className="cf-btns">
                              <button type="button" className="usg-btn care-btn" disabled={Boolean(busy) || onPhoneOnly} onClick={() => void run(i.key, 'keep', [i.key])}>
                                {busy === i.key ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Keep
                              </button>
                              <button type="button" className="usg-btn usg-btn--ghost care-btn" disabled={Boolean(busy)} onClick={() => void run(`s-${i.key}`, 'skip', [i.key])}>Skip</button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </>
          ) : (
            <section className="usg-card cf-empty">
              <h3>Nothing waiting</h3>
              <p className="usg-muted">{view.lastScan ? `Last looked ${when(view.lastScan)}.` : 'It hasn’t looked yet.'} {cfg?.autoScan ? `It looks every ${cfg.everyHours} hours on its own.` : 'Press Look now to check the chats.'} You can also ask in chat: “what files did I get on WhatsApp?”</p>
            </section>
          )
        ) : tab === 'kept' ? (
          <section className="usg-card">
            <div className="usg-card__head"><h3>Kept</h3><span className="usg-muted" dir="auto">In {view.folder}</span></div>
            <ul className="care-list">
              {kept.map((i) => (
                <li key={i.key} className="cf-row">
                  <Thumb item={i} />
                  <div className="care-row__text">
                    <strong dir="auto">{i.savedTo ? i.savedTo.split(/[\\/]/).pop() : i.name || 'File'}</strong>
                    <span className="usg-muted" dir="auto">{i.chatName} · {i.source === 'whatsapp' ? 'WhatsApp' : 'Telegram'} · {when(i.at)}</span>
                  </div>
                  {!phone && <button type="button" className="usg-btn usg-btn--ghost care-btn" onClick={() => void call('reveal', i.key)}><FolderOpen size={14} /> Show</button>}
                </li>
              ))}
              {!kept.length && <li className="usg-muted">Nothing kept yet.</li>}
            </ul>
          </section>
        ) : (
          <section className="usg-card">
            <div className="usg-card__head"><h3>Settings</h3>{phone && <span className="usg-muted">Changed on the computer</span>}</div>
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
                {(['photo', 'document', 'video'] as const).map((k) => (
                  <Switch key={k} on={cfg.kinds.includes(k)} disabled={phone} label={k === 'photo' ? 'Photos' : k === 'document' ? 'Documents' : 'Videos'} detail={k === 'video' ? 'Videos are big: off unless you want them' : undefined}
                    onChange={(on) => setCfg({ kinds: on ? [...cfg.kinds, k] : cfg.kinds.filter((x) => x !== k) })} />
                ))}
                <Switch on={cfg.channels} disabled={phone} label="Channels too" detail="Channels post a lot; off by default" onChange={(on) => setCfg({ channels: on })} />
                <Switch on={cfg.autoKeepDocuments} disabled={phone} label="Keep documents without asking" detail="PDFs and other documents go straight to the folder; photos still ask" onChange={(on) => setCfg({ autoKeepDocuments: on })} />
              </>
            )}
            <p className="usg-muted cf-foot">
              Only chats you didn’t turn off in Settings → Messages are read, on this computer. Telegram files are downloaded when you keep them.
              {view.whatsappHere ? ' WhatsApp files come from WhatsApp for Mac: only what it already downloaded can be kept.' : ' WhatsApp works on a Mac only; on this computer Chat files uses Telegram.'}
            </p>
          </section>
        )}
      </div>
    </Page>
  );
};

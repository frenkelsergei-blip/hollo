import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Calendar, Check, ChevronLeft, CornerDownRight, Link2, Plus, Search, Sparkles, Undo2, X } from 'lucide-react';
import type { ChatMessage, ChatThread, Conversation, Helper, HolloAppState } from '../../types/hollo';
import { HelperAvatar } from '../helpers/HelperAvatar';
import { buildThreads, sittings } from '../../../electron/engine/chatThreads';
import { parseChatQuery, searchChats } from '../../../electron/engine/chatSearch';

/**
 * Chats: everything you talked about, as stories. One story is one subject over days and chats
 * (a trip, a party, a project), with the people in it, what is still open, the stories it links to,
 * and how it went. Continue one and the chat carries on from there; search finds words, people and
 * dates together. The second brain keeps the stories (engine/chatThreads.ts); noise it tidied away
 * is listed at the bottom with Undo.
 *
 * Wide panel: list and story side by side. Narrow (phone, half panel on a small screen): list, then
 * the story on its own with a way back.
 */

const DAY = 24 * 3600_000;
const RTL = /[֐-׿؀-ۿ]/;

function when(t: number, now = Date.now()): string {
  const d = new Date(t);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  if (t >= today.getTime()) return 'today';
  if (t >= today.getTime() - DAY) return 'yesterday';
  if (t >= today.getTime() - 6 * DAY) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
const dayMonth = (t: number) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function hue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h) % 5;
}

/** Helpers (Zip…) show their own character; people get their initial */
const HelpersCtx = React.createContext<Map<string, Helper>>(new Map());

const Face: React.FC<{ name: string; size?: number }> = ({ name, size }) => {
  const helper = React.useContext(HelpersCtx).get(name.toLowerCase());
  if (helper) return <span className="cht-face" data-helper="true" title={name}><HelperAvatar look={helper.look} lookParts={helper.lookParts} name={helper.name} size={size || 22} /></span>;
  return <PersonFace name={name} size={size} />;
};

const PersonFace: React.FC<{ name: string; size?: number }> = ({ name, size }) => (
  <span className="cht-face" data-c={hue(name.toLowerCase())} style={size ? { width: size, height: size, fontSize: size * 0.42 } : undefined} title={name}>
    {Array.from(name.trim())[0]?.toUpperCase() || '?'}
  </span>
);

const Faces: React.FC<{ names: string[] }> = ({ names }) => names.length ? (
  <span className="cht-faces">{names.slice(0, 3).map((n) => <Face key={n} name={n} />)}</span>
) : null;

/** The sittings of a story: questions asked within 3 hours of each other, newest first */
function sittingsOf(t: ChatThread, convs: Conversation[]): Array<{ at: number; convId: string; firstId: string; first: string; count: number; answer?: string }> {
  const out: Array<{ at: number; convId: string; firstId: string; first: string; count: number; answer?: string }> = [];
  let last = -Infinity;
  for (const r of t.refs) {
    const c = convs.find((x) => x.id === r.convId);
    const i = c ? c.messages.findIndex((m) => m.id === r.msgId) : -1;
    if (!c || i < 0) continue;
    let answer: string | undefined;
    for (let j = i + 1; j < c.messages.length && c.messages[j].role !== 'user'; j++) {
      const a = c.messages[j];
      if (a.role === 'assistant' && !a.noise && !a.resume) { answer = a.content; break; }
    }
    if (r.at - last > 3 * 3600_000 || !out.length) {
      out.push({ at: r.at, convId: r.convId, firstId: r.msgId, first: c.messages[i].content, count: 1, answer });
    } else {
      const s = out[out.length - 1];
      s.count += 1;
      if (answer) s.answer = answer;
    }
    last = r.at;
  }
  return out.reverse();
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const NOISE_WHY: Record<string, string> = { stopped: 'you stopped it', sent_twice: 'sent twice', test: 'a test', test_reply: 'answer to a test', stray: 'went nowhere' };

export const ChatsScreen: React.FC<{
  state: HolloAppState;
  phone?: boolean;
  onContinue: (threadId: string) => void;
  onJump: (convId: string, messageId: string) => void;
  onNewChat: () => void;
}> = ({ state, phone, onContinue, onJump, onNewChat }) => {
  const convs = state.conversations;
  // the stories as the brain keeps them, with questions asked since then already in place
  const threads = useMemo(() => buildThreads(convs, state.chatThreads || []), [convs, state.chatThreads]);
  const byId = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [moreFilters, setMoreFilters] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [hitId, setHitId] = useState<string | null>(null);
  const [showTidy, setShowTidy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(!phone);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || phone) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth >= 720));
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone]);

  const q = useMemo(() => parseChatQuery(query), [query]);
  const searching = Boolean(query.trim());
  const found = useMemo(() => (searching ? searchChats(threads, convs, q) : null), [searching, threads, convs, q]);

  // filter chips: open things, plus all people and tags (top ones inline, the rest behind "+N more")
  const allPeople = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of threads) for (const p of t.people) n.set(p, (n.get(p) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  }, [threads]);
  const allTags = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of threads) for (const x of t.tags) n.set(x, (n.get(x) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([x]) => x);
  }, [threads]);
  const people = allPeople.slice(0, 3);
  const tags = allTags.slice(0, 3);
  const extraPeople = allPeople.slice(3);
  const extraTags = allTags.slice(3);
  const extraCount = extraPeople.length + extraTags.length;
  const activeExtra = (filter.startsWith('p:') && extraPeople.includes(filter.slice(2)))
    || (filter.startsWith('t:') && extraTags.includes(filter.slice(2)));
  const openCount = (t: ChatThread) => (t.open || []).filter((o) => !o.done).length;
  const withOpen = threads.filter((t) => openCount(t) > 0 && !t.done).length;

  const shown = threads.filter((t) => {
    if (filter === 'open') return openCount(t) > 0 && !t.done;
    if (filter.startsWith('p:')) return t.people.includes(filter.slice(2));
    if (filter.startsWith('t:')) return t.tags.includes(filter.slice(2));
    return true;
  });
  const now = Date.now();
  const groups: Array<{ label: string; items: ChatThread[] }> = [
    { label: 'This week', items: shown.filter((t) => !t.done && now - t.updatedAt < 7 * DAY) },
    { label: 'Earlier', items: shown.filter((t) => !t.done && now - t.updatedAt >= 7 * DAY) },
    { label: 'Done', items: shown.filter((t) => t.done) },
  ].filter((g) => g.items.length);

  // wide: a story is always open (the newest, until you pick one)
  const sel = (selId && byId.get(selId)) || (wide ? (found?.threadIds.map((id) => byId.get(id)).find(Boolean) || shown[0] || threads[0]) : undefined);
  useEffect(() => { if (selId && !byId.has(selId)) setSelId(null); }, [byId, selId]);

  // what the brain tidied this week
  const tidied = useMemo(() => {
    const out: Array<{ m: ChatMessage; convId: string }> = [];
    for (const c of convs) for (const m of c.messages) if (m.noise && now - m.noise.at < 7 * DAY) out.push({ m, convId: c.id });
    return out;
  }, [convs, now]);

  const pick = (id: string) => { setSelId(id); setHitId(null); };
  const showList = wide || !selId;
  const showStory = Boolean(sel) && (wide || Boolean(selId));

  const helpers = useMemo(() => new Map((state.helpers || []).map((h) => [h.name.toLowerCase(), h])), [state.helpers]);
  return (
    <HelpersCtx.Provider value={helpers}>
    <div className="cht" ref={rootRef} data-wide={wide ? 'true' : undefined}>
      {showList && (
        <header className="cht-head">
          <div>
            <p className="cmp-eyebrow">Everything you talked about</p>
            <h2 className="cmp-title">Chats</h2>
          </div>
          <button type="button" className="cht-btn" onClick={onNewChat}><Plus size={16} strokeWidth={2} />{phone ? 'New' : 'New chat'}</button>
        </header>
      )}
      {showList && (
        <>
          <label className="cht-search">
            <Search size={18} strokeWidth={1.8} />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setSelId(null); }} placeholder="Search chats, people, dates…" dir="auto" />
            {searching
              ? <>{found && <span className="cht-search__n">{found.hits.length} {found.hits.length === 1 ? 'result' : 'results'}</span>}
                  <button type="button" aria-label="Clear" onClick={() => setQuery('')}><X size={16} /></button></>
              : !phone && <span className="cht-search__n">try “{people[0] || 'Dana'} last week”</span>}
          </label>
          {!searching ? (
            <>
              <div className="cht-filters" role="tablist">
                <button type="button" data-on={filter === 'all' ? 'true' : undefined} onClick={() => setFilter('all')}>All</button>
                {withOpen > 0 && <button type="button" data-soft="true" data-on={filter === 'open' ? 'true' : undefined} onClick={() => setFilter('open')}>Open things <small>{withOpen}</small></button>}
                {people.map((p) => <button key={p} type="button" data-on={filter === `p:${p}` ? 'true' : undefined} onClick={() => setFilter(filter === `p:${p}` ? 'all' : `p:${p}`)}><Face name={p} />{p}</button>)}
                {tags.map((x) => <button key={x} type="button" data-on={filter === `t:${x}` ? 'true' : undefined} onClick={() => setFilter(filter === `t:${x}` ? 'all' : `t:${x}`)}>#{x}</button>)}
                {activeExtra && (
                  <button type="button" data-on="true" onClick={() => setFilter('all')}>
                    {filter.startsWith('p:') ? <><Face name={filter.slice(2)} />{filter.slice(2)}</> : `#${filter.slice(2)}`}
                    <X size={12} />
                  </button>
                )}
                {extraCount > 0 && (
                  <button type="button" className="cht-filters__more" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)}>
                    {moreFilters ? 'Less' : `+${extraCount} more`}
                  </button>
                )}
              </div>
              {moreFilters && extraCount > 0 && (
                <div className="cht-filters__tray" role="group" aria-label="More people and tags">
                  {extraPeople.map((p) => (
                    <button key={`ep:${p}`} type="button" data-on={filter === `p:${p}` ? 'true' : undefined} onClick={() => { setFilter(filter === `p:${p}` ? 'all' : `p:${p}`); setMoreFilters(false); }}>
                      <Face name={p} />{p}
                    </button>
                  ))}
                  {extraTags.map((x) => (
                    <button key={`et:${x}`} type="button" data-on={filter === `t:${x}` ? 'true' : undefined} onClick={() => { setFilter(filter === `t:${x}` ? 'all' : `t:${x}`); setMoreFilters(false); }}>
                      #{x}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (q.when || (found && found.people.length > 0)) ? (
            <div className="cht-filters">
              {found?.people.map((p) => <span key={p} className="cht-pill" data-on="true"><Face name={p} />{p}</span>)}
              {q.when && <span className="cht-pill"><Calendar size={14} strokeWidth={1.8} />{q.when}</span>}
            </div>
          ) : null}
        </>
      )}

      <div className="cht-cols">
        {showList && (
          <div className="cht-list">
            {searching && found ? (
              <>
                {found.people.map((p) => {
                  const mine = threads.filter((t) => t.people.includes(p));
                  const open = mine.reduce((n, t) => n + openCount(t), 0);
                  return (
                    <div key={p} className="cht-person">
                      <Face name={p} size={44} />
                      <div><strong className="cht-serif" dir="auto">{p}</strong>
                        <span>{mine.length} {mine.length === 1 ? 'story' : 'stories'}{open ? ` · ${open} open` : ''} · last {when(Math.max(...mine.map((t) => t.updatedAt)))}</span></div>
                    </div>
                  );
                })}
                {found.hits.length === 0 && <p className="cht-empty">Nothing found{q.when ? ` ${q.when}` : ''}.</p>}
                {found.hits.length > 0 && <p className="cht-grp">Matches</p>}
                {found.hits.map((h) => {
                  const t = h.threadId ? byId.get(h.threadId) : undefined;
                  return (
                    <button key={h.msgId} type="button" className="cht-hit" data-on={hitId === h.msgId ? 'true' : undefined}
                      onClick={() => { if (t) setSelId(t.id); setHitId(h.msgId); if (!t) onJump(h.convId, h.msgId); }}>
                      <span className="cht-hit__k"><i className="cht-dot" data-c={t?.color ?? 0} />{t ? short(t.title, 32) : 'Chat'} · {dayMonth(h.at)}{h.role === 'assistant' ? ` · ${state.assistantName || 'Hollo'}` : ''}</span>
                      <span className="cht-hit__s" dir="auto"><Mark text={short(h.text, 140)} words={q.words} /></span>
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                {threads.length === 0 && <p className="cht-empty">Your chats show up here as stories, grouped by what they are about.</p>}
                {groups.map((g) => (
                  <section key={g.label}>
                    <p className="cht-grp">{g.label}</p>
                    {g.items.map((t) => {
                      const open = openCount(t);
                      const n = sittings(t);
                      const lastQ = lastQuestion(t, convs);
                      return (
                        <button key={t.id} type="button" className="cht-row" data-on={sel?.id === t.id && wide ? 'true' : undefined} onClick={() => pick(t.id)}>
                          <i className="cht-bar" data-c={t.color} />
                          <span className="cht-row__main">
                            <span className="cht-row__t"><strong className="cht-serif" dir="auto">{t.title}</strong><time>{when(t.updatedAt)}</time></span>
                            <span className="cht-row__l" dir="auto">{t.summary ? short(t.summary, 80) : lastQ}</span>
                            <span className="cht-row__m">
                              <Faces names={t.people} />
                              {n} {n === 1 ? 'chat' : 'chats'}
                              {open > 0 && <span className="cht-tag" data-open="true">{open} open</span>}
                              {t.links?.[0] && byId.get(t.links[0].threadId) && (
                                <span className="cht-tag"><Link2 size={12} strokeWidth={2} />{short(byId.get(t.links[0].threadId)!.title, 18)}</span>
                              )}
                              {!t.links?.length && t.tags[0] && <span className="cht-tag">#{t.tags[0]}</span>}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </section>
                ))}
                {tidied.length > 0 && (
                  <div className="cht-tidy">
                    <span className="cht-tidy__icon" aria-hidden><Sparkles size={16} strokeWidth={1.8} /></span>
                    <div>
                      <p><b>Tidied {tidied.length} {tidied.length === 1 ? 'message' : 'messages'}</b> that went nowhere this week.{' '}
                        <button type="button" onClick={() => setShowTidy(!showTidy)}>{showTidy ? 'Hide' : 'See'}</button>{' · '}
                        <button type="button" onClick={() => void window.hollo?.chatsRestore?.(tidied.map((x) => x.m.id))}>Undo</button></p>
                      {showTidy && (
                        <ul>{tidied.map(({ m }) => (
                          <li key={m.id}><span dir="auto">{m.content ? short(m.content, 60) : '(empty)'}</span><small>{m.noise ? NOISE_WHY[m.noise.why] : ''}</small>
                            <button type="button" aria-label="Bring it back" title="Bring it back" onClick={() => void window.hollo?.chatsRestore?.([m.id])}><Undo2 size={14} /></button></li>
                        ))}</ul>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {showStory && sel && (
          <Story t={sel} threads={byId} convs={convs} wide={wide} hitId={hitId} words={searching ? q.words : []}
            onBack={() => setSelId(null)} onPick={pick}
            onContinue={() => onContinue(sel.id)} onJump={onJump} />
        )}
      </div>
    </div>
    </HelpersCtx.Provider>
  );
};

function lastQuestion(t: ChatThread, convs: Conversation[]): string {
  const r = t.refs[t.refs.length - 1];
  const m = convs.find((c) => c.id === r?.convId)?.messages.find((x) => x.id === r?.msgId);
  return m ? short(m.content.replace(/\s+/g, ' '), 80) : '';
}

const Mark: React.FC<{ text: string; words: string[] }> = ({ text, words }) => {
  const ws = words.filter((w) => w.length > 1);
  if (!ws.length) return <>{text}</>;
  const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <React.Fragment key={i}>{part}</React.Fragment>))}</>;
};

const Story: React.FC<{
  t: ChatThread; threads: Map<string, ChatThread>; convs: Conversation[]; wide: boolean; hitId: string | null; words: string[];
  onBack: () => void; onPick: (id: string) => void; onContinue: () => void; onJump: (convId: string, msgId: string) => void;
}> = ({ t, threads, convs, wide, hitId, words, onBack, onPick, onContinue, onJump }) => {
  const runs = useMemo(() => sittingsOf(t, convs), [t, convs]);
  const n = sittings(t);
  const open = (t.open || []);
  const latest = runs[0];
  const hit = hitId ? convs.flatMap((c) => c.messages.map((m) => ({ m, convId: c.id }))).find((x) => x.m.id === hitId) : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [t.id]);
  return (
    <article className="cht-story">
      <div className="cht-story__scroll" ref={scroller}>
        {!wide && <button type="button" className="cht-back" onClick={onBack}><ChevronLeft size={18} strokeWidth={2} />Chats</button>}
        <p className="cmp-eyebrow cht-story__eyebrow"><i className="cht-dot" data-c={t.color} />{t.tags.length ? t.tags.map((x) => `#${x}`).join(' · ') : `${n} ${n === 1 ? 'chat' : 'chats'}`}
          <button type="button" className="cht-done" data-on={t.done ? 'true' : undefined} onClick={() => void window.hollo?.chatsSetDone?.(t.id, !t.done)}>
            <Check size={13} strokeWidth={2.4} />{t.done ? 'Done' : 'Mark done'}</button></p>
        <h3 className="cht-story__title cht-serif" dir="auto">{t.title}</h3>
        <p className="cht-story__sub">
          <Faces names={t.people} />
          <span>{[t.people.length ? `with ${t.people.slice(0, 3).join(', ')}` : '', `${dayMonth(t.createdAt)} → ${when(t.updatedAt)}`, `${n} ${n === 1 ? 'chat' : 'chats'}`].filter(Boolean).join(' · ')}</span>
        </p>
        <div className="cht-know">
          <p className="cht-know__k"><Sparkles size={14} strokeWidth={2} />What Hollo knows so far</p>
          <p dir="auto">{t.summary || 'Notes on this come once the talk pauses for a while.'}</p>
          {open.map((o) => (
            <button key={o.id} type="button" className="cht-todo" data-done={o.done ? 'true' : undefined} onClick={() => void window.hollo?.chatsToggleItem?.(t.id, o.id)}>
              <span className="cht-box">{o.done && <Check size={12} strokeWidth={3} />}</span>
              <span><span dir="auto">{o.text}</span>{o.why && <small dir="auto">{o.why}</small>}</span>
            </button>
          ))}
        </div>
        {hit && (
          <div className="cht-found">
            <p className="cht-sec">Found</p>
            <button type="button" onClick={() => onJump(hit.convId, hit.m.id)}>
              <span dir="auto"><Mark text={short(hit.m.content, 220)} words={words} /></span>
              <small>{dayMonth(hit.m.timestamp)} {clock(hit.m.timestamp)} · Jump there <CornerDownRight size={12} /></small>
            </button>
          </div>
        )}
        {(t.links?.length ?? 0) > 0 && (
          <>
            <p className="cht-sec">Linked</p>
            <div className="cht-links">
              {t.links!.map((l) => {
                const o = threads.get(l.threadId);
                return o ? (
                  <button key={l.threadId} type="button" className="cht-link" onClick={() => onPick(o.id)}>
                    <i className="cht-bar" data-c={o.color} />
                    <span><span dir="auto">{o.title}</span><small>{l.why}</small></span>
                  </button>
                ) : null;
              })}
            </div>
          </>
        )}
        <p className="cht-sec">How it went</p>
        <ol className="cht-tl">
          {runs.map((r, i) => (
            <li key={r.firstId} data-first={i === 0 ? 'true' : undefined}>
              <button type="button" onClick={() => onJump(r.convId, r.firstId)}>
                <span className="cht-tl__when">{when(r.at)}{i === 0 || when(r.at) === 'today' ? ` ${clock(r.at)}` : ''}{r.count > 1 ? ` · ${r.count} questions` : ''}{i === runs.length - 1 && runs.length > 1 ? ' · started' : ''}</span>
                <span className="cht-tl__what" dir={RTL.test(r.first) ? 'rtl' : 'auto'}>“{short(r.first, 110)}”</span>
                {r.answer && <span className="cht-tl__ans" dir="auto">{short(r.answer.replace(/\s+/g, ' '), 120)}</span>}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="cht-actions">
        <button type="button" className="cht-btn" data-pri="true" onClick={onContinue}><ArrowRight size={17} strokeWidth={2} />Continue this chat</button>
        {latest && <button type="button" className="cht-btn" onClick={() => onJump(latest.convId, latest.firstId)}>Jump there</button>}
      </div>
    </article>
  );
};

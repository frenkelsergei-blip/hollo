/**
 * The Gallery's list of apps: filter by kind, cards or a list, and a page for each app.
 */
import { useState } from 'react';
import { ArrowLeft, LayoutGrid, List, Sparkles } from 'lucide-react';
import { pluginIconDrawing } from './pluginIcons';
import type { AppInfo } from './appInfo';

export interface GalleryItem {
  id: string;
  name: string;
  icon?: string;
  by: string;
  info: AppInfo;
  /** Why it is suggested to you */
  why?: string;
  addLabel?: string;
  onAdd: () => void;
}

/** How many show before "Show more" */
const PAGE = 12;
const VIEW_KEY = 'hollo.gallery.view';

const savedView = (): 'cards' | 'list' | null => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(VIEW_KEY) : null;
  return v === 'cards' || v === 'list' ? v : null;
};

export function GalleryBrowser({ items, phone, searching }: { items: GalleryItem[]; phone?: boolean; searching: boolean }) {
  const [tag, setTag] = useState('');
  const [view, setView] = useState<'cards' | 'list'>(() => savedView() || (phone ? 'list' : 'cards'));
  const [openId, setOpenId] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const tags = [...new Set(items.flatMap((i) => i.info.tags))];
  // A filter whose last app you just added goes back to All
  const active = tags.includes(tag) ? tag : '';
  const featured = !searching && !active && items.length > 1 ? (items.find((i) => i.why) || items[0]) : null;
  const shown = (active ? items.filter((i) => i.info.tags.includes(active)) : items).filter((i) => !featured || i.id !== featured.id);
  const open = items.find((i) => i.id === openId);

  const pick = (v: 'cards' | 'list') => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const add = (i: GalleryItem) =>
    phone ? <span className="pm-phone-hint">Add it on your computer</span> : <button type="button" className="gal__add" onClick={i.onAdd}>{i.addLabel || 'Add'}</button>;

  if (open) return <AppDetailPage name={open.name} icon={open.icon} by={open.by} info={open.info} actions={add(open)} onBack={() => setOpenId('')} />;
  if (!items.length) return <p className="pm-empty">{searching ? 'No app matches that.' : 'You have every app in the Gallery already.'}</p>;

  return (
    <>
      {featured && (() => {
        const HeroIcon = pluginIconDrawing(featured.icon);
        return (
          <section className="gal__hero" aria-label={`Featured: ${featured.name}`}>
            <div className="gal__hero-body">
              <span className="gal__label"><Sparkles size={12} strokeWidth={2} /> Featured{featured.info.tags[0] ? ` · ${featured.info.tags[0]}` : ''}</span>
              <span className="gal__hero-icon"><HeroIcon size={26} strokeWidth={1.7} /></span>
              <h3 dir="auto">{featured.name}</h3>
              {featured.why && <span className="gal__why"><Sparkles size={13} strokeWidth={1.8} /> {featured.why}</span>}
              <p dir="auto">{featured.info.summary}</p>
              <div className="gal__meta">
                {phone ? (
                  <span className="pm-phone-hint">Add it on your computer</span>
                ) : (
                  <button type="button" className="gal__get" onClick={featured.onAdd}>{featured.addLabel || 'Add'}</button>
                )}
                <button type="button" className="gal__hero-more" onClick={() => setOpenId(featured.id)}>Learn more</button>
                <span>by {featured.by}</span>
              </div>
            </div>
          </section>
        );
      })()}
      <div className="gal__filters">
        <div className="gal__chips" role="group" aria-label="Filter by kind">
          {['', ...tags].map((t) => (
            <button key={t || 'all'} type="button" aria-pressed={active === t} onClick={() => { setTag(t); setLimit(PAGE); }}>{t || 'All'}</button>
          ))}
        </div>
        <div className="gal__views" role="group" aria-label="View">
          <button type="button" aria-label="Cards" aria-pressed={view === 'cards'} onClick={() => pick('cards')}><LayoutGrid size={16} /></button>
          <button type="button" aria-label="List" aria-pressed={view === 'list'} onClick={() => pick('list')}><List size={16} /></button>
        </div>
      </div>
      <div className={view === 'cards' ? 'gal__grid' : 'gal__list'}>
        {shown.slice(0, limit).map((i) => {
          const Icon = pluginIconDrawing(i.icon);
          return (
            <div key={i.id} className={view === 'cards' ? 'gal__card' : 'gal__row'}>
              <button type="button" className="gal__open" onClick={() => setOpenId(i.id)}>
                <span className="gal__icon"><Icon size={22} strokeWidth={1.7} /></span>
                <span className="gal__text">
                  <b dir="auto">{i.name}</b>
                  {i.why && <span className="pm-why"><Sparkles size={12} strokeWidth={1.8} /> {i.why}</span>}
                  <span className="gal__desc gal__desc--short" dir="auto">{i.info.summary}</span>
                  <span className="gal__tags">{i.info.connects.slice(0, 2).map((c) => <i key={c.name}>{c.name}</i>)}</span>
                </span>
              </button>
              {add(i)}
            </div>
          );
        })}
      </div>
      {shown.length > limit && <button type="button" className="pm-link gal__more" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit})</button>}
    </>
  );
}

export function AppDetailPage({
  name,
  icon,
  by,
  info,
  actions,
  backLabel = 'All apps',
  onBack,
}: {
  name: string;
  icon?: string;
  by: string;
  info: AppInfo;
  actions?: React.ReactNode;
  backLabel?: string;
  onBack: () => void;
}) {
  const Icon = pluginIconDrawing(icon);
  return (
    <article className="gal__page">
      <button type="button" className="pm-link gal__back" onClick={onBack}><ArrowLeft size={14} /> {backLabel}</button>
      <header>
        <span className="gal__icon"><Icon size={24} strokeWidth={1.7} /></span>
        <div>
          <h3 dir="auto">{name}</h3>
          <span className="gal__by">{by}{info.tags.length ? ` · ${info.tags.join(', ')}` : ''}</span>
        </div>
        {actions && <div className="gal__page-acts">{actions}</div>}
      </header>
      <p dir="auto">{info.summary}</p>
      {info.connects.length > 0 && (
        <section>
          <h4>Connects to</h4>
          <dl>{info.connects.map((c) => <div key={c.name}><dt>{c.name}</dt><dd>{c.note}</dd></div>)}</dl>
        </section>
      )}
      <section>
        <h4>What it does</h4>
        <ul>{info.does.map((d) => <li key={d} dir="auto">{d}</li>)}</ul>
      </section>
      {info.asks.length > 0 && (
        <section>
          <h4>Then ask Hollo</h4>
          <div className="gal__asks">{info.asks.map((a) => <span key={a}>“{a}”</span>)}</div>
        </section>
      )}
    </article>
  );
}

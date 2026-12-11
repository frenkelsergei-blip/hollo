import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, HardDrive, Brain, CalendarDays, CalendarRange, ChevronDown, Compass, Repeat, ChevronsLeft, ChevronsRight, FolderDown, FolderGit2, Inbox, LayoutGrid, LifeBuoy, MessageSquare, Mic, Plug, Settings, X } from 'lucide-react';
import type { NavView } from '../../types/hollo';
import { BAR_MAX, offeredScreens, splitBar } from './tabBar';
import { useI18n } from '../../i18n';

/** The tabs always on top of the panel, and the screens each one shows. Apps never add tabs on
 *  their own: you pin the ones you use (Apps screen), so the bar stays short however many you add. */
export const PANEL_TABS: Array<{ label: string; view: NavView; icon: React.ElementType; also?: NavView[] }> = [
  { label: 'Today', view: 'dashboard', icon: CalendarDays },
  { label: 'Discover', view: 'discover', icon: Compass },
  { label: 'Routines', view: 'automations', icon: Repeat, also: ['watches', 'helpers'] },
];
/** How many plugin screens you can pin. The bar shows as many as fit its count (5 items on the phone,
 *  7 on the computer, both lower in Settings → Features); the rest are listed at the top of More. */
export const PIN_LIMIT = 5;
/** Pins the phone's bar shows by default (5 items: 3 fixed tabs, 1 pin, More) */
export const PHONE_PIN_LIMIT = BAR_MAX.phone - 1 - PANEL_TABS.length;

export const computerLabelFor = (platform?: string): string => {
  const os = typeof platform === 'string' && platform ? platform : typeof window !== 'undefined' && typeof window.hollo?.platform === 'string' ? window.hollo.platform : '';
  return os === 'win32' ? 'This PC' : os === 'darwin' ? 'This Mac' : 'This computer';
};

/** The More menu: always this short list. Every app's screen lives under Apps (the view is still
 *  called 'plugins'; 'spaces' is an old name for the same page). */
export const MORE: Array<{ label: string; view: NavView; icon: React.ElementType; also?: NavView[]; section?: 'workspace' | 'system' }> = [
  { label: 'Inbox', view: 'needs', icon: Inbox, section: 'workspace' },
  { label: 'Calendar', view: 'calendar', icon: CalendarRange, section: 'workspace' },
  { label: 'Apps', view: 'plugins', icon: LayoutGrid, also: ['spaces'], section: 'workspace' },
  { label: 'Chats', view: 'conversations', icon: MessageSquare, section: 'workspace' },
  { label: 'Memory', view: 'brain', icon: Brain, also: ['knowledge', 'brain_settings'], section: 'workspace' },
  { label: 'Connections', view: 'connections', icon: Plug, section: 'system' },
  { label: 'Usage', view: 'usage', icon: BarChart3, section: 'system' },
  // Each system names its own: This Mac / This PC (the phone shows the computer it is paired with)
  { label: computerLabelFor(), view: 'computer', icon: HardDrive, section: 'system' },
  { label: 'Help', view: 'help', icon: LifeBuoy, section: 'system' },
  { label: 'Settings', view: 'system', icon: Settings, also: ['router', 'profile', 'messages_settings'], section: 'system' },
];

/** Where an app came from: with Hollo, the Gallery, built by you in Hollo, or added from a file */
export type AppOrigin = 'hollo' | 'gallery' | 'mine' | 'file';

/** An app's screen: opened from Apps or pinned as a tab. */
export interface PluginScreen { view: NavView; label: string; icon: React.ElementType; description?: string; defaultTab?: boolean; /** Where it came from (its tile says so) */ origin?: AppOrigin }

/** Icons for the built-in plugins' screens (extension screens bring their own). */
export const PLUGIN_ICONS: Record<string, React.ElementType> = { needs: Inbox, projects: FolderGit2, meetings: Mic, chatfiles: FolderDown };

/** The pinned plugin screens, in order: your choice, or the plugins' own default until you choose. */
export const pinnedScreens = (screens: PluginScreen[], pinned: NavView[] | undefined, hidden: NavView[], limit = PIN_LIMIT, autofill = true) =>
  offeredScreens(screens, pinned, hidden, limit, autofill);

/** Every screen you can hide from the panel (Settings → Features). */
export const PANEL_DESTINATIONS: Array<{ id: NavView; label: string }> = [
  ...PANEL_TABS.map((t) => ({ id: t.view, label: t.label })),
  { id: 'watches', label: 'Watches' },
  { id: 'helpers', label: 'Helpers' },
  ...MORE.filter((m) => m.view !== 'system' && m.view !== 'plugins').map((m) => ({ id: m.view, label: m.label })),
];

/** The panel's widths on the computer: beside the chat, wide, or nearly all of the window (the chat folds into a rail). */
export type PanelSize = 'half' | 'wide' | 'full';
export const PANEL_SIZES: PanelSize[] = ['half', 'wide', 'full'];
/** The panel's share of the window at each size (full leaves the chat's rail, see --rail-w in companion.css) */
const SIZE_SHARE: Record<PanelSize, (win: number) => number> = { half: () => 0.555, wide: () => 0.72, full: (win) => 1 - 104 / win };

interface CompanionPanelProps {
  view: NavView;
  phone: boolean;
  hostPlatform?: string;
  hidden: NavView[];
  needsCount: number;
  /** Plugin screens: all of them are on the Plugins screen; these are the ones pinned as tabs */
  pinned?: PluginScreen[];
  /** How many items the tab bar shows, More included (5 on the phone, 7 on the computer, or fewer: Settings → Features) */
  barItems?: number;
  /** How wide the panel is on the computer (the phone's sheet has its own half and full) */
  size?: PanelSize;
  onSize?: (size: PanelSize) => void;
  /** Called while the user drags the panel's left edge on desktop */
  onDraggingChange?: (dragging: boolean) => void;
  onNavigate: (view: NavView) => void;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Everything that isn't the conversation opens here: beside the chat on the computer, as a pull-up sheet
 * on the phone (a sheet: its grab bar swipes up to full screen and down to close).
 */
/** The panel's tabs, in order: the fixed ones, then the plugin screens you pinned. */
export const panelTabs = (hidden: NavView[], pinned: PluginScreen[] = [], fixedShown = PANEL_TABS.length) =>
  [...PANEL_TABS.filter((t) => !hidden.includes(t.view)).slice(0, fixedShown), ...pinned.map((x) => ({ label: x.label, view: x.view, also: undefined as NavView[] | undefined }))].filter((t) => !hidden.includes(t.view));

export const CompanionPanel: React.FC<CompanionPanelProps> = ({ view, phone, hostPlatform, hidden, needsCount, pinned = [], barItems, size = 'half', onSize, onDraggingChange, onNavigate, onClose, children }) => {
  const { t, isRtl } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  // On the computer, pinned tabs that don't fit the panel's width move into More (never cut off)
  const pinKey = pinned.map((x) => x.view).join();
  const [fit, setFit] = useState(pinned.length);
  // At most 7 items on the computer (3 fixed tabs, 3 pins, More) and 5 on the phone (3 fixed, 1 pin, More),
  // or fewer if you chose so in Settings → Features. Further pins, fixed tabs that don't get a place, and
  // (on the computer) pins that don't fit the panel's width are listed at the top of More. On the phone the
  // labels shorten instead, so the bar keeps its 5 (a long tab name used to push the pin out).
  const fixedTabs = PANEL_TABS.filter((t) => !hidden.includes(t.view));
  const { fixedShown, pinsShown } = splitBar(barItems ?? (phone ? BAR_MAX.phone : BAR_MAX.desktop), fixedTabs.length, pinned.length);
  const cap = phone ? pinsShown : Math.min(fit, pinsShown);
  const shownPins = pinned.slice(0, cap);
  const overflowPins = pinned.slice(cap).filter((x) => !hidden.includes(x.view));
  const tabs = panelTabs(hidden, shownPins, fixedShown);
  const overflowItems = [
    ...fixedTabs.slice(fixedShown).map((t) => ({ label: t.label, view: t.view, icon: t.icon, also: t.also })),
    ...overflowPins.map((x) => ({ label: x.label, view: x.view, icon: x.icon, also: undefined as NavView[] | undefined })),
  ];
  const shownOrOverflow = new Set<NavView>([...tabs.map((x) => x.view), ...overflowItems.map((x) => x.view)]);
  const baseMore = MORE.filter((m) => !hidden.includes(m.view) && !shownOrOverflow.has(m.view)).map((m) => (m.view === 'computer' ? { ...m, label: computerLabelFor(hostPlatform) } : m));
  const more = [...overflowItems, ...baseMore];
  const moreSections: Array<{ label: string; items: typeof more }> = [
    ...(overflowItems.length ? [{ label: 'Pinned', items: overflowItems }] : []),
    { label: 'Workspace', items: baseMore.filter((m) => m.section === 'workspace') },
    { label: 'System', items: baseMore.filter((m) => m.section === 'system') },
  ].filter((s) => s.items.length > 0);
  // An app's screen that isn't pinned shows as "Apps" being open
  const onTab = tabs.find((t) => t.view === view || t.also?.includes(view));
  const inMore = onTab ? undefined : more.find((m) => m.view === view || m.also?.includes(view) || (m.view === 'system' && view.startsWith('settings:')))
    ?? (view === 'needs' || view === 'projects' || view.startsWith('ext:') ? MORE.find((m) => m.view === 'plugins') : undefined);
  const needsBadge = needsCount > 0 && !tabs.some((t) => t.view === 'needs');

  const [drag, setDrag] = useState(0);
  const [full, setFull] = useState(false);
  const start = useRef<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  // Re-measure pinned tabs only when pins, panel width, or device mode change — never on tab click (`view`),
  // so switching tabs never causes pinned tabs to flash into the bar and jump back out.
  useEffect(() => {
    setFit(pinned.length);
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    let w = nav.clientWidth;
    const ro = new ResizeObserver(() => { if (Math.abs(nav.clientWidth - w) > 2) { w = nav.clientWidth; setFit(pinned.length); } });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [phone, pinKey, size, barItems]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || phone || fit <= 0) return;
    if (nav.scrollWidth > nav.clientWidth + 2) setFit((f) => Math.max(0, f - 1));
  });
  useEffect(() => {
    if (!phone) return;
    // scroll only the tab row (scrollIntoView also scrolled the page sideways)
    const nav = navRef.current;
    const on = nav?.querySelector<HTMLElement>('[data-on]');
    if (nav && on) nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [phone, view]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  // Only the grab bar drags the sheet (the tabs never move it): swipe up for full screen,
  // down from full back to half, and down from half to close.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!phone) return;
    start.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    setDrag(e.clientY - start.current);
  };
  const onPointerUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (drag < -50) setFull(true);
    else if (drag > 70) { if (full) setFull(false); else onClose(); }
    setDrag(0);
  };

  // The computer: drag the panel's left edge smoothly to any of the three widths (directional snap so a
  // deliberate drag commits instead of snapping back), or step with the arrows in the corner.
  const step = PANEL_SIZES.indexOf(size);
  const [edge, setEdge] = useState<number | null>(null);
  const edgeStart = useRef<{ x: number; w: number; win: number; startShare: number } | null>(null);
  const onEdgeDown = (e: React.PointerEvent) => {
    if (phone || !onSize) return;
    const panel = (e.currentTarget as HTMLElement).parentElement;
    const app = panel?.parentElement;
    if (!panel || !app) return;
    const w = panel.getBoundingClientRect().width;
    const win = app.getBoundingClientRect().width;
    edgeStart.current = { x: e.clientX, w, win, startShare: w / win };
    onDraggingChange?.(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onEdgeMove = (e: React.PointerEvent) => {
    const s = edgeStart.current;
    if (!s) return;
    const dx = isRtl ? e.clientX - s.x : s.x - e.clientX;
    setEdge(Math.max(s.win * 0.45, Math.min(s.win - 104, s.w + dx)));
  };
  const onEdgeUp = () => {
    const s = edgeStart.current;
    edgeStart.current = null;
    onDraggingChange?.(false);
    if (!s || edge === null || !onSize) { setEdge(null); return; }
    const share = edge / s.win;
    const delta = share - s.startShare;
    let chosen: PanelSize;
    if (Math.abs(delta) > 0.045) {
      const dir = delta > 0 ? 1 : -1;
      const idx = PANEL_SIZES.indexOf(size);
      if (dir > 0 && share > 0.80) chosen = 'full';
      else if (dir < 0 && share < 0.61) chosen = 'half';
      else chosen = PANEL_SIZES[Math.max(0, Math.min(PANEL_SIZES.length - 1, idx + dir))];
    } else {
      chosen = PANEL_SIZES.reduce((best, k) => (Math.abs(SIZE_SHARE[k](s.win) - share) < Math.abs(SIZE_SHARE[best](s.win) - share) ? k : best), size);
    }
    setEdge(null);
    onSize(chosen);
  };

  return (
    <aside className="cmp-panel" aria-label="Panel" data-full={phone && full ? 'true' : undefined} data-dragging={drag || edge !== null ? 'true' : undefined}
      style={edge !== null ? ({ width: `${edge}px` } as React.CSSProperties) : drag > 0 ? ({ '--drag': `${drag}px` } as React.CSSProperties) : drag < 0 && !full ? ({ '--sheet-h': `calc(76dvh + ${-drag}px)` } as React.CSSProperties) : undefined}>
      {!phone && onSize && (
        <div className="cmp-panel__edge" role="separator" aria-orientation="vertical" aria-label="Drag to make the panel wider or narrower"
          title="Drag to resize · double-click to switch" onPointerDown={onEdgeDown} onPointerMove={onEdgeMove} onPointerUp={onEdgeUp} onPointerCancel={onEdgeUp}
          onDoubleClick={() => onSize(size === 'half' ? 'wide' : 'half')}>
          <span />
        </div>
      )}
      <div className="cmp-panel__grab" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <span />
      </div>
      <header className="cmp-panel__top">
        <nav className="cmp-tabs" ref={navRef}>
          {tabs.map((tabItem) => (
            <React.Fragment key={tabItem.view}>
              <button type="button" data-on={tabItem === onTab ? 'true' : undefined} onClick={() => onNavigate(tabItem.view)} title={t(tabItem.label)}>
                <span className="cmp-tabs__label">{t(tabItem.label)}</span>
                {tabItem.view === 'needs' && needsCount > 0 && <em className="cmp-tabs__badge">{needsCount}</em>}
              </button>
              {/* the dot between tabs is its own item, so it sits exactly halfway however the row is spaced */}
              <span className="cmp-tabs__sep" aria-hidden>·</span>
            </React.Fragment>
          ))}
          <div className="cmp-more" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" data-on={inMore ? 'true' : undefined} aria-haspopup="true" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
              <span className="cmp-tabs__label">{inMore ? t(inMore.label) : t('More')}</span>
              {needsBadge && !menuOpen && <i className="cmp-more__dot" aria-label={`${needsCount} need you`} />}
              <ChevronDown size={16} strokeWidth={1.8} />
            </button>
            {menuOpen && !phone && (
              <div className="cmp-menu" role="menu">
                {moreSections.map((sec) => (
                  <div key={sec.label} className="cmp-menu__group">
                    <span className="cmp-menu__sec">{t(sec.label)}</span>
                    {sec.items.map((m) => {
                      const Icon = m.icon;
                      const active = inMore?.view === m.view;
                      return (
                        <button key={m.view} type="button" role="menuitem" data-on={active ? 'true' : undefined} onClick={() => { setMenuOpen(false); onNavigate(m.view); }}>
                          <Icon size={17} strokeWidth={1.65} />
                          <span>{t(m.label)}</span>
                          {((m.view === 'plugins' && needsBadge && !overflowPins.some((x) => x.view === 'needs')) || (m.view === 'needs' && needsCount > 0)) && <em>{needsCount}</em>}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            {menuOpen && phone && createPortal(
              <div className="cmp-bsheet-scrim" onClick={() => setMenuOpen(false)}>
                <div className="cmp-bsheet" role="menu" aria-label={t('More')} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                  <div className="cmp-bsheet__grab"><span /></div>
                  <div className="cmp-bsheet__head">
                    <strong>{t('More')}</strong>
                    <button type="button" className="cmp-bsheet__close" onClick={() => setMenuOpen(false)} aria-label={t('Close')}><X size={18} /></button>
                  </div>
                  <div className="cmp-bsheet__body">
                    {moreSections.map((sec) => (
                      <div key={sec.label} className="cmp-bsheet__sec">
                        <span className="cmp-bsheet__lbl">{t(sec.label)}</span>
                        <div className="cmp-bsheet__grid">
                          {sec.items.map((m) => {
                            const Icon = m.icon;
                            const active = inMore?.view === m.view;
                            return (
                              <button key={m.view} type="button" role="menuitem" className="cmp-bsheet__tile" data-on={active ? 'true' : undefined} onClick={() => { setMenuOpen(false); onNavigate(m.view); }}>
                                <Icon size={20} strokeWidth={1.65} />
                                <span>{t(m.label)}</span>
                                {((m.view === 'plugins' && needsBadge && !overflowPins.some((x) => x.view === 'needs')) || (m.view === 'needs' && needsCount > 0)) && <em>{needsCount}</em>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>,
              document.body,
            )}
          </div>
        </nav>
        {!phone && onSize && (
          <div className="cmp-size" role="group" aria-label="Panel width">
            <button type="button" onClick={() => onSize(PANEL_SIZES[step - 1])} disabled={step <= 0}
              aria-label={t('Narrow panel')} title={t('Narrow panel')}>
              {isRtl ? <ChevronsLeft size={19} strokeWidth={1.8} /> : <ChevronsRight size={19} strokeWidth={1.8} />}
            </button>
            <span className="cmp-size__dots">
              {PANEL_SIZES.map((k) => (
                <button key={k} type="button" data-on={k === size ? 'true' : undefined} onClick={() => onSize(k)}
                  aria-label={k === 'half' ? 'Beside the chat' : k === 'wide' ? 'Wide' : 'Full'} title={k === 'half' ? 'Beside the chat' : k === 'wide' ? 'Wide' : 'Full'}><i /></button>
              ))}
            </span>
            <button type="button" onClick={() => onSize(PANEL_SIZES[step + 1])} disabled={step >= PANEL_SIZES.length - 1}
              aria-label={t('Widen panel')} title={t('Widen panel')}>
              {isRtl ? <ChevronsRight size={19} strokeWidth={1.8} /> : <ChevronsLeft size={19} strokeWidth={1.8} />}
            </button>
          </div>
        )}
        <button type="button" className="cmp-panel__close" onClick={onClose} aria-label={t('Close')} title={t('Close')}>
          <X size={20} strokeWidth={1.7} />
        </button>
      </header>
      <div className="cmp-panel__body">{children}</div>
    </aside>
  );
};


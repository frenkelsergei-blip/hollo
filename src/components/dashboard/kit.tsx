/**
 * The dashboard's card anatomy (glyph, figure, rows, glance body) and its data hook, shared by the
 * built-in widgets and the widgets that extensions add.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type Tone = 'rose' | 'sage' | 'sand' | 'lilac';
export const SW = 1.6; // line-icon stroke, as in the concept

// ---------- Data hook ----------

export function useWidgetData<T>(type: string, config: Record<string, string> | undefined, refreshMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [at, setAt] = useState<number | null>(null);
  const reqId = useRef(0);
  const cfgKey = JSON.stringify(config || {});
  const load = useCallback(
    async (force = false) => {
      if (!window.hollo?.widgetData) return;
      const id = ++reqId.current;
      setLoading(true);
      const res: { ok: boolean; data?: unknown; error?: string } = await window.hollo.widgetData(type, JSON.parse(cfgKey), force).catch((e) => ({ ok: false, error: String(e) }));
      if (id !== reqId.current) return;
      setLoadedKey(cfgKey);
      if (res.ok) {
        setData(res.data as T);
        setError(null);
        setAt(Date.now());
      } else {
        setData(null);
        setError(res.error || 'Unavailable');
      }
      setLoading(false);
    },
    [type, cfgKey]
  );
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), refreshMs);
    return () => window.clearInterval(t);
  }, [load, refreshMs]);
  return { data: loadedKey === cfgKey ? data : null, error: loadedKey === cfgKey ? error : null, loading: loading || loadedKey !== cfgKey, at, reload: () => load(true) };
}

export function timeAgo(iso?: string): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

// ---------- Studio card anatomy ----------

/** Small tinted icon tile (concept: .glyph) */
export const Glyph: React.FC<{ icon: LucideIcon; tone: Tone; large?: boolean }> = ({ icon: Icon, tone, large }) => (
  <span className={`dash-glyph ${large ? 'dash-glyph--lg' : ''}`} data-tone={tone} aria-hidden="true">
    <Icon strokeWidth={SW} />
  </span>
);

/** The big serif figure and its detail line (concept: .glance-card > strong + .widget-detail) */
export const Figure: React.FC<{ value: React.ReactNode; detail?: React.ReactNode; accent?: boolean; aside?: React.ReactNode }> = ({ value, detail, accent, aside }) => (
  <div className="dash-figure">
    <div className="dash-figure__main">
      <strong className="dash-figure__value" data-accent={accent ? 'true' : undefined} dir="auto">
        {value}
      </strong>
      {detail && (
        <span className="dash-figure__detail" dir="auto">
          {detail}
        </span>
      )}
    </div>
    {aside && <div className="dash-figure__aside">{aside}</div>}
  </div>
);

export const Muted: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => <div className={`dash-muted ${className || ''}`}>{children}</div>;

export const Loading: React.FC<{ error?: string | null; loading?: boolean }> = ({ error, loading = true }) => (
  <Muted className="dash-loading">{loading ? 'Loading…' : error || 'Unavailable'}</Muted>
);

/** Hairline list row (concept: .list-row, compact) */
export const Row: React.FC<{ children: React.ReactNode; onClick?: () => void; title?: string }> = ({ children, onClick, title }) =>
  onClick ? (
    <button type="button" title={title} onClick={onClick} className="dash-row dash-row--button">
      {children}
    </button>
  ) : (
    <div title={title} className="dash-row">
      {children}
    </div>
  );

export const SubHead: React.FC<{ children: React.ReactNode; extra?: React.ReactNode }> = ({ children, extra }) => (
  <div className="dash-subhead">
    <span>{children}</span>
    {extra}
  </div>
);

export const TextLink: React.FC<{ onClick: () => void; children: React.ReactNode; muted?: boolean }> = ({ onClick, children, muted }) => (
  <button type="button" onClick={onClick} className="dash-link" data-muted={muted ? 'true' : undefined}>
    {children}
    <ChevronRight strokeWidth={SW} />
  </button>
);

export const IconBtn: React.FC<{ title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }> = ({ title, onClick, children, danger }) => (
  <button type="button" className="dash-icon-btn" data-danger={danger ? 'true' : undefined} title={title} aria-label={title} onClick={onClick}>
    {children}
  </button>
);

/** Phone glance card body (concept .glance-card): serif figure, detail line and the hairline data footer. */
export const GlanceBody: React.FC<{ value: React.ReactNode; detail?: React.ReactNode; data?: React.ReactNode[]; accent?: boolean; lines?: boolean; children?: React.ReactNode }> = ({
  value,
  detail,
  data,
  accent,
  lines,
  children,
}) => (
  <div className="dash-glance-body">
    <strong className="dash-figure__value" data-accent={accent ? 'true' : undefined} dir="auto">
      {value}
    </strong>
    {detail && (
      <span className="dash-figure__detail" dir="auto">
        {detail}
      </span>
    )}
    {children}
    {data && data.filter(Boolean).length > 0 && (
      <div className={`dash-data ${lines ? 'dash-data--lines' : ''}`}>
        {data.filter(Boolean).map((d, i) => (
          <span key={i} dir="auto">
            {d}
          </span>
        ))}
      </div>
    )}
  </div>
);


import React, { useState } from 'react';
import { ChevronDown, Globe } from 'lucide-react';

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Numbered source links under an answer, matching the [1], [2] citations in the text. */
export const SourceChips: React.FC<{ sources?: Array<{ title: string; url: string }>; max?: number; collapsed?: boolean }> = ({ sources, max = 6, collapsed }) => {
  const [open, setOpen] = useState(false);
  if (!sources || sources.length === 0) return null;
  // Collapsed (the companion chat): one small "Sources" pill with the first sites' names; tap to list them
  if (collapsed && !open) {
    const names = Array.from(new Set(sources.map((s) => domainOf(s.url).split('.').slice(-2, -1)[0] || domainOf(s.url)))).slice(0, 2);
    return (
      <button type="button" className="orion-sources-pill" onClick={() => setOpen(true)} aria-expanded={false}>
        <Globe size={13} strokeWidth={1.7} />
        <span>Sources · {sources.length}</span>
        <em>{names.join(', ')}</em>
        <ChevronDown size={13} strokeWidth={1.8} />
      </button>
    );
  }
  return (
    <div className="orion-sources mt-2.5 flex flex-wrap gap-1.5" onDoubleClick={collapsed ? () => setOpen(false) : undefined}>
      {sources.slice(0, max).map((s, i) => (
        <a
          key={`${s.url}-${i}`}
          href={s.url}
          target="_blank"
          rel="noreferrer"
          title={s.title}
          className="orion-source inline-flex items-center gap-1.5 max-w-[220px] text-[10.5px] px-2 py-1 rounded-lg no-underline hover:opacity-90"
          style={{ background: 'var(--pill-bg)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <span className="orion-source__n font-semibold" style={{ color: 'var(--accent-primary)' }}>
            {i + 1}
          </span>
          <Globe className="w-3 h-3 shrink-0 opacity-60" strokeWidth={1.6} />
          <span className="truncate">{domainOf(s.url)}</span>
        </a>
      ))}
    </div>
  );
};

import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';

/** Pretty short label for a feed URL or handle while preserving the full value. */
export function shortChipLabel(raw: string): string {
  const s = raw.trim();
  if (!s) return s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\./i, '');
      const path = u.pathname.replace(/\/+$/, '');
      if (!path || path === '/') return host;
      const tail = path.length > 26 ? `${path.slice(0, 24)}…` : path;
      return `${host}${tail}`;
    } catch {
      return s;
    }
  }
  return s;
}

export function splitTagString(raw?: string): string[] {
  return String(raw || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface TagChipInputProps {
  items: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  addLabel?: string;
  emptyHint?: string;
  disabled?: boolean;
  /** Optional normalizer applied to each added token (return '' to ignore invalid tokens). */
  normalize?: (raw: string) => string;
  /** Optional custom display formatter for each chip. */
  formatLabel?: (item: string) => string;
  /** Optional split regex when pasting/typing (defaults to commas/newlines). */
  splitPattern?: RegExp;
  dir?: 'ltr' | 'rtl' | 'auto';
  ariaLabel?: string;
}

export const TagChipInput: React.FC<TagChipInputProps> = ({
  items,
  onChange,
  placeholder = 'Add an item…',
  addLabel = 'Add',
  emptyHint,
  disabled,
  normalize,
  formatLabel = shortChipLabel,
  splitPattern = /[\n,]+/,
  dir = 'ltr',
  ariaLabel,
}) => {
  const [draft, setDraft] = useState('');

  const commit = (raw: string) => {
    const parts = raw
      .split(splitPattern)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    const seen = new Set(items.map((x) => x.toLowerCase()));
    const added: string[] = [];
    for (const part of parts) {
      const val = normalize ? normalize(part) : part;
      if (!val) continue;
      const k = val.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      added.push(val);
    }
    if (added.length) onChange([...items, ...added]);
    setDraft('');
  };

  const removeAt = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="tag-chip-box">
      {items.length > 0 ? (
        <div className="tag-chip-list">
          {items.map((item, idx) => (
            <span key={`${item}-${idx}`} className="tag-chip" title={item}>
              <bdi dir={dir}>{formatLabel(item)}</bdi>
              {!disabled && (
                <button
                  type="button"
                  className="tag-chip__x"
                  aria-label={`Remove ${item}`}
                  onClick={() => removeAt(idx)}
                >
                  <X size={12} strokeWidth={2.2} />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : emptyHint ? (
        <p className="tag-chip-empty">{emptyHint}</p>
      ) : null}

      {!disabled && (
        <div className="tag-chip-row">
          <input
            type="text"
            className="tag-chip-input"
            value={draft}
            dir={dir}
            aria-label={ariaLabel || placeholder}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                commit(draft);
              } else if (e.key === 'Backspace' && !draft && items.length > 0) {
                removeAt(items.length - 1);
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (text && splitPattern.test(text)) {
                e.preventDefault();
                commit(`${draft} ${text}`);
              }
            }}
          />
          <button
            type="button"
            className="tag-chip-add"
            disabled={!draft.trim()}
            onClick={() => commit(draft)}
          >
            <Plus size={14} strokeWidth={2.1} />
            <span>{addLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
};

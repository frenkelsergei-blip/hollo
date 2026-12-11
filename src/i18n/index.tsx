import React, { createContext, useContext } from 'react';
import { HE_STRINGS } from './he';

export type UiLang = 'en' | 'he';

/**
 * Pure translation lookup usable both inside React components (via `useI18n`)
 * and in plain helpers/utilities (`translateText`).
 */
export function translateText(
  text: string,
  lang: UiLang,
  vars?: Record<string, string | number>,
): string {
  const base = lang === 'he' ? (HE_STRINGS[text] ?? text) : text;
  if (!vars) return base;
  let out = base;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

/** Reads the currently active document UI language (for non-React helpers). */
export function currentUiLang(): UiLang {
  if (typeof document !== 'undefined' && document.documentElement.dataset.lang === 'he') return 'he';
  return 'en';
}

export interface I18nValue {
  lang: UiLang;
  isRtl: boolean;
  t: (text: string, vars?: Record<string, string | number>) => string;
}

const DEFAULT_I18N: I18nValue = {
  lang: 'en',
  isRtl: false,
  t: (text, vars) => translateText(text, 'en', vars),
};

export const I18nContext = createContext<I18nValue>(DEFAULT_I18N);

export const I18nProvider: React.FC<{ lang: UiLang; children: React.ReactNode }> = ({ lang, children }) => {
  const value: I18nValue = React.useMemo(
    () => ({
      lang,
      isRtl: lang === 'he',
      t: (text: string, vars?: Record<string, string | number>) => translateText(text, lang, vars),
    }),
    [lang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

import React from 'react';
import { problemReportUrl } from '../../electron/engine/reportProblem';
import { currentUiLang, translateText } from '../i18n';

declare const __APP_VERSION__: string;

export const reportUrl = (error?: string): string =>
  problemReportUrl({ version: __APP_VERSION__, system: navigator.platform, error });

/** If a screen breaks, say so and offer a way back, instead of leaving a blank window. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[crash]', error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const lang = currentUiLang();
    const t = (s: string) => translateText(s, lang);
    const button: React.CSSProperties = { font: 'inherit', padding: '10px 18px', borderRadius: 999, border: '1px solid currentColor', background: 'transparent', color: 'inherit', cursor: 'pointer', textDecoration: 'none' };
    return (
      <div role="alert" dir={lang === 'he' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 14, padding: 32, textAlign: 'center', background: '#1b1414', color: '#f6e9dc' }}>
        <h1 style={{ margin: 0 }}>{t('Something went wrong.')}</h1>
        <p style={{ margin: 0 }}>{t('Your chats and settings are safe.')}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" style={button} onClick={() => window.location.reload()}>{t('Reload Hollo')}</button>
          <a style={button} href={reportUrl(`${error.name}: ${error.message}\n${(error.stack || '').split('\n').slice(1, 6).join('\n')}`)} target="_blank" rel="noreferrer">{t('Report this problem')}</a>
        </div>
      </div>
    );
  }
}

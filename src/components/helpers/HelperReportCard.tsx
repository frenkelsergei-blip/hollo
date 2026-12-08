/**
 * A helper's report, as Hollo passes it on in the chat: the helper's face and role, what it found, and
 * a couple of things to do with it.
 */
import React, { useState } from 'react';
import { ExternalLink, Loader2, Pause, RefreshCw } from 'lucide-react';
import type { ChatMessage } from '../../types/hollo';
import { HelperAvatar } from './HelperAvatar';
import '../../styles/helpers.css';

const rtl = (s?: string) => (s && /^[^A-Za-z֐-׿]*[֐-׿]/.test(s) ? 'rtl' : 'auto');

export const HelperReportCard: React.FC<{ report: NonNullable<ChatMessage['helperReport']>; live?: boolean }> = ({ report, live }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const he = /[֐-׿]/.test(`${report.summary} ${report.value || ''} ${report.name}`);
  const call = async (action: string) => {
    setBusy(action);
    try {
      const r = await window.hollo?.executeConnector('helpers', action, { id: report.helperId });
      setNote(r?.summary || '');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };
  const source = report.sources?.[0];
  const found = report.status === 'reported';
  return (
    <div className="hlp-report" data-found={found ? 'true' : undefined} dir="ltr">
      <div className="hlp-report__head">
        <HelperAvatar look={report.look} lookParts={report.lookParts} name={report.name} size={40} />
        <div className="hlp-report__who">
          <span className="hlp-kicker">{found ? `Report from ${report.name}` : report.name}</span>
          <b dir={rtl(report.role)}>{report.role}</b>
        </div>
        {found && <span className="hlp-pill hlp-pill--new">New</span>}
      </div>
      {(report.value || report.jobTitle) && (
        <p className="hlp-report__title" dir={rtl(report.value || report.jobTitle)}>{report.value || report.jobTitle}</p>
      )}
      {report.summary && report.summary !== report.value && <p className="hlp-report__sum" dir={rtl(report.summary)}>{report.summary}</p>}
      {live !== false && (
        <div className="hlp-report__btns">
          {source && (
            <a className="hlp-btn hlp-btn--pri" href={source.url} target="_blank" rel="noreferrer" title={source.title}>
              <ExternalLink size={14} /> {he ? 'לפתוח' : 'Open'}
            </a>
          )}
          <button type="button" className="hlp-btn" disabled={Boolean(busy)} onClick={() => void call('check_helper')}>
            {busy === 'check_helper' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {he ? 'לבדוק שוב' : 'Check again'}
          </button>
          <button type="button" className="hlp-btn hlp-btn--ghost" disabled={Boolean(busy)} onClick={() => void call('pause_helper')}>
            <Pause size={14} /> {he ? `לעצור את ${report.name}` : `Pause ${report.name}`}
          </button>
        </div>
      )}
      {note && <p className="hlp-report__note" dir={rtl(note)}>{note}</p>}
    </div>
  );
};

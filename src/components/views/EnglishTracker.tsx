import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Download, X } from 'lucide-react';
import type { EnglishTracker as Tracker } from '../../types/hollo';

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString(undefined, {
  day: 'numeric', month: 'short', year: 'numeric',
});

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function downloadTracker(tracker: Tracker) {
  const escape = escapeHtml;
  const sessions = tracker.sessions.filter((session) => session.endedAt && session.turns).map((session) => {
    const review = session.review;
    return `<section><h2 dir="auto">${escape(session.topic)}</h2><p>${escape(formatDate(session.startedAt))} · ${session.turns} turns · ${session.spokenTurns} spoken</p>` +
      (review ? `<p>${escape(review.recap)}</p><p><strong>Next focus:</strong> ${escape(review.focus)}</p>` +
        (review.corrections.length ? '<h3>Try saying</h3><ul>' + review.corrections.map((item) => `<li>${escape(item.original)} → <strong>${escape(item.improved)}</strong>${item.tip ? ` — ${escape(item.tip)}` : ''}</li>`).join('') + '</ul>' : '') +
        (review.vocabulary.length ? '<h3>Vocabulary</h3><ul>' + review.vocabulary.map((item) => `<li><strong>${escape(item.word)}</strong> — ${escape(item.meaning)}</li>`).join('') + '</ul>' : '')
      : '<p>Feedback pending.</p>') + '</section>';
  }).join('');
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>English tracker</title><style>body{max-width:46rem;margin:3rem auto;padding:0 1.1rem;font:1rem/1.55 system-ui;color:#27221e;background:#f8f5ee}h1,h2{font-family:Georgia,serif}section{border-top:1px solid #c8bcb0;padding:1rem 0}.notes{white-space:pre-wrap}li+li{margin-top:.35rem}</style>
<h1>English tracker</h1>${tracker.notes ? `<h2>Your notes</h2><p class="notes" dir="auto">${escape(tracker.notes)}</p>` : ''}${sessions || '<p>No completed sessions yet.</p>'}</html>`;
  const url = URL.createObjectURL(new Blob([page], { type: 'text/html;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'English tracker.html';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function EnglishTracker({ tracker, saving, error, onRetry, onClose }: {
  tracker: Tracker;
  saving: boolean;
  error: string;
  onRetry: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [notes, setNotes] = useState(tracker.notes);
  const [noteStatus, setNoteStatus] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const sessions = tracker.sessions.filter((session) => session.endedAt && session.turns);
  const spoken = sessions.reduce((total, session) => total + session.spokenTurns, 0);
  const next = sessions.find((session) => session.review)?.review?.focus;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.focus();
    }
  }, []);

  const saveNotes = async (event: React.FormEvent) => {
    event.preventDefault();
    const bridge = window.hollo;
    if (!bridge || noteSaving) return;
    setNoteSaving(true);
    try {
      await bridge.saveEnglishNotes(notes);
      setNotes(notes.trim());
      setNoteStatus('Notes saved');
    } catch {
      setNoteStatus('Could not save notes. Try again.');
    } finally {
      setNoteSaving(false);
    }
  };

  return (
    <dialog ref={ref} className="cx-dialog english-tracker" aria-labelledby="english-tracker-title" tabIndex={-1} onClose={onClose}>
      <div className="cx-dialog-body">
        <header className="english-tracker__head">
          <div>
            <h2 id="english-tracker-title"><BookOpen size={22} aria-hidden /> English tracker</h2>
            <p>Saved on this computer</p>
          </div>
          <button type="button" className="conv-icon-btn" onClick={() => ref.current?.close()} aria-label="Close English tracker">
            <X size={20} aria-hidden />
          </button>
        </header>
        <div className="english-tracker__stats">
          <span><strong>{sessions.length}</strong> {sessions.length === 1 ? 'session' : 'sessions'}</span>
          <span><strong>{spoken}</strong> spoken {spoken === 1 ? 'turn' : 'turns'}</span>
          {next && <span dir="auto"><strong>Next focus</strong> {next}</span>}
        </div>
        <form className="english-tracker__notes" onSubmit={saveNotes}>
          <label htmlFor="english-tracker-notes">Your goals and notes</label>
          <textarea id="english-tracker-notes" value={notes} maxLength={2000} rows={3} dir="auto"
            placeholder="For example: I want to sound more natural in work meetings."
            onChange={(event) => { setNotes(event.target.value); setNoteStatus(''); }} />
          <div className="english-tracker__actions">
            <button type="submit" className="orion-btn orion-btn--primary" disabled={noteSaving || notes.trim() === tracker.notes}>Save notes</button>
            <button type="button" className="orion-btn orion-btn--ghost" onClick={() => downloadTracker(tracker)}><Download size={15} /> Download HTML</button>
            <span role="status">{noteStatus}</span>
          </div>
        </form>
        <section className="english-tracker__history" aria-label="Practice history">
          <h3>Practice history</h3>
          {saving && <p role="status">Updating your practice review…</p>}
          {error && <p role="alert">{error}</p>}
          {!sessions.length && <p>Finish a practice to see its recap and what to work on next.</p>}
          {sessions.map((session) => (
            <details key={session.id} open={session === sessions[0]}>
              <summary><strong dir="auto">{session.topic}</strong><span>{formatDate(session.startedAt)} · {session.turns} {session.turns === 1 ? 'turn' : 'turns'}</span></summary>
              {session.review ? (
                <div className="english-tracker__review">
                  <p dir="auto">{session.review.recap}</p>
                  <p dir="auto"><strong>Next focus</strong> {session.review.focus}</p>
                  {session.review.corrections.length > 0 && <div><h4>Try saying</h4><ul>{session.review.corrections.map((item, index) => (
                    <li key={index} dir="auto"><span>{item.original}</span> → <strong>{item.improved}</strong>{item.tip && <small>{item.tip}</small>}</li>
                  ))}</ul></div>}
                  {session.review.vocabulary.length > 0 && <div><h4>Vocabulary</h4><ul>{session.review.vocabulary.map((item, index) => (
                    <li key={index} dir="auto"><strong>{item.word}</strong> · {item.meaning}</li>
                  ))}</ul></div>}
                </div>
              ) : (
                <div className="english-tracker__review">
                  <p>Practice saved. Feedback is pending.</p>
                  <button type="button" className="orion-btn orion-btn--ghost" disabled={saving} onClick={() => void onRetry(session.id)}>Generate feedback</button>
                </div>
              )}
            </details>
          ))}
        </section>
      </div>
    </dialog>
  );
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Check, CircleAlert, ClipboardCopy, Copy, FileAudio, FolderOpen, Loader2, Mic, MonitorSpeaker, NotebookPen, Phone,
  RefreshCw, Smartphone, Square, Trash2, Upload, Users,
} from 'lucide-react';
import type { HolloAppState, MeetingRecord, MeetingSettings } from '../../types/hollo';
import { Button, Page, PageHeader, Switch } from '../ui';
import { importPendingFiles, importRecording, onPhone, ImportProgress, RecorderState, startRecording, stopRecording, subscribeRecorder } from '../../hooks/meetingRecorder';

const rtl = (s?: string) => (s && /[֐-׿]/.test(s.slice(0, 80)) ? 'rtl' : 'auto');

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

const when = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const STATUS: Record<MeetingRecord['status'], { label: string; tone?: string }> = {
  recording: { label: 'Recording', tone: 'rec' },
  transcribing: { label: 'Transcribing', tone: 'run' },
  summarizing: { label: 'Writing notes', tone: 'run' },
  done: { label: 'Notes ready' },
  failed: { label: 'Needs attention', tone: 'warn' },
  'needs-audio': { label: 'Needs the recording', tone: 'warn' },
};

const SOURCE_ICON: Record<MeetingRecord['source'], React.ElementType> = {
  live: Mic,
  import: FileAudio,
  folder: FolderOpen,
  phone: Smartphone,
  'call-note': Phone,
};

/** Live state of the recorder (shared with the red indicator) */
export function useRecorder(): RecorderState | null {
  const [s, setS] = useState<RecorderState | null>(null);
  useEffect(() => subscribeRecorder(setS), []);
  return s;
}

function useMeetings(): { list: MeetingRecord[]; reload: () => void } {
  const [list, setList] = useState<MeetingRecord[]>([]);
  const reload = useCallback(() => {
    void window.hollo?.meetingsList().then((l) => setList(l || [])).catch(() => undefined);
  }, []);
  useEffect(() => {
    reload();
    const off = window.hollo?.onMeetingsChanged?.(reload);
    return () => off?.();
  }, [reload]);
  return { list, reload };
}

// ---------- Record ----------

const RecordCard: React.FC<{ settings: MeetingSettings; onSettings: (p: Partial<MeetingSettings>) => void; phone: boolean }> = ({ settings, onSettings, phone }) => {
  const rec = useRecorder();
  const [title, setTitle] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const acknowledged = Boolean(settings.consentAcknowledgedAt);
  const systemAudio = !phone && settings.systemAudio !== false;

  const start = async () => {
    setError('');
    setBusy(true);
    try {
      if (!acknowledged) onSettings({ consentAcknowledgedAt: Date.now() });
      await startRecording({ title: title.trim() || undefined, systemAudio });
      setTitle('');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setError(name === 'NotAllowedError' ? 'Hollo may not use the microphone. Allow it in your system’s privacy settings and try again.' : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (rec) {
    return (
      <section className="mtg-rec" data-live="true" aria-live="polite">
        <div className="mtg-rec__live">
          <span className="mtg-rec__dot" aria-hidden />
          <div className="mtg-rec__what">
            <strong dir={rtl(rec.title)}>{rec.title}</strong>
            <span>
              {rec.stopping ? 'Finishing…' : 'Recording'} · {clock(rec.elapsed)}
              {rec.system === 'on' ? ' · microphone and the computer’s sound' : ' · microphone only'}
            </span>
          </div>
          <div className="mtg-meter" aria-hidden><span style={{ transform: `scaleX(${Math.max(0.03, rec.level)})` }} /></div>
          <Button variant="danger" onClick={() => void stopRecording()} disabled={rec.stopping} icon={rec.stopping ? <Loader2 size={14} className="animate-spin" /> : <Square size={13} fill="currentColor" />}>
            Stop and write notes
          </Button>
        </div>
        {rec.systemNote && <p className="mtg-note"><CircleAlert size={13} /> {rec.systemNote}</p>}
        {rec.error && <p className="mtg-note" data-tone="error"><CircleAlert size={13} /> {rec.error}</p>}
        <p className="mtg-muted">The words appear in the meeting’s transcript as it goes. {phone ? 'Keep this screen on: a locked phone stops recording.' : 'You can close this panel; the red dot stays until you stop.'}</p>
      </section>
    );
  }

  return (
    <section className="mtg-rec">
      <div className="mtg-rec__row">
        <input className="mtg-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is this meeting? (optional)" aria-label="Meeting title" dir="auto"
          onKeyDown={(e) => { if (e.key === 'Enter' && (acknowledged || agree)) void start(); }} />
        <Button variant="primary" onClick={() => void start()} disabled={busy || (!acknowledged && !agree)} icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />}>
          Start recording
        </Button>
      </div>
      {!phone && (
        <Switch checked={systemAudio} onChange={(v) => onSettings({ systemAudio: v })}
          label={<span className="inline-flex items-center gap-1.5"><MonitorSpeaker size={13} /> Also record the computer’s sound</span>}
          hint="The other people in a Zoom, Meet or Teams call. Use headphones for the clearest text." />
      )}
      {acknowledged ? (
        <p className="mtg-muted"><Users size={12} className="inline -mt-0.5" /> Tell everyone in the meeting that you are recording.</p>
      ) : (
        <label className="mtg-consent">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            <strong>I’ll tell the people I record.</strong> Recording a conversation without telling the others is against the law in many places, and
            it’s the decent thing either way. Hollo shows a red dot the whole time it records.
          </span>
        </label>
      )}
      {error && <p className="mtg-note" data-tone="error" role="alert"><CircleAlert size={13} /> {error}</p>}
    </section>
  );
};

// ---------- Import ----------

const ImportRow: React.FC<{ phone: boolean }> = ({ phone }) => {
  const [jobs, setJobs] = useState<Record<string, ImportProgress>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const progress = (p: ImportProgress) => setJobs((j) => ({ ...j, [p.name]: p }));

  const importFiles = async (files: File[]) => {
    for (const f of files) {
      try {
        await importRecording(await f.arrayBuffer(), { name: f.name, source: phone ? 'phone' : 'import', startedAt: f.lastModified || undefined }, progress);
      } catch (err) {
        progress({ name: f.name, progress: 0, stage: 'failed', error: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const pick = async () => {
    // On the computer the system dialog (Hollo may read only what you picked); on the phone a file input
    if (phone || !window.hollo) return fileInput.current?.click();
    const picked = await window.hollo.meetingsPickFiles();
    for (const f of picked) {
      try {
        const bytes = await window.hollo.meetingsReadFile(f.path);
        const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        await importRecording(copy, { name: f.name, source: 'import', file: f.path }, progress);
      } catch (err) {
        progress({ name: f.name, progress: 0, stage: 'failed', error: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const active = Object.values(jobs);
  return (
    <section className="mtg-import" data-drag={drag ? 'true' : undefined}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void importFiles(Array.from(e.dataTransfer.files)); }}>
      <Upload size={16} />
      <div className="mtg-import__text">
        <strong>Import a recording</strong>
        <span>{phone ? 'A call or voice memo from this phone (m4a, mp3, wav). It is transcribed on the computer.' : 'Drop a file here or pick one: a voice memo, a call recording from your phone, a Zoom recording (m4a, mp3, wav…).'}</span>
      </div>
      <Button size="sm" variant="soft" onClick={() => void pick()}>Choose file</Button>
      <input ref={fileInput} type="file" accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.opus,.webm,.caf,.amr" multiple hidden
        onChange={(e) => { void importFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
      {active.length > 0 && (
        <ul className="mtg-import__jobs">
          {active.map((j) => (
            <li key={j.name}>
              <span dir="auto">{j.name}</span>
              {j.stage === 'failed' ? <em data-tone="error">{j.error}</em> : j.stage === 'done' ? <em><Check size={12} /> Sent; notes are on the way</em> : (
                <em>{j.stage === 'decoding' ? 'Reading…' : `Sending ${Math.round(j.progress * 100)}%`}</em>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

// ---------- List & detail ----------

const MeetingCard: React.FC<{ m: MeetingRecord; onOpen: () => void }> = ({ m, onOpen }) => {
  const Icon = SOURCE_ICON[m.source] || Mic;
  const st = STATUS[m.status];
  const busy = m.status === 'transcribing' || m.status === 'summarizing';
  const tasks = m.summary?.actionItems.length || 0;
  const open = m.summary?.actionItems.filter((a) => !a.added).length || 0;
  return (
    <button type="button" className="mtg-card" onClick={onOpen}>
      <div className="mtg-card__top">
        <span className="mtg-card__glyph" aria-hidden><Icon size={15} strokeWidth={1.7} /></span>
        <strong className="mtg-card__title" dir={rtl(m.title)}>{m.title}</strong>
        <span className="mtg-chip" data-tone={st.tone}>{busy && <Loader2 size={11} className="animate-spin" />}{m.status === 'recording' && <span className="mtg-rec__dot mtg-rec__dot--sm" />}{st.label}</span>
      </div>
      <p className="mtg-card__meta">{when(m.startedAt)}{m.duration ? ` · ${clock(m.duration)}` : ''}{tasks ? ` · ${tasks} action item${tasks === 1 ? '' : 's'}${open && open < tasks ? ` (${open} open)` : ''}` : ''}</p>
      {m.summary?.summary ? <p className="mtg-card__summary" dir={rtl(m.summary.summary)}>{m.summary.summary}</p>
        : m.error ? <p className="mtg-card__summary" data-tone="warn">{m.error}</p>
        : busy && m.duration ? <p className="mtg-card__summary">Transcribed {clock(m.transcribed)} of {clock(m.duration)}</p> : null}
    </button>
  );
};

const MeetingDetail: React.FC<{ id: string; onBack: () => void; phone: boolean; mac: boolean }> = ({ id, onBack, phone, mac }) => {
  const [data, setData] = useState<{ meeting: MeetingRecord; transcript: string } | null>(null);
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const load = useCallback(() => {
    void window.hollo?.meetingsGet(id).then((d) => {
      setData(d);
      if (d) setTitle((t) => t || d.meeting.title);
    });
  }, [id]);
  useEffect(() => {
    load();
    const off = window.hollo?.onMeetingsChanged?.(load);
    return () => off?.();
  }, [load]);
  const m = data?.meeting;
  useEffect(() => {
    if (m?.summary) setPicked(m.summary.actionItems.map((a, i) => (a.added ? -1 : i)).filter((i) => i >= 0));
  }, [m?.summary?.actionItems.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return <p className="mtg-muted">Loading…</p>;
  const s = m.summary;
  const busy = m.status === 'transcribing' || m.status === 'summarizing' || m.status === 'recording';
  const items = s?.actionItems || [];
  const itemLine = (a: (typeof items)[number]) => `${a.text}${a.owner || a.due ? ` (${[a.owner, a.due].filter(Boolean).join(', ')})` : ''}`;

  const addTasks = async () => {
    const r = await window.hollo?.meetingsAddTasks(m.id, picked);
    setNote(r?.summary || '');
  };
  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    setNote(`${what} copied`);
  };
  const notesText = () => [
    m.title, '', s?.summary || '',
    ...(s?.decisions.length ? ['', 'Decisions:', ...s.decisions.map((d) => `- ${d}`)] : []),
    ...(items.length ? ['', 'Action items:', ...items.map((a) => `- ${itemLine(a)}`)] : []),
  ].join('\n');

  return (
    <div className="mtg-detail">
      <button type="button" className="mtg-back" onClick={onBack}><ArrowLeft size={14} /> Meetings</button>
      <div className="mtg-detail__head">
        <input className="mtg-title-input" value={title} dir="auto" aria-label="Title" onChange={(e) => setTitle(e.target.value)}
          onBlur={() => { if (title.trim() && title !== m.title) void window.hollo?.meetingsRename(m.id, title); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <p className="mtg-card__meta">
          {when(m.startedAt)}{m.duration ? ` · ${clock(m.duration)}` : ''} · {STATUS[m.status].label}{m.engine ? ` · text by ${m.engine}` : ''}
        </p>
      </div>
      {busy && (
        <p className="mtg-note"><Loader2 size={13} className="animate-spin" />
          {m.status === 'summarizing' ? ' Writing the notes…' : m.duration ? ` Transcribed ${clock(m.transcribed)} of ${clock(m.duration)}${m.pending ? ` (${m.pending} piece${m.pending === 1 ? '' : 's'} waiting)` : ''}` : ' Working…'}
        </p>
      )}
      {m.error && <p className="mtg-note" data-tone="warn"><CircleAlert size={13} /> {m.error}</p>}
      <div className="mtg-actions">
        {!busy && m.status !== 'needs-audio' && <Button size="sm" variant="soft" icon={<RefreshCw size={13} />} onClick={() => void window.hollo?.meetingsSummarize(m.id)}>{s ? 'Write notes again' : 'Write notes'}</Button>}
        {s && <Button size="sm" variant="ghost" icon={<Copy size={13} />} onClick={() => void copy(notesText(), 'Notes')}>Copy notes</Button>}
        {!phone && m.notePath && <Button size="sm" variant="ghost" icon={<NotebookPen size={13} />} onClick={() => void window.hollo?.meetingsShowNote(m.id)}>Show in the Brain folder</Button>}
        {!phone && !busy && (confirmDelete ? (
          <>
            <Button size="sm" variant="danger" onClick={() => void window.hollo?.meetingsDelete(m.id, true).then(onBack)}>Delete it and its note</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
          </>
        ) : <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setConfirmDelete(true)}>Delete</Button>)}
      </div>
      {note && <p className="mtg-muted" role="status">{note}</p>}

      {s && (
        <>
          <section className="mtg-block">
            <h3>Summary</h3>
            <p dir={rtl(s.summary)}>{s.summary}</p>
          </section>
          {s.decisions.length > 0 && (
            <section className="mtg-block">
              <h3>Decisions</h3>
              <ul>{s.decisions.map((d, i) => <li key={i} dir={rtl(d)}>{d}</li>)}</ul>
            </section>
          )}
          {items.length > 0 && (
            <section className="mtg-block">
              <h3>Action items</h3>
              <ul className="mtg-tasks">
                {items.map((a, i) => (
                  <li key={i} data-added={a.added ? 'true' : undefined}>
                    <label>
                      <input type="checkbox" disabled={a.added} checked={a.added || picked.includes(i)}
                        onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i] : p.filter((x) => x !== i)))} />
                      <span dir={rtl(a.text)}>{a.text}{(a.owner || a.due) && <small> · {[a.owner, a.due].filter(Boolean).join(' · ')}</small>}</span>
                      {a.added && <em><Check size={12} /> in Reminders</em>}
                    </label>
                  </li>
                ))}
              </ul>
              <div className="mtg-actions">
                {mac && !phone && <Button size="sm" variant="primary" disabled={!picked.length} icon={<Check size={13} />} onClick={() => void addTasks()}>Add {picked.length || ''} to Reminders</Button>}
                <Button size="sm" variant="ghost" icon={<ClipboardCopy size={13} />} onClick={() => void copy(items.map((a) => `- ${itemLine(a)}`).join('\n'), 'Action items')}>Copy the list</Button>
              </div>
            </section>
          )}
          {s.people.length > 0 && (
            <section className="mtg-block">
              <h3>People</h3>
              <div className="mtg-people">{s.people.map((p) => <span key={p} className="mtg-chip" dir="auto">{p}</span>)}</div>
            </section>
          )}
        </>
      )}
      <section className="mtg-block">
        <h3>
          <button type="button" className="mtg-link" onClick={() => setShowTranscript((v) => !v)}>
            {showTranscript ? 'Hide the transcript' : `Show the transcript${data?.transcript ? ` (${data.transcript.split(/\s+/).length} words)` : ''}`}
          </button>
        </h3>
        {showTranscript && (data?.transcript ? <pre className="mtg-transcript" dir={rtl(data.transcript)}>{data.transcript}</pre> : <p className="mtg-muted">No words yet.</p>)}
      </section>
    </div>
  );
};

// ---------- Settings and the phone ----------

const MeetingSettingsPanel: React.FC<{ settings: MeetingSettings; mac: boolean; onSettings: (p: Partial<MeetingSettings>) => void }> = ({ settings, mac, onSettings }) => {
  const [list, setList] = useState(settings.remindersList || '');
  return (
    <details className="mtg-settings">
      <summary>Settings</summary>
      <div className="mtg-settings__body">
        <Switch checked={Boolean(settings.keepAudio)} onChange={(v) => onSettings({ keepAudio: v })} label="Keep the audio"
          hint="Off: once the text is written the audio is deleted, and only the transcript and notes stay." />
        <Switch checked={Boolean(settings.allowCloudTranscription)} onChange={(v) => onSettings({ allowCloudTranscription: v })} label="Cloud speech recognition when needed"
          hint="Only when local Whisper and your own speech server aren’t there: the audio is sent to Azure Speech or OpenAI with your keys. Off keeps every recording on this computer." />
        <Switch checked={Boolean(settings.allowCloudSummary)} onChange={(v) => onSettings({ allowCloudSummary: v })} label="Cloud model for the notes when needed"
          hint="When no local model answers, the transcript may go to a cloud model to write the notes. Off: local models only." />
        <div className="mtg-setting">
          <div>
            <strong>Watched folder</strong>
            <span>New recordings saved here are transcribed on their own: an iCloud Drive or Dropbox folder your phone saves to, or a voice recorder’s folder.</span>
            {settings.watchFolder && <code dir="ltr">{settings.watchFolder}</code>}
          </div>
          <div className="mtg-actions">
            <Button size="sm" variant="soft" icon={<FolderOpen size={13} />} onClick={() => void window.hollo?.meetingsPickFolder().then((s) => s && onSettings({}))}>{settings.watchFolder ? 'Change' : 'Choose folder'}</Button>
            {settings.watchFolder && <Button size="sm" variant="ghost" onClick={() => onSettings({ watchFolder: '' })}>Stop watching</Button>}
          </div>
        </div>
        {mac && (
          <>
            <Switch checked={Boolean(settings.watchCallNotes)} onChange={(v) => onSettings({ watchCallNotes: v })} label="Calls recorded on your iPhone"
              hint="New notes in Notes → Call Recordings (synced through iCloud) become meeting notes. Hollo uses Apple’s transcript when there is one; otherwise it asks for the audio." />
            <label className="mtg-setting">
              <div>
                <strong>Reminders list for action items</strong>
                <span>Empty: your default list.</span>
              </div>
              <input className="mtg-input mtg-input--sm" value={list} onChange={(e) => setList(e.target.value)} onBlur={() => onSettings({ remindersList: list.trim() })} placeholder="Reminders" dir="auto" />
            </label>
          </>
        )}
      </div>
    </details>
  );
};

const PhoneHelp: React.FC = () => (
  <details className="mtg-settings">
    <summary>Phone calls</summary>
    <div className="mtg-settings__body mtg-help">
      <p><strong>No app may record a phone call in the background</strong>: iPhone and most Android phones don’t allow it, and Hollo doesn’t try. These ways work:</p>
      <ul>
        <li><strong>iPhone call recording</strong> (iOS 18.1 and later): tap the record button during the call; both sides hear that it is recorded. The recording is saved in Notes → Call Recordings. On a Mac, turn on “Calls recorded on your iPhone” above. Apple transcribes only some languages (not Hebrew today); for those, share the recording from Notes to your watched folder or to this screen, and Hollo transcribes it here.</li>
        <li><strong>Android</strong>: phones with a built-in call recorder (where the law allows it) save a file; sync that folder to your computer and set it as the watched folder.</li>
        <li><strong>Speakerphone near the computer</strong>: put the call on speaker and press Start recording here.</li>
        <li><strong>A meeting in person, with only your phone</strong>: open Hollo on the phone and press Start recording. It records the microphone; keep the screen on.</li>
      </ul>
    </div>
  </details>
);

// ---------- The screen ----------

export const MeetingsView: React.FC<{ state: HolloAppState; phone?: boolean }> = ({ state, phone = onPhone() }) => {
  const { list } = useMeetings();
  const [openId, setOpenId] = useState<string | null>(null);
  const [settings, setSettings] = useState<MeetingSettings>({});
  const [folderNote, setFolderNote] = useState('');

  useEffect(() => {
    void window.hollo?.meetingsSettings().then((s) => s && setSettings(s));
  }, []);
  const onSettings = (patch: Partial<MeetingSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    void window.hollo?.meetingsSettings(patch).then((s) => s && setSettings(s));
  };

  // New recordings in the watched folder: import them while this screen is open
  useEffect(() => {
    if (phone) return;
    const run = () => void importPendingFiles((p) => setFolderNote(p.stage === 'done' ? `Imported ${p.name}` : p.stage === 'failed' ? `${p.name}: ${p.error}` : `Importing ${p.name}…`));
    run();
    const off = window.hollo?.onMeetingsFiles?.(run);
    return () => off?.();
  }, [phone, settings.watchFolder]);

  if (openId) {
    return (
      <Page className="mtg-page">
        <MeetingDetail id={openId} onBack={() => setOpenId(null)} phone={phone} mac={state.hostPlatform === 'darwin'} />
      </Page>
    );
  }

  return (
    <Page wide className="mtg-page">
      <PageHeader title="Meetings"
        subtitle="Record a meeting or a call, or import a recording. Hollo writes it out with Whisper on this computer, then the notes: summary, decisions and action items, kept in your Brain." />
      <RecordCard settings={settings} onSettings={onSettings} phone={phone} />
      <ImportRow phone={phone} />
      {folderNote && <p className="mtg-muted">{folderNote}</p>}
      {list.length === 0 ? (
        <p className="mtg-muted">No meetings yet. Your first recording will appear here with its notes.</p>
      ) : (
        <div className="mtg-grid">
          {list.map((m) => <MeetingCard key={m.id} m={m} onOpen={() => setOpenId(m.id)} />)}
        </div>
      )}
      <PhoneHelp />
      {!phone && <MeetingSettingsPanel settings={settings} mac={state.hostPlatform === 'darwin'} onSettings={onSettings} />}
    </Page>
  );
};

/** The red indicator, on every screen while a recording runs (App.tsx) */
export const MeetingRecordingBar: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const rec = useRecorder();
  if (!rec) return null;
  return (
    <div className="mtg-bar" role="status" aria-live="polite">
      <button type="button" className="mtg-bar__open" onClick={onOpen} title="Open Meetings">
        <span className="mtg-rec__dot mtg-rec__dot--sm" aria-hidden />
        <strong>REC</strong> {clock(rec.elapsed)}
      </button>
      <button type="button" className="mtg-bar__stop" onClick={() => void stopRecording()} disabled={rec.stopping} aria-label="Stop recording">
        {rec.stopping ? <Loader2 size={12} className="animate-spin" /> : <Square size={11} fill="currentColor" />}
      </button>
    </div>
  );
};

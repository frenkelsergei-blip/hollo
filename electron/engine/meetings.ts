/**
 * Meeting and call notes (the Meetings plugin). The interface records (your microphone plus the
 * computer's sound) or decodes an imported recording, and sends 16 kHz pieces here. Each piece is
 * turned into text by local Whisper (or your own speech server; the cloud only if you allowed it),
 * and when the meeting ends a model writes the notes: summary, decisions, action items. The note
 * goes to the Brain folder (Meetings/), lasting facts into the Brain's pages, and the action items
 * wait for you to add them to Reminders.
 *
 * Everything lives in ~/.hollo/meetings/<id>/: meta.json, transcript.json and, while it is needed,
 * the audio. The audio is deleted once the text is written, unless you chose to keep it.
 */
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { holloNotification } from '../notify';
import { APP_HOME, isMac } from '../platform';
import { getStore } from '../store';
import { transcribeMeetingAudio } from '../voice/stt';
import { quickComplete, quickLocalComplete } from './modelRouter';
import { saveFacts } from './brain';
import { userNameOf } from './persona';
import { callNotesScript, parseScriptJson } from './appleData';
import {
  brainFacts, callNoteTranscript, isAudioFile, isPartialFile, isSilent, mainLanguage, meetingFileName, meetingSettings, MeetingRecord,
  MeetingSegment, MeetingSettings, MeetingSource, parseSummary, partSystemPrompt, reminderTitle, renderMeetingNote, SAMPLE_RATE,
  splitForSummary, summarySystemPrompt, titleFromFile, transcriptText, wavFromPcm, wavHeader,
} from './meetingNotes';

const execFileAsync = promisify(execFile);
export const MEETINGS_HOME = path.join(APP_HOME, 'meetings');

let onChange: () => void = () => {};
let onCommand: (cmd: { action: 'start' | 'stop'; title?: string }) => void = () => {};
let onPendingFiles: () => void = () => {};

/** main.ts: what to do when a meeting changes (broadcast it) */
export function setMeetingsListener(fn: () => void): void {
  onChange = fn;
}

/** main.ts: chat asked to start or stop recording; the interface does the recording */
export function setMeetingsCommandSink(fn: (cmd: { action: 'start' | 'stop'; title?: string }) => void): void {
  onCommand = fn;
}

/** main.ts: new recordings appeared in the watched folder */
export function setMeetingsFilesListener(fn: () => void): void {
  onPendingFiles = fn;
}

export const sendMeetingCommand = (cmd: { action: 'start' | 'stop'; title?: string }) => onCommand(cmd);

// ---------- Files ----------

const dirOf = (id: string) => {
  if (!/^mtg-[a-z0-9-]+$/.test(id)) throw new Error('Bad meeting id');
  return path.join(MEETINGS_HOME, id);
};
const metaFile = (id: string) => path.join(dirOf(id), 'meta.json');
const transcriptFile = (id: string) => path.join(dirOf(id), 'transcript.json');
const pcmFile = (id: string) => path.join(dirOf(id), 'audio.pcm');
const wavFile = (id: string) => path.join(dirOf(id), 'audio.wav');

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, file);
}

function readMeta(id: string): MeetingRecord | null {
  return readJson<MeetingRecord | null>(metaFile(id), null);
}

function updateMeta(id: string, change: (m: MeetingRecord) => void): MeetingRecord | null {
  const m = readMeta(id);
  if (!m) return null;
  change(m);
  writeJson(metaFile(id), m);
  onChange();
  return m;
}

const readSegments = (id: string) => readJson<MeetingSegment[]>(transcriptFile(id), []);

export function listMeetings(limit = 200): MeetingRecord[] {
  if (!fs.existsSync(MEETINGS_HOME)) return [];
  return fs
    .readdirSync(MEETINGS_HOME)
    .filter((n) => n.startsWith('mtg-'))
    .map((n) => readMeta(n))
    .filter((m): m is MeetingRecord => Boolean(m))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit);
}

export function getMeeting(id: string): { meeting: MeetingRecord; transcript: string } | null {
  const meeting = readMeta(id);
  if (!meeting) return null;
  return { meeting, transcript: transcriptText(readSegments(id)) };
}

// ---------- Settings ----------

export const currentSettings = () => meetingSettings(getStore().getState().meetings);

export function updateMeetingSettings(patch: Partial<MeetingSettings>): MeetingSettings {
  const allowed: Array<keyof MeetingSettings> = ['systemAudio', 'keepAudio', 'allowCloudTranscription', 'allowCloudSummary', 'watchFolder', 'watchCallNotes', 'remindersList', 'consentAcknowledgedAt'];
  getStore().updateState((d) => {
    const cur = { ...(d.meetings || {}) } as MeetingSettings;
    for (const k of allowed) if (k in patch) (cur as Record<string, unknown>)[k] = patch[k];
    // Watching call notes starts from now: older calls aren't summarized all at once
    if (patch.watchCallNotes && !d.meetings?.watchCallNotes) cur.callNotesSince = Date.now();
    d.meetings = cur;
  });
  if (patch.watchFolder !== undefined || patch.watchCallNotes !== undefined) void scanSources();
  return currentSettings();
}

// ---------- A meeting, piece by piece ----------

/** Per meeting: the pieces waiting for speech recognition, one at a time and in order */
const queues = new Map<string, Promise<void>>();

export function beginMeeting(opts: { title?: string; source: MeetingSource; file?: string; startedAt?: number }): MeetingRecord {
  const id = `mtg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  fs.mkdirSync(dirOf(id), { recursive: true });
  const startedAt = opts.startedAt || Date.now();
  const m: MeetingRecord = {
    id,
    title: opts.title?.trim() || (opts.file ? titleFromFile(path.basename(opts.file)) : defaultTitle(opts.source, startedAt)),
    source: opts.source,
    status: opts.source === 'live' ? 'recording' : 'transcribing',
    startedAt,
    duration: 0,
    transcribed: 0,
    pending: 0,
    file: opts.file,
  };
  writeJson(metaFile(id), m);
  writeJson(transcriptFile(id), []);
  if (opts.file) {
    getStore().updateState((d) => {
      d.meetings = { ...(d.meetings || {}), seen: { ...(d.meetings?.seen || {}), [opts.file!]: Date.now() } };
    });
  }
  onChange();
  return m;
}

function defaultTitle(source: MeetingSource, at: number): string {
  const when = new Date(at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return `${source === 'live' ? 'Meeting' : 'Recording'} ${when}`;
}

const isDefaultTitle = (t: string) => /^(Meeting|Recording) \w{3},? \d{2}:\d{2}$/.test(t);

/**
 * A piece of audio: 16 kHz mono 16-bit PCM that starts `at` seconds into the recording. Kept on
 * disk (so a crash loses nothing) and turned into text in the background.
 */
export function addMeetingAudio(id: string, pcmBytes: Uint8Array, at: number): MeetingRecord | null {
  const meta = readMeta(id);
  if (!meta) return null;
  const bytes = Buffer.from(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength - (pcmBytes.byteLength % 2));
  fs.appendFileSync(pcmFile(id), bytes);
  const seconds = bytes.length / 2 / SAMPLE_RATE;
  const pcm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const updated = updateMeta(id, (m) => {
    m.duration = Math.max(m.duration, at + seconds);
    m.pending = (m.pending || 0) + 1;
  });
  const prev = queues.get(id) || Promise.resolve();
  const next = prev.then(() => transcribePiece(id, pcm, at, seconds)).catch((err) => console.error('[meetings] piece failed', err));
  queues.set(id, next);
  return updated;
}

async function transcribePiece(id: string, pcm: Int16Array, at: number, seconds: number): Promise<void> {
  const state = getStore().getState();
  const settings = currentSettings();
  const meta = readMeta(id);
  if (!meta) return;
  let text = '';
  let lang: 'he' | 'en' | undefined;
  let engine: string | undefined;
  let error: string | undefined;
  if (!isSilent(pcm)) {
    const res = await transcribeMeetingAudio(state, wavFromPcm(pcm), Boolean(settings.allowCloudTranscription), meta.lang || '');
    engine = res.engine;
    if (res.ok && res.text) {
      text = res.text.trim();
      lang = res.lang === 'he-IL' ? 'he' : 'en';
    } else if (!res.ok && res.error !== 'no-speech') {
      error = res.error;
    }
  }
  if (text) {
    const segs = readSegments(id);
    segs.push({ at: Math.round(at * 10) / 10, text, lang });
    writeJson(transcriptFile(id), segs);
  }
  updateMeta(id, (m) => {
    // A piece that failed is not "transcribed": the audio stays so it can be tried again
    if (error) m.failedPieces = (m.failedPieces || 0) + 1;
    else m.transcribed = Math.max(m.transcribed, at + seconds);
    m.pending = Math.max(0, (m.pending || 1) - 1);
    if (engine) m.engine = engine;
    if (error) m.error = error;
    else if (text && m.error?.startsWith('No speech recognition')) m.error = undefined;
    if (lang && !m.lang) m.lang = lang;
  });
}

/** The recording or import ended: finish the text, write the notes. */
export async function finishMeeting(id: string, duration?: number): Promise<MeetingRecord | null> {
  updateMeta(id, (m) => {
    if (duration) m.duration = Math.max(m.duration, duration);
    m.endedAt = Date.now();
    m.status = 'transcribing';
  });
  await (queues.get(id) || Promise.resolve());
  queues.delete(id);
  return summarizeMeeting(id);
}

async function complete(system: string, user: string, timeoutMs: number): Promise<string | null> {
  const state = getStore().getState();
  if (currentSettings().allowCloudSummary) return quickComplete(state, system, user, timeoutMs, 'local', (t) => Boolean(t.trim()), { internalContext: true, localTries: 1 });
  return quickLocalComplete(state, system, user, timeoutMs);
}

/** Write (or write again) the notes of a meeting from its transcript. */
export async function summarizeMeeting(id: string): Promise<MeetingRecord | null> {
  const meta = readMeta(id);
  if (!meta) return null;
  const state = getStore().getState();
  const text = transcriptText(readSegments(id));
  const words = text.split(/\s+/).filter(Boolean).length;
  updateMeta(id, (m) => {
    m.status = 'summarizing';
    m.lang = m.lang || (text ? mainLanguage(text) : undefined);
  });
  let summary = null;
  let error: string | undefined;
  if (words < 20) {
    error = meta.error?.startsWith('No speech recognition') ? meta.error : 'Too little speech was recognized to write notes.';
  } else {
    const lang = mainLanguage(text);
    const parts = splitForSummary(text, 9000);
    let input = text;
    if (parts.length > 1) {
      // A long meeting: short notes of each part first, then the notes of the whole from those
      const notes: string[] = [];
      for (const [i, part] of parts.entries()) {
        const n = await complete(partSystemPrompt(lang), part, 180000);
        notes.push(`Part ${i + 1}:\n${n || part.slice(0, 1500)}`);
      }
      input = notes.join('\n\n');
    }
    const system = summarySystemPrompt(lang, userNameOf(state) || undefined);
    summary = parseSummary(await complete(system, input, 180000));
    if (!summary) summary = parseSummary(await complete(`${system}\nAnswer with the JSON object only.`, input, 180000));
    if (!summary) {
      error = currentSettings().allowCloudSummary
        ? 'No model could write the notes. The transcript is saved; try again later.'
        : 'No local model answered, so the notes weren’t written (meetings stay on this computer). Start LM Studio or Ollama and press Write notes, or allow a cloud model for meeting notes.';
    }
  }
  const m = updateMeta(id, (x) => {
    if (summary) {
      // Keep the items you already added
      const before = x.summary?.actionItems || [];
      summary.actionItems = summary.actionItems.map((a) => ({ ...a, added: before.some((b) => b.added && b.text === a.text) || undefined }));
      x.summary = summary;
      if (summary.title && (isDefaultTitle(x.title) || x.source === 'call-note')) x.title = summary.title;
      x.error = undefined;
      x.status = 'done';
    } else {
      x.error = error;
      x.status = words < 20 && !x.error?.startsWith('No speech recognition') ? 'done' : 'failed';
    }
  });
  if (!m) return null;
  writeNote(m);
  if (summary) {
    void saveFacts(brainFacts(m), 'meetings').catch((err) => console.warn('[meetings] brain', err));
    notify(m);
  }
  await settleAudio(m);
  return readMeta(id);
}

/** The note in the Brain folder (Meetings/), renamed when the title changes. */
function writeNote(m: MeetingRecord): void {
  try {
    const folder = getStore().getState().brain?.folder;
    if (!folder) return;
    const dir = path.join(folder, 'Meetings');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, meetingFileName(m));
    if (m.notePath && m.notePath !== file && fs.existsSync(m.notePath) && path.dirname(m.notePath) === dir) fs.rmSync(m.notePath);
    fs.writeFileSync(file, renderMeetingNote(m, transcriptText(readSegments(m.id))));
    if (m.notePath !== file) updateMeta(m.id, (x) => { x.notePath = file; });
  } catch (err) {
    console.warn('[meetings] note not written', err);
  }
}

function notify(m: MeetingRecord): void {
  try {
    const tasks = m.summary?.actionItems.length || 0;
    holloNotification({ title: `Meeting notes: ${m.title}`, body: `${m.summary?.summary.slice(0, 160) || ''}${tasks ? `\n${tasks} action item${tasks === 1 ? '' : 's'} to review` : ''}` });
  } catch {
    /* a notification is a nicety */
  }
}

/** Keep the audio as a WAV (Settings), or delete it once the text is written. */
async function settleAudio(m: MeetingRecord): Promise<void> {
  const pcm = pcmFile(m.id);
  if (!fs.existsSync(pcm)) return;
  // Kept as a WAV when you asked for it, or when some of it couldn't be turned into text
  if (currentSettings().keepAudio || (m.failedPieces || 0) > 0) {
    const size = fs.statSync(pcm).size;
    fs.writeFileSync(wavFile(m.id), wavHeader(size));
    await pipeline(fs.createReadStream(pcm), fs.createWriteStream(wavFile(m.id), { flags: 'a' }));
    fs.rmSync(pcm);
    updateMeta(m.id, (x) => { x.audioKept = true; });
  } else if (m.status === 'done' || m.transcribed >= m.duration - 1) {
    fs.rmSync(pcm);
  }
}

export function audioPath(id: string): string | null {
  const f = wavFile(id);
  return fs.existsSync(f) ? f : null;
}

export function renameMeeting(id: string, title: string): MeetingRecord | null {
  const t = title.trim().slice(0, 80);
  if (!t) return readMeta(id);
  const m = updateMeta(id, (x) => { x.title = t; });
  if (m && m.status !== 'recording' && m.status !== 'transcribing') writeNote(m);
  return m;
}

export function deleteMeeting(id: string, withNote = false): boolean {
  const m = readMeta(id);
  if (!m) return false;
  if (m.status === 'recording') return false;
  if (withNote && m.notePath && fs.existsSync(m.notePath)) fs.rmSync(m.notePath);
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  onChange();
  return true;
}

/**
 * Action items into Apple Reminders (macOS). Elsewhere there is no system reminders app to add to:
 * the interface offers to copy them instead.
 */
export async function addActionItems(id: string, indexes: number[]): Promise<{ ok: boolean; added: number; summary: string }> {
  const m = readMeta(id);
  const items = m?.summary?.actionItems || [];
  if (!m || !items.length) return { ok: false, added: 0, summary: 'This meeting has no action items.' };
  if (!isMac) return { ok: false, added: 0, summary: 'Reminders are available on macOS. Copy the items instead.' };
  const { executeConnectorAction } = await import('../connectors/registry');
  const list = currentSettings().remindersList?.trim();
  let added = 0;
  let lastError = '';
  for (const i of indexes) {
    const item = items[i];
    if (!item || item.added) continue;
    const r = await executeConnectorAction('mac_system', 'create_reminder', { title: reminderTitle(item), ...(list ? { list } : {}) });
    if (r.ok) {
      item.added = true;
      added += 1;
    } else lastError = r.summary;
  }
  const updated = updateMeta(id, (x) => { if (x.summary) x.summary.actionItems = items; });
  if (updated) writeNote(updated);
  return { ok: added > 0 || !lastError, added, summary: added ? `Added ${added} to Reminders${list ? ` (${list})` : ''}` : lastError || 'Nothing new to add.' };
}

/** Text the user already has (a call transcript from Notes, a pasted one): notes from it, no audio. */
export async function meetingFromText(opts: { title: string; text: string; source: MeetingSource; startedAt?: number; key?: string }): Promise<MeetingRecord | null> {
  const m = beginMeeting({ title: opts.title, source: opts.source, startedAt: opts.startedAt });
  const lines = opts.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  writeJson(transcriptFile(m.id), lines.map((text, i) => ({ at: i, text })));
  updateMeta(m.id, (x) => { x.transcribed = 0; x.duration = 0; x.lang = mainLanguage(opts.text); });
  if (opts.key) markSeen(opts.key);
  return summarizeMeeting(m.id);
}

function markSeen(key: string): void {
  getStore().updateState((d) => {
    d.meetings = { ...(d.meetings || {}), seen: { ...(d.meetings?.seen || {}), [key]: Date.now() } };
  });
}

/** After a restart: pieces that were saved but not turned into text, and meetings cut off mid-way. */
export async function recoverMeetings(): Promise<void> {
  for (const m of listMeetings(50)) {
    if (m.status !== 'recording' && m.status !== 'transcribing' && m.status !== 'summarizing') continue;
    const pcm = pcmFile(m.id);
    if (fs.existsSync(pcm) && m.transcribed < m.duration - 1) {
      // Re-read the audio that wasn't turned into text yet, in ~28 s pieces
      const buf = fs.readFileSync(pcm);
      const all = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
      const piece = 28 * SAMPLE_RATE;
      updateMeta(m.id, (x) => { x.status = 'transcribing'; x.pending = 0; x.error = 'Hollo closed during this recording; it was finished from what was saved.'; });
      for (let start = Math.floor(m.transcribed * SAMPLE_RATE); start < all.length; start += piece) {
        const slice = all.slice(start, Math.min(all.length, start + piece));
        await transcribePiece(m.id, slice, start / SAMPLE_RATE, slice.length / SAMPLE_RATE);
      }
    }
    await summarizeMeeting(m.id);
  }
}

// ---------- Recordings that arrive on their own ----------

export interface PendingFile {
  path: string;
  name: string;
  size: number;
  modified: number;
}

/** New audio files in the watched folder, complete (not still syncing) and not imported yet. */
export function pendingFiles(): PendingFile[] {
  const s = currentSettings();
  const folder = s.watchFolder?.trim();
  if (!folder || !fs.existsSync(folder)) return [];
  const seen = s.seen || {};
  const now = Date.now();
  const out: PendingFile[] = [];
  for (const name of fs.readdirSync(folder)) {
    if (!isAudioFile(name) || isPartialFile(name)) continue;
    const file = path.join(folder, name);
    if (seen[file]) continue;
    try {
      const st = fs.statSync(file);
      // Still being written or synced: wait until it has been quiet for 20 s
      if (!st.isFile() || now - st.mtimeMs < 20000 || st.size < 2000) continue;
      out.push({ path: file, name, size: st.size, modified: st.mtimeMs });
    } catch {
      /* gone meanwhile */
    }
  }
  return out.sort((a, b) => a.modified - b.modified).slice(0, 10);
}

/** The bytes of a recording to import: only files in the watched folder, or ones you picked in the dialog. */
const pickedFiles = new Set<string>();
export const allowFile = (file: string) => pickedFiles.add(path.resolve(file));

export function readRecording(file: string): Uint8Array {
  const full = path.resolve(file);
  const folder = currentSettings().watchFolder?.trim();
  const inFolder = folder && path.dirname(full) === path.resolve(folder);
  if (!inFolder && !pickedFiles.has(full)) throw new Error('Hollo reads only recordings you picked or ones in the watched folder.');
  if (!isAudioFile(full)) throw new Error('Not an audio file');
  const size = fs.statSync(full).size;
  if (size > 600 * 1024 * 1024) throw new Error('This recording is larger than 600 MB.');
  return new Uint8Array(fs.readFileSync(full));
}

/** Skip a file in the watched folder (it isn't a meeting, or it can't be read) */
export function skipFile(file: string): void {
  markSeen(path.resolve(file));
}

interface CallNote {
  id: string;
  title: string;
  created: string;
  text: string;
}

/**
 * macOS: new notes in Notes' Call Recordings folder (the iPhone's built-in call recording). When
 * Apple wrote a transcript into the note, the notes are made from it. When the note holds only the
 * audio (a language Apple doesn't transcribe, such as Hebrew), Hollo lists it with how to share the
 * recording to it.
 */
async function scanCallNotes(): Promise<void> {
  const s = currentSettings();
  if (!isMac || !s.watchCallNotes) return;
  let notes: CallNote[] = [];
  try {
    const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', callNotesScript(new Date(s.callNotesSince || Date.now() - 86400000), 10)], { timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
    notes = parseScriptJson<CallNote>(stdout);
  } catch (err) {
    console.warn('[meetings] call notes', err instanceof Error ? err.message : err);
    return;
  }
  for (const n of notes) {
    const key = `note:${n.id}`;
    if (currentSettings().seen?.[key]) continue;
    const created = Date.parse(n.created) || Date.now();
    const transcript = callNoteTranscript(n.title, n.text);
    if (transcript) {
      await meetingFromText({ title: n.title || 'Phone call', text: transcript, source: 'call-note', startedAt: created, key });
    } else {
      const m = beginMeeting({ title: n.title || 'Phone call', source: 'call-note', startedAt: created });
      updateMeta(m.id, (x) => {
        x.status = 'needs-audio';
        x.error = 'This call note has the recording but no transcript (Apple doesn’t transcribe this language). In Notes, share the recording and save it to your watched folder, or drop it here, and Hollo will transcribe it.';
      });
      markSeen(key);
    }
  }
}

let scanning = false;
export async function scanSources(): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    if (pendingFiles().length) onPendingFiles();
    await scanCallNotes();
  } finally {
    scanning = false;
  }
}

let timer: NodeJS.Timeout | null = null;
export function startMeetingWatchers(): void {
  if (timer) return;
  void recoverMeetings().catch((err) => console.warn('[meetings] recovery', err));
  setTimeout(() => void scanSources(), 20000);
  timer = setInterval(() => void scanSources(), 3 * 60_000);
}

export function stopMeetingWatchers(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

// ---------- For chat ----------

export function searchMeetings(query: string, limit = 5): Array<{ id: string; title: string; date: string; summary: string; excerpt?: string; actionItems: string[] }> {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const scored = listMeetings().map((m) => {
    const transcript = words.length ? transcriptText(readSegments(m.id)) : '';
    const hay = `${m.title}\n${m.summary?.summary || ''}\n${(m.summary?.decisions || []).join('\n')}\n${(m.summary?.people || []).join(' ')}`.toLowerCase();
    const score = words.reduce((n, w) => n + (hay.includes(w) ? 3 : 0) + (transcript.toLowerCase().includes(w) ? 1 : 0), 0);
    let excerpt: string | undefined;
    if (words.length && transcript) {
      const lower = transcript.toLowerCase();
      const at = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
      if (at !== undefined) excerpt = transcript.slice(Math.max(0, at - 300), at + 500);
    }
    return { m, score, excerpt };
  });
  return scored
    .filter((x) => !words.length || x.score > 0)
    .sort((a, b) => b.score - a.score || b.m.startedAt - a.m.startedAt)
    .slice(0, limit)
    .map(({ m, excerpt }) => ({
      id: m.id,
      title: m.title,
      date: new Date(m.startedAt).toISOString().slice(0, 16).replace('T', ' '),
      summary: m.summary?.summary || m.error || '',
      excerpt,
      actionItems: (m.summary?.actionItems || []).map(reminderTitle),
    }));
}

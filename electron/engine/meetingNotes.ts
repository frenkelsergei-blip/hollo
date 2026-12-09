/**
 * Meeting and call notes: the pure parts (docs/PLUGINS.md, "Meetings"). Hollo records a meeting on
 * this computer (your microphone and the computer's sound), or takes a recording you import, turns
 * it into text with local Whisper, writes a summary to the Brain and offers the action items as
 * reminders. Nothing here touches the disk, the network or Electron, so all of it is tested
 * (scripts/test-meetings.cjs); engine/meetings.ts does the work.
 */

export const SAMPLE_RATE = 16000;

/** Where a meeting came from */
export type MeetingSource = 'live' | 'import' | 'folder' | 'phone' | 'call-note';

export type MeetingStatus = 'recording' | 'transcribing' | 'summarizing' | 'done' | 'failed' | 'needs-audio';

export interface MeetingSegment {
  /** Seconds from the start of the recording */
  at: number;
  text: string;
  lang?: 'he' | 'en';
}

export interface ActionItem {
  text: string;
  owner?: string;
  due?: string;
  /** Added to your reminders (or task list) already */
  added?: boolean;
}

export interface MeetingSummary {
  title: string;
  summary: string;
  decisions: string[];
  actionItems: ActionItem[];
  people: string[];
  /** Lasting facts worth keeping in the Brain (who does what, dates, numbers) */
  facts: string[];
}

export interface MeetingRecord {
  id: string;
  title: string;
  source: MeetingSource;
  status: MeetingStatus;
  startedAt: number;
  endedAt?: number;
  /** Length of the audio, seconds */
  duration: number;
  /** Seconds of audio turned into text so far */
  transcribed: number;
  /** Pieces of audio the speech engine failed on: the audio is kept so nothing is lost */
  failedPieces?: number;
  /** Chunks still waiting for speech recognition */
  pending?: number;
  lang?: 'he' | 'en';
  summary?: MeetingSummary;
  /** The note in the Brain folder */
  notePath?: string;
  /** The audio is kept (Settings) */
  audioKept?: boolean;
  /** Why it failed, or what it needs */
  error?: string;
  /** Speech recognition that was used ("local Whisper", "your speech server", …) */
  engine?: string;
  /** The original file, for imports */
  file?: string;
}

/** The plugin's settings (state.meetings) */
export interface MeetingSettings {
  /** Also record the computer's sound (the other people in a video call). Default on. */
  systemAudio?: boolean;
  /** Keep the audio after the summary is written. Default off: only the text stays. */
  keepAudio?: boolean;
  /** When local Whisper and your own speech server aren't there, may the audio go to a cloud recognizer (Azure / OpenAI)? Default off. */
  allowCloudTranscription?: boolean;
  /** May the summary be written by a cloud model when no local model answers? Default off. */
  allowCloudSummary?: boolean;
  /** A folder Hollo watches for new recordings (synced from your phone, a voice recorder app…) */
  watchFolder?: string;
  /** macOS: summarize new call transcripts from the iPhone's Call Recordings folder in Notes */
  watchCallNotes?: boolean;
  /** Apple Reminders list for action items (macOS); default list when empty */
  remindersList?: string;
  /** You read the note about telling people that you record */
  consentAcknowledgedAt?: number;
  /** Files and notes already imported (path or note id → when) */
  seen?: Record<string, number>;
  /** Call notes newer than this are looked at */
  callNotesSince?: number;
}

export const DEFAULT_MEETING_SETTINGS: Required<Pick<MeetingSettings, 'systemAudio' | 'keepAudio' | 'allowCloudTranscription' | 'allowCloudSummary' | 'watchCallNotes'>> = {
  systemAudio: true,
  keepAudio: false,
  allowCloudTranscription: false,
  allowCloudSummary: false,
  watchCallNotes: false,
};

export const meetingSettings = (s?: MeetingSettings): MeetingSettings & typeof DEFAULT_MEETING_SETTINGS => ({ ...DEFAULT_MEETING_SETTINGS, ...(s || {}) });

// ---------- Audio ----------

/** A 16-bit mono WAV around PCM samples. */
export function wavFromPcm(pcm: Int16Array, rate = SAMPLE_RATE): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const header = wavHeader(data.length, rate);
  return Buffer.concat([header, data]);
}

export function wavHeader(dataBytes: number, rate = SAMPLE_RATE): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

/** Root-mean-square level of a stretch of samples (0..1). */
export function rms(pcm: Int16Array, from = 0, to = pcm.length): number {
  const a = Math.max(0, from);
  const b = Math.min(pcm.length, to);
  if (b <= a) return 0;
  let sum = 0;
  for (let i = a; i < b; i++) sum += (pcm[i] / 32768) ** 2;
  return Math.sqrt(sum / (b - a));
}

/**
 * Where to cut a running recording into a piece for speech recognition: the quietest 300 ms between
 * minSec and maxSec, so a cut doesn't fall in the middle of a word. Returns a sample index, or -1
 * when the buffer is still shorter than maxSec (wait for more).
 */
export function findCut(pcm: Int16Array, minSec = 18, maxSec = 28, rate = SAMPLE_RATE): number {
  if (pcm.length < maxSec * rate) return -1;
  const win = Math.round(0.3 * rate);
  const step = Math.round(0.1 * rate);
  let best = maxSec * rate;
  let bestLevel = Infinity;
  for (let start = minSec * rate; start + win <= maxSec * rate; start += step) {
    const level = rms(pcm, start, start + win);
    if (level < bestLevel) {
      bestLevel = level;
      best = start + Math.round(win / 2);
    }
  }
  return best;
}

/** Split a whole recording (an import) into pieces at quiet moments. Returns [start, end) sample ranges. */
export function planChunks(totalSamples: number, pcm: Int16Array, minSec = 18, maxSec = 28, rate = SAMPLE_RATE): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = 0;
  while (totalSamples - start > maxSec * rate) {
    const cut = findCut(pcm.subarray(start, start + maxSec * rate), minSec, maxSec, rate);
    out.push([start, start + cut]);
    start += cut;
  }
  if (totalSamples - start > rate / 2) out.push([start, totalSamples]);
  return out;
}

/** True when the piece is (nearly) silence: not worth sending to speech recognition. */
export const isSilent = (pcm: Int16Array) => rms(pcm) < 0.004;

// ---------- Transcript ----------

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** "[00:12] text" lines, in time order. */
export function transcriptText(segments: MeetingSegment[]): string {
  return [...segments]
    .sort((a, b) => a.at - b.at)
    .filter((s) => s.text.trim())
    .map((s) => `[${clock(s.at)}] ${s.text.trim()}`)
    .join('\n');
}

/** The language most of the words are in. */
export function mainLanguage(text: string): 'he' | 'en' {
  const he = (text.match(/[֐-׿]+/g) || []).length;
  const en = (text.match(/[A-Za-z]+/g) || []).length;
  return he >= en * 0.6 ? 'he' : 'en';
}

/** Cut a long transcript into parts of at most maxChars, at line ends, for a model with a small context. */
export function splitForSummary(text: string, maxChars = 9000): string[] {
  if (text.length <= maxChars) return [text];
  const parts: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > maxChars) {
      parts.push(cur);
      cur = '';
    }
    cur += (cur ? '\n' : '') + (line.length > maxChars ? line.slice(0, maxChars) : line);
  }
  if (cur) parts.push(cur);
  return parts;
}

// ---------- Summary ----------

export function summarySystemPrompt(lang: 'he' | 'en', userName?: string): string {
  return [
    'You write notes of a meeting or a phone call from its transcript. The transcript comes from speech recognition: it has mistakes and no speaker names.',
    userName ? `The person who recorded it is ${userName}; "I" in the transcript is often them.` : '',
    `Write in ${lang === 'he' ? 'Hebrew' : 'English'} (the language of the meeting).`,
    'Return ONLY JSON, no prose around it:',
    '{"title": "short title, max 8 words", "summary": "3-6 sentences: what it was about and where it ended", "decisions": ["…"], "actionItems": [{"text": "a clear task starting with a verb", "owner": "who, if said", "due": "when, if said"}], "people": ["names mentioned"], "facts": ["lasting facts worth remembering: who does what, dates, numbers, agreements"]}',
    'Only what is in the transcript. Never invent names, dates or tasks. Empty lists are fine.',
  ].filter(Boolean).join('\n');
}

export function partSystemPrompt(lang: 'he' | 'en'): string {
  return [
    'This is one part of a long meeting transcript (speech recognition, with mistakes).',
    `Write compact notes of this part in ${lang === 'he' ? 'Hebrew' : 'English'}: the topics, any decision, any task (who, what, when), names, numbers and dates.`,
    'Bullets only. Only what is in the text.',
  ].join('\n');
}

const asStrings = (v: unknown, max = 20): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && 'text' in x ? String((x as { text: unknown }).text) : '')).map((s) => s.trim()).filter(Boolean).slice(0, max) : [];

/** Read the model's answer. Tolerates code fences and text around the JSON. Null when there is no usable summary. */
export function parseSummary(raw: string | null | undefined): MeetingSummary | null {
  if (!raw) return null;
  const text = raw.replace(/```(?:json)?/gi, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    try {
      // Trailing commas, the most common slip of small models
      data = JSON.parse(text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
  const summary = typeof data.summary === 'string' ? data.summary.trim() : '';
  if (!summary) return null;
  const items = Array.isArray(data.actionItems) ? data.actionItems : [];
  return {
    title: (typeof data.title === 'string' ? data.title.trim() : '').slice(0, 80),
    summary: summary.slice(0, 2000),
    decisions: asStrings(data.decisions),
    actionItems: items
      .map((x): ActionItem | null => {
        if (typeof x === 'string') return x.trim() ? { text: x.trim() } : null;
        if (!x || typeof x !== 'object') return null;
        const o = x as Record<string, unknown>;
        const t = typeof o.text === 'string' ? o.text.trim() : typeof o.task === 'string' ? o.task.trim() : '';
        if (!t) return null;
        const owner = typeof o.owner === 'string' && o.owner.trim() ? o.owner.trim() : undefined;
        const due = typeof o.due === 'string' && o.due.trim() ? o.due.trim() : undefined;
        return { text: t.slice(0, 200), owner, due };
      })
      .filter((x): x is ActionItem => Boolean(x))
      .slice(0, 20),
    people: asStrings(data.people, 30),
    facts: asStrings(data.facts),
  };
}

/** The reminder's title for an action item: "task (owner, due)". */
export function reminderTitle(item: ActionItem): string {
  const extra = [item.owner, item.due].filter(Boolean).join(', ');
  return extra ? `${item.text} (${extra})` : item.text;
}

// ---------- The note in the Brain ----------

/** A file name that works on macOS and Windows: "2026-12-07 1430 Weekly sync.md" */
export function meetingFileName(m: Pick<MeetingRecord, 'startedAt' | 'title'>): string {
  const d = new Date(m.startedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
  const title = (m.title || 'Meeting')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 60);
  return `${stamp} ${title || 'Meeting'}.md`;
}

const SOURCE_WORDS: Record<MeetingSource, string> = {
  live: 'recorded on this computer',
  import: 'imported recording',
  folder: 'recording from the watched folder',
  phone: 'recording from the phone',
  'call-note': 'iPhone call transcript (Notes)',
};

/** The Markdown note: frontmatter for Obsidian, the summary, then the whole transcript. */
export function renderMeetingNote(m: MeetingRecord, transcript: string): string {
  const s = m.summary;
  const he = m.lang === 'he';
  const L = he
    ? { summary: 'סיכום', decisions: 'החלטות', tasks: 'משימות', people: 'משתתפים ושמות', transcript: 'תמלול' }
    : { summary: 'Summary', decisions: 'Decisions', tasks: 'Action items', people: 'People', transcript: 'Transcript' };
  const lines = [
    '---',
    'type: meeting',
    `date: ${new Date(m.startedAt).toISOString()}`,
    `duration_min: ${Math.round(m.duration / 60)}`,
    `source: ${m.source}`,
    ...(s?.people.length ? [`people: [${s.people.map((p) => JSON.stringify(p)).join(', ')}]`] : []),
    '---',
    '',
    `# ${m.title}`,
    '',
    `_${new Date(m.startedAt).toLocaleString(he ? 'he-IL' : 'en-GB')} · ${clock(m.duration)} · ${SOURCE_WORDS[m.source]}_`,
    '',
  ];
  if (s) {
    lines.push(`## ${L.summary}`, '', s.summary, '');
    if (s.decisions.length) lines.push(`## ${L.decisions}`, '', ...s.decisions.map((d) => `- ${d}`), '');
    if (s.actionItems.length) lines.push(`## ${L.tasks}`, '', ...s.actionItems.map((a) => `- [${a.added ? 'x' : ' '}] ${reminderTitle(a)}`), '');
    if (s.people.length) lines.push(`## ${L.people}`, '', s.people.map((p) => `[[${p}]]`).join(', '), '');
  }
  lines.push(`## ${L.transcript}`, '', transcript || '_(no speech was recognized)_', '');
  return lines.join('\n');
}

/** Facts for the Brain: the lasting ones the model found, plus the meeting itself as one line. */
export function brainFacts(m: MeetingRecord): Array<{ title: string; content: string; category: 'work' | 'other' }> {
  const s = m.summary;
  if (!s) return [];
  const day = new Date(m.startedAt).toISOString().slice(0, 10);
  const out = [{ title: `Meeting ${day}: ${m.title}`.slice(0, 80), content: `${s.summary}${s.decisions.length ? ` Decided: ${s.decisions.join('; ')}.` : ''}`.slice(0, 600), category: 'work' as const }];
  for (const f of s.facts.slice(0, 8)) out.push({ title: `From the meeting “${m.title}” (${day})`.slice(0, 80), content: f.slice(0, 600), category: 'work' });
  return out;
}

// ---------- Imports ----------

export const AUDIO_EXTENSIONS = ['.m4a', '.mp3', '.wav', '.aac', '.ogg', '.oga', '.opus', '.webm', '.flac', '.mp4', '.caf', '.amr', '.3gp'];

export const isAudioFile = (name: string) => AUDIO_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

/** A file that is still being written or synced (iCloud and Dropbox placeholders, partial downloads). */
export const isPartialFile = (name: string) => /^\.|\.(icloud|part|crdownload|tmp|download)$/i.test(name);

/** A title from a file name: "2026-12-07 call with Dana.m4a" → "call with Dana" */
export function titleFromFile(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  const cleaned = base.replace(/^\d{4}[-_. ]?\d{2}[-_. ]?\d{2}([ T_-]?\d{2}[-_.:]?\d{2}([-_.:]?\d{2})?)?\s*/, '').trim();
  return cleaned || base.trim() || 'Recording';
}

/**
 * An iPhone call note (Notes → Call Recordings): its text is the transcript when Apple could make
 * one (Apple Intelligence, supported languages). Without it the note holds only the audio. Returns
 * the transcript, or null when there is no usable text.
 */
export function callNoteTranscript(title: string, plaintext: string): string | null {
  let text = (plaintext || '').replace(/\r/g, '');
  if (text.startsWith(title)) text = text.slice(title.length);
  text = text.replace(/￼/g, '').trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  return words >= 25 ? text : null;
}

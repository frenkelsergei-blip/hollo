/**
 * The Meetings plugin's recorder. It lives outside React so a recording keeps going while you move
 * between screens; the red indicator (MeetingRecordingBar) and the Meetings screen subscribe to it.
 *
 * Live: your microphone plus, on the computer, its own sound (the other side of a video call),
 * mixed into one 16 kHz track. On macOS the sound comes through a screen-capture request (the
 * picture is dropped at once; macOS asks for Screen Recording permission the first time); on
 * Windows it is the system's loopback. Every ~25 s, cut at a quiet moment, a piece goes to the
 * computer, which turns it into text with local Whisper while the meeting goes on.
 *
 * Import: any recording the browser engine can decode (m4a, mp3, wav, ogg, webm…), decoded and
 * resampled to 16 kHz here, then sent in the same pieces.
 */
import captureProcessorUrl from './voiceCaptureProcessor.js?url&no-inline';

const RATE = 16000;
/** In the phone's browser, through the computer's phone link (not the app on the computer) */
export const onPhone = () => typeof window !== 'undefined' && Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
const onMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent);
const MIN_PIECE = 18;
const MAX_PIECE = 28;

export interface RecorderState {
  id: string;
  title: string;
  startedAt: number;
  /** Seconds recorded */
  elapsed: number;
  /** Input level 0..1, for the meter */
  level: number;
  /** The computer's sound: being recorded, not asked for, or why it isn't */
  system: 'on' | 'off' | 'unavailable';
  systemNote?: string;
  stopping?: boolean;
  error?: string;
}

type Listener = (s: RecorderState | null) => void;
const listeners = new Set<Listener>();
let state: RecorderState | null = null;

function set(next: RecorderState | null): void {
  state = next;
  for (const fn of listeners) fn(state);
}

export const recorderState = () => state;

export function subscribeRecorder(fn: Listener): () => void {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

// ---------- Pieces ----------

function rms(pcm: Int16Array, from: number, to: number): number {
  let sum = 0;
  const a = Math.max(0, from);
  const b = Math.min(pcm.length, to);
  for (let i = a; i < b; i++) sum += (pcm[i] / 32768) ** 2;
  return b > a ? Math.sqrt(sum / (b - a)) : 0;
}

/** The quietest 300 ms between MIN_PIECE and MAX_PIECE seconds (same rule as engine/meetingNotes.ts findCut) */
export function quietCut(pcm: Int16Array, minSec = MIN_PIECE, maxSec = MAX_PIECE): number {
  const win = 0.3 * RATE;
  let best = maxSec * RATE;
  let bestLevel = Infinity;
  for (let start = minSec * RATE; start + win <= maxSec * RATE && start + win <= pcm.length; start += 0.1 * RATE) {
    const level = rms(pcm, start, start + win);
    if (level < bestLevel) {
      bestLevel = level;
      best = start + win / 2;
    }
  }
  return Math.min(Math.round(best), pcm.length);
}

const toInt16 = (f: Float32Array) => {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = Math.max(-1, Math.min(1, f[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
};

const bytesOf = (pcm: Int16Array) => new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);

// ---------- Live recording ----------

let ctx: AudioContext | null = null;
let streams: MediaStream[] = [];
let node: AudioWorkletNode | null = null;
let buffered: Int16Array[] = [];
let bufferedLen = 0;
let sentSamples = 0;
let totalSamples = 0;
let sending: Promise<unknown> = Promise.resolve();
let wakeLock: { release: () => Promise<void> } | null = null;

function takeBuffer(): Int16Array {
  const all = new Int16Array(bufferedLen);
  let o = 0;
  for (const b of buffered) {
    all.set(b, o);
    o += b.length;
  }
  return all;
}

function sendPiece(pcm: Int16Array): void {
  if (!state || !pcm.length) return;
  const id = state.id;
  const at = sentSamples / RATE;
  sentSamples += pcm.length;
  sending = sending.then(() => window.hollo?.meetingsAudio(id, bytesOf(pcm), at)).catch((err) => {
    if (state) set({ ...state, error: `A piece of audio didn't reach ${'the computer'}: ${err instanceof Error ? err.message : String(err)}` });
  });
}

function onSamples(f: Float32Array): void {
  if (!state || state.stopping) return;
  const pcm = toInt16(f);
  buffered.push(pcm);
  bufferedLen += pcm.length;
  totalSamples += pcm.length;
  // Meter: a smoothed level
  const level = Math.min(1, rms(pcm, 0, pcm.length) * 6);
  const elapsed = totalSamples / RATE;
  if (Math.floor(elapsed) !== Math.floor(state.elapsed) || Math.abs(level - state.level) > 0.08) set({ ...state, elapsed, level: state.level * 0.6 + level * 0.4 });
  if (bufferedLen >= MAX_PIECE * RATE) {
    const all = takeBuffer();
    const cut = quietCut(all);
    sendPiece(all.slice(0, cut));
    buffered = [all.slice(cut)];
    bufferedLen = buffered[0].length;
  }
}

/** The computer's sound, through a capture request (the picture is stopped at once). */
async function systemAudio(): Promise<{ stream?: MediaStream; note?: string }> {
  if (onPhone()) return { note: 'On the phone only the microphone records.' };
  if (!navigator.mediaDevices?.getDisplayMedia) return { note: 'This system can’t share its sound with Hollo.' };
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    for (const t of stream.getVideoTracks()) t.stop();
    const audio = stream.getAudioTracks()[0];
    if (!audio || audio.readyState === 'ended') {
      for (const t of stream.getTracks()) t.stop();
      return {
        note: onMac()
          ? 'The call’s sound isn’t recorded: allow Hollo in System Settings → Privacy & Security → Screen & System Audio Recording (macOS 13 or later), then start again.'
          : 'The call’s sound isn’t recorded on this system; only your microphone is.',
      };
    }
    return { stream };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    return {
      note: name === 'NotAllowedError' && onMac()
        ? 'The call’s sound isn’t recorded: allow Hollo in System Settings → Privacy & Security → Screen & System Audio Recording, then start again.'
        : `The call’s sound isn’t recorded (${err instanceof Error ? err.message : String(err)}). Your microphone is.`,
    };
  }
}

export async function startRecording(opts: { title?: string; systemAudio?: boolean } = {}): Promise<RecorderState> {
  if (state) return state;
  if (!window.hollo) throw new Error('Hollo is disconnected');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Recording needs a secure connection (https) on the phone.');
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const sys = opts.systemAudio === false ? { note: undefined } : await systemAudio();
  ctx = new AudioContext({ sampleRate: RATE });
  streams = [mic, ...(sys.stream ? [sys.stream] : [])];
  const mix = ctx.createGain();
  for (const s of streams) ctx.createMediaStreamSource(s).connect(mix);
  await ctx.audioWorklet.addModule(captureProcessorUrl);
  node = new AudioWorkletNode(ctx, 'orion-voice-capture', { channelCount: 1, channelCountMode: 'explicit' });
  node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSamples(data);
  mix.connect(node);
  node.connect(ctx.destination);
  buffered = [];
  bufferedLen = 0;
  sentSamples = 0;
  totalSamples = 0;
  sending = Promise.resolve();
  const meeting = await window.hollo.meetingsBegin({ title: opts.title, source: 'live' });
  // A meeting on the phone: keep the screen on (a locked phone stops the recording)
  try {
    wakeLock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') || null;
  } catch {
    wakeLock = null;
  }
  // The microphone was taken away (unplugged, another app): stop cleanly
  mic.getAudioTracks()[0]?.addEventListener('ended', () => void stopRecording());
  set({
    id: meeting.id,
    title: meeting.title,
    startedAt: meeting.startedAt,
    elapsed: 0,
    level: 0,
    system: sys.stream ? 'on' : opts.systemAudio === false ? 'off' : 'unavailable',
    systemNote: sys.note,
  });
  return state!;
}

export async function stopRecording(): Promise<void> {
  if (!state || state.stopping) return;
  const s = state;
  set({ ...s, stopping: true });
  if (node) node.port.onmessage = null;
  node?.disconnect();
  for (const st of streams) for (const t of st.getTracks()) t.stop();
  await ctx?.close().catch(() => undefined);
  ctx = null;
  node = null;
  streams = [];
  void wakeLock?.release().catch(() => undefined);
  wakeLock = null;
  // The last piece
  const rest = takeBuffer();
  buffered = [];
  bufferedLen = 0;
  if (rest.length > RATE / 2) sendPiece(rest);
  await sending;
  await window.hollo?.meetingsFinish(s.id, totalSamples / RATE);
  set(null);
}

// ---------- Imports ----------

export interface ImportProgress {
  name: string;
  /** 0..1 */
  progress: number;
  stage: 'decoding' | 'sending' | 'done' | 'failed';
  error?: string;
}

/**
 * A recording you picked or dropped (or one from the watched folder): decoded and resampled here,
 * then sent in pieces. The computer turns them into text and writes the notes.
 */
export async function importRecording(
  bytes: ArrayBuffer,
  opts: { name: string; title?: string; source: 'import' | 'folder' | 'phone'; file?: string; startedAt?: number },
  onProgress: (p: ImportProgress) => void = () => {},
): Promise<string | null> {
  if (!window.hollo) throw new Error('Hollo is disconnected');
  onProgress({ name: opts.name, progress: 0, stage: 'decoding' });
  const decoder = new AudioContext({ sampleRate: RATE });
  let audio: AudioBuffer;
  try {
    audio = await decoder.decodeAudioData(bytes);
  } catch {
    onProgress({ name: opts.name, progress: 0, stage: 'failed', error: 'This file’s audio format can’t be read. Try m4a, mp3 or wav.' });
    return null;
  } finally {
    void decoder.close().catch(() => undefined);
  }
  // Mix every channel into one
  const mono = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / audio.numberOfChannels;
  }
  const pcm = toInt16(mono);
  const meeting = await window.hollo.meetingsBegin({ title: opts.title, source: opts.source, file: opts.file, startedAt: opts.startedAt });
  let start = 0;
  while (start < pcm.length) {
    const left = pcm.length - start;
    const end = left > MAX_PIECE * RATE ? start + quietCut(pcm.subarray(start, start + MAX_PIECE * RATE)) : pcm.length;
    if (end - start > RATE / 2) await window.hollo.meetingsAudio(meeting.id, bytesOf(pcm.slice(start, end)), start / RATE);
    start = end;
    onProgress({ name: opts.name, progress: start / pcm.length, stage: 'sending' });
  }
  await window.hollo.meetingsFinish(meeting.id, pcm.length / RATE);
  onProgress({ name: opts.name, progress: 1, stage: 'done' });
  return meeting.id;
}

/** New recordings in the watched folder: imported one by one (computer only). */
let importingFolder = false;
export async function importPendingFiles(onProgress?: (p: ImportProgress) => void): Promise<number> {
  if (importingFolder || !window.hollo || onPhone()) return 0;
  importingFolder = true;
  let n = 0;
  try {
    const files = await window.hollo.meetingsPendingFiles();
    for (const f of files) {
      try {
        const bytes = await window.hollo.meetingsReadFile(f.path);
        const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const id = await importRecording(copy, { name: f.name, source: 'folder', file: f.path, startedAt: f.modified }, onProgress);
        if (id) n += 1;
        else await window.hollo.meetingsSkipFile(f.path);
      } catch (err) {
        console.warn('[meetings] import failed', f.name, err);
        await window.hollo.meetingsSkipFile(f.path);
      }
    }
  } finally {
    importingFolder = false;
  }
  return n;
}

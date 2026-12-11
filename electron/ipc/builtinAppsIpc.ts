/**
 * Modular IPC handler registrations for optional built-in apps (Meetings, English Practice)
 * so main.ts stays focused on core lifecycle and built-in apps register their own handlers cleanly.
 */
import fs from 'fs';
import path from 'path';
import { dialog, shell, systemPreferences } from 'electron';
import { isMac, isWindows } from '../platform';
import {
  addActionItems,
  addMeetingAudio,
  beginMeeting,
  currentSettings as meetingSettingsNow,
  deleteMeeting,
  finishMeeting,
  getMeeting,
  listMeetings,
  pendingFiles as meetingPendingFiles,
  readRecording,
  renameMeeting,
  skipFile as skipMeetingFile,
  summarizeMeeting,
  updateMeetingSettings,
} from '../engine/meetings';
import { AUDIO_EXTENSIONS } from '../engine/meetingNotes';
import {
  beginEnglishPractice,
  englishPracticeTurn,
  finishEnglishPractice,
  saveEnglishNotes,
} from '../engine/englishPractice';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IpcRegistrar = (channel: string, listener: (...args: any[]) => any) => void;

export function registerMeetingsIpc(handleIpc: IpcRegistrar, allowFile: (filePath: string) => void): void {
  handleIpc('orion:meetings:list', () => listMeetings());
  handleIpc('orion:meetings:get', (_e, id: string) => getMeeting(String(id)));
  handleIpc('orion:meetings:begin', (_e, opts: { title?: string; source?: string; file?: string; startedAt?: number }) => {
    const source = (['live', 'import', 'folder', 'phone'] as const).find((s) => s === opts?.source) || 'import';
    return beginMeeting({
      title: typeof opts?.title === 'string' ? opts.title : undefined,
      source,
      file: typeof opts?.file === 'string' ? opts.file : undefined,
      startedAt: Number(opts?.startedAt) || undefined,
    });
  });
  handleIpc('orion:meetings:audio', (_e, id: string, pcm: Uint8Array, at: number) => {
    if (!(pcm instanceof Uint8Array) || pcm.byteLength > 8 * 1024 * 1024) throw new Error('Bad audio');
    return addMeetingAudio(String(id), pcm, Number(at) || 0);
  });
  handleIpc('orion:meetings:finish', (_e, id: string, duration?: number) => {
    void finishMeeting(String(id), Number(duration) || undefined).catch((err) => console.error('[meetings] finish', err));
    return true;
  });
  handleIpc('orion:meetings:summarize', (_e, id: string) => {
    void summarizeMeeting(String(id)).catch((err) => console.error('[meetings] summarize', err));
    return true;
  });
  handleIpc('orion:meetings:rename', (_e, id: string, title: string) => renameMeeting(String(id), String(title || '')));
  handleIpc('orion:meetings:delete', (_e, id: string, withNote?: boolean) => deleteMeeting(String(id), Boolean(withNote)));
  handleIpc('orion:meetings:addTasks', (_e, id: string, indexes: number[]) =>
    addActionItems(String(id), Array.isArray(indexes) ? indexes.map(Number) : []),
  );
  handleIpc('orion:meetings:settings', (_e, patch?: Record<string, unknown>) =>
    patch && typeof patch === 'object' ? updateMeetingSettings(patch) : meetingSettingsNow(),
  );
  handleIpc('orion:meetings:pickFiles', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import a recording',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Recordings', extensions: AUDIO_EXTENSIONS.map((x) => x.slice(1)) }],
    });
    if (res.canceled) return [];
    return res.filePaths.map((f) => {
      allowFile(f);
      return { path: f, name: path.basename(f), size: fs.statSync(f).size };
    });
  });
  handleIpc('orion:meetings:pickFolder', async () => {
    const res = await dialog.showOpenDialog({ title: 'A folder for new recordings', properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths[0]) return meetingSettingsNow();
    return updateMeetingSettings({ watchFolder: res.filePaths[0] });
  });
  handleIpc('orion:meetings:pendingFiles', () => meetingPendingFiles());
  handleIpc('orion:meetings:readFile', (_e, file: string) => readRecording(String(file)));
  handleIpc('orion:meetings:skipFile', (_e, file: string) => {
    skipMeetingFile(String(file));
    return true;
  });
  handleIpc('orion:meetings:showNote', (_e, id: string) => {
    const m = getMeeting(String(id))?.meeting;
    if (m?.notePath && fs.existsSync(m.notePath)) shell.showItemInFolder(m.notePath);
    return Boolean(m?.notePath);
  });
  handleIpc('orion:meetings:captureStatus', () => ({
    platform: process.platform,
    microphone: isMac || isWindows ? systemPreferences.getMediaAccessStatus('microphone') : 'granted',
    screen: isMac ? systemPreferences.getMediaAccessStatus('screen') : 'granted',
  }));
  handleIpc('orion:meetings:openCaptureSettings', () =>
    shell.openExternal(isWindows ? 'ms-settings:privacy-microphone' : 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'),
  );
}

export function registerEnglishPracticeIpc(
  handleIpc: IpcRegistrar,
  broadcastState: () => void,
  emitStream: (event: Record<string, unknown> & { text?: string }) => void,
): void {
  handleIpc('orion:beginEnglishPractice', (_e, conversationId: string, topic?: string) =>
    beginEnglishPractice(conversationId, topic, broadcastState),
  );
  handleIpc('orion:englishPracticeTurn', (_e, sessionId: string, text: string, spoken: boolean, requestId: string) =>
    englishPracticeTurn(sessionId, text, spoken, requestId, broadcastState, emitStream),
  );
  handleIpc('orion:finishEnglishPractice', (_e, sessionId: string) => finishEnglishPractice(sessionId, broadcastState));
  handleIpc('orion:saveEnglishNotes', (_e, notes: string) => saveEnglishNotes(notes, broadcastState));
}

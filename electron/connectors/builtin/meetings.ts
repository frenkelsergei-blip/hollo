import { HolloConnector } from '../types';
import { listMeetings, searchMeetings, sendMeetingCommand } from '../../engine/meetings';
import { reminderTitle } from '../../engine/meetingNotes';

/**
 * Meetings for chat: what was said and decided in your recorded meetings and calls, and starting or
 * stopping a recording by asking ("Hollo, record this meeting"). The recording itself happens in the
 * Meetings screen, with its indicator on screen the whole time.
 */
export const meetingsConnector: HolloConnector = {
  id: 'meetings',
  name: 'Meetings',
  category: 'productivity',
  tier: 'official',
  description: 'Notes of your meetings and calls: recorded on this computer or imported, transcribed by local Whisper, with summaries, decisions and action items.',
  sidebarView: { id: 'meetings', label: 'Meetings' },
  configSchema: [],
  actions: [
    { name: 'recent_meetings', permission: 'read', description: 'The latest meetings and calls with their summaries and action items', paramsSchema: { count: 'number?' } },
    { name: 'search_meetings', permission: 'read', description: 'Find what was said or decided in a meeting or call: searches titles, summaries and transcripts; returns summaries and matching transcript excerpts', paramsSchema: { query: 'string' } },
    { name: 'start_recording', permission: 'write', description: 'Start recording a meeting on this computer (microphone and the computer’s sound), with a title', paramsSchema: { title: 'string?' } },
    { name: 'stop_recording', permission: 'write', description: 'Stop the meeting recording and write its notes' },
  ],
  promptInstructions: () => [
    'For what was said, decided or promised in a meeting or phone call, use meetings.search_meetings (or meetings.recent_meetings for the latest). Quote the notes; do not invent.',
    'To record a meeting when the user asks, use meetings.start_recording. Remind them to tell the others they are being recorded.',
  ],
  async healthCheck() {
    const n = listMeetings().length;
    return { status: 'online', detail: n ? `${n} meeting${n === 1 ? '' : 's'}` : 'No meetings yet' };
  },
  async execute(action, params) {
    switch (action) {
      case 'recent_meetings': {
        const count = Math.min(10, Math.max(1, Number(params.count) || 5));
        const list = listMeetings(count).map((m) => ({
          title: m.title,
          date: new Date(m.startedAt).toISOString().slice(0, 16).replace('T', ' '),
          minutes: Math.round(m.duration / 60),
          status: m.status,
          summary: m.summary?.summary || m.error || '',
          decisions: m.summary?.decisions || [],
          actionItems: (m.summary?.actionItems || []).map(reminderTitle),
        }));
        return { ok: true, summary: list.length ? `${list.length} recent meetings` : 'No meetings recorded yet', data: list };
      }
      case 'search_meetings': {
        const q = String(params.query || '').trim();
        const found = searchMeetings(q);
        return { ok: true, summary: found.length ? `${found.length} meeting${found.length === 1 ? '' : 's'} match “${q}”` : `No meeting mentions “${q}”`, data: found };
      }
      case 'start_recording':
        sendMeetingCommand({ action: 'start', title: String(params.title || '').trim() || undefined });
        return { ok: true, summary: 'Recording started (see the red indicator). Tell the others you are recording.' };
      case 'stop_recording':
        sendMeetingCommand({ action: 'stop' });
        return { ok: true, summary: 'Recording stopped; the notes are being written.' };
      default:
        return { ok: false, summary: `Unknown action ${action}` };
    }
  },
};

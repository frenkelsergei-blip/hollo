import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { hostAppName } from '../../hostApp';
import { normalizeNumber, sendToSelf, whatsappSelfStatus } from '../../engine/whatsappSelf';

/** Settings and status for chatting with Hollo in WhatsApp's "Message yourself" chat. */
export const whatsappSelfConnector: HolloConnector = {
  id: 'whatsapp_self',
  name: 'WhatsApp: chat with Hollo',
  category: 'messaging',
  tier: 'official',
  description: 'Start a message in your WhatsApp “Message yourself” chat with the assistant’s name (“Hollo, what’s on tomorrow?”) and it answers there, from this computer. Needs WhatsApp reading on (Messages privacy, Full Disk Access), WhatsApp for Mac open, and Accessibility permission for Hollo so it can press Send.',
  configSchema: [
    { key: 'selfNumber', label: 'Your WhatsApp phone number', type: 'text', placeholder: '+972 50-123-4567 or 050-1234567', required: true },
    { key: 'wakeWords', label: 'Extra wake words (optional)', type: 'text', placeholder: 'e.g. הלו, עוזר (words that trigger Hollo in self-chat)' },
  ],
  actions: [
    { name: 'send_test', permission: 'write', description: 'Send a test message to your own WhatsApp chat' },
  ],
  async healthCheck(config) {
    if (process.platform !== 'darwin') return { status: 'error', detail: 'Works on a Mac only' };
    if (!normalizeNumber(String(config.selfNumber || ''))) return { status: 'disconnected', detail: 'Add your WhatsApp number' };
    if (!getStore().getState().privacy?.whatsappEnabled) return { status: 'configured', detail: 'Turn on WhatsApp in Messages & privacy so Hollo can read your own chat' };
    const s = whatsappSelfStatus();
    if (s.error) return { status: 'error', detail: s.error };
    return { status: s.running ? 'online' : 'configured', detail: s.running ? `Listening to “Message yourself” for “${getStore().getState().assistantName || 'Hollo'}, …”` : 'Starting…' };
  },
  async execute(action) {
    if (action !== 'send_test') return { ok: false, summary: `Unknown action ${action}` };
    try {
      await sendToSelf(`Hi! You can write to me here now: "${getStore().getState().assistantName || 'Hollo'}, …"`);
      return { ok: true, summary: 'Sent. Check your “Message yourself” chat in WhatsApp.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, summary: /not allowed|1002|assistive|accessibility/i.test(msg) ? `macOS blocked the key press: allow ${hostAppName()} in System Settings → Privacy & Security → Accessibility.` : msg.split('\n')[0] };
    }
  },
};

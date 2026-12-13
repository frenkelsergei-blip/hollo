import { HolloConnector } from '../types';
import { relayHealth, sendLineTest, setUpRelay, webhookUrl, lineSecrets, whatsappLineStatus } from '../../engine/whatsappLine';

/**
 * Your own WhatsApp Business number as a private line to Hollo, on a Mac or on Windows.
 * You set up the number, the Meta app and the relay yourself; nothing goes through the Hollo project.
 */
export const whatsappLineConnector: HolloConnector = {
  id: 'whatsapp_line',
  name: 'WhatsApp line',
  category: 'messaging',
  tier: 'official',
  description:
    'Your own WhatsApp Business number becomes a private line to Hollo, on a Mac or on Windows. Write to it, or forward it messages from any group, and Hollo finds the dates, reminders and tasks in them; changes wait for your Yes. It needs a second number for WhatsApp Business, a free Meta developer app and a free relay in your own Cloudflare account. Meta’s terms limit AI assistants on business numbers: you run this on your own number and decide for yourself.',
  configSchema: [
    { key: 'ownerNumber', label: 'Your own WhatsApp number (the only one Hollo answers)', type: 'text', placeholder: '+972 50-123-4567', required: true },
    { key: 'phoneNumberId', label: 'Phone number ID (Meta app → WhatsApp → API Setup)', type: 'text', placeholder: '1234567890', required: true },
    { key: 'accessToken', label: 'Permanent access token (System user token)', type: 'password', placeholder: 'EAAG…', required: true },
    { key: 'appSecret', label: 'Meta app secret (App settings → Basic)', type: 'password', placeholder: 'Used by your relay to check that messages come from Meta', required: true },
    { key: 'relayUrl', label: 'Relay address (filled in by “Set up my relay”)', type: 'url', placeholder: 'https://hollo-whatsapp-relay.<you>.workers.dev' },
  ],
  actions: [
    { name: 'set_up_relay', permission: 'write', description: 'Put the relay in your Cloudflare account', paramsSchema: { apiToken: 'string', accountId: 'string?' } },
    { name: 'send_test', permission: 'send', description: 'Send a test message to your own WhatsApp number' },
  ],
  async healthCheck(config) {
    // Made once, so the Copy buttons (and a relay you deploy yourself) have them from the start
    lineSecrets();
    const missing = !String(config.ownerNumber || '').replace(/\D/g, '') ? 'your own number'
      : !String(config.phoneNumberId || '').trim() ? 'the phone number ID'
        : !String(config.accessToken || '').trim() ? 'the access token'
          : !String(config.appSecret || '').trim() ? 'the app secret'
            : '';
    if (missing) return { status: 'disconnected', detail: `Add ${missing} to connect` };
    if (!String(config.relayUrl || '').trim()) return { status: 'configured', detail: 'Next: set up your relay' };
    const health = await relayHealth();
    if (!health.ok) return { status: 'error', detail: `Relay: ${health.error || 'not answering'}` };
    const s = whatsappLineStatus();
    if (s.error) return { status: 'error', detail: s.error };
    const { verifyToken } = lineSecrets();
    return {
      status: s.running ? 'online' : 'configured',
      detail: s.lastMessageAt
        ? 'Listening on your WhatsApp line'
        : `In Meta → WhatsApp → Configuration, set Callback URL ${webhookUrl()} and Verify token ${verifyToken}, subscribe to “messages”, then write to your number`,
    };
  },
  async execute(action, params) {
    try {
      if (action === 'set_up_relay') {
        const r = await setUpRelay(String(params.apiToken || ''), params.accountId ? String(params.accountId) : undefined);
        return { ok: true, summary: `Relay is up. In Meta → WhatsApp → Configuration set Callback URL ${r.webhook} and Verify token ${r.verifyToken}, then subscribe to “messages”.`, data: r };
      }
      if (action === 'send_test') {
        await sendLineTest();
        return { ok: true, summary: 'Sent. If it didn’t arrive, write to your business number first: Meta only lets it answer within 24 hours of your last message.' };
      }
      return { ok: false, summary: `Unknown action ${action}` };
    } catch (err) {
      return { ok: false, summary: err instanceof Error ? err.message : String(err) };
    }
  },
};

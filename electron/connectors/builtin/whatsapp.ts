import { HolloConnector } from '../types';

export const whatsappConnector: HolloConnector = {
  id: 'whatsapp',
  name: 'WhatsApp Bridge',
  category: 'messaging',
  description: 'Sends messages through the WhatsApp Cloud API or an Evolution/Baileys bridge. Sending only: reading your own WhatsApp chats is set up in Messages & privacy, not here.',
  configSchema: [
    { key: 'mode', label: 'Bridge Mode', type: 'select', options: ['webhook', 'cloud_api'] },
    { key: 'apiUrl', label: 'API / Bridge Endpoint URL', type: 'url', placeholder: 'https://graph.facebook.com/v20.0 or http://localhost:8080/message/sendText' },
    { key: 'apiToken', label: 'Bearer / API Key', type: 'password', placeholder: 'Access token' },
    { key: 'phoneNumberId', label: 'Phone Number ID (Cloud API)', type: 'text', placeholder: 'Optional for webhook mode' },
    { key: 'defaultRecipient', label: 'Default Phone Number', type: 'text', placeholder: '+972501234567' },
  ],
  actions: [
    {
      name: 'send_message', permission: 'send',
      description: 'Send a WhatsApp message',
      paramsSchema: { to: 'string (phone number with country code, or "me")', toName: 'string?', text: 'string' },
    },
  ],
  async healthCheck(config) {
    const apiUrl = String(config.apiUrl || '').trim();
    const token = String(config.apiToken || '').trim();
    if (!apiUrl) {
      return { status: 'disconnected', detail: 'Configure WhatsApp Cloud API or local bridge URL' };
    }
    if (!token) {
      return { status: 'configured', detail: `Bridge configured (${apiUrl})` };
    }
    return { status: 'online', detail: `Connected via ${config.mode === 'cloud_api' ? 'WhatsApp Cloud API' : 'Webhook Bridge'}` };
  },
  async execute(action, params, config) {
    if (action !== 'send_message') {
      return { ok: false, summary: `Unknown WhatsApp action: ${action}` };
    }
    const apiUrl = String(config.apiUrl || '').trim();
    const token = String(config.apiToken || '').trim();
    // Always the number the message was approved for: never a default one in its place
    const to = String(params.to || '').trim();
    const text = String(params.text || '').trim();

    if (!apiUrl || !to || !text) {
      return { ok: false, summary: !apiUrl ? 'Set the WhatsApp API address in Connections first.' : !to ? 'Who should it go to? A phone number is needed.' : 'The message is empty.' };
    }

    try {
      const mode = String(config.mode || 'webhook');
      if (mode === 'cloud_api') {
        const phoneId = String(config.phoneNumberId || '').trim();
        const endpoint = `${apiUrl.replace(/\/$/, '')}/${phoneId}/messages`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { body: text },
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const err = await res.text().catch(() => '');
          return { ok: false, summary: `WhatsApp Cloud API error (${res.status})`, error: err.slice(0, 140) };
        }
        return { ok: true, summary: `WhatsApp message dispatched to ${to}` };
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ to, number: to, text, message: text }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return { ok: false, summary: `WhatsApp bridge returned HTTP ${res.status}` };
      }
      return { ok: true, summary: `WhatsApp message sent via bridge to ${to}` };
    } catch (err) {
      return { ok: false, summary: 'WhatsApp request failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};

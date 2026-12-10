import { HolloConnector } from '../types';
import { pairingCode, telegramChatStatus } from '../../engine/telegramChat';

export const telegramConnector: HolloConnector = {
  id: 'telegram',
  name: 'Telegram Bot',
  category: 'messaging',
  description: 'A Telegram bot that sends you alerts and briefings (and reads messages sent to the bot). It does not read your own Telegram chats: that is your account, in Messages & privacy.',
  configSchema: [
    { key: 'botToken', label: 'Bot Token', type: 'password', placeholder: '123456:ABC-DEF...', required: true },
    { key: 'defaultChatId', label: 'Default Chat ID', type: 'text', placeholder: 'e.g. 987654321' },
    { key: 'chatWithOrion', label: 'Chat with Hollo through this bot (only the chat you pair)', type: 'boolean' },
  ],
  actions: [
    { name: 'send_message', permission: 'send', description: 'Send a Telegram message to a chat', paramsSchema: { chatId: 'string?', text: 'string' } },
    { name: 'get_updates', permission: 'read', description: 'Fetch recent incoming Telegram messages' },
  ],
  async healthCheck(config) {
    const token = String(config.botToken || '').trim();
    if (!token) {
      return { status: 'disconnected', detail: 'Add your BotFather token to connect' };
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, {
        signal: AbortSignal.timeout(4000),
      });
      const data = (await res.json()) as { ok?: boolean; result?: { username?: string }; description?: string };
      if (!data.ok) {
        return { status: 'error', detail: data.description || 'Invalid bot token' };
      }
      const bot = `@${data.result?.username || 'bot'}`;
      if (config.chatWithOrion === true) {
        const chat = telegramChatStatus();
        if (chat.error && !chat.running) return { status: 'error', detail: `Chat with Hollo stopped: ${chat.error}` };
        return {
          status: 'online',
          detail: chat.paired
            ? `Connected as ${bot} · chatting with Hollo in your paired chat`
            : `Connected as ${bot} · to pair, send ${bot} the message: /pair ${pairingCode()}`,
        };
      }
      return { status: 'online', detail: `Connected as ${bot}` };
    } catch (err) {
      return { status: 'error', detail: err instanceof Error ? err.message : 'Network error' };
    }
  },
  async execute(action, params, config) {
    const token = String(config.botToken || '').trim();
    if (!token) {
      return { ok: false, summary: 'Telegram bot token is not configured', error: 'Missing botToken' };
    }
    try {
      if (action === 'send_message') {
        const chatId = String(params.chatId || config.defaultChatId || '').trim();
        const text = String(params.text || '').trim();
        if (!chatId || !text) {
          return { ok: false, summary: 'Both chatId and text are required', error: 'Invalid params' };
        }
        const sendOnce = async (useMarkdown: boolean) => {
          const payload: Record<string, unknown> = { chat_id: chatId, text };
          if (useMarkdown) payload.parse_mode = 'Markdown';
          const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000),
          });
          return (await res.json()) as { ok?: boolean; description?: string; result?: unknown };
        };
        let data = await sendOnce(true);
        // Telegram rejects Markdown on unescaped underscores/brackets/URLs — retry cleanly as plain text
        if (!data.ok && /parse entities|can't parse/i.test(data.description || '')) {
          data = await sendOnce(false);
        }
        if (!data.ok) {
          return { ok: false, summary: `Telegram error: ${data.description || 'Failed'}`, error: data.description };
        }
        return { ok: true, summary: `Telegram message sent to ${chatId}`, data: data.result };
      }
      if (action === 'get_updates' && config.chatWithOrion === true) {
        return { ok: true, summary: 'Messages to the bot go straight to Hollo’s Telegram chat (Chat with Hollo is on).', data: [] };
      }
      if (action === 'get_updates') {
        const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=10`, {
          signal: AbortSignal.timeout(6000),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          result?: Array<{ message?: { from?: { first_name?: string }; text?: string; date?: number } }>;
        };
        const messages = (data.result || [])
          .filter((u) => u.message?.text)
          .map((u) => ({
            from: u.message?.from?.first_name || 'Unknown',
            text: u.message?.text || '',
            date: u.message?.date ? u.message.date * 1000 : Date.now(),
          }));
        return { ok: true, summary: `Fetched ${messages.length} recent Telegram messages`, data: messages };
      }
      return { ok: false, summary: `Unknown Telegram action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Telegram request failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};

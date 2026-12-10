import nodemailer from 'nodemailer';
import { HolloConnector } from '../types';

let lastVerify: { key: string; ok: boolean; detail: string; at: number } | null = null;

export const emailConnector: HolloConnector = {
  id: 'email',
  name: 'Send email (SMTP)',
  category: 'messaging',
  description: 'Send-only email via SMTP (Gmail App Password, Fastmail, iCloud, or custom SMTP). For reading your inbox use Apple Mail, Google, or Microsoft 365.',
  configSchema: [
    { key: 'smtpHost', label: 'SMTP Host', type: 'text', placeholder: 'smtp.gmail.com', required: true },
    { key: 'smtpPort', label: 'SMTP Port', type: 'number', placeholder: '587' },
    { key: 'smtpUser', label: 'Username / Email', type: 'text', placeholder: 'you@gmail.com', required: true },
    { key: 'smtpPass', label: 'Password / App Password', type: 'password', placeholder: 'App password', required: true },
    { key: 'fromAddress', label: 'From Address', type: 'text', placeholder: 'Hollo <you@gmail.com>' },
  ],
  actions: [
    {
      name: 'send_email', permission: 'send',
      description: 'Send an email message',
      paramsSchema: { to: 'string', subject: 'string', text: 'string' },
    },
    { name: 'verify_smtp', permission: 'read', description: 'Verify SMTP server authentication' },
  ],
  async healthCheck(config) {
    const host = String(config.smtpHost || '').trim();
    const port = Number(config.smtpPort || 587);
    const user = String(config.smtpUser || '').trim();
    const pass = String(config.smtpPass || '').trim();
    if (!host || !user || !pass) {
      return { status: 'disconnected', detail: 'Configure SMTP host, user, and app password' };
    }
    const key = `${host}:${port}:${user}:${pass.length}`;
    if (lastVerify && lastVerify.key === key && Date.now() - lastVerify.at < 5 * 60_000) {
      return { status: lastVerify.ok ? 'online' : 'error', detail: lastVerify.detail };
    }
    try {
      const transporter = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass }, connectionTimeout: 4500, greetingTimeout: 4500 });
      await transporter.verify();
      lastVerify = { key, ok: true, detail: `SMTP verified (${user} @ ${host})`, at: Date.now() };
      return { status: 'online', detail: lastVerify.detail };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP verification failed';
      lastVerify = { key, ok: false, detail: msg, at: Date.now() };
      return { status: 'error', detail: msg };
    }
  },
  async execute(action, params, config) {
    const host = String(config.smtpHost || '').trim();
    const port = Number(config.smtpPort || 587);
    const user = String(config.smtpUser || '').trim();
    const pass = String(config.smtpPass || '').trim();

    if (!host || !user || !pass) {
      return { ok: false, summary: 'Email SMTP credentials are incomplete', error: 'Missing SMTP config' };
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    try {
      if (action === 'verify_smtp') {
        await transporter.verify();
        return { ok: true, summary: `SMTP connection verified for ${user}` };
      }
      if (action === 'send_email') {
        const to = String(params.to || '').trim();
        const subject = String(params.subject || 'Message from Hollo').trim();
        const text = String(params.text || '').trim();
        if (!to || !text) {
          return { ok: false, summary: 'Recipient (to) and body (text) are required' };
        }
        const info = await transporter.sendMail({
          from: String(config.fromAddress || user),
          to,
          subject,
          text,
        });
        return { ok: true, summary: `Email sent to ${to} (${info.messageId})`, data: { messageId: info.messageId } };
      }
      return { ok: false, summary: `Unknown email action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Email operation failed', error: err instanceof Error ? err.message : String(err) };
    }
  },
};

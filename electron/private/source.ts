/**
 * A private message source on this computer (WhatsApp, Telegram). Everything a source returns is private:
 * only local models may read it.
 */
import { PrivateChatInfo } from '../types';

export interface SourceMessage {
  /** Message id within the chat (Telegram), used for links */
  id?: number;
  at: number;
  fromMe: boolean;
  sender: string;
  text: string;
  /** Telegram: a link that opens this post */
  link?: string;
}

export interface SourceAccess {
  status: 'ok' | 'off' | 'needs_access' | 'needs_login' | 'not_installed' | 'error';
  detail: string;
  account?: string;
}

export interface MessageSource {
  id: 'whatsapp' | 'telegram';
  label: string;
  access(): Promise<SourceAccess>;
  readChats(): Promise<PrivateChatInfo[]>;
  /**
   * Oldest first. Normally the last `limit` messages after `sinceMs`; with `fromSince`, the first
   * `limit` after it, so a scan that continues from a cursor never skips any.
   */
  readMessages(chatId: string, opts?: ReadOpts): Promise<SourceMessage[]>;
}

export interface ReadOpts {
  sinceMs?: number;
  limit?: number;
  fromSince?: boolean;
}

export function sourceOf(chatId: string): 'whatsapp' | 'telegram' {
  return chatId.startsWith('tg:') ? 'telegram' : 'whatsapp';
}

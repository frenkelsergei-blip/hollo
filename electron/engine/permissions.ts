/**
 * What an action may do, and when it needs your OK. Pure (no store, no registry), so the rules can
 * be tested on their own; actionExecutor.ts looks up each connector's declared levels and calls in.
 *
 *  read         looks something up                           never asks
 *  write        changes something on this computer or in your apps  asks only when the request may not be
 *                                                              yours: it came from the phone, or the
 *                                                              model read web / MCP content first
 *  send         speaks for you to other people               always asks
 *  destructive  can't be taken back or has real-world effect  always asks
 */
export type ActionPermission = 'read' | 'write' | 'send' | 'destructive';

/** Where the request came from and what the model had read when it asked for the action. */
export interface ActionContext {
  /** 'phone': chat sent from the paired phone */
  origin?: 'mac' | 'phone';
  /** The model had read web pages, feeds or MCP output (text someone else wrote) before asking */
  untrustedContent?: boolean;
}

/** Names that only look things up. Anything else counts as a write unless declared otherwise. */
const READ_NAME = /^(get|list|search|find|fetch|read|query|lookup|show|describe|upcoming|now_playing|telemetry|home_summary|clipboard_read|verify)(_|-|$)/i;

export function defaultPermission(action: string): ActionPermission {
  return READ_NAME.test(action) ? 'read' : 'write';
}

/** Built-in skills that are not registry connectors (your own setup, which chats Hollo reads). */
const SKILL_PERMISSIONS: Record<string, ActionPermission> = {
  // Following a chat means Hollo starts reading someone else's messages: always your call
  'messages.follow_chat': 'send',
};

/**
 * The level of one action. Third-party code (custom webhooks, local plugins) can't be vouched for,
 * so all of it asks; an MCP tool is a read only when its name says so.
 */
export function resolvePermission(connector: string, action: string, declared?: ActionPermission): ActionPermission {
  if (connector.startsWith('custom-') || connector.startsWith('local-')) return 'destructive';
  if (connector.startsWith('mcp:')) return READ_NAME.test(action) ? 'read' : 'destructive';
  return declared ?? SKILL_PERMISSIONS[`${connector}.${action}`] ?? defaultPermission(action);
}

export function permissionNeedsConfirmation(permission: ActionPermission, ctx: ActionContext = {}): boolean {
  if (permission === 'send' || permission === 'destructive') return true;
  if (permission === 'read') return false;
  return ctx.origin === 'phone' || Boolean(ctx.untrustedContent);
}

/** Results whose text someone else wrote: after reading them, writes need your OK. */
export function isUntrustedSource(connectorId: string): boolean {
  return connectorId === 'web_search' || connectorId === 'feeds' || connectorId.startsWith('mcp:');
}

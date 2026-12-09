/**
 * The card behind a source tile on Connections (Mail, Calendar, Contacts, Notes & reminders, Files,
 * WhatsApp, Telegram): how Hollo reaches it, and what Hollo may do with it. The rows are the same
 * switches as Settings → Permissions (one list, electron/engine/capabilities.ts), so what you set here
 * holds in chat, routines, helpers and the phone too. Turning a source off stops every way in.
 */
import React from 'react';
import { Check, Play, Power } from 'lucide-react';
import { Button, Switch } from '../ui';
import type { HolloAppState } from '../../types/hollo';
import {
  PERMISSION_BY_ID,
  permissionMode,
  sourceOn,
  type CapabilitySettings,
  type PermissionMode,
  type SourceDef,
} from '../../../electron/engine/capabilities';
import { methodReady, methodsHere, methodsInUse, sourceStatus, type SourceContext } from '../../utils/sources';
import { Segmented } from '../settings/SettingsKit';

const MODE_LABEL: Record<PermissionMode, string> = { allow: 'Allow', ask: 'Ask me', never: 'Never' };
const MODES: PermissionMode[] = ['allow', 'ask', 'never'];

/** One "What Hollo may do" row: the same switch as in Settings → Permissions */
export const PermissionRow: React.FC<{ id: string; caps: CapabilitySettings; save: (patch: CapabilitySettings) => void; readOnly?: boolean }> = ({ id, caps, save, readOnly }) => {
  const def = PERMISSION_BY_ID.get(id);
  if (!def) return null;
  const mode = permissionMode(caps, id);
  return (
    <div className={`cx-perm cx-perm--${mode}`}>
      <span className="cx-perm__copy">
        <strong>{def.label}</strong>
        <small>{def.detail}</small>
      </span>
      {readOnly ? (
        <span className="cx-perm__fixed">{MODE_LABEL[mode]}</span>
      ) : (
        <Segmented label={def.label} value={mode} options={MODES.map((m) => ({ id: m, label: MODE_LABEL[m] }))} onChange={(v) => save({ permissions: { [id]: v } })} />
      )}
    </div>
  );
};

/** A row that is always the same and can't be changed: said plainly so nobody wonders */
const FixedRow: React.FC<{ label: string; detail: string; value: string }> = ({ label, detail, value }) => (
  <div className="cx-perm cx-perm--never">
    <span className="cx-perm__copy">
      <strong>{label}</strong>
      <small>{detail}</small>
    </span>
    <span className="cx-perm__fixed">{value}</span>
  </div>
);

/** What "Try it" runs through each way in */
const TRY: Record<string, Record<string, { connector: string; action: string; label: string }>> = {
  mail: {
    apple_mail: { connector: 'mac_system', action: 'read_mail', label: 'newest mail' },
    outlook_app: { connector: 'mac_system', action: 'read_mail', label: 'newest mail' },
    google: { connector: 'google_workspace', action: 'search_gmail', label: 'newest Gmail' },
    m365: { connector: 'microsoft365', action: 'read_mail', label: 'newest mail' },
  },
  calendar: {
    apple_calendar: { connector: 'mac_system', action: 'calendar_events', label: 'today’s events' },
    outlook_app: { connector: 'mac_system', action: 'calendar_events', label: 'today’s events' },
    google: { connector: 'google_workspace', action: 'upcoming_events', label: 'upcoming events' },
    m365: { connector: 'microsoft365', action: 'calendar_events', label: 'today’s events' },
  },
  notes: {
    apple_notes: { connector: 'mac_system', action: 'list_reminders', label: 'your to-dos' },
    outlook_app: { connector: 'mac_system', action: 'list_reminders', label: 'your to-dos' },
    m365: { connector: 'microsoft365', action: 'list_tasks', label: 'your to-dos' },
  },
};

export interface SourcePanelProps {
  source: SourceDef;
  state: HolloAppState;
  ctx: SourceContext;
  caps: CapabilitySettings;
  save: (patch: CapabilitySettings) => void;
  assistant: string;
  readOnly?: boolean;
  note?: React.ReactNode;
  /** Open the connection a way in needs (Google, Microsoft 365) */
  onSetUp: (connectorId: string) => void;
  onTry: (connector: string, action: string) => void;
}

export const SourcePanel: React.FC<SourcePanelProps> = ({ source, state, ctx, caps, save, assistant, readOnly, note, onSetUp, onTry }) => {
  const on = sourceOn(caps, source.id);
  const status = sourceStatus(source, caps, ctx);
  const methods = methodsHere(source, ctx.platform);
  const inUse = methodsInUse(source, caps, ctx);
  const chosen = caps.sources?.[source.id]?.method;
  const readyCount = methods.filter((m) => methodReady(m, ctx)).length;
  const tryIt = inUse.map((m) => TRY[source.id]?.[m.id]).find(Boolean);
  const name = source.label.toLowerCase();
  const isMail = source.id === 'mail';
  const mailInbox = state.privacy?.mailInbox === true;

  return (
    <div className="cx-dialog-stack">
      <p className="cx-lead" dir="auto">
        {status === 'off'
          ? `${source.label} is turned off: ${assistant} doesn’t read it in any way, in chat, briefs or anything that runs on its own.`
          : `${source.detail} ${assistant} reads your ${name} only in the ways you allow below.`}
      </p>

      <section className="cx-src">
        <span className="studio-label">How {assistant} reaches your {name}</span>
        <div className="cx-methods" role="radiogroup" aria-label={`How ${assistant} reaches your ${name}`}>
          {methods.map((m) => {
            const ready = methodReady(m, ctx);
            const used = on && inUse.some((u) => u.id === m.id);
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={used}
                className="cx-method"
                data-used={used || undefined}
                data-ready={ready || undefined}
                disabled={readOnly || !on}
                onClick={() => (ready ? save({ sources: { [source.id]: { method: m.id } } }) : onSetUp(m.connector))}
              >
                <i className="cx-method__dot" aria-hidden="true">{used && <Check size={12} strokeWidth={2.6} />}</i>
                <span className="cx-method__copy">
                  <strong>{m.label}</strong>
                  <small>{m.detail}</small>
                </span>
                {!ready && <span className="cx-tile__add">Set up</span>}
              </button>
            );
          })}
        </div>
        {on && readyCount > 1 && (
          <p className="cx-hint">
            {chosen ? (
              <>
                Only the way you picked is used.{' '}
                {!readOnly && (
                  <button type="button" className="cx-link" onClick={() => save({ sources: { [source.id]: { method: '' } } })}>
                    Use every way that’s set up
                  </button>
                )}
              </>
            ) : (
              'Every way that’s set up is used. Pick one to use only that.'
            )}
          </p>
        )}
      </section>

      {on && (
        <section className="cx-src">
          <span className="studio-label">What {assistant} may do · same as Settings → Permissions</span>
          <div className="cx-perms">
            {source.permissions.map((id) => (
              <React.Fragment key={id}>
                <PermissionRow id={id} caps={caps} save={save} readOnly={readOnly} />
                {isMail && id === 'mail.read' && (
                  <div className="cx-perm" data-off={!mailInbox || undefined}>
                    <span className="cx-perm__copy">
                      <strong>Check new mail and tell me what matters</strong>
                      <small>Every 15 minutes, local AI only. Keeps the sender, subject and why; never the mail itself.</small>
                    </span>
                    {readOnly ? (
                      <span className="cx-perm__fixed">{mailInbox ? 'On' : 'Off'}</span>
                    ) : (
                      <Switch checked={mailInbox} onChange={(v) => void window.hollo?.updatePrivacy({ mailInbox: v })} />
                    )}
                  </div>
                )}
              </React.Fragment>
            ))}
            {isMail && <FixedRow label="Delete or move mail" detail={`${assistant} has no way to do this.`} value="Never" />}
            {source.id === 'contacts' && <FixedRow label="Change or delete contacts" detail={`${assistant} has no way to do this.`} value="Never" />}
          </div>
        </section>
      )}

      {note}

      {!readOnly && (
        <div className="cx-actions">
          {tryIt && status === 'on' && (
            <Button variant="primary" icon={<Play className="w-4 h-4" strokeWidth={1.8} />} onClick={() => onTry(tryIt.connector, tryIt.action)}>
              Try it: {tryIt.label}
            </Button>
          )}
          <Button
            variant={on ? 'ghost' : 'primary'}
            icon={<Power className="w-4 h-4" strokeWidth={1.7} />}
            onClick={() => save({ sources: { [source.id]: { on: !on } } })}
          >
            {on ? `Turn off ${source.label}` : `Turn on ${source.label}`}
          </Button>
        </div>
      )}
      {isMail && on && <p className="cx-hint">Turning Mail off stops every way in, the morning and evening briefs and the smart inbox included.</p>}
    </div>
  );
};

/** WhatsApp and Telegram: your own chats, read on this computer. Their switch is the one in Messages & privacy. */
export const MessagesPanel: React.FC<{
  app: 'whatsapp' | 'telegram';
  state: HolloAppState;
  caps: CapabilitySettings;
  save: (patch: CapabilitySettings) => void;
  assistant: string;
  readOnly?: boolean;
  onOpenPrivacy?: () => void;
}> = ({ app, state, caps, save, assistant, readOnly, onOpenPrivacy }) => {
  const p = state.privacy;
  const on = app === 'whatsapp' ? Boolean(p?.whatsappEnabled) : Boolean(p?.telegramEnabled);
  const label = app === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  const picked = (p?.watchedGroups?.length || 0) + (p?.importantChats?.length || 0) + (p?.pickChannels?.length || 0);
  const off = p?.offChats?.length || 0;
  return (
    <div className="cx-dialog-stack">
      <p className="cx-lead" dir="auto">
        {app === 'whatsapp'
          ? `Your WhatsApp chats, read on this computer from WhatsApp for ${state.hostPlatform === 'win32' ? 'Windows' : 'Mac'}. Only local AI sees them, and nothing is sent anywhere.`
          : 'Your own Telegram account, signed in on this computer and read-only. Only local AI sees your chats.'}
      </p>
      <section className="cx-src">
        <div className="cx-perm" data-off={!on || undefined}>
          <span className="cx-perm__copy">
            <strong>Read {label} on this computer</strong>
            <small>
              {on
                ? `${picked ? `${picked} chats picked for reminders and scans` : 'No chats picked yet'}${off ? ` · ${off} never read` : ''}.`
                : app === 'telegram'
                  ? 'Sign in to your account in Messages & privacy to turn it on.'
                  : 'Needs Full Disk Access for Hollo on a Mac.'}
            </small>
          </span>
          {readOnly ? (
            <span className="cx-perm__fixed">{on ? 'On' : 'Off'}</span>
          ) : app === 'telegram' && !on ? (
            <Button size="sm" variant="primary" onClick={onOpenPrivacy}>
              Sign in
            </Button>
          ) : (
            <Switch checked={on} onChange={(v) => void window.hollo?.updatePrivacy(app === 'whatsapp' ? { whatsappEnabled: v } : { telegramEnabled: v })} />
          )}
        </div>
      </section>
      {on && (
        <section className="cx-src">
          <span className="studio-label">What {assistant} may do · same as Settings → Permissions</span>
          <div className="cx-perms">
            <PermissionRow id="messages.read" caps={caps} save={save} readOnly={readOnly} />
            <PermissionRow id="messages.send" caps={caps} save={save} readOnly={readOnly} />
            <FixedRow label="Delete chats or messages" detail={`${assistant} has no way to do this.`} value="Never" />
          </div>
        </section>
      )}
      {onOpenPrivacy && (
        <div className="cx-actions">
          <Button variant="ghost" onClick={onOpenPrivacy}>
            Choose which chats
          </Button>
        </div>
      )}
    </div>
  );
};

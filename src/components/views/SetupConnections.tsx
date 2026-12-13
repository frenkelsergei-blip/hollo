import React, { useEffect, useState } from 'react';
import { Briefcase, Calendar, Clapperboard, Disc3, Home, ListMusic, Mail, Music, Music4, Rss, Tv } from 'lucide-react';
import { ConnectorSummary } from '../../types/hollo';
import { CONNECTION_GROUPS } from '../../utils/connectionGroups';

const IC = { size: 16, strokeWidth: 1.7 } as const;
const ICONS: Record<string, React.ReactNode> = {
  music: <Music {...IC} />,
  youtube_music: <ListMusic {...IC} />,
  spotify: <Disc3 {...IC} />,
  apple_music: <Music4 {...IC} />,
  netflix: <Tv {...IC} />,
  streaming_guide: <Clapperboard {...IC} />,
  google_workspace: <Calendar {...IC} />,
  microsoft365: <Briefcase {...IC} />,
  email: <Mail {...IC} />,
  feeds: <Rss {...IC} />,
  home_assistant: <Home {...IC} />,
};
/** Short names for the chips */
const LABEL: Record<string, string> = {
  google_workspace: 'Google Calendar & Gmail',
  feeds: 'YouTube, X & podcasts',
  streaming_guide: 'What’s new to watch',
  music: 'Play music here',
};
/** Signs in right here, in a window; the rest are finished in Connections (a key or an address to paste) */
const SIGN_IN_HERE = new Set(['youtube_music', 'netflix']);
/** Messages have the step before; the player is on already */
const SKIP = new Set(['whatsapp', 'whatsapp_self', 'whatsapp_line', 'telegram', 'music']);

/**
 * Setup's "What do you use?": tap the services you use, sign in now to the ones that sign in with a
 * window, and leave the ones that need a key for Connections. Every tap turns the connection on or
 * off for real; nothing here is required.
 */
export const SetupConnections: React.FC<{ onPicked?: (count: number) => void }> = ({ onPicked }) => {
  const bridge = window.hollo;
  const [list, setList] = useState<ConnectorSummary[]>([]);
  const [busy, setBusy] = useState('');

  const load = () => void bridge?.listConnectors().then((l) => setList(l || []));
  useEffect(load, []);
  const picked = list.filter((c) => c.enabled && !SKIP.has(c.id) && CONNECTION_GROUPS.some((g) => g.ids.includes(c.id)));
  useEffect(() => onPicked?.(picked.length), [picked.length]);

  const toggle = async (c: ConnectorSummary) => {
    setList((prev) => prev.map((x) => (x.id === c.id ? { ...x, enabled: !c.enabled } : x)));
    await bridge?.updateConnector(c.id, !c.enabled, c.config || {});
    load();
  };
  const signIn = async (c: ConnectorSummary) => {
    setBusy(c.id);
    try {
      await bridge?.executeConnector(c.id, 'sign_in', {});
    } finally {
      setBusy('');
      load();
    }
  };

  const groups = CONNECTION_GROUPS.filter((g) => g.key !== 'messages')
    .map((g) => ({ ...g, items: g.ids.filter((id) => !SKIP.has(id)).map((id) => list.find((c) => c.id === id)).filter(Boolean) as ConnectorSummary[] }))
    .filter((g) => g.items.length);
  const later = picked.filter((c) => !SIGN_IN_HERE.has(c.id) && c.status !== 'online');

  return (
    <div className="ob-connect">
      {groups.map((g) => (
        <div key={g.key} className="ob-connect__group">
          <span className="ob-connect__label">{g.title}</span>
          <div className="ob-connect__chips">
            {g.items.map((c) => (
              <button key={c.id} type="button" className="ob-chip" aria-pressed={c.enabled} onClick={() => void toggle(c)}>
                {ICONS[c.id]}
                <span>{LABEL[c.id] || c.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      {picked.some((c) => SIGN_IN_HERE.has(c.id)) && (
        <div className="ob-connect__next">
          {picked
            .filter((c) => SIGN_IN_HERE.has(c.id))
            .map((c) => (
              <div key={c.id} className="ob-connect__row">
                <span>{c.status === 'online' ? `${c.name} is signed in.` : `Sign in to ${c.name} once, in a window.`}</span>
                <button type="button" className="ob-btn ob-btn--soft ob-btn--sm" disabled={busy === c.id} onClick={() => void signIn(c)}>
                  {busy === c.id ? 'Waiting…' : c.status === 'online' ? 'Sign in again' : 'Sign in'}
                </button>
              </div>
            ))}
        </div>
      )}
      {later.length > 0 && (
        <p className="ob-connect__note">
          {later.map((c) => c.name).join(', ')} {later.length === 1 ? 'needs' : 'need'} one more step, like a key to paste: finish {later.length === 1 ? 'it' : 'them'} in Connections after setup.
        </p>
      )}
    </div>
  );
};

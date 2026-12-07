import React, { useEffect, useState } from 'react';
import { onMacHost } from '../../utils/platform';
import QRCode from 'qrcode';
import { Check, Copy, Globe, Mic, Power, RefreshCw, ShieldCheck, Smartphone, Wifi, Share, KeyRound } from 'lucide-react';
import { HolloAppState, RemoteAccessStatus } from '../../types/hollo';
import { Button } from '../ui';
import { Chip, IC, ICs, Note, Panel, Row, Rows, Toggle } from './SettingsKit';

const KIND_ICON = { lan: Wifi, tailscale: Globe, tailscale_https: Mic } as const;

/** QR modules in the page's ink colour so the code reads on the warm stage in day and night. */
function qrInk(): string {
  if (typeof document === 'undefined') return '#27221e';
  const css = getComputedStyle(document.documentElement);
  return (css.getPropertyValue('--ink') || css.getPropertyValue('--text-primary') || '#e8ecf4').trim() || '#e8ecf4';
}

/** True when two addresses point at the same scheme + host + port (trailing slashes and paths ignored). */
function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/** Use Hollo from the phone: a private web app served by this computer, paired with a PIN. */
export const PhoneSettings: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string>('');
  const [copied, setCopied] = useState('');
  const [httpsMsg, setHttpsMsg] = useState('');
  const [httpsLink, setHttpsLink] = useState('');
  const remote = state.remote;
  // Opened on the paired phone (the Mac serves this page to it): it may not see the PIN
  const onPhone = Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const here = typeof location !== 'undefined' && /^https?:/.test(location.origin) ? location.origin : '';

  const accept = (s?: RemoteAccessStatus | null) => setStatus(s && Array.isArray(s.urls) ? s : null);
  const refresh = async () => accept(await window.hollo?.remoteStatus?.());
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15000);
    return () => clearInterval(t);
  }, []);

  const best = status?.urls.find((u) => u.kind === 'tailscale_https') || status?.urls.find((u) => u.kind === 'tailscale') || status?.urls[0];
  const mode = state.appearance?.mode;
  useEffect(() => {
    if (!best || !status?.running) return setQr('');
    QRCode.toDataURL(`${best.url}/pair`, { margin: 1, width: 360, color: { dark: qrInk(), light: '#00000000' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [best?.url, status?.running, state.theme, mode]);

  const update = async (patch: Partial<HolloAppState['remote']>) => {
    setBusy(true);
    try {
      accept(await window.hollo?.updateRemote(patch));
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(''), 1500);
  };

  const enabled = Boolean(remote?.enabled);
  const serving = enabled && Boolean(status?.running);
  const hasHttps = Boolean(status?.urls.some((u) => u.kind === 'tailscale_https'));
  const paired = status?.pairedDevices || 0;
  const ts = status?.tailscale;

  return (
    <div className="s2-stack">
      <Panel
        title="Hollo on your phone"
        aside={
          status?.error ? (
            <Chip tone="sand" dot>Needs attention</Chip>
          ) : serving ? (
            <Chip tone="sage" dot>Ready to pair</Chip>
          ) : (
            <Chip>Off</Chip>
          )
        }
        description="Your computer serves Hollo as a private app. Open it on the phone, pair once with a PIN, and add it to the Home Screen."
      >
        <Rows>
          <Row icon={<Smartphone {...IC} />} tone={enabled ? 'sage' : 'plain'} title="Allow my phone to connect" hint="Only devices that know the PIN can pair. Keys and passwords are never sent to the phone.">
            <Toggle checked={enabled} disabled={busy} onChange={(v) => void update({ enabled: v })} label="Allow my phone to connect" />
          </Row>
          <Row icon={<Power {...IC} />} title="Start Hollo when this computer starts" hint="Keeps Hollo reachable all the time — for a computer that is always on.">
            <Toggle checked={Boolean(remote?.openAtLogin)} disabled={busy} onChange={(v) => void update({ openAtLogin: v })} label="Start Hollo when this computer starts" />
          </Row>
        </Rows>
        {status?.error && (
          <Note tone="sand">
            Could not start on port {status.port}: {status.error}
          </Note>
        )}
      </Panel>

      {enabled && status && (
        <Panel title="Pair a phone" aside={paired > 0 ? <Chip tone="sage" dot>{paired === 1 ? '1 phone paired' : `${paired} phones paired`}</Chip> : <Chip>No phone yet</Chip>}>
          <div className="s2-pair">
            <div className={`s2-qr ${qr ? '' : 's2-qr--empty'}`}>
              {qr ? <img src={qr} alt="Pairing QR code" /> : <Smartphone strokeWidth={1.4} className="w-8 h-8" />}
            </div>
            <div className="min-w-0">
              <p className="s2-desc" style={{ marginTop: 0 }}>
                Scan the code with the phone’s camera, or open one of the addresses below, then enter the PIN.
              </p>
              <div className="s2-eyebrow" style={{ marginTop: 14 }}>
                PIN
              </div>
              {onPhone ? (
                // The Mac never sends the PIN to a paired phone (it's masked like a key), so say so instead of showing dots
                <div className="s2-small s2-muted" style={{ marginTop: 4 }}>
                  For safety the PIN is shown only on the computer (Settings → Phone pairing). This phone is already paired, so it doesn’t need it again.
                </div>
              ) : (
                <>
                  <div className="s2-pin">
                    <b>{status.pin || '······'}</b>
                    <Button size="sm" variant="ghost" icon={<RefreshCw {...ICs} />} disabled={busy} onClick={async () => accept(await window.hollo?.rotateRemotePin())}>
                      New PIN
                    </Button>
                  </div>
                  <div className="s2-small s2-muted">A new PIN signs out every paired phone.</div>
                </>
              )}

              {onPhone && here && (
                <div className="s2-small" style={{ marginTop: 12 }}>
                  This phone is connected through{' '}
                  <span dir="ltr" className="font-mono">
                    {here}
                  </span>
                </div>
              )}
              <Rows className="mt-3">
                {status.urls.length === 0 && (
                  <Row icon={<Wifi {...IC} />} tone="sand" title="No network address found" hint="Is the computer connected to Wi-Fi?" />
                )}
                {status.urls.map((u) => {
                  const Icon = KIND_ICON[u.kind];
                  const thisOne = onPhone && sameOrigin(u.url, here);
                  return (
                    <Row
                      key={u.url}
                      icon={<Icon {...IC} />}
                      tone={u.kind === 'tailscale_https' ? 'sage' : 'plain'}
                      title={u.label}
                      hint={
                        <span dir="ltr" className="font-mono">
                          {u.url}
                        </span>
                      }
                    >
                      {thisOne && <Chip tone="sage" dot>This phone</Chip>}
                      {copied === u.url && <Chip tone="sage">Copied</Chip>}
                      <button type="button" className="s2-icon-btn" onClick={() => copy(u.url)} title="Copy address" aria-label={`Copy ${u.label} address`}>
                        {copied === u.url ? <Check strokeWidth={1.7} /> : <Copy strokeWidth={1.7} />}
                      </button>
                    </Row>
                  );
                })}
              </Rows>
            </div>
          </div>
        </Panel>
      )}

      {enabled && status && (
        <Panel
          title="Tailscale"
          aside={
            <Chip tone={ts === 'running' ? 'sage' : ts === 'stopped' ? 'sand' : 'plain'} dot>
              {ts === 'running' ? 'Connected' : ts === 'stopped' ? 'Stopped' : 'Not installed'}
            </Chip>
          }
          description="Your phone reaches this computer over your private Tailscale network (port 4321). Nothing is opened to the internet."
        >
          <Rows>
            {ts !== 'running' && (
              <Row
                icon={<ShieldCheck {...IC} />}
                tone="sand"
                title="Sign in to Tailscale"
                hint={
                  ts === 'stopped'
                    ? 'Turn Tailscale on in the menu bar. Install the Tailscale app on the phone and sign in with the same account.'
                    : 'Open Tailscale on this computer and sign in. Install the Tailscale app on the phone and sign in with the same account.'
                }
              />
            )}
            <Row
              icon={<Mic {...IC} />}
              tone={hasHttps ? 'sage' : 'plain'}
              title="Voice on the phone"
              hint={
                <>
                  Browsers only allow the microphone on a secure (HTTPS) address.
                  {hasHttps && ' Use the “Tailscale + voice” address.'}
                  {httpsMsg && <span className="block mt-1">{httpsMsg}</span>}
                  {httpsLink && (
                    <a href={httpsLink} target="_blank" rel="noreferrer" className="studio-link mt-1">
                      Open Tailscale settings
                    </a>
                  )}
                </>
              }
            >
              {hasHttps ? (
                <Chip tone="sage" dot>On</Chip>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || ts !== 'running'}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const r = await window.hollo?.remoteEnableHttps();
                      if (r) {
                        accept(r.status);
                        setHttpsMsg(r.detail);
                        setHttpsLink(r.link || '');
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Turn on voice
                </Button>
              )}
            </Row>
            <Row icon={<Share {...IC} />} title="Add to the Home Screen" hint="On the iPhone, open the address in Safari → Share → Add to Home Screen. Hollo opens full-screen like an app." />
            <Row icon={<KeyRound {...IC} />} title="Pair with the PIN" hint="The first time, the phone asks for the PIN shown above. It stays signed in after that." />
          </Rows>
          <div className="s2-foot">
            <Power {...ICs} />
            The phone talks to this computer, so the computer needs to stay awake. {onMacHost(state) ? 'On a Mac mini, set System Settings → Energy → “Prevent automatic sleeping”.' : 'On Windows, set Settings → System → Power → Sleep to Never when plugged in.'}
          </div>
        </Panel>
      )}
    </div>
  );
};

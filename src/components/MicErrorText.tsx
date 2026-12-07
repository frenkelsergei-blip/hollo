import React from 'react';

/** Voice-input error, with a one-click fix when macOS is blocking the microphone. */
/**
 * The phone's browser allows the microphone only on HTTPS. One tap turns on Hollo's secure
 * address (tailscale serve on the computer — private to your Tailscale network) and opens it.
 */
const EnableVoiceForPhone: React.FC = () => {
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [link, setLink] = React.useState('');
  const go = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await window.hollo?.remoteEnableHttps();
      const https = r?.status?.urls?.find((u) => u.kind === 'tailscale_https')?.url;
      if (r?.ok && https) {
        setUrl(https);
        setMsg('Voice is on. Open the secure address and pair once more with the same PIN.');
      } else {
        setMsg(r?.detail || 'Could not turn it on.');
        setLink(r?.link || '');
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex flex-col items-center gap-2">
      <span>The phone’s browser only allows the microphone on a secure (HTTPS) address.</span>
      {url ? (
        <a href={`${url}/pair`} className="px-3 py-1.5 rounded-full font-semibold no-underline" style={{ background: 'var(--accent-primary)', color: 'var(--accent-on, #06110e)' }}>
          Open the voice address
        </a>
      ) : (
        <button type="button" disabled={busy} onClick={() => void go()} className="px-3 py-1.5 rounded-full font-semibold cursor-pointer disabled:opacity-60" style={{ background: 'var(--accent-primary)', color: 'var(--accent-on, #06110e)' }}>
          {busy ? 'Turning on…' : 'Turn on voice'}
        </button>
      )}
      {msg && <span style={{ color: 'var(--text-secondary)' }}>{msg}</span>}
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="underline font-semibold" style={{ color: 'var(--accent-primary)' }}>
          Open Tailscale settings
        </a>
      )}
    </span>
  );
};

export const MicErrorText: React.FC<{ error: string }> = ({ error }) => {
  if (error === 'MIC_INSECURE') return <EnableVoiceForPhone />;
  if (error === 'MIC_PHONE_DENIED') return <span>The phone blocked the microphone for this page — allow it in the browser’s site settings (aA → Website Settings → Microphone).</span>;
  if (error === 'MIC_PHONE_NONE') return <span>This phone isn’t giving the page a microphone — check that no other app is using it, then tap again.</span>;
  if (error === 'MIC_NONE')
    return (
      <span>
        No microphone is connected to this computer (desktops often have none built in). Connect earbuds, a headset or a USB mic, then tap again — or type instead.
      </span>
    );
  if (error === 'MIC_BUSY') return <span>The microphone is busy or was just disconnected — tap again in a moment.</span>;
  if (error !== 'MIC_DENIED') return <>{error}</>;
  return (
    <span>
      {/Mac/.test(navigator.platform) ? 'macOS is blocking the microphone for Hollo (shown as “Electron”).' : 'Windows is blocking the microphone for desktop apps.'}{' '}
      <button
        type="button"
        onClick={() => window.hollo?.openMicSettings?.()}
        className="underline font-semibold cursor-pointer"
      >
        Open Microphone settings
      </button>{' '}
      and turn it on, then restart Hollo.
    </span>
  );
};

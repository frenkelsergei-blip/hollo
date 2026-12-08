import { useEffect, useRef, useState } from 'react';

/**
 * "Hey Hollo": while the app is open and idle, the microphone's sound goes (at 16 kHz, in 100 ms
 * pieces) to a small offline keyword spotter in the main process. Nothing is recorded or sent
 * anywhere. When it hears the phrase, onWake gets whatever you said right after it ("Hey Hollo,
 * what's the weather" in one breath), so the request isn't cut off while the normal mic opens.
 *
 * Paused (mic released) whenever `busy`: Hollo is listening, thinking, speaking, or in a call.
 */

export type WakeState = 'off' | 'starting' | 'listening' | 'paused' | 'needs-model' | 'error';

const RATE = 16000;
const CHUNK = 1600; // 100 ms
/** Words said after the phrase are kept for this long while the normal mic opens */
const MAX_PREROLL = RATE * 8;

export function useWakeWord(opts: {
  enabled: boolean;
  busy: boolean;
  /** Settings that change what it listens for: a change restarts the spotter */
  configKey: string;
  onWake: (takePreroll: () => Float32Array) => void;
}): { state: WakeState; error: string | null } {
  const { enabled, busy, configKey } = opts;
  const [state, setState] = useState<WakeState>('off');
  const [error, setError] = useState<string | null>(null);
  // Bumped when the spotter's model finishes downloading, to start listening without a restart
  const [modelReady, setModelReady] = useState(0);
  const onWakeRef = useRef(opts.onWake);
  onWakeRef.current = opts.onWake;
  const bridge = typeof window !== 'undefined' ? window.hollo : undefined;
  const remote = typeof window !== 'undefined' && Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
  const supported = Boolean(bridge?.wakeStart && bridge.wakeAudio && bridge.onWakeHeard) && !remote;

  useEffect(() => {
    if (state !== 'needs-model') return;
    return bridge?.onLocalModelProgress?.((st) => {
      if (st.id === 'wakeword' && st.installed) setModelReady((n) => n + 1);
    });
  }, [state, bridge]);

  useEffect(() => {
    if (!supported || !enabled) {
      setState('off');
      setError(null);
      return;
    }
    if (busy) {
      setState('paused');
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let disconnect: (() => void) | null = null;
    let pending = new Float32Array(CHUNK);
    let pendingLen = 0;
    // After a wake: everything heard after the phrase, until the normal mic takes over
    let preroll: Float32Array[] | null = null;
    let prerollLen = 0;
    const recent: Float32Array[] = [];

    const release = () => {
      disconnect?.();
      disconnect = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      void ctx?.close().catch(() => undefined);
      ctx = null;
    };

    const unsubscribe = bridge!.onWakeHeard!(() => {
      if (cancelled || preroll) return;
      // Keep the last 100 ms before the moment it was recognized: the request may start right there
      preroll = recent.slice(-1);
      prerollLen = preroll.reduce((n, c) => n + c.length, 0);
      let taken = false;
      onWakeRef.current(() => {
        if (taken) return new Float32Array(0);
        taken = true;
        const out = new Float32Array(prerollLen);
        let off = 0;
        for (const c of preroll || []) {
          out.set(c, off);
          off += c.length;
        }
        preroll = null;
        release();
        return out;
      });
    });

    const push = (input: Float32Array) => {
      if (preroll) {
        if (prerollLen < MAX_PREROLL) {
          preroll.push(input.slice());
          prerollLen += input.length;
        }
        return;
      }
      let offset = 0;
      while (offset < input.length) {
        const n = Math.min(CHUNK - pendingLen, input.length - offset);
        pending.set(input.subarray(offset, offset + n), pendingLen);
        pendingLen += n;
        offset += n;
        if (pendingLen === CHUNK) {
          bridge!.wakeAudio!(pending);
          recent.push(pending);
          if (recent.length > 3) recent.shift();
          pending = new Float32Array(CHUNK);
          pendingLen = 0;
        }
      }
    };

    setState('starting');
    void (async () => {
      const res = await bridge!.wakeStart!().catch((err: unknown) => ({ ok: false, error: String(err) }));
      if (cancelled) return;
      if (!res.ok) {
        setState(res.error === 'not-installed' ? 'needs-model' : res.error === 'off' ? 'off' : 'error');
        setError(res.error && res.error !== 'off' && res.error !== 'not-installed' ? res.error : null);
        return;
      }
      await bridge!.wakeReset?.().catch(() => undefined);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
        if (cancelled) {
          release();
          return;
        }
        // The browser resamples the microphone to 16 kHz for us
        ctx = new AudioContext({ sampleRate: RATE });
        if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
        const source = ctx.createMediaStreamSource(stream);
        const node = ctx.createScriptProcessor(2048, 1, 1);
        node.onaudioprocess = ({ inputBuffer }) => push(inputBuffer.getChannelData(0));
        source.connect(node);
        // Pulls audio through the graph; the processor's output stays silent
        node.connect(ctx.destination);
        disconnect = () => {
          node.onaudioprocess = null;
          source.disconnect();
          node.disconnect();
        };
        setState('listening');
        setError(null);
      } catch (err) {
        if (cancelled) return;
        release();
        setState('error');
        setError(err instanceof Error ? err.message : 'Could not open the microphone');
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe();
      release();
    };
  }, [supported, enabled, busy, configKey, bridge, modelReady]);

  return { state, error };
}

export { stripWakePhrase } from '../../electron/voice/wakeTokens';

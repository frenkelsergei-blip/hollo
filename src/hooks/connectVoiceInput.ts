import captureProcessorUrl from './voiceCaptureProcessor.js?url&no-inline';

const captureModules = new WeakMap<AudioContext, Promise<void>>();

export function connectVoiceInput(
  context: AudioContext,
  stream: MediaStream,
  onSamples: (input: Float32Array, sampleRate: number) => void,
  onError: (error: unknown) => void,
  preferWorklet = true,
): () => void {
  const source = context.createMediaStreamSource(stream);
  let processor: AudioWorkletNode | ScriptProcessorNode | undefined;
  let disconnected = false;

  const connect = (node: AudioWorkletNode | ScriptProcessorNode) => {
    processor = node;
    source.connect(node);
    // Pull the input through the graph. Both processors leave the output silent.
    node.connect(context.destination);
  };
  const connectLegacy = () => {
    const node = context.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = ({ inputBuffer }) => onSamples(inputBuffer.getChannelData(0), context.sampleRate);
    connect(node);
  };
  const disconnect = () => {
    disconnected = true;
    if (processor && 'port' in processor) {
      processor.onprocessorerror = null;
      processor.port.onmessage = null;
      processor.port.close();
    } else if (processor) {
      processor.onaudioprocess = null;
    }
    source.disconnect();
    processor?.disconnect();
  };

  if (preferWorklet && context.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    let module = captureModules.get(context);
    if (!module) {
      module = context.audioWorklet.addModule(captureProcessorUrl);
      captureModules.set(context, module);
    }
    void module.then(
      () => {
        if (disconnected) return;
        const node = new AudioWorkletNode(context, 'orion-voice-capture', {
          channelCount: 1,
          channelCountMode: 'explicit',
        });
        node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSamples(data, context.sampleRate);
        node.onprocessorerror = onError;
        connect(node);
      },
      () => {
        if (!disconnected) connectLegacy();
      },
    ).catch((error) => {
      if (!disconnected) onError(error);
    });
  } else {
    try {
      connectLegacy();
    } catch (error) {
      disconnect();
      throw error;
    }
  }
  return disconnect;
}

class VoiceCaptureProcessor extends AudioWorkletProcessor {
  samples = new Float32Array(4096);
  offset = 0;

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel?.length) return true;

    for (let read = 0; read < channel.length;) {
      const count = Math.min(channel.length - read, this.samples.length - this.offset);
      this.samples.set(channel.subarray(read, read + count), this.offset);
      this.offset += count;
      read += count;
      if (this.offset === this.samples.length) {
        this.port.postMessage(this.samples, [this.samples.buffer]);
        this.samples = new Float32Array(4096);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('orion-voice-capture', VoiceCaptureProcessor);

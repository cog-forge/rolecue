/** 16 kHz mono PCM16 from the room's microphone stream, for the voice interruption listener (KAN-419). */
export const PCM_SAMPLE_RATE = 16_000;
/** 100 ms frames. */
const FRAME_SAMPLES = 1_600;

export function floatTo16BitPcm(input: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(input.length);
  for (let index = 0; index < input.length; index++) {
    const sample = Math.max(-1, Math.min(1, input[index]));
    out[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

// Collects the render quanta into 100 ms frames and posts them to the main thread.
const WORKLET = `
class RolecuePcm extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(${FRAME_SAMPLES}); this.filled = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const take = Math.min(channel.length - offset, this.buffer.length - this.filled);
      this.buffer.set(channel.subarray(offset, offset + take), this.filled);
      this.filled += take; offset += take;
      if (this.filled === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.filled = 0; }
    }
    return true;
  }
}
registerProcessor("rolecue-pcm", RolecuePcm);
`;

export function pcmCaptureSupported() {
  return (
    typeof AudioContext !== "undefined" &&
    typeof AudioWorkletNode !== "undefined"
  );
}

/** Starts capturing from a borrowed stream (its tracks are never stopped here). The browser resamples the
 * stream to 16 kHz with its own filter. Setup is asynchronous; stop() is safe at any time. */
export function createPcmCapture(
  stream: MediaStream,
  onChunk: (pcm: ArrayBuffer) => void,
): { stop(): void } {
  const context = new AudioContext({ sampleRate: PCM_SAMPLE_RATE });
  let stopped = false;
  const moduleUrl = URL.createObjectURL(
    new Blob([WORKLET], { type: "application/javascript" }),
  );
  void context.audioWorklet
    .addModule(moduleUrl)
    .then(() => {
      if (stopped) return;
      const source = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context, "rolecue-pcm", {
        // A sink: with no output it is processed without being wired to the speakers.
        numberOfOutputs: 0,
      });
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (!stopped) onChunk(floatTo16BitPcm(event.data).buffer);
      };
      source.connect(node);
    })
    .catch(() => {
      // No capture: the buttons still work, the interviewer just cannot be interrupted by voice.
    })
    .finally(() => URL.revokeObjectURL(moduleUrl));
  return {
    stop() {
      stopped = true;
      void context.close().catch(() => {});
    },
  };
}

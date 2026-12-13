/* global AudioWorkletProcessor, currentFrame, registerProcessor */
// PCM capture runs on the audio thread. Supports mono (1 ch) and stereo (2 ch)
// cleanly without blocking the main thread. No microphone audio is sent to speakers.
class StudioPCMRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requestedChannels = options?.processorOptions?.channels === 2 ? 2 : 1;
    this.channels = requestedChannels;
    this.recording = false;
    this.startFrame = Infinity;
    // 1024 frames (~21ms @ 48kHz) gives silky-smooth live waveform writing & 4x finer crash recovery
    this.chunkSize = 1024;
    this.chunkL = new Float32Array(this.chunkSize);
    this.chunkR = requestedChannels === 2 ? new Float32Array(this.chunkSize) : null;
    this.length = 0;
    this.firstFrame = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start') {
        this.length = 0;
        this.startFrame = data.startFrame;
        this.recording = true;
      } else if (data.type === 'boundary' || data.type === 'stop') {
        this.flush();
        if (data.type === 'stop') this.recording = false;
        this.port.postMessage({ type: 'ack', id: data.id, frame: currentFrame });
      }
    };
  }

  flush() {
    if (!this.length) return;
    const samplesL = this.chunkL.slice(0, this.length);
    if (this.channels === 2 && this.chunkR) {
      const samplesR = this.chunkR.slice(0, this.length);
      this.port.postMessage(
        { type: 'chunk', samples: samplesL, samplesR, frame: this.firstFrame },
        [samplesL.buffer, samplesR.buffer]
      );
    } else {
      this.port.postMessage(
        { type: 'chunk', samples: samplesL, frame: this.firstFrame },
        [samplesL.buffer]
      );
    }
    this.length = 0;
  }

  process(inputs, outputs) {
    for (const output of outputs) for (const channel of output) channel.fill(0);
    const inputBus = inputs[0];
    const inputL = inputBus?.[0];
    const inputR = this.channels === 2 ? (inputBus?.[1] || inputL) : null;
    if (!this.recording) return true;
    // A missing input block is silence on the capture timeline, never a time cut.
    const length = inputL?.length ?? outputs[0]?.[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      const frame = currentFrame + i;
      if (frame < this.startFrame) continue;
      if (!this.length) this.firstFrame = frame;
      this.chunkL[this.length] = inputL ? inputL[i] : 0;
      if (this.channels === 2 && this.chunkR) {
        this.chunkR[this.length] = inputR ? inputR[i] : 0;
      }
      this.length++;
      if (this.length === this.chunkSize) this.flush();
    }
    return true;
  }
}

registerProcessor('rgodbeat-pcm-recorder', StudioPCMRecorder);

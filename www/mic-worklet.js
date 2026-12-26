// Microphone input is never sent to the speakers. Deliver short mono blocks.
class XCMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.round(sampleRate * .02);
    this.frame = new Float32Array(this.size);
    this.offset = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) for (const value of channel) {
      this.frame[this.offset++] = value;
      if (this.offset === this.size) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(this.size);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("xc-microphone", XCMicrophone);

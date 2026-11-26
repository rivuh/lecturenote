// Live Whisper: passes the microphone's sound to the page in small pieces (mixed to mono).
// It runs on the browser's audio thread, so it has to be its own file.
registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.buf = new Float32Array(4000); this.n = 0;
    // On Pause or Stop the page asks for the sound still held here, so the last words aren't lost
    this.port.onmessage = ({ data }) => {
      if (data !== 'flush') return;
      this.port.postMessage({ flushed: true, a: this.buf.slice(0, this.n) });
      this.n = 0;
    };
  }
  process(inputs) {
    const ch = inputs[0];
    if (ch && ch[0]) {
      const a = ch[0], b = ch[1];
      for (let i = 0; i < a.length; i++) {
        this.buf[this.n++] = b ? (a[i] + b[i]) / 2 : a[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(4000); this.n = 0; }
      }
    }
    return true;
  }
});

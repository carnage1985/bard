// Sammelt das Eingangssignal in 20-ms-Blöcken (960 Samples, stereo, planar) für den Encoder.
// Läuft im Audio-Thread und wird deshalb in Hintergrund-Tabs nicht gedrosselt.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1920);
    this.pos = 0;
  }

  process([input]) {
    const left = input[0];
    const right = input[1] || left;
    for (let i = 0; i < 128; i++) {
      this.block[this.pos] = left ? left[i] : 0;
      this.block[960 + this.pos] = right ? right[i] : 0;
      if (++this.pos === 960) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(1920);
        this.pos = 0;
      }
    }
    return true;
  }
}
registerProcessor('capture', Capture);

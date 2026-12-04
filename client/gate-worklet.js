// Voice chat's gate: turns the denoised microphone down between words, so
// what the denoiser leaves of the noise, which the leveler after it would
// raise, stays quiet (docs/voice-chat.md). It measures each 10 ms: sound
// over OPEN_DB opens it, and it closes once nothing has been over CLOSE_DB
// for HOLD_S. The sound is delayed by LOOKAHEAD_S so a word's start is
// already open when it plays.

const OPEN_DB = -50;      // dBFS over 10 ms; speech after the browser's gain control is far above
const CLOSE_DB = -56;
const HOLD_S = 0.25;
const FLOOR_DB = -24;     // how far down it turns, closed; silence would sound like a dropout
const OPEN_FADE_S = 0.005;
const CLOSE_FADE_S = 0.15;
const LOOKAHEAD_S = 0.015;

registerProcessor('voice-gate', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.port.onmessage = (e) => { if (e.data === 'destroy') this.alive = false; };
    this.frame = Math.round(sampleRate / 100);
    this.sum = 0;
    this.count = 0;
    this.held = 0;                // samples left before it closes
    this.delay = new Float32Array(Math.round(LOOKAHEAD_S * sampleRate));
    this.at = 0;
    this.gainDb = FLOOR_DB;
    this.up = -FLOOR_DB / (OPEN_FADE_S * sampleRate);
    this.down = -FLOOR_DB / (CLOSE_FADE_S * sampleRate);
  }

  process(inputs, outputs) {
    const x = inputs[0]?.[0], y = outputs[0]?.[0];
    if (!y) return this.alive;
    for (let i = 0; i < y.length; i++) {
      const v = x ? x[i] : 0;
      this.sum += v * v;
      if (++this.count === this.frame) {
        const db = 10 * Math.log10(this.sum / this.frame + 1e-12);
        if (db > OPEN_DB || (this.held > 0 && db > CLOSE_DB)) this.held = HOLD_S * sampleRate;
        this.sum = 0;
        this.count = 0;
      }
      const open = this.held > 0;
      if (open) this.held--;
      this.gainDb = open ? Math.min(0, this.gainDb + this.up) : Math.max(FLOOR_DB, this.gainDb - this.down);
      const out = this.delay[this.at];
      this.delay[this.at] = v;
      this.at = (this.at + 1) % this.delay.length;
      y[i] = this.gainDb === 0 ? out : out * 10 ** (this.gainDb / 20);
    }
    return this.alive;
  }
});

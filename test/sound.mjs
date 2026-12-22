// What the browser tests' fake microphones play.
const RATE = 48_000;

// A WAV file for a fake microphone, which plays it on a loop.
export function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}

// Something the noise suppression takes for speech: a wavering voice through
// vowel formants, three syllables a second with a pause after each third.
export function speech(seconds = 4) {
  const x = new Float32Array(seconds * RATE);
  const formants = [[730, 1090, 2440], [270, 2290, 3010], [570, 840, 2410], [530, 1840, 2480], [300, 870, 2240]]
    .map((fs) => fs.map((f, k) => {
      const r = Math.exp(-Math.PI * [80, 100, 120][k] / RATE);
      return { a1: 2 * r * Math.cos(2 * Math.PI * f / RATE), a2: -r * r, y1: 0, y2: 0 };
    }));
  let phase = 0, peak = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, syllable = Math.floor(t * 4), u = (t * 4) % 1;
    phase += (120 + 25 * Math.sin(2 * Math.PI * 0.7 * t) + 10 * Math.sin(2 * Math.PI * 3 * t)) / RATE;
    const pulse = phase >= 1 ? 1 : 0;
    phase %= 1;
    const env = syllable % 4 === 3 || u >= 0.85 ? 0 : Math.sin(Math.PI * u / 0.85) ** 0.6;
    let y = 0;
    for (const f of formants[syllable % formants.length]) {
      const v = pulse + f.a1 * f.y1 + f.a2 * f.y2;
      f.y2 = f.y1; f.y1 = v; y += v;
    }
    x[i] = env * y;
    peak = Math.max(peak, Math.abs(x[i]));
  }
  return x.map((v) => v / peak * 0.5);
}

// No speech: hiss, with key clicks and a door shutting.
export function noise(seconds = 4) {
  const x = new Float32Array(seconds * RATE);
  let seed = 1;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32) * 2 - 1;
  for (let i = 0; i < x.length; i++) x[i] = 0.05 * rnd();
  for (let t = 0.1; t < seconds; t += 0.12 + 0.1 * Math.abs(rnd())) {
    const at = Math.floor(t * RATE);
    for (let j = 0; j < 0.01 * RATE && at + j < x.length; j++) x[at + j] += 0.4 * Math.exp(-j / (0.002 * RATE)) * rnd();
  }
  let low = 0;
  for (let j = 0, at = 2.5 * RATE; j < 0.4 * RATE; j++) {
    low = 0.97 * low + 0.03 * rnd();
    x[at + j] += Math.exp(-j / (0.06 * RATE)) * (5 * low + 0.2 * rnd());
  }
  return x;
}

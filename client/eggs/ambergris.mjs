// @ts-nocheck: from before these were typed (docs/wordmark.md)
// AMBERGRIS: the page goes down into the deep. Its letters and its puzzles'
// squares come loose, school together and are a sperm whale, with the wordmark's
// tile in its belly, gone gray. It swims, and dives; the tile is left behind,
// and floats up to lie on the sea for days, till it's amber. The tide takes it
// to the wordmark, and everything else swims home.

import { clamp, mix, rand, smooth } from './motion.mjs';
import { colors, eachLetter, selector, settled, visible } from './page.mjs';
import { NOISE, printer } from './webgl.mjs';

// The sea, from far down to over its waves, and the sky by the hour.
const SEA = `${NOISE}
uniform float level, clock, day, air, home, swell;
uniform vec3 page;
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float x = p.x, t = clock;
  float at = level + swell * (sin(x * 0.011 + t * 1.5) + 0.55 * sin(x * 0.024 - t * 2.1) + 0.3 * sin(x * 0.051 + t * 2.9));
  float under = p.y - at, d = under / size.y;
  float high = -cos(6.28318 * day); // the sun: 1 at noon, -1 at midnight
  float light = smoothstep(-0.8, 0.85, high), low = exp(-high * high * 6.0); // slowly, as this many days in a few seconds would flash

  // The sky.
  float up = clamp(-under / size.y, 0.0, 1.0);
  vec3 sky = mix(mix(vec3(0.075, 0.115, 0.23), vec3(0.018, 0.03, 0.085), smoothstep(0.0, 0.6, up)), mix(vec3(0.8, 0.88, 0.89), vec3(0.4, 0.62, 0.77), smoothstep(0.0, 0.7, up)), light);
  sky = mix(sky, mix(vec3(0.98, 0.63, 0.36), vec3(0.55, 0.36, 0.5), smoothstep(0.0, 0.5, up)), low * (1.0 - smoothstep(0.1, 0.75, up)) * 0.85);
  float around = 6.28318 * (day - 0.25), reach = min(size.x * 0.4, size.y * 0.55), tall = min(size.y * 0.42, size.x * 0.7);
  vec2 sun = vec2(size.x * 0.5 - cos(around) * reach, level - sin(around) * tall), moon = vec2(size.x * 0.5 + cos(around) * reach, level + sin(around) * tall);
  float disc = min(size.x, size.y) * 0.042;
  float s = length(p - sun), m = length(p - moon);
  vec3 warm = mix(vec3(1.0, 0.56, 0.26), vec3(1.0, 0.95, 0.8), smoothstep(0.0, 0.6, high));
  sky += warm * (0.3 * exp(-s / (disc * 2.2)) + 0.1 * exp(-s / (disc * 9.0))) * smoothstep(-0.4, 0.1, high) * (1.0 - 0.45 * light);
  sky = mix(sky, warm * 1.05, smoothstep(disc + 1.0, disc - 1.0, s));
  sky += vec3(0.55, 0.65, 0.85) * 0.22 * exp(-m / (disc * 3.0)) * (1.0 - light);
  sky = mix(sky, vec3(0.93, 0.94, 0.9) * (0.9 + 0.1 * n((p - moon) * 0.12 + 7.0)), smoothstep(disc * 0.8 + 1.0, disc * 0.8 - 1.0, m) * (1.0 - 0.6 * light));
  vec2 e = p + 60.0 * vec2(n(p * 0.006), n(p * 0.006 + 33.0)), g = floor(e / 31.0), q = fract(e / 31.0) - 0.5;
  float star = n(g * 1.0 + 0.5) , off = n(g + 71.5);
  sky += smoothstep(0.058, 0.0, length(q - vec2(star - 0.5, off - 0.5) * 0.85)) * step(0.52, n(g + 131.5)) * (1.0 - light) * (1.0 - low) * smoothstep(0.02, 0.2, up) * (0.45 + 0.4 * sin(t * 2.0 + star * 40.0));

  sky = mix(sky, page, air);

  // The water: green near the top, then blue, then hardly anything.
  float deep = max(d, 0.0);
  vec3 sea = mix(vec3(0.011, 0.05, 0.105), vec3(0.035, 0.235, 0.36), exp(-deep * 1.15));
  sea = mix(sea, vec3(0.2, 0.55, 0.61), exp(-deep * 4.2));
  // Light coming down through it, in shafts that lean and shift.
  float a = (x - size.x * 0.62) / (under + size.y * 0.9);
  float shaft = n(vec2(a * 9.0 + t * 0.06, t * 0.10)) * n(vec2(a * 23.0 - t * 0.11, 40.0 + t * 0.13)) + 0.35 * n(vec2(a * 47.0 + t * 0.16, 90.0));
  sea += vec3(0.16, 0.42, 0.46) * smoothstep(0.24, 0.95, shaft) * exp(-deep * 0.62) * smoothstep(0.0, 0.45, deep) * 0.85;
  // Open water, a little lighter than what swims in front of it.
  vec2 c = (p - size * vec2(0.5, 0.47)) / size;
  sea += vec3(0.012, 0.075, 0.115) * exp(-dot(c, c) * 5.0) * smoothstep(0.4, 1.4, deep);
  sea *= mix(vec3(0.17, 0.24, 0.42), vec3(1.0), mix(light, 1.0, smoothstep(0.7, 1.3, deep))) + 0.1 * low;
  sea += vec3(0.28, 0.14, 0.05) * low * exp(-deep * 7.0) * step(deep, 0.65);

  // Where they meet: a thin bright line, and light under it.
  float skin = exp(-abs(under + 1.0) * 0.55);
  vec3 col = mix(sky, sea, smoothstep(-0.75, 0.75, under));
  col += skin * (0.1 + 0.32 * light + 0.18 * low) * vec3(0.85, 0.95, 1.0);
  col = mix(mix(col, page * vec3(0.78, 0.95, 0.98), smoothstep(0.0, 0.55, home)), page, smoothstep(0.35, 1.0, home)); // by way of clear water
  col += (n(p * 0.97 + t) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}`;

// Everything in it: bits of one picture, each in a color of its own.
const BITS = `precision highp float;
varying vec2 where; varying vec4 color;
uniform sampler2D all;
void main() { gl_FragColor = color * texture2D(all, where).a; }`;

// A sperm whale, a unit long, from its brow back to the notch of its flukes:
// how far its back and its belly are from the line down its middle, and half
// how wide it is.
const BACK = [[0, 0.088], [0.06, 0.104], [0.18, 0.112], [0.3, 0.108], [0.42, 0.106], [0.54, 0.098], [0.62, 0.09], [0.665, 0.1], [0.71, 0.077], [0.8, 0.052], [0.9, 0.03], [1, 0.016]];

const BELLY = [[0, 0.034], [0.05, 0.052], [0.16, 0.062], [0.27, 0.074], [0.36, 0.096], [0.48, 0.1], [0.6, 0.082], [0.7, 0.058], [0.8, 0.036], [0.9, 0.022], [1, 0.013]];

const WIDTH = [[0, 0.056], [0.08, 0.074], [0.2, 0.08], [0.32, 0.088], [0.46, 0.09], [0.6, 0.07], [0.72, 0.045], [0.84, 0.023], [1, 0.012]];

const profile = (table) => (s) => {
  const i = Math.max(0, Math.min(table.length - 2, table.findIndex(([at]) => at > s) - 1)), [a, v] = table[i], [b, w] = table[i + 1];
  return s >= 1 ? table.at(-1)[1] : mix(v, w, smooth((s - a) / (b - a)));
};

// The squares it's made of, in rows from its brow to its tail that narrow as it
// does: how far back each is, its place off the middle (up, and toward us), the
// two ways it lies ([back, up, toward us]), and which way it faces.
function whaleSkin(rows) {
  const back = profile(BACK), belly = profile(BELLY), width = profile(WIDTH);
  const blunt = (s) => (s >= 0.055 ? 1 : (1 - (1 - s / 0.055) ** 2.6) ** (1 / 2.6));
  const from = -0.75, turn = 4.15; // round from over its back to under its belly
  const point = (s, a) => {
    const c = Math.cos(a), z = Math.sin(a), k = blunt(s), box = mix(0.72, 1, clamp((s - 0.25) / 0.2));
    return [s, Math.sign(c) * Math.abs(c) ** box * (c > 0 ? back(s) : belly(s)) * k, Math.sign(z) * Math.abs(z) ** box * width(s) * k];
  };
  const less = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const squares = [];
  const patch = (a, b, c, d, more) => { // its corners, round it
    const mid = a.map((v, i) => (v + b[i] + c[i] + d[i]) / 4);
    const u = a.map((_, i) => (b[i] + c[i] - a[i] - d[i]) / 4), v = a.map((_, i) => (c[i] + d[i] - a[i] - b[i]) / 4);
    squares.push({ at: mid, u, v, out: unit(cross(v, u)), size: Math.min(Math.hypot(...u), Math.hypot(...v)) * 2, ...more });
  };
  // Its flukes, flat across the end of it, and the near flipper: too thin for a far side.
  for (const side of [-1, 1]) {
    const lead = (w) => 0.955 + 0.075 * w ** 1.5, trail = (w) => 1.04 + 0.035 * Math.sin(w * Math.PI * 0.9) + 0.012 * w, across = 8, deep = 5;
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < deep; j++) {
        const spot = (p, q) => { const w = p / across; return [mix(lead(w), Math.max(lead(w) + 0.004, trail(w)), q / deep), -0.004 * w, side * w * 0.18]; };
        patch(spot(i, j), spot(i, j + 1), spot(i + 1, j + 1), spot(i + 1, j), { thin: true, fluke: true });
      }
    }
  }
  // Its jaw, narrow and a little open.
  const jaw = (v, a) => { // from its tip back to the hinge, up inside the head
    const s = mix(0.052, 0.315, v), r = mix(0.0065, 0.017, v ** 1.2) * Math.min(1, 0.45 + v * 9);
    return [s, -mix(belly(0.09) + 0.021, 0.071, v ** 1.5) + Math.cos(a) * r, mix(0.004, 0.03, v) + Math.sin(a) * r * 1.4];
  };
  for (let i = 15; i >= 0; i--) {
    for (let j = 0; j < 3; j++) {
      const v = i / 16, w = (i + 1) / 16, a = 0.15 + j * 0.85;
      patch(jaw(v, a), jaw(w, a), jaw(w, a + 0.85), jaw(v, a + 0.85), { jaw: true });
    }
  }
  const step = (s) => Math.max(0.0115, ((back(s) + belly(s)) * 0.5 + width(s)) * 0.5 * (turn / rows));
  const stops = [0.0006];
  while (stops.at(-1) < 0.985) {
    const s = stops.at(-1), want = step(s);
    let next = s, run = 0; // round its brow, by the way there and not only the way back
    while (run < want && next < 1) { const more = 0.0006, rise = ((blunt(next + more) - blunt(next)) * 0.085); run += Math.hypot(more, rise); next += more; }
    stops.push(next);
  }
  for (let i = stops.length - 2; i >= 0; i--) { // the tail first, so that what's nearer is over it
    for (let j = 0; j < rows; j++) {
      const a = from + (j / rows) * turn, b = from + ((j + 1) / rows) * turn, s = stops[i], e = stops[i + 1], mid = (a + b) / 2;
      patch(point(s, a), point(e, a), point(e, b), point(s, b), { row: j, belly: Math.cos(mid) < -0.55, eye: false });
    }
  }
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      const spot = (p, q) => { const v = p / 6; return [0.345 + 0.07 * v + mix(0, 0.055 * (1 - 0.55 * v ** 2), q / 3), -0.052 - 0.085 * v, 0.079 + 0.052 * v]; };
      patch(spot(i, j), spot(i, j + 1), spot(i + 1, j + 1), spot(i + 1, j), { thin: true });
    }
  }
  const eye = squares.filter((q) => q.row !== undefined).reduce((a, b) => { const far = (q) => Math.hypot(q.at[0] - 0.285, q.at[1] + 0.036) + (q.at[2] < 0 ? 1 : 0); return far(b) < far(a) ? b : a; });
  eye.eye = true;
  return squares;
}

// What there is to swim: each letter on screen and each square of the puzzles'
// pictures, in place and in its color; and one picture with all of them on it.
function plankton({ mark, letters, dpr, color }) {
  const SIDE = 2048, el = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE }), g = el.getContext('2d');
  g.fillStyle = '#fff';
  let x = 0, y = 0, row = 0;
  // Somewhere on the picture for one of this size, and where that is.
  const place = (w, h, paint) => {
    const W = Math.ceil(w * dpr) + 6, H = Math.ceil(h * dpr) + 6;
    if (x + W > SIDE) { x = 0; y += row; row = 0; }
    if (y + H > SIDE) return null;
    const at = [x + 3, y + 3];
    x += W; row = Math.max(row, H);
    g.save();
    g.translate(...at); g.scale(dpr, dpr);
    paint();
    g.restore();
    return [at[0] / SIDE, at[1] / SIDE, (at[0] + w * dpr) / SIDE, (at[1] + h * dpr) / SIDE];
  };
  // Drawn a little inside its place, so its edges are smooth however it turns.
  const square = place(40, 40, () => g.fillRect(1.5, 1.5, 37, 37));
  const tile = place(40, 40, () => { g.beginPath(); g.roundRect(1, 1, 38, 38, 6.6); g.fill(); });
  const glow = place(128, 128, () => {
    const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    [[0, 1], [0.12, 0.72], [0.3, 0.33], [0.55, 0.1], [0.8, 0.02], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, `rgb(255 255 255 / ${a})`));
    g.fillStyle = fade; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff';
  });
  const seen = new Map(), type = [], squares = [];
  const letter = (ch, look, left, base, ink) => {
    const size = parseFloat(look.fontSize), font = `${look.fontWeight} ${size}px ${look.fontFamily}`, key = `${font} ${ch}`;
    if (!seen.has(key)) {
      g.font = font;
      const w = g.measureText(ch).width + 4, h = size * 1.3;
      seen.set(key, { w, h, on: place(w, h, () => { g.font = font; g.fillText(ch, 2, size); }) });
    }
    const { w, h, on } = seen.get(key);
    if (on) type.push({ on, x: left - 2 + w / 2, y: base - size + h / 2, w, h, size, ink });
  };
  const measure = document.createElement('canvas').getContext('2d');
  eachLetter(({ ch, look, r }) => {
    measure.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
    letter(ch, look, r.left, r.top + measure.measureText('H').fontBoundingBoxAscent, color(look.color));
  });
  for (const pic of visible('.home .thumb')) {
    const r = pic.getBoundingClientRect(), [, , w, h] = pic.getAttribute('viewBox').split(' ').map(Number), c = r.width / w;
    const inks = new Map(), ground = pic.querySelector('rect:not([class])');
    const of = (q) => { const k = q.getAttribute('class') ?? ''; if (!inks.has(k)) inks.set(k, color(getComputedStyle(q).fill)); return inks.get(k); };
    const look = Array(w * Math.ceil(h)).fill(ground); // a solved one has none
    for (const q of pic.querySelectorAll('rect[class]')) for (let i = 0; i < Number(q.getAttribute('width')); i++) look[Math.floor(Number(q.getAttribute('y'))) * w + Number(q.getAttribute('x')) + i] = q;
    look.forEach((q, i) => q && squares.push({ x: r.left + ((i % w) + 0.5) * c, y: r.top + (Math.floor(i / w) + 0.5) * c, w: c, h: c, ink: of(q), black: q.matches('.b') }));
  }
  // The wordmark's own.
  const look = getComputedStyle(mark), word = color('--fill');
  for (const b of letters) {
    const r = b.parentElement.getBoundingClientRect(), at = b.getBoundingClientRect(), size = parseFloat(look.fontSize);
    squares.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, ink: word });
    g.font = `${look.fontWeight} ${size}px ${look.fontFamily}`;
    const m = g.measureText('H'), w = g.measureText(b.textContent).width;
    letter(b.textContent, look, r.left + r.width / 2 - w / 2, at.top + at.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2, color(b === letters[0] ? '--sel-ink' : '--fill-ink'));
  }
  return { picture: el, type, squares, square, tile, glow };
}

const smoothest = (v) => { const x = clamp(v); return mix(x, smooth(x), 0.55); }; // it's off at once, and only then eases

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, letters, calm }) {
  await settled();
  const { canvas, W, H, dpr, program, texture, draw, bits } = printer(stage, { most: 5e6 });
  canvas.style.opacity = '0';
  const color = colors(), one = (c) => color(c).map((v) => v / 255);
  const sea = program(SEA), some = program(BITS, true);
  const { picture, type, squares: drawn, square, tile, glow } = plankton({ mark, letters, dpr, color });
  const all = texture(picture, undefined, true);
  const page = one('--bg'), light = page[0] > 0.5, AMBER = one('--sel'), GRAY = one('oklch(63% 0.012 80)');
  const first = squares[0].getBoundingClientRect(), slot = { x: first.left + first.width / 2, y: first.top + first.height / 2, w: first.width * 0.86 };

  const SWIM = 3.4, DIVE = 6.2, LEFT = 7.05, RISE = 7.6, FLOAT = 9.1, TIDE = 12.5, HOME = 12.9, IN = 14.1, END = 15.1;
  const FLOATS = H * 0.54, DEEP = -1.55 * H;
  const levelAt = (t) => (t < RISE ? H * 1.04 - (H * 1.04 - DEEP) * smooth((t + 0.1) / 2.9) ** 1.2 : t < TIDE ? mix(DEEP, FLOATS, smooth((t - RISE) / (FLOAT - RISE))) : mix(FLOATS, slot.y, smooth((t - TIDE) / (IN - TIDE))));
  const wetAt = (y) => { let t = 0; while (t < 2 && levelAt(t) > y) t += 0.05; return t; }; // when the water's there

  // The whale's squares, and what each was: the page's own as far as they go,
  // and then more, out of the dark.
  const L = Math.min(W * (W > 700 ? 0.8 : 1.04), H * 1.05, 1150); // how long it is on screen
  const skin = whaleSkin(W > 700 ? 15 : 12);
  const shuffled = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const own = shuffled(drawn), seat = shuffled(skin.map((_, i) => i));
  const stray = (more) => ({ x: rand(-0.1, 1.1) * W, y: rand(0, 1.1) * H, w: rand(1.5, 3), h: 0, spare: true, ...more });
  seat.forEach((i, k) => { skin[i].was = own[k] ?? stray(); });
  const rest = own.slice(skin.length).map((was) => ({ was }));
  const shown = shuffled(skin.filter((q) => !q.thin && !q.jaw && !q.eye && q.out[2] > 0.1 && q.size > 0.013));
  const words = type.map((was, i) => ({ was, on: shown[i] }));
  for (const b of [...skin, ...rest, ...words]) {
    const s = b.at?.[0] ?? b.on?.at[0] ?? rand(0, 1);
    Object.assign(b, {
      when: (b.was.spare ? 0.9 : wetAt(b.was.y)) + 0.25 + s * 0.6 + rand(0, 0.35), takes: rand(1.25, 1.6), phase: rand(0, 6.28), bend: rand(-1, 1) * 0.28, spin: rand(-2.4, 2.4),
      back: rand(0, 0.35) + 0.45 * (b.was.y / H), // and home again
      from: [b.was.x + rand(-0.25, 0.25) * W, H * rand(1.05, 1.5)], tone: rand(-0.045, 0.045),
    });
  }

  // Its way through the water: level, a little up, and down. The body follows
  // wherever the head has been.
  const STEP = 0.01, FROM = -1.5, path = [[FROM, 0, 0]];
  const lean = (d) => 0.13 * smooth((d - 0.15) / 0.3) - 1.42 * smooth((d - 0.42) / 0.62);
  for (let d = FROM; d < 4; d += STEP) { const [x, y] = path.at(-1), a = lean(d); path.push([x + Math.cos(a) * STEP, y + Math.sin(a) * STEP, lean(d + STEP)]); }
  const TURN = 0.4, OVER = 0.16, NEAR = 2.7; // turned toward us, seen from a little above, from this far
  const [ct, st, co, so] = [Math.cos(TURN), Math.sin(TURN), Math.cos(OVER), Math.sin(OVER)];
  const view = ([x, y, z]) => { const a = x * ct - z * st, b = x * st + z * ct; return [a, y * co - b * so, y * so + b * co]; };

  const headAt = (t) => 0.42 + 0.1 * (t - SWIM) + (t > DIVE - 0.6 ? 0.3 * (t - DIVE + 0.6) ** 2 : 0) - 0.42;
  // As the shader has them.
  const wave = (x, t, much) => much * (Math.sin(x * 0.011 + t * 1.5) + 0.55 * Math.sin(x * 0.024 - t * 2.1) + 0.3 * Math.sin(x * 0.051 + t * 2.9));

  const most = skin.length + rest.length + words.length + 160, data = new Float32Array(most * 48);
  let count = 0;
  // One: its middle, half of it one way and half the other, and its color.
  const put = (on, x, y, ux, uy, vx, vy, [r, g, b], a, shine = false) => {
    if (a <= 0.004 || count >= most) return;
    let o = count++ * 48;
    const corner = (s, v, tx, ty) => {
      data[o++] = ((x + s * ux + v * vx) / W) * 2 - 1; data[o++] = 1 - ((y + s * uy + v * vy) / H) * 2;
      data[o++] = tx; data[o++] = 1 - ty;
      data[o++] = r * a; data[o++] = g * a; data[o++] = b * a; data[o++] = shine ? 0 : a;
    };
    const [l, u, e, d] = on;
    corner(-1, -1, l, u); corner(1, -1, e, u); corner(1, 1, e, d);
    corner(-1, -1, l, u); corner(1, 1, e, d); corner(-1, 1, l, d);
  };
  const motes = Array.from({ length: 70 }, () => ({ x: rand(0, W), y: rand(0, H), z: rand(0.3, 1), phase: rand(0, 6.28) }));
  const blend = (a, b, v) => [mix(a[0], b[0], v), mix(a[1], b[1], v), mix(a[2], b[2], v)];
  const rgb = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
  const PALE = [0.88, 0.96, 0.97], WATER_AT = [0.02, 0.1, 0.18];
  let dropped = null; // where the whale left the tile

  const frame = (t) => {
    count = 0;
    const level = levelAt(t), under = (y) => smooth((y - level) / (H * 0.1)), sunk = under(H * 0.5), homing = smooth((t - HOME) / (END - HOME - 0.35));
    const swell = 5.5 * (t < RISE ? 1 : smooth((t - RISE) / 1.2)) * (1 - 0.8 * smooth((t - TIDE) / 1.4));
    // Two days and nights, and then the morning; or, on a dark page, the night.
    const day = 0.5 + smoothest((t - FLOAT + 0.75) / (TIDE - FLOAT + 1)) * (light ? 2 : 2.5);
    canvas.style.opacity = String(Math.min(clamp(t / 0.3), clamp((END - t) / 0.4)));
    draw(sea, { level, clock: t, day, swell, page, air: t < RISE ? 1 : 0, home: homing });

    const lift = level - DEEP; // how far we've come up, and left it
    const rise = t > RISE ? lift : 0;
    const head = headAt(t), beat = t * 2.5;
    const scaleX = W * 0.5, scaleY = H * 0.47;
    // We go along with it, most of the way.
    const mid = path[Math.min(path.length - 1, Math.round((head - 0.45 - FROM) / STEP))], alongX = 0.86 * (mid[0] + 0.45), alongY = 0.3 * mid[1];
    // A point of the whale, [back, up, toward us], on screen; and its spine there.
    const spine = (s) => {
      const at = clamp((head - s - FROM) / STEP / (path.length - 2)) * (path.length - 2), i = Math.floor(at), f = at - i, a = path[i], b = path[i + 1];
      const reach = 0.006 + 0.058 * s * s, x = mix(a[0], b[0], f), y = mix(a[1], b[1], f), turn = mix(a[2], b[2], f);
      const wag = reach * Math.sin(beat - 3.6 * s), tilt = reach * 3.6 * Math.cos(beat - 3.6 * s) - 0.116 * s * Math.sin(beat - 3.6 * s);
      const c = Math.cos(turn + tilt), n = Math.sin(turn + tilt);
      return [x - Math.sin(turn) * wag, y + Math.cos(turn) * wag, c, n];
    };
    const table = Array.from({ length: 111 }, (_, i) => spine(i / 100));
    const place = (s, y, z) => {
      const at = Math.max(0, Math.min(109, s * 100)), i = Math.floor(at), f = at - i, a = table[i], b = table[i + 1];
      const c = mix(a[2], b[2], f), n = mix(a[3], b[3], f);
      return [mix(a[0], b[0], f) - n * y + 0.45 - alongX, mix(a[1], b[1], f) + c * y - alongY, z];
    };
    const project = (v) => { const [x, y, z] = view(v), k = NEAR / (NEAR - z); return [scaleX + x * k * L, scaleY - y * k * L + rise, z]; };
    const facing = (s, v) => { const a = table[Math.max(0, Math.min(110, Math.round(s * 100)))]; return view([-v[0] * a[2] - v[1] * a[3], -v[0] * a[3] + v[1] * a[2], v[2]]); };

    const gone = smooth((t - DIVE - 1.1) / 1.7); // into the dark
    const near = t < HOME; // the whale, or on the way home
    const belly = project(place(0.55, -0.02, 0.02));
    const inside = smooth((t - 2.9) / 0.9) * (1 - smooth((t - LEFT + 0.1) / 0.45));

    for (const m of motes) {
      const y = (((m.y + t * 7 * m.z + rise * m.z) % H) + H) % H;
      if (y > level + 14) put(glow, (((m.x - alongX * L * 0.7 * m.z) % W) + W) % W + Math.sin(t * 0.5 + m.phase) * 9, y, 2.6 * m.z, 0, 0, 2.6 * m.z, PALE, 0.34 * m.z * sunk * (1 - homing));
    }

    // One on its way from the page to its place on the whale, or home.
    const swim = (b, to) => {
      const { was } = b;
      const wet = under(was.y), loose = wet * smooth((t - wetAt(was.y)) / 1.1), dx = Math.sin(t * 0.9 + b.phase) * 13 * loose, dy = (Math.cos(t * 0.7 + b.phase * 2) * 10 + 12 * loose * (t - 0.45)) * loose;
      const x = was.x + dx, y = was.y + dy;
      const v = smooth((t - b.when) / b.takes), round = Math.sin(v * Math.PI) * b.bend;
      const tx = to[0], ty = to[1], spin = Math.sin(clamp((t - 0.5) / (b.when + b.takes - 0.5)) * Math.PI) * b.spin * (1 - v);
      return { x: mix(x, tx, v) - (ty - y) * round, y: mix(y, ty, v) + (tx - x) * round, v, spin: spin * loose, wet };
    };
    const homeward = (b) => {
      const v = 1 - (1 - clamp((t - HOME - b.back) / 1.15)) ** 3, { was } = b, side = Math.sin(v * Math.PI) * b.bend * 90;
      return { x: mix(b.from[0], was.x, v) + side, y: mix(b.from[1], was.y, v), v, spin: b.spin * (1 - v) ** 2 };
    };
    const lay = (on, { x, y, spin }, w, h, c, a) => { const cs = Math.cos(spin), sn = Math.sin(spin); put(on, x, y, (cs * w) / 2, (sn * w) / 2, (-sn * h) / 2, (cs * h) / 2, c, a); };

    // The tile: into the whale with the rest, left behind, and up to lie on the water.
    const lump = () => {
      const freed = smooth((t - LEFT) / 0.5);
      if (t >= LEFT && !dropped) dropped = [belly[0], Math.min(belly[1], H * 0.7)];
      const w = Math.min(60, W * 0.1), aged = smooth((t - FLOAT + 0.1) / (TIDE - FLOAT - 0.1));
      if (t < LEFT) {
        const v = smooth((t - wetAt(slot.y) - 0.35) / 1.6), x = mix(slot.x, belly[0], v) + Math.sin(v * Math.PI) * W * 0.05, y = mix(slot.y, belly[1], v) - Math.sin(v * Math.PI) * H * 0.04;
        lay(tile, { x, y, spin: v * 3.2 }, slot.w * mix(1, 0.7, v) / 0.95, slot.w * mix(1, 0.7, v) / 0.95, blend(AMBER, GRAY, smooth(v / 0.75)), 1 - smooth((v - 0.86) / 0.14));
      } else {
        const free = t - LEFT, float = smooth((t - RISE) / (FLOAT - RISE)), ride = smooth((t - TIDE) / (IN - TIDE)), still = smooth((t - IN + 0.5) / 0.5);
        const x = mix(mix(dropped[0], W * 0.5, float), slot.x, ride);
        const water = level + wave(x, t, swell) + w * 0.12, tip = (wave(x + 6, t, swell) - wave(x - 6, t, swell)) / 12;
        const y = mix(t < FLOAT ? Math.max(water, mix(dropped[1] + 12 * free, FLOATS + water - level, float)) : water, slot.y, still);
        const c = blend(GRAY, AMBER, aged), size = mix(w, slot.w, ride) / 0.95;
        if (aged > 0) put(glow, x, y, size * 1.9, 0, 0, size * 1.9, AMBER, 0.34 * aged * (1 - homing), true);
        lay(tile, { x, y, spin: ((1 - float) * (0.9 + free * 0.7) + Math.atan(tip) * 1.6 + 0.16 * Math.sin(t * 1.9) * float) * (1 - still) }, size, size, c, freed);
      }
    };

    if (near && t < DIVE + 3) {
      for (const q of [...rest, ...skin]) {
        const { was } = q;
        if (!q.at) { // more than it takes: they keep it company
          const s = swim(q, [scaleX + Math.sin(q.phase * 3 + t * 0.35) * L * 0.62, scaleY + Math.cos(q.phase * 5 + t * 0.3) * L * 0.3 + rise]), a = mix(1, 0.4 * (1 - gone), s.v);
          const w = mix(was.w, L * 0.007, s.v);
          lay(square, s, w, w, blend(rgb(was.ink), [0.35, 0.6, 0.68], s.wet), a);
          continue;
        }
        const at = project(place(...q.at)), s = swim(q, at);
        const f = facing(q.at[0], q.out), front = q.thin ? 1 : smooth((f[2] + 0.02) / 0.16);
        // Lit from above, with the light through the waves moving on its back.
        const up = q.thin ? Math.abs(f[1]) * 0.75 + 0.15 : f[1];
        const wash = Math.max(0, Math.sin(q.at[0] * 31 + t * 1.3 + Math.sin(q.at[2] * 60 + t * 0.9)) * Math.sin(q.at[0] * 17 - t * 0.8 + q.at[2] * 40)) ** 2;
        let shade = 0.13 + 0.52 * clamp(up * 0.75 + 0.25) ** 1.2 + 0.13 * clamp(f[0]) + 0.1 * clamp(f[2]) + 0.36 * wash * clamp(up + 0.15) + q.tone;
        if (was.black) shade *= 0.38;
        if (q.jaw) shade = shade * 0.8 + 0.12;
        let c = blend([0.015, 0.075, 0.14], [0.7, 0.93, 0.95], clamp(shade));
        if (inside > 0) { const far = Math.hypot(at[0] - belly[0], at[1] - belly[1]) / L; c = blend(c, GRAY, 0.7 * inside * Math.exp(-((far / 0.05) ** 4))); } // the tile, seen through it
        if (q.eye) c = [0.005, 0.02, 0.04];
        c = blend(c, WATER_AT, gone * 0.9);
        const start = was.spare ? [0.4, 0.66, 0.74] : blend(rgb(was.ink), was.black ? [0.12, 0.3, 0.4] : [0.55, 0.8, 0.86], s.wet);
        const a = mix(was.spare ? 0.4 * s.wet : 1, front * (1 - gone), s.v);
        if (a < 0.01) continue;
        // Lying as the skin does, once it's there.
        const pu = project(place(q.at[0] + q.u[0], q.at[1] + q.u[1], q.at[2] + q.u[2])), pv = project(place(q.at[0] + q.v[0], q.at[1] + q.v[1], q.at[2] + q.v[2]));
        const w = was.w / 2, h = (was.h || was.w) / 2, cs = Math.cos(s.spin), sn = Math.sin(s.spin), e = s.v ** 1.5;
        put(square, s.x, s.y, mix(cs * w, pu[0] - at[0], e), mix(sn * w, pu[1] - at[1], e), mix(-sn * h, pv[0] - at[0], e), mix(cs * h, pv[1] - at[1], e), blend(start, c, s.v), a);
        if (q.eye && s.v > 0.9) put(glow, s.x - L * 0.001, s.y - L * 0.002, L * 0.007, 0, 0, L * 0.007, PALE, 0.95 * (1 - gone));
      }
      if (t < LEFT) lump();
      for (const b of words) {
        const { was, on } = b;
        if (!on) { // as with the squares
          const s = swim(b, [scaleX + Math.sin(b.phase * 4 + t * 0.3) * L * 0.6, scaleY + Math.cos(b.phase * 7 + t * 0.35) * L * 0.27 + rise]), k = mix(1, (L * 0.02) / was.size, s.v);
          lay(was.on, s, was.w * k, was.h * k, blend(rgb(was.ink), PALE, s.wet), mix(1, 0.45 * (1 - gone), s.v));
          continue;
        }
        const at = project(place(...on.at)), s = swim(b, at), front = smooth((facing(on.at[0], on.out)[2] - 0.05) / 0.3);
        const k = mix(1, (on.size * L * 0.86) / was.size, s.v), along = project(place(on.at[0] - 0.02, on.at[1], on.at[2])), tip = Math.atan2(along[1] - at[1], along[0] - at[0]);
        lay(was.on, { ...s, spin: mix(s.spin, tip, s.v) }, was.w * k, was.h * k, blend(blend(rgb(was.ink), PALE, s.wet), WATER_AT, gone * 0.8), mix(1, 0.92 * front * (1 - gone), s.v));
      }
    }
    if (t >= LEFT && near) lump();
    if (!near) {
      for (const b of [...rest, ...skin, null, ...words]) {
        if (!b) { lump(); continue; }
        const { was } = b;
        if (was.spare) continue;
        const s = homeward(b);
        if (s.v <= 0) continue;
        const size = b.at || !was.on ? mix(0.5, 1, s.v) : mix(0.7, 1, s.v);
        lay(was.on ?? square, s, was.w * size, was.h * size, blend(was.on ? PALE : [0.5, 0.75, 0.8], rgb(was.ink), smooth(homing / 0.4)), smooth(s.v * 3));
      }
    }

    bits(some, all, data, count);
  };
  if (calm) {
    // One picture, of the whale, that comes and goes.
    frame(4.9);
    stage.add(canvas);
    await stage.still(canvas);
    return;
  }
  frame(0);
  stage.add(canvas);
  let moved = false;
  await stage.run(END * 1000, (t) => {
    frame(t / 1000);
    if (!moved && t > 1000) { selector(squares)(0); moved = true; } // under there, where it'll be
  });
}

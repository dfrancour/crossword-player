// @ts-nocheck: from before these were typed (docs/wordmark.md)
// WOODBLOCK: the page is the block. A sheet of washi is laid over it and rubbed,
// and what's on the page comes through in black; then eight colors, each from a
// block of its own, light to dark, make it a print, with a great wave breaking
// over it. A letter for each block: its square is that block's color. Then the
// sheet is peeled off, and there's the page.

import { clamp, mix, smooth } from './motion.mjs';
import { colors, eachLetter, settled, visible } from './page.mjs';
import { NOISE, printer } from './webgl.mjs';

const INKS = [ // what each leaves of the paper's light; how much of its wood shows
  { ink: [0.13, 0.14, 0.2], grain: 0.1 }, // sumi, the lines
  { ink: [0.96, 0.8, 0.47], grain: 0.5 }, // ochre
  { ink: [0.95, 0.67, 0.56], grain: 0.6 }, // rose
  { ink: [0.7, 0.83, 0.86], grain: 0.6 }, // water
  { ink: [0.38, 0.59, 0.7], grain: 0.7 }, // blue
  { ink: [0.43, 0.53, 0.63], grain: 0.8 }, // slate
  { ink: [0.85, 0.27, 0.17], grain: 0.75 }, // vermilion
  { ink: [0.12, 0.25, 0.43], grain: 0.75 }, // Prussian blue
  { ink: [0.2, 0.33, 0.52], grain: 1 }, // and the sky's, wiped away to nothing
];

const [SUMI, OCHRE, ROSE, WATER, BLUE, SLATE, RED, PRUSSIAN, SKY] = INKS.keys();

// Washi: cream, cloudy, with long fibers in it.
const PAPER = `${NOISE}
float fiber(vec2 p, float a) {
  p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
  p.y += 14.0 * n(p * 0.012);
  float r = 1.0 - abs(n(p * vec2(0.016, 0.42)) - 0.5) * 2.0;
  return smoothstep(0.965, 1.0, r) * smoothstep(0.5, 0.75, n(p * vec2(0.02, 0.09) + 80.0));
}
void main() {
  vec2 p = uv * size;
  vec3 c = vec3(0.957, 0.925, 0.852);
  c *= 0.965 + 0.06 * fbm(p * 0.011) + 0.03 * (n(p * 0.9) - 0.5);
  c += 0.05 * (fiber(p, 0.35) + fiber(p + 300.0, 2.2)) - 0.075 * (fiber(p + 900.0, 1.1) + fiber(p + 70.0, 2.9));
  gl_FragColor = vec4(c, 1.0);
}`;

// One block's color, over what's printed already, as far as the baren has got.
const BLOCK = `${NOISE}
uniform sampler2D sheet, block;
uniform vec3 channel, ink;
uniform vec2 off;
uniform float seed, grain, rubbed;
float cut(vec2 p) { return dot(texture2D(block, p / size).rgb, channel); }
void main() {
  vec2 p = uv * size;
  // The knife wasn't quite true, nor was the paper laid quite right.
  vec2 q = p + off + (vec2(n(p * 0.09), n(p * 0.09 + 50.0)) - 0.5) * 1.3 + (vec2(n(p * 0.35 + 9.0), n(p * 0.35 + 90.0)) - 0.5) * 0.5;
  float m = cut(q);
  // Its wood.
  vec2 w = p + seed * vec2(391.0, 177.0);
  float ring = fract(w.y * 0.028 + 6.0 * n(w * vec2(0.0019, 0.0085)) + 0.9 * n(w * vec2(0.006, 0.05)));
  ring = smoothstep(0.0, 0.8, ring) * (1.0 - smoothstep(0.86, 1.0, ring));
  float pore = smoothstep(0.55, 0.9, n(w * vec2(0.035, 0.95)));
  float cloud = fbm(w * 0.016), speck = n(w * 0.8);
  float take = 1.0 - grain * (0.3 * ring + 0.13 * pore + 0.22 * (cloud - 0.35)) - 0.06 * speck;
  // Ink squeezed out to the edges of what's cut.
  float around = 0.25 * (cut(q + vec2(1.7, 0.0)) + cut(q - vec2(1.7, 0.0)) + cut(q + vec2(0.0, 1.7)) + cut(q - vec2(0.0, 1.7)));
  take += 0.3 * grain * clamp((m - around) * 2.0, 0.0, 1.0);
  // The baren goes to and fro across the sheet, and the ink takes on the
  // paper's high spots first.
  float lanes = 3.0, down = clamp((1.0 - uv.y) * lanes + 0.35 * (n(p * 0.012 + seed) - 0.5), 0.0, lanes - 0.01), lane = floor(down);
  float to = mod(lane + seed, 2.0) < 1.0 ? uv.x : 1.0 - uv.x;
  float when = (lane + 0.8 * to + 0.2 * fract(down)) / lanes;
  float past = (rubbed * 1.45 - when) / 0.45;
  float on = smoothstep(0.0, 0.35, past - 0.55 * (0.6 * speck + 0.4 * ring));
  vec3 c = texture2D(sheet, uv).rgb;
  gl_FragColor = vec4(c * mix(vec3(1.0), ink, clamp(m * take * on, 0.0, 1.0)), 1.0);
}`;

// The sheet, coming down onto the page or curling up off it, around a roll whose
// near side is at \`roll\`, along \`way\`. Past that there's only its shadow.
const CURL = `precision highp float;
varying vec2 uv;
uniform vec2 size, way;
uniform float roll, r;
uniform sampler2D sheet;
bool on(vec2 p) { return p.x >= 0.0 && p.y >= 0.0 && p.x <= size.x && p.y <= size.y; }
vec3 ink(vec2 p) { return texture2D(sheet, vec2(p.x, size.y - p.y) / size).rgb; }
// From behind: the paper, and what's printed showing through it.
vec3 back(vec2 p) { return mix(vec3(0.93, 0.895, 0.82), ink(p), 0.2); }
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float s = dot(p, way), past = s - roll;
  vec2 flat_ = p - way * s;
  vec4 c = vec4(0.0);
  if (past <= 0.0) {
    vec2 over = flat_ + way * (roll + 3.14159 * r - past);
    if (on(over)) c = vec4(back(over) * 0.97, 1.0);
    else {
      vec2 edge = clamp(over, vec2(0.0), size) - over;
      c = vec4(ink(p) * (1.0 - 0.3 * exp(-length(edge) / (r * 0.35))), 1.0);
    }
  } else {
    float a = past < r ? asin(past / r) : 0.0;
    vec2 over = flat_ + way * (roll + r * (3.14159 - a)), under = flat_ + way * (roll + r * a);
    if (past < r && on(over)) c = vec4(back(over) * (0.62 + 0.42 * cos(a - 0.45)), 1.0);
    else if (past < r && on(under)) c = vec4(ink(under) * (0.55 + 0.45 * cos(a)), 1.0);
    else c = vec4(0.0, 0.0, 0.0, 0.34 * exp(-max(0.0, past - r * 0.8) / (r * 0.4)));
  }
  gl_FragColor = c;
}`;

// The nine blocks, cut: three drawings, a block in each one's red, green and blue.
function carve(W, H, dpr, { mark, letters }) {
  const planks = [0, 1, 2].map(() => {
    const el = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) });
    const g = el.getContext('2d', { alpha: false });
    g.scale(dpr, dpr);
    g.lineCap = g.lineJoin = 'round';
    return g;
  });
  const shade = (k, v) => `rgb(${[0, 1, 2].map((i) => (i === k % 3 ? Math.round(v * 255) : 0)).join(' ')})`;
  // `how` draws with what it's given: in block k, this strongly (or running
  // through these, [where, how strongly], from one point to another); or cut out
  // of every block, so that what goes there next is all there is.
  const ink = (k, how, v = 1) => {
    const g = planks[Math.floor(k / 3)];
    g.globalCompositeOperation = 'lighter';
    if (typeof v === 'number') g.fillStyle = shade(k, v);
    else {
      const run = g.createLinearGradient(...v.from, ...v.to);
      for (const [at, much] of v.stops) run.addColorStop(at, shade(k, much));
      g.fillStyle = run;
    }
    g.strokeStyle = g.fillStyle;
    how(g);
  };
  const clear = (how) => { for (const g of planks) { g.globalCompositeOperation = 'source-over'; g.fillStyle = g.strokeStyle = '#000'; how(g); } };
  const fill = (path) => (g) => g.fill(path);
  const line = (path, width) => (g) => { g.lineWidth = width; g.stroke(path); };

  // A smooth line through these, as n points; and shapes from points.
  const through = (pts, n = 60) => Array.from({ length: n + 1 }, (_, j) => {
    const t = (j / n) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(t)), f = t - i;
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
  });
  const shape = (pts, path = new Path2D()) => { pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); return path; };
  const along = (pts) => { const path = new Path2D(); pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); return path; };
  // A line that swells and thins, as one cut on both sides does.
  const swell = (pts, width, path = new Path2D()) => {
    const side = (s) => pts.map(([x, y], i) => {
      const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1;
      const w = s * width * 0.5 * Math.sin(Math.PI * (0.04 + 0.92 * (i / (pts.length - 1)))) ** 0.7;
      return [x - ((by - ay) / l) * w, y + ((bx - ax) / l) * w];
    });
    return shape([...side(1), ...side(-1).reverse()], path);
  };

  const wide = W > 700;
  const M = wide ? 18 : 9; // the sheet's margin
  const column = document.querySelector('.hero').getBoundingClientRect();
  const frame = new Path2D();
  frame.rect(M, M, W - 2 * M, H - 2 * M);
  for (const g of planks) { g.save(); g.clip(frame); }

  // Small things stay off the page's words and pictures.
  const taken = visible('.home :is(.row-title, .row-detail, .went, h2, .shelf-more, .thumb, .row-state, .upload)').map((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    return (el.matches('.thumb, .row-state') ? el : words).getBoundingClientRect();
  });
  const free = (x, y, by) => !taken.some((r) => x > r.left - by && x < r.right + by && y > r.top - by && y < r.bottom + by);

  // ---- the sky ----
  const sea = H * (wide ? 0.74 : 0.85); // where it ends
  ink(SKY, fill(frame), { from: [0, M], to: [0, sea * 0.5], stops: [[0, 1], [0.12, 0.86], [0.4, 0.34], [0.7, 0.09], [1, 0]] });
  ink(ROSE, fill(frame), { from: [0, sea * 0.42], to: [0, sea], stops: [[0, 0], [0.5, 0.2], [1, 0.8]] });
  ink(OCHRE, fill(frame), { from: [0, sea * 0.25], to: [0, sea], stops: [[0, 0], [0.6, 0.34], [1, 0.6]] });

  const sun = wide ? { x: Math.min(W - M - 130, (column.right + W) / 2 + 20), y: H * 0.33, r: Math.min(H * 0.125, 130) } : { x: W * 0.74, y: H * 0.475, r: W * 0.17 };
  const disc = new Path2D();
  disc.arc(sun.x, sun.y, sun.r, 0, 2 * Math.PI);
  clear(fill(disc));
  ink(RED, fill(disc), { from: [0, sun.y - sun.r], to: [0, sun.y + sun.r], stops: [[0, 1], [0.55, 0.95], [1, 0.62]] });

  // Mist, in long bars with round ends, one over another.
  const mist = (bars) => {
    const all = new Path2D();
    for (const [x, y, w, h] of bars) all.roundRect(x, y, w, h, h / 2);
    ink(SUMI, line(all, 2.4), 0.55);
    clear(fill(all));
    for (const [x, y, w, h] of bars) {
      const p = new Path2D();
      p.roundRect(x, y, w, h, h / 2);
      ink(ROSE, fill(p), { from: [0, y], to: [0, y + h], stops: [[0, 0.02], [1, 0.3]] });
    }
  };
  const b = sun.r * 0.17;
  mist([[sun.x - sun.r * 1.9, sun.y + sun.r * 0.3, sun.r * 2.5, b], [sun.x - sun.r * 1.1, sun.y + sun.r * 0.3 + b, sun.r * 3, b], [sun.x - sun.r * 0.5, sun.y + sun.r * 0.3 + 2 * b, sun.r * 1.5, b]]);
  if (column.left > 200) mist([[M - 40, H * 0.2, column.left * 0.62, 20], [M - 40, H * 0.2 + 20, column.left * 0.4, 20], [M + 60, H * 0.2 - 20, column.left * 0.3, 20]]);

  // Plovers.
  for (const [x, y, s, t] of [[-1.95, -0.62, 1, -0.2], [-1.5, -0.95, 0.8, 0.1], [-1.42, -0.42, 0.75, -0.05], [-2.35, -0.98, 0.62, 0.15], [-1.02, -1.18, 0.6, -0.25]]) {
    const k = Math.max(9, sun.r * 0.17) * s, at = [sun.x + x * sun.r, sun.y + y * sun.r], turn = ([a, b]) => [at[0] + (a * Math.cos(t) - b * Math.sin(t)) * k, at[1] + (a * Math.sin(t) + b * Math.cos(t)) * k];
    if (!free(...at, k * 1.5)) continue;
    for (const wing of [[[-1.25, -0.35], [-0.6, -0.55], [0, 0.1]], [[0, 0.1], [0.45, -0.75], [1.2, -0.7]]]) ink(SUMI, fill(swell(through(wing.map(turn), 14), k * 0.3)));
    ink(SUMI, fill(swell([[-0.35, 0.2], [0, 0.16], [0.5, 0.02]].map(turn), k * 0.42)));
  }

  // Mount Fuji.
  const f = wide ? { x: sun.x - 30, y: sea - H * 0.2, w: H * 0.42 } : { x: W * 0.7, y: sea - H * 0.1, w: W * 0.42 };
  for (const el of visible('.home .thumb')) { // its top clear of the pictures, if there's the room
    const r = el.getBoundingClientRect();
    if (r.right > f.x - 30 && r.left < f.x + 30 && r.bottom + 12 < sea - 40) f.y = Math.max(f.y, r.bottom + 12);
  }
  const tall = sea - f.y + 4;
  const slope = (side) => through([[0.055, 0], [0.13, 0.17], [0.25, 0.42], [0.45, 0.7], [0.72, 0.89], [1.1, 1]].map(([x, y]) => [f.x + side * x * f.w, f.y + y * tall]), 40);
  const left = slope(-1), right = slope(1);
  const lip = [[-0.02, 0.022], [0.012, -0.012], [0.03, 0.016]].map(([x, y]) => [f.x + x * f.w, f.y + y * tall]);
  const fuji = shape([...left.toReversed(), ...lip, ...right]);
  clear(fill(fuji));
  ink(SLATE, fill(fuji), { from: [0, f.y], to: [0, sea], stops: [[0, 1], [0.5, 0.85], [1, 0.2]] });
  ink(ROSE, fill(fuji), { from: [0, f.y + tall * 0.5], to: [0, sea], stops: [[0, 0], [1, 0.5]] });
  // Its snow, running down in points.
  const snow = [];
  const reach = 0.46, across = 9;
  const edge = (side, v) => side[Math.round(v * 40)];
  for (let i = 0; i <= across * 2; i++) {
    const v = i / (across * 2), low = i % 2 === 0;
    const deep = low ? reach * (0.92 + 0.34 * Math.sin(i * 2.4)) : reach * (0.42 + 0.16 * Math.sin(i * 1.7));
    const at = Math.min(0.99, deep) * 0.62;
    const [lx, ly] = edge(left, at), [rx] = edge(right, at);
    snow.push([mix(lx, rx, v), ly]);
  }
  const cap = shape([...left.slice(0, Math.round(reach * 0.6 * 40)).reverse(), ...lip, ...right.slice(0, Math.round(reach * 0.6 * 40)), ...snow.toReversed()]);
  clear(fill(cap));
  ink(SUMI, fill(swell(left, 2.2)));
  ink(SUMI, fill(swell(right, 2.2)));
  ink(SUMI, line(along([left[0], ...lip, right[0]]), 1.4));

  // ---- the page ----
  carvePage({ ink, clear, fill, line, along, mark, letters });

  // ---- the sea, over all that ----
  const u = Math.min((H * 0.86) / 1000, (W * (wide ? 0.64 : 0.78)) / 700); // the wave's own measure
  const X = Math.max(M - 40 * u, column.left - 690 * u), Y = H - 1000 * u;
  const put = (pts) => pts.map(([x, y]) => [X + x * u, Y + y * u]);
  const pen = Math.max(1.5, 3 * u); // the thickest line

  // Foam: claws, and what else is white with them, outlined as one.
  let seed = 7;
  const chance = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); }; // the same print every time
  let claws = [], shades = [], creases = [];
  const claw = ([x, y], heading, length, width, bend, deep = 0) => {
    const n = 12, spine = [];
    let a = heading, px = x, py = y;
    for (let i = 0; i <= n; i++) {
      spine.push([px, py, a]);
      a += (bend / n) * (0.4 + 1.2 * (i / n));
      px += (Math.cos(a) * length) / n; py += (Math.sin(a) * length) / n;
    }
    const side = (s, of = 1, shift = 0) => spine.map(([sx, sy, sa], i) => {
      const w = width * (s * of + shift) * (1 - (i / n) ** 1.6);
      return [sx - Math.sin(sa) * w, sy + Math.cos(sa) * w];
    });
    claws.push([...side(1), ...side(-1).reverse()]);
    const under = Math.sign(bend) || 1;
    shades.push([...side(under, 0.85), ...side(under, 0.25).reverse()].slice(1));
    if (length > 26 * u) creases.push(side(-under, 0.3).slice(2, 10));
    if (deep < 2) for (const at of deep ? [4, 7] : [2, 5, 8]) {
      const [sx, sy, sa] = spine[at];
      claw([sx, sy], sa - under * chance(0.75, 1.15), length * chance(0.4, 0.55), width * 0.5, bend * 1.15, deep + 1);
    }
  };
  const froth = (others) => {
    const fingers = new Path2D(), dim = new Path2D(), all = [...others, fingers];
    claws.forEach((c) => shape(c, fingers));
    shades.forEach((c) => shape(c, dim));
    for (const p of all) ink(SUMI, line(p, pen * 1.5));
    for (const p of all) clear(fill(p));
    ink(WATER, fill(dim), 0.9);
    creases.forEach((c) => ink(SUMI, fill(swell(c, pen * 0.55))));
    claws = []; shades = []; creases = [];
  };
  const heads = (pts, size) => { // round ones, along a line
    const p = new Path2D();
    pts.forEach(([x, y], i) => {
      const r = chance(0.6, 1) * size(i / (pts.length - 1)) * u;
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, 2 * Math.PI);
    });
    return p;
  };

  const swellOf = (pts, deepTo, colors, lines) => { // a swell far off or near: its top edge, down to there
    const top = through(pts, 90);
    const body = shape([...top, [pts.at(-1)[0], deepTo], [pts[0][0], deepTo]]);
    clear(fill(body));
    for (const [k, v] of colors) ink(k, fill(body), typeof v === 'number' ? v : { from: [0, Math.min(...pts.map((p) => p[1]))], to: [0, deepTo], stops: v });
    for (let i = 1; i <= lines.n; i++) {
      const v = i / (lines.n + 1);
      const row = top.map(([x, y], j) => [x, mix(y, deepTo, v ** 1.15) + Math.sin(j * 0.33 + i * 1.9) * lines.sway * (1 - v)]);
      const from = Math.floor(((i * 0.37) % 1) * 34), to = Math.min(90, from + 38 + ((i * 17) % 30));
      ink(lines.k, fill(swell(row.slice(from, to), lines.w)));
    }
    ink(SUMI, fill(swell(top, pen * 0.8)));
  };
  swellOf([[-10, sea], [W * 0.3, sea - 1], [W * 0.6, sea + 1], [W + 10, sea]], H, [[WATER, 0.8], [BLUE, [[0, 0.65], [0.3, 0.1], [1, 0]]]], { n: 9, k: BLUE, w: 3.4 * Math.max(0.7, u), sway: 1.5 });
  const D = H - sea;
  swellOf([[-10, sea + D * 0.3], [W * 0.35, sea + D * 0.42], [W * 0.62, sea + D * 0.24], [W * 0.82, sea + D * 0.3], [W + 10, sea + D * 0.2]], H, [[WATER, 1], [BLUE, [[0, 0.95], [1, 0.4]]]], { n: 5, k: PRUSSIAN, w: 7 * Math.max(0.6, u), sway: 4 });

  // A boat in the trough, a puzzle for its sail.
  {
    const c = Math.max(11, 27 * u), x = wide ? Math.min(W * 0.62, column.right - 130) : W * 0.64, y = sea + D * 0.3;
    const at = (list) => list.map(([a, b]) => { const t = -0.09; return [x + (a * Math.cos(t) - b * Math.sin(t)) * c, y + (a * Math.sin(t) + b * Math.cos(t)) * c]; });
    const mast = along(at([[0.1, 0.2], [0.1, -4.3]]));
    ink(SUMI, line(mast, Math.max(1.4, c * 0.12)));
    for (let k = 0; k < 9; k++) {
      const i = k % 3, j = Math.floor(k / 3), belly = (v) => 0.22 * Math.sin((v / 3) * Math.PI);
      const sq = shape(at([[i - 1.4 + belly(j), j - 4], [i - 0.4 + belly(j), j - 4], [i - 0.4 + belly(j + 1), j - 3], [i - 1.4 + belly(j + 1), j - 3]]));
      ink(SUMI, line(sq, 2.4));
      clear(fill(sq));
      ink(SUMI, line(sq, 0.8));
      if (k === 0) ink(OCHRE, fill(sq));
      if (k === 2 || k === 6) ink(PRUSSIAN, fill(sq));
    }
    const hull = shape(at([...through([[-2.9, -0.75], [-2.1, 0.02], [0, 0.22], [1.9, -0.05], [3.1, -0.95]], 20), ...through([[2.7, 0.3], [1.9, 1.15], [0, 1.4], [-2, 1.1], [-2.9, -0.75]], 20)]));
    ink(SUMI, line(hull, 2.4));
    clear(fill(hull));
    ink(OCHRE, fill(hull));
    ink(SLATE, fill(hull), { from: [0, y - c * 0.2], to: [0, y + c], stops: [[0, 0], [1, 0.9]] });
    // The water it's in.
    const wash = through(at([[-3.5, 1.12], [-2.2, 0.82], [-0.6, 1.08], [1, 0.8], [2.3, 1.05], [3.6, 0.82]]), 30);
    const over = shape([...wash, ...at([[2.2, 1.35], [0, 1.6], [-2.2, 1.45]])]);
    clear(fill(over));
    ink(WATER, fill(over));
    ink(BLUE, fill(over), 0.9);
    ink(SUMI, fill(swell(wash, pen * 0.7)));
  }

  // The great wave: its back, then its face, between the line of its hollow and
  // the line of its crest, both from the trough up and over to the tip.
  const back = put(through([[250, 150], [90, 270], [-120, 500], [-420, 690], [-900, 800], [-1700, 840], [-2600, 850]]));
  const behind = shape([...back, [-10 - W, H + 5], put([[110, 1040]])[0]]);
  clear(fill(behind));
  ink(WATER, fill(behind));
  ink(BLUE, fill(behind), { from: put([[0, 200]])[0], to: put([[0, 1000]])[0], stops: [[0, 1], [1, 0.55]] });
  ink(PRUSSIAN, fill(behind), { from: put([[0, 480]])[0], to: put([[0, 1000]])[0], stops: [[0, 0], [1, 0.75]] });
  for (let i = 1; i < 9; i++) ink(i % 2 ? PRUSSIAN : SUMI, fill(swell(back.map(([x, y], j) => [x + i * 7 * u, y + (i * (34 + j * 0.35) + Math.sin(j * 0.3 + i) * 5) * u]).slice(2 + i, 60 - ((i * 7) % 20)), (i % 2 ? 11 : 2.5) * u)));
  ink(SUMI, fill(swell(back, pen)));

  const N = 100;
  const hollow = put(through([[1250, 1010], [960, 985], [690, 930], [480, 830], [355, 690], [315, 545], [345, 415], [430, 325], [540, 300], [628, 345]], N));
  const crest = put(through([[900, 1260], [420, 1210], [90, 1050], [-60, 840], [-70, 610], [10, 400], [150, 230], [330, 140], [510, 150], [640, 260], [668, 372]], N));
  const between = (v, j) => [mix(hollow[j][0], crest[j][0], v), mix(hollow[j][1], crest[j][1], v)];
  const face = shape([...hollow, ...crest.toReversed()]);
  clear(fill(face));
  ink(WATER, fill(face));
  // Bands that run up it and draw together at the top.
  const band = (k, v, w, from = 0, to = N) => {
    const js = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const half = (j) => (w / 2) * Math.sin(Math.PI * mix(0.05, 0.95, (j - from) / (to - from))) ** 0.6;
    ink(k, fill(shape([...js.map((j) => between(v - half(j), j)), ...js.toReversed().map((j) => between(v + half(j), j))])));
  };
  [[0.16, 0.085, 4, 86], [0.33, 0.1, 0, 90], [0.52, 0.12, 0, 88], [0.71, 0.11, 2, 80], [0.89, 0.1, 5, 74]].forEach(([v, w, from, to]) => { band(PRUSSIAN, v, w, from, to); band(BLUE, v + w * 0.72, w * 0.4, from + 4, to - 6); });
  [0.045, 0.245, 0.43, 0.61, 0.8].forEach((v) => band(SUMI, v, 0.006, 8, 84));
  ink(SUMI, fill(swell(hollow, pen)));

  // Its foam: a cap along the crest, breaking into claws.
  // Where the foam ends on the face, from halfway up the crest to its tip.
  const rim = [];
  for (let j = 46; j <= N; j++) rim.push(between(mix(0.93, 0.1, ((j - 46) / (N - 46)) ** 1.25), j));
  const foam = [...crest.slice(46), ...rim.toReversed()];
  for (let i = 1; i < rim.length; i += 3) {
    const v = i / rim.length, [ax, ay] = rim[Math.max(0, i - 2)], [bx, by] = rim[Math.min(rim.length - 1, i + 2)];
    const heading = Math.atan2(by - ay, bx - ax) + mix(1.15, 0.7, v) + chance(-0.15, 0.15);
    const from = [rim[i][0] - Math.cos(heading) * 16 * u, rim[i][1] - Math.sin(heading) * 16 * u]; // rooted in it
    claw(from, heading, mix(44, 122, v) * chance(0.8, 1.2) * u, mix(15, 24, v) * u, mix(0.9, 1.5, v));
  }
  for (let i = 0; i < 5; i++) claw(crest[N - 14 + i * 3], mix(0.1, 1.2, i / 4), mix(74, 112, i / 4) * u, 21 * u, 1.5);
  froth([shape(foam), heads(crest.slice(44).filter((_, i) => i % 2 === 0), (v) => 12 + 8 * v)]);
  // The cap's own folds.
  for (let i = 0; i < 9; i++) {
    const v = 0.12 + i * 0.09, from = 50 + i * 2, to = N - 4 - (i % 3) * 5;
    const row = [];
    for (let j = from; j <= to; j++) { const t = (j - 46) / (N - 46), low = mix(0.93, 0.1, t ** 1.25); row.push(between(mix(1, low, v), j)); }
    ink(i % 2 ? WATER : SUMI, fill(swell(row, (i % 2 ? 9 : 2) * u)));
  }

  // Spray.
  for (let i = 0; i < 90; i++) {
    const j = Math.round(chance(52, N)), [x, y] = crest[j];
    const out = chance(16, 150) * u * chance(0.4, 1), a = chance(-1.9, 0.5);
    const drop = new Path2D(), r = chance(1.4, 5.2) * Math.max(0.6, u), at = [x + Math.cos(a) * out, y + Math.sin(a) * out];
    if (!free(...at, r + 1)) continue;
    drop.arc(...at, r, 0, 2 * Math.PI);
    ink(SUMI, line(drop, 1.6), 0.9);
    clear(fill(drop));
  }

  // A nearer swell, across the bottom, just breaking.
  const top = wide ? 0.85 : 0.8, tallest = (wide ? 185 : 150) * u;
  const peak = W * top, near = through([[-10, H - 60 * u], [peak * 0.32, H - 38 * u], [peak * 0.62, H - 62 * u], [peak * 0.86, H - tallest * 0.66], [peak, H - tallest], [mix(peak, W + 60, 0.4), H - tallest * 0.7], [W + 60, H - tallest * 0.4]], 90);
  const front = shape([...near, [W + 60, H + 5], [-10, H + 5]]);
  clear(fill(front));
  ink(WATER, fill(front));
  ink(BLUE, fill(front), { from: [0, H - tallest], to: [0, H], stops: [[0, 0.1], [1, 0.8]] });
  for (let i = 0; i < 6; i++) {
    const row = near.map(([x, y], j) => [x, y + (24 + i * 33 + Math.sin(j * 0.25 + i * 2) * 4) * u]);
    ink(PRUSSIAN, fill(swell(row.slice(4 + ((i * 11) % 17), 90 - ((i * 7) % 13)), 21 * u)));
  }
  ink(SUMI, fill(swell(near, pen)));
  // Its foam, a peak of it, thrown forward and running down behind.
  const brink = near.slice(51, 71), steep = (v) => Math.exp(-(((v - 0.42) / 0.27) ** 2));
  [0.08, 0.17, 0.27, 0.37, 0.48, 0.6, 0.73, 0.86].forEach((v, i) => {
    const [x, y] = brink[Math.round(v * 19)];
    claw([x + 9 * u, y + 2 * u], mix(2.75, 1.75, v) + chance(-0.12, 0.12), (20 + 66 * steep(v)) * (i % 2 ? 0.72 : 1.1) * u, (7 + 13 * steep(v)) * u, -1.25);
  });
  froth([heads(brink, (v) => 3 + 12 * steep(v))]);

  // The artist's seal: the site's own picture.
  const stamp = wide ? 30 : 21, sx = W - M - stamp - 12, sy = H - M - stamp - 12, seal = new Path2D(), rules = new Path2D();
  seal.roundRect(sx, sy, stamp, stamp, 2);
  for (const v of [1, 2]) {
    rules.moveTo(sx + (v * stamp) / 3, sy + 3); rules.lineTo(sx + (v * stamp) / 3, sy + stamp - 3);
    rules.moveTo(sx + 3, sy + (v * stamp) / 3); rules.lineTo(sx + stamp - 3, sy + (v * stamp) / 3);
  }
  rules.rect(sx + 3, sy + 3, stamp - 6, stamp - 6);
  clear(fill(seal));
  ink(RED, fill(seal));
  clear(line(rules, 1.2));

  for (const g of planks) g.restore();
  ink(SUMI, line(frame, 1.6));
  return planks.map((g) => g.canvas);
}

// What's on the page, as it's laid out, for the blocks: its type and its lines
// in black, its buttons in red, its pictures in blue, and the wordmark.
function carvePage({ ink, clear, fill, line, along, mark, letters }) {
  const box = (r, by = 0) => { const p = new Path2D(); p.rect(r.left - by, r.top - by, r.width + 2 * by, r.height + 2 * by); return p; };
  for (const el of visible('.home > .shelf')) {
    const r = el.getBoundingClientRect();
    ink(SUMI, line(along([[r.left, r.top + 0.5], [r.right, r.top + 0.5]]), 1.2), 0.8);
  }
  const pressed = visible('.lead .row-state, .home .btn').filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)');
  for (const el of pressed) {
    const p = box(el.getBoundingClientRect());
    clear(fill(p));
    ink(RED, fill(p));
  }
  // Each solver's color, on their squares of a solved one and by their name; what
  // nobody solved is a little gray.
  const by = (of, how) => { const [n] = of.match(/\d/) ?? []; if (n) ink([WATER, OCHRE, SLATE, ROSE][n % 4], how); else ink(SUMI, how, 0.25); };
  for (const el of visible('.home .thumb.solved rect')) by(el.getAttribute('class'), fill(box(el.getBoundingClientRect())));
  for (const el of visible('.home .key i')) by(el.style.getPropertyValue('--pc'), fill(box(el.getBoundingClientRect())));
  for (const el of visible('.home .thumb:not(.solved)')) {
    const p = box(el.getBoundingClientRect(), 0.75);
    ink(SUMI, line(p, 2.4));
    clear(fill(p));
    for (const sq of el.querySelectorAll('rect[class]')) ink(sq.matches('.b') ? PRUSSIAN : WATER, fill(box(sq.getBoundingClientRect())));
  }
  for (const el of visible('.home svg.icon')) {
    const r = el.getBoundingClientRect(), k = r.width / 24;
    for (const d of el.querySelectorAll('path')) {
      const p = new Path2D();
      p.addPath(new Path2D(d.getAttribute('d')), new DOMMatrix([k, 0, 0, k, r.left, r.top]));
      ink(SUMI, line(p, 1.6));
    }
  }
  // Letter by letter, where the page has them.
  eachLetter(({ ch, look, el, r }) => {
    const type = (g) => {
      g.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      g.textAlign = 'left';
      g.fillText(ch, r.left, r.top + g.measureText('H').fontBoundingBoxAscent);
    };
    if (pressed.some((b) => b.contains(el))) clear(type); else ink(SUMI, type);
  });
  // The wordmark: a square to each block, in its color.
  const look = getComputedStyle(mark);
  letters.forEach((b, k) => {
    const r = b.parentElement.getBoundingClientRect(), size = parseFloat(look.fontSize);
    ink(k, fill(box(r)));
    const set = (g) => {
      g.font = `${look.fontWeight} ${size}px ${look.fontFamily}`;
      g.textAlign = 'center';
      const at = b.getBoundingClientRect(), m = g.measureText('H');
      g.fillText(b.textContent, r.left + r.width / 2, at.top + at.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
    };
    if ([OCHRE, ROSE, WATER].includes(k)) ink(SUMI, set); else clear(set);
  });
}

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, letters, calm }) {
  await settled();
  const { canvas, W, H, dpr, program, texture, draw, sheet } = printer(stage, { most: 6e6 });
  const [paper, block, curl] = [PAPER, BLOCK, CURL].map((text) => program(text));
  const planks = carve(W, H, dpr, { mark, letters }).map((c) => texture(c));
  let now = sheet(), next = sheet();
  draw(paper, {}, now);
  // One block's worth, `rubbed` of the way over the sheet.
  const press = (k, rubbed) => draw(block, {
    sheet: now.face, block: planks[Math.floor(k / 3)], channel: [0, 1, 2].map((i) => Number(i === k % 3)),
    ink: INKS[k].ink, grain: INKS[k].grain, seed: k, off: k ? [Math.sin(k * 2.4) * 0.9, Math.cos(k * 1.7) * 0.9] : [0, 0], rubbed,
  }, next);
  const turn = () => { [now, next] = [next, now]; };
  const FLAT = { way: [1, 0], roll: 1e5, r: 1 };
  // How far the sheet is laid, of the way from one corner to the other.
  const lay = (v, angle) => {
    const way = [Math.cos(angle), Math.sin(angle)], r = Math.min(W, H) * 0.13, far = W * way[0] + H * way[1];
    draw(curl, { sheet: now.face, way, r, roll: -r * 2.2 + v * (far + r * 2.2) });
  };
  if (calm) {
    INKS.forEach((_, k) => { press(k, 1); turn(); });
    draw(curl, { sheet: now.face, ...FLAT });
    stage.add(canvas);
    await stage.still(canvas);
    return;
  }
  lay(0, 1.2);
  stage.add(canvas);
  await stage.run(850, (t) => lay(smooth(t / 850), 1.2));
  for (const k of INKS.keys()) {
    const ms = k === SUMI ? 1000 : k === SKY ? 800 : 420;
    await stage.run(ms, (t) => { press(k, t / ms); draw(curl, { sheet: next.face, ...FLAT }); });
    turn();
    await stage.wait(k === SUMI ? 200 : 40);
  }
  await stage.wait(3400);
  await stage.run(1150, (t) => lay(1 - smooth(t / 1150), 0.8));
}

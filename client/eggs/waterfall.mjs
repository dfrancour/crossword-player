// @ts-nocheck: from before these were typed (docs/wordmark.md)
// WATERFALL: water comes down over the page, in flat bands, and parts round the
// pointer or a finger. There's a cave behind it.

import { anyLetter, mix, rand, smooth, spring } from './motion.mjs';
import { colors, selector, settled } from './page.mjs';
import { NOISE, printer } from './webgl.mjs';

const FALL = `${NOISE}
uniform float time, pour, dry, open, wide, behind, dim;
uniform vec2 hand, chest;
uniform sampler2D cave;
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float lane = n(vec2(p.x / 38.0, 3.0)) * 0.7 + n(vec2(p.x / 11.0, 9.0)) * 0.3;
  // Where it's parted: round over the hand, and closing again below it.
  vec2 d = p - hand;
  float r = wide * open;
  float gap = d.y < 0.0 ? sqrt(max(0.0, r * r - d.y * d.y)) : r * (1.0 + 0.12 * d.y / wide) * (1.0 - smoothstep(wide * 1.5, wide * 4.2, d.y));
  gap = d.y < -r ? -20.0 : gap + (n(vec2(d.y / 16.0 - time * 9.0, sign(d.x) * 7.0 + 30.0)) - 0.5) * 11.0 * smoothstep(0.0, 24.0, gap);
  float parted = smoothstep(0.0, 24.0, gap), past = abs(d.x) - gap + 1.0 - parted;
  // The water it pushed aside runs along the edge.
  float x = p.x + sign(d.x) * 26.0 * parted * exp(-max(past, 0.0) / 34.0);
  float a = n(vec2(x / 30.0, p.y / 260.0 - time * 2.3)), b = n(vec2(x / 9.0 + 50.0, p.y / 150.0 - time * 3.5)), c = n(vec2(x / 4.5 + 90.0, p.y / 210.0 - time * 4.6));
  float v = a * 0.5 + b * 0.33 + c * 0.17;
  vec3 deep = vec3(0.10, 0.38, 0.62), mid = vec3(0.20, 0.54, 0.77), pale = vec3(0.50, 0.79, 0.91), foam = vec3(0.94, 0.985, 1.0);
  float soft = 0.012;
  vec3 col = mix(deep, mid, smoothstep(0.40 - soft, 0.40 + soft, v));
  col = mix(col, pale, smoothstep(0.55 - soft, 0.55 + soft, v));
  col = mix(col, foam, smoothstep(0.665 - soft, 0.665 + soft, v));
  // Foam along the parting, and in a bank at the foot.
  float edge = 5.0 + 9.0 * n(vec2(p.y / 20.0 - time * 7.0, sign(d.x) * 5.0));
  col = mix(col, foam, 1.0 - smoothstep(edge * parted - 1.0, edge * parted + 1.0, past));
  float foot = size.y - 34.0 - 46.0 * n(vec2(p.x / 60.0, time * 0.9)) - 22.0 * n(vec2(p.x / 21.0 + 8.0, time * 1.8));
  col = mix(col, vec3(0.78, 0.92, 0.97), smoothstep(foot - 17.0, foot - 15.5, p.y));
  col = mix(col, foam, smoothstep(foot - 1.0, foot + 1.0, p.y));
  // Now and then, a glint through it.
  vec2 g = abs(p - chest);
  float star = max(0.0, 1.0 - (pow(g.x / 26.0, 0.55) + pow(g.y / 26.0, 0.55)));
  col = mix(col, vec3(1.0, 0.86, 0.42), smoothstep(0.0, 0.05, star * pow(max(0.0, sin(time * 1.7)), 14.0)) * behind);
  col *= dim;
  // Down over the page, and off it again.
  float front = pour * (size.y + 420.0) - 40.0 - 330.0 * lane, tail = dry * (size.y + 420.0) - 40.0 - 330.0 * lane;
  float wet = smoothstep(front + 1.0, front - 1.0, p.y) * smoothstep(tail - 1.0, tail + 1.0, p.y);
  col = mix(col, foam * dim, smoothstep(front - 26.0, front - 24.0, p.y) + 1.0 - smoothstep(tail + 24.0, tail + 26.0, p.y));
  float shut = smoothstep(-0.8, 0.8, past);
  vec4 back = vec4(texture2D(cave, uv).rgb, 1.0) * behind;
  back.rgb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 26.0, -past)); // in the water's shadow, at its edge
  gl_FragColor = mix(back, vec4(col, 1.0), shut) * wet;
}`;

// The chest, of the board's squares, its hinge at 0, 0. The lid is on its own.
function chestArt(c, s, part, look) {
  const sq = (x, y, fill) => { c.fillStyle = fill; c.fillRect(x * s, y * s, s, s); c.strokeStyle = '#120a18'; c.lineWidth = Math.max(1, s * 0.05); c.strokeRect(x * s, y * s, s, s); };
  const rows = part === 'lid' ? [-2, -1] : [0, 1, 2];
  for (const y of rows) for (let x = -3; x < 4; x++) {
    if (y === -2 && Math.abs(x) === 3) continue;
    const gold = Math.abs(x) === 2 || (part === 'lid' ? y === -1 && x === 0 : false);
    sq(x - 0.5, y, gold ? look.gold : (y === -2 || y === 0 ? look.light : look.wood));
  }
  if (part === 'lid') return;
  sq(-0.5, 0, look.gold);
  c.fillStyle = '#120a18';
  c.beginPath(); c.arc(0, s * 0.4, s * 0.14, 0, 7); c.fill(); c.fillRect(-s * 0.06, s * 0.42, s * 0.12, s * 0.33);
}

function caveArt(W, H, dpr, at, s, look, chest = true) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) }), c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  c.fillStyle = '#0d1a26'; c.fillRect(0, 0, W, H);
  // Rock in three depths, in steps, as the squares are.
  const q = s * 1.5, seeded = (i, k) => { const v = Math.sin(i * 12.9 + k * 78.2) * 43758.5; return v - Math.floor(v); };
  [['#14283a', 0.2], ['#1b3448', 0.13], ['#24435a', 0.07]].forEach(([fill, deep], k) => {
    c.fillStyle = fill;
    for (let x = 0, i = 0; x < W; x += q, i++) {
      const side = Math.abs(x + q / 2 - at.x) / W;
      const down = H * deep * (0.6 + 1.7 * side) + q * Math.floor(seeded(i, k) * 3);
      c.fillRect(x, 0, q + 0.5, Math.round(down / q) * q);
    }
  });
  const floor = at.y + s * 3;
  c.fillStyle = '#1b3448'; c.fillRect(0, floor, W, H);
  c.fillStyle = '#24435a'; c.fillRect(at.x - s * 7, floor, s * 14, H);
  c.fillStyle = '#2f546d'; c.fillRect(at.x - s * 7, floor, s * 14, s * 0.35); c.fillRect(at.x - s * 5.5, floor + s * 1.6, s * 11, s * 0.3);
  // A shaft of light on it.
  const light = c.createLinearGradient(0, 0, 0, floor);
  light.addColorStop(0, 'rgb(255 236 170 / 0)'); light.addColorStop(0.45, 'rgb(255 236 170 / 0.1)'); light.addColorStop(1, 'rgb(255 236 170 / 0.24)');
  c.fillStyle = light;
  c.beginPath(); c.moveTo(at.x - s * 1.5, 0); c.lineTo(at.x + s * 1.5, 0); c.lineTo(at.x + s * 5, floor); c.lineTo(at.x - s * 5, floor); c.fill();
  if (chest) { c.translate(at.x, at.y); chestArt(c, s, 'box', look); chestArt(c, s, 'lid', look); }
  return canvas;
}

// For as long as someone's still looking about: until nothing has moved for a
// while, but no less than the one and no more than the other. Or until Escape.
async function lingering(stage, least, idle, most, until) {
  const start = performance.now();
  let last = start, left = false;
  addEventListener('keydown', (e) => { left ||= e.key === 'Escape'; }, { signal: stage.signal });
  stage.follow(() => { last = performance.now(); });
  for (;;) {
    await stage.wait(100);
    const now = performance.now();
    if (left || until?.() || now - start >= most || (now - start >= least && now - last >= idle)) return;
  }
}

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, squares, letters, calm }) {
  await settled();
  const { canvas, W, H, dpr, program, texture, draw } = printer(stage, { most: 3.2e6 }), small = W < 640;
  const color = colors(), hex = (name) => `rgb(${color(name).join(' ')})`;
  const look = { gold: '#f5c64a', light: '#8a3fb8', wood: '#6b2a94' };
  const s = small ? 15 : 21; // a square of the chest
  const at = { x: W * (Math.random() < 0.5 ? rand(0.24, 0.36) : rand(0.64, 0.76)), y: H * rand(0.56, 0.64) };
  const hand = { x: -900, y: -900, open: 0, to: 0 }, wide = small ? 62 : 92;
  let state = { pour: 0, dry: 0, behind: 0, wide }, cave = null, found = false;
  const over = (e) => Math.abs(e.x - at.x) < s * 4.2 && e.y > at.y - s * 3 && e.y < at.y + s * 4;
  stage.follow((x, y) => {
    if (found) return;
    if (hand.open < 0.05) { hand.x = x; hand.y = y; }
    Object.assign(hand, { tx: x, ty: y, to: 1 });
  });
  // In sight and under the pointer, the chest can be pressed, and says so.
  const pressable = () => !found && state.behind && hand.open > 0.6 && over({ x: hand.tx, y: hand.ty });
  addEventListener('pointerdown', () => { found ||= pressable(); }, { signal: stage.signal });
  const ease = (ms, f) => stage.run(ms, (t) => f(t / ms));
  stage.undo(() => { document.body.style.cursor = ''; });
  stage.add(canvas);
  Object.assign(canvas.dataset, at); // where the chest is, for the tests
  const fall = program(FALL);
  cave = texture(caveArt(W, H, dpr, at, s, look));
  const start = performance.now();
  let before = start;
  stage.frames((now) => {
    const dt = Math.min(0.05, (now - before) / 1000), k = 1 - Math.exp(-dt * 13);
    before = now;
    hand.open += (hand.to - hand.open) * (1 - Math.exp(-dt * 7));
    if (hand.tx !== undefined) { hand.x += (hand.tx - hand.x) * k; hand.y += (hand.ty - hand.y) * k; }
    document.body.style.cursor = pressable() ? 'pointer' : '';
    draw(fall, { time: calm ? 0.924 : (now - start) / 1000, pour: state.pour, dry: state.dry, open: hand.open, wide: state.wide, behind: state.behind, dim: color('--bg')[0] > 127 ? 1 : 0.82, hand: [hand.x, hand.y], chest: [at.x, at.y + s * 0.5], cave });
  });
  if (calm) { state.pour = 1; await canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 }).finished; } else await ease(1900, (v) => { state.pour = v * (0.6 + 0.4 * v); });
  state.behind = 1;
  await lingering(stage, 9000, 5000, 25000, () => found);
  if (found) {
    // The water opens round it, and it's drawn again over that, to move.
    Object.assign(hand, { tx: at.x, ty: at.y - s, to: 1 });
    await ease(600, (v) => { state.wide = mix(wide, Math.max(wide, s * 12), smooth(v)); });
    const box = (part) => {
      const c = Object.assign(document.createElement('canvas'), { width: s * 9 * 2, height: s * 7 * 2 }), g = c.getContext('2d');
      g.scale(2, 2); g.translate(s * 4.5, s * 3); chestArt(g, s, part, look);
      Object.assign(c.style, { position: 'fixed', left: `${at.x - s * 4.5}px`, top: `${at.y - s * 3}px`, width: `${s * 9}px`, height: `${s * 7}px`, zIndex: '63', pointerEvents: 'none', transformOrigin: `50% ${(3 / 7) * 100}%` });
      return stage.add(c);
    };
    const put = (style) => { const el = document.createElement('div'); Object.assign(el.style, { position: 'fixed', pointerEvents: 'none', ...style }); return stage.add(el); };
    const lid = box('lid'), body = box('box');
    lid.style.zIndex = '62';
    cave = texture(caveArt(W, H, dpr, at, s, look, false));
    if (!calm) await body.animate([0, -2, 2, -2, 2, 0].map((x) => ({ translate: `${x}px` })), { duration: 380 }).finished;
    const glow = put({ left: `${at.x - s * 10}px`, top: `${at.y - s * 11}px`, width: `${s * 20}px`, height: `${s * 14}px`, zIndex: '61', background: 'radial-gradient(closest-side at 50% 78%, rgb(255 224 130 / 0.95), rgb(255 206 90 / 0.4) 40%, rgb(255 206 90 / 0))' });
    glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: 'both' });
    const inside = put({ left: `${at.x - s * 3.4}px`, top: `${at.y - s * 1.25}px`, width: `${s * 6.8}px`, height: `${s * 1.3}px`, zIndex: '62', transformOrigin: '50% 100%', background: 'linear-gradient(#2a0f3c, #b8741c 55%, #ffe08a)', border: '1px solid #120a18' });
    inside.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: calm ? 0 : 420, easing: spring(), fill: 'both' });
    lid.animate([{ transform: 'none' }, { transform: `translateY(${-s * 1.25}px) scaleY(0.5)` }], { duration: calm ? 0 : 420, easing: spring(), fill: 'forwards' });
    // Letters come out of it, in the players' colors, and then what it's for.
    if (!calm) for (let i = 0; i < 46; i++) {
      const size = rand(0.8, 1.15) * s, el = put({ left: `${at.x - size / 2}px`, top: `${at.y - size}px`, width: `${size}px`, height: `${size}px`, zIndex: '62', display: 'grid', placeItems: 'center', background: `var(--p${i % 8}-tint)`, color: 'var(--ink)', border: '1px solid var(--grid-line)', font: `500 ${size * 0.62}px/1 var(--font-grid)`, opacity: '0' });
      el.textContent = anyLetter();
      const vx = rand(-1, 1) * Math.min(W * 0.42, 420), up = rand(0.35, 0.95) * at.y, turns = rand(-540, 540), frames = [];
      for (let k = 0; k <= 16; k++) { const u = k / 16; frames.push({ opacity: k ? 1 : 0, transform: `translate(${vx * u}px, ${-up * 4 * u * (1 - u) + (H - at.y + 60) * u ** 3}px) rotate(${turns * u}deg)` }); }
      el.animate(frames, { duration: rand(1700, 2500), delay: 120 + i * 26, fill: 'forwards' });
    }
    const first = squares[0].getBoundingClientRect(), t = s * 1.7;
    const tile = put({ left: `${at.x - t / 2}px`, top: `${at.y - t}px`, width: `${t}px`, height: `${t}px`, zIndex: '64', borderRadius: `${t * 0.17}px`, background: hex('--sel'), boxShadow: '0 0 34px 10px rgb(255 220 120 / 0.75)', opacity: '0' });
    const held = `translateY(${-s * 5.4}px) scale(1.5)`;
    await tile.animate([{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: `translateY(${-s * 2}px)`, offset: 0.2 }, { opacity: 1, transform: held }], { duration: calm ? 300 : 1300, delay: calm ? 0 : 700, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'both' }).finished;
    await stage.wait(1300);
    // It's the wordmark's.
    const home = `translate(${first.left + first.width / 2 - at.x}px, ${first.top + first.height / 2 - (at.y - t / 2)}px) scale(${(first.width * 0.86) / t})`;
    letters.forEach((b) => { b.textContent = ''; });
    selector(squares)(-1);
    const flight = tile.animate([{ transform: held }, { transform: home, boxShadow: '0 0 0 0 rgb(255 220 120 / 0)' }], { duration: calm ? 0 : 1500, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'forwards' });
    for (const el of [lid, body, glow, inside]) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    hand.to = 0;
    await stage.wait(500);
    state.behind = 0;
    await Promise.all([flight.finished, calm ? canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished : ease(1500, (v) => { state.dry = v; })]);
    selector(squares)(0);
  } else {
    hand.to = 0;
    await stage.wait(550);
    state.behind = 0;
    if (calm) await canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished; else await ease(1600, (v) => { state.dry = v; });
  }
}

// GRIDLINES: the wordmark's lines run on. They're drawn out of its squares and
// across the page, whose parts were on them all along; the players' colors
// wash through the squares, out from the first; and the lines draw back
// into the wordmark.

import { clamp, rand, smooth } from './motion.mjs';
import { settled, ruling } from './page.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, squares, page, calm }) {
  await settled();
  const wide = squares.length;
  const { cell, X, Y } = ruling(squares);
  // Under the page's words and pictures, over its ground.
  const { canvas, W, H, dpr } = stage.canvas({ z: -1 }), top = scrollY;
  // As far down as the page goes.
  const D = Math.max(H, page.getBoundingClientRect().bottom + top);

  const css = getComputedStyle(document.documentElement);
  const color = (/** @type {string} */ name) => css.getPropertyValue(name).trim();
  const line = color('--ink'), tip = color('--accent');

  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const px = (/** @type {number} */ v) => Math.round(v * dpr);
  const range = (/** @type {number} */ from, /** @type {number} */ to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const hair = Math.max(1, Math.round(dpr));

  // Around the color wheel, from the wordmark's own, each running into the next.
  const SHADES = 96;
  const strip = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: SHADES, height: 1 }).getContext('2d'));
  const blend = strip.createLinearGradient(0, 0, SHADES, 0);
  ['--word', '--p3-tint', '--p1-tint', '--p6-tint', '--p2-tint', '--p4-tint', '--p0-tint', '--p7-tint'].forEach((name, i, all) => blend.addColorStop(i / (all.length - 1), color(name)));
  strip.fillStyle = blend;
  strip.fillRect(0, 0, SHADES, 1);
  const mixed = strip.getImageData(0, 0, SHADES, 1).data;
  const wheel = range(0, SHADES - 1).map((i) => `rgb(${mixed[i * 4]} ${mixed[i * 4 + 1]} ${mixed[i * 4 + 2]})`);

  const out = (/** @type {number} */ v) => 1 - (1 - clamp(v)) ** 3;
  const cols = range(Math.ceil(-X / cell), Math.floor((W - X) / cell));
  const rows = range(Math.ceil(-Y / cell), Math.floor((D - Y) / cell));

  // The wordmark's uprights go first, then the ones past it, outward; a line
  // across starts where the upright on the column's edge gets to it.
  const DOWN = 1100, ACROSS = 800;
  const past = Math.max(1, ...cols.map((i) => (i < 0 ? -i : i - wide)));
  const uprights = cols.map((i) => ({ at: X + i * cell, delay: i < 0 ? 250 + (-i / past) * 500 : i <= wide ? i * 28 : 250 + ((i - wide) / past) * 500 }));
  const reached = (/** @type {number} */ y) => {
    const q = y < Y ? (Y - y) / Math.max(1, Y) : (y - Y) / (D - Y);
    return DOWN * (1 - Math.cbrt(1 - clamp(q)));
  };
  const across = rows.map((k) => ({ at: Y + k * cell, delay: reached(Y + k * cell) }));
  const DRAWN = Math.max(DOWN + 750, ...across.map((l) => l.delay + ACROSS));

  // Every square, the ones cut off by the page's edges too.
  const cells = range(rows[0] - 1, rows[rows.length - 1]).flatMap((k) => range(cols[0] - 1, cols[cols.length - 1]).map((i) => ({ i, k, far: Math.max(0, Math.hypot(i, k) + rand(-0.9, 0.9)) })));
  const seen = cells.filter(({ k }) => Y + k * cell < top + H);
  const FAR = Math.max(...seen.map((c) => c.far));
  const TRAVEL = 1900, LIT = 1500;

  // A stretch of a line, its moving end still wet.
  /** @param {boolean} upright @param {number} at @param {number} from @param {number} to @param {number} wet */
  const stroke = (upright, at, from, to, wet) => {
    const p = px(at), s = px(Math.min(from, to)), n = Math.max(0, px(Math.max(from, to)) - s);
    g.globalAlpha = 0.2;
    g.fillStyle = line;
    if (upright) g.fillRect(p, s, hair, n); else g.fillRect(s, p, n, hair);
    if (wet <= 0 || !n) return;
    const e = px(to), f = to > from ? Math.max(s, e - px(120)) : Math.min(s + n, e + px(120));
    const fade = upright ? g.createLinearGradient(0, f, 0, e) : g.createLinearGradient(f, 0, e, 0);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(1, tip);
    g.globalAlpha = wet;
    g.fillStyle = fade;
    if (upright) g.fillRect(p, Math.min(e, f), hair, Math.abs(e - f)); else g.fillRect(Math.min(e, f), p, Math.abs(e - f), hair);
  };
  // The lines as they are this long into being drawn, and the color this long
  // into its way across.
  /** @param {number} t @param {number} wave */
  const draw = (t, wave) => {
    const scroll = scrollY;
    g.globalAlpha = 1;
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const { i, k, far } of cells) {
      const y = Y + k * cell - scroll;
      if (y > H || y + cell < 0) continue;
      const s = calm ? 0 : wave - (far / FAR) * TRAVEL;
      if (s < 0 || s > LIT) continue;
      const light = calm ? 0.7 : s < 260 ? out(s / 260) : 1 - clamp((s - 420) / (LIT - 420)) ** 1.5;
      const size = cell * (calm ? 1 : 0.35 + 0.65 * out(s / 260)), inset = (cell - size) / 2;
      const x = X + i * cell;
      const l = px(x + inset), u = px(y + inset);
      g.globalAlpha = light;
      g.fillStyle = wheel[Math.round(clamp(far / FAR) * (SHADES - 1))];
      g.fillRect(l, u, px(x + inset + size) - l, px(y + inset + size) - u);
    }
    for (const { at, delay } of uprights) {
      const q = (t - delay) / DOWN, e = out(q), wet = q > 0 ? 1 - clamp(q) ** 2 : 0;
      if (!e) continue;
      stroke(true, at, Y - scroll, Y + (D - Y) * e - scroll, wet);
      stroke(true, at, Y - scroll, Y * (1 - e) - scroll, wet);
    }
    for (const { at, delay } of across) {
      const y = at - scroll, q = (t - delay) / ACROSS, e = out(q), wet = q > 0 ? 1 - clamp(q) ** 2 : 0;
      if (!e || y > H || y < -1) continue;
      stroke(false, y, X, X + (W - X) * e, wet);
      stroke(false, y, X, X * (1 - e), wet);
    }
    g.globalAlpha = 1;
  };

  stage.add(canvas);
  if (calm) {
    draw(Infinity, 0);
    await stage.still(canvas, { fade: 700, stay: 2600 });
    return;
  }
  const WASH = DRAWN - 500; // the color sets out before the last lines are in
  await stage.run(WASH + TRAVEL + LIT - 350, (t) => draw(t, t - WASH));
  await stage.run(1000, (t) => draw(DRAWN * (1 - smooth(t / 1000)), Infinity));
}

// What a ping, or a message about something, points at, in its sender's color
// wherever the page shows it. On the board and in an acrostic's row its border is
// struck, and a ring leaves it, as from a sonar: fast at first, then slowing,
// thinning and fading. A crossword's clue has only the border, as its word has the
// ring. An acrostic's has both, as it's the clue that's pointed at: its squares are
// here and there on the board, and none of them is lit.
//
// Pinged again, the border is struck again and another ring follows the last. All
// of them are drawn on one canvas, there only as long as something is on it.

import { paint } from './common.mjs';
import { stretchesOf } from './kinds.mjs';

/**
 * @import { Square, Word } from '../core/format.mjs'
 * @import { Row } from './acrostic-row.mjs'
 * @import { createClues } from './clues.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { Now } from './page.mjs'
 * @typedef {{ x: number, y: number, w: number, h: number }} Box  from the corner of what it's in, px
 * @typedef {{ box: Box, color: string, line: number, reach: number }} Shape
 */

const RING_MS = 1200;
const EDGE_MS = 1100;   // the border, from when it was last struck
const STILL_MS = 2200;  // and without motion, when it's only lit
const STRIKE_MS = 320;  // from twice its width to its own
const FADE_MS = 320;
const RISE_MS = 50;
const SPACE = 36;       // px round the board, or whatever it's on, that a ring may reach
const BY_CLUE = 18;     // px a clue's goes

/** @param {number} n */
const easeOut = (n) => 1 - (1 - n) ** 3;

/**
 * @param {object} how
 * @param {{ el: HTMLElement }[][]} how.squares  the board's
 * @param {Row | null} how.row                   the acrostic's
 * @param {ReturnType<typeof createClues>} how.clues
 * @param {Reading} how.reading
 * @param {(w: Word, color: string | null) => HTMLElement | null} how.notice  the notice, if it names that word: struck where the clue itself isn't in view
 * @param {Now} how.now
 * @param {MediaQueryList} how.calm  no motion
 */
export function createLights({ squares, row, clues, reading, notice, now, calm }) {
  const board = /** @type {HTMLElement} */ (squares[0][0].el.closest('.board')), scroller = /** @type {HTMLElement} */ (board.parentElement);
  // The board's is outside what scrolls, so a ring goes on past the board's edge.
  const onBoard = layer(/** @type {HTMLElement} */ (scroller.parentElement), board, scroller, now, calm);
  const onRow = row && layer(row.el, row.el, null, now, calm);

  // The clues' own, by what each is in: the list beside the board, or the bar.
  /** @type {Map<HTMLElement, ReturnType<typeof layer>>} */
  const byClues = new Map();
  /** @param {HTMLElement} el @param {string | null} color */
  function ringClue(el, color) {
    const bar = el.matches('.cluebar'), list = bar ? el : /** @type {HTMLElement | null} */ (el.closest('.main > .clues'));
    if (!list) return edge(el, color); // in the sheet, which has no room round it
    const its = byClues.get(list) ?? layer(list, bar ? el : /** @type {HTMLElement} */ (el.parentElement), bar ? null : el.closest('.columns'), now, calm);
    byClues.set(list, its);
    its.strike([[el, el]], color, 1, BY_CLUE);
  }

  // A border by a clue: one for each place, struck again if it's still there.
  /** @type {WeakMap<HTMLElement, { edge: HTMLElement, a: Animation }>} */
  const edges = new WeakMap();
  /** @param {HTMLElement} el @param {string | null} color */
  function edge(el, color) {
    const had = edges.get(el), s = had?.edge ?? document.createElement('s');
    if (had) {
      had.a.onfinish = null;
      had.a.cancel();
    } else {
      s.className = 'struck';
      s.setAttribute('aria-hidden', 'true');
    }
    if (s.parentElement !== el) el.append(s); // a letter that came in took it off
    paint(s, color ?? 'var(--muted)');
    const line = (/** @type {number} */ px) => `inset 0 0 0 ${px}px`, ms = calm.matches ? STILL_MS : EDGE_MS;
    const a = s.animate([
      { boxShadow: line(calm.matches ? 2 : 4), opacity: had ? 1 : 0 },
      { boxShadow: line(calm.matches ? 2 : 4), opacity: 1, offset: RISE_MS / ms, easing: 'ease-out' },
      { boxShadow: line(2), opacity: 1, offset: STRIKE_MS / ms },
      { boxShadow: line(2), opacity: 1, offset: 1 - FADE_MS / ms },
      { boxShadow: line(2), opacity: 0 },
    ], ms);
    a.onfinish = () => { s.remove(); edges.delete(el); };
    edges.set(el, { edge: s, a });
  }
  const shown = (/** @type {HTMLElement} */ el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  // A clue in a list that scrolls may be past its end.
  const inView = (/** @type {HTMLElement} */ el) => {
    const v = el.closest('.columns, .clue-sheet .clues')?.getBoundingClientRect(), r = el.getBoundingClientRect(), middle = (r.top + r.bottom) / 2;
    return !v || (middle > v.top && middle < v.bottom);
  };
  const at = (/** @type {Square} */ [x, y]) => squares[y][x].el;

  // Returns whether there's anything of it to see here. late: it was lit when it
  // came, and now there's a notice of it too.
  /** @param {Word} w @param {string | null} color @param {boolean} [late] */
  return function light(w, color, late = false) {
    if (!now.lit) return false;
    const els = clues.elsOf(w).filter(shown);
    if (reading.spread.includes(w.dir)) {
      if (!late) for (const el of els) ringClue(el, color);
      if (els.some(inView)) return true;
      const said = notice(w, color);
      if (said) edge(said, color);
      return !!said;
    }
    if (late) return true;
    if (row && w === row.word) {
      // A line of the row each.
      const { cols } = row.stretches[0], line = row.squares.map((s) => s.el);
      onRow?.strike(row.stretches.map((_, k) => [line[k * cols], line[Math.min((k + 1) * cols, line.length) - 1]]), color, 0.75);
    } else {
      const parts = stretchesOf(w);
      onBoard.strike(parts.map((cells) => [at(cells[0]), at(cells[cells.length - 1])]), color, parts.length > 1 ? 0.75 : 1);
    }
    for (const el of els) edge(el, color);
    return true;
  };
}

// Draws them over something. host: what the canvas is put in. on: what the boxes
// are measured from, which may scroll under it. view: what cuts them off, if it
// scrolls.
/**
 * @param {HTMLElement} host
 * @param {HTMLElement} on
 * @param {HTMLElement | null} view
 * @param {Now} now
 * @param {MediaQueryList} calm
 */
function layer(host, on, view, now, calm) {
  const canvas = document.createElement('canvas'), ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  canvas.className = 'pings';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { left: `${-SPACE}px`, top: `${-SPACE}px` });
  /** @type {(Shape & { from: number })[]} */
  let rings = [];
  /** @type {Map<string, Shape & { from: number, struck: number }>} */
  const borders = new Map(); // by what it's round, and whose
  let width = 0, height = 0, dpr = 0, drawing = false;

  const over = (/** @type {number} */ t) => {
    const stays = calm.matches ? STILL_MS : EDGE_MS;
    rings = rings.filter((r) => t - r.from < RING_MS);
    for (const [key, b] of borders) if (t - b.struck >= stays) borders.delete(key);
    return !rings.length && !borders.size;
  };

  // Gives the canvas its size, and says where its corner is on the page, as
  // everything here is measured from there. No further down than the window's
  // foot, or the page would scroll to show it.
  function fit() {
    const r = host.getBoundingClientRect(), left = r.left + host.clientLeft - SPACE, top = r.top + host.clientTop - SPACE;
    const w = r.width + 2 * SPACE, h = Math.max(0, Math.min(r.height + 2 * SPACE, Math.floor(document.documentElement.clientHeight - top)));
    if (w !== width || h !== height || Math.min(devicePixelRatio, 2) !== dpr) {
      [width, height, dpr] = [w, h, Math.min(devicePixelRatio, 2)];
      Object.assign(canvas, { width: Math.round(w * dpr), height: Math.round(h * dpr) });
      Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` });
    }
    return { left, top };
  }

  function draw() {
    const t = performance.now();
    if (over(t) || !now.lit) {
      rings = [];
      borders.clear();
      canvas.remove();
      drawing = false;
      return;
    }
    requestAnimationFrame(draw);
    const { left, top } = fit(), o = on.getBoundingClientRect();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
    // Only the way it scrolls: past its other edges there's room.
    const wide = !!view && view.scrollWidth > view.clientWidth + 1, tall = !!view && view.scrollHeight > view.clientHeight + 1;
    if (wide || tall) {
      const v = view.getBoundingClientRect(), x = wide ? v.left : left, y = tall ? v.top : top;
      ctx.beginPath();
      ctx.rect(x, y, wide ? v.width : width, tall ? v.height : height);
      ctx.clip();
    }
    const stroke = (/** @type {Shape} */ { box, color }, /** @type {number} */ out, /** @type {number} */ line, /** @type {number} */ alpha) => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = line;
      ctx.strokeRect(o.left + box.x - out, o.top + box.y - out, box.w + 2 * out, box.h + 2 * out);
    };
    for (const ring of rings) {
      const n = Math.max(0, t - ring.from) / RING_MS;
      stroke(ring, ring.reach * easeOut(n), ring.line * (1.25 - 0.9 * n), Math.min(1, ((1 - n) / 0.8) ** 1.3));
    }
    const stays = calm.matches ? STILL_MS : EDGE_MS;
    for (const b of borders.values()) {
      const since = t - b.struck, hit = calm.matches ? 1 : easeOut(Math.min(1, since / STRIKE_MS));
      stroke(b, 0, b.line * (2 - hit), Math.max(0, Math.min(1, (t - b.from) / RISE_MS, (stays - since) / FADE_MS)));
    }
    ctx.restore();
  }

  return {
    // Each part from its first square to its last. share: how much of a square its
    // ring goes, less where there are several near each other. sq: a square, px.
    /** @param {[HTMLElement, HTMLElement][]} parts @param {string | null} by @param {number} [share] @param {number} [sq] */
    strike(parts, by, share = 1, sq = parts[0][0].getBoundingClientRect().width) {
      const t = performance.now();
      over(t); // with the page hidden nothing is drawn, nor cleared away
      if (!canvas.isConnected) {
        fit(); // before it's in, as at its last size it could make the page scroll
        host.append(canvas);
      }
      paint(canvas, by ?? 'var(--muted)');
      const o = on.getBoundingClientRect(), color = getComputedStyle(canvas).color;
      const line = Math.max(2, Math.min(3, sq * 0.07)), reach = Math.max(11, Math.min(SPACE - 2, sq * share));
      for (const [first, last] of parts) {
        const a = first.getBoundingClientRect(), z = last.getBoundingClientRect();
        // Its middle is on the lines between squares.
        const box = { x: a.left - o.left - 0.5, y: a.top - o.top - 0.5, w: z.right - a.left + 1, h: z.bottom - a.top + 1 };
        const key = `${box.x} ${box.y} ${box.w} ${box.h} ${color}`, shape = { box, color, line, reach };
        borders.set(key, { ...shape, from: borders.get(key)?.from ?? t, struck: t });
        if (!calm.matches) rings.push({ ...shape, from: t });
      }
      if (!drawing) requestAnimationFrame(draw);
      drawing = true;
    },
  };
}

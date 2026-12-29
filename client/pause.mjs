// Pausing turns the board's squares face down, in a wave from the square of
// whoever paused, and the backs spell it out: PAUSED. Resuming turns them up
// again. The squares under the backs are hidden outright too (board.css). The
// turning is drawn by fx-paint.mjs.
//
// Every square tips the way the wave is going, about an axis across its path,
// so the wave reads as rings. What shows between them is a deeper
// shade of the color of whoever paused.
//
// Pressing a square while it's paused sends a ripple out from it, on everyone's
// board: the backs rock as it passes, under a wash of the presser's color.

/**
 * @import { createFx } from './fx.mjs'
 * @typedef {{ x: number, y: number }} Spot  a square, or somewhere between them
 */

const STEP = 34, LONG = 680; // ms: the wave, from a square to the next, and the longest it takes across
const TURN = 370;            // ms: one square's turn: 170 away, 200 in (fx-paint.mjs)
const REACH = 10;            // squares a ripple runs, fading as it goes

// Where the message goes: the first of these that fits on whole squares in
// view, as near the middle as it can be.
const MESSAGES = [['PAUSED'], ['PAU', 'SED']];

// w, h: the grid's size. free(x, y): whether a square there can show part of
// the message. mid: the middle of what's in view, in squares.
// Returns "x,y" -> its character.
/**
 * @param {number} w
 * @param {number} h
 * @param {(x: number, y: number) => boolean} free
 * @param {Spot} [mid]
 * @returns {Map<string, string>}
 */
export function spell(w, h, free, mid = { x: (w - 1) / 2, y: (h - 1) / 2 }) {
  for (const lines of MESSAGES) {
    const wide = Math.max(...lines.map((l) => [...l].length));
    /** @type {{ off: number, spots: (Spot & { ch: string })[] } | null} */
    let best = null;
    for (let y = 0; y + lines.length <= h; y++) for (let x = 0; x + wide <= w; x++) {
      const spots = lines.flatMap((l, j) => [...l].map((ch, i) => ({ ch, x: x + i + Math.floor((wide - [...l].length) / 2), y: y + j })));
      if (!spots.every((s) => free(s.x, s.y))) continue;
      const off = Math.hypot(x + (wide - 1) / 2 - mid.x, y + (lines.length - 1) / 2 - mid.y);
      // Between two as near, the first: mid is measured, and never quite even.
      if (!best || off < best.off - 0.01) best = { off, spots };
    }
    if (best) return new Map(best.spots.map((s) => [`${s.x},${s.y}`, s.ch]));
  }
  return new Map();
}

// onPress(x, y): a square pressed while it's all face down. fx: what draws it
// (fx.mjs).
/**
 * @param {object} how
 * @param {HTMLElement} how.board
 * @param {HTMLElement} how.scroller  what it scrolls in
 * @param {Pick<ReturnType<typeof createFx>, 'play' | 'ripple' | 'clear'>} how.fx
 * @param {(x: number, y: number) => void} how.onPress
 */
export function createPause({ board, scroller, fx, onPress }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0;
  let wide = 0, high = 0;    // the grid
  /** @type {boolean[][]} */
  let gaps = [];
  /** @type {Record<number, string> | null} */
  let said = null;           // and the message's letters by square, once it's face down
  let settled = false;       // all face down, and not on their way up

  // One square's turn and the wave's pace, from a square, on this grid.
  const wave = (/** @type {Spot} */ from) => {
    const far = Math.max(1, Math.hypot(Math.max(from.x, wide - 1 - from.x), Math.max(from.y, high - 1 - from.y)));
    const step = Math.min(STEP, LONG / far);
    return { x: from.x, y: from.y, step, ms: far * step + TURN };
  };

  const clear = () => {
    clearTimeout(timer);
    said = null;
    settled = false;
    board.classList.remove('turning-down', 'turning-up', 'covered');
    fx.clear();
  };

  board.addEventListener('click', (e) => {
    if (!said || !settled) return;
    const r = board.getBoundingClientRect(), sq = (r.width - 4) / wide;
    const x = Math.floor((e.clientX - r.left - 2) / sq), y = Math.floor((e.clientY - r.top - 2) / sq);
    if (x >= 0 && y >= 0 && x < wide && y < high && !gaps[y][x]) onPress(x, y);
  });

  return {
    // gaps: rows of whether each square is a gap in the grid's shape. from:
    // where the wave starts. atOnce: no wave, for a page that opens on a
    // paused room. Returns the wave, if there's one, for what turns with it.
    /** @param {boolean[][]} shape @param {Spot} from @param {boolean} atOnce */
    down(shape, from, atOnce) {
      clearTimeout(timer);
      gaps = shape;
      wide = gaps[0].length;
      high = gaps.length;
      settled = false;
      const view = scroller.getBoundingClientRect(), b = board.getBoundingClientRect(), sq = (b.width - 4) / wide;
      const seen = (/** @type {number} */ x, /** @type {number} */ y) => !gaps[y]?.[x] && x < wide && y < high
        && b.left + 2 + x * sq >= view.left - 1 && b.left + 2 + (x + 1) * sq <= view.right + 1
        && b.top + 2 + y * sq >= view.top - 1 && b.top + 2 + (y + 1) * sq <= view.bottom + 1;
      const mid = {
        x: ((Math.max(view.left, b.left) + Math.min(view.right, b.right)) / 2 - b.left - 2) / sq - 0.5,
        y: ((Math.max(view.top, b.top) + Math.min(view.bottom, b.bottom)) / 2 - b.top - 2) / sq - 0.5,
      };
      said = {};
      for (const [key, ch] of spell(wide, high, seen, mid)) {
        const [x, y] = key.split(',').map(Number);
        said[y * wide + x] = ch;
      }
      const still = atOnce || calm.matches, w = wave(from);
      fx.play(still ? { k: 'paused', said } : { k: 'down', then: 'paused', said, ...w });
      board.classList.remove('turning-up');
      board.classList.add('covered');
      board.classList.toggle('turning-down', !still);
      if (still) settled = true;
      else timer = setTimeout(() => { board.classList.remove('turning-down'); settled = true; }, w.ms);
      return still ? null : w;
    },

    /** @param {Spot} from */
    up(from) {
      if (!said) return null;
      if (calm.matches) return clear(), null;
      clearTimeout(timer);
      settled = false;
      const w = wave(from);
      fx.play({ k: 'up', said, ...w });
      board.classList.remove('turning-down');
      board.classList.add('turning-up');
      timer = setTimeout(clear, w.ms + 60);
      return w;
    },

    // A ripple from a square, in a player's color. Each square tips the way
    // it's going, darkening, and rocks back; never as far as its edge, so the
    // message stays up. Two ripples add where they cross. Without motion, just
    // the square pressed.
    /** @param {number} x @param {number} y @param {string | null} color */
    ripple(x, y, color) {
      if (said && settled) fx.ripple(x, y, color, calm.matches ? 1 : REACH, calm.matches);
    },
  };
}

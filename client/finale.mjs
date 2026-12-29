// The end of a solve, all out of its last square. Yellow runs from it through
// the words that cross it, and those that cross them, faster and faster, till
// the board is full of it. The board draws in toward that square, which swells;
// and then it lets go: everyone's colors come out from it in a ring, and the
// black squares, which a finished board has none of, are knocked off the page.
// This is when each of that comes. fx-paint.mjs draws it, and results.mjs has
// the rest of the page go along.

/**
 * @import { PublicPuzzle, Square } from '../core/format.mjs'
 * @typedef {ReturnType<typeof finaleOf>} Finale
 */

const FIRST = 170, STEP = 270, FASTER = 0.68, LEAST = 45; // ms: to the first words, then to those that cross them, and so on
const ALONG = 0.13;  // of that, from one square of a word to the next
const LIT = 150;     // ms: the last to turn yellow
const HOLD = 420;    // ms: the board drawing in
const RING = 360;    // ms: the ring, out to the farthest square
const SETTLE = 400;  // ms: the farthest coming to rest
const FALL = 850;    // ms more, till the last black square is off the page

/**
 * The times are in ms from the start.
 * @param {Pick<PublicPuzzle, 'w' | 'h' | 'blocks' | 'words'>} puzzle
 * @param {Square | null | undefined} last  or whichever is nearest the middle
 */
export function finaleOf({ w, h, blocks, words }, last) {
  const key = (/** @type {Square} */ [x, y]) => y * w + x;
  /** @type {Square[]} */
  const open = blocks.flatMap((line, y) => line.flatMap((block, x) => (block ? [] : [/** @type {Square} */ ([x, y])])));
  const off = (/** @type {Square} */ [x, y]) => Math.hypot(x - (w - 1) / 2, y - (h - 1) / 2);
  const from = last ?? open.reduce((a, b) => (off(b) < off(a) ? b : a));

  /** @type {Map<number, Square[][]>} */
  const through = new Map();
  for (const { cells } of words) for (const c of cells) through.set(key(c), [...through.get(key(c)) ?? [], cells]);
  const at = new Map([[key(from), 0]]), done = new Set();
  let front = [from], time = FIRST, step = STEP;
  while (front.length) {
    /** @type {Square[]} */
    const next = [];
    for (const square of front) for (const cells of through.get(key(square)) ?? []) {
      if (done.has(cells)) continue;
      done.add(cells);
      const start = cells.findIndex((c) => key(c) === key(square));
      cells.forEach((c, i) => {
        if (at.has(key(c))) return;
        at.set(key(c), time + Math.abs(i - start) * step * ALONG);
        next.push(c);
      });
    }
    time += step;
    step = Math.max(LEAST, step * FASTER);
    front = next;
  }
  // A part of the grid no word crosses into comes last.
  for (const c of open) if (!at.has(key(c))) at.set(key(c), time);

  const full = Math.max(...at.values()) + LIT, burst = full + HOLD, still = burst + RING + SETTLE;
  return {
    from: { x: from[0], y: from[1] },
    // When each square turns yellow, or null for a black one.
    lit: Array.from({ length: w * h }, (_, i) => at.get(i) ?? null),
    full,          // all of them have
    burst,         // the last square lets go
    ring: RING,
    // How far the ring has to go, in squares.
    far: Math.max(1, ...blocks.flatMap((line, y) => line.map((_, x) => Math.hypot(x - from[0], y - from[1])))),
    still,         // the board is as it stays
    ms: still + FALL,
  };
}

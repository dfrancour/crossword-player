// When each letter comes and goes as a solve is replayed on the results. The
// whole solve goes by in a few seconds, so a mistake put right at once would
// be gone before it's seen: every letter that gave way to another stands for
// HOLD, and what came after it waits. The end never waits: near it, what came
// before is brought forward instead.

/** @import { Letter } from '../core/protocol.mjs' */

export const HOLD = 240; // ms

/**
 * What a square turns to, and when in the replay, in ms. v is the letter, ''
 * for none, or null for the one it ends with.
 * @typedef {[at: number, v: string | null]} Turn
 *
 * The turns of each square, in order, by its place in the grid; null for one
 * that has none: a block, or a letter that was given.
 * squares: those the players filled, each with its last letter (v) and when
 * it was solved (t, seconds into the solve).
 * letters: every change there was, or null from a room that hasn't them all:
 * then each square just comes when it was solved.
 * full: how long the solve takes to replay, in ms.
 * @param {{ x: number, y: number, v: string, t: number }[]} squares
 * @param {Letter[] | null} letters
 * @param {{ w: number, h: number, seconds: number, full: number }} solve
 * @returns {(Turn[] | null)[]}
 */
export function replayTurns(squares, letters, { w, h, seconds, full }) {
  const when = (/** @type {number} */ s) => Math.max(0, Math.min(full, (s / Math.max(1, seconds)) * full));
  /** @type {(Turn[] | null)[]} */
  const out = Array(w * h).fill(null);
  const ends = new Map(squares.map((q) => [q.y * w + q.x, q]));
  for (const [ms, x, y, v] of letters ?? []) {
    const i = y * w + x, q = ends.get(i);
    if (q) (out[i] ??= []).push([when(ms / 1000), v === q.v ? null : v]);
  }
  for (const [i, q] of ends) {
    const turns = out[i] ??= [[when(q.t), null]];
    const last = turns.length - 1;
    const shown = turns.slice(0, last).filter(([, v]) => v !== '').length;
    // A square with a great many shows each for less, so they all fit.
    const hold = Math.min(HOLD, full / Math.max(1, shown));
    const stands = (/** @type {Turn} */ [, v]) => (v === '' ? 0 : hold);
    for (let j = 1; j <= last; j++) turns[j][0] = Math.max(turns[j][0], turns[j - 1][0] + stands(turns[j - 1]));
    turns[last][0] = Math.min(turns[last][0], full);
    for (let j = last - 1; j >= 0; j--) turns[j][0] = Math.max(0, Math.min(turns[j][0], turns[j + 1][0] - stands(turns[j])));
  }
  return out;
}

// Which of a square's turns it's at, t ms in: -1 before the first.
/** @param {Turn[]} turns @param {number} t */
export function turnAt(turns, t) {
  let j = turns.length - 1;
  while (j >= 0 && turns[j][0] >= t) j--;
  return j;
}

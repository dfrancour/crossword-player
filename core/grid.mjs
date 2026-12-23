// The grid as both the server and the players' browsers see it. The browser
// loads this file too (/core/grid.mjs), so the two sides share these rules.

/** @import { Dir, Word } from './format.mjs' */

/** @type {readonly unknown[]} */
const DIRS = ['across', 'down', 'acrostic'];
/** @param {unknown} v @returns {v is Dir} */
export function isDir(v) {
  return DIRS.includes(v);
}

// Where a square's letter came from.
export const TYPED = 'typed';
export const REVEALED = 'revealed';
export const PRE_REVEALED = 'pre';
/** @typedef {typeof TYPED | typeof REVEALED | typeof PRE_REVEALED} Origin */

// A square nobody can change: revealed, given, or checked and found right.
/** @param {{ o?: Origin, chk?: 'right' | 'wrong' | null }} c */
export function isLocked(c) {
  return c.o === REVEALED || c.o === PRE_REVEALED || c.chk === 'right';
}

// wordAt.across[y][x] -> index of the word there, or -1; .down and .acrostic too.
/**
 * @param {number} w
 * @param {number} h
 * @param {Pick<Word, 'i' | 'dir' | 'cells'>[]} words
 */
export function wordIndex(w, h, words) {
  /** @type {() => number[][]} */
  const blank = () => Array.from({ length: h }, () => Array(w).fill(-1));
  const wordAt = { across: blank(), down: blank(), acrostic: blank() };
  for (const word of words) for (const [x, y] of word.cells) wordAt[word.dir][y][x] = word.i;
  return wordAt;
}

// How far along a solve is, one character per square, row-major. The room
// reports it and the home page stores and draws it.
export const BLOCK = '#';
export const EMPTY = '.';
export const FILLED = '+';

/** @param {({ v: string } | null)[][]} cells */
export function progressGrid(cells) {
  return cells.map((row) => row.map((c) => (!c ? BLOCK : c.v ? FILLED : EMPTY)).join('')).join('');
}

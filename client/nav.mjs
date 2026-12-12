// Moving around the grid and typing into it. Pure functions: each takes the
// board, the squares' current contents and the cursor, and says where the
// cursor goes and which squares change. The player (game.js) applies that.
//
//   board    makeBoard(puzzle)
//   cells    cells[y][x] -> { v, o?, chk? } or null for a block
//   cursor   { x, y, dir: 'across' | 'down' }
//
// Functions that move return the new cursor, or null to stay put. Functions
// that type return { edits: [[x, y, value]], cur: cursor or null }.

import { isLocked, wordIndex } from '../core/grid.mjs';

/**
 * @import { Dir, PublicPuzzle, Square } from '../core/format.mjs'
 * @import { Cursor, SnapshotCell } from '../core/protocol.mjs'
 * @typedef {ReturnType<typeof makeBoard>} Board
 * Typed without the nulls for blocks: these only reach open squares.
 * @typedef {Pick<SnapshotCell, 'v' | 'o' | 'chk'>[][]} Cells
 * @typedef {[x: number, y: number, v: string]} Edit
 * @typedef {{ edits: Edit[], cur: Cursor | null }} Typed
 */

/** @type {(dir: Dir) => Dir} */
export const otherDir = (dir) => (dir === 'across' ? 'down' : 'across');

// What moving around needs to know about a puzzle: its shape, its words, the
// word at each square, and the clue-list order (across, then down).
/** @param {Pick<PublicPuzzle, 'w' | 'h' | 'blocks' | 'words'>} puzzle */
export function makeBoard({ w, h, blocks, words }) {
  /** @type {(dir: Dir) => number[]} */
  const inDir = (dir) => words.filter((word) => word.dir === dir).map((word) => word.i);
  return { w, h, blocks, words, wordAt: wordIndex(w, h, words), order: [...inDir('across'), ...inDir('down')] };
}

/** @type {(b: Board, x: number, y: number) => boolean} */
export const isCell = (b, x, y) => x >= 0 && y >= 0 && x < b.w && y < b.h && !b.blocks[y][x];
/** @type {(b: Board, cur: Cursor) => PublicPuzzle['words'][number] | undefined} */
export const wordOf = (b, { x, y, dir }) => b.words[b.wordAt[dir][y][x]];
/** @type {(word: { cells: Square[] }, x: number, y: number) => number} */
const posIn = (word, x, y) => word.cells.findIndex(([cx, cy]) => cx === x && cy === y);
// A gap: a square still to fill, either empty or marked wrong by Check.
// Locked squares always have a letter, so they're never gaps.
/** @type {(cells: Cells) => (sq: Square) => boolean} */
const gapIn = (cells) => ([x, y]) => !cells[y][x].v || cells[y][x].chk === 'wrong';

// The cursor at (x, y) facing dir, or facing the other way if no word runs
// in dir there. Null if (x, y) isn't an open square.
/**
 * @param {Board} b
 * @param {number} x
 * @param {number} y
 * @param {Dir} dir
 * @returns {Cursor | null}
 */
export function place(b, x, y, dir) {
  if (!isCell(b, x, y)) return null;
  return { x, y, dir: b.wordAt[dir][y][x] < 0 ? otherDir(dir) : dir };
}

// ---------- moving ----------

/**
 * @param {Board} b
 * @param {Cursor} cur
 * @returns {Cursor | null}
 */
export function toggleDir(b, cur) {
  const dir = otherDir(cur.dir);
  return b.wordAt[dir][cur.y][cur.x] >= 0 ? { ...cur, dir } : null;
}

// Into word i: at its first gap, or at its start if it has none.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {number} i
 */
export function enterWord(b, cells, i) {
  const word = b.words[i];
  const [x, y] = word.cells.find(gapIn(cells)) || word.cells[0];
  return place(b, x, y, word.dir);
}

// The next (delta 1) or previous (-1) clue in list order that has a gap,
// the cursor's own clue last; null if no clue has one.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {number} delta
 */
function nextGapWord(b, cells, cur, delta) {
  const { order } = b;
  const start = order.indexOf(wordOf(b, cur)?.i ?? order[0]);
  for (let step = 1; step <= order.length; step++) {
    const i = order[(start + delta * step + order.length * 2) % order.length];
    if (b.words[i].cells.some(gapIn(cells))) return enterWord(b, cells, i);
  }
  return null;
}

// Tab, Enter and the clue bar's arrows: the next (or previous) clue with a
// gap. Once there are none, just the next clue, so a full grid with a wrong
// letter in it can still be read clue by clue.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {number} delta
 */
export function nextWord(b, cells, cur, delta) {
  const next = nextGapWord(b, cells, cur, delta);
  if (next) return next;
  const { order } = b;
  const start = order.indexOf(wordOf(b, cur)?.i ?? order[0]);
  return enterWord(b, cells, order[(start + delta + order.length) % order.length]);
}

// An arrow across the cursor's direction turns it first (where a word runs
// that way); along it, moves to the next open square, jumping over blocks.
/**
 * @param {Board} b
 * @param {Cursor} cur
 * @param {number} dx
 * @param {number} dy
 */
export function arrow(b, cur, dx, dy) {
  const dir = dx ? 'across' : 'down';
  if (dir !== cur.dir && b.wordAt[dir][cur.y][cur.x] >= 0) return place(b, cur.x, cur.y, dir);
  for (let x = cur.x + dx, y = cur.y + dy; x >= 0 && y >= 0 && x < b.w && y < b.h; x += dx, y += dy) {
    if (isCell(b, x, y)) return place(b, x, y, cur.dir);
  }
  return null;
}

// After typing in a square: the word's next gap, wrapping round to its
// start. If that filled the word's last gap, the next clue with a gap.
// With no gap to go to, the word's next square, or stay at its end.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {boolean} filledGap
 */
export function advance(b, cells, cur, filledGap) {
  const word = wordOf(b, cur);
  if (!word) return null;
  const i = posIn(word, cur.x, cur.y);
  const gap = gapIn(cells);
  const target = word.cells.slice(i + 1).find(gap) || word.cells.slice(0, i).find(gap);
  if (target) return place(b, target[0], target[1], cur.dir);
  const next = filledGap && nextGapWord(b, cells, cur, 1);
  if (next) return next;
  if (i < word.cells.length - 1) return place(b, word.cells[i + 1][0], word.cells[i + 1][1], cur.dir);
  return null;
}

// ---------- typing ----------

/**
 * @param {Cells} cells
 * @param {Edit[]} edits
 */
function withEdits(cells, edits) {
  if (!edits.length) return cells;
  const out = cells.map((row) => row.slice());
  // A new letter drops the square's Check mark, as it does in the room.
  for (const [x, y, v] of edits) {
    const { chk, ...c } = out[y][x];
    out[y][x] = { ...c, v };
  }
  return out;
}

// Puts value (a letter, or a rebus; '' empties) in the cursor's square unless
// it's locked, then advances. move = false stays put (a rebus left by
// clicking elsewhere).
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {string} value
 * @returns {Typed}
 */
export function enter(b, cells, cur, value, move = true) {
  const c = cells[cur.y][cur.x];
  /** @type {Edit[]} */
  const edits = !isLocked(c) && c.v !== value ? [[cur.x, cur.y, value]] : [];
  const filledGap = edits.length > 0 && gapIn(cells)([cur.x, cur.y]);
  const next = move && value ? advance(b, withEdits(cells, edits), cur, filledGap) : null;
  return { edits, cur: next };
}

// Empties the cursor's square; if it's already empty (or locked), steps back
// one square and empties that one instead: in the word, or from its first
// square back to where typing jumped from into it (back), or else to the
// end of the clue before it in the list.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {Cursor | null} [back]
 * @returns {Typed}
 */
export function backspace(b, cells, cur, back = null) {
  const c = cells[cur.y][cur.x];
  if (c.v && !isLocked(c)) return { edits: [[cur.x, cur.y, '']], cur: null };
  const word = wordOf(b, cur);
  if (!word) return { edits: [], cur: null };
  const i = posIn(word, cur.x, cur.y);
  /** @type {Cursor | null} */
  let to = null;
  if (i > 0) to = place(b, ...word.cells[i - 1], cur.dir);
  else if (back) to = place(b, back.x, back.y, back.dir);
  else {
    const k = b.order.indexOf(word.i);
    const prev = k > 0 ? b.words[b.order[k - 1]] : null;
    if (prev) to = place(b, ...prev.cells[prev.cells.length - 1], prev.dir);
  }
  if (!to) return { edits: [], cur: null };
  const sq = cells[to.y][to.x];
  return { edits: sq.v && !isLocked(sq) ? [[to.x, to.y, '']] : [], cur: to };
}

// Delete: empties the cursor's square and stays.
/**
 * @param {Cells} cells
 * @param {Cursor} cur
 * @returns {Typed}
 */
export function clearSquare(cells, cur) {
  const c = cells[cur.y][cur.x];
  return { edits: c.v && !isLocked(c) ? [[cur.x, cur.y, '']] : [], cur: null };
}

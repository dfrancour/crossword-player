// Moving around the grid and typing into it. Pure functions: each takes the
// board, the squares' current contents and the cursor, and says where the
// cursor goes and which squares change. The player (game.js) applies that.
//
//   board    makeBoard(puzzle)
//   cells    cells[y][x] -> { v, o?, chk? } or null for a block
//   cursor   { x, y, dir: 'across' | 'down', or in an acrostic 'acrostic' }
//
// Functions that move return the new cursor, or null to stay put. Functions
// that type return { edits: [[x, y, value]], cur: cursor or null }.

import { isLocked, wordIndex } from '../core/grid.mjs';
import { readingOf } from './kinds.mjs';

/**
 * @import { Dir, PublicPuzzle, Square } from '../core/format.mjs'
 * @import { Cursor, SnapshotCell } from '../core/protocol.mjs'
 * @typedef {ReturnType<typeof makeBoard>} Board
 * Typed without the nulls for blocks: these only reach open squares.
 * @typedef {Pick<SnapshotCell, 'v' | 'o' | 'chk'>[][]} Cells
 * @typedef {[x: number, y: number, v: string]} Edit
 * @typedef {{ edits: Edit[], cur: Cursor | null }} Typed
 */

// What moving around needs to know about a puzzle: its shape, its words, the
// word at each square, the other way through one (turn), whether arrows turn
// along the words (straight), the clues in the order they're listed (order),
// and for a word each way, those that typing and Tab go on to and backspace
// back to (after).
/** @param {Pick<PublicPuzzle, 'w' | 'h' | 'blocks' | 'words'> & { kind?: PublicPuzzle['kind'] }} puzzle */
export function makeBoard(puzzle) {
  const { w, h, blocks, words } = puzzle, { clued, onward, turn, straight } = readingOf(puzzle);
  /** @type {(dirs: Dir[]) => number[]} */
  const inDirs = (dirs) => dirs.flatMap((dir) => words.filter((word) => word.dir === dir).map((word) => word.i));
  /** @type {Record<Dir, number[]>} */
  const after = { across: inDirs(onward.across), down: inDirs(onward.down), acrostic: inDirs(onward.acrostic) };
  return { w, h, blocks, words, turn, straight, wordAt: wordIndex(w, h, words), order: inDirs(clued), after };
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

// The cursor at (x, y) facing dir, or facing the other way if no word goes
// that way there. Null if (x, y) isn't an open square.
/**
 * @param {Board} b
 * @param {number} x
 * @param {number} y
 * @param {Dir} dir
 * @returns {Cursor | null}
 */
export function place(b, x, y, dir) {
  if (!isCell(b, x, y)) return null;
  return { x, y, dir: b.wordAt[dir][y][x] < 0 ? b.turn[dir] : dir };
}

// ---------- moving ----------

/**
 * @param {Board} b
 * @param {Cursor} cur
 * @returns {Cursor | null}
 */
export function toggleDir(b, cur) {
  const dir = b.turn[cur.dir];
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

// Where the cursor is in a list of words: at its own, or, from one that isn't
// listed (the acrostic, going on to the clues), at the one its square is in.
/** @type {(b: Board, order: number[], cur: Cursor) => number} */
function placeIn(b, order, cur) {
  const at = order.indexOf(wordOf(b, cur)?.i ?? -1);
  return at >= 0 ? at : Math.max(0, order.findIndex((i) => posIn(b.words[i], cur.x, cur.y) >= 0));
}

// The next (delta 1) or previous (-1) word of a list that has a gap, from a
// place in it, whose own word is last; null if none has one.
/**
 * @param {Board} b
 * @param {number[]} order
 * @param {Cells} cells
 * @param {number} start
 * @param {number} delta
 */
function nextGapWord(b, order, cells, start, delta) {
  for (let step = 1; step <= order.length; step++) {
    const i = order[(start + delta * step + order.length * 2) % order.length];
    if (b.words[i].cells.some(gapIn(cells))) return enterWord(b, cells, i);
  }
  return null;
}

// Where a player starts in an acrostic: at the first clue with a gap, or at the
// first of all.
/**
 * @param {Board} b
 * @param {Cells} cells
 */
export function begin(b, cells) {
  return nextGapWord(b, b.order, cells, -1, 1) ?? enterWord(b, cells, b.order[0]);
}

// Tab, Enter and the clue bar's arrows: the next (or previous) clue with a gap,
// or from a word of an acrostic's quotation, the next of those. Once there are
// none, just the next, so a full grid with a wrong letter in it can still be
// read clue by clue.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {number} delta
 */
export function nextWord(b, cells, cur, delta) {
  const order = b.after[cur.dir], start = placeIn(b, order, cur);
  const next = nextGapWord(b, order, cells, start, delta);
  if (next) return next;
  return enterWord(b, cells, order[(start + delta + order.length) % order.length]);
}

// An arrow across the cursor's direction turns it first (where a word runs
// that way); along it, moves to the next open square, jumping over blocks. In
// an acrostic it goes by where the player is: from square to square of the
// quotation on the board, left and right over the ends of its rows, as it's read;
// left and right along an answer, whose squares are in a line by its clue, and on
// into the clue after or before; up or down from it to that clue, at its first gap
// (cells: to find it); along the acrostic, to its ends.
/**
 * @param {Board} b
 * @param {Cursor} cur
 * @param {number} dx
 * @param {number} dy
 * @param {Cells} [cells]
 */
export function arrow(b, cur, dx, dy, cells) {
  const word = wordOf(b, cur);
  if (!b.straight && word && cur.dir !== 'across') {
    const at = b.order.indexOf(word.i), next = at < 0 ? undefined : b.order[at + dx + dy];
    if (dx) {
      const to = word.cells[posIn(word, cur.x, cur.y) + dx] ?? (next === undefined ? null : b.words[next].cells.at(dx > 0 ? 0 : -1));
      return to ? place(b, ...to, cur.dir) : null;
    }
    if (at >= 0) return cells && next !== undefined ? enterWord(b, cells, next) : null;
  }
  const along = dx ? 'across' : 'down';
  if (b.straight && along !== cur.dir && b.wordAt[along][cur.y][cur.x] >= 0) return place(b, cur.x, cur.y, along);
  // Up or down off the acrostic's row is onto the board.
  const dir = cur.dir === 'acrostic' ? 'across' : cur.dir;
  for (let x = cur.x + dx, y = cur.y + dy; y >= 0 && y < b.h; x += dx, y += dy) {
    if (x < 0 || x >= b.w) {
      if (b.straight) return null;
      // Off the end of a row of the quotation, onto the one it's read on to.
      y += dx;
      x = dx > 0 ? 0 : b.w - 1;
    }
    if (isCell(b, x, y)) return place(b, x, y, dir);
  }
  return null;
}

// After typing in a square: the word's next gap, wrapping round to its
// start. If that filled the word's last gap, the next word with a gap: the next
// clue, or from a word of an acrostic's quotation, the next of those.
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
  // From the acrostic, to the first clue, whichever square of it was last.
  const order = b.after[cur.dir], start = cur.dir === 'acrostic' ? -1 : placeIn(b, order, cur);
  const next = filledGap && nextGapWord(b, order, cells, start, 1);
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
// end of the word before it in the list.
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
    const order = b.after[cur.dir], k = order.indexOf(word.i);
    const prev = k > 0 ? b.words[order[k - 1]] : null;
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

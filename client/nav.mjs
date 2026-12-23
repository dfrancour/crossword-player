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
 *
 * What typing along an acrostic leaves behind it, till the cursor moves: the
 * squares it has just gone past, as they had letters, and whether it has filled
 * the answer it's in.
 * @typedef {{ passed: Square[], full: boolean }} Trail
 */

// What moving around needs to know about a puzzle: its shape, its words, the
// word at each square, the other way through one (turn), whether arrows turn
// along the words (straight), the clues in the order they're listed (order),
// for a word each way, those that typing goes on to and backspace back to, and
// the ways it stays on a word it has filled (stays).
/** @param {Pick<PublicPuzzle, 'w' | 'h' | 'blocks' | 'words'> & { kind?: PublicPuzzle['kind'] }} puzzle */
export function makeBoard(puzzle) {
  const { w, h, blocks, words } = puzzle, { clued, onward, stays, turn, straight } = readingOf(puzzle);
  /** @type {(dirs: Dir[]) => number[]} */
  const inDirs = (dirs) => dirs.flatMap((dir) => words.filter((word) => word.dir === dir).map((word) => word.i));
  /** @type {Record<Dir, number[]>} */
  const after = { across: inDirs(onward.across), down: inDirs(onward.down), acrostic: inDirs(onward.acrostic) };
  return { w, h, blocks, words, turn, straight, stays, wordAt: wordIndex(w, h, words), order: inDirs(clued), after };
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
// listed (a word of an acrostic's quotation, going by the clues), at the one
// its square is in.
/** @type {(b: Board, order: number[], cur: Cursor) => number} */
function placeIn(b, order, cur) {
  const at = order.indexOf(wordOf(b, cur)?.i ?? -1);
  return at >= 0 ? at : Math.max(0, order.findIndex((i) => posIn(b.words[i], cur.x, cur.y) >= 0));
}

// The next (delta 1) or previous (-1) word of a list that has a gap, the
// cursor's own last; null if none has one.
/**
 * @param {Board} b
 * @param {number[]} order
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {number} delta
 */
function nextGapWord(b, order, cells, cur, delta) {
  const start = placeIn(b, order, cur);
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
  const { order } = b;
  const next = nextGapWord(b, order, cells, cur, delta);
  if (next) return next;
  const start = placeIn(b, order, cur);
  return enterWord(b, cells, order[(start + delta + order.length) % order.length]);
}

// An arrow across the cursor's direction turns it first (where a word runs
// that way); along it, moves to the next open square, jumping over blocks. In
// an acrostic, whose answers run no way at all, it only ever moves, and along
// the acrostic itself, left and right follow its row.
/**
 * @param {Board} b
 * @param {Cursor} cur
 * @param {number} dx
 * @param {number} dy
 */
export function arrow(b, cur, dx, dy) {
  if (cur.dir === 'acrostic' && dx) {
    const row = wordOf(b, cur), to = row?.cells[posIn(row, cur.x, cur.y) + dx];
    return to ? place(b, ...to, cur.dir) : null;
  }
  const along = dx ? 'across' : 'down';
  if (b.straight && along !== cur.dir && b.wordAt[along][cur.y][cur.x] >= 0) return place(b, cur.x, cur.y, along);
  // Up or down off the acrostic's row is onto the board.
  const dir = cur.dir === 'acrostic' ? b.turn.acrostic : cur.dir;
  for (let x = cur.x + dx, y = cur.y + dy; x >= 0 && y >= 0 && x < b.w && y < b.h; x += dx, y += dy) {
    if (isCell(b, x, y)) return place(b, x, y, dir);
  }
  return null;
}

// After typing in a square: the word's next gap, wrapping round to its
// start. If that filled the word's last gap, the next word with a gap: the next
// clue, or from a word of an acrostic's quotation, the next of those.
// An acrostic's answer is stayed on, to see where its letters went.
// With no gap to go to, the word's next square, or stay at its end; along the
// quotation, on to the next word.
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
  if (filledGap && b.stays.includes(cur.dir)) return null;
  const next = filledGap && nextGapWord(b, b.after[cur.dir], cells, cur, 1);
  if (next) return next;
  if (i < word.cells.length - 1) return place(b, word.cells[i + 1][0], word.cells[i + 1][1], cur.dir);
  // The quotation is read on from word to word.
  const read = !b.straight && cur.dir === 'across' && b.words[b.after.across[b.after.across.indexOf(word.i) + 1]];
  return read ? place(b, ...read.cells[0], cur.dir) : null;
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

// The squares of an acrostic from one to another further on that typing goes
// past: the rest of the word, and in the quotation, every word on the way.
/** @type {(b: Board, from: Cursor, to: Cursor) => Square[]} */
function between(b, from, to) {
  const word = wordOf(b, from), next = wordOf(b, to);
  if (!word || !next) return [];
  const i = posIn(word, from.x, from.y), j = posIn(next, to.x, to.y);
  if (word === next) return j > i ? word.cells.slice(i + 1, j) : [...word.cells.slice(i + 1), ...word.cells.slice(0, j)];
  const order = b.after[from.dir], k = order.indexOf(word.i), n = order.indexOf(next.i);
  const over = n > k ? order.slice(k + 1, n).flatMap((w) => b.words[w].cells) : [];
  return [...word.cells.slice(i + 1), ...over, ...next.cells.slice(0, j)];
}

// Types a letter along an acrostic. Its letters come from two sides, so a word
// is often half there by the time it's guessed, and whoever then types all of
// it means the letters that are there too: one that typing has just gone past,
// typed next, is stepped over (stepped) and changes nothing. On from an answer
// that's full, typing goes to the next. at: where the letter was typed.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {string} letter
 * @param {Trail | null} trail  as this last returned it, or null if the cursor has moved since
 * @returns {Typed & { at: Cursor, trail: Trail, stepped: Square | null }}
 */
export function typeAlong(b, cells, cur, letter, trail) {
  let at = cur, passed = trail?.passed ?? [];
  const on = trail?.full && nextGapWord(b, b.after[cur.dir], cells, cur, 1);
  if (on) {
    at = on;
    const cs = wordOf(b, on)?.cells ?? [];
    passed = cs.slice(0, posIn({ cells: cs }, on.x, on.y));
  }
  const [next, ...rest] = passed;
  if (next && cells[next[1]][next[0]].v === letter) {
    return { edits: [], cur: on || null, at, trail: { passed: rest, full: false }, stepped: next };
  }
  const { edits, cur: to } = enter(b, cells, at, letter);
  const full = !to && edits.length > 0 && b.stays.includes(at.dir);
  return { edits, cur: to ?? (on || null), at, trail: { passed: to ? between(b, at, to) : [], full }, stepped: null };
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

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

export const otherDir = (dir) => (dir === 'across' ? 'down' : 'across');

// What moving around needs to know about a puzzle: its shape, its words, the
// word at each square, and the clue-list order (across, then down).
export function makeBoard({ w, h, blocks, words }) {
  const inDir = (dir) => words.filter((word) => word.dir === dir).map((word) => word.i);
  return { w, h, blocks, words, wordAt: wordIndex(w, h, words), order: [...inDir('across'), ...inDir('down')] };
}

export const isCell = (b, x, y) => x >= 0 && y >= 0 && x < b.w && y < b.h && !b.blocks[y][x];
export const wordOf = (b, { x, y, dir }) => b.words[b.wordAt[dir][y][x]];
const posIn = (word, x, y) => word.cells.findIndex(([cx, cy]) => cx === x && cy === y);
const emptyIn = (cells) => ([x, y]) => !cells[y][x].v;

// The cursor at (x, y) facing dir, or facing the other way if no word runs
// in dir there. Null if (x, y) isn't an open square.
export function place(b, x, y, dir) {
  if (!isCell(b, x, y)) return null;
  return { x, y, dir: b.wordAt[dir][y][x] < 0 ? otherDir(dir) : dir };
}

// ---------- moving ----------

export function toggleDir(b, cur) {
  const dir = otherDir(cur.dir);
  return b.wordAt[dir][cur.y][cur.x] >= 0 ? { ...cur, dir } : null;
}

// Into word i: at its first empty square when skipping filled ones, else at its start.
export function enterWord(b, cells, i, skip) {
  const word = b.words[i];
  const [x, y] = (skip && word.cells.find(emptyIn(cells))) || word.cells[0];
  return place(b, x, y, word.dir);
}

// The next (delta 1) or previous (-1) clue in list order. When skipping
// filled squares, the next one that still has an empty square.
export function nextWord(b, cells, cur, delta, skip) {
  const { order } = b;
  const start = order.indexOf(wordOf(b, cur)?.i ?? order[0]);
  for (let step = 1; step <= order.length; step++) {
    const i = order[(start + delta * step + order.length * 2) % order.length];
    if (!skip || b.words[i].cells.some(emptyIn(cells)) || step === order.length) return enterWord(b, cells, i, skip);
  }
  return null;
}

// An arrow across the cursor's direction turns it first (where a word runs
// that way); along it, moves to the next open square, jumping over blocks.
export function arrow(b, cur, dx, dy) {
  const dir = dx ? 'across' : 'down';
  if (dir !== cur.dir && b.wordAt[dir][cur.y][cur.x] >= 0) return place(b, cur.x, cur.y, dir);
  for (let x = cur.x + dx, y = cur.y + dy; x >= 0 && y >= 0 && x < b.w && y < b.h; x += dx, y += dy) {
    if (isCell(b, x, y)) return place(b, x, y, cur.dir);
  }
  return null;
}

// After filling a square. When skipping filled squares: the word's next
// empty square (wrapping round to its start), or, if that filled the word's
// last gap, the next clue. Otherwise: the next square of the word.
export function advance(b, cells, cur, wasEmpty, skip) {
  const word = wordOf(b, cur);
  if (!word) return null;
  const i = posIn(word, cur.x, cur.y);
  if (skip) {
    const empty = emptyIn(cells);
    const target = word.cells.slice(i + 1).find(empty) || word.cells.slice(0, i).find(empty);
    if (target) return place(b, target[0], target[1], cur.dir);
    if (wasEmpty) return nextWord(b, cells, cur, 1, skip);
  }
  if (i < word.cells.length - 1) return place(b, word.cells[i + 1][0], word.cells[i + 1][1], cur.dir);
  return null;
}

// ---------- typing ----------

function withEdits(cells, edits) {
  if (!edits.length) return cells;
  const out = cells.map((row) => row.slice());
  for (const [x, y, v] of edits) out[y][x] = { ...out[y][x], v };
  return out;
}

// Puts value (a letter, or a rebus; '' empties) in the cursor's square unless
// it's locked, then advances. move = false stays put (a rebus left by
// clicking elsewhere).
export function enter(b, cells, cur, value, skip, move = true) {
  const c = cells[cur.y][cur.x];
  const edits = !isLocked(c) && c.v !== value ? [[cur.x, cur.y, value]] : [];
  const next = move && value ? advance(b, withEdits(cells, edits), cur, !c.v, skip) : null;
  return { edits, cur: next };
}

// Empties the cursor's square; if it's already empty (or locked), steps back
// one square in the word and empties that one instead.
export function backspace(b, cells, cur) {
  const c = cells[cur.y][cur.x];
  if (c.v && !isLocked(c)) return { edits: [[cur.x, cur.y, '']], cur: null };
  const word = wordOf(b, cur);
  const i = word ? posIn(word, cur.x, cur.y) : -1;
  if (i <= 0) return { edits: [], cur: null };
  const [x, y] = word.cells[i - 1];
  const prev = cells[y][x];
  return { edits: prev.v && !isLocked(prev) ? [[x, y, '']] : [], cur: place(b, x, y, cur.dir) };
}

// Delete: empties the cursor's square and stays.
export function clearSquare(cells, cur) {
  const c = cells[cur.y][cur.x];
  return { edits: c.v && !isLocked(c) ? [[cur.x, cur.y, '']] : [], cur: null };
}

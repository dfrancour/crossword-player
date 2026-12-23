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
 * @typedef {Pick<SnapshotCell, 'v' | 'o' | 'chk' | 'by'>[][]} Cells
 * @typedef {[x: number, y: number, v: string]} Edit
 * @typedef {{ edits: Edit[], cur: Cursor | null }} Typed
 *
 * What typing along an acrostic knows of what came before, till the player
 * moves the cursor themselves (typeAlong):
 *   way     the filled squares between the last letter that went in and the
 *           cursor, any of which may be typed again
 *   starts  where in that they may begin: at its beginning, and at each word's
 *   spots   where in it they may have got to
 *   run     the letters of it typed since
 *   gaps    they fill the gaps, and type no letter that's there
 *   over    they went to this square, letter and all, to type over it
 *   undo    what backspace takes back: where the last key found things, and
 *           what it put where
 * @typedef {{ way: Square[], starts: number[], spots: number[], run: string, gaps: boolean,
 *   over: boolean, undo: { cur: Cursor, trail: Trail, put: Edit[] } | null }} Trail
 */

// What moving around needs to know about a puzzle: its shape, its words, the
// word at each square, the other way through one (turn), whether arrows turn
// along the words (straight), the clues in the order they're listed (order),
// and for a word each way, those that typing goes on to and backspace back to.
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
// listed (a word of an acrostic's quotation, going by the clues), at the one
// its square is in.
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

// Where a player starts: at the first clue with a gap, or at the first of all.
/**
 * @param {Board} b
 * @param {Cells} cells
 */
export function begin(b, cells) {
  return nextGapWord(b, b.order, cells, -1, 1) ?? enterWord(b, cells, b.order[0]);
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
  const { order } = b, start = placeIn(b, order, cur);
  const next = nextGapWord(b, order, cells, start, delta);
  if (next) return next;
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
// An acrostic's quotation is read forwards: it never goes back to the start of a
// word.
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
  const gap = gapIn(cells), reads = !b.straight && cur.dir === 'across';
  const target = word.cells.slice(i + 1).find(gap) || (!reads && word.cells.slice(0, i).find(gap));
  if (target) return place(b, target[0], target[1], cur.dir);
  // From the acrostic, to the first clue, whichever square of it was last.
  const order = b.after[cur.dir], start = cur.dir === 'acrostic' ? -1 : placeIn(b, order, cur);
  const next = filledGap && nextGapWord(b, order, cells, start, 1);
  if (next) return next;
  if (i < word.cells.length - 1) return place(b, word.cells[i + 1][0], word.cells[i + 1][1], cur.dir);
  // The quotation is read on from word to word.
  const read = reads && b.words[b.after.across[b.after.across.indexOf(word.i) + 1]];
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

// The filled squares an acrostic's typing goes past, from one to the next gap
// (or, with none left, to the end of the word), and where in them a word starts:
// the rest of the word; in the quotation, every full word on the way; and those
// before the gap in its own.
/** @type {(b: Board, from: Cursor, to: Cursor | null) => { way: Square[], starts: number[] }} */
function between(b, from, to) {
  const word = wordOf(b, from), next = to && wordOf(b, to);
  if (!word) return { way: [], starts: [] };
  const i = posIn(word, from.x, from.y) + 1, j = to && next ? posIn(next, to.x, to.y) : 0;
  if (word === next && j >= i) return { way: word.cells.slice(i, j), starts: [] };
  const way = word.cells.slice(i), starts = [];
  if (next && from.dir === 'across') {
    const order = b.after.across, end = order.indexOf(next.i);
    for (let at = (order.indexOf(word.i) + 1) % order.length; at !== end; at = (at + 1) % order.length) {
      starts.push(way.length);
      way.push(...b.words[order[at]].cells);
    }
  }
  if (next) {
    starts.push(way.length);
    way.push(...next.cells.slice(0, j));
  }
  return { way, starts };
}

/** @type {Pick<Trail, 'starts' | 'spots' | 'run'>} */
const ANEW = { starts: [0], spots: [0], run: '' };

// The trail of a player who has just come to a square. entered: they chose its
// word, not the square, and may type the letters before its first gap.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @returns {Trail}
 */
export function setOut(b, cells, cur, entered = false) {
  const over = !gapIn(cells)([cur.x, cur.y]), word = wordOf(b, cur);
  const way = entered && !over && word ? word.cells.slice(0, posIn(word, cur.x, cur.y)) : [];
  return { way, ...ANEW, gaps: false, over, undo: null };
}

// Types a letter along an acrostic. Its letters come from two sides, so a word is
// often half there by the time it's guessed. Some then type all of it, some stop
// once it's full, and some type only what's missing. So:
//
//   A letter goes in the cursor's square, which is the next gap, unless it's the
//   next of those there already on the way to it. Then it's stepped over, and
//   nothing changes. The way may be taken up at the start of any word on it.
//
//   Once a letter fits nowhere on the way, those stepped over were for the gaps,
//   and go in, before it. A player who goes from one gap to the next in a word
//   without typing the letters between is filling gaps, and nothing is stepped
//   over till the next word. (Anyone may begin a word at its first gap.)
//
// Only a square that the player went to is typed over, or the cursor's once the
// board has no gaps, and then those after it, one by one, till a gap or the
// word's end.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {string} letter
 * @param {Trail | null} trail  as this last returned it, or takeBack or setOut
 * @returns {Typed & { ways: Dir[], trail: Trail, stepped: Square | null }}  ways: which way each letter was typed
 */
export function typeAlong(b, cells, cur, letter, trail) {
  const was = trail ?? setOut(b, cells, cur);
  /** @type {Edit[]} */
  const edits = [];
  /** @type {Dir[]} */
  const ways = [];
  let at = cur, t = was, now = cells;
  /** @type {Square | null} */
  let stepped = null;
  const inGap = () => gapIn(now)([at.x, at.y]);

  // On to the next gap. With none left the cursor stays.
  /** @param {Trail} from */
  function goOn(from) {
    const next = advance(b, now, at, true), to = next && gapIn(now)([next.x, next.y]) ? next : null;
    const { way, starts } = between(b, at, to), more = starts.map((k) => from.way.length + k);
    const gaps = from.gaps && (!to || wordOf(b, to) === wordOf(b, at));
    t = { ...from, way: [...from.way, ...way], starts: [...from.starts, ...more], spots: [...from.spots, ...more], gaps, over: false };
    at = to ?? at;
  }
  /** @param {string} l */
  function put(l) {
    const typed = enter(b, now, at, l, false);
    edits.push(...typed.edits);
    ways.push(...typed.edits.map(() => at.dir));
    now = withEdits(now, typed.edits);
    const word = wordOf(b, at), next = t.over && word?.cells[posIn(word, at.x, at.y) + 1];
    if (next && !gapIn(now)(next)) at = { ...at, x: next[0], y: next[1] };
    else goOn({ ...t, way: [], ...ANEW });
  }
  /** @param {string} l */
  function type(l) {
    if (t.over) return put(l);
    // Someone else has filled the cursor's square, or a letter has been taken out
    // since there were no gaps.
    if (!inGap()) goOn({ ...t, way: [...t.way, [at.x, at.y]] });
    const { way, starts, spots, run } = t, end = way.length;
    const ahead = spots.filter((k) => k < end), on = t.gaps ? [] : ahead.filter((k) => now[way[k][1]][way[k][0]].v === l).map((k) => k + 1);
    if (on.length) {
      stepped = way[on[0] - 1];
      // From the end of a word they may go on to any after it.
      const later = starts.filter((k) => on.some((j) => j < k && starts.includes(j)));
      t = { ...t, spots: [...new Set([...on, ...later])], run: run + l };
      return;
    }
    // They may have got to a gap on the way, one that Check has marked since.
    const gap = run ? ahead.map((k) => way[k]).find(gapIn(now)) : null;
    if (gap) {
      at = { ...at, x: gap[0], y: gap[1] };
      put(l);
    } else if (inGap()) {
      const there = spots.includes(end), letters = there ? [l] : [...run, l];
      const word = wordOf(b, at), first = way[starts.at(-1) ?? 0]; // of those before the gap in its word
      if (!there && word && first && posIn(word, ...first) > 0) t = { ...t, gaps: true };
      put(letters[0]);
      letters.slice(1).forEach(type);
    } else if (!edits.length) {
      // No gaps when the key was pressed, that is.
      t = { ...t, over: true };
      put(l);
    }
  }

  type(letter);
  const moved = at.x !== cur.x || at.y !== cur.y || at.dir !== cur.dir;
  const did = moved || stepped || edits.length;
  return { edits, ways, cur: moved ? at : null, stepped, trail: did ? { ...t, undo: { cur, trail: was, put: edits } } : was };
}

// Backspace along an acrostic takes back the last key, whatever it did. With none
// to take back it's as in a crossword, but someone else's letter (not by) that the
// player hadn't gone to is only gone to.
/**
 * @param {Board} b
 * @param {Cells} cells
 * @param {Cursor} cur
 * @param {Trail | null} trail
 * @param {string | null} [by]
 * @returns {Typed & { trail: Trail }}
 */
export function takeBack(b, cells, cur, trail, by) {
  if (trail?.undo) {
    const { put, ...was } = trail.undo;
    const still = put.filter(([x, y, v]) => cells[y][x].v === v && !isLocked(cells[y][x]));
    return { edits: still.map(([x, y]) => [x, y, '']), ...was };
  }
  const { edits, cur: to } = backspace(b, cells, cur);
  const out = !to && trail?.over ? edits : edits.filter(([x, y]) => cells[y][x].by === by);
  const next = setOut(b, withEdits(cells, out), to ?? cur);
  return { edits: out, cur: to, trail: { ...next, over: next.over || !to } };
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

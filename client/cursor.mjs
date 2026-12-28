// The player on the grid: the square they're in, which way they're going, the
// letters so far while several go in one square, and what their keys, presses
// and picks of a clue do with those. Where each leads is nav.mjs's; the letters
// themselves are the room's, so they go to `enter`, and game.js draws it all.

import { isLocked } from '../core/grid.mjs';
import * as nav from './nav.mjs';

/**
 * @import { Dir, PublicPuzzle, Square } from '../core/format.mjs'
 * @import { Cursor } from '../core/protocol.mjs'
 * @import { Typing } from './keys.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { Board, Cells, Edit, Typed } from './nav.mjs'
 * @import { Now } from './page.mjs'
 */

/**
 * @param {object} how
 * @param {PublicPuzzle} how.puzzle
 * @param {Board} how.grid                the puzzle, indexed for moving around
 * @param {Reading} how.reading
 * @param {Now} how.now
 * @param {() => boolean} how.canEdit
 * @param {() => boolean} how.arriving    the board isn't in yet, and everything stays put
 * @param {(list: Edit[], dir: Dir) => Square[]} how.enter  takes what's typed; returns the squares that were empty
 * @param {(squares: Square[], dir: Dir) => void} how.onFilled  those, once they're drawn
 * @param {() => void} how.onMoved        before it's drawn
 * @param {() => void} how.render
 */
export function createCursor({ puzzle, grid, reading, now, canEdit, arriving, enter, onFilled, onMoved, render }) {
  const first = puzzle.words.find((w) => w.dir === reading.clued[0]) ?? puzzle.words[0];
  /** @type {Cursor} */
  let cur = { x: first.cells[0][0], y: first.cells[0][1], dir: first.dir };
  /** @type {string | null} */
  let rebus = null;             // buffer while entering a multi-letter square
  // Where typing last jumped from into another word, until the cursor moves.
  /** @type {Cursor | null} */
  let jumpedFrom = null;
  // Which way the last move went through the clues, or an acrostic's quotation,
  // so the clue card can slide in from that side: 1 for next, -1 for previous.
  let step = 0;
  let typing = false;           // what's being drawn is for a key that typed
  let begun = false;

  // The squares for nav.mjs, which only reaches open ones.
  const open = () => /** @type {Cells} */ (now.cells);

  // Moves the cursor (entering a rebus being typed, if it leaves the square).
  // Null stays put, and so does everything till the board is in.
  /** @param {Cursor | null} next */
  function moveTo(next) {
    if (!next || arriving()) return;
    if (rebus !== null && (next.x !== cur.x || next.y !== cur.y)) commitRebus(false);
    cur = next;
    jumpedFrom = null;
    onMoved();
    render();
  }

  function turn() { moveTo(nav.toggleDir(grid, cur)); }

  // What a key did (from nav.mjs): its edits, then its move, drawn once for both.
  /** @param {Typed} typed */
  function apply({ edits, cur: next }) {
    const { dir } = cur, filled = edits.length ? enter(edits, dir) : [];
    typing = true;
    if (next) moveTo(next);
    else if (edits.length) render();
    typing = false;
    onFilled(filled, dir);
  }

  /** @param {boolean} move */
  function commitRebus(move) {
    const value = rebus ?? '';
    rebus = null;
    apply(nav.enter(grid, open(), cur, value, move));
    render();
  }

  /** @type {Typing} */
  const keys = {
    letter(ch) {
      if (!canEdit()) return;
      if (rebus !== null) {
        if (rebus.length < 8) rebus += ch;
        return render();
      }
      const was = cur;
      apply(nav.enter(grid, open(), cur, ch));
      // Typing that went on to another word: backspace from its start comes back.
      if (cur !== was && nav.wordOf(grid, cur) !== nav.wordOf(grid, was)) jumpedFrom = was;
    },
    back() {
      if (!canEdit()) return;
      if (rebus !== null) {
        rebus = rebus.slice(0, -1);
        return render();
      }
      apply(nav.backspace(grid, open(), cur, jumpedFrom));
    },
    clear() { if (canEdit()) apply(nav.clearSquare(open(), cur)); },
    arrow(dx, dy) { moveTo(nav.arrow(grid, cur, dx, dy, open())); },
    next(delta) { step = delta; moveTo(nav.nextWord(grid, open(), cur, delta)); step = 0; },
    turn,
    rebus() {
      // An acrostic's squares have a letter each.
      if (!canEdit() || !reading.rebus) return;
      if (rebus === null) {
        const c = now.cells[cur.y][cur.x];
        if (!c || isLocked(c)) return;
        rebus = c.v || '';
        render();
      } else {
        commitRebus(true);
      }
    },
  };

  return {
    keys,
    get at() { return cur; },
    get rebus() { return rebus; },
    get step() { return step; },
    get typing() { return typing; },
    // A player starts an acrostic at its first gap, when they come late or back too:
    // their first letter is never typed over someone's. Returns whether they have now.
    setOut() {
      if (grid.straight || begun || !now.snap?.started || now.snap.paused) return false;
      begun = true;
      cur = nav.begin(grid, open()) ?? cur;
      return true;
    },
    // A square pressed, going a way through it if there's one there.
    /** @param {number} x @param {number} y @param {Dir} dir */
    place(x, y, dir) { moveTo(nav.place(grid, x, y, dir)); },
    // A square of the board pressed. In a crossword the one the player is on turns.
    // An acrostic has a place for each way: on the board it's the quotation's, and
    // never a turn, as typing may have brought them to that square already.
    /** @param {number} x @param {number} y */
    press(x, y) {
      if (!reading.onBoard && x === cur.x && y === cur.y) turn();
      else moveTo(nav.place(grid, x, y, reading.onBoard ?? cur.dir));
    },
    // A clue pressed: at its first gap. In an acrostic the clue of the player's own
    // square keeps them in it, as Space does, so that turning there and back changes
    // nothing.
    /** @param {number} i */
    toWord(i) {
      const { dir } = puzzle.words[i], own = reading.onBoard && grid.wordAt[dir][cur.y][cur.x] === i;
      moveTo(own ? nav.place(grid, cur.x, cur.y, dir) : nav.enterWord(grid, open(), i));
    },
    // Lets go of a rebus half typed, as the board is paused or solved.
    drop() { rebus = null; },
  };
}

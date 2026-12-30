// How a puzzle's words are gone through and spoken of: a crossword's, which run
// across and down with a clue each, or an acrostic's, where only the answers
// have clues and the rest are the quotation's words and the acrostic
// (core/acrostic.mjs). The player's parts ask this rather than which kind it is.

import { LETTERED, NUMBERED } from './refs.mjs';

/**
 * @import { Dir, Kind, PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Naming } from './refs.mjs'
 * @typedef {object} Reading
 * @property {Dir[]} clued                 the ways whose words have clues, as they're listed
 * @property {Record<Dir, string>} lists   what each list of clues is called
 * @property {Record<Dir, Dir>} turn       the other way through a square
 * @property {Record<Dir, Dir[]>} onward   the words typing goes on to from a full one, and Tab from any
 * @property {boolean} straight            whether words run in lines, so that an arrow can turn along one
 * @property {Dir | null} onBoard          the way a press on the board goes, whichever the player was going. Null: that one, and a press on their own square turns
 * @property {boolean} quoted              whether the grid is a quotation, which heads the results
 * @property {boolean} rebus               whether a square can have several letters
 * @property {string} record               what its fastest solve is a record for, if not for its size: "Fastest acrostic"
 * @property {(w: Word) => Square[]} marked  the squares that print a word's number, or its letter
 * @property {Dir[]} spread              those whose squares are shown again by their clue, as they're apart on the board
 * @property {(w: Word) => string} chip    a word's name by its clue: "14A"
 * @property {(w: Word) => string} name    and in a sentence: "14A", "clue D"
 * @property {(w: Word) => string} ref     and on a chip. A clue's is as a message writes it (refs.mjs): "#14A", "#D"
 * @property {(w: Word) => string} spoken  and as a screen reader says it: "14 across"
 * @property {Naming} naming               how a chat message names a clue
 * @property {string} board                what a screen reader calls the grid
 * @property {string} turns                what a press on the clue bar does, where that's the same all over it
 * @property {Record<Dir, string> | null} key  what the key for that says, on a touch screen's keyboard: the way it goes. A crossword has a rebus key there
 */

/** @type {Dir[]} */
const BOTH = ['across', 'down'];

/** @type {Record<Kind, Reading>} */
const KINDS = {
  crossword: {
    clued: BOTH,
    lists: { across: 'Across', down: 'Down', acrostic: '' },
    turn: { across: 'down', down: 'across', acrostic: 'across' },
    onward: { across: BOTH, down: BOTH, acrostic: BOTH },
    straight: true,
    onBoard: null,
    quoted: false,
    rebus: true,
    record: '',
    spread: [],
    marked: (w) => w.cells.slice(0, 1),
    chip: (w) => `${w.num}${w.dir === 'across' ? 'A' : 'D'}`,
    name: (w) => `${w.num}${w.dir === 'across' ? 'A' : 'D'}`,
    ref: (w) => `#${w.num}${w.dir === 'across' ? 'A' : 'D'}`,
    spoken: (w) => `${w.num} ${w.dir}`,
    naming: NUMBERED,
    board: 'Crossword grid',
    turns: 'Tap to switch direction',
    key: null,
  },
  acrostic: {
    clued: ['down'],
    lists: { across: '', down: 'Clues', acrostic: '' },
    turn: { across: 'down', down: 'across', acrostic: 'down' },
    // The acrostic is the only one of its kind: from there, on to the clues.
    onward: { across: ['across'], down: ['down'], acrostic: ['down'] },
    straight: false,
    onBoard: 'across',
    quoted: true,
    rebus: false,
    record: 'acrostic',
    spread: ['down'],
    marked: (w) => (w.dir === 'down' ? w.cells : []),
    chip: (w) => (w.dir === 'down' ? w.num : w.dir === 'across' ? 'Quote' : 'Acrostic'),
    name: (w) => (w.dir === 'down' ? `clue ${w.num}` : w.dir === 'across' ? 'a word of the quotation' : 'the acrostic'),
    ref: (w) => (w.dir === 'down' ? `#${w.num}` : w.dir === 'across' ? 'Word' : 'Acrostic'),
    spoken: (w) => (w.dir === 'down' ? `Clue ${w.num}` : w.dir === 'across' ? 'A word of the quotation' : 'The acrostic'),
    naming: LETTERED,
    board: 'Quotation',
    turns: '',
    key: { across: 'Clue', down: 'Quote', acrostic: 'Clue' },
  },
};

/** @param {Partial<Pick<PublicPuzzle, 'kind'>>} puzzle */
export const readingOf = ({ kind = 'crossword' }) => KINDS[kind] ?? KINDS.crossword;

// A word's stretches of squares side by side, each to be drawn round or brought
// into view as one: the whole of a crossword's word, and as many as there are
// of one whose squares are here and there. A word of a quotation has one a row:
// DON'T goes on over its apostrophe's square.
/** @type {WeakMap<Square[], Square[][]>} */
const stretches = new WeakMap();
/** @param {Pick<Word, 'dir' | 'cells'>} word @returns {Square[][]} */
export function stretchesOf({ dir, cells }) {
  const known = stretches.get(cells);
  if (known) return known;
  const [[x0, y0]] = cells;
  /** @type {Square[][]} */
  let out = [cells];
  if (!cells.every(([x, y], k) => x === x0 && y === y0 + k)) {
    out = [];
    for (const [x, y] of cells.toSorted((a, b) => a[1] - b[1] || a[0] - b[0])) {
      const last = out.at(-1)?.at(-1);
      if (last && last[1] === y && (dir === 'across' || last[0] === x - 1)) out.at(-1)?.push([x, y]);
      else out.push([[x, y]]);
    }
  }
  stretches.set(cells, out);
  return out;
}

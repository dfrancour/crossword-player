// The quotation as running text. On the board its words break at the ends of the
// rows; here they're whole, among those before and after, which is how the next
// one is guessed. Every letter has a place of its own, so nothing moves as they
// come. There's one of it, and clues.mjs says where it is: under the clues,
// where all of it fits, or else in the bar over the board while the player goes
// along it, some lines at a time.

import { copyOf, drawCopies } from './copies.mjs';

/**
 * @import { PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Now } from './page.mjs'
 */

/** @param {PublicPuzzle} puzzle @param {(at: Square) => void} onSquare  one of its squares has been pressed */
export function createPassage(puzzle, onSquare) {
  const el = document.createElement('div');
  el.className = 'passage';
  el.setAttribute('aria-hidden', 'true'); // the entry's label says where the player is
  /** @type {Map<number, HTMLElement>} */
  const wordEls = new Map();
  /** @type {Map<EventTarget, Square>} */
  const squareAt = new Map();
  const copies = puzzle.words.filter((w) => w.dir === 'across').flatMap((w) => {
    const word = document.createElement('span');
    wordEls.set(w.i, word);
    const letters = w.cells.map((square) => {
      const i = document.createElement('i');
      squareAt.set(i, square);
      word.append(i);
      return copyOf(i, i, square);
    });
    el.append(word);
    return letters;
  });
  /** @param {Event} e @returns {Square | null} */
  const pressed = (e) => squareAt.get(/** @type {EventTarget} */ (e.target)) ?? null;
  el.addEventListener('click', (e) => { const at = pressed(e); if (at) onSquare(at); });

  /** @type {Word | null} */
  let on = null;
  let wraps = false;       // it's on more than one line
  /** @type {Now['cur'] | null} */
  let at = null;           // where the player was when it was last brought into view
  const lineOf = () => parseFloat(getComputedStyle(el).getPropertyValue('--pitch'));
  return {
    el,
    copies,
    pressed,
    // The word of it the player is going along is in squares; an answer's
    // letters are lit wherever they are in it.
    /** @param {Now} now */
    draw(now) {
      const { word: w } = now, along = w?.dir === 'across' ? w : null;
      if (on !== along) {
        if (on) wordEls.get(on.i)?.classList.remove('on');
        if (along) wordEls.get(along.i)?.classList.add('on');
        on = along;
        at = null;
      }
      drawCopies(copies, now, (s) => !!w && w.dir !== 'acrostic' && now.wordOf(s.x, s.y, w.dir) === w);
    },
    // Brings the player's square to the middle of the lines that show, with
    // whole lines round it. It measures the page, so only for a new word, or
    // along one that's on more than one line. glide: from the last one.
    /** @param {Now} now @param {boolean} glide */
    show({ cur }, glide) {
      const word = on && wordEls.get(on.i);
      if (!on || !word || at === cur || (at && !wraps)) return;
      at = cur;
      const line = lineOf(), i = /** @type {HTMLElement} */ (word.children[on.cells.findIndex(([x, y]) => x === cur.x && y === cur.y)]);
      wraps = word.offsetHeight > 1.5 * line;
      const [k, shown] = [i.offsetTop, el.clientHeight].map((px) => Math.floor(px / line + 0.1));
      el.scrollTo({ top: Math.max(0, k - Math.floor((shown - 1) / 2)) * line, behavior: glide ? 'auto' : 'instant' });
    },
    // It's somewhere else, or another width.
    moved() { at = null; },
    // How many lines it has, where it is, and the height of one.
    get lines() {
      const line = lineOf();
      return { line, count: Math.round(el.scrollHeight / line) };
    },
  };
}

// The quotation as running text, in the bar over the board while the player
// goes along it. On the board its words break at the ends of the rows; here
// they're whole, among those before and after, which is how the next one is
// guessed. Every letter has a place of its own, so nothing moves as they come.

import { copyOf, drawCopies } from './copies.mjs';

/**
 * @import { PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Now } from './page.mjs'
 */

/** @param {PublicPuzzle} puzzle */
export function createPassage(puzzle) {
  const el = document.createElement('span');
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

  /** @type {Word | null} */
  let on = null;
  return {
    el,
    /** @param {Event} e @returns {Square | null} */
    pressed: (e) => squareAt.get(/** @type {EventTarget} */ (e.target)) ?? null,
    /** @param {Now} now */
    draw: (now) => drawCopies(copies, now),
    // The player's word, with a line of the text over it and one under. glide:
    // from the last one.
    /** @param {Word} w @param {boolean} glide */
    show(w, glide) {
      const word = wordEls.get(w.i);
      if (!word) return;
      if (on !== w) {
        if (on) wordEls.get(on.i)?.classList.remove('on');
        word.classList.add('on');
        on = w;
      }
      const top = word.offsetTop - (el.clientHeight - word.offsetHeight) / 2;
      el.scrollTo({ top, behavior: glide ? 'auto' : 'instant' });
    },
  };
}

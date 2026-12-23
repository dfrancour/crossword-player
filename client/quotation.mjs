// What an acrostic was for: its quotation, as it was written, and who wrote it.
// It heads the results. While the solve is replayed its letters come as they do
// on the board, between its punctuation, and those of its source as the
// acrostic's do.

import { lettersOf, takeQuote } from '../core/quotation.mjs';
import { turnAt } from './replay.mjs';

/**
 * @import { PublicPuzzle, Square } from '../core/format.mjs'
 * @import { Find, Now } from './page.mjs'
 * @import { Turn } from './replay.mjs'
 * @typedef {{ el: HTMLElement, x: number, y: number, in: boolean }} Said
 */

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {PublicPuzzle} how.puzzle
 * @param {Now} how.now
 */
export function createQuotation({ $, puzzle: P, now }) {
  const box = $('done-quote'), text = $('done-quote-text'), from = $('done-quote-source');
  const inOrder = P.words.filter((w) => w.dir === 'across').flatMap((w) => w.cells);
  const firsts = P.words.find((w) => w.dir === 'acrostic')?.cells ?? [];
  /** @type {Said[]} */
  let letters = [];
  /** @type {Said[][]} */
  let words = [];          // the same, by the word as it's written
  /** @type {(Turn[] | null)[]} */
  let turns = [];

  /** @type {(cells: Square[]) => string} */
  const spelled = (cells) => cells.map(([x, y]) => now.cells[y][x]?.v ?? '').join('');

  // Writes it with each letter that's in a square in an element of its own, or
  // as it is where its letters aren't those of the squares.
  /** @param {HTMLElement} el @param {string} says @param {Square[]} cells */
  function write(el, says, cells) {
    el.replaceChildren();
    if (lettersOf(says) !== spelled(cells)) return el.append(says);
    const whole = document.createElement('span'), parts = document.createElement('span');
    whole.className = 'sr-only';
    whole.textContent = says;
    parts.setAttribute('aria-hidden', 'true');
    let k = 0;
    /** @type {Said[] | null} */
    let word = null;
    // With its accents, a letter may be more than one character, and one like æ
    // has two squares: it's there once the second is.
    for (const ch of says.normalize('NFC')) {
      const n = lettersOf(ch).length;
      if (!n) {
        parts.append(ch);
        if (!/['’]/.test(ch)) word = null;
        continue;
      }
      k += n;
      const i = document.createElement('i'), [x, y] = cells[k - 1];
      i.textContent = ch;
      parts.append(i);
      const letter = { el: i, x, y, in: false };
      letters.push(letter);
      if (!word) words.push(word = []);
      word.push(letter);
    }
    el.append(whole, parts);
  }

  return {
    // Returns the rest of what the puzzle has to say once it's solved.
    /** @param {string | null | undefined} explanation @returns {string} */
    show(explanation) {
      const said = takeQuote(explanation, spelled(inOrder), spelled(firsts));
      letters = [];
      words = [];
      box.hidden = !said.quote && !said.source;
      write(text, said.quote && `“${said.quote}”`, inOrder);
      write(from, said.source, firsts);
      text.hidden = !said.quote;
      from.hidden = !said.source;
      return said.explanation;
    },
    // Blank, then as it stands t ms into the replay. to: the squares' turns.
    /** @param {(Turn[] | null)[]} to */
    replay(to) {
      turns = to;
      box.classList.add('filling');
      this.replayAt(-1);
    },
    /** @param {number} t */
    replayAt(t) {
      for (const l of letters) {
        const list = turns[l.y * P.w + l.x], j = list ? turnAt(list, t) : 0;
        const is = !list || (j >= 0 && list[j][1] === null);
        if (is !== l.in) { l.in = is; l.el.classList.toggle('in', is); }
      }
    },
    clear() { box.classList.remove('filling'); },
    // A badge lit on the board: only its words keep their ink, those lit whole.
    // If there are none, as with an answer's scattered letters, they all do.
    /** @param {Square[] | null} on */
    light(on) {
      const lit = new Set(on?.map(String));
      const whole = new Set(words.filter((w) => w.every((l) => lit.has(`${l.x},${l.y}`))).flat());
      box.classList.toggle('spot', whole.size > 0);
      for (const l of letters) l.el.classList.toggle('on', whole.has(l));
    },
  };
}

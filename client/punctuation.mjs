// An acrostic's punctuation, in the black squares it's read in: the room sends
// where it goes (core/quotation.mjs). board.mjs and fx-paint.mjs draw it; here it's
// found by its square and by its word, and said for a screen reader.

import { wideOf } from '../core/quotation.mjs';

/** @import { PublicPuzzle, Punctuation, Square } from '../core/format.mjs' */

/** @type {Record<string, string>} */
const NAMES = {
  ',': 'comma', '.': 'period', ';': 'semicolon', ':': 'colon', '!': 'exclamation mark', '?': 'question mark',
  '…': 'ellipsis', '’': 'apostrophe', '-': 'hyphen', '–': 'dash', '—': 'dash', '/': 'slash',
  '(': 'open parenthesis', ')': 'close parenthesis', '[': 'open bracket', ']': 'close bracket',
};
const FULL = 5; // as wide as marks can be at their full size (wideOf)
const SMALL = 0.7; // of that size, and dashes are drawn short
const QUOTE = /["'“”‘„‚«»‹›]/;

/** @param {Pick<PublicPuzzle, 'punctuation'>} puzzle */
export function readPunctuation({ punctuation = [] }) {
  const byPlace = new Map(punctuation.map((p) => [`${p.x},${p.y}`, p]));
  /** @type {(x: number, y: number) => Punctuation | undefined} */
  const at = (x, y) => byPlace.get(`${x},${y}`);
  /** @type {(signs: string | undefined, quote: string) => string} */
  const say = (signs, quote) => [...signs ?? ''].map((ch) => (QUOTE.test(ch) ? quote : NAMES[ch] ?? ch)).join(', ');
  /** @param {Punctuation} p */
  const says = (p) => [say(p.after, 'close quote'), say(p.middle, 'quote'), say(p.before, 'open quote')].filter(Boolean).join(', ');
  return {
    at,
    // What's drawn in a square, and how much smaller than one mark is, to fit. In
    // a crowd a long dash is a short one, so that they can all be larger.
    /** @param {Punctuation} p */
    drawn({ after = '', middle = '', before = '' }) {
      if (middle) return { after, middle, before, fit: 1 };
      const wide = wideOf(after + before) + (after && before ? 1 : 0), dashes = (after + before).split('—').length - 1;
      const long = Math.min(1, FULL / (wide + 2 * dashes));
      if (long >= SMALL) return { after, middle, before, fit: long };
      return { after: after.replace(/—/g, '–'), middle, before: before.replace(/—/g, '–'), fit: Math.min(1, FULL / wide) };
    },
    says,
    // What a word of the quotation has on either side of it, and in it: the
    // apostrophe of DON'T, whose square is between two of its own.
    /** @param {Square[]} cells */
    beside(cells) {
      const [x, y] = cells[0], [u, v] = cells[cells.length - 1], left = at(x - 1, y), right = at(u + 1, v);
      const before = left && says({ ...left, after: '' }), after = right && says({ ...right, before: '' });
      const within = cells.slice(0, -1).map(([cx, cy], k) => {
        const mark = cells[k + 1][0] !== cx + 1 && at(cx + 1, cy);
        return mark && `${says(mark)} after square ${k + 1}`;
      });
      return [before && `${before} before`, ...within, after && `${after} after`].filter(Boolean).join(', ');
    },
  };
}

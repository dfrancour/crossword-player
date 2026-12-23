// Clues named in a chat message: "14A", "14 across", "8-Down", and in an
// acrostic "clue D". The chat draws each as a button that goes there (chat.mjs).

/**
 * @import { Dir } from '../core/format.mjs'
 * @typedef {{ word: number, text: string }} Ref  a word's index, and the button's text: "14A"
 *
 * A way of naming clues: what to look for, and what a match says.
 * @typedef {{ re: RegExp, read: (m: RegExpMatchArray) => { num: string, dir: Dir, text: string } }} Naming
 */

// By number. A letter for the direction sits right on it, or after a hyphen, so
// "14 a day" is only words; spelled out it may follow a space. Neither side
// may run on into more of a word, a time or a hyphenation ("9-a-side").
/** @type {Naming} */
export const NUMBERED = {
  re: /(?<![\p{L}\p{N}$]|\p{N}[:.,-])(\d{1,3})(?:-?([ad])|[- ]?(across|down))(?![\p{L}\p{N}]|-\p{L})/giu,
  read(m) {
    const num = String(Number(m[1])), down = (m[2] ?? m[3])[0].toLowerCase() === 'd';
    return { num, dir: down ? 'down' : 'across', text: `${num}${down ? 'D' : 'A'}` };
  },
};

// By letter, and only after the word: a bare one is too often just a letter. A
// small a or i is a word of its own ("the clue i liked"), and so is what
// follows "no clue".
/** @type {Naming} */
export const LETTERED = {
  re: /(?<![\p{L}\p{N}]|\b(?:[Nn]o|[Aa]ny|[Aa]) )[Cc]lue[ -]([A-Z]{1,2}|[b-hj-z])(?![\p{L}\p{N}]|-\p{L}|(?<=I)['’](?!s))/gu,
  read(m) {
    const num = m[1].toUpperCase();
    return { num, dir: 'down', text: `clue ${num}` };
  },
};

/**
 * A message as it reads: plain text, and the clues it names. One the puzzle
 * doesn't have stays text.
 * @param {string} text
 * @param {(num: string, dir: Dir) => number | undefined} find  a clue's word, by its number
 * @param {Naming} [naming]
 * @returns {(string | Ref)[]}
 */
export function parseRefs(text, find, { re, read } = NUMBERED) {
  /** @type {(string | Ref)[]} */
  const out = [];
  let from = 0;
  for (const m of text.matchAll(re)) {
    const { num, dir, text: says } = read(m), word = find(num, dir);
    if (word === undefined) continue;
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ word, text: says });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

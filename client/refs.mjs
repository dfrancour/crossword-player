// Clues named in a chat message: "#14A", and in an acrostic "#D". Always with the
// #, so that it's never a guess which words are one: a letter by itself is often
// just a letter. Whatever is named of the board is a chip that goes there, and
// says the same, in the chat (chat.mjs) and in the top bar (notices.mjs).

/**
 * @import { Dir } from '../core/format.mjs'
 * A word, by one of its squares, or without dir a square.
 * @typedef {{ x: number, y: number, dir?: Dir }} Place
 * Something named, and where it is.
 * @typedef {{ at: Place, says: string }} Chip
 * @typedef {{ word: number, text: string }} Ref  a word's index, and the button's text: "#14A"
 *
 * A way of naming clues: what to look for, and what a match says.
 * @typedef {{ re: RegExp, read: (m: RegExpMatchArray) => { num: string, dir: Dir } }} Naming
 */

// By number and direction.
/** @type {Naming} */
export const NUMBERED = {
  re: /(?<![\p{L}\p{N}#&])#(\d{1,3})([ad])(?![\p{L}\p{N}])/giu,
  read: (m) => ({ num: String(Number(m[1])), dir: m[2].toLowerCase() === 'd' ? 'down' : 'across' }),
};

// By letter.
/** @type {Naming} */
export const LETTERED = {
  re: /(?<![\p{L}\p{N}#&])#([a-z]{1,2})(?![\p{L}\p{N}])/giu,
  read: (m) => ({ num: m[1].toUpperCase(), dir: 'down' }),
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
    const { num, dir } = read(m), word = find(num, dir);
    if (word === undefined) continue;
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ word, text: m[0].toUpperCase() });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

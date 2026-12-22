// Clues named in a chat message: "14A", "14 across", "8-Down". The chat draws
// each as a button that goes there (chat.mjs).

/**
 * @import { Dir } from '../core/format.mjs'
 * @typedef {{ word: number, text: string }} Ref  a word's index, and the button's text: "14A"
 */

// A letter for the direction sits right on the number, or after a hyphen, so
// "14 a day" is only words; spelled out it may follow a space. Neither side
// may run on into more of a word, a time or a hyphenation ("9-a-side").
const REF = /(?<![\p{L}\p{N}$]|\p{N}[:.,-])(\d{1,3})(?:-?([ad])|[- ]?(across|down))(?![\p{L}\p{N}]|-\p{L})/giu;

/**
 * A message as it reads: plain text, and the clues it names. One the puzzle
 * doesn't have stays text.
 * @param {string} text
 * @param {(num: string, dir: Dir) => number | undefined} find  a clue's word, by its number
 * @returns {(string | Ref)[]}
 */
export function parseRefs(text, find) {
  /** @type {(string | Ref)[]} */
  const out = [];
  let from = 0;
  for (const m of text.matchAll(REF)) {
    const down = (m[2] ?? m[3])[0].toLowerCase() === 'd';
    const word = find(String(Number(m[1])), down ? 'down' : 'across');
    if (word === undefined) continue;
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ word, text: `${Number(m[1])}${down ? 'D' : 'A'}` });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

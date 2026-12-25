// The puzzle in what was posted to /api/rooms: an .ipuz or .puz file as it is,
// or the puzzle format (core/format.mjs), which the home page sends, having
// read the file itself. It goes by what's in it: whoever sends one may not say
// what it is, or may say wrong (curl calls everything a form).

import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { parsePuz } from '../core/read-puz.mjs';

/** @import { Puzzle } from '../core/format.mjs' */

const NOT_ONE = 'Expected an .ipuz or .puz file. See /llms.txt.';
// How a .puz starts, after its checksum.
const PUZ = new TextEncoder().encode('ACROSS&DOWN\0');

// Throws an Error that says what's wrong with it.
/**
 * @param {Uint8Array} bytes
 * @returns {Puzzle}
 */
export function readPuzzle(bytes) {
  if (PUZ.every((b, i) => bytes[2 + i] === b)) return check(parsePuz(bytes));
  const text = new TextDecoder().decode(bytes);
  if (/^\s*ipuz\(/.test(text)) return check(parseIpuz(text));
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(NOT_ONE);
  }
  const ipuz = data && typeof data === 'object' && ['version', 'dimensions', 'puzzle'].some((k) => k in data);
  return check(ipuz ? parseIpuz(text) : data);
}

/** @param {unknown} puzzle */
function check(puzzle) {
  return validatePuzzle(cleanPuzzle(puzzle));
}

// What's likely a mistake in a puzzle that can be played all the same, for
// whoever is making one. An acrostic's words without clues are its quotation's.
/**
 * @param {Puzzle} puzzle
 * @returns {string[]}
 */
export function warningsFor({ kind, words }) {
  const blank = words.filter((w) => !w.clue && (kind !== 'acrostic' || w.dir === 'down'));
  if (!blank.length) return [];
  const names = blank.map((w) => (kind === 'acrostic' ? w.num : `${w.num} ${w.dir === 'across' ? 'Across' : 'Down'}`));
  return [`No clue for ${names.join(', ')}.`];
}

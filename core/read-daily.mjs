// A day's puzzle from its file in crossbot-puzzles, for the Worker to make a room
// of, and for the installed app to have on the device (client/offline.mjs).

import { cleanPuzzle, validatePuzzle } from './format.mjs';
import { parseIpuz } from './read-ipuz.mjs';

/**
 * @import { Puzzle } from './format.mjs'
 * @import { DailyKind } from './daily.mjs'
 */

// Throws an Error if there's something wrong with the file.
/** @param {string} text @param {string} date @param {DailyKind} kind @returns {Puzzle} */
export function readDaily(text, date, kind) {
  const puzzle = validatePuzzle(cleanPuzzle(parseIpuz(text)));
  if ((puzzle.kind ?? 'crossword') !== kind) throw new Error(`not ${kind === 'acrostic' ? 'an acrostic' : 'a crossword'}`);
  return { ...puzzle, daily: date };
}

// Acrostics: a quotation in the grid, read row by row, and lettered clues whose
// answers use each of its letters once. The answers' first letters, in order,
// spell where the quotation is from. See docs/acrostics.md.
//
// To the rest of the game it's a puzzle like any other, with three kinds of
// word in place of two:
//   across    the quotation's words. One goes on from the end of a row to the
//             start of the next, and only a block ends it. No number, no clue
//   down      the answers, a clue each, their squares anywhere in the grid
//   acrostic  one word: the first square of each answer, in the clues' order

/** @import { Dir, Square, Word } from './format.mjs' */

// The words of an acrostic, from its grid and its answers in the clues' order:
// the answers, the quotation's words, then the acrostic.
/**
 * @param {(string | null)[][]} solution
 * @param {{ num: string, clue: string, cells: Square[] }[]} answers
 * @returns {Word[]}
 */
export function acrosticWords(solution, answers) {
  /** @type {Square[][]} */
  const quote = [];
  let inWord = false;
  solution.forEach((row, y) => row.forEach((v, x) => {
    if (v !== null && inWord) quote[quote.length - 1].push([x, y]);
    else if (v !== null) quote.push([[x, y]]);
    inWord = v !== null;
  }));
  /** @type {(dir: Dir) => (cells: Square[]) => Omit<Word, 'i'>} */
  const bare = (dir) => (cells) => ({ dir, num: '', clue: '', cells, linked: [] });
  return [
    ...answers.map(({ num, clue, cells }) => ({ ...bare('down')(cells), num, clue })),
    ...quote.map(bare('across')),
    bare('acrostic')(answers.map(({ cells }) => cells[0])),
  ].map((word, i) => ({ i, ...word }));
}

// The words that have clues: an acrostic's answers, or every word of a
// crossword. Only an acrostic has an acrostic word, so the words say which
// they are.
/**
 * @template {Pick<Word, 'dir'>} T
 * @param {T[]} words
 * @returns {T[]}
 */
export function clueWords(words) {
  return words.some(({ dir }) => dir === 'acrostic') ? words.filter(({ dir }) => dir === 'down') : words;
}

// What's wrong with an acrostic's words, or null. Each is a word with squares
// in the grid already (validatePuzzle).
/**
 * @param {(string | null)[][]} solution
 * @param {Word[]} words
 * @returns {string | null}
 */
export function acrosticProblem(solution, words) {
  const w = solution[0].length;
  /** @type {(c: Square) => number} */
  const place = ([x, y]) => y * w + x;
  /** @type {(dir: Dir) => Word[]} */
  const inDir = (dir) => words.filter((word) => word.dir === dir);

  if (solution.flat().some((v) => v !== null && [...v].length > 1)) return 'each square of an acrostic has one letter';
  for (const { i, cells } of inDir('across')) {
    if (cells.some((c, k) => place(c) !== place(cells[0]) + k)) return `word ${i} cells must run on in reading order`;
  }
  /** @type {(dir: Dir) => number[]} */
  const covered = (dir) => inDir(dir).flatMap(({ cells }) => cells.map(place));
  const quote = covered('across'), open = solution.flat().filter((v) => v !== null).length;
  if (new Set(quote).size !== quote.length || quote.length !== open) return 'every square must be in one word of the quotation';
  const answers = inDir('down'), used = covered('down');
  if (!answers.length) return 'an acrostic needs clues';
  if (new Set(used).size !== used.length) return 'a square is in two answers';
  if (used.length !== open) return 'every square must be in an answer';
  const rows = inDir('acrostic');
  if (rows.length !== 1) return 'an acrostic needs one acrostic word';
  if (rows[0].cells.map(place).join() !== answers.map(({ cells }) => place(cells[0])).join()) return 'the acrostic must be the first square of each answer';
  return null;
}

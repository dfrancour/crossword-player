// The puzzle format (format 1). The browser converts an uploaded file (.puz
// today) into this, and the server validates it before creating a room.
//
// {
//   format: 1, title, author, copyright,
//   kind,                           optional; 'acrostic', else a crossword
//   notes,                          optional; the constructor's note to solvers, plain text
//   explanation,                    optional; the constructor's note for after the solve
//                                   (it may give the theme away), plain text
//   quoted,                         optional; whether an acrostic's quotation, at the head of
//                                   the explanation, was in quotation marks of its own
//   difficulty,                     optional; a weekday, 'Monday' to 'Sunday', as daily
//                                   puzzles are graded. Sets a crossword's par (core/score.mjs)
//   w, h,
//   solution: [[answer | null]],    row-major; null = block. Answers are 1-8 of A-Z/0-9
//                                   (more than one = rebus square)
//   styles: { "x,y": { circle, bg, wallRight, wallBottom, void } },
//   preRevealed: [[x, y]],          squares shown filled from the start
//   words: [{ i, dir: "across"|"down"|"acrostic", num, clue, cells: [[x, y]], linked: [word index] }],
//                                   clue may contain simple HTML; the client renders it as text.
//                                   What the three are in an acrostic is in core/acrostic.mjs;
//                                   a crossword has the first two
// }
//
// A room for a daily puzzle also has daily: its date (YYYY-MM-DD). The Worker
// sets it, or takes a page's word for it with a game that was on a device
// (worker/index.mjs, bringRoom). It isn't part of what else a client may send.
import { acrosticProblem } from './acrostic.mjs';
import { isDir } from './grid.mjs';
import { punctuationOf, wordsOf } from './quotation.mjs';
import { WEEKDAYS } from './score.mjs';

/**
 * The same, as types. A square is [x, y]; styles are keyed "x,y".
 * @typedef {'across' | 'down' | 'acrostic'} Dir
 * @typedef {'crossword' | 'acrostic'} Kind
 * @typedef {[x: number, y: number]} Square
 * @typedef {{ circle?: boolean, bg?: string, wallRight?: boolean, wallBottom?: boolean, void?: boolean }} Style
 * @typedef {{ i: number, dir: Dir, num: string, clue: string, cells: Square[], linked: number[] }} Word
 *
 * A puzzle as a room stores it. Rooms made before notes and explanation
 * existed have neither.
 * @typedef {object} Puzzle
 * @property {1} format
 * @property {Kind} [kind]
 * @property {string} title
 * @property {string} author
 * @property {string} copyright
 * @property {string} [notes]
 * @property {string} [explanation]
 * @property {boolean} [quoted]
 * @property {string} [difficulty]
 * @property {string} [daily]
 * @property {number} w
 * @property {number} h
 * @property {(string | null)[][]} solution
 * @property {Record<string, Style>} styles
 * @property {Square[]} preRevealed
 * @property {Word[]} words
 *
 * A black square of an acrostic with punctuation in it (core/quotation.mjs):
 * what goes with the word before it, with the word after it, or with both.
 * @typedef {{ x: number, y: number, after?: string, middle?: string, before?: string }} Punctuation
 *
 * What players' browsers get (publicPuzzle).
 * @typedef {object} PublicPuzzle
 * @property {Kind} kind
 * @property {string} title
 * @property {string} author
 * @property {string} copyright
 * @property {string} notes
 * @property {string | null} daily
 * @property {number} w
 * @property {number} h
 * @property {boolean[][]} blocks
 * @property {Record<string, Style>} styles
 * @property {Punctuation[]} [punctuation]  an acrostic's, if its quotation has any with a square
 * @property {Word[]} words
 */

const FORMAT = 1;
/** @type {Kind[]} */
const KINDS = ['crossword', 'acrostic'];
export const ANSWER_RE = /^[A-Z0-9]{1,8}$/;
export const MAX_SIZE = 50;
// Colors end up in a CSS custom property, so allow only plain color syntax.
const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+%?(\s*,\s*[\d.]+%?){2,3}\s*\))$/;

export const SHORT_TEXT = 300;     // title, author, copyright
export const CLUE_TEXT = 2000;
export const NUM_TEXT = 8;         // a clue's number or label
export const NOTES_TEXT = 2000;

// Throws an Error naming the first problem; returns the puzzle when it's valid.
/**
 * @param {any} p anything, from an upload
 * @returns {Puzzle}
 */
export function validatePuzzle(p) {
  /** @type {(msg: string) => never} */
  const fail = (msg) => { throw new Error(`invalid puzzle: ${msg}`); };
  /** @type {(v: unknown, max: number, what: string) => void} */
  const text = (v, max, what) => {
    if (typeof v !== 'string' || v.length > max) fail(`${what} must be a string of at most ${max} characters`);
  };
  /** @type {(v: any, lo: number, hi: number) => boolean} */
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

  if (!p || typeof p !== 'object' || Array.isArray(p)) fail('not an object');
  if (p.format !== FORMAT) fail(`format must be ${FORMAT}`);
  if (p.kind !== undefined && !KINDS.includes(p.kind)) fail('kind must be crossword or acrostic');
  const acrostic = p.kind === 'acrostic';
  for (const k of ['title', 'author', 'copyright']) text(p[k], SHORT_TEXT, k);
  if (p.notes !== undefined) text(p.notes, NOTES_TEXT, 'notes');
  if (p.explanation !== undefined) text(p.explanation, NOTES_TEXT, 'explanation');
  if (p.quoted !== undefined && typeof p.quoted !== 'boolean') fail('quoted must be true or false');
  if (p.difficulty !== undefined && !WEEKDAYS.includes(p.difficulty)) fail('difficulty must be a weekday');

  const { w, h } = p;
  if (!isInt(w, 1, MAX_SIZE) || !isInt(h, 1, MAX_SIZE)) fail(`w and h must be integers from 1 to ${MAX_SIZE}`);
  if (!Array.isArray(p.solution) || p.solution.length !== h) fail('solution must have h rows');
  for (const row of p.solution) {
    if (!Array.isArray(row) || row.length !== w) fail('every solution row must have w squares');
    for (const v of row) if (v !== null && !(typeof v === 'string' && ANSWER_RE.test(v))) fail(`bad answer ${JSON.stringify(v)}`);
  }
  /** @type {(c: any) => boolean} */
  const isSquare = (c) => Array.isArray(c) && c.length === 2 && isInt(c[0], 0, w - 1) && isInt(c[1], 0, h - 1)
    && p.solution[c[1]][c[0]] !== null;

  if (!p.styles || typeof p.styles !== 'object' || Array.isArray(p.styles)) fail('styles must be an object');
  for (const [key, st] of Object.entries(p.styles)) {
    const m = key.match(/^(\d+),(\d+)$/);
    if (!m || Number(m[1]) >= w || Number(m[2]) >= h) fail(`bad style key ${key}`);
    if (!st || typeof st !== 'object') fail(`bad style at ${key}`);
    for (const [k, v] of Object.entries(st)) {
      if (k === 'bg') {
        if (typeof v !== 'string' || !COLOR_RE.test(v)) fail(`bad color ${JSON.stringify(v)} at ${key}`);
      } else if (['circle', 'wallRight', 'wallBottom', 'void'].includes(k)) {
        if (typeof v !== 'boolean') fail(`style ${k} at ${key} must be true or false`);
      } else fail(`unknown style ${k} at ${key}`);
    }
  }

  if (!Array.isArray(p.preRevealed) || !p.preRevealed.every(isSquare)) fail('preRevealed must list open squares');

  if (!Array.isArray(p.words) || !p.words.length) fail('words must be a non-empty list');
  p.words.forEach((/** @type {any} */ word, /** @type {number} */ i) => {
    if (!word || word.i !== i) fail(`word ${i} must have i = ${i}`);
    if (!isDir(word.dir) || (word.dir === 'acrostic' && !acrostic)) fail(`word ${i} has bad dir`);
    text(word.num, NUM_TEXT, `word ${i} num`);
    text(word.clue, CLUE_TEXT, `word ${i} clue`);
    if (!Array.isArray(word.cells) || !word.cells.length || !word.cells.every(isSquare)) fail(`word ${i} cells must be open squares`);
    if (!Array.isArray(word.linked) || !word.linked.every((/** @type {any} */ j) => isInt(j, 0, p.words.length - 1))) fail(`word ${i} has bad linked`);
    if (acrostic) return;
    const [dx, dy] = word.dir === 'across' ? [1, 0] : [0, 1];
    const [x0, y0] = word.cells[0];
    word.cells.forEach((/** @type {Square} */ [x, y], /** @type {number} */ k) => {
      if (x !== x0 + dx * k || y !== y0 + dy * k) fail(`word ${i} cells must run in a straight line`);
    });
  });
  const problem = acrostic && acrosticProblem(p.solution, p.words);
  if (problem) fail(problem);
  return p;
}

// Only the fields a room needs, so nothing else from an upload is stored.
// validatePuzzle checks them after. Anything else, from not an object to
// words that aren't a list, is passed along as it is for validatePuzzle to
// name what's wrong.
/** @param {any} p */
export function cleanPuzzle(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
  return {
    format: FORMAT, ...(p.kind ? { kind: p.kind } : {}), title: p.title, author: p.author, copyright: p.copyright, notes: p.notes ?? '',
    explanation: p.explanation ?? '',
    ...(p.quoted ? { quoted: p.quoted } : {}),
    ...(p.difficulty ? { difficulty: p.difficulty } : {}),
    w: p.w, h: p.h, solution: p.solution, styles: p.styles, preRevealed: p.preRevealed,
    words: Array.isArray(p.words)
      ? p.words.map((/** @type {any} */ w) => w && { i: w.i, dir: w.dir, num: w.num, clue: w.clue, cells: w.cells, linked: w.linked })
      : p.words,
  };
}

// What players' browsers get: everything but the answers, and the
// explanation, which the room sends once the puzzle is solved. Of an acrostic's
// quotation, which is in that, they get the punctuation and where it goes, and
// which of the grid's words are one (wordsOf). Rooms
// made before notes existed have none.
/**
 * @param {Puzzle} p
 * @returns {PublicPuzzle}
 */
export function publicPuzzle(p) {
  const punctuation = punctuationOf(p);
  return {
    kind: p.kind ?? 'crossword', title: p.title, author: p.author, copyright: p.copyright, notes: p.notes ?? '', daily: p.daily ?? null,
    w: p.w, h: p.h,
    blocks: p.solution.map((row) => row.map((v) => v === null)),
    styles: p.styles,
    ...(punctuation.length ? { punctuation } : {}),
    words: wordsOf(p).map((/** @type {any} */ { i, dir, num, clue, cells, linked }) => ({ i, dir, num, clue, cells, linked })),
  };
}

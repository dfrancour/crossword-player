// An acrostic's quotation and its source, as they were written. They're kept
// at the head of the explanation, which rooms send only once the puzzle is
// solved, on a line of their own: “…” — source, or whichever of them there is.
// The .ipuz reader puts them there and the writer takes them out again, and so
// does the page, to end the solve on them (client/quotation.mjs).
//
// The quotation's punctuation is on the board from the start, in its black
// squares. It's worked out from what the room has (punctuationOf), and is all
// that players are sent of the quotation before the end.

import { NOTES_TEXT } from './format.mjs';

/** @import { Puzzle, Punctuation, Square, Word } from './format.mjs' */

// Letters written as one that have two squares. (ß is SS in capitals already.)
/** @type {Record<string, string>} */
const PAIRS = { Æ: 'AE', Œ: 'OE', Ĳ: 'IJ', ẞ: 'SS' };

// The letters and digits of a text as squares hold them.
/** @type {(text: string) => string} */
export const lettersOf = (text) => text.normalize('NFD').toUpperCase().replace(/[ÆŒĲẞ]/g, (ch) => PAIRS[ch]).replace(/[^A-Z0-9]/g, '');

// A quotation that's in quotation marks from end to end, which the ones it's
// always kept and shown in stand for. The puzzle says so (quoted), as the grid
// may have squares for them.
const WHOLE = /^\s*["“]([^"“”]*)["”]\s*$/;
/** @param {string} quote */
export const isQuoted = (quote) => WHOLE.test(quote);

/**
 * @param {string} quote
 * @param {string} source
 * @param {string} explanation  the file's own, all plain text
 */
export function withQuote(quote, source, explanation) {
  /** @type {(s: string) => string} */
  const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
  const said = oneLine(quote).replace(WHOLE, '$1');
  const line = [said && `“${said}”`, oneLine(source) && `— ${oneLine(source)}`].filter(Boolean).join(' ');
  return [line, explanation].filter(Boolean).join('\n\n').slice(0, NOTES_TEXT).trim();
}

// Nothing else says what they are, so they're only taken for them when they
// spell the grid: the quotation all of it or, with no quotation, the source the
// acrostic. And only when they'd be put back just as they were. If not, it all
// stays the explanation.
/**
 * @param {string | null | undefined} text
 * @param {string} grid      the quotation's letters, in reading order
 * @param {string} acrostic  the answers' first letters
 * @returns {{ quote: string, source: string, explanation: string }}
 */
export function takeQuote(text, grid, acrostic) {
  const all = text ?? '';
  const [line] = all.split('\n\n', 1);
  const explanation = all.slice(line.length + 2);
  // The quotation may have quotation marks in it, so its end is wherever it's spelled.
  for (let end = line.indexOf('”'); end > 0; end = line.indexOf('”', end + 1)) {
    const quote = line.slice(1, end), source = line.slice(end + 1).replace(/^ — /, '');
    if (lettersOf(quote) === grid && withQuote(quote, source, explanation) === all) return { quote, source, explanation };
  }
  const source = line.replace(/^— /, '');
  if (lettersOf(source) === acrostic && withQuote('', source, explanation) === all) return { quote: '', source, explanation };
  return { quote: '', source: '', explanation: all };
}

// ---------- its punctuation ----------

// All that's ever shown. Anything else a quotation has between its letters is
// left out, as it may stand for a word (&, $) or be one, in another alphabet.
const SIGNS = /[^,.;:!?¡¿…'‘’"“”„‚«»‹›–—()[\]/-]/g;
// Where the word after takes over from the word before: at an opening mark, or
// at an apostrophe that starts a word (’tis). A “ or « against the word before
// closes, in some languages.
const TURN = /(?<=[\s–—"'“‘([-])["'’]\S*$|(?!^.\s)(?:[“„‚«‹([¿¡]|(?<=.)‘|‘(?=.))/s;
const DASH = /^[–—-]$/;
// A typed ' that starts a word opens a quotation if a later one, not inside a
// word, closes it before another starts a word: 'no', but 'twas. Any other is an
// apostrophe. So 'twas the dogs' day is taken for a quotation, and so is 'n'.
const SINGLE = /(?<![^\s–—"“([-])'(?=[^\p{L}\p{N}\s']*[\p{L}\p{N}])((?:[^']|(?<=[\p{L}\p{N}])'(?=[\p{L}\p{N}]))*)(?<!\s)'(?![\p{L}\p{N}])/gu;
const ROOM = 11; // in a square, as wideOf counts it

// About how wide marks are, in quarters of their size: a comma is one.
/** @param {string} signs */
export const wideOf = (signs) => [...signs].reduce((n, ch) => n + (/[,.;:!¡'‘’‚()[\]]/.test(ch) ? 1 : ch === '…' ? 3 : 2), 0);

// The squares in reading order, and what's written before each of their letters,
// then after the last; or null if the puzzle's quotation isn't what the grid says.
/** @param {Puzzle} puzzle @returns {{ squares: Square[], gaps: string[] } | null} */
function lineUp({ kind, solution, explanation, quoted }) {
  if (kind !== 'acrostic') return null;
  /** @type {Square[]} */
  const squares = solution.flatMap((row, y) => row.flatMap((v, x) => (v === null ? [] : [/** @type {Square} */ ([x, y])])));
  const { quote } = takeQuote(explanation, squares.map(([x, y]) => solution[y][x]).join(''), '');
  const text = (quoted ? `“${quote}”` : quote).normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/ʼ/g, '’').replace(/ʻ/g, '‘').replace(/[‐‑−]/g, '-').replace(/―|--+/g, '—').replace(/\.(?:\s?\.){2}/g, '…')
    .replace(SINGLE, '‘$1’').replace(/'/g, '’');
  const gaps = [''];
  for (const ch of text) {
    const n = lettersOf(ch).length;
    if (!n) gaps[gaps.length - 1] += ch;
    for (let k = 0; k < n; k++) gaps.push('');
  }
  return quote && gaps.length === squares.length + 1 ? { squares, gaps } : null;
}

// What's in a gap, by where it goes: after the word before it, before the word
// after it, or, one mark that's as much the one's as the other's, in the middle.
/** @param {string} gap @param {boolean} first @param {boolean} last */
function sidesOf(gap, first, last) {
  if (/[\p{L}\p{N}]/u.test(gap)) return { after: '', middle: '', before: '' };
  const turn = first ? 0 : last ? -1 : gap.search(TURN), at = turn < 0 ? gap.length : turn;
  const after = gap.slice(0, at).replace(SIGNS, '').replace(/"/g, '”');
  const before = gap.slice(at).replace(SIGNS, '').replace(/"/g, '“');
  const middle = !first && !last && !before && after.length === 1 && (DASH.test(after) || !/\s/.test(gap));
  return middle ? { after: '', middle: after, before } : { after, middle: '', before };
}

// As many of a word's signs as there's room for, those nearest it first.
/** @param {string[]} signs @param {number} room */
function fit(signs, room) {
  const fits = [];
  for (const ch of signs) {
    room -= wideOf(ch);
    if (room < 0) break;
    fits.push(ch);
  }
  return { fits, room };
}

// A quotation's punctuation, each sign in the black square beside its word, on
// the same row. One without such a square isn't shown, nor one there's no room
// for with those nearer the word before.
/** @param {Puzzle} puzzle @returns {Punctuation[]} */
export function punctuationOf(puzzle) {
  const { w, solution, styles } = puzzle, { squares, gaps } = lineUp(puzzle) ?? { squares: [], gaps: [] };
  /** @type {Map<string, Punctuation>} */
  const at = new Map();
  /** @param {Square | undefined} square @param {number} dx @param {'after' | 'middle' | 'before'} side @param {string} signs */
  const put = (square, dx, side, signs) => {
    if (!square || !signs) return;
    const x = square[0] + dx, y = square[1], key = `${x},${y}`;
    if (x < 0 || x >= w || solution[y][x] !== null || styles[key]?.void) return;
    const here = at.get(key), shared = fit([...here?.after ?? ''], ROOM).room;
    const { fits } = fit(side === 'before' ? [...signs].reverse() : [...signs], shared);
    if (fits.length) at.set(key, { ...here ?? { x, y }, [side]: (side === 'before' ? fits.reverse() : fits).join('') });
  };
  gaps.forEach((gap, k) => {
    const { after, middle, before } = sidesOf(gap, k === 0, k === squares.length);
    put(squares[k - 1], 1, 'after', after);
    put(squares[k - 1], 1, 'middle', middle);
    put(squares[k], -1, 'before', before);
  });
  return [...at.values()];
}

// What's written inside a word, with no space by it: don’t, A.M., cat(s), [T]he,
// U.S.’s, “Hamlet”’s, x-ray, U.S.-led. The words a dash or a slash is between are
// each their own. And inside a number: 1,000, 10:30, 9/11.
const INSIDE = /^(?:['’‘.()[\]]|[.!?"”)\]]+['’]|[.!?"”’)\]]*-["“‘’()[\]]*)$/;
const IN_NUMBER = /^[,:/]$/;

// A puzzle's words as they're played. The grid of an acrostic ends one at every
// block (acrostic.mjs), but the T of DON'T, where its apostrophe has a square, is
// the end of the word before it. A room stores the grid's, and plays these.
/** @param {Puzzle} puzzle @returns {Word[]} */
export function wordsOf(puzzle) {
  const { squares, gaps } = lineUp(puzzle) ?? { squares: [], gaps: [] };
  const digit = (/** @type {number} */ k) => /^\d$/.test(puzzle.solution[squares[k][1]][squares[k][0]] ?? '');
  const ends = new Set(squares.filter((_, k) => k && (INSIDE.test(gaps[k]) || (IN_NUMBER.test(gaps[k]) && digit(k - 1) && digit(k)))).map(String));
  if (!ends.size) return puzzle.words;
  /** @type {Word[]} */
  const words = [];
  // The quotation's words are in the order they're read.
  for (const word of puzzle.words) {
    const before = words.at(-1);
    if (word.dir === 'across' && before?.dir === 'across' && ends.has(String(word.cells[0]))) before.cells = [...before.cells, ...word.cells];
    else words.push({ ...word, i: words.length });
  }
  return words;
}

// Reads Across Lite .puz files into the puzzle format (core/format.mjs).
// Runs in the browser; the server only sees the resulting JSON, which it
// validates.
//
// Supports the notepad, rebus squares (GRBS/RTBL), circled squares (GEXT) and
// scrambled ("locked") solutions, which are unlocked by trying every 4-digit
// key.
// File checksums are not checked: many real files have wrong ones.

import { MAX_SIZE, NOTES_TEXT } from '../core/format.mjs';

/** @import { Dir, Puzzle, Square, Style, Word } from '../core/format.mjs' */

const MAGIC = 'ACROSS&DOWN\0';
const DOT = 0x2e; // '.', a block
const CIRCLED = 0x80;

/**
 * @param {Uint8Array | ArrayBuffer} input
 * @returns {Puzzle}
 */
export function parsePuz(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const start = indexOf(b, MAGIC) - 2;
  if (start < 0) throw new Error('This isn’t a .puz or .ipuz file.');
  const u16 = (/** @type {number} */ o) => b[start + o] | (b[start + o + 1] << 8);
  const w = b[start + 0x2c], h = b[start + 0x2d];
  const clueCount = u16(0x2e);
  const kind = u16(0x30);
  const scrambled = u16(0x32) !== 0;
  const major = Number(String.fromCharCode(b[start + 0x18])) || 1;
  if (!w || !h) throw new Error('This .puz file has an empty grid.');
  if (w > MAX_SIZE || h > MAX_SIZE) throw new Error(`This puzzle is too big. The largest grid is ${MAX_SIZE}×${MAX_SIZE}.`);
  if (kind === 0x0401) throw new Error('Diagramless puzzles aren’t supported.');

  const n = w * h;
  let pos = start + 0x34;
  if (pos + 2 * n > b.length) throw new Error('This .puz file is cut short.');
  let grid = b.slice(pos, pos + n);
  pos += 2 * n; // skip the saved player fill

  const decoder = new TextDecoder(major >= 2 ? 'utf-8' : 'windows-1252');
  const readString = () => {
    const end = b.indexOf(0, pos);
    if (end < 0) throw new Error('This .puz file is cut short.');
    const s = decoder.decode(b.subarray(pos, end));
    pos = end + 1;
    return s.trim();
  };
  const title = readString(), author = readString(), copyright = readString();
  const clues = Array.from({ length: clueCount }, readString);
  const notes = b.indexOf(0, pos) >= 0 ? readString().replace(/\r\n?/g, '\n') : '';
  const ext = readExtensions(b, pos);

  if (scrambled) grid = unlock(grid, w, h, u16(0x1e));

  const rebus = ext.GRBS?.length === n ? ext.GRBS : null;
  const table = ext.RTBL ? parseRebusTable(ext.RTBL) : {};
  const solution = [];
  for (let y = 0; y < h; y++) {
    /** @type {(string | null)[]} */
    const row = [];
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (grid[i] === DOT || grid[i] === 0x3a) { row.push(null); continue; }
      const r = rebus?.[i] ? table[rebus[i] - 1] : null;
      row.push((r ?? String.fromCharCode(grid[i])).toUpperCase());
    }
    solution.push(row);
  }

  /** @type {Record<string, Style>} */
  const styles = {};
  if (ext.GEXT?.length === n) {
    for (let i = 0; i < n; i++) if (ext.GEXT[i] & CIRCLED) styles[`${i % w},${Math.floor(i / w)}`] = { circle: true };
  }

  return {
    format: 1,
    title: title || 'Untitled',
    author,
    copyright,
    notes: notes.slice(0, NOTES_TEXT),
    w, h,
    solution,
    styles,
    preRevealed: [],
    words: numberWords(solution, w, h, clues),
  };
}

// Standard numbering: a square gets a number if it starts an across or down
// word of two or more squares. Clues come in number order, across before down.
/**
 * @param {(string | null)[][]} solution
 * @param {number} w
 * @param {number} h
 * @param {string[]} clues
 */
function numberWords(solution, w, h, clues) {
  /** @type {(x: number, y: number) => boolean} */
  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && solution[y][x] !== null;
  /** @type {Word[]} */
  const words = [];
  let num = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!open(x, y)) continue;
    const across = !open(x - 1, y) && open(x + 1, y);
    const down = !open(x, y - 1) && open(x, y + 1);
    if (!across && !down) continue;
    num++;
    for (const [dir, dx, dy] of /** @type {[Dir, number, number][]} */ ([['across', 1, 0], ['down', 0, 1]])) {
      if (dir === 'across' ? !across : !down) continue;
      /** @type {Square[]} */
      const cells = [];
      for (let cx = x, cy = y; open(cx, cy); cx += dx, cy += dy) cells.push([cx, cy]);
      words.push({ i: words.length, dir, num: String(num), clue: clues[words.length] ?? '', cells, linked: [] });
    }
  }
  if (words.length !== clues.length) throw new Error('This .puz file’s clues don’t match its grid.');
  return words;
}

/**
 * @param {Uint8Array} b
 * @param {number} pos
 */
function readExtensions(b, pos) {
  /** @type {Record<string, Uint8Array>} */
  const out = {};
  while (pos + 8 <= b.length) {
    const name = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
    const len = b[pos + 4] | (b[pos + 5] << 8);
    if (pos + 8 + len > b.length) break;
    out[name] = b.subarray(pos + 8, pos + 8 + len);
    pos += 8 + len + 1; // data, then a NUL
  }
  return out;
}

// " 0:HEART; 1:CLUB;" -> { 0: 'HEART', 1: 'CLUB' }
/** @param {Uint8Array} bytes */
function parseRebusTable(bytes) {
  /** @type {Record<number, string>} */
  const out = {};
  for (const m of new TextDecoder('windows-1252').decode(bytes).matchAll(/\s*(\d+):([^;]*);/g)) out[Number(m[1])] = m[2].trim();
  return out;
}

// ---------- scrambled solutions ----------

// Tries every key from 1000 to 9999 and keeps the one whose result matches the
// file's checksum of the real solution. Gives up if more than one key matches.
/**
 * @param {Uint8Array} grid
 * @param {number} w
 * @param {number} h
 * @param {number} expected
 */
function unlock(grid, w, h, expected) {
  const idx = [];
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (grid[y * w + x] !== DOT) idx.push(y * w + x);
  const letters = idx.map((i) => grid[i] - 65);
  if (letters.length < 10 || letters.some((v) => v < 0 || v > 25)) throw new Error('This puzzle is locked and can’t be unlocked.');
  /** @type {number[] | null} */
  let found = null;
  for (let key = 1000; key <= 9999; key++) {
    const out = unscramble(letters, [Math.floor(key / 1000), Math.floor(key / 100) % 10, Math.floor(key / 10) % 10, key % 10]);
    if (checksum(out.map((v) => v + 65)) !== expected) continue;
    if (found) throw new Error('This puzzle is locked and couldn’t be unlocked automatically.');
    found = out;
  }
  if (!found) throw new Error('This puzzle is locked and couldn’t be unlocked.');
  const g = grid.slice();
  idx.forEach((i, k) => { g[i] = found[k] + 65; });
  return g;
}

// Inverse of Across Lite's scramble, on letters as 0-25 in column-major order.
/**
 * @param {number[]} s
 * @param {number[]} key
 */
function unscramble(s, key) {
  const l = s.length;
  for (let r = key.length - 1; r >= 0; r--) {
    const k = key[r];
    s = [...s.filter((_, i) => i % 2 === 1), ...s.filter((_, i) => i % 2 === 0)];
    s = [...s.slice(l - k), ...s.slice(0, l - k)];
    s = s.map((c, i) => (c - key[i % key.length] + 26) % 26);
  }
  return s;
}

/** @param {Iterable<number>} bytes */
export function checksum(bytes, c = 0) {
  for (const v of bytes) {
    c = c & 1 ? (c >> 1) + 0x8000 : c >> 1;
    c = (c + v) & 0xffff;
  }
  return c;
}

/**
 * @param {Uint8Array} b
 * @param {string} text
 */
function indexOf(b, text) {
  const first = text.charCodeAt(0);
  outer: for (let i = b.indexOf(first); i >= 0; i = b.indexOf(first, i + 1)) {
    for (let k = 1; k < text.length; k++) if (b[i + k] !== text.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}

// The lobby's crossword: the names of everyone in the room, crossing where
// they share letters. Pure layout, in squares; client/lobby.mjs draws it.

/**
 * @typedef {object} Entry
 * @property {number} word  the name's place in the list given
 * @property {0 | 1} dx     1 across, 0 down
 * @property {[number, number][]} cells
 *
 * @typedef {object} Square
 * @property {string} ch
 * @property {number[]} words  the one or two names through it
 * @property {string} num      where a name starts, its number
 *
 * @typedef {object} Layout
 * @property {number} w
 * @property {number} h
 * @property {Entry[]} entries
 * @property {Map<string, Square>} squares  by "x,y", from the top left
 * @property {number} crossings
 */

export const MAX_LETTERS = 12;

// What goes in the grid for each name: its first word, or as much of the
// whole name as fits where someone else here has the same first word.
/**
 * @param {string[]} names
 * @returns {string[]}
 */
export function gridNames(names) {
  const letters = (/** @type {string} */ s) => [...s.toLocaleUpperCase().normalize('NFC')].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).slice(0, MAX_LETTERS).join('');
  const firsts = names.map((n) => letters(n.trim().split(/\s+/)[0]) || letters(n) || '?');
  return firsts.map((f, i) => (firsts.some((g, j) => g === f && j !== i) ? letters(names[i]) || f : f));
}

// The orders to try putting the names down in: every one of them for a few
// names, a fixed sample of them for more.
/**
 * @param {number} n
 * @returns {number[][]}
 */
function orders(n) {
  /** @type {(list: number[]) => number[][]} */
  const all = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => all([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
  const base = Array.from({ length: n }, (_, i) => i);
  if (n <= 4) return all(base);
  // A small generator of its own, so the same room always looks the same.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return [base, ...Array.from({ length: 119 }, () => base.map((v) => ({ v, r: random() })).sort((a, b) => a.r - b.r).map((x) => x.v))];
}

/** @type {(x: number, y: number) => string} */
const key = (x, y) => `${x},${y}`;

// Lays the words out for a space of the given shape (its width over its
// height): the most crossings, then the largest squares. A word that shares
// no letter with the rest goes on a line of its own below them.
/**
 * @param {string[]} words
 * @param {number} aspect
 * @returns {Layout}
 */
export function layout(words, aspect = 1) {
  const none = { w: 0, h: 0, entries: [], squares: new Map(), crossings: 0 };
  if (!words.length) return none;
  /** @type {(Layout & { cost: number }) | null} */
  let best = null;
  for (const order of orders(words.length)) {
    const got = place(words, order, aspect);
    if (!best || got.cost < best.cost) best = got;
  }
  if (!best) return none;
  number(best);
  return best;
}

/**
 * @param {string[]} words
 * @param {number[]} order
 * @param {number} aspect
 */
function place(words, order, aspect) {
  /** @type {Map<string, { x: number, y: number, ch: string, words: number[], dx: 0 | 1 }>} */
  const grid = new Map();
  /** @type {Entry[]} */
  const entries = [];
  let x0 = 0, y0 = 0, x1 = -1, y1 = -1, crossings = 0;
  // How much of the space a grid this size takes; smaller has larger squares.
  const size = (/** @type {number} */ w, /** @type {number} */ h) => Math.max(w / aspect, h) * 10 + w * h * 0.1;

  /** @type {(word: number, x: number, y: number, dx: 0 | 1) => void} */
  const put = (word, x, y, dx) => {
    const dy = 1 - dx;
    /** @type {[number, number][]} */
    const cells = [];
    [...words[word]].forEach((ch, i) => {
      const cx = x + dx * i, cy = y + dy * i, at = grid.get(key(cx, cy));
      if (at) { at.words.push(word); crossings++; } else grid.set(key(cx, cy), { x: cx, y: cy, ch, words: [word], dx });
      cells.push([cx, cy]);
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
    });
    entries.push({ word, dx, cells });
  };
  // A word fits where it agrees with every letter it crosses and touches
  // nothing else, as in any crossword.
  /** @type {(letters: string[], x: number, y: number, dx: 0 | 1) => boolean} */
  const fits = (letters, x, y, dx) => {
    const dy = 1 - dx, n = letters.length;
    if (grid.has(key(x - dx, y - dy)) || grid.has(key(x + dx * n, y + dy * n))) return false;
    for (let i = 0; i < n; i++) {
      const cx = x + dx * i, cy = y + dy * i, at = grid.get(key(cx, cy));
      if (at) {
        if (at.ch !== letters[i] || at.words.length > 1 || at.dx === dx) return false;
      } else if (grid.has(key(cx + dy, cy + dx)) || grid.has(key(cx - dy, cy - dx))) return false;
    }
    return true;
  };

  const left = [...order];
  let passed = 0; // how many in a row found nowhere to cross
  put(/** @type {number} */ (left.shift()), 0, 0, 1);
  while (left.length) {
    const word = /** @type {number} */ (left.shift()), letters = [...words[word]];
    /** @type {{ cost: number, x: number, y: number, dx: 0 | 1 } | null} */
    let spot = null;
    for (const at of grid.values()) {
      if (at.words.length > 1) continue;
      const dx = at.dx ? 0 : 1, dy = 1 - dx;
      for (let i = 0; i < letters.length; i++) {
        if (letters[i] !== at.ch) continue;
        const x = at.x - dx * i, y = at.y - dy * i;
        if (!fits(letters, x, y, dx)) continue;
        const n = letters.length - 1;
        const cost = size(Math.max(x1, x + dx * n) - Math.min(x0, x) + 1, Math.max(y1, y + dy * n) - Math.min(y0, y) + 1);
        if (!spot || cost < spot.cost) spot = { cost, x, y, dx };
      }
    }
    if (spot) {
      put(word, spot.x, spot.y, spot.dx);
      passed = 0;
    } else if (passed < left.length) {
      left.push(word); // one still to come may link it
      passed++;
    } else {
      put(word, x0, y1 + 2, 1);
      passed = 0;
    }
  }

  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  /** @type {Map<string, Square>} */
  const squares = new Map();
  for (const c of grid.values()) squares.set(key(c.x - x0, c.y - y0), { ch: c.ch, words: c.words, num: '' });
  for (const e of entries) e.cells = e.cells.map(([x, y]) => [x - x0, y - y0]);
  return { w, h, entries, squares, crossings, cost: size(w, h) - crossings * 1000 };
}

// Numbers the squares names start in, in reading order.
/** @param {Layout} l */
function number(l) {
  const starts = l.entries.map((e) => e.cells[0]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  let n = 0;
  for (const [x, y] of starts) {
    const s = /** @type {Square} */ (l.squares.get(key(x, y)));
    if (!s.num) s.num = String(++n);
  }
}

// Badges: what a player did for the solve that the counts don't show, worked
// out once it's solved. Each player gets at most one, the first of these they
// earned, and most games give none or a couple. None in a solo game.
//
//   found    the grid was full but wrong, and they typed the fix: the
//            square that finished it, one of those that were wrong
//   unstuck  they solved the first square after the solve's longest quiet,
//            if it was a long one and they did it as it ended. Quiet is
//            nothing typed, right or wrong, nor checked or revealed
//   marquee  they solved every square of the puzzle's longest answer, if
//            it's a long one
//   corner   they solved nearly all of a corner of the grid
//   assist   a partner had all of a word but one square, and it sat that way
//            a good while before they filled it in
//
// Each badge says which squares it was for, for the results to light: key,
// the square it turned on, and on, the squares around it. A corner badge
// names its corner (where) and its bounds (zone, [x, y, w, h]). Squares are
// [x, y]. Revealed squares count for nobody.
//
// These are a crossword's. An acrostic has its own: acrostic-badges.mjs.

import { PRE_REVEALED, TYPED } from './grid.mjs';

/**
 * @import { AcrosticBadgeKind } from './acrostic-badges.mjs'
 * @import { Dir, Square, Word } from './format.mjs'
 * @import { Cell } from './room.mjs'
 * @typedef {'found' | 'unstuck' | 'marquee' | 'corner' | 'assist'} BadgeKind
 * n, had and dir are an acrostic's (acrostic-badges.mjs).
 * @typedef {{ kind: BadgeKind | AcrosticBadgeKind, key: Square[], on: Square[], where?: string, zone?: number[], quiet?: number, n?: number, had?: number, dir?: Dir }} Badge
 * A badge with its player, p, a place in ids.
 * @typedef {Badge & { p: number }} Earned
 * A square that isn't given: who solved it (s) and when (t).
 * @typedef {{ x: number, y: number, s: number | null, t: number | null }} Credit
 */

export const KINDS = ['found', 'unstuck', 'marquee', 'corner', 'assist'];
export const QUIET_MIN = 90; // seconds, and at least
export const QUIET_SHARE = 0.08; // of the solve
export const RUN_AFTER = 20; // seconds after the quiet, to solve a square in, and of solving after that to light
export const ASSIST_WAIT = 180; // seconds
export const ASSIST_MIN = 4; // the partner's squares, at least
export const MARQUEE_MIN = 8; // letters
export const CORNER_MIN = 25; // squares
export const CORNER_SHARE = 0.85;

// cells: the room's squares, each with who solved it (s, a place in ids),
// when (t), who typed the letter standing (by) and where that came from (o).
// stuck: the squares that were wrong when the grid last went full but wrong.
// changes: when anything was done to the board, in seconds, in order; without
// it, when squares were solved stands in.
// Returns a Map of place in ids -> badge.
/**
 * @param {{ w: number, h: number, words: Word[], cells: Cell[][], seconds: number, last: Square | null, stuck?: Square[], changes?: number[] }} solve
 * @returns {Map<number, Badge>}
 */
export function badges({ w, h, words, cells, seconds, last, stuck = [], changes }) {
  const squares = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = cells[y][x];
    if (c && c.o !== PRE_REVEALED) squares.push({ x, y, s: c.s ?? null, t: c.t ?? null });
  }
  const out = new Map();
  if (new Set(squares.map((q) => q.s).filter((s) => s != null)).size < 2) return out;
  const found = [
    foundIt(cells, last, stuck),
    unstuck(squares, seconds, changes),
    marquees(words, cells),
    corners(w, h, squares),
    assists(words, cells),
  ];
  for (const list of found) {
    for (const { p, ...badge } of list) if (!out.has(p)) out.set(p, badge);
  }
  return out;
}

/** @type {(q: { x: number, y: number }) => Square} */
const at = (q) => [q.x, q.y];

/**
 * @template T, K
 * @param {T[]} list
 * @param {(v: T) => K} key
 * @returns {Map<K, T[]>}
 */
function groupBy(list, key) {
  const out = new Map();
  for (const v of list) {
    const k = key(v);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(v);
  }
  return out;
}

/**
 * @param {Cell[][]} cells
 * @param {Square | null} last
 * @param {Square[]} stuck
 * @returns {Earned[]}
 */
function foundIt(cells, last, stuck) {
  if (!last || !stuck.some(([x, y]) => x === last[0] && y === last[1])) return [];
  const c = cells[last[1]]?.[last[0]];
  // Whoever typed the letter that finished it, though the square may be
  // someone else's: they had it right, then it was changed.
  if (c?.o !== TYPED || c.by == null) return [];
  return [{ p: c.by, kind: 'found', key: [last], on: [] }];
}

// The longest quiet between things done, and when it ended.
/** @param {number[]} done seconds, in order */
export function lull(done) {
  let quiet = 0, end = 0;
  for (let i = 1; i < done.length; i++) {
    if (done[i] - done[i - 1] > quiet) { quiet = done[i] - done[i - 1]; end = done[i]; }
  }
  return { quiet, end };
}

/**
 * @param {Credit[]} squares
 * @param {number} seconds
 * @param {number[]} [changes]
 * @returns {Earned[]}
 */
function unstuck(squares, seconds, changes) {
  const times = /** @type {(Credit & { t: number })[]} */ (squares.filter((q) => q.t != null)).sort((a, b) => a.t - b.t);
  const done = changes ?? times.map((q) => q.t);
  const { quiet, end } = lull(done);
  if (quiet < Math.max(QUIET_MIN, QUIET_SHARE * seconds)) return [];
  const first = times.find((q) => q.t >= end);
  // Typing again and getting nowhere isn't unstuck, and nor is a reveal.
  if (!first || first.t > end + RUN_AFTER || first.s == null) return [];
  const run = times.filter((q) => q !== first && q.t <= first.t + RUN_AFTER && q.t >= first.t);
  return [{ p: first.s, kind: 'unstuck', key: [at(first)], on: run.map(at), quiet }];
}

/**
 * @param {Word[]} words
 * @param {Cell[][]} cells
 * @returns {Earned[]}
 */
function assists(words, cells) {
  const best = new Map();
  for (const word of words) {
    // Typed as solved, with a time: a word with any square that isn't is skipped.
    const qs = /** @type {(Cell & Credit)[]} */ (word.cells.map(([x, y]) => ({ x, y, ...cells[y][x] })).filter((q) => q.o !== PRE_REVEALED));
    if (qs.length < ASSIST_MIN + 1 || qs.some((q) => q.s == null)) continue;
    const by = groupBy(qs, (q) => q.s);
    if (by.size !== 2) continue;
    const [[, theirs], [p, mine]] = [...by].sort((a, b) => b[1].length - a[1].length);
    if (mine.length !== 1) continue;
    if (mine[0].t < Math.max(...theirs.map((q) => q.t)) + ASSIST_WAIT) continue;
    if ((best.get(p)?.n ?? 0) >= qs.length) continue;
    best.set(p, { n: qs.length, badge: { p, kind: 'assist', key: [at(mine[0])], on: theirs.map(at) } });
  }
  return [...best.values()].sort((a, b) => b.n - a.n).map((b) => b.badge);
}

/**
 * @param {Word[]} words
 * @param {Cell[][]} cells
 * @returns {Earned[]}
 */
function marquees(words, cells) {
  const longest = Math.max(...words.map((word) => word.cells.length));
  if (longest < MARQUEE_MIN) return [];
  /** @type {Earned[]} */
  const out = [];
  for (const word of words) {
    if (word.cells.length !== longest) continue;
    const solvers = new Set(word.cells.map(([x, y]) => (cells[y][x].o === PRE_REVEALED ? null : cells[y][x].s)));
    const [p] = solvers;
    if (solvers.size === 1 && p != null) out.push({ p, kind: 'marquee', key: [], on: word.cells });
  }
  return out;
}

// The grid in quarters. With an odd width or height, the middle column or
// row is in both halves.
/** @type {[where: string, east: number, south: number][]} */
const CORNERS = [['Northwest', 0, 0], ['Northeast', 1, 0], ['Southwest', 0, 1], ['Southeast', 1, 1]];
/**
 * @param {number} w
 * @param {number} h
 * @param {Credit[]} squares
 * @returns {Earned[]}
 */
function corners(w, h, squares) {
  /** @type {{ share: number, badge: Earned }[]} */
  const out = [];
  for (const [where, east, south] of CORNERS) {
    const x0 = east ? Math.floor(w / 2) : 0, x1 = east ? w : Math.ceil(w / 2);
    const y0 = south ? Math.floor(h / 2) : 0, y1 = south ? h : Math.ceil(h / 2);
    const qs = squares.filter((q) => q.x >= x0 && q.x < x1 && q.y >= y0 && q.y < y1);
    if (qs.length < CORNER_MIN) continue;
    for (const [p, mine] of groupBy(/** @type {(Credit & { s: number })[]} */ (qs.filter((q) => q.s != null)), (q) => q.s)) {
      const share = mine.length / qs.length;
      if (share >= CORNER_SHARE) {
        out.push({ share, badge: { p, kind: 'corner', where, zone: [x0, y0, x1 - x0, y1 - y0], key: [], on: mine.map(at) } });
      }
    }
  }
  return out.sort((a, b) => b.share - a.share).map((c) => c.badge);
}

// What a badge was for, as the solve had it: "Broke a 4-minute lull at
// 23-Across". cells: as badges takes them; only when (t) and where from (o)
// are read.
/**
 * @param {Badge} badge
 * @param {{ words: Word[], cells: ({ o?: string, t?: number | null } | null)[][] }} solve
 * @returns {string}
 */
export function badgeSays({ kind, key, on, zone, quiet }, { words, cells }) {
  /** @type {(q: Square) => number} */
  const when = ([x, y]) => cells[y][x]?.t ?? 0;
  /** @type {(q: Square) => boolean} */
  const given = ([x, y]) => cells[y][x]?.o === PRE_REVEALED;
  // The word that holds the key square and the most of those around it.
  const lit = new Set(on.map(String));
  /** @type {(word: Word) => number} */
  const holds = (word) => word.cells.filter((q) => lit.has(String(q))).length;
  const [word] = words
    .filter((w) => key.every((k) => w.cells.some((q) => String(q) === String(k))))
    .sort((a, b) => holds(b) - holds(a));
  const name = word && `${word.num}-${word.dir === 'across' ? 'Across' : 'Down'}`;
  if (kind === 'found') return `Fixed the last mistake${name ? `, in ${name}` : ''}`;
  if (kind === 'unstuck') {
    // A room solved before badges said how long doesn't have it.
    return `${brokeLull(quiet)}${name ? ` at ${name}` : ''}`;
  }
  if (kind === 'marquee') return `Solved all ${on.length} squares of ${name}`;
  if (kind === 'assist') {
    const sat = Math.round((when(key[0]) - Math.max(...on.map(when))) / 60);
    return `Finished ${name} after it sat for ${sat} minutes`;
  }
  const [x0, y0, w, h] = zone ?? [0, 0, 0, 0];
  let all = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (cells[y][x] && !given([x, y])) all++;
  return on.length === all ? `Solved all ${all} squares in this corner` : `Solved ${on.length} of the ${all} squares in this corner`;
}

/** @param {number} [quiet] seconds */
export function brokeLull(quiet) {
  const long = quiet ? span(quiet) : 'long';
  return `Broke ${/^(8|11-|18-)/.test(long) ? 'an' : 'a'} ${long} lull`;
}

// "90-second", or from two minutes "4-minute".
/** @param {number} s */
const span = (s) => (s < 120 ? `${Math.floor(s / 10) * 10}-second` : `${Math.round(s / 60)}-minute`);

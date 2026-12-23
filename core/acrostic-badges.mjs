// An acrostic's badges: what a player did for the solve that only an acrostic
// has, where one letter is in the quotation, in an answer and maybe in the
// acrostic. As a crossword's (badges.mjs), they're worked out once it's
// solved, a player gets at most one, most games give one or two, and a solo
// game none. Each is given once a game, to whoever did it best of those with
// nothing better, so no two players have the same.
//
//   byline        they typed a good part of the acrostic along its row, right,
//                 while much of it was empty: who wrote it, or what it's from
//   ahead         they read the quotation: a run of its words, most of whose
//                 letters weren't there yet
//   cold          they got a long answer from its clue alone, none of its
//                 squares filled in, though a good part of the grid was. As a
//                 solve begins everyone does that; by then it's a clue they've
//                 all looked at and left
//   breakthrough  the board had stood still, for the longest it did, and what
//                 they got in one go set it going again
//   domino        others went straight from an answer of theirs to words that
//                 had been empty but for its letters, and finished them
//
// All of it is in the room's history: who typed each letter, when, and which way
// they were going. That comes as goes, below. Letters count for whoever first
// typed them right, and revealed ones for nobody.
//
// The browser loads this file too (/core/acrostic-badges.mjs).

import { PRE_REVEALED } from './grid.mjs';
import { brokeLull, lull } from './badges.mjs';

/**
 * @import { Dir, Square, Word } from './format.mjs'
 * @import { Badge } from './badges.mjs'
 * @import { Cell, Step } from './room.mjs'
 * @typedef {'byline' | 'ahead' | 'cold' | 'breakthrough' | 'domino'} AcrosticBadgeKind
 *
 * One player typing one way without stopping for long, by the places of the
 * first and last of it in the steps; along an answer, only that one (word).
 * got: the squares they were the first to get right, in order.
 * @typedef {{ p: number, dir: Dir, word: number, from: number, to: number, got: Square[] }} Go
 * A stretch of a line, in the units the line was in, and how many of its
 * squares were empty when a go began and filled by it (n).
 * @typedef {{ units: Square[][], n: number }} Stretch
 * What earned a badge, and how good it was beside another of its kind.
 * @typedef {{ p: number, best: number, badge: Omit<Badge, 'kind'> }} Found
 */

/** @type {AcrosticBadgeKind[]} the greatest feat first */
export const ACROSTIC_KINDS = ['byline', 'ahead', 'cold', 'breakthrough', 'domino'];
export const GO_PAUSE = 30; // seconds from one letter to the next, at most, in one go
export const BYLINE_MIN = 5; // letters
export const BYLINE_EMPTY = 1 / 3; // of the row, at least
export const AHEAD_MIN = 15; // letters
export const AHEAD_WORDS = 3;
export const AHEAD_EMPTY = 2 / 3; // of the run, at least
export const COLD_MIN = 7; // squares in the answer
export const COLD_FULL = 1 / 3; // of the grid, at least
export const LULL_MIN = 120; // seconds, and at least
export const LULL_SHARE = 0.1; // of the solve
export const BREAK_SOON = 20; // seconds after it, to get the first letter in
export const BREAK_MIN = 4; // letters, theirs in one go
export const BREAK_ALL = 15; // and everyone's with them, or all that were left,
export const BREAK_RUN = 120; // in this many seconds
export const DOMINO_SOON = 90; // seconds
export const DOMINO_MIN = 2; // words
export const DOMINO_WORD = 3; // letters in one, at least

// cells: the room's squares once it's solved, so each has its right letter.
// steps: every letter put in or taken out, in order (Room.steps).
// changes: when anything was done to the board, in seconds, in order: those,
// and checks.
// ends: words of the grid that are only the end of one, as the T of DON'T is
// (wordEnds in quotation.mjs), and count as part of it.
// Returns a Map of place in ids -> badge.
/**
 * @param {{ words: Word[], cells: Cell[][], seconds: number, steps: Step[], changes: number[], ends?: Set<number> }} solve
 * @returns {Map<number, Badge>}
 */
export function acrosticBadges({ words, cells, seconds, steps, changes, ends = new Set() }) {
  const out = new Map();
  const past = read(words, cells, steps);
  // A history that doesn't end with the board as it is isn't this solve's.
  if (!past.whole || past.solvers.size < 2) return out;
  /** @type {Record<AcrosticBadgeKind, () => Found[]>} */
  const found = {
    byline: () => bylines(words, past),
    ahead: () => aheads(words, past, ends),
    cold: () => colds(words, past),
    breakthrough: () => breakthroughs(words, past, seconds, changes),
    domino: () => dominoes(words, past),
  };
  for (const kind of ACROSTIC_KINDS) {
    const [top] = found[kind]().filter(({ p }) => !out.has(p)).sort((a, b) => b.best - a.best);
    if (top) out.set(top.p, { kind, ...top.badge });
  }
  return out;
}

// ---------- the history, as goes ----------

/** @typedef {ReturnType<typeof read>} Past */

// A square by its name in a set: "3,1".
/** @type {(q: Square) => string} */
const name = (q) => String(q);

/**
 * @param {Word[]} words
 * @param {Cell[][]} cells
 * @param {Step[]} steps
 */
function read(words, cells, steps) {
  const right = (/** @type {Square} */ [x, y]) => cells[y][x].v;
  /** @type {Map<string, number>} */
  const answerAt = new Map();
  // What has been in each square, from which step on, and the step that first
  // had it right. A given letter was there from the start.
  /** @type {Map<string, [step: number, v: string][]>} */
  const held = new Map();
  /** @type {Map<string, number>} */
  const solved = new Map();
  for (const w of words) {
    if (w.dir !== 'down') continue;
    for (const q of w.cells) {
      const given = cells[q[1]][q[0]].o === PRE_REVEALED;
      answerAt.set(name(q), w.i);
      held.set(name(q), given ? [[-1, right(q)]] : []);
      if (given) solved.set(name(q), -1);
    }
  }
  /** @type {Go[]} */
  const goes = [];
  /** @type {Map<string, Go>} the go each square was first right in */
  const goOf = new Map();
  /** @type {Map<number, Go>} each player's last */
  const last = new Map();
  const solvers = new Set();
  steps.forEach(({ t, x, y, v, by, dir }, i) => {
    const q = name([x, y]), first = v === right([x, y]) && !solved.has(q);
    held.get(q)?.push([i, v]);
    if (first) solved.set(q, i);
    if (by == null) return;
    if (first) solvers.add(by);
    // Their page didn't say which way: whatever they were at is over.
    if (!dir) return void last.delete(by);
    const word = dir === 'down' ? answerAt.get(q) ?? -1 : -1;
    let go = last.get(by);
    if (!go || go.dir !== dir || go.word !== word || t - steps[go.to].t > GO_PAUSE * 1000) {
      go = { p: by, dir, word, from: i, to: i, got: [] };
      goes.push(go);
      last.set(by, go);
    }
    go.to = i;
    if (!first) return;
    go.got.push([x, y]);
    goOf.set(q, go);
  });
  /** @type {(q: Square, i: number) => string} what was in a square after a step */
  const at = (q, i) => held.get(name(q))?.findLast(([step]) => step <= i)?.[1] ?? '';
  return {
    steps, goes, solvers,
    whole: solved.size === held.size,
    /** @type {(q: Square) => number} the step that first had it right */
    solved: (q) => solved.get(name(q)) ?? -1,
    /** @type {(q: Square) => Go | undefined} */
    goOf: (q) => goOf.get(name(q)),
    /** @type {(q: Square, go: Go) => boolean} whether it had a letter, right or wrong, when a go began */
    filled: (q, go) => at(q, go.from - 1) !== '',
    /** @type {(q: Square, go: Go) => boolean} whether it was right as one ended */
    stands: (q, go) => at(q, go.to) === right(q),
  };
}

// Of a line of words, or of squares each on its own, the stretch a go did most
// for: every square right when it ended, and at least this share of them (empty)
// filled by it. Null if there's none.
/**
 * @param {Square[][]} line
 * @param {Go} go
 * @param {number} empty
 * @param {Past} past
 * @returns {Stretch | null}
 */
function stretch(line, go, empty, past) {
  /** @type {(q: Square) => boolean} */
  const its = (q) => past.goOf(q) === go && !past.filled(q, go);
  /** @type {Square[][]} */
  let units = [];
  let most = 0, sum = 0, from = 0;
  line.forEach((unit, k) => {
    if (!unit.every((q) => past.stands(q, go))) { sum = 0; from = k + 1; return; }
    if (sum <= 0) { sum = 0; from = k; }
    // Each square it filled makes up for so many that it didn't.
    for (const q of unit) sum += (its(q) ? 1 : 0) - empty;
    if (sum <= most + 1e-9) return; // not for what adding up fractions is out by
    most = sum;
    units = line.slice(from, k + 1);
  });
  return units.length ? { units, n: units.flat().filter(its).length } : null;
}

// ---------- the badges ----------

/** @param {Word[]} words @param {Past} past @returns {Found[]} */
function bylines(words, past) {
  const row = words.find((w) => w.dir === 'acrostic')?.cells ?? [];
  return past.goes.flatMap((go) => {
    if (go.dir !== 'acrostic' || go.got.length < BYLINE_MIN) return [];
    const had = row.filter((q) => past.filled(q, go)).length;
    const run = stretch(row.map((q) => [q]), go, 0, past);
    if (!run || run.n < BYLINE_MIN || row.length - had < row.length * BYLINE_EMPTY) return [];
    return [{ p: go.p, best: run.n, badge: { key: [], on: run.units.flat(), n: run.n, had } }];
  });
}

/** @param {Word[]} words @param {Past} past @param {Set<number>} ends @returns {Found[]} */
function aheads(words, past, ends) {
  /** @type {Square[][]} */
  const quote = [];
  for (const { dir, i, cells } of words) {
    if (dir !== 'across') continue;
    if (ends.has(i) && quote.length) quote[quote.length - 1] = [...quote[quote.length - 1], ...cells];
    else quote.push(cells);
  }
  return past.goes.flatMap((go) => {
    if (go.dir !== 'across' || go.got.length < AHEAD_MIN) return [];
    const run = stretch(quote, go, AHEAD_EMPTY, past);
    if (!run || run.n < AHEAD_MIN || run.units.length < AHEAD_WORDS) return [];
    const on = run.units.flat();
    return [{ p: go.p, best: run.n, badge: { key: [], on, n: run.units.length, had: on.length - run.n } }];
  });
}

/** @param {Word[]} words @param {Past} past @returns {Found[]} */
function colds(words, past) {
  const answers = words.filter((w) => w.dir === 'down').map((w) => w.cells), all = answers.flat();
  return past.goes.flatMap((go) => {
    if (go.dir !== 'down' || go.got.length < COLD_MIN) return [];
    const { cells } = words[go.word];
    if (!cells.every((q) => past.goOf(q) === go && !past.filled(q, go) && past.stands(q, go))) return [];
    const had = all.filter((q) => past.filled(q, go)).length;
    return had < all.length * COLD_FULL ? [] : [{ p: go.p, best: had, badge: { key: [], on: cells, had } }];
  });
}

/** @param {Word[]} words @param {Past} past @param {number} seconds @param {number[]} changes @returns {Found[]} */
function breakthroughs(words, past, seconds, changes) {
  const { quiet, end } = lull(changes);
  if (quiet < Math.max(LULL_MIN, LULL_SHARE * seconds)) return [];
  const second = (/** @type {Square} */ q) => past.steps[past.solved(q)].t / 1000;
  // What was still to get when it ended, in the order it was got.
  const left = words.filter((w) => w.dir === 'down').flatMap((w) => w.cells)
    .filter((q) => past.solved(q) >= 0 && Math.floor(second(q)) >= end)
    .sort((a, b) => past.solved(a) - past.solved(b));
  const [first] = left, go = first && past.goOf(first);
  if (!go || second(first) > end + BREAK_SOON) return [];
  const key = go.got; // begun since: the quiet was longer than a go's pause
  const on = left.filter((q) => past.goOf(q) !== go && past.steps[past.solved(q)].by != null && second(q) <= second(first) + BREAK_RUN);
  if (key.length < BREAK_MIN || key.length + on.length < Math.min(BREAK_ALL, left.length)) return [];
  return [{ p: go.p, best: 0, badge: { key, on, n: on.length, quiet, dir: go.dir } }];
}

/** @param {Word[]} words @param {Past} past @returns {Found[]} */
function dominoes(words, past) {
  const quote = words.filter((w) => w.dir === 'across');
  return past.goes.flatMap((go) => {
    if (go.dir !== 'down' || !go.got.length) return [];
    // The answer whole by the end of it, its last letter theirs.
    const { cells } = words[go.word];
    const done = Math.max(...cells.map(past.solved));
    if (done !== past.solved(go.got[go.got.length - 1]) || !cells.every((q) => past.stands(q, go))) return [];
    const soon = past.steps[done].t + DOMINO_SOON * 1000;
    const fell = quote.filter((w) => {
      // Empty till then, so the answer's letters were all there was to go on.
      if (w.cells.length < DOMINO_WORD || w.cells.some((q) => past.filled(q, go))) return false;
      const rest = w.cells.filter((q) => past.goOf(q) !== go);
      // The rest of it was all filled in by others going along the quotation,
      // who only then began.
      return rest.length > 0 && rest.length < w.cells.length && rest.every((q) => {
        const by = past.goOf(q);
        return by && by.p !== go.p && by.dir === 'across' && by.from > done && past.steps[past.solved(q)].t <= soon;
      });
    });
    if (fell.length < DOMINO_MIN) return [];
    // The answer and the words, and where they meet.
    const lit = fell.flatMap((w) => w.cells), key = lit.filter((q) => past.goOf(q) === go), met = new Set(key.map(name));
    return [{ p: go.p, best: fell.length, badge: { key, on: [...lit, ...cells].filter((q) => !met.has(name(q))), n: fell.length } }];
  });
}

// What a badge was for, as badgeSays has a crossword's.
/** @param {Badge} badge @param {{ words: Word[] }} puzzle @returns {string} */
export function acrosticBadgeSays({ kind, key, on, n = 0, had = 0, quiet, dir }, { words }) {
  /** @type {(all: string) => string} */
  const given = (all) => (had ? `with ${had} of ${all} filled in` : 'with nothing filled in');
  /** @type {(way: Dir) => Word | undefined} */
  const wordAt = (way) => words.find((w) => w.dir === way && w.cells.some((q) => name(q) === name(key[0] ?? on[0])));
  const clue = `clue\u00a0${wordAt('down')?.num}`; // not left alone on a line
  if (kind === 'byline') return `Got ${n} letters of the acrostic ${given(`its ${wordAt('acrostic')?.cells.length}`)}`;
  if (kind === 'ahead') return `Read ${n} words ahead of the clues ${given(`${on.length} letters`)}`;
  if (kind === 'cold') return `Got ${clue} with ${had} squares filled in, none of them its own`;
  if (kind === 'domino') return `Opened up ${n} empty words with ${clue}`;
  const more = n ? `, and ${n} more square${n === 1 ? '' : 's'} followed` : '';
  return `${brokeLull(quiet)} ${dir === 'down' ? `with ${clue}` : dir === 'across' ? 'in the quotation' : 'in the acrostic'}${more}`;
}

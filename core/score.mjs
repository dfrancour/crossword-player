// The group's score for a finished solve. One number for everyone: the
// puzzle is solved together, so it's scored together.
//
// It's the solve's pace against par, a regular solver's time on the puzzle:
// 100 is par, and each halving of the time adds 40 (twice as fast is 140,
// four times 180), so a quick solve stands out without running away. Par is
// the squares to fill times a pace for the puzzle's difficulty, so a fast
// Saturday scores like a fast Monday and one day's score can stand beside the
// next. An acrostic has a pace of its own, whatever its difficulty.
//
// Wrong letters cost nothing but the time they took. Help costs time: a
// square revealed before anyone typed it right adds REVEAL_COST squares at
// par pace, and one a check showed wrong before anyone typed it right adds
// CHECK_COST.
//
// The browser loads this file too (/core/score.mjs).

/** @import { Kind } from './format.mjs' */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Seconds a square at par, by difficulty: American dailies get harder from
// Monday to Saturday, and Sunday's is a large midweek one. A regular solver's
// pace on a 15×15 daily: about 8 minutes on a Monday, 11 on a Wednesday, 25 on
// a Saturday, and 30 for a 21×21 Sunday.
/** @type {Record<string, number>} */
export const PACE = { Monday: 2.6, Tuesday: 3, Wednesday: 3.5, Thursday: 4.2, Friday: 5.1, Saturday: 8, Sunday: 4.9 };
export const PACE_UNKNOWN = PACE.Wednesday;
// An acrostic's. A guess, about half an hour for 190 letters: nobody had
// solved one here when it was set. Set it from the first real solves.
export const PACE_ACROSTIC = 10;
export const REVEAL_COST = 8;
export const CHECK_COST = 2;

// Seconds a square at par: an acrostic's, else the difficulty's, else Wednesday's.
/**
 * @param {string | null} difficulty
 * @param {Kind} [kind]
 */
const paceOf = (difficulty, kind) => (kind === 'acrostic' ? PACE_ACROSTIC : (difficulty && PACE[difficulty]) || PACE_UNKNOWN);

// A puzzle's difficulty: what it says it is, else the weekday of a daily
// puzzle's date. Null if neither.
/**
 * @param {{ difficulty?: string, daily?: string | null }} puzzle
 * @returns {string | null}
 */
export function difficultyOf(puzzle) {
  if (puzzle.difficulty && WEEKDAYS.includes(puzzle.difficulty)) return puzzle.difficulty;
  return weekdayOf(puzzle.daily) ?? null;
}

// 'YYYY-MM-DD' -> 'Monday' etc., or null.
/** @param {string | null | undefined} date */
export function weekdayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1 ? WEEKDAYS[d.getUTCDay()] : null;
}

// Par in seconds for this many squares to fill.
/**
 * @param {number} squares
 * @param {string | null} difficulty
 * @param {Kind} [kind]
 */
export function par(squares, difficulty, kind) {
  return squares * paceOf(difficulty, kind);
}

// seconds:  the solve's time
// squares:  squares the players had to fill (not given ones)
// revealed: of those, how many a reveal filled before anyone typed them right
// checked:  how many a check showed wrong before anyone typed them right
/** @param {{ seconds: number, squares: number, revealed?: number, checked?: number, difficulty?: string | null, kind?: Kind }} solve */
export function groupScore({ seconds, squares, revealed = 0, checked = 0, difficulty = null, kind }) {
  if (!squares) return 0;
  const pace = paceOf(difficulty, kind);
  const cost = (revealed * REVEAL_COST + checked * CHECK_COST) * pace;
  const time = Math.max(1, seconds) + cost;
  return Math.max(1, Math.round(100 + 40 * Math.log2((squares * pace) / time)));
}

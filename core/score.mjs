// The group's score for a finished solve. One number for everyone: the
// puzzle is solved together, so it's scored together.
//
// It's the solve's pace against par, the time a good group takes on the
// puzzle: 100 is par, 200 twice as fast. Par is the squares to fill times a
// pace for the puzzle's difficulty, so a fast Saturday scores like a fast
// Monday and one day's score can stand beside the next.
//
// Wrong letters cost nothing but the time they took. Help costs time: a
// square revealed before anyone typed it right adds REVEAL_COST squares at
// par pace, and one a check showed wrong before anyone typed it right adds
// CHECK_COST.
//
// The browser loads this file too (/core/score.mjs).

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Seconds a square at par, by difficulty: American dailies get harder from
// Monday to Saturday, and Sunday's is a large midweek one. Set from the
// solves of the group this was made for, a little ahead of their usual pace.
export const PACE = { Monday: 2.2, Tuesday: 2.4, Wednesday: 2.6, Thursday: 2.8, Friday: 3.4, Saturday: 5.5, Sunday: 4.5 };
export const PACE_UNKNOWN = 3;
export const REVEAL_COST = 8;
export const CHECK_COST = 2;

// A puzzle's difficulty: what it says it is, else the weekday of a daily
// puzzle's date. Null if neither.
export function difficultyOf(puzzle) {
  if (WEEKDAYS.includes(puzzle.difficulty)) return puzzle.difficulty;
  return weekdayOf(puzzle.daily) ?? null;
}

// 'YYYY-MM-DD' -> 'Monday' etc., or null.
export function weekdayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1 ? WEEKDAYS[d.getUTCDay()] : null;
}

// Par in seconds for this many squares to fill.
export function par(squares, difficulty) {
  return squares * (PACE[difficulty] ?? PACE_UNKNOWN);
}

// seconds:  the solve's time
// squares:  squares the players had to fill (not given ones)
// revealed: of those, how many a reveal filled before anyone typed them right
// checked:  how many a check showed wrong before anyone typed them right
export function groupScore({ seconds, squares, revealed = 0, checked = 0, difficulty = null }) {
  if (!squares) return 0;
  const pace = PACE[difficulty] ?? PACE_UNKNOWN;
  const cost = (revealed * REVEAL_COST + checked * CHECK_COST) * pace;
  return Math.max(1, Math.round((100 * squares * pace) / (Math.max(1, seconds) + cost)));
}

// What Check and Reveal have left on the board, in words, for a screen reader:
// only what the squares show already.

/**
 * @import { Scope } from '../core/protocol.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { Now } from './page.mjs'
 */

const list = new Intl.ListFormat('en', { type: 'conjunction' });

// How a square is marked, if it is.
/** @param {{ o?: string, chk?: 'right' | 'wrong' } | null} square */
export const markOf = (square) => square?.chk ?? (square?.o === 'revealed' ? 'revealed' : '');

// What a check found: "A, wrong", "14 across: 3 right, 1 wrong, square 2", "The
// puzzle: 40 right, 2 wrong". Tab goes to those. Empty if its marks have gone
// already, typed over.
/**
 * @param {Scope} at  what it covered
 * @param {Pick<Now, 'cells' | 'wordOf'>} now
 * @param {Pick<Reading, 'spoken'>} reading
 */
export function checkSays(at, { cells, wordOf }, reading) {
  const word = at.scope === 'word' ? wordOf(at.x, at.y, at.dir) : undefined;
  if (at.scope !== 'puzzle' && !word) {
    const c = cells[at.y][at.x];
    return c?.chk ? `${c.v}, ${c.chk}` : '';
  }
  const marks = word ? word.cells.map(([x, y]) => cells[y][x]?.chk) : cells.flat().map((c) => c?.chk);
  const right = marks.filter((m) => m === 'right').length;
  // By their places in the word, as the grid's own label counts them.
  const wrong = marks.flatMap((m, k) => (m === 'wrong' ? [String(k + 1)] : []));
  const found = [
    right && `${right} right`,
    wrong.length && `${wrong.length} wrong`,
    word && wrong.length && `${wrong.length > 1 ? 'squares' : 'square'} ${list.format(wrong)}`,
  ].filter(Boolean).join(', ');
  return found && `${word ? reading.spoken(word) : 'The puzzle'}: ${found}`;
}

// An acrostic's squares where they're shown again off the board: by their
// clue, in the bar over the board, and in the acrostic's row (acrostic-row.mjs).
// Each shows its letter, and how it stands, as the board has it.

import { paint } from './common.mjs';
import { clearGlows } from './glow.mjs';

/**
 * @import { Square, Word } from '../core/format.mjs'
 * @import { Now } from './page.mjs'
 *
 * One of them: what holds its letter (v), its square on the board, and what it
 * last showed, so only those that change are touched.
 * @typedef {{ el: HTMLElement, v: HTMLElement, x: number, y: number, look: number, text: string, own: string }} Copy
 */

const INK_MS = 900;    // a letter that has just come, till it's like the rest
const SHOWN_MS = 1500; // and an answer the player has gone on from

// Their classes, by their bit in a look: the board's.
const LOOKS = ['sel', 'word', 'wrong', 'right', 'revealed'];

/** @type {(el: HTMLElement, v: HTMLElement, square: Square) => Copy} */
export const copyOf = (el, v, [x, y]) => ({ el, v, x, y, look: 0, text: '', own: '' });

/** @param {Copy} copy @param {string} text */
export function setLetter(copy, text) {
  if (copy.text === text) return;
  copy.text = text;
  copy.v.textContent = text;
}

// An emptied square isn't left lit for the letter that was in it.
/** @param {Copy} copy */
function unlight({ el, v }) {
  clearGlows(el);
  for (const a of v.getAnimations()) a.cancel();
}

// inWord: for those lit with the rest of the player's word, whether one is in it.
/** @param {Copy[]} copies @param {Now} now @param {(copy: Copy) => boolean} [inWord] */
export function drawCopies(copies, { cells, cur, snap }, inWord) {
  const solved = !!snap?.solved;
  for (const copy of copies) {
    const c = cells[copy.y][copy.x];
    if (!c) continue;
    if (copy.text && !c.v) unlight(copy);
    setLetter(copy, c.v);
    const here = copy.x === cur.x && copy.y === cur.y;
    const look = (here ? 1 : 0) | (!here && inWord?.(copy) ? 2 : 0) | (c.chk === 'wrong' ? 4 : 0) | (c.chk === 'right' ? 8 : 0) | (c.o === 'revealed' ? 16 : 0);
    const changed = copy.look ^ look;
    if (changed) {
      copy.look = look;
      LOOKS.forEach((name, i) => { if (changed & (1 << i)) copy.el.classList.toggle(name, !!(look & (1 << i))); });
    }
    // Once solved, each is in the tint of whoever solved it, as on the board.
    const own = (solved && c.by) || '';
    if (copy.own !== own) {
      copy.own = own;
      copy.el.classList.toggle('owned', !!own);
      paint(copy.el, own, 'own');
    }
  }
}

// Letters that have just come, in the color of whoever typed them: each square
// washes in its tint (docs/player-colors.md). lands: and the letter itself comes
// in the color, as a partner's does on the board.
/**
 * @param {Copy[]} copies
 * @param {{ x: number, y: number, by: string | null }[]} came
 * @param {boolean} [lands]
 */
export function inkCopies(copies, came, lands = false) {
  for (const { x, y, by } of came) for (const copy of copies) {
    if (copy.x !== x || copy.y !== y) continue;
    const wash = { background: 'var(--pc-tint)', ...(lands && { color: 'var(--pc)' }) };
    paint(copy.v, by);
    copy.v.animate([{ ...wash, opacity: lands ? 0 : 1 }, { ...wash, opacity: 1, offset: 0.2 }, { ...wash, offset: 0.6, easing: 'ease-in-out' }, {}], { duration: INK_MS });
  }
}

// A whole answer, each letter in the tint of whoever typed it, or gray.
/** @param {Copy[]} copies @param {{ x: number, y: number, by: string | null }[]} squares */
export function showCopies(copies, squares) {
  for (const { x, y, by } of squares) for (const copy of copies) {
    if (copy.x !== x || copy.y !== y) continue;
    paint(copy.v, by);
    const wash = { background: by ? 'var(--pc-tint)' : 'var(--hover)' };
    copy.v.animate([wash, { ...wash, offset: 0.6, easing: 'ease-in-out' }, {}], { duration: SHOWN_MS });
  }
}

// A word's squares in a line, small. A screen reader has its letters from the
// board and the entry's label.
/** @param {Word} word @returns {{ el: HTMLElement, copies: Copy[] }} */
export function blanks(word) {
  const el = document.createElement('span');
  el.className = 'blanks';
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--len', String(word.cells.length));
  const copies = word.cells.map((square, k) => {
    const i = document.createElement('i');
    i.dataset.k = String(k);
    el.append(i);
    return copyOf(i, i, square);
  });
  return { el, copies };
}

// Which square of a word was pressed, by its place in it, or null for none.
/** @param {Event} e */
export function pressedBlank(e) {
  const k = /** @type {HTMLElement} */ (e.target).dataset.k;
  return k === undefined ? null : Number(k);
}

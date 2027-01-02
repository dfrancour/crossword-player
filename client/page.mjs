// What the parts of the player share: the room as they read it, and writes to
// the page that cost nothing when nothing is new.
//
// game.js holds the room's state, and is all that changes it. Each part of the
// page has a module of its own, which keeps what's only its business (cursor.mjs
// has the player's square), reads the rest from `now` whenever it needs it, and
// says what the player did through the functions it's given.

/**
 * @import { Dir, Word } from '../core/format.mjs'
 * @import { Cursor, Letter, Snapshot, SnapshotCell } from '../core/protocol.mjs'
 *
 * Finds one of the page's own elements by id (visit.mjs, finder).
 * @typedef {(id: string) => HTMLElement} Find
 *
 * The squares as the page shows them, the player's own edits included.
 * @typedef {(SnapshotCell | null)[][]} Cells
 *
 * The room as it is now, to read.
 * @typedef {object} Now
 * @property {Snapshot | null} snap  the last the room sent
 * @property {Cells} cells
 * @property {Letter[] | null} letters  every letter of the solve, once the room has sent them
 * @property {Cursor} cur            the player's square, and which way they're going
 * @property {string | null} rebus   the letters so far, while several go in one square
 * @property {string} name           the player's
 * @property {string | null} color   the player's
 * @property {{ at: number }} clock  the solve's, at being when the room last said what it read
 * @property {boolean} lit           whether the board may light up: never while its letters are hidden
 * @property {Word | undefined} word the one the player is in
 * @property {(x: number, y: number, dir: Dir) => Word | undefined} wordOf
 */

// Writing even the same text or attribute again costs a layout.
/** @type {(el: HTMLElement, text: string) => void} */
export const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
/** @type {(el: HTMLElement, yes: boolean) => void} */
export const setHidden = (el, yes) => { if (el.hidden !== yes) el.hidden = yes; };

// Dimmed, and read out so, but still there to find.
/** @type {(el: Element, yes: boolean) => void} */
export const setOff = (el, yes) => { if (yes) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled'); };

// Each digit in a box of its own, all one width: a running clock holds still.
/** @type {(el: HTMLElement, text: string) => void} */
export function showTime(el, text) {
  el.replaceChildren(...[...text].map((ch) => /\d/.test(ch) ? Object.assign(document.createElement('i'), { textContent: ch }) : ch));
}

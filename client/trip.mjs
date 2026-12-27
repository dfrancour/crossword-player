// Between a list of puzzles and a room, the puzzle's picture grows into the
// board, and going back the board shrinks into its place in the list. A room
// that hasn't started has no board to stay as: what grew becomes the names in
// its lobby, or the square to write one in, and going back is only from page to
// page. It's the browser's own transition between pages (style.css, @view-transition):
// each page only says which of its elements is the board, as it's left and as
// it's arrived at (for a room, arrive.mjs). During a voice call, visit.mjs puts
// the pages up and says the same things at the same times. A browser without them, or anyone
// who'd rather things didn't move, just gets the page.

import { rooms } from './common.mjs';

/** @import { RoomRecord } from './common.mjs' */

// The room a page's address is for, or undefined.
/** @param {string | null | undefined} url */
export const roomIn = (url) => (url ? /^\/r\/([\w-]+)$/.exec(new URL(url, location.href).pathname)?.[1] : undefined);

// The room whose board this tab has just come from, if it was up, left in a note
// for the next page: the browser won't say, as the site sends no referrers.
/** @param {string} id */
export const leaving = (id) => { try { sessionStorage.setItem('xw.left', id); } catch { /* storage unavailable */ } };
function left() {
  try {
    const id = sessionStorage.getItem('xw.left');
    sessionStorage.removeItem('xw.left');
    return id;
  } catch { return null; }
}

// Chromium only finds that a page takes these transitions once it has worked
// out its styles, and drops one that comes before then.
document.documentElement.getBoundingClientRect();

// One can be cut short (another press, a page in the background). That's fine,
// and not an error to report.
for (const t of /** @type {const} */ (['pageswap', 'pagereveal'])) addEventListener(t, (e) => { e.viewTransition?.ready.catch(() => {}); });

// Whether a room's grid can be seen, as far as this browser knows: while it's
// paused it's hidden, so no picture of it goes anywhere.
/** @param {RoomRecord | undefined} r */
export const showing = (r) => !!r && (!!r.solved || !r.paused);

// Names an element as the board for one transition.
/** @param {HTMLElement} el @param {ViewTransition} transition */
export function carry(el, transition) {
  el.style.viewTransitionName = 'board';
  transition.finished.catch(() => {}).then(() => { el.style.viewTransitionName = ''; });
}

// A list's rows can't be redrawn while one of them is on its way: wait for this.
/** @type {Promise<unknown>} */
let landed = Promise.resolve();
export const settled = () => landed;

// For a page with a list of rooms, for as long as it's up.
/** @param {AbortSignal} signal */
export function listTrips(signal) {
  const go = (/** @type {PageSwapEvent | PageRevealEvent} */ e, /** @type {string | null | undefined} */ id) => {
    /** @type {HTMLElement | null} */
    const link = e.viewTransition && id ? document.querySelector(`a[href="/r/${id}"] .thumb`) : null;
    if (!e.viewTransition || !link || !showing(rooms().find((r) => r.id === id))) return;
    const { top, bottom } = link.getBoundingClientRect();
    // Not into a row that's out of sight.
    if (top >= 0 && bottom <= innerHeight) carry(link, e.viewTransition);
  };
  addEventListener('pageswap', (e) => go(e, roomIn(e.activation?.entry?.url)), { signal });
  addEventListener('pagereveal', (e) => {
    const id = left();
    if (!e.viewTransition) return;
    landed = e.viewTransition.finished.catch(() => {});
    go(e, id);
  }, { signal });
}

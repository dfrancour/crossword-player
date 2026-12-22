// @ts-nocheck: not typed yet (tsconfig.client.json)
// Between a list of puzzles and a room, the puzzle's picture grows into the
// board, and going back the board shrinks into its place in the list. It's
// the browser's own transition between pages (style.css, @view-transition):
// each page only says which of its elements is the board, as it's left and as
// it's arrived at (for a room, arrive.mjs). During a voice call, visit.mjs puts
// the pages up and says the same things at the same times. A browser without them, or anyone
// who'd rather things didn't move, just gets the page.

import { rooms } from './common.mjs';

// The room a page's address is for, or undefined.
export const roomIn = (url) => (url ? /^\/r\/([\w-]+)$/.exec(new URL(url, location.href).pathname)?.[1] : undefined);

// The room this tab has just come from, left in a note for the next page: the
// browser won't say, as the site sends no referrers.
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
for (const t of ['pageswap', 'pagereveal']) addEventListener(t, (e) => { e.viewTransition?.ready.catch(() => {}); });

// Whether a room's board is there to be seen, as far as this browser knows:
// before it's started, and while it's paused, its grid is hidden, so no
// picture of it goes anywhere.
export const showing = (r) => !!r && (!!r.solved || (r.elapsedMs > 0 && !r.paused));

// Names an element as the board for one transition.
export function carry(el, transition) {
  el.style.viewTransitionName = 'board';
  transition.finished.catch(() => {}).then(() => { el.style.viewTransitionName = ''; });
}

// A list's rows can't be redrawn while one of them is on its way: wait for this.
let landed = Promise.resolve();
export const settled = () => landed;

// For a page with a list of rooms, for as long as it's up.
export function listTrips(signal) {
  const go = (e, id) => {
    const link = e.viewTransition && id && document.querySelector(`a[href="/r/${id}"] .thumb`);
    if (!link || !showing(rooms().find((r) => r.id === id))) return;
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

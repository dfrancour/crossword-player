// The room's side of the trip from a list and back (trip.mjs). The board
// isn't there yet as the page comes in: its squares come with the room's
// first message. So the same picture the list had stands in for it, the size
// the board will be, until that's drawn under it. In a room that hasn't started
// the lobby comes instead: the names' letters come out of the picture as it goes
// (lobby.mjs, gather). Not for a puzzle that's paused: nothing of its grid shows
// then.
//
// Coming from another of the site's pages, this one waits for it before it's
// first drawn (game.html, data-trip; worker/index.mjs), so it needs little.

import { rooms } from './common.mjs';
import { fitBoard } from './fit.mjs';
import { thumb } from './thumb.mjs';
import { carry, leaving, roomIn, showing } from './trip.mjs';

// The room page has them all, and nothing here looks before it's up.
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
let id = roomIn(location.href); // the room that's up, if the page is one: they can change (visit.mjs)
/** @type {HTMLElement | null} */
let standin = null;
/** @type {Promise<unknown>} */
let landed = Promise.resolve();

addEventListener('pagereveal', (e) => {
  id = roomIn(location.href);
  standin = null;
  const r = rooms().find((r) => r.id === id);
  // Come back to with its board already drawn, it needs nothing.
  if (!id || !e.viewTransition || !r || !showing(r) || !r.w || !r.h || !r.grid || document.body.dataset.phase !== 'connecting') return;
  // An acrostic's row takes some of the height (acrostic-row.mjs).
  document.body.dataset.kind = r.kind ?? 'crossword';
  if (r.clues) document.documentElement.style.setProperty('--row-cols', String(r.clues));
  document.documentElement.style.setProperty('--w', String(r.w));
  document.documentElement.style.setProperty('--h', String(r.h));
  $('title').textContent = r.title ?? '';
  standin = document.createElement('div');
  standin.className = 'board standin';
  standin.setAttribute('aria-hidden', 'true');
  standin.append(...thumb(r).childNodes);
  $('board-scroll').append(standin);
  $('board-scroll').classList.add('stood');
  $('board-scroll').parentElement?.classList.add('stood-in');
  document.body.dataset.arriving = '';
  fitBoard(standin, r);
  landed = e.viewTransition.finished.catch(() => {});
  carry(inView(standin), e.viewTransition);
});

addEventListener('pageswap', (e) => {
  if (!id) return;
  const playing = document.body.dataset.phase === 'playing';
  leaving(playing ? id : '');
  if (e.viewTransition && playing) carry(inView($('board')), e.viewTransition);
});

// A grid that scrolls is the part of it in view.
/** @param {HTMLElement} board */
function inView(board) {
  const view = $('board-scroll');
  return view.scrollWidth > view.clientWidth + 1 || view.scrollHeight > view.clientHeight + 1 ? view : board;
}

// What the room shows is drawn, or never will be: the picture goes. Over the
// board it fades into it. With no board to be seen it fades away: gather(picture)
// makes the lobby's names of it, if that's what is up.
/** @param {(picture: HTMLElement) => void} [gather] */
export async function boardDrawn(gather) {
  if (!standin) return;
  const box = standin, view = /** @type {HTMLElement} */ (box.parentElement), { body } = document;
  standin = null;
  const phase = () => body.dataset.phase;
  const gone = () => {
    box.remove();
    view.classList.remove('stood');
    view.parentElement?.classList.remove('stood-in');
    delete body.dataset.arriving;
  };
  if (phase() === 'playing') $('board').classList.add('laid');
  // Someone has paused it since: the grid isn't to be seen. Nor if there's no room.
  if (['paused', 'error'].includes(phase() ?? '')) return gone();
  await landed;
  delete body.dataset.arriving;
  if (phase() === 'playing') view.classList.remove('stood');
  else if (phase() === 'lobby') gather?.(box);
  await box.animate({ opacity: [1, 0] }, { duration: 260, fill: 'forwards' }).finished;
  gone();
}

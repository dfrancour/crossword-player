// The room's side of the trip from a list and back (trip.mjs). The board
// isn't there yet as the page comes in: its squares come with the room's
// first message. So the same picture the list had stands in for it, the size
// the board will be, until that's drawn under it. In a room that hasn't started
// the lobby comes instead: the names' letters come out of the picture as it goes
// (lobby.mjs, gather), or for someone who has yet to write a name, the square
// it starts in (nameplate.mjs, rise). Not for a puzzle that's paused: nothing of
// its grid shows then.
//
// Coming from another of the site's pages, this one waits for it before it's
// first drawn (game.html, data-trip; worker/index.mjs), so it needs little.

import { today } from '../core/daily.mjs';
import { rooms, store } from './common.mjs';
import { byline } from './daily.mjs';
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

// The page comes without the room's controls, for someone with a name to write
// first (game.html). Anyone else has them from the first time it's drawn.
document.body.toggleAttribute('data-joining', !store.get('name', ''));

addEventListener('pagereveal', (e) => {
  id = roomIn(location.href);
  standin = null;
  const r = rooms().find((r) => r.id === id);
  // Come back to with its board already drawn, or asking for a name, it needs nothing.
  if (!id || !e.viewTransition || !r || !showing(r) || !r.w || !r.h || !r.grid || document.body.dataset.phase !== 'connecting' || document.querySelector('.plate')) return;
  // An acrostic's row takes some of the height (acrostic-row.mjs).
  document.body.dataset.kind = r.kind ?? 'crossword';
  if (r.clues) document.documentElement.style.setProperty('--row-cols', String(r.clues));
  document.documentElement.style.setProperty('--w', String(r.w));
  document.documentElement.style.setProperty('--h', String(r.h));
  // All the bar will say, as game.js has it: a line more would take from the
  // height the picture is about to be given.
  $('title').textContent = r.title ?? '';
  $('byline').textContent = byline({ ...r, date: r.daily }, today(), true);
  standin = document.createElement('div');
  standin.className = `board standin${r.solved ? ' solved' : ''}`;
  standin.setAttribute('aria-hidden', 'true');
  standin.append(...thumb(r, innerWidth).childNodes);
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
// makes something of it: the lobby's names, or the square to write one in.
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
  else gather?.(box);
  await box.animate({ opacity: [1, 0] }, { duration: 260, fill: 'forwards' }).finished;
  gone();
}

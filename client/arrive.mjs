// @ts-nocheck: not typed yet (tsconfig.client.json)
// The room's side of the trip from a list and back (trip.mjs). The board
// isn't there yet as the page comes in: its squares come with the room's
// first message. So the same picture the list had stands in for it, the size
// the board will be, until that's drawn under it. Not for a puzzle that hasn't
// been started, or is paused: nothing of its grid shows then.
//
// Coming from another of the site's pages, this one waits for it before it's
// first drawn (game.html, data-trip; worker/index.mjs), so it needs little.

import { rooms } from './common.mjs';
import { fitBoard } from './fit.mjs';
import { thumb } from './thumb.mjs';
import { carry, leaving, roomIn, showing } from './trip.mjs';

const $ = (id) => document.getElementById(id);
let id = roomIn(location.href); // the room that's up, if the page is one: they can change (visit.mjs)
let standin = null, landed = Promise.resolve();

addEventListener('pagereveal', (e) => {
  id = roomIn(location.href);
  standin = null;
  const r = rooms().find((r) => r.id === id);
  // Come back to with its board already drawn, it needs nothing.
  if (!id || !e.viewTransition || !showing(r) || !r.w || !r.h || document.body.dataset.phase !== 'connecting') return;
  // An acrostic's row takes some of the height (acrostic-row.mjs).
  document.body.dataset.kind = r.kind ?? 'crossword';
  if (r.clues) document.documentElement.style.setProperty('--row-cols', r.clues);
  document.documentElement.style.setProperty('--w', r.w);
  document.documentElement.style.setProperty('--h', r.h);
  $('title').textContent = r.title;
  standin = document.createElement('div');
  standin.className = 'board standin';
  standin.setAttribute('aria-hidden', 'true');
  standin.append(thumb(r).firstChild);
  $('board-scroll').append(standin);
  $('board-scroll').classList.add('stood');
  $('board-scroll').parentElement.classList.add('stood-in');
  fitBoard(standin, r);
  landed = e.viewTransition.finished.catch(() => {});
  carry(inView(standin), e.viewTransition);
});

addEventListener('pageswap', (e) => {
  if (!id) return;
  leaving(id);
  if (e.viewTransition && document.body.dataset.phase === 'playing') carry(inView($('board')), e.viewTransition);
});

// A grid that scrolls is the part of it in view.
function inView(board) {
  const view = $('board-scroll');
  return view.scrollWidth > view.clientWidth + 1 || view.scrollHeight > view.clientHeight + 1 ? view : board;
}

// The board is drawn, or never will be: the picture over it goes.
export async function boardDrawn() {
  if (!standin) return;
  const box = standin;
  standin = null;
  $('board').classList.add('laid');
  // Someone has paused it since: the grid isn't to be seen.
  const gone = () => { box.remove(); $('board-scroll').classList.remove('stood'); $('board-scroll').parentElement.classList.remove('stood-in'); };
  if (document.body.dataset.phase === 'paused') return gone();
  await landed;
  $('board-scroll').classList.remove('stood');
  await box.animate({ opacity: [1, 0] }, { duration: 260, fill: 'forwards' }).finished;
  gone();
}

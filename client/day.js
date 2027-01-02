// One day's crossword (/crosswords/<date>) or acrostic (/acrostics/<date>), for
// links to it from elsewhere: what leads the home page, for that puzzle, with a
// larger picture, and the ones before and after it under it. It goes to this
// browser's room for it, or opens a new one.

import { applyTheme, rooms } from './common.mjs';
import { dailyInPage, openDaily, shortDate } from './daily.mjs';
import { dailyLead, dailyWhen, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

/** @import { DailyList, Listed } from './daily.mjs' */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  // The Worker puts the puzzle in the page, or there's no such page.
  const { today, puzzles: [puzzle] } = /** @type {DailyList} */ (dailyInPage());
  let opening = false, error = ''; // why it couldn't be opened

  /** @param {Listed} p @param {HTMLElement} label */
  async function play(p, label) {
    if (opening) return;
    opening = true;
    error = '';
    label.textContent = 'Opening…';
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      if (!room) {
        opening = false;
        render();
        return $('lead').querySelector('a')?.focus({ preventScroll: true });
      }
      const link = label.closest('a');
      if (link) link.href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      error = /** @type {Error} */ (e).message;
      opening = false;
      render();
      $('lead').querySelector('a')?.focus({ preventScroll: true }); // read out, as its name has it
    }
  }

  // While it's opening, leave it be: it says so.
  function render() {
    if (opening) return;
    const mine = rooms();
    $('when').replaceChildren(...dailyWhen(puzzle, today, mine));
    $('lead').replaceChildren(...dailyLead(puzzle, today, play, mine, { page: true, error }));
  }

  // How this browser's room for it is doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  for (const at of /** @type {NodeListOf<HTMLTimeElement>} */ (document.querySelectorAll('#near time'))) at.textContent = shortDate(at.dateTime, puzzle.date);
  render();
  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    opening = false;
    error = '';
    render();
    refresh();
  }, { signal });
  // Another tab solved or opened it.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

// One day's crossword (/crosswords/<date>) or acrostic (/acrostics/<date>), for
// links to it from elsewhere: the tile that leads the home page, for that
// puzzle. It goes to this browser's room for it, or opens a new one.

import { applyTheme, rooms } from './common.mjs';
import { dailyInPage, openDaily } from './daily.mjs';
import { dailyLead, refreshRooms } from './rows.mjs';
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
  let opening = false;

  /** @param {Listed} p @param {HTMLElement} label */
  async function play(p, label) {
    if (opening) return;
    opening = true;
    $('status').textContent = '';
    label.textContent = 'Opening…';
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      const link = label.closest('a');
      if (link) link.href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      $('status').textContent = /** @type {Error} */ (e).message;
      opening = false;
      render();
    }
  }

  // While it's opening, leave it be: it says so.
  function render() {
    if (!opening) $('lead').replaceChildren(dailyLead(puzzle, today, play, rooms()));
  }

  // How this browser's room for it is doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  render();
  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    opening = false;
    render();
    refresh();
  }, { signal });
  // Another tab solved or opened it.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

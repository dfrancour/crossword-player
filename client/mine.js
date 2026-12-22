// Every room this browser has played: the unfinished ones, latest first, then
// the solved ones. The home page lists only the unfinished.

import { applyTheme, rooms } from './common.mjs';
import { today } from '../core/daily.mjs';
import { el } from './daily.mjs';
import { refreshRooms, roomRow } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, finder } from './visit.mjs';

// The page, while it's up (visit.mjs).
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  function render() {
    const all = rooms();
    const active = all.filter((r) => !r.solved && !r.gone).sort((a, b) => b.seenAt - a.seenAt);
    const done = all.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at);
    const day = today();
    const shelf = (name, list) => el('section', 'shelf', [
      el('h2', null, name),
      el('ul', 'rows', list.map((r) => roomRow(r, day, render))),
    ]);
    $('status').textContent = active.length || done.length ? '' : 'No puzzles yet.';
    $('months').replaceChildren(...[['In progress', active], ['Solved', done]].filter(([, list]) => list.length).map(([name, list]) => shelf(name, list)));
  }

  // Draws the list from this browser's records, then again once each room has
  // said how it's doing now.
  async function refresh() {
    render();
    await refreshRooms();
    await settled();
    render();
  }

  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => { if (e.persisted) refresh(); }, { signal });
  // Another tab solved or opened something.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

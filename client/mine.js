// Every room this browser has played: the unfinished ones, latest first, then
// the solved ones, by the month they were solved in, as each row has only its
// puzzle's own date. The home page lists only the unfinished.

import { applyTheme, rooms } from './common.mjs';
import { today } from '../core/daily.mjs';
import { el } from './daily.mjs';
import { createReach } from './offline.mjs';
import { refreshRooms, roomRow } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, finder } from './visit.mjs';

/** @import { RoomRecord } from './common.mjs' */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  function render() {
    const all = rooms();
    const active = all.filter((r) => !r.solved).sort((a, b) => b.seenAt - a.seenAt);
    const done = all.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at);
    const day = today();
    const shelf = (/** @type {string} */ name, /** @type {RoomRecord[]} */ list) => el('section', 'shelf', [
      el('h2', null, name),
      el('ul', 'rows', list.map((r) => roomRow(r, day, render))),
    ]);
    $('status').textContent = active.length || done.length ? '' : 'No puzzles yet.';
    /** @type {Map<string, RoomRecord[]>} */
    const months = new Map(); // "Solved in December 2026" -> rooms, latest first
    for (const r of done) {
      const name = `Solved in ${new Date(r.solved.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`;
      const list = months.get(name);
      if (list) list.push(r);
      else months.set(name, [r]);
    }
    $('months').replaceChildren(...(active.length ? [shelf('In progress', active)] : []), ...[...months].map(([name, list]) => shelf(name, list)));
    reach.dim($('months'));
  }

  // Draws the list from this browser's records, then again once each room has
  // said how it's doing now.
  async function refresh() {
    render();
    await refreshRooms();
    await settled();
    render();
  }

  const reach = createReach(signal, () => settled().then(render), () => refresh());
  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => { if (e.persisted) refresh(); }, { signal });
  // Another tab solved or opened something.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

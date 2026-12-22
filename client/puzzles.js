// The archive: every daily puzzle, newest first, by month. Each row goes to
// this browser's room for that day, showing how it's going, or opens a new one.

import { applyTheme } from './common.mjs';
import { dailyInPage, el, fetchDaily, fmtDate, openDaily } from './daily.mjs';
import { dailyRow, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

// The page, while it's up (visit.mjs).
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  let daily = dailyInPage(); // { today, puzzles }; fetched below if it isn't in the page
  let opening = false;

  async function load() {
    try {
      daily = await fetchDaily(true);
    } catch (e) {
      $('status').textContent = e.message;
      return;
    }
    await settled();
    list();
  }

  function list() {
    $('status').textContent = daily.puzzles.length ? '' : 'No puzzles yet.';
    render();
  }

  async function play(date, label) {
    if (opening) return;
    opening = true;
    label.textContent = 'Opening…';
    try {
      const room = await openDaily(date, callOn());
      if (!signal.aborted) go(room);
    } catch (e) {
      $('status').textContent = e.message;
      opening = false;
      render();
    }
  }

  function render() {
    if (!daily) return;
    const months = new Map(); // "YYYY-MM" -> puzzles, newest first
    for (const p of daily.puzzles) {
      const m = p.date.slice(0, 7);
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(p);
    }
    $('months').replaceChildren(...[...months].map(([m, list]) => el('section', 'shelf', [
      el('h2', null, fmtDate(`${m}-01`, { month: 'long', year: 'numeric' })),
      el('ul', 'rows', list.map((p) => dailyRow(p, daily.today, play))),
    ])));
  }

  // How this browser's rooms are doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  if (daily) list();
  else load();
  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    opening = false;
    load();
    refresh();
  }, { signal });
  // Another tab solved or opened something.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

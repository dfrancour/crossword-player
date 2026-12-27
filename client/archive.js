// The archive of crosswords (/crosswords) or of acrostics (/acrostics): every daily
// one, newest first, by month. The page says which it is. Each row goes to
// this browser's room for that puzzle, showing how it's going, or opens a new one.

import { applyTheme, rooms } from './common.mjs';
import { dailyInPage, el, fetchDaily, fmtDate, openDaily } from './daily.mjs';
import { dailyRow, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

// The page, while it's up (visit.mjs).
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  const { kind } = document.querySelector('.archive').dataset;
  let daily = dailyInPage(); // { today, puzzles }; fetched below if it isn't in the page
  // The row pressed last, { date, opening } or { date, error }, till another is.
  let said = null;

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
    $('status').textContent = daily.puzzles.some((p) => p.kind === kind) ? '' : `No ${kind}s yet.`;
    render();
  }

  // It says so on its own row, wherever in the list that is.
  async function play(p) {
    if (said?.opening) return;
    said = { date: p.date, opening: true };
    render();
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      rowOf(p.date).querySelector('a').href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      said = { date: p.date, error: e.message };
      render();
      // Read out, also where a press doesn't take the focus.
      if (document.activeElement === document.body) focusRow(p.date);
      // The row has grown, maybe past the bottom of the window.
      rowOf(p.date)?.scrollIntoView({ block: 'nearest' });
    }
  }

  const rowOf = (date) => $('months').querySelector(`[data-date="${date}"]`);
  const focusRow = (date) => rowOf(date)?.querySelector('.row-link').focus({ preventScroll: true });

  function render() {
    if (!daily) return;
    // Its rows are new ones each time, so whoever is on one stays on it.
    const at = document.activeElement?.closest('.row')?.dataset.date;
    const mine = rooms();
    const months = new Map(); // "YYYY-MM" -> puzzles, newest first
    for (const p of daily.puzzles.filter((p) => p.kind === kind)) {
      const m = p.date.slice(0, 7);
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(p);
    }
    $('months').replaceChildren(...[...months].map(([m, list]) => el('section', 'shelf', [
      el('h2', null, fmtDate(`${m}-01`, { month: 'long', year: 'numeric' })),
      el('ul', 'rows', list.map((p) => dailyRow(p, daily.today, play, mine, said?.date === p.date ? said : undefined))),
    ])));
    if (at) focusRow(at);
  }

  // How this browser's rooms are doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  if (daily) list();
  else load();
  refresh();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    said = null;
    load();
    refresh();
  }, { signal });
  // Another tab solved or opened something.
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });
}

begin(show);

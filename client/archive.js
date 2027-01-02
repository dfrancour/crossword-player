// The archive of crosswords (/crosswords) or of acrostics (/acrostics): every daily
// one, newest first, by month. The page says which it is. Each row goes to
// this browser's room for that puzzle, showing how it's going, or opens a new one.
// In the installed app a month can be put on the device (offline.mjs).

import { applyTheme, cutOff, rooms } from './common.mjs';
import { dailyInPage, el, fetchDaily, fmtDate, openDaily } from './daily.mjs';
import { today } from '../core/daily.mjs';
import { createMonths, createReach, latest, makeReady } from './offline.mjs';
import { dailyRow, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

/** @import { Listed } from './daily.mjs' */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  const { kind } = /** @type {HTMLElement} */ (document.querySelector('.archive')).dataset;
  let daily = dailyInPage(); // { today, puzzles }; fetched below if it isn't in the page
  // The row pressed last, { date, opening } or { date, error }, till another is.
  /** @type {{ date: string, opening?: boolean, error?: string } | null} */
  let said = null;

  let loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    if (cutOff()) { // what's here at once, and then whatever comes
      daily = await latest('all', daily);
      list();
    }
    try {
      daily = await fetchDaily(true);
    } catch (e) {
      daily = await latest('all', daily);
      if (!daily) {
        loading = false;
        $('status').textContent = /** @type {Error} */ (e).message;
        return;
      }
    }
    loading = false;
    await settled();
    list();
    ready();
  }
  const ready = () => makeReady('all', daily).then(reach.look);

  function list() {
    if (!daily) return;
    $('status').textContent = daily.puzzles.some((p) => p.kind === kind) ? '' : `No ${kind}s yet.`;
    render();
  }

  // It says so on its own row, wherever in the list that is.
  /** @param {Listed} p */
  async function play(p) {
    if (said?.opening) return;
    said = { date: p.date, opening: true };
    render();
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      const link = linkOf(p.date);
      if (link) link.href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      said = { date: p.date, error: /** @type {Error} */ (e).message };
      render();
      // Read out, also where a press doesn't take the focus.
      if (document.activeElement === document.body) focusRow(p.date);
      // The row has grown, maybe past the bottom of the window.
      rowOf(p.date)?.scrollIntoView({ block: 'nearest' });
    }
  }

  const rowOf = (/** @type {string} */ date) => $('months').querySelector(`[data-date="${date}"]`);
  /** @type {(date: string) => HTMLAnchorElement | null | undefined} */
  const linkOf = (date) => rowOf(date)?.querySelector('a.row-link');
  const focusRow = (/** @type {string} */ date) => linkOf(date)?.focus({ preventScroll: true });

  function render() {
    if (!daily) return;
    // Its rows are new ones each time, so whoever is on one stays on it.
    /** @type {HTMLElement | null | undefined} */
    const row = document.activeElement?.closest('.row');
    const onButton = /** @type {HTMLElement | null | undefined} */ (document.activeElement?.closest('.shelf-head'))?.dataset.month;
    const at = row?.dataset.date, all = daily, { puzzles } = all;
    const mine = rooms();
    /** @type {Map<string, Listed[]>} */
    const months = new Map(); // "YYYY-MM" -> puzzles, newest first
    for (const p of puzzles.filter((p) => p.kind === kind)) {
      const m = p.date.slice(0, 7);
      const list = months.get(m);
      if (list) list.push(p);
      else months.set(m, [p]);
    }
    $('months').replaceChildren(...[...months].map(([m, list]) => {
      const name = fmtDate(`${m}-01`, { month: 'long', year: 'numeric' });
      const head = el('div', 'shelf-head', [el('h2', null, name)]);
      head.dataset.month = m;
      head.append(kept.button(`${kind}/${m}`, name, all, reach.puzzles(), reach.look) ?? '');
      return el('section', 'shelf', [
        head,
        el('ul', 'rows', list.map((p) => dailyRow(p, all.today, play, mine, said?.date === p.date ? said : undefined))),
      ]);
    }));
    reach.dim($('months'));
    if (at) focusRow(at);
    if (onButton) /** @type {HTMLElement | null} */ ($('months').querySelector(`[data-month="${onButton}"] button`))?.focus({ preventScroll: true });
  }

  // How this browser's rooms are doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  const kept = createMonths(render);
  const reach = createReach(signal, () => settled().then(render), () => { refresh(); load(); });
  if (daily) list();
  if (daily?.today !== today() || cutOff()) load();
  else ready();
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

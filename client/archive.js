// The archive of crosswords (/crosswords) or of acrostics (/acrostics), a month
// at a time, newest first: the newest month, or the one in the address
// (/crosswords/2026-12). The page says which kind it is, and has only that month's
// puzzles. Each row goes to this browser's room for that puzzle, showing how it's
// going, or opens a new one. In the installed app the month can be put on the
// device (offline.mjs).

import { applyTheme, cutOff, rooms } from './common.mjs';
import { dailyInPage, fetchDaily, fmtDate, openDaily } from './daily.mjs';
import { monthPath, monthsOf, today } from '../core/daily.mjs';
import { createMonths, createReach, latest, makeReady } from './offline.mjs';
import { dailyRow, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

/**
 * @import { DailyKind } from '../core/daily.mjs'
 * @import { Listed } from './daily.mjs'
 */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);

  applyTheme();
  listTrips(signal);

  const kind = /** @type {DailyKind} */ (/** @type {HTMLElement} */ (document.querySelector('.archive')).dataset.kind);
  const asked = /\/(\d{4}-\d\d)$/.exec(location.pathname)?.[1];
  // The month's, or every one once they've been fetched below. A page that was
  // kept (visit.mjs, sw.js) can have another month's.
  let daily = dailyInPage();
  // The row pressed last, { date, opening } or { date, error }, till another is.
  /** @type {{ date: string, opening?: boolean, error?: string } | null} */
  let said = null;

  let loading = false, failed = ''; // why they couldn't be fetched
  async function load() {
    if (loading) return;
    loading = true;
    failed = '';
    if (cutOff()) { // what's here at once, and then whatever comes
      daily = await latest('all', daily);
      list();
    }
    try {
      daily = await fetchDaily(true);
    } catch (e) {
      failed = /** @type {Error} */ (e).message;
      daily = await latest('all', daily);
    }
    loading = false;
    await settled();
    list();
    ready();
  }
  const ready = () => makeReady('all', daily).then(reach.look);

  // The month's puzzles, which month that is, and every one there is.
  function shown() {
    const its = daily?.puzzles.filter((p) => p.kind === kind) ?? [], months = daily?.months ?? monthsOf(its), month = asked ?? months[0];
    return { month, months, puzzles: its.filter((p) => p.date.startsWith(month)) };
  }

  function list() {
    const { months, puzzles } = shown();
    $('status').textContent = puzzles.length ? '' : failed || (loading || months.length ? '' : `No ${kind}s yet.`);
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
      if (!room) {
        said = null;
        render();
        return focusRow(p.date);
      }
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

  const rowOf = (/** @type {string} */ date) => $('list').querySelector(`[data-date="${date}"]`);
  /** @type {(date: string) => HTMLAnchorElement | null | undefined} */
  const linkOf = (date) => rowOf(date)?.querySelector('a.row-link');
  const focusRow = (/** @type {string} */ date) => linkOf(date)?.focus({ preventScroll: true });

  function render() {
    if (!daily) return;
    const all = daily, { month, months, puzzles } = shown(), mine = rooms();
    // What's drawn is new each time, so whoever is on any of it stays on it.
    const at = /** @type {HTMLElement | null | undefined} */ (document.activeElement?.closest('.row'))?.dataset.date;
    const onKeep = $('keep').contains(document.activeElement);
    const name = month ? fmtDate(`${month}-01`, { month: 'long', year: 'numeric' }) : '';
    $('month').textContent = name;
    for (const [id, to] of /** @type {const} */ ([['older', months.find((m) => m < month)], ['newer', months.findLast((m) => m > month)]])) {
      if (to) $(id).setAttribute('href', monthPath(kind, to));
      else $(id).removeAttribute('href');
    }
    document.querySelector('.archive .plain')?.remove();
    $('keep').replaceChildren((puzzles.length && kept.button(`${kind}/${month}`, name, all, reach.puzzles(), reach.look)) || '');
    $('list').replaceChildren(...puzzles.map((p) => dailyRow(p, all.today, play, mine, said?.date === p.date ? said : undefined)));
    reach.dim($('list'));
    if (at) focusRow(at);
    if (onKeep) $('keep').querySelector('button')?.focus({ preventScroll: true });
  }

  // How this browser's rooms are doing now.
  const refresh = () => refreshRooms().then(settled).then(render);

  const kept = createMonths(render);
  const reach = createReach(signal, () => settled().then(render), () => { refresh(); load(); });
  if (daily) list();
  if (daily?.today !== today() || cutOff() || (shown().months.length && !shown().puzzles.length)) load();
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

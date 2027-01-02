// Home page: play the daily puzzle, open a .puz or .ipuz file to start a
// room, or go back to one of the rooms this browser has played.

import { parseIpuz } from '../core/read-ipuz.mjs';
import { parsePuz } from '../core/read-puz.mjs';
import { OPEN_MS, applyTheme, cutOff, rooms, whereIs } from './common.mjs';
import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';
import { openRoom, pagesHere } from './device.mjs';
import { KINDS, today } from '../core/daily.mjs';
import { dailyInPage, fetchDaily, openDaily, stateFor } from './daily.mjs';
import { setOff } from './page.mjs';
import { dailyLead, refreshRooms, roomRow } from './rows.mjs';
import { createReach, latest, makeReady } from './offline.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';
import { playWordmark } from './wordmark.mjs';

/**
 * @import { DailyKind } from '../core/daily.mjs'
 * @import { Listed } from './daily.mjs'
 */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);
  const opener = /** @type {HTMLButtonElement} */ ($('open')), chooser = /** @type {HTMLInputElement} */ ($('file'));

  applyTheme();
  listTrips(signal);
  playWordmark(signal);
  // The daily puzzles as the Worker lists them for readers without scripts
  // (worker/plain.mjs); they're drawn below.
  for (const e of document.querySelectorAll('.plain')) e.remove();

  // ---------- opening a puzzle ----------

  // While a puzzle is opening, every way to open one waits; label, the
  // upload button's or a puzzle's, says so.
  let opening = false;
  /** @param {boolean} on */
  function busy(on, label = $('open-label')) {
    opening = on;
    opener.disabled = on;
    for (const b of document.querySelectorAll('.row-link:not([href^="/r/"])')) setOff(b, on);
    if (on) {
      label.dataset.label = label.textContent ?? '';
      label.textContent = 'Opening…';
    } else {
      for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-label]'))) { b.textContent = b.dataset.label ?? ''; delete b.dataset.label; }
      reach.dim(document.body);
    }
  }

  // What went wrong is said in the section whose button was pressed.
  /** @param {Element | null} shelf */
  function clearStatus(shelf) {
    $('status').textContent = '';
    shelf?.append($('status'));
  }

  /** @param {File | undefined} file */
  async function open(file) {
    if (!file || opening) return;
    clearStatus($('upload-shelf'));
    busy(true);
    try {
      if (file.size > 1024 * 1024) throw new Error('That file is too large to be a puzzle.');
      const bytes = await file.arrayBuffer();
      const puzzle = isIpuz(file, bytes) ? parseIpuz(new TextDecoder().decode(bytes)) : parsePuz(bytes);
      const room = await roomFor(puzzle);
      if (signal.aborted) return;
      if (room) return go(room);
      chooser.value = '';
      busy(false);
    } catch (e) {
      $('status').textContent = /** @type {Error} */ (e).message;
      chooser.value = '';
      busy(false);
    }
  }

  // With no connection it's a game on the device. Null: not without a room.
  /** @param {ReturnType<typeof parsePuz>} puzzle */
  function roomFor(puzzle) {
    const call = callOn(); // it goes on there
    const load = () => validatePuzzle(cleanPuzzle(puzzle));
    return openRoom(`/api/rooms${call ? `?call=${call}` : ''}`, OPEN_MS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(puzzle),
    }, pagesHere() ? load() : null, load);
  }

  // .ipuz is JSON; .puz is binary. Go by the contents when the name doesn't say.
  /** @param {File} file @param {ArrayBuffer} bytes */
  function isIpuz(file, bytes) {
    if (/\.ipuz$/i.test(file.name)) return true;
    if (/\.puz$/i.test(file.name)) return false;
    return /^\s*(\{|ipuz\()/.test(new TextDecoder().decode(bytes.slice(0, 64)));
  }

  opener.addEventListener('click', () => chooser.click());

  chooser.addEventListener('change', () => open(chooser.files?.[0]));

  // The whole page takes a dropped file, and only a file: dragging a room's row
  // (a link) or some text shows nothing and drops nowhere.
  let depth = 0;
  const dropping = (/** @type {boolean} */ on) => { $('dropzone').hidden = !on; };
  const files = (/** @type {DragEvent} */ e) => !!e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); depth++; dropping(true); }, { signal });
  addEventListener('dragleave', (e) => { if (!files(e)) return; if (--depth <= 0) { depth = 0; dropping(false); } }, { signal });
  // Cancelled either way, so the browser never handles a drop itself (Firefox
  // would follow a dropped link); 'none' refuses what isn't a file.
  addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none'; }, { signal });
  addEventListener('drop', (e) => {
    e.preventDefault();
    if (!files(e)) return;
    depth = 0;
    dropping(false);
    open(e.dataTransfer?.files[0]);
  }, { signal });

  // ---------- the daily puzzle ----------

  // { today, puzzles, more }; fetched below if it isn't in the page.
  let daily = dailyInPage();

  let loading = false;
  async function loadDaily() {
    if (loading) return;
    loading = true;
    if (cutOff()) { // what's here at once, and then whatever comes
      daily = await latest('daily', daily);
      render();
    }
    try {
      daily = await fetchDaily();
    } catch {
      // What was shown, or what's on the device; files still open.
      daily = await latest('daily', daily);
    }
    loading = false;
    await settled();
    render();
    await makeReady('daily', daily);
    reach.look();
  }

  // label is the element that will say Opening….
  /** @param {Listed} p @param {HTMLElement} label */
  async function play(p, label) {
    if (opening) return;
    clearStatus(label.closest('.shelf'));
    busy(true, label);
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      if (!room) return busy(false);
      const link = label.closest('a');
      if (link) link.href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      $('status').textContent = /** @type {Error} */ (e).message;
      busy(false);
    }
  }

  // The newest of each kind, or with no connection the newest that opens, with
  // the way to the rest once there are others.
  const newest = (/** @type {DailyKind} */ kind) => reach.first(daily?.puzzles.filter((p) => p.kind === kind) ?? []);

  function renderDaily() {
    for (const kind of KINDS) {
      const p = newest(kind);
      $(`${kind}-shelf`).hidden = !p;
      // While one is opening, leave them be: it says so.
      if (!daily || !p || opening) continue;
      $(`${kind}-lead`).replaceChildren(...dailyLead(p, daily.today, play, rooms(), { offline: reach.off }));
      $(`all-${kind}s`).hidden = daily.puzzles.filter((q) => q.kind === kind).length < 2;
    }
  }

  // ---------- your rooms ----------

  const reach = createReach(signal, () => settled().then(render), () => { refresh(); loadDaily(); });
  refresh();
  if (daily?.today !== today() || cutOff()) loadDaily();
  else makeReady('daily', daily).then(reach.look);
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    busy(false);
    refresh();
    loadDaily();
  }, { signal });
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });

  // Draws the list from this browser's records, then again once each room has
  // said how it's doing now.
  async function refresh() {
    render();
    await refreshRooms();
    await settled();
    render();
  }

  // Unfinished rooms, latest first. The solved ones are on /my-puzzles, with these.
  function render() {
    // A daily puzzle shown above stands for its room, so that room isn't listed again.
    const all = rooms();
    const shown = new Set(KINDS.map(newest).filter((p) => p !== undefined).map((p) => stateFor(p, all).room?.id));
    const list = all.filter((r) => !shown.has(r.id));
    const active = list.filter((r) => !r.solved && whereIs(r) !== 'gone').sort((a, b) => b.seenAt - a.seenAt);
    const day = daily?.today ?? today();
    // Forgetting one is on /my-puzzles.
    $('mine').replaceChildren(...active.map((r) => roomRow(r, day)));
    // With only solved ones, its heading is the way to them.
    $('games-shelf').hidden = !list.length;
    $('games-shelf').classList.toggle('bare', !active.length);
    $('upload-shelf').hidden = false;
    renderDaily();
    if (!opening) reach.dim(document.body);
  }
}

begin(show);

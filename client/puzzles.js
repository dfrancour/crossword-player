// The archive: every daily puzzle, newest first, by month. Each row goes to
// this browser's room for that day, showing how it's going, or opens a new one.

import { applyTheme } from './common.mjs';
import { el, fetchDaily, fmtDate, openDaily } from './daily.mjs';
import { dailyRow, refreshRooms } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';

const $ = (id) => document.getElementById(id);

applyTheme();
listTrips();

let daily = null;
let opening = false;

async function load() {
  try {
    daily = await fetchDaily(true);
    $('status').textContent = daily.puzzles.length ? '' : 'No puzzles yet.';
  } catch (e) {
    $('status').textContent = e.message;
    return;
  }
  await settled();
  render();
}

async function play(date, label) {
  if (opening) return;
  opening = true;
  label.textContent = 'Opening…';
  try {
    await openDaily(date);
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

// The list, and how this browser's rooms are doing now, each drawn as it comes.
function all() {
  load();
  refreshRooms().then(settled).then(render);
}

all();
addEventListener('pageshow', (e) => { if (e.persisted) { opening = false; all(); } });
// Another tab solved or opened something.
addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); });

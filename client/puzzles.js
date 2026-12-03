// The archive: every daily puzzle, newest first, by month. Each row goes to
// this browser's room for that day, or opens a new one.

import { applyTheme } from './common.mjs';
import { dailyRow, el, fetchDaily, fmtDate, openDaily } from './daily.mjs';

const $ = (id) => document.getElementById(id);

applyTheme();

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
  render();
}

async function play(date, btn) {
  if (opening) return;
  opening = true;
  btn.querySelector('.row-state').textContent = 'Opening…';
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

load();
addEventListener('pageshow', (e) => { if (e.persisted) { opening = false; load(); } });
// Another tab solved or opened something.
addEventListener('storage', (e) => { if (e.key === 'xw.rooms') render(); });

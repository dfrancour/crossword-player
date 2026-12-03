// Home page: play the daily puzzle, open a .puz or .ipuz file to start a
// room, or go back to one of the rooms this browser has played.

import { parseIpuz } from './ipuz.mjs';
import { parsePuz } from './puz.mjs';
import { applyTheme, fmtTime, forgetRoom, progress, rooms, saveRoom } from './common.mjs';
import { byline as dailyByline, dailyRow, dayLabel, fetchDaily, openDaily, roomHref, savedDaily, stateFor, stateLabel } from './daily.mjs';
import { BLOCK, EMPTY, FILLED } from '../core/grid.mjs';

const $ = (id) => document.getElementById(id);

applyTheme();

// ---------- opening a puzzle ----------

// While a puzzle is opening, every way to open one waits.
let opening = false;
function busy(on, btn = $('open')) {
  opening = on;
  $('open').disabled = on;
  for (const b of document.querySelectorAll('.daily-link, #lead-go')) b.toggleAttribute('aria-disabled', on);
  if (on) {
    btn.dataset.label = btn.textContent;
    btn.textContent = 'Opening…';
  } else {
    for (const b of document.querySelectorAll('[data-label]')) { b.textContent = b.dataset.label; delete b.dataset.label; }
  }
}

async function open(file) {
  if (!file || opening) return;
  $('status').textContent = '';
  busy(true);
  try {
    if (file.size > 1024 * 1024) throw new Error('That file is too large to be a crossword.');
    const bytes = await file.arrayBuffer();
    const puzzle = isIpuz(file, bytes) ? parseIpuz(new TextDecoder().decode(bytes)) : parsePuz(bytes);
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(puzzle),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Couldn’t open that puzzle.');
    location.href = `/r/${body.roomId}`;
  } catch (e) {
    $('status').textContent = e.message;
    $('file').value = '';
    busy(false);
  }
}

// .ipuz is JSON; .puz is binary. Go by the contents when the name doesn't say.
function isIpuz(file, bytes) {
  if (/\.ipuz$/i.test(file.name)) return true;
  if (/\.puz$/i.test(file.name)) return false;
  return /^\s*(\{|ipuz\()/.test(new TextDecoder().decode(bytes.slice(0, 64)));
}

$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => open($('file').files[0]));

// The whole page takes a dropped file.
let depth = 0;
const show = (on) => { $('dropzone').hidden = !on; };
addEventListener('dragenter', (e) => { e.preventDefault(); depth++; show(true); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; show(false); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  show(false);
  open(e.dataTransfer.files[0]);
});

// ---------- the daily puzzle ----------

let daily = savedDaily(); // { today, puzzles, more }, or null until it comes
// A first visit has nothing saved to draw: hold the page back until the list
// comes (or doesn't), rather than draw it without puzzles and then rearrange it.
// ...but not for long: uploading shouldn't wait on a slow list.
if (!daily) {
  document.body.classList.add('daily-pending');
  setTimeout(() => document.body.classList.remove('daily-pending'), 1500);
}

async function loadDaily() {
  try {
    daily = await fetchDaily();
  } catch {
    // Keep what was shown; files still open.
  } finally {
    render();
    // A frame later, so the upload button doesn't fade from its old look.
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('daily-pending')));
  }
}

async function play(date, btn) {
  if (opening) return;
  $('status').textContent = '';
  busy(true, btn);
  try {
    await openDaily(date);
  } catch (e) {
    $('status').textContent = e.message;
    busy(false);
  }
}

// The newest puzzle leads the page, and uploading one becomes a header button.
// With no puzzles, the page is just the uploader.
function renderDaily() {
  const [lead, ...recent] = daily?.puzzles ?? [];
  document.body.classList.toggle('has-daily', !!lead);
  $('lead').hidden = !lead;
  $('recent-shelf').hidden = !recent.length;
  $('open').classList.toggle('primary', !lead);
  if (!opening) $('open').textContent = lead ? 'Upload a puzzle' : 'Open a puzzle';
  $('tagline').hidden = !!lead;
  if (!lead) return;

  const { today } = daily;
  // The title carries the date; the label only says when it's today's or yesterday's.
  const day = dayLabel(lead.date, today);
  $('lead-day').hidden = day !== 'Today' && day !== 'Yesterday';
  $('lead-day').textContent = day;
  $('lead-day').dateTime = lead.date;
  $('lead-title').textContent = lead.title;
  $('lead-byline').textContent = dailyByline(lead);
  const state = stateFor(lead.date);
  const r = state.room;
  $('lead-thumb').replaceChildren(...(r ? [thumb(r)] : []));
  $('lead-room').replaceChildren(...(state.kind === 'resume' ? roomStatus(r) : []));
  if (!opening) {
    const go = $('lead-go');
    const href = roomHref(state);
    // The progress bar already says how far along it is.
    go.textContent = state.kind === 'resume' ? 'Resume' : stateLabel(state);
    go.classList.toggle('primary', state.kind !== 'solved');
    go.onclick = () => { if (href) location.href = href; else play(lead.date, go); };

    $('recent').replaceChildren(...recent.map((p) => dailyRow(p, today, play)));
  }
  $('all-puzzles').hidden = !daily.more;
}

// ---------- your rooms ----------

const live = new Map(); // room id -> { players connected now, started }, from the server
const SVG = 'http://www.w3.org/2000/svg';

refresh();
loadDaily();
// Coming back with the Back button can restore this page without rerunning it.
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  busy(false);
  refresh();
  loadDaily();
});
addEventListener('storage', (e) => { if (e.key === 'xw.rooms') render(); });

// Draws the list from this browser's records, then asks each room how it's
// doing now: others may have filled squares or finished it, or it may have expired.
async function refresh() {
  render();
  await Promise.all(rooms().filter((r) => !r.gone).map(async (r) => {
    let res, s;
    try {
      res = await fetch(`/api/room/${encodeURIComponent(r.id)}/summary`);
      s = res.ok ? await res.json() : null;
    } catch { return; }
    if (res.status === 404) {
      if (r.solved) saveRoom(r.id, { gone: true });
      else forgetRoom(r.id);
    } else if (s) {
      const { title, author, w, h, daily, grid, elapsedMs, solved } = s;
      saveRoom(r.id, { title, author, w, h, daily: daily ?? null, grid, elapsedMs, solved });
      live.set(r.id, { players: s.players, started: s.started });
    }
  }));
  render();
}

function render() {
  // A daily puzzle shown above stands for its room, so that room isn't listed again.
  const shown = new Set((daily?.puzzles ?? []).map((p) => stateFor(p.date).room?.id).filter(Boolean));
  const list = rooms().filter((r) => !shown.has(r.id));
  const active = list.filter((r) => !r.solved && !r.gone).sort((a, b) => b.seenAt - a.seenAt);
  const done = list.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at);
  $('active').replaceChildren(...active.map(activeCard));
  $('done').replaceChildren(...done.map(doneRow));
  $('active').hidden = !active.length;
  $('done').hidden = !done.length;
  $('games-shelf').hidden = !active.length && !done.length;
  renderDaily();
  document.body.classList.toggle('has-rooms', active.length + done.length > 0 || !!daily?.puzzles?.length);
}

function activeCard(r) {
  const a = el('a', 'card-link');
  a.href = `/r/${r.id}`;
  a.append(
    thumb(r),
    el('div', 'card-body', [
      el('div', 'card-title', r.title),
      el('div', 'card-byline', byline(r)),
      ...roomStatus(r),
    ]),
  );
  return el('li', 'card', [a, forgetButton(r)]);
}

// An unfinished room's progress, clock, and who's there now (or who was, and when).
function roomStatus(r) {
  const filled = progress(r.grid);
  const bar = el('div', 'bar');
  const fill = el('span');
  fill.style.setProperty('--p', filled);
  bar.append(fill);

  const { players = [], started } = live.get(r.id) ?? {};
  const status = el('div', 'card-status');
  if (players.length) {
    status.classList.add('live');
    for (const p of players) {
      const dot = el('i');
      dot.style.setProperty('--pc', p.color);
      status.append(dot);
    }
    status.append(`${names(players.map((p) => p.name))} ${players.length === 1 ? 'is' : 'are'} ${started === false ? 'waiting to start' : 'solving now'}`);
  } else {
    status.textContent = [r.with?.length ? `With ${names(r.with)}` : '', ago(r.seenAt)].filter(Boolean).join(' · ');
  }
  return [
    el('div', 'card-meta', [bar, el('span', null, `${Math.round(filled * 100)}%`), el('span', null, fmtTime(Math.floor((r.elapsedMs ?? 0) / 1000)))]),
    status,
  ];
}

function doneRow(r) {
  const s = r.solved;
  const detail = [
    `${s.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(s.seconds)}`,
    s.revealedSquares ? `${s.revealedSquares} revealed` : '',
    r.with?.length ? `with ${names(r.with)}` : '',
  ].filter(Boolean).join(' · ');
  const inner = [
    thumb(r),
    el('div', 'row-body', [el('div', 'row-title', r.title), el('div', 'row-detail', detail)]),
    el('time', 'row-date', day(s.at)),
  ];
  let main;
  if (r.gone) {
    main = el('div', 'row-link gone', inner);
    main.title = 'This room has expired';
  } else {
    main = el('a', 'row-link', inner);
    main.href = `/r/${r.id}`;
  }
  return el('li', 'row', [main, forgetButton(r)]);
}

function forgetButton(r) {
  const b = el('button', 'forget', '×');
  b.type = 'button';
  b.title = 'Remove from this list';
  b.setAttribute('aria-label', `Remove ${r.title} from this list`);
  b.addEventListener('click', () => { forgetRoom(r.id); render(); });
  return b;
}

// A small picture of the grid: blocks, empty squares and filled squares.
function thumb(r) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'thumb');
  svg.setAttribute('viewBox', `0 0 ${r.w} ${r.h}`);
  svg.setAttribute('aria-hidden', 'true');
  const rect = (x, y, w, h, cls) => {
    const el = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h })) el.setAttribute(k, v);
    if (cls) el.setAttribute('class', cls);
    svg.append(el);
  };
  rect(0, 0, r.w, r.h, 'bg');
  const grid = typeof r.grid === 'string' && r.grid.length === r.w * r.h ? r.grid : EMPTY.repeat(r.w * r.h);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== BLOCK) rect((i % r.w) + 0.05, Math.floor(i / r.w) + 0.05, 0.9, 0.9, grid[i] === FILLED ? 'f' : null);
  }
  return el('div', 'thumb-box', [svg]);
}

// ---------- formatting ----------

function el(tag, cls, children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (children !== undefined) e.append(...[].concat(children));
  return e;
}

function byline(r) {
  return [r.author, `${r.w}×${r.h}`].filter(Boolean).join(' · ');
}

function names(list) {
  const shown = list.length > 3 ? [...list.slice(0, 2), `${list.length - 2} others`] : list;
  return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(shown);
}

function ago(ms) {
  const s = (ms - Date.now()) / 1000;
  if (s > -60) return 'Just now';
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (-s >= size) return cap(rtf.format(Math.round(s / size), unit));
  }
  return 'Just now';
}

function day(ms) {
  const d = new Date(ms), today = new Date();
  const days = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400_000);
  if (days < 2) return cap(new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-days, 'day'));
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }

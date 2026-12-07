// Home page: play the daily puzzle, open a .puz or .ipuz file to start a
// room, or go back to one of the rooms this browser has played.

import { parseIpuz } from './ipuz.mjs';
import { parsePuz } from './puz.mjs';
import { applyTheme, rooms } from './common.mjs';
import { today } from '../core/daily.mjs';
import { dayLabel, fetchDaily, openDaily, roomHref, savedDaily, stateFor, stateLabel } from './daily.mjs';
import { byline, dailyRow, refreshRooms, roomRow, roomStatus, thumb } from './rows.mjs';

const $ = (id) => document.getElementById(id);

applyTheme();

// ---------- opening a puzzle ----------

// While a puzzle is opening, every way to open one waits.
let opening = false;
function busy(on, btn = $('open')) {
  opening = on;
  $('open').disabled = on;
  for (const b of document.querySelectorAll('button.row-link, #lead-go')) b.toggleAttribute('aria-disabled', on);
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

// label is what says Play: a row's, or the lead's button.
async function play(date, label) {
  if (opening) return;
  $('status').textContent = '';
  busy(true, label);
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
  // The byline gives the date; the label only says when it's today's or yesterday's.
  const day = dayLabel(lead.date, today);
  $('lead-day').hidden = day !== 'Today' && day !== 'Yesterday';
  $('lead-day').textContent = day;
  $('lead-day').dateTime = lead.date;
  $('lead-title').textContent = lead.title;
  $('lead-byline').textContent = byline({ date: lead.date, author: lead.author, w: lead.width, h: lead.height }, today);
  const state = stateFor(lead.date);
  const r = state.room;
  const picture = r?.w && r?.h ? r : lead.blocks && lead.width && lead.height ? { w: lead.width, h: lead.height, grid: lead.blocks } : null;
  $('lead-thumb').replaceChildren(...(picture ? [thumb(picture)] : []));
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

// Draws the list from this browser's records, then again once each room has
// said how it's doing now.
async function refresh() {
  render();
  await refreshRooms();
  render();
}

// Unfinished rooms, latest first, then solved ones.
function render() {
  // A daily puzzle shown above stands for its room, so that room isn't listed again.
  const shown = new Set((daily?.puzzles ?? []).map((p) => stateFor(p.date).room?.id).filter(Boolean));
  const list = rooms().filter((r) => !shown.has(r.id));
  const active = list.filter((r) => !r.solved && !r.gone).sort((a, b) => b.seenAt - a.seenAt);
  const done = list.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at);
  const day = daily?.today ?? today();
  $('mine').replaceChildren(...[...active, ...done].map((r) => roomRow(r, day, render)));
  $('games-shelf').hidden = !active.length && !done.length;
  renderDaily();
  document.body.classList.toggle('has-rooms', active.length + done.length > 0 || !!daily?.puzzles?.length);
}

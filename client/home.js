// Home page: play the daily puzzle, open a .puz or .ipuz file to start a
// room, or go back to one of the rooms this browser has played.

import { parseIpuz } from './ipuz.mjs';
import { parsePuz } from './puz.mjs';
import { applyTheme, rooms } from './common.mjs';
import { today } from '../core/daily.mjs';
import { fetchDaily, openDaily, savedDaily, stateFor } from './daily.mjs';
import { dailyLead, dailyRow, refreshRooms, roomRow } from './rows.mjs';

const $ = (id) => document.getElementById(id);

applyTheme();

// ---------- opening a puzzle ----------

// While a puzzle is opening, every way to open one waits; label, the
// upload button's or a row's, says so.
let opening = false;
function busy(on, label = $('open-label')) {
  opening = on;
  $('open').disabled = on;
  for (const b of document.querySelectorAll('button.row-link')) b.toggleAttribute('aria-disabled', on);
  if (on) {
    label.dataset.label = label.textContent;
    label.textContent = 'Opening…';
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

// ---------- the wordmark ----------

// The wordmark plays like a word on the board: tap a square to move the tile
// there, type over the letters, Backspace and the arrows as on the board.
// Spelled out again it plays the solve's wave; any other nine-letter word
// (words.txt) washes with a player's color, as a word another player finishes
// does; a full word that isn't one shakes, as a wrong answer would; a few
// words do more (eggs.mjs). Both load only once someone taps here. It keeps
// nothing: leave it, or let a word play out, and it's CROSSWORD again.
{
  const mark = document.querySelector('.wordmark');
  const squares = [...mark.querySelectorAll('span')];
  const letters = squares.map((s) => s.querySelector('b'));
  const WORD = letters.map((b) => b.textContent).join('');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // The words that do more; eggs.mjs plays them.
  const EGGS = [
    'CROSSWIND', 'SCRAMBLED', 'BACKWARDS', 'NEWSPAPER',
    'THEMELESS', 'TEAMMATES', 'SPOTLIGHT', 'CLOCKWISE', 'AVALANCHE',
    'COUNTDOWN', 'CONGALINE', 'TICTACTOE', 'WHIRLPOOL', 'SHATTERED',
    'BLUEPRINT', 'HEARTBEAT', 'FIREFLIES', 'WINGDINGS',
  ];
  let at = 0, playing = false, waveTimer = null, eggs = null, words = null, dictionary = null;
  const loadEggs = () => (eggs ??= import('./eggs.mjs'));
  const loadWords = () => (words ??= fetch('/static/words.txt')
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
    .then((text) => {
      dictionary = new Set(text.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.toUpperCase()));
    }));
  squares.forEach((s, i) => s.style.setProperty('--d', i));

  // The keys come through a field laid over the squares, so a tap on a phone
  // brings up its keyboard. Phones that don't say which key was pressed
  // (Android) type into it instead: it holds one space, and whatever is
  // added to it, or taken from it, is read back as keys.
  const keys = document.createElement('input');
  keys.className = 'wordmark-keys';
  Object.assign(keys, { type: 'text', tabIndex: -1, autocomplete: 'off', spellcheck: false, value: ' ' });
  keys.setAttribute('autocapitalize', 'characters');
  keys.setAttribute('autocorrect', 'off');
  keys.setAttribute('aria-hidden', 'true');
  mark.append(keys);

  const word = () => letters.map((b) => b.textContent).join('');
  const select = (i) => {
    at = Math.max(0, Math.min(squares.length - 1, i));
    squares.forEach((s, j) => s.classList.toggle('sel', j === at));
  };
  const restore = () => { letters.forEach((b, i) => { b.textContent = WORD[i]; }); select(0); };
  const replay = (name, ms) => {
    mark.classList.remove('wave', 'miss', 'taken');
    void mark.offsetWidth;
    mark.classList.add(name);
    clearTimeout(waveTimer);
    waveTimer = setTimeout(() => mark.classList.remove(name), ms);
  };
  const wave = () => replay('wave', squares.length * 45 + 600);

  async function play(w) {
    playing = true;
    try {
      await (await loadEggs()).play(w, { mark, letters, calm: calm.matches });
    } catch { /* an egg that fails just ends */ }
    // Back to the wordmark, typed out again, the wave and all.
    for (let i = 0; i < squares.length; i++) {
      select(i);
      letters[i].textContent = WORD[i];
      if (!calm.matches) await new Promise((r) => setTimeout(r, 45));
    }
    select(0);
    wave();
    playing = false;
  }

  // A letter typed (or cleared) at the tile. Filling the last square is
  // answering: the word plays, if it's one; otherwise the wordmark shakes.
  function put(ch) {
    const last = at === squares.length - 1;
    const changed = letters[at].textContent !== ch;
    letters[at].textContent = ch;
    const w = word();
    if (!ch || w.length < squares.length) return;
    if (w === WORD) { if (changed) wave(); return; }
    if (EGGS.includes(w)) { if (changed) play(w); return; }
    if (dictionary?.has(w)) {
      if (!changed) return;
      mark.style.setProperty('--pc', `var(--p${Math.floor(Math.random() * 8)})`);
      replay('taken', squares.length * 45 + 700);
      return;
    }
    if (last) replay('miss', 500);
  }
  function type(ch) { put(ch.toUpperCase()); if (!playing) select(at + 1); }
  function erase() { if (!letters[at].textContent) select(at - 1); put(''); }

  keys.addEventListener('pointerdown', (e) => {
    const i = squares.findIndex((s) => e.clientX < s.getBoundingClientRect().right);
    select(i < 0 ? squares.length - 1 : i);
  });
  keys.addEventListener('focus', () => {
    loadEggs().catch(() => { eggs = null; });
    loadWords().catch(() => { words = null; });
  });
  keys.addEventListener('blur', () => { if (!playing) restore(); });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (playing) { if (k !== 'Tab') e.preventDefault(); return; }
    if (/^[a-z0-9]$/i.test(k)) type(k);
    else if (k === 'Backspace') erase();
    else if (k === 'Delete') put('');
    else if (k === 'ArrowLeft') select(at - 1);
    else if (k === 'ArrowRight') select(at + 1);
    else if (k === 'Escape' || k === 'Enter') keys.blur();
    else return;
    e.preventDefault();
  });
  keys.addEventListener('input', () => {
    const v = keys.value;
    keys.value = ' ';
    if (playing) return;
    if (v.length < 1) erase();
    else for (const ch of v.replace(/[^a-z0-9]/gi, '')) type(ch);
  });
}
$('file').addEventListener('change', () => open($('file').files[0]));

// The whole page takes a dropped file, and only a file: dragging a room's row
// (a link) or some text shows nothing and drops nowhere.
let depth = 0;
const show = (on) => { $('dropzone').hidden = !on; };
const files = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); depth++; show(true); });
addEventListener('dragleave', (e) => { if (!files(e)) return; if (--depth <= 0) { depth = 0; show(false); } });
// Cancelled either way, so the browser never handles a drop itself (Firefox
// would follow a dropped link); 'none' refuses what isn't a file.
addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none'; });
addEventListener('drop', (e) => {
  e.preventDefault();
  if (!files(e)) return;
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

// label is the element that will say Opening….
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
  if (!opening) $('open-label').textContent = lead ? 'Upload a puzzle' : 'Open a puzzle';
  $('tagline').hidden = !!lead;
  if (!lead) return;

  // While one is opening, leave them be: it says so.
  if (!opening) {
    const { today } = daily;
    $('lead').replaceChildren(dailyLead(lead, today, play));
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

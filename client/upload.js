// Home page: read a .puz file in the browser, create a room, go to it.

import { parsePuz } from './puz.mjs';

const $ = (id) => document.getElementById(id);

try {
  const theme = JSON.parse(localStorage.getItem('xw.theme') || '"system"');
  if (theme !== 'system') document.documentElement.dataset.theme = theme;
} catch { /* storage unavailable */ }

const LABEL = $('open').textContent;

function busy(on) {
  $('open').disabled = on;
  $('open').textContent = on ? 'Opening…' : LABEL;
}

async function open(file) {
  if (!file) return;
  $('status').textContent = '';
  busy(true);
  try {
    if (file.size > 1024 * 1024) throw new Error('That file is too large to be a crossword.');
    const puzzle = parsePuz(await file.arrayBuffer());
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

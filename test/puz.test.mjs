import test from 'node:test';
import assert from 'node:assert/strict';
import { checksum, parsePuz } from '../core/read-puz.mjs';
import { validatePuzzle } from '../core/format.mjs';

// Builds a .puz file. rows: strings with '.' for blocks; rebus: { "x,y": "WORD" };
// circles: [[x, y]]; key: lock the solution with this 4-digit key.
function makePuz({ rows, clues, title = 'T', author = 'A', copyright = '', notes = '', rebus = {}, circles = [], key = null, version = '1.3', kind = 1 }) {
  const w = rows[0].length, h = rows.length;
  let sol = rows.join('');
  const realChecksum = checksum(columnMajorLetters(sol, w, h).map((c) => c.charCodeAt(0)));
  if (key) sol = lock(sol, w, h, key);
  const enc = (s) => (version.startsWith('2') ? [...new TextEncoder().encode(s)] : [...s].map((c) => c.charCodeAt(0)));
  const header = new Array(0x34).fill(0);
  [...'ACROSS&DOWN\0'].forEach((c, i) => { header[2 + i] = c.charCodeAt(0); });
  [...`${version}\0`].forEach((c, i) => { header[0x18 + i] = c.charCodeAt(0); });
  header[0x1e] = realChecksum & 0xff; header[0x1f] = realChecksum >> 8;
  header[0x2c] = w; header[0x2d] = h;
  header[0x2e] = clues.length & 0xff; header[0x2f] = clues.length >> 8;
  header[0x30] = kind & 0xff; header[0x31] = kind >> 8;
  if (key) header[0x32] = 4;
  const bytes = [...header, ...[...sol].map((c) => c.charCodeAt(0)), ...[...sol].map((c) => (c === '.' ? 0x2e : 0x2d))];
  for (const s of [title, author, copyright, ...clues, notes]) bytes.push(...enc(s), 0);
  const section = (name, data) => {
    bytes.push(...[...name].map((c) => c.charCodeAt(0)), data.length & 0xff, data.length >> 8, 0, 0, ...data, 0);
  };
  const entries = Object.entries(rebus);
  if (entries.length) {
    const grbs = new Array(w * h).fill(0);
    entries.forEach(([pos, , ], k) => { const [x, y] = pos.split(',').map(Number); grbs[y * w + x] = k + 2; });
    section('GRBS', grbs);
    section('RTBL', [...entries.map(([, word], k) => `${String(k + 1).padStart(2)}:${word};`).join('')].map((c) => c.charCodeAt(0)));
  }
  if (circles.length) {
    const gext = new Array(w * h).fill(0);
    for (const [x, y] of circles) gext[y * w + x] = 0x80;
    section('GEXT', gext);
  }
  return new Uint8Array(bytes);
}

function columnMajorLetters(sol, w, h) {
  const out = [];
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (sol[y * w + x] !== '.') out.push(sol[y * w + x]);
  return out;
}

// Across Lite's scramble (the inverse of what the parser undoes).
function lock(sol, w, h, key) {
  const digits = [...String(key)].map(Number);
  let s = columnMajorLetters(sol, w, h).map((c) => c.charCodeAt(0) - 65);
  for (const k of digits) {
    s = s.map((c, i) => (c + digits[i % 4]) % 26);
    s = [...s.slice(k), ...s.slice(0, k)];
    const mid = Math.floor(s.length / 2);
    const out = [];
    for (let i = 0; i < mid; i++) out.push(s[mid + i], s[i]);
    if (s.length % 2) out.push(s[s.length - 1]);
    s = out;
  }
  const chars = [...sol];
  let k = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (chars[y * w + x] !== '.') chars[y * w + x] = String.fromCharCode(s[k++] + 65);
  return chars.join('');
}

test('parses grid, numbering, clues and metadata', () => {
  const p = parsePuz(makePuz({ rows: ['CAT', 'ODE', 'WEB'], clues: ['Pet', 'Poem', 'Net', 'Bovine', 'Dawn', 'Wager'], title: 'Mini', author: 'Me' }).buffer);
  assert.doesNotThrow(() => validatePuzzle(p));
  assert.equal(p.title, 'Mini');
  assert.equal(p.author, 'Me');
  assert.deepEqual(p.solution, [['C', 'A', 'T'], ['O', 'D', 'E'], ['W', 'E', 'B']]);
  assert.deepEqual(p.words.map((w) => `${w.num}${w.dir[0]} ${w.clue}`), [
    '1a Pet', '1d Poem', '2d Net', '3d Bovine', '4a Dawn', '5a Wager',
  ]);
  assert.deepEqual(p.words[1].cells, [[0, 0], [0, 1], [0, 2]]);
});

test('keeps the notepad', () => {
  const clues = ['Pet', 'Poem', 'Net', 'Bovine', 'Dawn', 'Wager'];
  const p = parsePuz(makePuz({ rows: ['CAT', 'ODE', 'WEB'], clues, notes: 'Some squares\r\nhold a word. ' }).buffer);
  assert.doesNotThrow(() => validatePuzzle(p));
  assert.equal(p.notes, 'Some squares\nhold a word.');
  assert.equal(parsePuz(makePuz({ rows: ['CAT', 'ODE', 'WEB'], clues }).buffer).notes, '');
});

test('blocks, rebus squares and circles', () => {
  const rows = ['AB.', 'CDE', '.FG'];
  const clues = ['a1', 'd1', 'd2', 'd3', 'a4', 'a5'];
  const p = parsePuz(makePuz({ rows, clues, rebus: { '1,1': 'HEART' }, circles: [[2, 1]] }));
  assert.doesNotThrow(() => validatePuzzle(p));
  assert.equal(p.solution[0][2], null);
  assert.equal(p.solution[1][1], 'HEART');
  assert.deepEqual(p.styles, { '2,1': { circle: true } });
  assert.deepEqual(p.words.map((w) => `${w.num}${w.dir[0]}`), ['1a', '1d', '2d', '3a', '4d', '5a']);
});

test('unlocks a scrambled solution', () => {
  const rows = ['PANDORA', 'ERASERS', 'TONSILS'];
  const clues = Array.from({ length: 10 }, (_, i) => `c${i}`);
  const locked = makePuz({ rows, clues, key: 4823 });
  assert.notEqual(new TextDecoder().decode(locked.subarray(0x34, 0x34 + 21)), rows.join(''), 'actually scrambled');
  const p = parsePuz(locked);
  assert.deepEqual(p.solution.map((r) => r.join('')), rows);
});

test('reads UTF-8 text in version 2 files', () => {
  const p = parsePuz(makePuz({ rows: ['AB', 'CD'], clues: ['é1', '→', 'ü', 'ñ'], title: 'Café ⚔', version: '2.0' }));
  assert.equal(p.title, 'Café ⚔');
  assert.equal(p.words[0].clue, 'é1');
});

test('rejects files it cannot read', () => {
  assert.throws(() => parsePuz(new TextEncoder().encode('hello')), /isn’t a \.puz or \.ipuz file/);
  const ok = makePuz({ rows: ['AB', 'CD'], clues: ['1', '2', '3', '4'] });
  assert.throws(() => parsePuz(ok.subarray(0, 0x34 + 3)), /cut short/);
  assert.throws(() => parsePuz(makePuz({ rows: ['AB', 'CD'], clues: ['1', '2', '3'] })), /clues don’t match/);
  assert.throws(() => parsePuz(makePuz({ rows: ['AB', 'CD'], clues: ['1', '2', '3', '4'], kind: 0x0401 })), /Diagramless/);
});

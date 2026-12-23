import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateSync } from 'node:zlib';
import { publicPuzzle } from '../core/format.mjs';
import { acrostic } from './acrostics.mjs';
import { gridImage, HEIGHT, WIDTH } from '../worker/grid-image.mjs';

// Reads a PNG as gridImage writes it: (x, y) -> '#rrggbb'.
function read(bytes) {
  const buf = Buffer.from(bytes);
  assert.equal(buf.subarray(0, 8).toString('latin1'), '\x89PNG\r\n\x1a\n');
  const chunks = {};
  for (let at = 8; at < buf.length;) {
    const n = buf.readUInt32BE(at);
    assert.equal(buf.readUInt32BE(at + 8 + n), crc32(buf.subarray(at + 4, at + 8 + n)));
    chunks[buf.toString('latin1', at + 4, at + 8)] = buf.subarray(at + 8, at + 8 + n);
    at += n + 12;
  }
  assert.deepEqual(Object.keys(chunks), ['IHDR', 'PLTE', 'IDAT', 'IEND']);
  assert.deepEqual([chunks.IHDR.readUInt32BE(0), chunks.IHDR.readUInt32BE(4)], [WIDTH, HEIGHT]);
  const rows = inflateSync(chunks.IDAT);
  assert.equal(rows.length, (WIDTH + 1) * HEIGHT);
  const px = [];
  for (let y = 0; y < HEIGHT; y++) {
    const row = rows.subarray(y * (WIDTH + 1) + 1, (y + 1) * (WIDTH + 1));
    px.push(rows[y * (WIDTH + 1)] === 2 ? row.map((v, x) => v + px[y - 1][x]) : row);
  }
  return (x, y) => `#${chunks.PLTE.toString('hex', px[y][x] * 3, px[y][x] * 3 + 3)}`;
}

const puzzle = (rows, styles = {}) => ({
  w: rows[0].length, h: rows.length, styles,
  blocks: rows.map((row) => [...row].map((ch) => ch !== '.')),
  words: [
    { dir: 'down', cells: [[0, 0], [0, 1]] },
    { dir: 'across', cells: [[0, 0], [1, 0]] },
  ],
});
const BG = '#f5f9fb', INK = '#0e1214', CELL = '#ffffff', LINE = '#737c7f', WORD = '#efdcfe', SEL = '#fcd863';

test('the picture is the grid, with 1-Across as the cursor has it', async () => {
  // Three squares of 182 pixels across the middle 546.
  const at = read(await gridImage(puzzle(['..#', '...', ' ..'], { '0,2': { void: true }, '1,1': { wallRight: true } })));
  const square = (x, y) => at(328 + x * 182 + 90, 43 + y * 182 + 90);
  assert.deepEqual([0, 1, 2].map((y) => [0, 1, 2].map((x) => square(x, y))), [
    [SEL, WORD, INK],
    [CELL, CELL, CELL],
    [BG, CELL, CELL],
  ]);
  // The yellow is a tile set into the word, its corners round.
  assert.equal(at(328 + 5, 43 + 90), WORD);
  assert.equal(at(328 + 15, 43 + 15), WORD);
  assert.equal(at(328 + 15, 43 + 90), SEL);
  const edge = (x, y) => at(328 + x * 182 - 1, 43 + y * 182 + 90);
  assert.equal(edge(1, 1), LINE);
  assert.equal(edge(2, 1), INK, 'a bar');
  assert.equal(edge(0, 1), INK, 'the frame');
  assert.equal(at(5, 5), BG);
});

test('an acrostic’s picture has clue A’s answer, wherever its squares are', async () => {
  // Seven by four, so squares of 78 pixels.
  const at = read(await gridImage(publicPuzzle(acrostic())));
  const square = ([x, y]) => at(327 + x * 78 + 38, 159 + y * 78 + 38);
  assert.deepEqual([[6, 1], [0, 2], [1, 2]].map(square), [SEL, WORD, WORD]);
  assert.deepEqual([[0, 0], [2, 0], [3, 0]].map(square), [CELL, CELL, CELL], 'the quotation’s first words');
});

test('a grid of any shape keeps to the middle of the picture', async () => {
  for (const [w, h] of [[1, 1], [50, 50], [50, 1], [1, 50], [21, 15]]) {
    const at = read(await gridImage(puzzle(Array(h).fill('.'.repeat(w)))));
    // Nothing outside the square an app might crop to.
    for (let y = 0; y < HEIGHT; y++) for (const x of [0, 285, 914, WIDTH - 1]) assert.equal(at(x, y), BG, `${w}×${h}`);
    for (let x = 0; x < WIDTH; x++) for (const y of [0, HEIGHT - 1]) assert.equal(at(x, y), BG, `${w}×${h}`);
  }
});

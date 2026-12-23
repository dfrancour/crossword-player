// The picture in a room's link preview: its puzzle's grid, empty, as a PNG
// (link previews don't take SVG). 1-Across is in the word color, with the
// selected square's yellow tile set into its first square, where a new
// player's cursor starts. In an acrostic it's clue A's answer, whose squares
// are all over the grid.
// It comes from the puzzle alone, never the solve, so it's the same for as
// long as the room is there. The grid keeps to the middle of the picture, as
// some apps crop previews to a square.

import { clueWords } from '../core/acrostic.mjs';

/** @import { PublicPuzzle } from '../core/format.mjs' */

export const WIDTH = 1200;
export const HEIGHT = 630;
const AREA = 546; // the grid's longer side fits this
const FRAME = 5;
const BAR = 6;

// Light mode's colors in client/style.css: --bg, --frame and --block, --cell,
// --grid-line, --word, --sel.
const PALETTE = [0xf5f9fb, 0x0e1214, 0xffffff, 0x737c7f, 0xefdcfe, 0xfcd863];
const [BG, INK, CELL, LINE, WORD, SEL] = PALETTE.keys();
// Then the steps from WORD to SEL, for the tile's round corners.
const STEPS = 8;
const EDGE = PALETTE.length;
for (let i = 0; i <= STEPS; i++) {
  const mix = (/** @type {number} */ shift) => {
    const from = (PALETTE[WORD] >> shift) & 255, to = (PALETTE[SEL] >> shift) & 255;
    return Math.round(from + (to - from) * i / STEPS) << shift;
  };
  PALETTE.push(mix(16) | mix(8) | mix(0));
}

/** @param {Pick<PublicPuzzle, 'w' | 'h' | 'blocks' | 'styles' | 'words'>} puzzle */
export function gridImage({ w, h, blocks, styles, words }) {
  // One byte a pixel, an index into PALETTE.
  const px = new Uint8Array(WIDTH * HEIGHT).fill(BG);
  /** @type {(x: number, y: number, width: number, height: number, color: number) => void} */
  const rect = (x, y, width, height, color) => {
    for (let row = y; row < y + height; row++) px.fill(color, row * WIDTH + x, row * WIDTH + x + width);
  };

  const line = Math.max(w, h) > 25 ? 1 : 2;
  const pitch = Math.floor(AREA / Math.max(w, h)); // a square and the line after it
  const size = pitch - line;
  const left = Math.floor((WIDTH - w * pitch + line) / 2);
  const top = Math.floor((HEIGHT - h * pitch + line) / 2);
  /** @type {(x: number, y: number) => boolean} */
  const open = (x, y) => blocks[y]?.[x] === false;
  /** @type {(visit: (x: number, y: number, px: number, py: number) => void) => void} */
  const each = (visit) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) visit(x, y, left + x * pitch, top + y * pitch);
  };

  // Ink under every square that's part of the grid, and the frame's width
  // around it: what the open squares don't cover is the blocks and the frame.
  each((x, y, sx, sy) => {
    if (!styles[`${x},${y}`]?.void) rect(sx - FRAME, sy - FRAME, size + 2 * FRAME, size + 2 * FRAME, INK);
  });
  const clued = clueWords(words);
  const first = clued.find((word) => word.dir === 'across') ?? clued[0];
  const word = new Set(first?.cells.map(([x, y]) => `${x},${y}`));
  each((x, y, sx, sy) => {
    if (!open(x, y)) return;
    rect(sx, sy, size, size, word.has(`${x},${y}`) ? WORD : CELL);
    if (open(x + 1, y)) rect(sx + size, sy, line, size, LINE);
    if (open(x, y + 1)) rect(sx, sy + size, open(x + 1, y) ? pitch : size, line, LINE);
  });
  // The tile, in by and as round as client/style.css has it (.cell.sel .v).
  if (first) {
    const [x, y] = first.cells[0];
    const inset = Math.round(size * 0.07), side = size - 2 * inset, radius = size * 0.16;
    for (let ty = 0; ty < side; ty++) {
      for (let tx = 0; tx < side; tx++) {
        // How far the pixel's middle is past the start of a corner's curve.
        const dx = Math.max(radius - tx - 0.5, tx + 0.5 - side + radius, 0);
        const dy = Math.max(radius - ty - 0.5, ty + 0.5 - side + radius, 0);
        const cover = Math.min(Math.max(radius - Math.hypot(dx, dy) + 0.5, 0), 1);
        px[(top + y * pitch + inset + ty) * WIDTH + left + x * pitch + inset + tx] = EDGE + Math.round(cover * STEPS);
      }
    }
  }
  each((x, y, sx, sy) => {
    const st = styles[`${x},${y}`];
    const off = size - Math.floor((BAR - line) / 2);
    if (st?.wallRight) rect(sx + off, sy, BAR, size, INK);
    if (st?.wallBottom) rect(sx, sy + off, size, BAR, INK);
  });
  return png(px);
}

// ---------- PNG ----------

/** @param {Uint8Array} px */
async function png(px) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, WIDTH);
  view.setUint32(4, HEIGHT);
  header.set([8, 3], 8); // 8 bits a pixel, from a palette

  // Each row of pixels after a byte for its filter. 2 is the difference from
  // the row above, and most rows are the same as theirs: all zeros.
  const rows = new Uint8Array((WIDTH + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const from = y * WIDTH, at = y * (WIDTH + 1);
    let x = y ? 0 : WIDTH;
    while (x < WIDTH && px[from + x] === px[from + x - WIDTH]) x++;
    if (y && x === WIDTH) rows[at] = 2;
    else rows.set(px.subarray(from, from + WIDTH), at + 1);
  }
  const data = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    chunk('PLTE', Uint8Array.from(PALETTE.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]))),
    chunk('IDAT', data),
    chunk('IEND', new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/**
 * @param {string} type
 * @param {Uint8Array} data
 */
function chunk(type, data) {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

/** @param {Uint8Array} bytes */
function crc32(bytes) {
  let crc = -1;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

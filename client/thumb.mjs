import { BLOCK, EMPTY, FILLED } from '../core/grid.mjs';

/** @import { RoomRecord } from './common.mjs' */

const SVG = 'http://www.w3.org/2000/svg';

// A small picture of a grid ({ w, h, grid } as a room's summary gives it):
// blocks, empty squares and filled squares, or, solved where this browser
// saw it, each square in the color of whoever solved it (own, from
// common.mjs). Sized by its longer side to the box it's in.
/** @param {Pick<RoomRecord, 'w' | 'h' | 'grid' | 'solved' | 'own'>} r */
export function thumb(r) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `thumb ${r.w >= r.h ? 'wide' : 'tall'}`);
  svg.setAttribute('viewBox', `0 0 ${r.w} ${r.h}`);
  svg.setAttribute('aria-hidden', 'true');
  // Squares meet without a seam between them.
  svg.setAttribute('shape-rendering', 'crispEdges');
  /** @type {(x: number, y: number, w: number, h: number, cls?: string) => void} */
  const rect = (x, y, w, h, cls) => {
    const e = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h })) e.setAttribute(k, String(v));
    if (cls) e.setAttribute('class', cls);
    svg.append(e);
  };
  rect(0, 0, r.w, r.h);
  const size = r.w * r.h;
  const grid = typeof r.grid === 'string' && r.grid.length === size ? r.grid : EMPTY.repeat(size);
  const own = r.solved && typeof r.own === 'string' && r.own.length === size ? r.own : null;
  const look = (/** @type {number} */ i) => (grid[i] === BLOCK ? 'b' : own ? (/[0-7]/.test(own[i]) ? `p${own[i]}` : '') : grid[i] === FILLED ? 'f' : '');
  // One rect for each run of squares alike.
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w;) {
      const cls = look(y * r.w + x), from = x;
      while (x < r.w && look(y * r.w + x) === cls) x++;
      if (cls) rect(from, y, x - from, 1, cls);
    }
  }
  const box = document.createElement('div');
  box.className = 'thumb-box';
  box.append(svg);
  return box;
}

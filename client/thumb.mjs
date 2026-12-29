import { BLOCK, EMPTY, FILLED } from '../core/grid.mjs';

/** @import { RoomRecord } from './common.mjs' */

const SVG = 'http://www.w3.org/2000/svg';
const GAP = 0.09; // of a square: what's between the rows of a solved acrostic, as on the board

// A small picture of a grid ({ w, h, grid } as a room's summary gives it):
// blocks, empty squares and filled squares, or, solved where this browser
// saw it, only its solvers' colors (own, from common.mjs). Sized by its longer
// side to the box it's in, px of the page or so.
/** @param {Pick<RoomRecord, 'w' | 'h' | 'grid' | 'solved' | 'own' | 'kind'>} r */
export function thumb({ w, h, grid, solved, own, kind }, px = 80) {
  const size = w * h, at = typeof grid === 'string' && grid.length === size ? grid : EMPTY.repeat(size);
  const by = solved && typeof own === 'string' && own.length === size ? own : null;
  // That gap is never under a pixel of the screen, and where that would be over a
  // quarter of a square there's none.
  const pixel = Math.max(w, h) / px / (window.devicePixelRatio || 1);
  const gap = by && kind === 'acrostic' && pixel <= 0.25 ? Math.max(GAP, pixel) : 0;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `thumb ${by ? 'solved ' : ''}${w >= h ? 'wide' : 'tall'}`);
  svg.setAttribute('viewBox', `0 ${gap / 2} ${w} ${h - gap}`);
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
  if (!by) rect(0, 0, w, h);
  const look = (/** @type {number} */ i) => {
    if (at[i] === BLOCK) return by ? '' : 'b';
    if (by) return /[0-7]/.test(by[i]) ? `p${by[i]}` : 'none';
    return at[i] === FILLED ? 'f' : '';
  };
  // One rect for each run of squares alike.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w;) {
      const cls = look(y * w + x), from = x;
      while (x < w && look(y * w + x) === cls) x++;
      if (cls) rect(from, y + gap / 2, x - from, 1 - gap, cls);
    }
  }
  const box = document.createElement('div');
  box.className = 'thumb-box';
  box.append(svg);
  return box;
}

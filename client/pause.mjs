// Pausing turns the board's squares face down, in a wave from the square of
// whoever paused, and the backs spell it out: PAUSED, and a yellow square
// that resumes. Resuming turns them up again. The letters under the backs
// are hidden outright too (style.css).

import { el } from './daily.mjs';

const SPREAD = 480, TURN = 360; // ms: the wave across the board, and one square's turn
const PLAY = '▶';

// Where the message goes: the first of these that fits on whole squares in
// view, as near the middle as it can be.
const MESSAGES = [['PAUSED' + PLAY], ['PAUSED', PLAY], ['PAU', 'SED', PLAY], [PLAY]];

// w, h: the grid's size. free(x, y): whether a square there can show part of
// the message. mid: the middle of what's in view, in squares.
// Returns "x,y" -> its character.
export function spell(w, h, free, mid = { x: (w - 1) / 2, y: (h - 1) / 2 }) {
  for (const lines of MESSAGES) {
    const wide = Math.max(...lines.map((l) => [...l].length));
    let best = null;
    for (let y = 0; y + lines.length <= h; y++) for (let x = 0; x + wide <= w; x++) {
      const spots = lines.flatMap((l, j) => [...l].map((ch, i) => ({ ch, x: x + i + Math.floor((wide - [...l].length) / 2), y: y + j })));
      if (!spots.every((s) => free(s.x, s.y))) continue;
      const off = Math.hypot(x + (wide - 1) / 2 - mid.x, y + (lines.length - 1) / 2 - mid.y);
      if (!best || off < best.off) best = { off, spots };
    }
    if (best) return new Map(best.spots.map((s) => [`${s.x},${s.y}`, s.ch]));
  }
  return new Map();
}

export function createPause({ board, scroller, onResume }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let backs = null, timer = 0;

  const clear = () => {
    clearTimeout(timer);
    backs?.remove();
    backs = null;
    board.classList.remove('turning-down', 'turning-up');
  };

  // Each square's place in the wave from a square, 0 to 1.
  const stagger = (cells, from) => {
    let far = 1;
    const at = cells.flatMap((row, y) => row.map((c, x) => {
      const d = Math.hypot(x - from.x, y - from.y);
      far = Math.max(far, d);
      return { c, x, y, d };
    }));
    for (const s of at) s.c.style.setProperty('--d', (s.d / far).toFixed(3));
    return at.map((s) => ({ ...s, d: s.d / far }));
  };

  return {
    // cells: the board's rows of square elements. from: where the wave
    // starts. still: no wave, for a page that opens on a paused room.
    down(cells, from, still) {
      clear();
      const view = scroller.getBoundingClientRect();
      const seen = (x, y) => {
        const c = cells[y]?.[x];
        if (!c || c.classList.contains('void')) return false;
        const r = c.getBoundingClientRect();
        return r.left >= view.left - 1 && r.right <= view.right + 1 && r.top >= view.top - 1 && r.bottom <= view.bottom + 1;
      };
      const b = board.getBoundingClientRect(), sq = b.width / cells[0].length;
      const mid = {
        x: ((Math.max(view.left, b.left) + Math.min(view.right, b.right)) / 2 - b.left) / sq - 0.5,
        y: ((Math.max(view.top, b.top) + Math.min(view.bottom, b.bottom)) / 2 - b.top) / sq - 0.5,
      };
      const words = spell(cells[0].length, cells.length, seen, mid);
      backs = el('div', 'backs');
      for (const s of stagger(cells, from)) {
        const ch = words.get(`${s.x},${s.y}`);
        const back = el('div', s.c.classList.contains('void') ? 'gap' : ch === PLAY ? 'down go' : ch ? 'down said' : 'down');
        back.style.setProperty('--d', s.d.toFixed(3));
        if (ch === PLAY) {
          const go = el('button');
          go.type = 'button';
          go.id = 'resume';
          go.title = 'Resume';
          go.setAttribute('aria-label', 'Resume');
          go.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-play"/></svg>';
          go.addEventListener('click', onResume);
          back.append(go);
        } else if (ch) {
          back.setAttribute('aria-hidden', 'true');
          back.textContent = ch;
        }
        backs.append(back);
      }
      board.append(backs);
      if (still || calm.matches) return;
      board.classList.add('turning-down');
      timer = setTimeout(() => board.classList.remove('turning-down'), SPREAD + TURN);
    },

    up(cells, from) {
      if (!backs) return;
      if (calm.matches) return clear();
      clearTimeout(timer);
      stagger(cells, from).forEach((s, i) => backs.children[i]?.style.setProperty('--d', s.d.toFixed(3)));
      board.classList.remove('turning-down');
      board.classList.add('turning-up');
      // They can't be pressed on their way out.
      backs.inert = true;
      timer = setTimeout(clear, SPREAD + TURN);
    },
  };
}

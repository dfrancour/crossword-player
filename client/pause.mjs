// Pausing turns the board's squares face down, in a wave from the square of
// whoever paused, and the backs spell it out: PAUSED, and a yellow square
// that resumes. Resuming turns them up again. The squares under the backs
// are hidden outright too (style.css).
//
// Pressing a square while it's paused sends a ripple out from it, on everyone's
// board: squares turn over, to a back that looks the same, under a wash of the
// presser's color.

import { el } from './daily.mjs';
import { glow } from './glow.mjs';

const SPREAD = 480, TURN = 360; // ms: the wave across the board, and one square's turn
const PLAY = '▶';
const REACH = 9.5; // squares a ripple runs, fading as it goes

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

// onPress(x, y): a square pressed while it's all face down, but not the one
// that resumes.
export function createPause({ board, scroller, onResume, onPress }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let backs = null, timer = 0;
  let wide = 0;              // squares to a row
  let settled = false;       // all face down, and not on their way up
  const flips = new Map();   // back -> its flip, while it's turning

  const clear = () => {
    clearTimeout(timer);
    for (const a of flips.values()) a.cancel();
    flips.clear();
    backs?.remove();
    backs = null;
    settled = false;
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
      wide = cells[0].length;
      backs = el('div', 'backs');
      backs.addEventListener('click', (e) => {
        const back = e.target.closest('.down:not(.go)');
        const n = back ? [...backs.children].indexOf(back) : -1;
        if (n >= 0 && settled) onPress(n % wide, Math.floor(n / wide));
      });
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
          back.append(el('b', '', ch));
        }
        backs.append(back);
      }
      board.append(backs);
      if (still || calm.matches) {
        settled = true;
        return;
      }
      board.classList.add('turning-down');
      timer = setTimeout(() => { board.classList.remove('turning-down'); settled = true; }, SPREAD + TURN);
    },

    up(cells, from) {
      if (!backs) return;
      if (calm.matches) return clear();
      clearTimeout(timer);
      settled = false;
      // A ripple still running gives way to the turn.
      for (const a of flips.values()) a.cancel();
      flips.clear();
      stagger(cells, from).forEach((s, i) => backs.children[i]?.style.setProperty('--d', s.d.toFixed(3)));
      board.classList.remove('turning-down');
      board.classList.add('turning-up');
      // They can't be pressed on their way out.
      backs.inert = true;
      timer = setTimeout(clear, SPREAD + TURN);
    },

    // A ripple from a square, in a player's color. Each square turns away and
    // comes round as it was; one already turning only takes the color, so two
    // ripples mix where they cross. Without motion, just the square pressed.
    ripple(x, y, color) {
      if (!backs || !settled) return;
      [...backs.children].forEach((back, n) => {
        const d = Math.hypot((n % wide) - x, Math.floor(n / wide) - y);
        if (d > (calm.matches ? 0 : REACH) || !back.matches('.down:not(.go)')) return;
        const delay = d * 52;
        glow(back, color, { delay, peak: 0.7 * (1 - d / (REACH + 1)), ms: 560 });
        if (calm.matches || flips.has(back)) return;
        const edge = (deg) => `perspective(500px) rotateY(${deg}deg)`;
        const flip = back.animate([
          { transform: edge(0), easing: 'ease-in' },
          { transform: edge(90), offset: 0.45 },
          { transform: edge(-90), offset: 0.4501, easing: 'ease-out' },
          { transform: edge(0) },
        ], { duration: 480, delay });
        flips.set(back, flip);
        flip.onfinish = () => flips.delete(back);
      });
    },
  };
}

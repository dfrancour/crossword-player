// Pausing turns the board's squares face down, in a wave from the square of
// whoever paused, and the backs spell it out: PAUSED, and a yellow square
// that resumes. Resuming turns them up again. The squares under the backs
// are hidden outright too (style.css).
//
// Every square tips the way the wave is going, about an axis across its path,
// so the wave reads as rings. What shows between them is a deeper lavender.
//
// Pressing a square while it's paused sends a ripple out from it, on everyone's
// board: the backs rock as it passes, under a wash of the presser's color.

import { el } from './daily.mjs';
import { glow } from './glow.mjs';

const STEP = 34, LONG = 680; // ms: the wave, from a square to the next, and the longest it takes across
const TURN = 370;            // ms: one square's turn: 170 away, 200 in (style.css)
const PLAY = '▶';
const REACH = 10;            // squares a ripple runs, fading as it goes
const SHADE = 'oklch(20% 0.06 310)'; // a square tipped out of the light, as --pause-shade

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
  const rocking = new Set(); // the animations of a ripple

  // A ripple still running gives way to the turn.
  const steady = () => {
    for (const a of rocking) a.cancel();
    rocking.clear();
  };

  const clear = () => {
    clearTimeout(timer);
    steady();
    backs?.remove();
    backs = null;
    settled = false;
    board.classList.remove('turning-down', 'turning-up');
  };

  // Sets squares, and the backs over them, to turn in a wave from a square:
  // when each goes (--at), and the axis it tips about (--ax, --ay). Returns
  // how long it all takes.
  const wave = (cells, from) => {
    const spots = cells.flatMap((row, y) => row.map((c, x) => ({ c, x: x - from.x, y: y - from.y })));
    const far = Math.max(1, ...spots.map((s) => Math.hypot(s.x, s.y)));
    const step = Math.min(STEP, LONG / far);
    spots.forEach(({ c, x, y }, i) => {
      const d = Math.hypot(x, y);
      for (const s of [c, backs.children[i]]) {
        s.style.setProperty('--at', `${Math.round(d * step)}ms`);
        s.style.setProperty('--ax', d ? (-y / d).toFixed(3) : 1);
        s.style.setProperty('--ay', d ? (x / d).toFixed(3) : 0);
      }
    });
    return far * step + TURN;
  };

  return {
    // cells: the board's rows of square elements. from: where the wave
    // starts. atOnce: no wave, for a page that opens on a paused room.
    down(cells, from, atOnce) {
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
      cells.forEach((row, y) => row.forEach((c, x) => {
        const ch = words.get(`${x},${y}`);
        const back = el('div', c.classList.contains('void') ? 'gap' : ch === PLAY ? 'down go' : ch ? 'down said' : 'down');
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
      }));
      board.append(backs);
      if (atOnce || calm.matches) {
        settled = true;
        return;
      }
      const ms = wave(cells, from);
      board.classList.add('turning-down');
      timer = setTimeout(() => { board.classList.remove('turning-down'); settled = true; }, ms);
    },

    up(cells, from) {
      if (!backs) return;
      if (calm.matches) return clear();
      clearTimeout(timer);
      settled = false;
      steady();
      const ms = wave(cells, from);
      board.classList.remove('turning-down');
      board.classList.add('turning-up');
      // They can't be pressed on their way out.
      backs.inert = true;
      timer = setTimeout(clear, ms);
    },

    // A ripple from a square, in a player's color. Each square tips the way
    // it's going, darkening, and rocks back; never as far as its edge, so the
    // message stays up. Two ripples add where they cross. Without motion, just
    // the square pressed.
    ripple(x, y, color) {
      if (!backs || !settled) return;
      [...backs.children].forEach((back, n) => {
        const dx = (n % wide) - x, dy = Math.floor(n / wide) - y, d = Math.hypot(dx, dy);
        if (d > (calm.matches ? 0 : REACH) || !back.matches('.down:not(.go)')) return;
        const delay = d * 58, f = 1 - d / REACH;
        glow(back, color, { delay, peak: 0.62 * f, ms: 620 });
        if (calm.matches || !f) return;
        glow(back, SHADE, { delay, peak: 0.42 * f, ms: 400 });
        const tip = (deg) => `perspective(340px) rotate3d(${d ? -dy / d : 1}, ${d ? dx / d : 0}, 0, ${deg * f}deg)`;
        const a = back.animate([
          { transform: tip(0) },
          { transform: tip(52), offset: 0.35 },
          { transform: tip(-15), offset: 0.72 },
          { transform: tip(0) },
        ], { duration: 620, delay, easing: 'ease-in-out', composite: 'add' });
        rocking.add(a);
        a.onfinish = () => rocking.delete(a);
      });
    },
  };
}

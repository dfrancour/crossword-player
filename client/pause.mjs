// @ts-nocheck: not typed yet (tsconfig.client.json)
// Pausing turns the board's squares face down, in a wave from the square of
// whoever paused, and the backs spell it out: PAUSED, and a yellow square
// that resumes. Resuming turns them up again. The squares under the backs
// are hidden outright too (style.css). The turning is drawn by fx-paint.mjs.
//
// Every square tips the way the wave is going, about an axis across its path,
// so the wave reads as rings. What shows between them is a deeper lavender.
//
// Pressing a square while it's paused sends a ripple out from it, on everyone's
// board: the backs rock as it passes, under a wash of the presser's color.

import { el } from './daily.mjs';

const STEP = 34, LONG = 680; // ms: the wave, from a square to the next, and the longest it takes across
const TURN = 370;            // ms: one square's turn: 170 away, 200 in (fx-paint.mjs)
const PLAY = '▶';
const REACH = 10;            // squares a ripple runs, fading as it goes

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
// that resumes. fx: what draws it (fx.mjs).
export function createPause({ board, scroller, fx, onResume, onPress }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0, go = null;
  let wide = 0, high = 0, gaps = null, said = null; // the grid, and the message's letters by square
  let settled = false;       // all face down, and not on their way up

  // One square's turn and the wave's pace, from a square, on this grid.
  const wave = (from) => {
    const far = Math.max(1, Math.hypot(Math.max(from.x, wide - 1 - from.x), Math.max(from.y, high - 1 - from.y)));
    const step = Math.min(STEP, LONG / far);
    return { x: from.x, y: from.y, step, ms: far * step + TURN };
  };

  const clear = () => {
    clearTimeout(timer);
    go?.remove();
    go = null;
    said = null;
    settled = false;
    board.classList.remove('turning-down', 'turning-up', 'covered');
    fx.clear();
  };

  board.addEventListener('click', (e) => {
    if (!said || !settled || e.target.closest('#resume')) return;
    const r = board.getBoundingClientRect(), sq = (r.width - 4) / wide;
    const x = Math.floor((e.clientX - r.left - 2) / sq), y = Math.floor((e.clientY - r.top - 2) / sq);
    if (x >= 0 && y >= 0 && x < wide && y < high && !gaps[y][x] && said[y * wide + x] !== PLAY) onPress(x, y);
  });

  return {
    // gaps: rows of whether each square is a gap in the grid's shape. from:
    // where the wave starts. atOnce: no wave, for a page that opens on a
    // paused room. Returns the wave, if there's one, for what turns with it.
    down(shape, from, atOnce) {
      clearTimeout(timer);
      go?.remove();
      gaps = shape;
      wide = gaps[0].length;
      high = gaps.length;
      settled = false;
      const view = scroller.getBoundingClientRect(), b = board.getBoundingClientRect(), sq = (b.width - 4) / wide;
      const seen = (x, y) => !gaps[y]?.[x] && x < wide && y < high
        && b.left + 2 + x * sq >= view.left - 1 && b.left + 2 + (x + 1) * sq <= view.right + 1
        && b.top + 2 + y * sq >= view.top - 1 && b.top + 2 + (y + 1) * sq <= view.bottom + 1;
      const mid = {
        x: ((Math.max(view.left, b.left) + Math.min(view.right, b.right)) / 2 - b.left) / sq - 0.5,
        y: ((Math.max(view.top, b.top) + Math.min(view.bottom, b.bottom)) / 2 - b.top) / sq - 0.5,
      };
      said = {};
      let at = null;
      for (const [key, ch] of spell(wide, high, seen, mid)) {
        const [x, y] = key.split(',').map(Number);
        said[y * wide + x] = ch;
        if (ch === PLAY) at = { x, y };
      }
      const still = atOnce || calm.matches, w = wave(from);
      fx.play(still ? { k: 'paused', said } : { k: 'down', then: 'paused', said, ...w });
      board.classList.remove('turning-up');
      board.classList.add('covered');
      board.classList.toggle('turning-down', !still);
      go = el('div', 'down go');
      go.style.setProperty('--x', at?.x ?? 0);
      go.style.setProperty('--y', at?.y ?? 0);
      go.innerHTML = '<button type="button" id="resume" title="Resume" aria-label="Resume"></button>';
      go.firstChild.addEventListener('click', onResume);
      board.append(go);
      if (still) settled = true;
      else timer = setTimeout(() => { board.classList.remove('turning-down'); settled = true; }, w.ms);
      return still ? null : w;
    },

    up(from) {
      if (!said) return null;
      if (calm.matches) return clear(), null;
      clearTimeout(timer);
      settled = false;
      const w = wave(from);
      fx.play({ k: 'up', said, ...w });
      board.classList.remove('turning-down');
      board.classList.add('turning-up');
      // It can't be pressed on its way out.
      go?.remove();
      go = null;
      timer = setTimeout(clear, w.ms + 60);
      return w;
    },

    // A ripple from a square, in a player's color. Each square tips the way
    // it's going, darkening, and rocks back; never as far as its edge, so the
    // message stays up. Two ripples add where they cross. Without motion, just
    // the square pressed.
    ripple(x, y, color) {
      if (said && settled) fx.ripple(x, y, color, calm.matches ? 1 : REACH, calm.matches);
    },
  };
}

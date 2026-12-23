// A flash of color over a square: in from nothing and out again, over the
// square's background and under its letter (style.css, .glow). It's the color's
// tint, and all of it: a little of the color itself over a square is mud. Each
// is a layer of its own, so two that cross mix, and the square under them never
// changes.

import { paint } from './common.mjs';

/** @type {Map<Animation, HTMLElement>} */
const live = new Map();

/**
 * @param {HTMLElement} el
 * @param {string | null | undefined} color  a player's, or gray for nobody's
 * @param {{ delay?: number, peak?: number, ms?: number, rise?: number, hold?: number, ring?: boolean }} [how]  rise, hold: how far in it's all there, and starts to go. ring: a line in the color itself, over its own tint
 */
export function glow(el, color, { delay = 0, peak = 1, ms = 700, rise = 0.25, hold = 0.55, ring = false } = {}) {
  const s = document.createElement('s');
  s.className = ring ? 'glow ring' : color ? 'glow' : 'glow gray';
  s.setAttribute('aria-hidden', 'true');
  paint(s, color ?? 'var(--muted)');
  // A square of the board's goes in a layer over them all: in the square itself,
  // each one coming and going would lay the whole page out again.
  const layer = el.matches('.cell') && el.closest('.board')?.querySelector(':scope > .glows');
  if (layer) {
    s.style.setProperty('--x', el.dataset.x ?? '');
    s.style.setProperty('--y', el.dataset.y ?? '');
  }
  (layer || el).append(s);
  const a = s.animate([{ opacity: 0, easing: 'ease-out' }, { opacity: peak, offset: rise }, { opacity: peak, offset: hold, easing: 'ease-in-out' }, { opacity: 0 }], { duration: ms, delay });
  live.set(a, el);
  a.onfinish = a.oncancel = () => { live.delete(a); s.remove(); };
}

// Takes them all off at once, as the board is about to show something else, or
// those over one square.
/** @param {HTMLElement} [from] */
export function clearGlows(from) {
  for (const [a, el] of [...live]) if (!from || el === from) a.cancel();
}

// A flash of color over a square: in from nothing and out again, over the
// square's background and under its letter (style.css, .glow). Each is a layer
// of its own, so two that cross mix, and the square under them never changes.

import { paint } from './common.mjs';

/** @type {Set<Animation>} */
const live = new Set();

/**
 * @param {HTMLElement} el
 * @param {string | null | undefined} color  a player's, or gray for nobody's
 * @param {{ delay?: number, from?: number, peak?: number, ms?: number }} [how]  from: how strong it starts
 */
export function glow(el, color, { delay = 0, from = 0, peak = 0.5, ms = 640 } = {}) {
  const s = document.createElement('s');
  s.className = 'glow';
  s.setAttribute('aria-hidden', 'true');
  paint(s, color ?? 'var(--muted)');
  // A square of the board's goes in a layer over them all: in the square itself,
  // each one coming and going would lay the whole page out again.
  const layer = el.matches('.cell') && el.parentElement?.querySelector(':scope > .glows');
  if (layer) {
    s.style.setProperty('--x', el.dataset.x ?? '');
    s.style.setProperty('--y', el.dataset.y ?? '');
  }
  (layer || el).append(s);
  const a = s.animate([{ opacity: from }, { opacity: peak, offset: 0.3 }, { opacity: 0 }], { duration: ms, delay, easing: 'ease-out' });
  live.add(a);
  a.onfinish = a.oncancel = () => { live.delete(a); s.remove(); };
}

// Takes them all off at once: the board is about to show something else.
export function clearGlows() {
  for (const a of [...live]) a.cancel();
}

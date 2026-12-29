// The wordmark folded into three by three, for the words that are played on it.

import { done, spring } from './motion.mjs';

// In squares, not pixels: a phone may be turned meanwhile.
export const inSquares = (/** @type {number} */ n) => `calc(${n} * var(--sq))`;

// With its first row's place, and its columns from this one on. The keys' field
// lies over the first row, and past it, so while it's folded a press goes to the
// squares.
/** @param {import('./stage.mjs').Scene} scene @param {number} from */
export function folding({ stage, mark, squares, calm }, from) {
  const keys = /** @type {HTMLInputElement} */ (mark.querySelector('.wordmark-keys'));
  const folded = (/** @type {number} */ k) => `translate(${inSquares(from + (k % 3) - k)}, ${inSquares(Math.floor(k / 3))})`;
  const frame = document.createElement('div'); // under them, so that a press between two is on it
  Object.assign(frame.style, {
    position: 'absolute', zIndex: '0', left: inSquares(from), top: '0', width: inSquares(3), height: inSquares(3),
  });
  const ease = { duration: calm ? 0 : 700, easing: spring(), fill: /** @type {const} */ ('forwards') };
  /** @type {Animation[]} */
  const anims = [];
  /** @param {HTMLElement} el @param {Keyframe[]} frames @param {KeyframeAnimationOptions} opts */
  const move = (el, frames, opts) => { const a = el.animate(frames, opts); anims.push(a); return a; };

  // As it was, whether or not it's been unfolded.
  const says = keys.getAttribute('aria-label') ?? '';
  stage.undo(() => {
    anims.forEach((a) => a.cancel());
    keys.setAttribute('aria-label', says);
  });
  stage.dress(mark, { zIndex: '20', overflow: 'visible' });
  stage.add(frame, mark);
  stage.dress(keys, { pointerEvents: 'none' });
  stage.dress(/** @type {HTMLElement} */ (mark.parentElement?.querySelector('.mark-clue')), { visibility: 'hidden' });
  stage.dress(squares, { cursor: 'pointer', touchAction: 'manipulation' });
  return {
    keys, frame,
    /** @param {boolean} on */
    async fold(on) {
      if (calm) await move(mark, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished;
      const moves = squares.map((sq, k) => {
        const row = Math.floor(k / 3), order = on ? [1, 0, 2][row] : [1, 2, 0][row];
        const [a, b] = on ? ['none', folded(k)] : [folded(k), 'none'];
        return move(sq, [{ transform: a }, { transform: b }], { ...ease, delay: calm ? 0 : order * 110, fill: 'both' });
      });
      await done(moves);
      if (calm) await move(mark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }).finished;
    },
  };
}

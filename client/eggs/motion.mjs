// The numbers and curves the words move by.

export const rand = (/** @type {number} */ a, /** @type {number} */ b) => a + Math.random() * (b - a);
/** @template T @param {T[]} list */
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
const ABC = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export const anyLetter = () => pick(ABC);

export const clamp = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
export const smooth = (/** @type {number} */ v) => { const x = clamp(v); return x * x * (3 - 2 * x); };
export const mix = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ v) => a + (b - a) * v;

// When these animations are over, or have been called off.
export const done = (/** @type {Animation[]} */ anims) => Promise.all(anims.map((a) => a.finished.catch(() => {})));

// The board's spring, where the browser can run it.
export function spring() {
  const s = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim();
  return s && CSS.supports('animation-timing-function', s) ? s : 'cubic-bezier(0.2, 0.8, 0.2, 1.2)';
}

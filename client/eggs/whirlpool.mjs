// WHIRLPOOL: the page goes down the drain. Its pieces swirl into the
// middle of the screen, faster as they near it, and swirl back out.

import { done } from './motion.mjs';
import { loosen, pieces } from './page.mjs';

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, calm }) {
  const els = pieces();
  if (calm) {
    await done(els.map((el) => el.animate([{ opacity: 1 }, { opacity: 0, offset: 0.35 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: 2200 })));
    return;
  }
  const cx = innerWidth / 2, cy = innerHeight / 2;
  const turns = 1.5, steps = 28; // round once and a half going down, and again coming up
  /** @param {number} x0 @param {number} y0 @param {number} d @param {number} a0 @param {number} p @param {number} wind */
  const at = (x0, y0, d, a0, p, wind) => {
    const rad = d * (1 - p) ** 1.3, ang = a0 + wind * 2 * Math.PI;
    return {
      transform: `translate(${rad * Math.cos(ang) - x0}px, ${rad * Math.sin(ang) - y0}px) rotate(${wind * 360}deg) scale(${1 - 0.95 * p})`,
      opacity: p > 0.85 ? (1 - p) / 0.15 : 1,
    };
  };
  const anims = els.map((el) => {
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2 - cx, y0 = r.top + r.height / 2 - cy;
    const d = Math.hypot(x0, y0), a0 = Math.atan2(y0, x0);
    const frames = [];
    for (let k = 0; k <= steps; k++) { // down, gathering speed
      const u = k / steps, p = u * u;
      frames.push({ ...at(x0, y0, d, a0, p, turns * p ** 1.5), offset: 0.45 * u });
    }
    for (let k = 0; k <= steps; k++) { // up, the same way round, slowing
      const u = k / steps, p = (1 - u) ** 2;
      frames.push({ ...at(x0, y0, d, a0, p, turns * (2 - p ** 1.5)), offset: 0.55 + 0.45 * u });
    }
    return el.animate(frames, { duration: 3400, delay: Math.min(400, d * 0.5) });
  });
  // The lists the rows leave fade out too, and back, and the sections' lines.
  for (const list of document.querySelectorAll('.rows, .home > .shelf')) {
    const look = getComputedStyle(list);
    const shown = { backgroundColor: look.backgroundColor, borderColor: look.borderTopColor, boxShadow: look.boxShadow };
    const gone = { backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: 'none' };
    anims.push(list.animate([{ ...shown }, { ...gone, offset: 0.2 }, { ...gone, offset: 0.8 }, { ...shown }], { duration: 3400 }));
  }
  loosen(stage, els);
  stage.clip();
  await done(anims);
}

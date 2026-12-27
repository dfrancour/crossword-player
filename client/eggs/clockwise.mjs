// CLOCKWISE: the wordmark ticks round once like a second hand, a twelfth
// of a turn at a time.

import { done, spring } from './motion.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, letters, calm }) {
  if (calm) {
    await done(letters.map((b, i) => b.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 500, delay: i * 120 })));
    return;
  }
  const tick = spring(), ticks = 12, move = 0.45; // of each tick, the hand moving
  /** @type {Keyframe[]} */
  const frames = [];
  for (let k = 0; k < ticks; k++) {
    frames.push({ rotate: `${k * 30}deg`, offset: k / ticks, easing: tick });
    frames.push({ rotate: `${(k + 1) * 30}deg`, offset: (k + move) / ticks });
  }
  frames.push({ rotate: '360deg', offset: 1 });
  stage.dress(mark, { zIndex: '20' });
  stage.clip('overflowX');
  await mark.animate(frames, { duration: ticks * 190 }).finished;
}

// HEARTBEAT: the page beats, lub-dub, a few times, and the wordmark
// flushes with each beat.

import { done } from './motion.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, page, calm }) {
  const word = getComputedStyle(squares[0]).backgroundColor;
  const probe = document.createElement('i');
  probe.style.color = 'color-mix(in oklch, var(--wrong) 45%, var(--word))';
  mark.append(probe);
  const flush = getComputedStyle(probe).color;
  probe.remove();
  const beat = [[0, 0], [0.08, 1], [0.2, 0.15], [0.3, 0.7], [0.45, 0], [1, 0]]; // offset, strength
  const timing = { duration: 860, iterations: 4 };
  const anims = squares.map((sq) => sq.animate(beat.map(([offset, v]) => ({ offset, backgroundColor: `color-mix(in oklch, ${flush} ${v * 100}%, ${word})` })), timing));
  if (!calm) {
    stage.dress(page, { transformOrigin: `50% ${innerHeight / 2 - page.getBoundingClientRect().top}px` }); // the screen's middle
    anims.push(page.animate(beat.map(([offset, v]) => ({ offset, scale: 1 + v * 0.035 })), timing));
  }
  stage.clip();
  await done(anims);
}

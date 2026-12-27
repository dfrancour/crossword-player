// COUNTDOWN: the squares count down from 9, one a beat, as if typed; at 1
// the wordmark rumbles and lifts off the top of the screen in a cloud of
// smoke, and drops back in, empty, for PALAVERED to be typed into.

import { done, rand, spring } from './motion.mjs';
import { selector } from './page.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, letters, calm }) {
  const { wait } = stage;
  const select = selector(squares);
  for (let i = 0; i < letters.length; i++) {
    select(i);
    letters[i].textContent = String(letters.length - i);
    if (!calm) letters[i].animate([{ scale: 1.6, opacity: 0.3 }, { scale: 1, opacity: 1 }], { duration: 300, easing: spring() });
    await wait(i === letters.length - 1 ? 500 : 300);
  }
  const blank = () => { letters.forEach((b) => { b.textContent = ''; }); select(0); };
  if (calm) {
    await mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' }).finished;
    blank();
    await wait(400);
    await mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 }).finished;
    return;
  }
  const r = mark.getBoundingClientRect();
  const s = squares[0].offsetWidth;
  const up = `0 ${-(r.bottom + s)}px`;
  const ink = getComputedStyle(document.body).color;
  /** @type {Animation[]} */
  const smoke = [];
  const puff = (/** @type {number} */ spread) => {
    const d = s * rand(0.7, 1.3);
    const p = document.createElement('div');
    Object.assign(p.style, {
      position: 'fixed', left: `${rand(r.left + s, r.right - s) - d / 2}px`, top: `${r.bottom - d * 0.6}px`,
      width: `${d}px`, height: `${d}px`, borderRadius: '50%', pointerEvents: 'none', zIndex: '19',
      background: `color-mix(in srgb, ${ink} 16%, transparent)`,
    });
    stage.add(p);
    const a = p.animate([
      { transform: 'scale(0.3)', opacity: 0.9 },
      { transform: `translate(${rand(-1, 1) * spread * s}px, ${rand(0.2, 0.9) * s}px) scale(${rand(1.4, 2.2)})`, opacity: 0 },
    ], { duration: rand(900, 1400), easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
    a.finished.finally(() => p.remove()).catch(() => {});
    smoke.push(a);
  };
  /** @param {number} n @param {number} every @param {number} spread */
  const billow = async (n, every, spread) => {
    for (let k = 0; k < n && !stage.signal.aborted; k++) { puff(spread); await wait(every).catch(() => {}); }
  };
  stage.dress(mark, { zIndex: '20' });
  // Ignition.
  const rumble = [];
  for (let k = 0; k < 12; k++) rumble.push({ translate: `${rand(-1.5, 1.5)}px ${rand(-1, 1)}px` });
  rumble.push({ translate: '0 0' });
  billow(8, 70, 0.8);
  await mark.animate(rumble, { duration: 600 }).finished;
  // Liftoff, leaving the smoke behind.
  billow(14, 45, 2.2);
  const flight = mark.animate([{ translate: '0 0' }, { translate: up }], { duration: 1000, easing: 'cubic-bezier(0.6, 0, 0.9, 0.4)', fill: 'forwards' });
  await flight.finished;
  blank();
  await wait(600);
  // Back down, with a bump on landing.
  const land = mark.animate([
    { translate: up, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },
    { translate: '0 0', scale: '1 1', offset: 0.62, easing: 'ease-out' },
    { translate: `0 ${-s * 0.3}px`, scale: '1 1', offset: 0.78, easing: 'ease-in' },
    { translate: '0 0', scale: '1.02 0.96', offset: 0.9 },
    { translate: '0 0', scale: '1 1' },
  ], { duration: 1000 });
  flight.cancel();
  await land.finished;
  await done(smoke);
}

// SPOTLIGHT: the lights go down, and a pool of light follows the pointer
// (or a finger) around the page for a few seconds.

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark }) {
  const tile = (mark.querySelector('span.sel') ?? mark).getBoundingClientRect();
  let x = tile.left + tile.width / 2, y = tile.top + tile.height / 2;
  const r = Math.min(140, innerWidth * 0.28);
  const dark = document.createElement('div');
  Object.assign(dark.style, { position: 'fixed', inset: '0', zIndex: '60', pointerEvents: 'none' });
  const light = () => {
    dark.style.background = `radial-gradient(circle at ${x}px ${y}px, transparent ${r * 0.6}px, oklch(8% 0.01 250 / 0.92) ${r}px)`;
  };
  light();
  stage.add(dark);
  stage.follow((px, py) => { x = px; y = py; light(); });
  await dark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' }).finished;
  await stage.wait(4500);
  await dark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800, easing: 'ease-in', fill: 'forwards' }).finished;
}

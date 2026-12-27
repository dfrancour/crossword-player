// BACKWARDS: the page turns over like a card, shows its back for a moment,
// and comes round again.

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, page, calm }) {
  stage.dress(page, { transformOrigin: `50% ${innerHeight / 2 - page.getBoundingClientRect().top}px` }); // the screen's middle
  stage.clip('overflowX');
  const turn = 'cubic-bezier(0.6, 0, 0.25, 1)';
  const anim = calm
    ? page.animate([{ transform: 'scaleX(-1)' }, { transform: 'scaleX(-1)' }], { duration: 2200 })
    : page.animate([
      { transform: 'perspective(1400px) rotateY(0deg)', easing: turn },
      { transform: 'perspective(1400px) rotateY(180deg)', offset: 0.22 },
      { transform: 'perspective(1400px) rotateY(180deg)', offset: 0.75, easing: turn },
      { transform: 'perspective(1400px) rotateY(360deg)' },
    ], { duration: 3400 });
  await anim.finished;
}

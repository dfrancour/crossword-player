// BLUEPRINT: the page drawn up as a blueprint, white lines on blue grid
// paper ruled in the wordmark's squares, which the page's parts are on.

import { settled, ruling } from './page.mjs';
import { restyled } from './look.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, squares, calm }) {
  await settled();
  await restyled(stage, 'blueprint', calm, () => {
    const { cell, X, Y } = ruling(squares);
    const { style } = document.documentElement;
    const set = Object.entries({ '--square': cell, '--paper-x': X, '--paper-y': Y });
    for (const [name, v] of set) style.setProperty(name, `${v}px`);
    return () => { for (const [name] of set) style.removeProperty(name); };
  });
}

// The page in another style, for the words that are one: a stylesheet named for
// the word, all of it under [data-egg="<name>"].

import { stylesheet } from './page.mjs';

// Printed over the screen, and a few seconds later the page as it was printed
// back over it. `fit` lays out what the style alone can't, and returns what
// undoes that.
/** @param {import('./stage.mjs').Stage} stage @param {string} name @param {boolean} calm @param {() => () => void} [fit] */
export async function restyled(stage, name, calm, fit) {
  await Promise.all([stylesheet('look'), stylesheet(name)]);
  const html = document.documentElement;
  /** @type {(() => void) | undefined} */
  let unfit;
  const on = () => {
    if (stage.signal.aborted) return; // the page was left before the press came down
    html.dataset.egg = name;
    unfit = fit?.();
  };
  const off = () => {
    delete html.dataset.egg;
    unfit?.();
    unfit = undefined;
  };
  /** @type {ViewTransition | undefined} */
  let printing;
  /** @param {() => void} change */
  const print = async (change) => {
    if (calm || !document.startViewTransition) return change();
    html.classList.add('printing');
    printing = document.startViewTransition(change);
    await printing.finished;
    html.classList.remove('printing');
  };
  stage.undo(() => {
    printing?.skipTransition();
    html.classList.remove('printing');
    off();
  });
  await print(on);
  await stage.wait(3000);
  await print(off);
}

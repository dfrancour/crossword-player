// SCRAMBLED: the page's words shuffle, then sort themselves out, left to
// right; the wordmark's land on its own.

import { anyLetter } from './motion.mjs';
import { visible } from './page.mjs';

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, letters, word, calm }) {
  if (calm) {
    await stage.wait(500);
    letters.forEach((b, i) => { b.textContent = word[i]; });
    return;
  }
  // Text on its own in its element only, and put back only if nothing else
  // has changed it meanwhile (a button that says Opening…, a row redrawn).
  const texts = visible('#open-label, .shelf h2, .row-title, .shelf-more span')
    .filter((el) => el.childNodes.length === 1 && el.firstChild instanceof Text)
    .map((el) => { const node = /** @type {Text} */ (el.firstChild); return { node, text: node.data, shown: node.data }; });
  stage.undo(() => { for (const x of texts) if (x.node.data === x.shown) x.node.data = x.text; });
  const start = performance.now(), span = 1100;
  for (let t = 0; ; t = performance.now() - start) {
    letters.forEach((b, i) => { b.textContent = t > 250 + i * 95 ? word[i] : anyLetter(); });
    for (const x of texts) {
      if (x.node.data !== x.shown) continue; // someone else's now
      const sorted = Math.floor((t / span) * x.text.length);
      x.shown = [...x.text].map((ch, i) => {
        if (i < sorted || !/\p{L}/u.test(ch)) return ch;
        const r = anyLetter();
        return ch === ch.toLowerCase() ? r.toLowerCase() : r;
      }).join('');
      x.node.data = x.shown;
    }
    if (t >= span + 50) return;
    await stage.wait(55);
  }
}

// WINGDINGS: the page's text turns, left to right, into the symbols the
// Wingdings font draws for its letters, holds, and turns back. Drawn with
// the symbols Unicode has for them, since the font itself isn't on every
// device; the few that fonts rarely have stand in for something close.

const T = '︎'; // as a symbol, not an emoji, where the device can

const DINGS = Object.fromEntries([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((ch, i) => [ch, [
    '✌', '👌', '👍', '👎', '☜', '☞', '☝', '☟', '✋', '☺', '😐', '☹', '💣',
    '☠', '⚐', '⚑', '✈', '☼', '💧', '❄', '✝', '✞', '✟', '✠', '✡', '☪',
  ][i]]),
  ...[...'abcdefghijklmnopqrstuvwxyz'].map((ch, i) => [ch, [
    '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '☙', '❧', '●', '❍',
    '■', '□', '◻', '❑', '❒', '⬧', '⧫', '◆', '❖', '⬥', '⌧', '⍓', '⌘',
  ][i]]),
  ...[...'0123456789'].map((ch, i) => [ch, ['📁', '📂', '📄', '📃', '📑', '🗄', '⌛', '⌨', '🖱', '🖲'][i]]),
].map(([ch, ding]) => [ch, ding.length === 1 ? ding + T : ding]));

// The text with its characters from..to (by count) as symbols.
const ding = (/** @type {string} */ text, from = 0, to = Infinity) => [...text].map((ch, i) => (i >= from && i < to ? DINGS[ch] ?? ch : ch)).join('');

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, letters, page, calm }) {
  // Every bit of text on screen but the wordmark's.
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (/** @type {Text} */ (n).data.trim() && !n.parentElement?.closest('.wordmark, script, style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  /** @type {{ node: Text, text: string, shown: string }[]} */
  const texts = [];
  while (walk.nextNode()) {
    const node = /** @type {Text} */ (walk.currentNode), r = /** @type {Element} */ (node.parentElement).getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) texts.push({ node, text: node.data, shown: node.data });
  }
  const WORD = letters.map((b) => b.textContent);
  // Put down what's shown, unless someone else has changed it meanwhile.
  const show = (/** @type {(text: string) => string} */ of) => {
    for (const x of texts) {
      if (x.node.data !== x.shown) continue;
      x.shown = x.node.data = of(x.text);
    }
  };
  stage.undo(() => show((text) => text));
  // Left to right, into symbols or back out of them.
  const sweep = async (/** @type {boolean} */ into) => {
    const span = 700, start = performance.now();
    for (let t = 0; t <= span; t = performance.now() - start) {
      const at = (/** @type {number} */ n) => Math.floor((t / span) * n);
      const k = at(letters.length);
      letters.forEach((b, i) => { b.textContent = (into ? i < k : i >= k) ? ding(WORD[i]) : WORD[i]; });
      show((text) => { const k = at([...text].length); return into ? ding(text, 0, k) : ding(text, k); });
      await stage.wait(40);
    }
  };
  if (calm) {
    letters.forEach((b, i) => { b.textContent = ding(WORD[i]); });
    show((text) => ding(text));
    await stage.wait(2600);
  } else {
    await sweep(true);
    letters.forEach((b, i) => { b.textContent = ding(WORD[i]); });
    show((text) => ding(text));
    await stage.wait(1800);
    await sweep(false);
  }
}

// The page as a word finds it: what's on it, where, and in what colors.

import { done } from './motion.mjs';

/**
 * As the screen has it, 0 to 255.
 * @typedef {[red: number, green: number, blue: number]} RGB
 */

// Colors as numbers, to run one into another: a style's, or a token's by name.
export function colors() {
  const swatch = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }));
  const css = getComputedStyle(document.documentElement);
  return (/** @type {string} */ c) => {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = c.startsWith('--') ? css.getPropertyValue(c).trim() : c;
    swatch.fillRect(0, 0, 1, 1);
    return /** @type {RGB} */ ([...swatch.getImageData(0, 0, 1, 1).data].slice(0, 3));
  };
}

const onScreen = (/** @type {DOMRect} */ r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight;

// Only what's on screen, so nothing moves out of sight.
/** @param {string} selector @returns {HTMLElement[]} */
export const visible = (selector) => [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(selector))].filter((el) => onScreen(el.getBoundingClientRect()));

// The page's pieces on screen, for moving one by one.
export const pieces = () => visible('.hero > *, .lead, .shelf h2, .rows > li, .shelf-more, .upload, .foot').filter((el) => !el.hidden && el.offsetHeight);

// The puzzle rows among these, out of their lists, each a card of its own; the
// empty lists stay behind.
/** @param {import('./stage.mjs').Stage} stage @param {HTMLElement[]} els */
export function loosen(stage, els) {
  stage.dress([.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.rows'))], { overflow: 'visible' });
  stage.dress(els.filter((el) => el.matches('.rows > li')), { background: 'var(--surface)', borderRadius: '10px', boxShadow: 'var(--shadow)' });
}

// Each letter of the page's text on screen, but the wordmark's: what it is, how
// it's set, whose it is, where, and which one of its text.
/** @param {(letter: { ch: string, look: CSSStyleDeclaration, el: Element, r: DOMRect, node: Text, i: number }) => void} each */
export function eachLetter(each) {
  const walk = document.createTreeWalker(/** @type {Element} */ (document.querySelector('.home')), NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = /** @type {Text | null} */ (walk.nextNode()); node; node = /** @type {Text | null} */ (walk.nextNode())) {
    const el = node.parentElement;
    if (!el || !node.data.trim() || el.closest('.wordmark, script, style, [hidden]')) continue;
    const look = getComputedStyle(el);
    for (let i = 0; i < node.data.length; i++) {
      if (!node.data[i].trim()) continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = range.getBoundingClientRect();
      if (onScreen(r)) each({ ch: node.data[i], look, el, r, node, i });
    }
  }
}

// The wordmark's squares, which the page is laid out on (pages.css), for the
// words that draw them: a square and its line, and the first one's corner on
// the page.
/** @param {HTMLElement[]} squares */
export function ruling(squares) {
  const [a, b] = squares.map((s) => s.getBoundingClientRect());
  return { cell: b.left - a.left, X: a.left - 1, Y: a.top + scrollY - 1 };
}

// The tile moved to square i, as when it's typed in (wordmark.mjs), or taken away.
/** @param {HTMLElement[]} squares */
export const selector = (squares) => (/** @type {number} */ i) => squares.forEach((s, j) => s.classList.toggle('sel', j === i));

// The sections in place: they rise into it as the page opens.
export const settled = () => done([...document.querySelectorAll('.home > .shelf')].flatMap((el) => el.getAnimations()));

// A stylesheet of a word's own, from beside it. It stays once it's here, and says
// nothing about the page as it usually is.
/** @type {Map<string, Promise<void>>} */
const sheets = new Map();
/** @param {string} name @returns {Promise<void>} */
export function stylesheet(name) {
  let sheet = sheets.get(name);
  if (!sheet) {
    sheet = new Promise((resolve, reject) => {
      const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `/static/eggs/${name}.css` });
      link.onload = () => resolve();
      link.onerror = () => { sheets.delete(name); link.remove(); reject(new Error(`no ${name}.css`)); };
      document.head.append(link);
    });
    sheets.set(name, sheet);
  }
  return sheet;
}

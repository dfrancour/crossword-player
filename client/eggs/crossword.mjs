// @ts-nocheck: from before these were typed (docs/wordmark.md)
// CROSSWORD: what the wordmark said before the site had its name. It folds into
// three by three, a puzzle to solve, with its clues beside it on the page's
// squares (crossword.css); the rest of the page moves down to make room. It's played
// as the board is (nav.mjs). Solved, it unfolds into its own answer: across, row
// by row, it's the wordmark. Until then it's there to come back to, however long
// that takes, and Escape or a press elsewhere on the page leaves it.

import * as nav from '../nav.mjs';
import { done } from './motion.mjs';
import { selector, settled, stylesheet } from './page.mjs';
import { folding, inSquares } from './fold.mjs';

const MINI = [
  ['1', 'across', [0, 1, 2], 'Mate, in America'],
  ['4', 'across', [3, 4, 5], 'Hail for Caesar'],
  ['5', 'across', [6, 7, 8], 'Like hearts and diamonds'],
  ['1', 'down', [0, 3, 6], 'What a birdie beats'],
  ['2', 'down', [1, 4, 7], 'Park in N.Y.C., for one'],
  ['3', 'down', [2, 5, 8], 'Was up by three, say'],
];

/** @type {import('./stage.mjs').Play} */
export async function play(scene) {
  const { stage, mark, squares, letters, word, calm } = scene, { wait, signal } = stage;
  const tile = selector(squares);
  const hero = mark.parentElement;
  const words = MINI.map(([num, dir, at], i) => ({ i, num, dir, cells: at.map((k) => [k % 3, Math.floor(k / 3)]) }));
  const B = nav.makeBoard({ w: 3, h: 3, blocks: [0, 1, 2].map(() => [false, false, false]), words });
  const cells = [0, 1, 2].map(() => [0, 1, 2].map(() => ({ v: '' })));

  const list = document.createElement('ul');
  list.className = 'mini-clues';
  const rows = MINI.map(([num, dir, , clue]) => {
    const li = document.createElement('li'), b = document.createElement('b'), text = document.createElement('span');
    b.textContent = `${num}${dir === 'across' ? 'A' : 'D'}`;
    text.textContent = clue;
    li.append(b, text);
    return li;
  });
  list.append(...rows);
  // The first square has its number already.
  const nums = [[1, '2'], [2, '3'], [3, '4'], [6, '5']].map(([k, n]) => [k, Object.assign(document.createElement('i'), { textContent: n })]);

  // What's under the wordmark goes down this many squares, or back up.
  function room(squares) {
    const below = [...hero.parentElement.children].filter((el) => el !== hero);
    const tops = below.map((el) => el.getBoundingClientRect().top);
    hero.style.paddingBottom = squares ? inSquares(squares) : '';
    if (calm) return;
    below.forEach((el, i) => {
      const from = tops[i] - el.getBoundingClientRect().top;
      if (from) el.animate([{ translate: `0 ${from}px` }, { translate: '0 0' }], { duration: 600, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
    });
  }

  let cur = { x: 0, y: 0, dir: 'across' }, jumped = null, open = false, over = () => {};
  const { keys, fold } = folding(scene, 0);
  const at = (k) => [k % 3, Math.floor(k / 3)];
  const all = () => cells.flat().map((c) => c.v).join('');

  function draw() {
    const now = nav.wordOf(B, cur), other = nav.wordOf(B, { ...cur, dir: B.turn[cur.dir] });
    tile(cur.y * 3 + cur.x);
    squares.forEach((sq, k) => {
      const [x, y] = at(k);
      letters[k].textContent = cells[y][x].v;
      sq.style.backgroundColor = now.cells.some(([u, v]) => u === x && v === y) ? '' : 'color-mix(in srgb, var(--fill) 60%, black)';
    });
    rows.forEach((li, i) => {
      li.classList.toggle('active', i === now.i);
      li.classList.toggle('cross', i === other.i);
      li.classList.toggle('done', words[i].cells.every(([x, y]) => cells[y][x].v));
    });
    // As the board's is (clues.mjs).
    const [num, dir, , clue] = MINI[now.i], k = now.cells.findIndex(([x, y]) => x === cur.x && y === cur.y);
    keys.setAttribute('aria-label', `${num} ${dir === 'across' ? 'Across' : 'Down'}: ${clue}. Square ${k + 1} of 3, ${cells[cur.y][cur.x].v || 'empty'}.`);
  }
  function move(to) {
    if (to) { cur = to; jumped = null; }
    draw();
  }
  // What a key did: its letters, then its move.
  function apply({ edits, cur: next }) {
    for (const [x, y, v] of edits) cells[y][x].v = v;
    move(next);
    if (!edits.length || all().length < 9) return;
    if (all() === word) over(true);
    else {
      mark.classList.remove('miss');
      void mark.offsetWidth;
      mark.classList.add('miss');
      setTimeout(() => mark.classList.remove('miss'), 500);
    }
  }
  function letter(ch) {
    const was = cur;
    apply(nav.enter(B, cells, cur, ch.toUpperCase()));
    if (nav.wordOf(B, cur) !== nav.wordOf(B, was)) jumped = was;
  }
  const back = () => apply(nav.backspace(B, cells, cur, jumped));
  const turn = () => move(nav.toggleDir(B, cur));

  const ended = new Promise((r) => { over = r; });
  ended.then(() => { open = false; });
  stage.undo(() => over(false));
  hero.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // the keys stay where they are
  hero.addEventListener('click', (e) => {
    if (!open) return;
    keys.focus({ preventScroll: true }); // and a phone's come back
    const k = squares.indexOf(e.target.closest('.wordmark span')), i = rows.indexOf(e.target.closest('li'));
    if (i >= 0) move(nav.enterWord(B, cells, i));
    else if (k === cur.y * 3 + cur.x) turn();
    else if (k >= 0) move(nav.place(B, ...at(k), cur.dir));
  }, { signal });
  // Not when it goes down: that may be the start of a scroll.
  addEventListener('pointerup', (e) => { if (!hero.contains(e.target)) over(false); }, { signal });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'Tab') e.preventDefault();
    if (k === 'Escape') over(false);
    else if (!open) return;
    else if (/^[a-z]$/i.test(k)) letter(k);
    else if (k === 'Backspace') back();
    else if (k === 'Delete') apply(nav.clearSquare(cells, cur));
    else if (k === ' ') turn();
    else if (k === 'Tab' || k === 'Enter') move(nav.nextWord(B, cells, cur, e.shiftKey ? -1 : 1));
    else if (k === 'ArrowLeft') move(nav.arrow(B, cur, -1, 0));
    else if (k === 'ArrowRight') move(nav.arrow(B, cur, 1, 0));
    else if (k === 'ArrowUp') move(nav.arrow(B, cur, 0, -1));
    else if (k === 'ArrowDown') move(nav.arrow(B, cur, 0, 1));
  }, { signal });
  // As wordmark.mjs reads Android's, and before it does, as it empties the field.
  mark.addEventListener('input', () => {
    if (!open) return;
    const typed = keys.value.replace(/[^a-z]/gi, '');
    if (!keys.value) back();
    else if (typed) for (const ch of typed) { if (open) letter(ch); }
    else if (keys.value.length > 1) turn();
  }, { signal, capture: true });

  const shown = (on, ms) => Promise.all([list, ...nums.map(([, n]) => n)].map((el) => (
    el.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: ms, fill: on ? 'none' : 'forwards' }).finished)));
  let left = false;
  ended.then((solved) => { left = !solved; });
  stage.undo(() => {
    hero.style.paddingBottom = '';
    squares.forEach((sq) => { sq.style.backgroundColor = ''; });
    mark.classList.remove('miss', 'wave');
  });
  await Promise.all([stylesheet('crossword'), settled()]);
  list.style.visibility = 'hidden';
  stage.add(list, hero);
  room(Math.max(2, Math.ceil(list.offsetHeight / squares[0].offsetWidth - 0.2) - 1));
  await fold(true);
  if (!left) await wait(700);
  if (!left) {
    if (!calm) await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 })));
    for (const [k, n] of nums) squares[k].prepend(n);
    stage.undo(() => { for (const [, n] of nums) n.remove(); });
    list.style.visibility = '';
    open = true;
    draw();
    shown(true, 300).catch(() => {});
    await ended;
  }
  tile(-1);
  squares.forEach((sq) => { sq.style.backgroundColor = ''; });
  if (left) letters.forEach((b) => { b.textContent = ''; });
  else {
    // Solved: the wave, as wordmark.mjs has it.
    rows.forEach((li) => li.classList.remove('active', 'cross'));
    mark.classList.add('wave');
    await wait(1100);
    mark.classList.remove('wave');
  }
  if (list.style.visibility !== 'hidden') await shown(false, 200);
  room(0);
  await fold(false);
}

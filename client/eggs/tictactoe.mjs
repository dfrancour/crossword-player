// TICTACTOE: the wordmark folds into three by three, TIC over TAC over TOE,
// for a game against the page: a tap plays an X, or the arrows and Enter, and
// an O comes back in a player's color. Three in a row light up in the winner's.
// A move made then starts another game; without one, or on Escape or a press
// anywhere else, it clears and unfolds.

import { done, pick, spring } from './motion.mjs';
import { selector } from './page.mjs';
import { folding } from './fold.mjs';

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** @param {string[]} board */
const line = (board) => LINES.find((l) => board[l[0]] && l.every((k) => board[k] === board[l[0]]));

// A fair player, not a perfect one: always takes a win, usually blocks one.
/** @param {string[]} board @param {string} me @param {string} them */
function turn(board, me, them) {
  const free = board.flatMap((v, k) => (v ? [] : [k]));
  const finishing = (/** @type {string} */ who) => free.find((k) => {
    board[k] = who;
    const won = line(board);
    board[k] = '';
    return won;
  });
  const win = finishing(me);
  if (win !== undefined) return win;
  const block = finishing(them);
  if (block !== undefined && Math.random() < 0.7) return block;
  if (!board[4] && Math.random() < 0.5) return 4;
  return pick(free);
}

/** @type {import('./stage.mjs').Play} */
export async function play(scene) {
  const { stage, mark, squares, letters, calm } = scene, { wait, signal } = stage;
  const tile = selector(squares);
  const { keys, frame, fold } = folding(scene, 3);
  const word = getComputedStyle(mark).getPropertyValue('--word');

  // The player's moves. One made while it isn't their turn waits for it.
  let at = 4, open = false, left = false, answer = () => {};
  /** @type {number | null} */
  let asked = null;
  // What a screen reader says: what has just happened, then the square they're
  // on, and what's there.
  const place = (/** @type {number} */ k) => `row ${Math.floor(k / 3) + 1}, column ${k % 3 + 1}`;
  const name = (news = 'Tic-tac-toe') => keys.setAttribute('aria-label', `${news}. You’re on ${place(at)}, ${board[at] || 'empty'}.`);
  const select = (/** @type {number} */ k) => { at = k; tile(k); name(); };
  const say = (/** @type {number} */ k) => { if (open) { asked = k; answer(); } };
  const leave = () => { left = true; answer(); };
  stage.undo(leave);
  // The next one's square; null once they've left, or after ms without one.
  /** @param {number} [ms] @returns {Promise<number | null>} */
  async function next(ms) {
    if (asked === null && !left) {
      await new Promise((r) => { answer = () => r(null); if (ms) setTimeout(r, ms); });
    }
    const k = left ? null : asked;
    asked = null;
    return k;
  }
  mark.addEventListener('click', (e) => {
    const k = squares.findIndex((sq) => sq.contains(/** @type {Node} */ (e.target)));
    if (k >= 0) say(k);
  }, { signal });
  mark.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // the keys stay where they are
  addEventListener('pointerdown', (e) => { if (e.target !== frame && !squares.some((sq) => sq.contains(/** @type {Node} */ (e.target)))) leave(); }, { signal });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const col = at % 3, row = Math.floor(at / 3);
    if (e.key === 'Escape' || e.key === 'Tab') leave();
    else if (!open) return;
    else if (e.key === 'ArrowLeft' && col > 0) select(at - 1);
    else if (e.key === 'ArrowRight' && col < 2) select(at + 1);
    else if (e.key === 'ArrowUp' && row > 0) select(at - 3);
    else if (e.key === 'ArrowDown' && row < 2) select(at + 3);
    else if (/^(x|enter| )$/i.test(e.key) && !e.repeat) say(at);
  }, { signal });
  keys.addEventListener('input', (e) => { if (/[x ]$/i.test(e.data ?? '')) say(at); }, { signal }); // as wordmark.mjs reads Android's

  // X is theirs, in ink as any letter they type; O is in a player's color.
  const [mine, other] = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5);
  /** @type {Record<string, string>} */
  const tints = { X: `var(--p${mine}-tint)`, O: `var(--p${other}-tint)` };
  /** @type {string[]} */
  const board = Array(9).fill('');
  /** @param {number} k @param {'X' | 'O'} who */
  const put = (k, who) => {
    board[k] = who;
    letters[k].textContent = who;
    name(`${who} in ${place(k)}`);
    if (who === 'O') letters[k].style.color = `var(--p${other})`;
    if (calm) return;
    letters[k].animate([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 360, easing: spring() });
    if (who === 'O') squares[k].animate([{ backgroundColor: tints.O }, { backgroundColor: word }], { duration: 900, easing: 'ease-in' });
  };
  const clear = () => {
    board.fill('');
    letters.forEach((b) => { b.textContent = ''; b.style.color = b.style.opacity = b.style.transition = ''; });
    squares.forEach((sq) => { sq.style.backgroundColor = sq.style.transition = ''; });
  };
  stage.undo(clear);
  // One game, from the player's first move if it's made: whether it was played out.
  /** @param {number | null} first */
  async function game(first) {
    for (let k = first; ; k = null) {
      while (k === null || board[k]) {
        k = await next();
        if (left) return false;
      }
      select(k);
      put(k, 'X');
      if (line(board) || !board.includes('')) return true;
      await wait(450);
      if (left) return false;
      put(turn(board, 'O', 'X'), 'O');
      if (line(board)) return true;
    }
  }
  async function result() {
    await wait(350);
    tile(-1);
    const won = line(board);
    name(won ? `${board[won[0]]} wins` : 'A draw');
    if (!won) {
      letters.forEach((b) => { b.style.transition = 'opacity 300ms'; b.style.opacity = '0.35'; });
      return;
    }
    won.forEach((k, j) => {
      squares[k].style.transition = 'background-color 250ms';
      squares[k].style.backgroundColor = tints[board[k]];
      letters[k].style.color = '';
      if (!calm) letters[k].animate([{ translate: '0 0' }, { translate: '0 -14%', scale: 1.12, offset: 0.3 }, { translate: '0 0' }], { duration: 560, delay: j * 70, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    });
  }

  await fold(true);
  if (!left) await wait(900);
  if (!calm) await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 })));
  clear();
  open = true;
  for (let first = null; !left;) {
    select(first ?? 4);
    if (!await game(first)) break;
    await result();
    await wait(600); // a press meant for the game that's over isn't for another
    asked = null;
    first = await next(2200);
    if (first === null) break;
    clear();
  }
  open = false;
  tile(-1);
  clear();
  await wait(250);
  await fold(false);
}

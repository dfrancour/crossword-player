// Where a player writes their name: a crossword of one clue, written in as the
// board is. One square is yellow: a letter goes in there, over any it had, and
// the yellow moves on. Backspace empties it, or the one before. The arrows and
// a press move it. The word is as long as the name and one empty square more,
// so it grows and shrinks as it's written. Joining, and changing a name in the
// lobby or during play, are all this. The letters come from where the name is
// on the page, and go there: its squares in the lobby, or the player's badge.
//
// A real field lies over the squares and has all the keys, so phones'
// keyboards, input methods, paste and screen readers work as in any other.
// The squares are only drawn from it: the yellow one is the letter it has
// selected, or, on an empty square, its caret.

import { NAME_MAX, cleanName } from '../core/players.mjs';
import { paint } from './common.mjs';

/**
 * Where a square is: its middle and its size, in pixels.
 * @typedef {{ x: number, y: number, s: number }} Spot
 *
 * Where the name is on the page: a square for each of its letters (asked for
 * again if the page changes shape while they fly), or a badge.
 * @typedef {{ squares?: () => Spot[], badge?: HTMLElement | null }} Home
 *
 * A square, and what's in it: nothing, in an empty one.
 * @typedef {{ el: HTMLElement, ch: string, at: Spot | null }} Tile
 */

const MAX_SQUARE = 64; // px, as in the lobby
const GOOD = 36;       // px: no need of larger
const LETTER = /[\p{L}\p{N}]/u;
// Read from right to left: Hebrew, Arabic and the scripts beside them.
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- the text ----------

const segmenter = 'Segmenter' in Intl ? new Intl.Segmenter() : null;

// The characters as a reader counts them, an accent with its letter.
/**
 * @param {string} text
 * @returns {string[]}
 */
export const graphemes = (text) => (segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : [...text]);

// What a name can keep of some text, as the room will have it (cleanName),
// with a phone's curly apostrophes and long dashes made plain first; and the
// first thing in it that it can't.
/**
 * @param {string} text
 * @returns {{ text: string, refused: string }}
 */
export function tidy(text) {
  const keep = (/** @type {string} */ s) => [...s].filter((ch) => ch === ' ' || cleanName(ch) === ch).join('');
  const plain = text.normalize('NFC').replace(/[‘’]/g, "'").replace(/[‐-―]/g, '-').replace(/\s/g, ' ');
  return { text: keep(plain).replace(/^ +/, ''), refused: graphemes(plain).find((g) => !keep(g)) ?? '' };
}

// ---------- the squares ----------

// Breaks squares into rows of so many, between words where it can. A space
// stays with the word before it. broken: whether a word had to be.
/**
 * @param {string[]} chars
 * @param {number} cols
 */
function rowsOf(chars, cols) {
  /** @type {[number, number][]} */
  const cells = [];
  let x = 0, y = 0, broken = false;
  for (let i = 0; i < chars.length;) {
    let end = i;
    while (end < chars.length && chars[end] !== ' ') end++;
    if (end < chars.length) end++;
    if (x && x + end - i > cols) { x = 0; y++; }
    for (; i < end; i++) {
      if (x === cols) { x = 0; y++; broken = true; }
      cells.push([x++, y]);
    }
  }
  return { cells, rows: y + 1, cols: Math.max(1, ...cells.map(([x]) => x + 1)), broken };
}

// Squares that fit a name in a space: one row while they're a good size, then
// as many rows as keep them so. A word broken over two has to be worth it.
/**
 * @param {string[]} chars
 * @param {number} W
 * @param {number} H
 */
export function fit(chars, W, H) {
  let best = { size: 0, cells: /** @type {[number, number][]} */ ([]), rows: 1, cols: 1 }, worth = 0;
  for (let n = Math.max(1, chars.length); n > 0; n--) {
    const { broken, ...got } = rowsOf(chars, n);
    const size = Math.floor(Math.min(MAX_SQUARE, W / got.cols, H / got.rows));
    const w = (Math.min(size, GOOD) + size * 0.05) * (broken ? 0.7 : 1) * (got.rows > 1 ? 0.9 : 1);
    if (w > worth) { worth = w; best = { size, ...got }; }
  }
  return best;
}

// ---------- the control ----------

// changed: called as it's opened and closed.
export function createNameplate() {
  /** @type {Tile[]} */
  let tiles = [];
  /** @type {'shut' | 'asking' | 'waiting' | 'landing'} */
  let state = 'shut';
  let name = '', drawn = '', wrote = '';
  // The yellow square; and where in the text a letter was cleared, its square
  // kept open until the yellow one leaves it.
  /** @type {Tile | undefined} */
  let cur;
  let hole = -1, composing = false;
  /** @type {(name: string | null) => void} */
  let answer = () => {};
  /** @type {Home | null} */
  let goal = null;
  /** @type {Animation[]} */
  let waves = [];
  let timer = 0, spring = 'ease-out';

  // Made here, and not until it's first wanted.
  /** @type {ReturnType<typeof build> | null} */
  let ui = null;

  function build() {
    const root = make('div', 'plate');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-labelledby', 'name-clue');
    const form = make('form', 'plate-in');
    form.autocomplete = 'off';
    const clue = make('div', 'plate-clue');
    clue.id = 'name-clue';
    const num = make('span', 'num');
    num.setAttribute('aria-hidden', 'true');
    num.textContent = '1A';
    clue.append(num, 'Your name');

    const word = make('div', 'plate-word');
    // Not an <input>, and not called a name: browsers offer those the name on
    // a credit card, whatever autocomplete says. The rest is for password
    // managers and writing helpers.
    const input = make('textarea', '');
    input.id = 'plate-text';
    Object.assign(input, { rows: 1, maxLength: NAME_MAX, autocomplete: 'off', autocapitalize: 'words', spellcheck: false, dir: 'auto' });
    for (const [k, v] of Object.entries({
      'aria-labelledby': 'name-clue', autocorrect: 'off', writingsuggestions: 'false',
      'data-1p-ignore': '', 'data-bwignore': '', 'data-lpignore': 'true', 'data-form-type': 'other', 'data-gramm': 'false',
    })) input.setAttribute(k, v);
    const row = make('div', 'plate-squares');
    row.setAttribute('aria-hidden', 'true');
    word.append(input, row);

    const acts = make('div', 'plate-acts');
    const no = make('button', 'btn');
    no.type = 'button';
    no.id = 'name-cancel';
    no.textContent = 'Cancel';
    const ok = make('button', 'btn primary');
    ok.type = 'submit';
    ok.id = 'name-ok';
    acts.append(no, ok);
    const said = make('span', 'sr-only');
    said.setAttribute('role', 'status');
    form.append(clue, word, acts, said);
    root.append(form);

    form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    no.addEventListener('click', cancel);
    input.addEventListener('beforeinput', (e) => {
      if (e.isComposing || !e.inputType.startsWith('insert')) return;
      if (/^insert(LineBreak|Paragraph)$/.test(e.inputType)) return e.preventDefault(), submit();
      // What it can't have never takes the place of a letter.
      const { text, refused } = tidy(e.data ?? '');
      if (refused && !text) e.preventDefault(), refuse(refused);
      else if (e.data === ' ' && !input.selectionStart) e.preventDefault(), refuse();
    });
    // A word an input method is still writing can't be touched.
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; typed(); });
    input.addEventListener('input', (e) => (composing ? draw() : typed(/** @type {InputEvent} */ (e).inputType)));
    for (const t of ['focus', 'blur']) input.addEventListener(t, () => draw());
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key === 'Enter') submit();
      else if (!arrow(e.key)) return;
      e.preventDefault();
    });
    // Tab stays inside, but for a page that's only this.
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || no.hidden) return;
      const [first, last] = [input, ok];
      if (document.activeElement !== (e.shiftKey ? first : last)) return;
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    });
    // A press beside it leaves the keys where they are.
    root.addEventListener('mousedown', (e) => { if (e.target === root || e.target === form) e.preventDefault(); });

    // The squares aren't where the field's own letters are, so a press goes
    // by the squares. A finger's press is the field's first, for the keyboard
    // and for holding to paste.
    let finger = false;
    input.addEventListener('pointerdown', (e) => { finger = e.pointerType !== 'mouse'; });
    input.addEventListener('mousedown', (e) => {
      if (finger || e.button) return;
      e.preventDefault();
      input.focus();
      go(under(e));
    });
    input.addEventListener('click', (e) => { if (finger) go(under(e)); });

    // A turned phone, or its keyboard come or gone.
    new ResizeObserver(() => (state === 'landing' ? aim() : draw(true))).observe(word);
    new ResizeObserver(() => { if (state === 'landing') aim(); }).observe(root);

    const css = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim();
    if (css && CSS.supports('transition-timing-function', css)) spring = css;
    return { root, word, input, row, no, ok, said };
  }

  const onSelection = () => { if (document.activeElement === ui?.input) { settle(); draw(); } };

  // Makes a square the yellow one.
  /** @param {Tile | undefined} t */
  function go(t) {
    if (!ui || !t || state !== 'asking') return;
    const at = tiles.slice(0, tiles.indexOf(t)).reduce((n, o) => n + o.ch.length, 0);
    if (at !== hole || t.ch) hole = -1;
    ui.input.setSelectionRange(at, at + t.ch.length, 'backward');
    draw();
  }

  // The field's caret goes between letters; here it's always on one, or on an
  // empty square.
  function settle() {
    if (!ui || composing || state !== 'asking') return;
    const { input } = ui, { value, selectionStart: at } = input;
    if (at !== input.selectionEnd || (at === value.length && at < NAME_MAX)) hole = -1;
    else if (at !== hole) {
      hole = -1;
      let from = 0, to = 0;
      for (const ch of graphemes(value)) if (to <= at) [from, to] = [to, to + ch.length];
      input.setSelectionRange(from, to, 'backward');
    }
  }

  // Moves as the board's arrows do. Says whether the key was one.
  /** @param {string} key */
  function arrow(key) {
    if (!ui) return false;
    const i = cur ? tiles.indexOf(cur) : 0, back = RTL.test(ui.input.value) ? -1 : 1;
    const many = ui.input.selectionEnd - ui.input.selectionStart > (cur?.ch.length ?? 0);
    if (key === 'Home') go(tiles[0]);
    else if (key === 'End') go(tiles.at(-1));
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const to = i + (key === 'ArrowLeft' ? -back : back);
      // From several, to the end of them.
      go(many ? tiles.at(to < i ? 0 : -1) : tiles[to]);
    } else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const at = cur?.at, dy = key === 'ArrowUp' ? -1 : 1;
      if (at) go(nearest(at.x, at.y + dy * at.s, tiles.filter((t) => t.at && (t.at.y - at.y) * dy > 1)));
    } else return false;
    return true;
  }

  // The square nearest a place, the right row before all.
  /** @param {number} x @param {number} y */
  function nearest(x, y, among = tiles) {
    const off = (/** @type {Tile} */ t) => (t.at ? Math.hypot(x - t.at.x, (y - t.at.y) * 40) : Infinity);
    return among.reduce((/** @type {Tile | undefined} */ a, b) => (a && off(a) <= off(b) ? a : b), undefined);
  }

  /** @param {MouseEvent} e */
  function under(e) {
    const box = /** @type {NonNullable<typeof ui>} */ (ui).row.getBoundingClientRect();
    return nearest(e.clientX - box.left, e.clientY - box.top);
  }

  // ---------- typing ----------

  // how: what kind of change it was, as the browser calls it.
  function typed(how = '') {
    if (!ui || state !== 'asking') return;
    const { input } = ui, { text, refused } = tidy(input.value);
    if (text !== input.value) {
      const at = tidy(input.value.slice(0, input.selectionEnd)).text.length;
      input.value = text;
      input.setSelectionRange(at, at);
    }
    // A square that's been emptied stays. One that's been filled is done with.
    hole = refused || how.startsWith('delete') ? input.selectionStart : -1;
    settle();
    draw();
    if (refused) refuse(refused);
  }

  // What a name can't have turns up in the yellow square, and it won't have
  // it. Nothing there at all, and it's just the square.
  function refuse(ch = '') {
    if (!ui || !cur) return;
    const { said } = ui, t = cur, b = /** @type {HTMLElement} */ (t.el.lastChild);
    said.textContent = '';
    said.textContent = 'Use letters or numbers.';
    shake(t.el);
    if (!ch) return;
    forgive();
    b.textContent = ch;
    t.el.classList.add('no');
    timer = setTimeout(() => {
      t.el.classList.remove('no');
      run(b, { opacity: [1, 0], transform: ['none', 'translateY(60%) rotate(14deg)'] }, { duration: 200, easing: 'ease-in' }, () => { b.textContent = capital(t.ch); });
    }, calm.matches ? 700 : 340);
  }

  // Puts back what was in a square that's refusing something.
  function forgive() {
    clearTimeout(timer);
    for (const t of tiles) {
      if (t.el.classList.contains('no')) /** @type {HTMLElement} */ (t.el.lastChild).textContent = capital(t.ch);
      t.el.classList.remove('no');
    }
  }

  function submit() {
    if (!ui || state !== 'asking') return;
    // Cleaned as the server will, so what's saved is what others see.
    const name = cleanName(ui.input.value);
    if (!name) {
      ui.input.focus();
      return refuse();
    }
    finish(name);
  }

  function cancel() {
    if (ui && state === 'asking' && !ui.no.hidden) finish(null);
  }

  // The squares stay, for land() to send home. Until it does, a wave goes
  // through them now and then: the room is on its way.
  /** @param {string | null} got */
  function finish(got) {
    if (!ui) return;
    forgive();
    document.removeEventListener('selectionchange', onSelection);
    state = 'waiting';
    hole = -1;
    ui.input.value = got ?? name;
    ui.input.blur();
    ui.root.classList.add('waiting');
    if (!name) {
      ui.ok.disabled = true;
      ui.ok.textContent = 'Joining…';
    }
    draw();
    if (!calm.matches && !name) {
      waves = tiles.map((t, i) => t.el.animate([
        { transform: 'none', easing: 'ease-out' },
        { transform: 'translateY(-24%)', offset: 0.1, easing: 'ease-in' },
        { transform: 'none', offset: 0.22 }, { transform: 'none' },
      ], { duration: 1500, delay: i * 45, iterations: Infinity, composite: 'add' }));
    }
    answer(got);
  }

  // ---------- drawing ----------

  // Draws the squares from the field. still: at once, for a new shape of page.
  function draw(still = false) {
    if (!ui || state === 'shut' || state === 'landing') return;
    const { input, row, root, word } = ui;
    const W = word.clientWidth, H = word.clientHeight;
    const text = input.value, asking = state === 'asking';
    const from = input.selectionStart, to = input.selectionEnd;
    const key = JSON.stringify([W, H, text, from, to, asking]);
    if (key === drawn || !W) return;
    drawn = key;
    forgive();

    // What goes in the squares, and where in the text each is. The empty ones
    // are at the end, while there's room for a letter, and where the caret is
    // between two.
    const chars = graphemes(text);
    if (asking && text.length < NAME_MAX) chars.push('');
    let n = 0;
    if (asking && from === to && from < text.length) {
      let i = 0;
      while (n < from) n += chars[i++].length;
      chars.splice(i, 0, '');
      n = 0;
    }
    const starts = chars.map((ch) => (n += ch.length) - ch.length);

    // Each stays in its square: those before whatever changed, and those
    // after. A letter written goes in the empty square that was there, and one
    // taken out leaves it.
    const was = tiles, left = cur?.at;
    let start = 0, end = 0;
    const most = Math.min(chars.length, was.length);
    while (start < most && was[start].ch === chars[start]) start++;
    if (start < most && (text.length > wrote.length ? !was[start].ch : text.length < wrote.length && !chars[start])) start++;
    while (end < most - start && was[was.length - 1 - end].ch === chars[chars.length - 1 - end]) end++;
    const spare = was.slice(start, was.length - end);
    tiles = chars.map((ch, i) => {
      const t = i < start ? was[i] : i >= chars.length - end ? was[i - chars.length + was.length] : spare.shift();
      return t ?? { el: square('name-sq'), ch, at: null };
    });
    for (const t of spare) t.el.remove();
    wrote = text;

    const i = asking ? starts.findLastIndex((s, k) => s === from && (from === to ? !chars[k] : chars[k])) : -1;
    cur = tiles[i < 0 && asking ? tiles.length - 1 : i];
    const { size, cells, rows, cols } = fit(chars, W, H);
    const back = RTL.test(text), taken = new Set(cells.map(String));
    let dx = 0, dy = 0; // how far the square before has to go
    tiles.forEach((t, i) => {
      const [x, y] = cells[i], { el, at: old } = t, b = /** @type {HTMLElement} */ (el.lastChild);
      const at = { x: W / 2 + ((back ? cols - 1 - x : x) + 0.5 - cols / 2) * size, y: H / 2 + (y + 0.5 - rows / 2) * size, s: size };
      if (!el.isConnected) row.append(el);
      put(t, at);
      t.ch = chars[i];
      /** @type {HTMLElement} */ (el.firstChild).textContent = i ? '' : '1';
      b.textContent = capital(t.ch);
      el.classList.toggle('next', !t.ch);
      el.classList.toggle('k', t.ch === ' ');
      el.classList.toggle('cur', t === cur);
      // Several picked, with the keyboard: the next letter takes all their places.
      el.classList.toggle('going', asking && t !== cur && starts[i] >= from && starts[i] < to);
      // The frame goes wherever there's no square beside it.
      const beside = (/** @type {number} */ dx, /** @type {number} */ dy) => (taken.has(String([x + dx, y + dy])) ? '0' : '1');
      const ahead = back ? -1 : 1;
      for (const [p, dx, dy] of /** @type {[string, number, number][]} */ ([['--l', -ahead, 0], ['--r', ahead, 0], ['--t', 0, -1], ['--b', 0, 1]])) el.style.setProperty(p, beside(dx, dy));
      if (still) return;
      // A new one comes along with the one before it.
      const at0 = old ?? { x: at.x + dx, y: at.y + dy, s: size };
      [dx, dy] = [at0.x - at.x, at0.y - at.y];
      move(t, at0, { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      // The yellow slides between squares, as on the board.
      if (t === cur && left && (left.x !== at0.x || left.y !== at0.y)) {
        run(el, { transform: [`translate(${left.x - at0.x}px, ${left.y - at0.y}px)`, 'none'] }, { duration: 110, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', pseudoElement: '::after' });
      }
    });
    root.classList.toggle('blank', !text);
  }

  // Springs a square from where it was to where it's now put. Added to
  // whatever else is moving it, so typing fast never makes one jump.
  /** @param {Tile} t @param {Spot} from @param {KeyframeAnimationOptions} how */
  function move(t, from, how) {
    const to = t.at;
    if (!to || (to.x === from.x && to.y === from.y && to.s === from.s)) return;
    run(t.el, { transform: [`translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.s / to.s})`, 'none'] }, { composite: 'add', fill: 'backwards', ...how });
  }

  // ---------- from its place on the page, and back ----------

  const lettered = () => tiles.filter((t) => LETTER.test(t.ch));

  // Where its letters are on the page, from this row's corner.
  /** @param {Home | null} home */
  function spots(home) {
    const box = /** @type {NonNullable<typeof ui>} */ (ui).row.getBoundingClientRect();
    return (home?.squares?.() ?? []).map((p) => ({ x: p.x - box.left, y: p.y - box.top, s: p.s }));
  }
  /** @param {Home | null} home */
  function badge(home) {
    const r = home?.badge?.getBoundingClientRect(), box = /** @type {NonNullable<typeof ui>} */ (ui).row.getBoundingClientRect();
    return r?.width ? { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top, s: 10 } : null;
  }

  // Sends the letters to their squares. Again if those move on the way.
  function aim() {
    const to = spots(goal);
    lettered().forEach((t, i) => {
      if (!to[i] || !t.at) return;
      const old = t.at;
      put(t, to[i]);
      move(t, old, { duration: 620, delay: i * 18, easing: spring });
    });
  }

  function shut() {
    if (state === 'asking') answer(null);
    clearTimeout(timer);
    document.removeEventListener('selectionchange', onSelection);
    for (const a of waves) a.cancel();
    waves = [];
    state = 'shut';
    goal = null;
    drawn = wrote = '';
    for (const t of tiles) t.el.remove();
    tiles = [];
    cur = undefined;
    hole = -1;
    composing = false;
    ui?.root.remove();
  }

  return {
    // Up, and waiting for a name: the keys are for it.
    get asking() { return state === 'asking'; },
    cancel,
    shut,

    // Asks for a name, or given the one they have, offers to change it
    // (resolving to null if they cancel). color: theirs, once they have one.
    // from: where the name is now.
    /**
     * @param {{ name?: string, color?: string | null, from?: Home | null }} [how]
     * @returns {Promise<string | null>}
     */
    ask({ name: current = '', color = null, from = null } = {}) {
      shut();
      ui ??= build();
      const { root, input, ok, no, said } = ui;
      name = current;
      state = 'asking';
      root.className = current ? 'plate over' : 'plate';
      root.setAttribute('aria-modal', String(!!current));
      ok.textContent = current ? 'Save' : 'Join';
      ok.disabled = false;
      no.hidden = !current;
      input.enterKeyHint = current ? 'done' : 'go';
      said.textContent = '';
      input.value = current;
      this.wear(color);
      document.body.append(root);
      input.focus({ preventScroll: true });
      // On the empty square at the end, to go on from there.
      input.setSelectionRange(current.length, current.length);
      settle();
      draw();
      document.addEventListener('selectionchange', onSelection);
      // Its letters come from their squares, or out of the badge, and the
      // rest of the name from nowhere.
      const at = spots(from), out = badge(from), letters = lettered();
      root.classList.toggle('coming', !!(out || at.length));
      run(ui.row, { opacity: 1 }, { duration: 420 }, () => root.classList.remove('coming'));
      tiles.forEach((t, i) => {
        const was = out ?? at[letters.indexOf(t)];
        for (const a of t.el.getAnimations({ subtree: true })) a.cancel();
        if (was) move(t, was, { duration: 560, delay: i * 18, easing: spring });
        else run(t.el, { transform: ['scale(0)', 'none'] }, { duration: 420, delay: 120 + i * 18, easing: spring, fill: 'backwards' });
      });
      return new Promise((resolve) => { answer = resolve; });
    },

    // Its one empty square comes out of the first of a puzzle's picture, which
    // has grown to where its board will be (arrive.mjs).
    /** @param {HTMLElement} picture @param {string[][]} kinds */
    rise(picture, kinds) {
      const t = tiles[0];
      if (!ui || state !== 'asking' || ui.input.value || !t?.at || calm.matches) return;
      const b = picture.getBoundingClientRect(), box = ui.row.getBoundingClientRect(), pitch = (b.width - 3) / kinds[0].length;
      const y = kinds.findIndex((row) => row.includes('open')), x = kinds[y].indexOf('open');
      for (const a of t.el.getAnimations({ subtree: true })) a.cancel();
      move(t, { x: b.left + 2 + (x + 0.5) * pitch - box.left, y: b.top + 2 + (y + 0.5) * pitch - box.top, s: pitch }, { duration: 620, easing: 'cubic-bezier(0.45, 0, 0.3, 1)' });
    },

    // The player's color, as the room gives it: the squares take it.
    /** @param {string | null} color */
    wear(color) {
      if (!ui || state === 'shut') return;
      if (color) paint(ui.root, color, 'c');
      ui.root.classList.toggle('worn', !!color);
    },

    // Sends what was answered to its place on the page, and goes. Resolves as
    // it gets there.
    /** @param {Home | null} home */
    async land(home) {
      if (!ui || state !== 'waiting') return;
      const { root } = ui;
      for (const a of waves) a.cancel();
      waves = [];
      state = 'landing';
      goal = home;
      const to = badge(home);
      const known = spots(home).length, letters = lettered();
      root.classList.add('landing');
      let ms = 160;
      if (calm.matches) ms = 0;
      else if (to) {
        tiles.forEach((t, i) => {
          if (!t.at) return;
          const dx = to.x - t.at.x, dy = to.y - t.at.y;
          run(t.el, [
            { transform: 'none', opacity: 1 },
            { opacity: 1, offset: 0.75 },
            { transform: `translate(${dx}px, ${dy}px) scale(${to.s / t.at.s})`, opacity: 0 },
          ], { duration: 360, delay: i * 14, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', fill: 'both' });
        });
        ms = 340 + tiles.length * 14;
      } else {
        // Those with no square there go as they are.
        for (const t of tiles) if (!known || letters.indexOf(t) < 0 || letters.indexOf(t) >= known) run(t.el, { opacity: [1, 0], scale: [1, 0.5] }, { duration: 160, easing: 'ease-in', fill: 'forwards' });
        if (known) {
          aim();
          ms = 620 + Math.min(known, letters.length) * 18;
        }
      }
      await new Promise((r) => { timer = setTimeout(r, ms); });
      if (state !== 'landing') return;
      // The page's own are under them by now.
      setTimeout(() => { if (state === 'landing') shut(); }, calm.matches || to ? 0 : 60);
      if (to && home?.badge && !home.badge.classList.contains('arrive')) run(home.badge, { scale: [1, 1.3, 1] }, { duration: 300, easing: 'ease-out' });
    },
  };
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} cls
 */
function make(tag, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  return el;
}

// A square as the lobby draws them: its number, then its letter.
/** @param {string} cls */
function square(cls) {
  const el = make('div', cls);
  el.append(make('i', ''), make('b', ''));
  return el;
}

// One square's letter stays one letter: ß isn't SS here.
/** @param {string} ch */
function capital(ch) {
  const up = ch.toLocaleUpperCase();
  return ch === ' ' ? '' : graphemes(up).length > 1 ? ch : up;
}

/** @param {Tile} t @param {Spot} at */
function put(t, at) {
  t.at = at;
  t.el.style.setProperty('--s', `${at.s}px`);
  t.el.style.setProperty('--x', `${at.x - at.s / 2}px`);
  t.el.style.setProperty('--y', `${at.y - at.s / 2}px`);
}

/** @param {HTMLElement} el */
function shake(el) {
  run(el, { transform: [0, -5, 5, -3, 2, 0].map((x) => `translateX(${x}px)`) }, { duration: 320, easing: 'ease-in-out', composite: 'add' });
}

// Animates, unless the player would rather it didn't; then goes on either way.
/**
 * @param {HTMLElement} el
 * @param {Keyframe[] | PropertyIndexedKeyframes} frames
 * @param {KeyframeAnimationOptions} how
 * @param {() => void} [then]
 */
function run(el, frames, how, then) {
  if (calm.matches) return then?.();
  const a = el.animate(frames, how);
  if (then) a.onfinish = a.oncancel = then;
}

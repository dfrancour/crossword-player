// Where a player writes their name: a crossword of one clue. The squares are
// the letters typed so far, and one more, the yellow one, is where the next
// goes: it's the cursor too, and stands between two letters when it's moved
// there. Joining, and changing a name in the lobby or during play, are all
// this. The letters come from where the name is on the page, and go there:
// its squares in the lobby, or the player's badge.
//
// A real field lies over the squares and has all the keys, so phones'
// keyboards, input methods, paste and screen readers work as in any other.
// The squares are only drawn from it.

import { cleanName } from '../core/room.mjs';
import { tint } from './common.mjs';

/**
 * Where a square is: its middle and its size, in pixels.
 * @typedef {{ x: number, y: number, s: number }} Spot
 *
 * Where the name is on the page: a square for each of its letters (asked for
 * again if the page changes shape while they fly), or a badge.
 * @typedef {{ squares?: () => Spot[], badge?: HTMLElement | null }} Home
 *
 * @typedef {{ el: HTMLElement, ch: string, at: Spot | null }} Tile
 */

const MAX = 24;        // characters, as in core/room.mjs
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
  let name = '', drawn = '';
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
    const clue = make('label', 'plate-clue');
    clue.id = 'name-clue';
    clue.htmlFor = 'name-input';
    const num = make('span', 'num');
    num.setAttribute('aria-hidden', 'true');
    num.textContent = '1A';
    clue.append(num, 'Your name');

    const word = make('div', 'plate-word');
    const input = make('input', '');
    input.id = 'name-input';
    Object.assign(input, { type: 'text', maxLength: MAX, autocomplete: 'off', autocapitalize: 'words', spellcheck: false, dir: 'auto' });
    input.setAttribute('autocorrect', 'off');
    const row = make('div', 'plate-squares');
    row.setAttribute('aria-hidden', 'true');
    const ghost = { el: square('name-sq next'), ch: '', at: /** @type {Spot | null} */ (null) };
    row.append(ghost.el);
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
      // No room for another: the field would only ignore it.
      if (e.inputType.startsWith('insert') && !e.isComposing && input.value.length >= MAX && input.selectionStart === input.selectionEnd) shake(row);
    });
    // A word an input method is still writing can't be touched.
    input.addEventListener('input', (e) => (/** @type {InputEvent} */ (e).isComposing ? draw() : typed()));
    input.addEventListener('compositionend', typed);
    for (const t of ['focus', 'blur', 'select']) input.addEventListener(t, () => draw());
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
    let held = -1, fingers = false;
    input.addEventListener('pointerdown', (e) => { fingers = e.pointerType !== 'mouse'; });
    input.addEventListener('mousedown', (e) => {
      if (fingers || e.button) return;
      e.preventDefault();
      input.focus();
      const at = caretAt(e);
      if (e.detail > 1) return input.select();
      held = e.shiftKey ? (input.selectionDirection === 'backward' ? input.selectionEnd : input.selectionStart) ?? at : at;
      pick(held, at);
    });
    addEventListener('mousemove', (e) => { if (held >= 0) pick(held, caretAt(e)); });
    addEventListener('mouseup', () => { held = -1; });
    input.addEventListener('click', (e) => { if (fingers && e.detail < 2) { const at = caretAt(e); pick(at, at); } });

    // A turned phone, or its keyboard come or gone.
    new ResizeObserver(() => (state === 'landing' ? aim() : draw(true))).observe(word);
    new ResizeObserver(() => { if (state === 'landing') aim(); }).observe(root);

    const css = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim();
    if (css && CSS.supports('transition-timing-function', css)) spring = css;
    return { root, word, input, row, ghost, no, ok, said };
  }

  const onSelection = () => { if (document.activeElement === ui?.input) draw(); };

  /** @param {number} a @param {number} b */
  function pick(a, b) {
    ui?.input.setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? 'backward' : 'forward');
    draw();
  }

  // Where in the text a press on the squares goes: before or after the
  // nearest, and the empty one leaves it where it is.
  /** @param {MouseEvent} e */
  function caretAt(e) {
    if (!ui) return 0;
    const { input, row, ghost } = ui;
    const box = row.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    const all = [...tiles, ...(ghost.at ? [ghost] : [])];
    const off = (/** @type {Tile} */ t) => (t.at ? Math.hypot(x - t.at.x, (y - t.at.y) * 4) : Infinity);
    const near = all.reduce((a, b) => (off(b) < off(a) ? b : a), all[0]);
    if (!near?.at || near === ghost) return input.selectionStart ?? input.value.length;
    const after = (x > near.at.x) !== RTL.test(input.value);
    return tiles.slice(0, tiles.indexOf(near) + (after ? 1 : 0)).reduce((n, t) => n + t.ch.length, 0);
  }

  // ---------- typing ----------

  function typed() {
    if (!ui || state !== 'asking') return;
    const { input } = ui, { text, refused } = tidy(input.value);
    if (text !== input.value) {
      const at = tidy(input.value.slice(0, input.selectionEnd ?? input.value.length)).text.length;
      input.value = text;
      input.setSelectionRange(at, at);
    }
    draw();
    if (refused) refuse(refused);
  }

  // What a name can't have turns up in the empty square, and it won't have
  // it. Nothing there at all, and it's just the square.
  function refuse(ch = '') {
    if (!ui) return;
    const { ghost, row, said } = ui, b = /** @type {HTMLElement} */ (ghost.el.lastChild);
    said.textContent = '';
    said.textContent = 'Use letters or numbers.';
    if (!ghost.at) return shake(row);
    b.textContent = ch;
    ghost.el.classList.toggle('no', true);
    shake(ghost.el);
    clearTimeout(timer);
    timer = setTimeout(() => {
      ghost.el.classList.remove('no');
      run(b, { opacity: [1, 0], transform: ['none', 'translateY(60%) rotate(14deg)'] }, { duration: 200, easing: 'ease-in' }, () => { b.textContent = ''; });
    }, calm.matches ? 700 : 340);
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
    clearTimeout(timer);
    document.removeEventListener('selectionchange', onSelection);
    state = 'waiting';
    ui.input.value = got ?? name;
    ui.input.blur();
    ui.ghost.el.classList.remove('no');
    /** @type {HTMLElement} */ (ui.ghost.el.lastChild).textContent = '';
    ui.root.classList.add('waiting');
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
    const { input, row, ghost, root, word } = ui;
    const W = word.clientWidth, H = word.clientHeight;
    const text = input.value, chars = graphemes(text), asking = state === 'asking';
    const index = (/** @type {number | null} */ at) => { let i = 0; for (let n = 0; i < chars.length && n < (at ?? text.length); i++) n += chars[i].length; return i; };
    const from = index(input.selectionStart), to = index(input.selectionEnd);
    const key = JSON.stringify([W, H, text, from, to, asking]);
    if (key === drawn || !W) return;
    drawn = key;

    // The ones that stay keep their squares: those after the cursor, then
    // those before whatever changed.
    let end = 0, start = 0;
    while (end < chars.length - to && end < tiles.length && tiles[tiles.length - 1 - end].ch === chars[chars.length - 1 - end]) end++;
    while (start < Math.min(chars.length, tiles.length) - end && tiles[start].ch === chars[start]) start++;
    const gone = tiles.slice(start, tiles.length - end);
    const fresh = chars.slice(start, chars.length - end).map((ch) => ({ el: square('name-sq'), ch, at: null }));
    tiles = [...tiles.slice(0, start), ...fresh, ...tiles.slice(tiles.length - end)];
    for (const t of gone) run(t.el, { opacity: [1, 0], scale: [1, 0.5] }, { duration: 130, easing: 'ease-in' }, () => t.el.remove());
    for (const t of fresh) row.append(t.el);

    // No empty square while some are picked, for typing to replace, or when
    // there's no room for another: there the last one is marked, as at the
    // end of a word on the board.
    const full = text.length >= MAX, open = asking && from === to && !full;
    const [a, b] = from !== to ? [from, to] : full ? [Math.max(0, from - 1), Math.max(1, from)] : [0, 0];
    const order = /** @type {Tile[]} */ (open ? tiles.toSpliced(from, 0, ghost) : tiles);
    const { size, cells, rows, cols } = fit(order.map((t) => t.ch), W, H);
    const back = RTL.test(text), taken = new Set(order.flatMap((t, i) => (t === ghost ? [] : [String(cells[i])])));
    const was = ghost.at;
    if (!open) ghost.at = null;
    order.forEach((t, i) => {
      const [x, y] = cells[i], old = t.at;
      const at = { x: W / 2 + ((back ? cols - 1 - x : x) + 0.5 - cols / 2) * size, y: H / 2 + (y + 0.5 - rows / 2) * size, s: size };
      put(t, at);
      /** @type {HTMLElement} */ (t.el.firstChild).textContent = i ? '' : '1';
      if (t === ghost) return old && !still ? move(t, old, { duration: 360, easing: spring }) : undefined;
      const n = order === tiles || i < from ? i : i - 1;
      /** @type {HTMLElement} */ (t.el.lastChild).textContent = capital(t.ch);
      t.el.classList.toggle('k', t.ch === ' ');
      t.el.classList.toggle('sel', asking && n >= a && n < b);
      // The frame goes wherever there's no square beside it.
      const beside = (/** @type {number} */ dx, /** @type {number} */ dy) => (taken.has(String([x + dx, y + dy])) ? '0' : '1');
      const ahead = back ? -1 : 1;
      for (const [p, dx, dy] of /** @type {[string, number, number][]} */ ([['--l', -ahead, 0], ['--r', ahead, 0], ['--t', 0, -1], ['--b', 0, 1]])) t.el.style.setProperty(p, beside(dx, dy));
      if (old && !still) move(t, old, { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      // A letter lands in the yellow square, which drains.
      if (!old && !still) {
        run(/** @type {HTMLElement} */ (t.el.lastChild), { transform: ['translateY(-16%) scale(0.4)', 'none'] }, { duration: 340, easing: spring });
        if (was) run(t.el, { opacity: [1, 0] }, { duration: 320, easing: 'ease-out', pseudoElement: '::after' });
      }
    });
    ghost.el.classList.toggle('out', !open);
    if (open && !was && !still) run(ghost.el, { transform: ['scale(0)', 'none'] }, { duration: 360, easing: spring, composite: 'add' });
    root.classList.toggle('empty', !text);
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
    drawn = '';
    for (const t of tiles) t.el.remove();
    tiles = [];
    if (!ui) return;
    ui.ghost.at = null;
    ui.root.remove();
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
      no.hidden = !current;
      input.enterKeyHint = current ? 'done' : 'go';
      said.textContent = '';
      input.value = current;
      this.wear(color);
      document.body.append(root);
      input.focus({ preventScroll: true });
      input.select();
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

    // The player's color, as the room gives it: the squares take it.
    /** @param {string | null} color */
    wear(color) {
      if (!ui || state === 'shut') return;
      if (color) tint(ui.root, color, 'c');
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

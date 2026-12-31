// The wordmark on the home page plays like a word on the board: tap a square to move the tile
// there, type over the letters, Backspace and the arrows as on the board.
// Spelled out again it plays the solve's wave; any other nine-letter word
// (words.txt) washes with a player's color, as a word another player finishes
// does; a full word that isn't one shakes, as a wrong answer would; a few
// words do more (eggs.mjs). They load only once someone taps here. Leave it,
// or let a word play out, and it's PALAVERED again. Its clue is the way in
// too, and lit meanwhile.
// The words that do more are let out a step at a time. Until one is found, going
// in clears the squares for the first one's clue. From then on they're left as
// they are, and the end of the clue opens the words found, with a way to the next
// one's clue. While a word is asked for, any other is wrong, but for one that
// does more.

import { store } from './common.mjs';
import * as eggs from './eggs.mjs';

const { EGGS, WORDS } = eggs;

/** @param {AbortSignal} signal  the page has been left */
export function playWordmark(signal) {
  const mark = /** @type {HTMLElement} */ (document.querySelector('.wordmark'));
  const squares = [...mark.querySelectorAll('span')];
  const letters = squares.map((s) => /** @type {HTMLElement} */ (s.querySelector('b')));
  const WORD = letters.map((b) => b.textContent).join('');
  const page = /** @type {HTMLElement} */ (mark.closest('.home'));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let at = 0, playing = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let waveTimer;
  /** @type {Promise<void> | null} */
  let words = null;
  /** @type {Set<string> | null} */
  let dictionary = null;
  const loadWords = () => (words ??= fetch('/static/words.txt')
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
    .then((text) => {
      dictionary = new Set(text.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.toUpperCase()));
    }));
  squares.forEach((s, i) => s.style.setProperty('--d', String(i)));

  // The keys come through a field laid over the squares, so a tap on a phone
  // brings up its keyboard. Phones that don't say which key was pressed
  // (Android) type into it instead: it holds one space, and whatever is
  // added to it, or taken from it, is read back as keys.
  const keys = document.createElement('input');
  keys.className = 'wordmark-keys';
  Object.assign(keys, { type: 'text', tabIndex: -1, autocomplete: 'off', spellcheck: false, value: ' ' });
  keys.setAttribute('autocapitalize', 'characters');
  keys.setAttribute('autocorrect', 'off');
  mark.append(keys);

  const word = () => letters.map((b) => b.textContent).join('');
  const select = (/** @type {number} */ i) => {
    at = Math.max(0, Math.min(squares.length - 1, i));
    squares.forEach((s, j) => s.classList.toggle('sel', j === at));
  };
  const hero = /** @type {HTMLElement} */ (mark.parentElement);
  const part = (/** @type {string} */ q) => /** @type {HTMLElement} */ (hero.querySelector(q));
  const finds = part('.finds'), more = part('.mark-more');
  const light = (/** @type {boolean} */ on) => hero.classList.toggle('lit', on);
  const says = part('.mark-text span'), OWN = says.textContent;
  // The word whose clue is up, if it isn't the wordmark's own, and the last one
  // that was.
  /** @type {string | null} */
  let asked = null;
  /** @type {string | undefined} */
  let last = store.get('wordmark', {}).clue;
  /** @param {string | null} w */
  function ask(w) {
    asked = w;
    const clue = w ? EGGS[w][0] : OWN;
    keys.setAttribute('aria-label', `1 Across: ${clue}, 9 letters`);
    if (says.textContent === clue) return;
    says.textContent = clue;
    if (!calm.matches) says.animate([{ opacity: 0, translate: '6px 0' }, { opacity: 1, translate: '0 0' }], { duration: 220, easing: 'ease-out' });
  }
  ask(null);
  // The squares are cleared for it, and its letters are to be typed.
  /** @param {string} w */
  function pose(w) {
    last = w;
    keep();
    ask(w);
    letters.forEach((b, i) => { squares[i].dataset.was = b.textContent; b.textContent = ''; });
    select(0);
    replay('cleared', squares.length * 22 + 200);
  }
  const restore = () => { letters.forEach((b, i) => { b.textContent = WORD[i]; }); select(0); ask(null); light(false); };

  // The words found in this browser, by another tab too.
  /** @type {string[]} */
  let found = [];
  const keep = () => store.set('wordmark', { found, clue: last });
  const recall = () => {
    const kept = store.get('wordmark', {}).found ?? [];
    found = [...new Set([...kept, ...found])].filter((w) => WORDS.includes(w));
    more.hidden = !found.length;
  };
  recall();

  // The page moves down for the words found, and each plays again. A phone's
  // keyboard makes way for them.
  /** @type {string | null} */
  let passing = null; // the clue that was up as they were opened
  /** @param {boolean} on */
  async function showFinds(on) {
    if (on) {
      recall();
      passing = asked;
      hero.classList.add('open');
      await putKeyboardAway();
      if (!hero.classList.contains('open')) return; // pressed again meanwhile
    }
    const below = [...hero.parentElement?.children ?? []].filter((el) => el !== hero), top = (/** @type {Element} */ el) => el.getBoundingClientRect().top;
    const tops = below.map(top);
    if (on) {
      finds.replaceChildren(...found.map((w) => {
        const b = document.createElement('button'), colors = EGGS[w][1].replaceAll(' ', '');
        b.type = 'button';
        b.className = 'emblem';
        b.setAttribute('aria-label', w[0] + w.slice(1).toLowerCase());
        b.append(...[...w].map((ch, i) => Object.assign(document.createElement('b'), { textContent: ch, className: `of-${colors[i]}` })));
        b.addEventListener('click', () => again(w));
        return b;
      }));
      // How many there are in all is only said once that's how many it is.
      const n = found.length, count = document.createElement('span');
      count.className = 'finds-count';
      count.textContent = n === WORDS.length ? `All ${n} found` : `${n} found`;
      if (n === WORDS.length) finds.append(count);
      else {
        // The next is an emblem too, with nothing in it yet.
        const b = document.createElement('button'), blank = document.createElement('span'), says = document.createElement('span');
        b.type = 'button';
        b.className = 'finds-next';
        blank.className = 'emblem';
        blank.append(...squares.map(() => document.createElement('b')));
        says.append(Object.assign(document.createElement('b'), { textContent: 'Get a clue' }), ' ', count);
        b.append(blank, says);
        b.addEventListener('click', another);
        finds.append(b);
      }
    }
    finds.hidden = !on;
    hero.classList.toggle('open', on);
    more.setAttribute('aria-expanded', String(on));
    if (calm.matches) return;
    const moves = below.map((el, i) => el.animate([{ translate: `0 ${tops[i] - top(el)}px` }, { translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }));
    if (on) finds.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    await Promise.all(moves.map((a) => a.finished.catch(() => {})));
  }
  // The next word's clue: the one left unanswered, or if that's still up, the one
  // after it. Those passed over come round again.
  function another() {
    if (playing) return;
    recall();
    const left = WORDS.filter((w) => !found.includes(w)), from = last ? WORDS.indexOf(last) : -1;
    if (!left.length) return;
    const next = last && last !== passing && left.includes(last) ? last : left.find((w) => WORDS.indexOf(w) > from) ?? left[0];
    showFinds(false);
    scrollTo({ top: 0 });
    enter();
    pose(next);
  }
  /** @param {string} w */
  async function again(w) {
    if (playing) return;
    // CROSSWORD is typed into. By the keyboard, the place isn't to be lost.
    if (w === 'CROSSWORD' || finds.contains(document.activeElement)) enter();
    else if (document.activeElement !== keys) full = height();
    playing = true;
    eggs.expect(w);
    ask(null);
    await showFinds(false);
    scrollTo({ top: 0 });
    letters.forEach((b, i) => { b.textContent = w[i]; });
    play(w);
  }
  const replay = (/** @type {string} */ name, /** @type {number} */ ms) => {
    mark.classList.remove('wave', 'miss', 'taken', 'cleared');
    void mark.offsetWidth;
    mark.classList.add(name);
    clearTimeout(waveTimer);
    waveTimer = setTimeout(() => mark.classList.remove(name), ms);
  };
  const wave = () => replay('wave', squares.length * 45 + 600);

  // A phone's keyboard covers much of the screen, so it's put away before an
  // egg plays, and the egg waits for the room. It's up if there's a good deal
  // less to see than before the tap that brought it; with a real keyboard
  // there isn't, and the field keeps the keys. CROSSWORD is typed into.
  const height = () => (visualViewport ? visualViewport.height * visualViewport.scale : innerHeight);
  const BAR = 120; // px; less than this is the browser's own bars, coming or going
  let full = 0;
  const enter = () => { if (document.activeElement !== keys) full = height(); keys.focus({ preventScroll: true }); };
  async function putKeyboardAway() {
    if (height() > full - BAR) return;
    keys.blur();
    const end = performance.now() + 700;
    let last = 0;
    // Until it's gone and nothing's moving any more.
    while (performance.now() < end && (height() <= full - BAR || height() !== last)) {
      last = height();
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  /** @param {string} w */
  async function play(w) {
    playing = true;
    eggs.expect(w);
    light(false);
    hero.classList.add('busy');
    if (hero.classList.contains('open')) await showFinds(false);
    found.push(w);
    recall();
    keep();
    try {
      if (w !== 'CROSSWORD') await putKeyboardAway();
      await eggs.play(w, { mark, squares, letters, page, word: WORD, calm: calm.matches }, signal);
    } catch (e) {
      if (!signal.aborted) console.error(e); // one that fails just ends
    }
    if (signal.aborted) return;
    // Back to the wordmark, typed out again, the wave and all.
    hero.classList.remove('busy');
    ask(null);
    light(document.activeElement === keys);
    for (let i = 0; i < squares.length; i++) {
      select(i);
      letters[i].textContent = WORD[i];
      if (!calm.matches) await new Promise((r) => setTimeout(r, 45));
    }
    select(0);
    wave();
    playing = false;
    light(document.activeElement === keys); // someone may have come back, or left, as it was typed
  }

  // A letter typed (or cleared) at the tile. Filling the last square is
  // answering: the word plays, if it's one; otherwise the wordmark shakes.
  /** @param {string} ch */
  function put(ch) {
    const filled = at === squares.length - 1 || !letters[at].textContent;
    const changed = letters[at].textContent !== ch;
    letters[at].textContent = ch;
    mark.classList.remove('cleared');
    const w = word();
    if (changed) eggs.expect(w.slice(0, at + 1));
    if (!ch || w.length < squares.length) return;
    if (w === WORD) { if (changed) { ask(null); wave(); } return; }
    if (WORDS.includes(w)) { if (changed) play(w); return; }
    if (!asked && dictionary?.has(w)) {
      if (!changed) return;
      const p = 1 + Math.floor(Math.random() * 7); // not the first player's, which it's in
      mark.style.setProperty('--pc', `var(--p${p})`);
      replay('taken', squares.length * 45 + 700);
      return;
    }
    if (filled) replay('miss', 500);
  }
  /** @param {string} ch */
  function type(ch) { put(ch.toUpperCase()); if (!playing) select(at + 1); }
  function erase() { if (!letters[at].textContent) select(at - 1); put(''); }

  keys.addEventListener('pointerdown', (e) => {
    if (document.activeElement !== keys) full = height();
    const i = squares.findIndex((s) => e.clientX < s.getBoundingClientRect().right);
    select(i < 0 ? squares.length - 1 : i);
  });
  hero.addEventListener('mousedown', (e) => { if (e.target !== keys) e.preventDefault(); }); // the keys stay where they are
  part('.mark-text').addEventListener('click', enter);
  more.addEventListener('click', () => showFinds(!hero.classList.contains('open')));
  // Not when it's the window that's been left, for a moment.
  hero.addEventListener('focusout', (e) => { if (!playing && e.target !== document.activeElement && !hero.contains(/** @type {Node | null} */ (e.relatedTarget))) restore(); });
  hero.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || playing) return;
    if (hero.classList.contains('open')) showFinds(false);
    /** @type {HTMLElement} */ (document.activeElement).blur();
  });
  keys.addEventListener('focus', () => {
    recall();
    if (!playing) {
      light(true);
      if (!found.length && !asked) pose(WORDS[0]);
    }
    loadWords().catch(() => { words = null; });
  });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (playing) { if (k !== 'Tab') e.preventDefault(); return; }
    if (/^[a-z0-9]$/i.test(k)) type(k);
    else if (k === 'Backspace') erase();
    else if (k === 'Delete') put('');
    else if (k === 'ArrowLeft') select(at - 1);
    else if (k === 'ArrowRight') select(at + 1);
    else if (k === 'Escape' || k === 'Enter') keys.blur();
    else return;
    e.preventDefault();
  });
  keys.addEventListener('input', () => {
    const v = keys.value;
    keys.value = ' ';
    if (playing) return;
    if (v.length < 1) erase();
    else for (const ch of v.replace(/[^a-z0-9]/gi, '')) type(ch);
  });
}

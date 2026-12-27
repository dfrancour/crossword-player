// Home page: play the daily puzzle, open a .puz or .ipuz file to start a
// room, or go back to one of the rooms this browser has played.

import { parseIpuz } from '../core/read-ipuz.mjs';
import { parsePuz } from '../core/read-puz.mjs';
import { applyTheme, rooms, store } from './common.mjs';
import { KINDS, today } from '../core/daily.mjs';
import { dailyInPage, fetchDaily, openDaily, stateFor } from './daily.mjs';
import { dailyLead, refreshRooms, roomRow } from './rows.mjs';
import { listTrips, settled } from './trip.mjs';
import { begin, callOn, finder, go } from './visit.mjs';

/**
 * @import { DailyKind } from '../core/daily.mjs'
 * @import { Listed } from './daily.mjs'
 */

// The page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const $ = finder(signal);
  const opener = /** @type {HTMLButtonElement} */ ($('open')), chooser = /** @type {HTMLInputElement} */ ($('file'));

  applyTheme();
  listTrips(signal);
  // The daily puzzles as the Worker lists them for readers without scripts
  // (worker/plain.mjs); they're drawn below.
  for (const e of document.querySelectorAll('.plain')) e.remove();

  // ---------- opening a puzzle ----------

  // While a puzzle is opening, every way to open one waits; label, the
  // upload button's or a puzzle's, says so.
  let opening = false;
  /** @param {boolean} on */
  function busy(on, label = $('open-label')) {
    opening = on;
    opener.disabled = on;
    for (const b of document.querySelectorAll('.row-link:not([href^="/r/"])')) b.toggleAttribute('aria-disabled', on);
    if (on) {
      label.dataset.label = label.textContent ?? '';
      label.textContent = 'Opening…';
    } else {
      for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-label]'))) { b.textContent = b.dataset.label ?? ''; delete b.dataset.label; }
    }
  }

  // What went wrong is said in the section whose button was pressed.
  /** @param {Element | null} shelf */
  function clearStatus(shelf) {
    $('status').textContent = '';
    shelf?.append($('status'));
  }

  /** @param {File | undefined} file */
  async function open(file) {
    if (!file || opening) return;
    clearStatus($('upload-shelf'));
    busy(true);
    try {
      if (file.size > 1024 * 1024) throw new Error('That file is too large to be a puzzle.');
      const bytes = await file.arrayBuffer();
      const puzzle = isIpuz(file, bytes) ? parseIpuz(new TextDecoder().decode(bytes)) : parsePuz(bytes);
      const call = callOn(); // it goes on there
      const res = await fetch(`/api/rooms${call ? `?call=${call}` : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(puzzle),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Couldn’t open that puzzle.');
      if (!signal.aborted) go(`/r/${body.roomId}`);
    } catch (e) {
      $('status').textContent = /** @type {Error} */ (e).message;
      chooser.value = '';
      busy(false);
    }
  }

  // .ipuz is JSON; .puz is binary. Go by the contents when the name doesn't say.
  /** @param {File} file @param {ArrayBuffer} bytes */
  function isIpuz(file, bytes) {
    if (/\.ipuz$/i.test(file.name)) return true;
    if (/\.puz$/i.test(file.name)) return false;
    return /^\s*(\{|ipuz\()/.test(new TextDecoder().decode(bytes.slice(0, 64)));
  }

  opener.addEventListener('click', () => chooser.click());

  // ---------- the wordmark ----------

  // The wordmark plays like a word on the board: tap a square to move the tile
  // there, type over the letters, Backspace and the arrows as on the board.
  // Spelled out again it plays the solve's wave; any other nine-letter word
  // (words.txt) washes with a player's color, as a word another player finishes
  // does; a full word that isn't one shakes, as a wrong answer would; a few
  // words do more (eggs.mjs). Both load only once someone taps here. Leave it,
  // or let a word play out, and it's PALAVERED again. Its clue is the way in
  // too, and lit meanwhile. Nothing says there are words that do more until one
  // is found; from then on the end of the clue opens those found.
  {
    const mark = /** @type {HTMLElement} */ (document.querySelector('.wordmark'));
    const squares = [...mark.querySelectorAll('span')];
    const letters = squares.map((s) => /** @type {HTMLElement} */ (s.querySelector('b')));
    const WORD = letters.map((b) => b.textContent).join('');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    // The words that do more; eggs.mjs plays them.
    const EGGS = [
      'CROSSWIND', 'SCRAMBLED', 'BACKWARDS', 'NEWSPAPER',
      'THEMELESS', 'TEAMMATES', 'SPOTLIGHT', 'CLOCKWISE', 'AVALANCHE',
      'COUNTDOWN', 'CONGALINE', 'TICTACTOE', 'WHIRLPOOL', 'SHATTERED',
      'BLUEPRINT', 'HEARTBEAT', 'FIREFLIES', 'WINGDINGS',
      'GRIDLINES', 'CHRISTMAS', 'WOODBLOCK', 'AMBERGRIS',
      'CROSSWORD', 'WATERFALL', 'CATAMARAN',
    ];
    let at = 0, playing = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let waveTimer;
    /** @type {Promise<typeof import('./eggs.mjs')> | null} */
    let eggs = null;
    /** @type {Promise<void> | null} */
    let words = null;
    /** @type {Set<string> | null} */
    let dictionary = null;
    const loadEggs = () => (eggs ??= import('./eggs.mjs'));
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
    keys.setAttribute('aria-label', '1 Across: Talked and talked, 9 letters');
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
    const restore = () => { letters.forEach((b, i) => { b.textContent = WORD[i]; }); select(0); light(false); };

    // The words found in this browser, by another tab too.
    /** @type {string[]} */
    let found = [];
    const recall = () => {
      const kept = store.get('wordmark', {}).found ?? [];
      found = [...new Set([...kept, ...found])].filter((w) => EGGS.includes(w));
      more.hidden = !found.length;
    };
    recall();

    // The page moves down for the words found, and each plays again. A phone's
    // keyboard makes way for them.
    /** @param {boolean} on */
    async function showFinds(on) {
      if (on) {
        recall();
        hero.classList.add('open');
        await putKeyboardAway();
        if (!hero.classList.contains('open')) return; // pressed again meanwhile
      }
      const below = [...hero.parentElement?.children ?? []].filter((el) => el !== hero), top = (/** @type {Element} */ el) => el.getBoundingClientRect().top;
      const tops = below.map(top);
      if (on) {
        finds.replaceChildren(...found.map((w) => {
          const b = document.createElement('button'), row = document.createElement('span');
          b.type = 'button';
          b.setAttribute('aria-label', w[0] + w.slice(1).toLowerCase());
          row.append(...[...w].map((ch) => Object.assign(document.createElement('b'), { textContent: ch })));
          b.append(row);
          b.addEventListener('click', () => again(w));
          return b;
        }));
        // How many there are in all is only said once that's how many it is.
        const n = found.length;
        finds.append(Object.assign(document.createElement('p'), { textContent: n === EGGS.length ? `All ${n} found` : `${n} found` }));
      }
      finds.hidden = !on;
      hero.classList.toggle('open', on);
      more.setAttribute('aria-expanded', String(on));
      if (calm.matches) return;
      const moves = below.map((el, i) => el.animate([{ translate: `0 ${tops[i] - top(el)}px` }, { translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }));
      if (on) finds.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
      await Promise.all(moves.map((a) => a.finished.catch(() => {})));
    }
    /** @param {string} w */
    async function again(w) {
      if (playing) return;
      // CROSSWORD is typed into. By the keyboard, the place isn't to be lost.
      if (w === 'CROSSWORD' || finds.contains(document.activeElement)) enter();
      else if (document.activeElement !== keys) full = height();
      playing = true;
      await showFinds(false);
      scrollTo({ top: 0 });
      letters.forEach((b, i) => { b.textContent = w[i]; });
      play(w);
    }
    const replay = (/** @type {string} */ name, /** @type {number} */ ms) => {
      mark.classList.remove('wave', 'miss', 'taken');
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
      light(false);
      hero.classList.add('busy');
      if (hero.classList.contains('open')) await showFinds(false);
      found.push(w);
      recall();
      store.set('wordmark', { found });
      try {
        const loaded = loadEggs();
        await Promise.all([loaded, w === 'CROSSWORD' ? null : putKeyboardAway()]);
        await (await loaded).play(w, { mark, letters, word: WORD, calm: calm.matches });
      } catch { /* an egg that fails just ends */ }
      // Back to the wordmark, typed out again, the wave and all.
      hero.classList.remove('busy');
      light(document.activeElement === keys);
      for (let i = 0; i < squares.length; i++) {
        select(i);
        letters[i].textContent = WORD[i];
        if (!calm.matches) await new Promise((r) => setTimeout(r, 45));
      }
      select(0);
      wave();
      playing = false;
    }

    // A letter typed (or cleared) at the tile. Filling the last square is
    // answering: the word plays, if it's one; otherwise the wordmark shakes.
    /** @param {string} ch */
    function put(ch) {
      const last = at === squares.length - 1;
      const changed = letters[at].textContent !== ch;
      letters[at].textContent = ch;
      const w = word();
      if (!ch || w.length < squares.length) return;
      if (w === WORD) { if (changed) wave(); return; }
      if (EGGS.includes(w)) { if (changed) play(w); return; }
      if (dictionary?.has(w)) {
        if (!changed) return;
        const p = Math.floor(Math.random() * 8);
        mark.style.setProperty('--pc', `var(--p${p})`);
        mark.style.setProperty('--pc-tint', `var(--p${p}-tint)`);
        replay('taken', squares.length * 45 + 700);
        return;
      }
      if (last) replay('miss', 500);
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
    hero.addEventListener('focusout', (e) => { if (!playing && !hero.contains(/** @type {Node | null} */ (e.relatedTarget))) restore(); });
    hero.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || playing) return;
      if (hero.classList.contains('open')) showFinds(false);
      /** @type {HTMLElement} */ (document.activeElement).blur();
    });
    keys.addEventListener('focus', () => {
      if (!playing) light(true);
      loadEggs().catch(() => { eggs = null; });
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
  chooser.addEventListener('change', () => open(chooser.files?.[0]));

  // The whole page takes a dropped file, and only a file: dragging a room's row
  // (a link) or some text shows nothing and drops nowhere.
  let depth = 0;
  const dropping = (/** @type {boolean} */ on) => { $('dropzone').hidden = !on; };
  const files = (/** @type {DragEvent} */ e) => !!e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); depth++; dropping(true); }, { signal });
  addEventListener('dragleave', (e) => { if (!files(e)) return; if (--depth <= 0) { depth = 0; dropping(false); } }, { signal });
  // Cancelled either way, so the browser never handles a drop itself (Firefox
  // would follow a dropped link); 'none' refuses what isn't a file.
  addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none'; }, { signal });
  addEventListener('drop', (e) => {
    e.preventDefault();
    if (!files(e)) return;
    depth = 0;
    dropping(false);
    open(e.dataTransfer?.files[0]);
  }, { signal });

  // ---------- the daily puzzle ----------

  // { today, puzzles, more }; fetched below if it isn't in the page.
  let daily = dailyInPage();

  async function loadDaily() {
    try {
      daily = await fetchDaily();
    } catch {
      // Keep what was shown; files still open.
    }
    await settled();
    render();
  }

  // label is the element that will say Opening….
  /** @param {Listed} p @param {HTMLElement} label */
  async function play(p, label) {
    if (opening) return;
    clearStatus(label.closest('.shelf'));
    busy(true, label);
    try {
      const room = await openDaily(p, callOn());
      if (signal.aborted) return;
      const link = label.closest('a');
      if (link) link.href = room; // it's the room's now, for its picture to go there (trip.mjs)
      go(room);
    } catch (e) {
      $('status').textContent = /** @type {Error} */ (e).message;
      busy(false);
    }
  }

  // The newest of each kind, with the way to the rest once there are others.
  const newest = (/** @type {DailyKind} */ kind) => daily?.puzzles.find((p) => p.kind === kind);

  function renderDaily() {
    for (const kind of KINDS) {
      const p = newest(kind);
      $(`${kind}-shelf`).hidden = !p;
      // While one is opening, leave them be: it says so.
      if (!daily || !p || opening) continue;
      $(`${kind}-lead`).replaceChildren(dailyLead(p, daily.today, play, rooms()));
      $(`all-${kind}s`).hidden = daily.puzzles.filter((q) => q.kind === kind).length < 2;
    }
  }

  // ---------- your rooms ----------

  refresh();
  if (!daily) loadDaily();
  // Coming back with the Back button can restore this page without rerunning it.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    busy(false);
    refresh();
    loadDaily();
  }, { signal });
  addEventListener('storage', (e) => { if (e.key === 'xw.rooms') settled().then(render); }, { signal });

  // Draws the list from this browser's records, then again once each room has
  // said how it's doing now.
  async function refresh() {
    render();
    await refreshRooms();
    await settled();
    render();
  }

  // Unfinished rooms, latest first. The solved ones are on /my-puzzles, with these.
  function render() {
    // A daily puzzle shown above stands for its room, so that room isn't listed again.
    const all = rooms();
    const shown = new Set(KINDS.map(newest).filter((p) => p !== undefined).map((p) => stateFor(p, all).room?.id));
    const list = all.filter((r) => !shown.has(r.id));
    const active = list.filter((r) => !r.solved && !r.gone).sort((a, b) => b.seenAt - a.seenAt);
    const day = daily?.today ?? today();
    // Forgetting one is on /my-puzzles.
    $('mine').replaceChildren(...active.map((r) => roomRow(r, day)));
    // With only solved ones, its heading is the way to them.
    $('games-shelf').hidden = !list.length;
    $('games-shelf').classList.toggle('bare', !active.length);
    $('upload-shelf').hidden = false;
    renderDaily();
  }
}

begin(show);

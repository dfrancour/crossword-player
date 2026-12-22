// Where everyone else is: their initials riding along with their cursors, the
// outlines around their words, and their initials by the clues they're on.
// Each is kept per player, so it glides instead of being redrawn. Colors alone
// aren't unique: a returning player keeps theirs even if it's been handed out
// since.

import { initials, paint } from './common.mjs';
import { setText } from './page.mjs';

/**
 * @import { Word } from '../core/format.mjs'
 * @import { SnapshotPlayer } from '../core/protocol.mjs'
 * @import { Now } from './page.mjs'
 */

const HERE_MAX = 3; // on a clue: past this many, the last counts the rest
const FLAGS_MAX = 4; // and on a square
const GONE_MS = 260; // an outline closing up (style.css)
const SVG = 'http://www.w3.org/2000/svg';

/** @type {<K, V>(map: Map<K, V[]>, key: K, item: V) => void} */
const addTo = (map, key, item) => { map.set(key, [...(map.get(key) ?? []), item]); };

// The part of the line round a word that's a player's: it's a hundred long,
// whatever the word.
/** @param {SVGSVGElement} box @param {number} length @param {number} from */
function share(box, length, from) {
  const line = /** @type {SVGRectElement} */ (box.firstChild);
  line.style.strokeDasharray = `${length} ${100 - length}`;
  line.style.strokeDashoffset = String(-from);
}

// A new one starts with no length, at the end.
function outline() {
  const svg = document.createElementNS(SVG, 'svg');
  const line = document.createElementNS(SVG, 'rect');
  line.setAttribute('pathLength', '100');
  svg.append(line);
  share(svg, 0, 100);
  return svg;
}

/**
 * @param {object} how
 * @param {HTMLElement} how.board
 * @param {HTMLElement[]} how.lists        the lists of clues, beside the board and in the phone's sheet
 * @param {Map<number, HTMLElement[]>} how.clueEls  each word's clue in those
 * @param {Now} how.now
 */
export function createPartners({ board, lists, clueEls, now }) {
  /** @type {Map<string, HTMLElement>} */
  const flagEls = new Map();    // player -> badge riding on their cursor
  /** @type {Map<string, SVGSVGElement>} */
  const wordEls = new Map();    // player -> outline around the word they're in
  /** @type {Set<SVGSVGElement>} */
  const fresh = new Set();      // those of them not seen yet
  /** @type {Map<string, { key: string, els: HTMLElement[] }>} */
  const hereEls = new Map();    // player -> badges by the clue they're on, one in each list

  /** @param {HTMLElement | SVGSVGElement} el @param {string} className */
  function ride(el, className) {
    el.setAttribute('class', className);
    el.setAttribute('aria-hidden', 'true');
    board.append(el);
  }

  // On the board. An outline in their color goes around their word: fill is
  // kept for the player's own word, so another's never reads as theirs, and
  // shows on top of it. Everyone on the same word shares one outline, in equal
  // lengths of their colors that slide to make room, and more than four on a
  // square are three and a count. Once solved, the board shows who filled each
  // square, so the player's own word drops its fill for an outline like
  // everyone else's.
  function flags() {
    const { snap } = now;
    const live = new Set();
    /** @type {Map<string, { el: HTMLElement, p: SnapshotPlayer }[]>} */
    const onSquare = new Map();   // the badges on each square
    /** @type {Map<Word, SVGSVGElement[]>} */
    const onWord = new Map();     // and the outlines around each word
    for (const p of snap?.players ?? []) {
      const cursor = p.you ? snap?.solved && now.cur : p.cursor;
      if (!cursor) continue;
      const id = `${p.color} ${p.name}`;
      live.add(id);
      if (!p.you) {
        let el = flagEls.get(id);
        if (!el) {
          el = document.createElement('span');
          ride(el, 'flag');
          flagEls.set(id, el);
        }
        paint(el, p.color);
        el.style.setProperty('--x', String(cursor.x));
        el.style.setProperty('--y', String(cursor.y));
        addTo(onSquare, `${cursor.x},${cursor.y}`, { el, p });
      }

      const w = now.wordOf(cursor.x, cursor.y, cursor.dir);
      let box = wordEls.get(id);
      if (!box) {
        box = outline();
        ride(box, 'pword');
        wordEls.set(id, box);
        fresh.add(box);
      }
      box.toggleAttribute('hidden', !w);
      if (!w) continue;
      const [x0, y0] = w.cells[0];
      const [x1, y1] = w.cells[w.cells.length - 1];
      addTo(onWord, w, box);
      paint(box, p.color);
      box.style.setProperty('--x', String(x0));
      box.style.setProperty('--y', String(y0));
      box.style.setProperty('--cols', String(x1 - x0 + 1));
      box.style.setProperty('--rows', String(y1 - y0 + 1));
    }
    for (const on of onSquare.values()) on.forEach(({ el, p }, k) => {
      const last = FLAGS_MAX - 1, rest = on.length > FLAGS_MAX && k === last ? on.length - last : 0;
      setText(el, rest ? `+${rest}` : initials(p.name));
      el.classList.toggle('rest', !!rest);
      el.hidden = on.length > FLAGS_MAX && k > last;
      el.style.setProperty('--k', String(Math.min(k, last)));
      el.style.setProperty('--n', String(Math.min(on.length, FLAGS_MAX)));
    });
    for (const on of onWord.values()) on.forEach((box, i) => {
      box.classList.toggle('shared', on.length > 1);
      // Laid out as it starts, so it's seen to grow from there.
      if (fresh.delete(box)) box.getBoundingClientRect();
      share(box, 100 / on.length, (100 * i) / on.length);
    });
    for (const [id, el] of flagEls) if (!live.has(id)) { el.remove(); flagEls.delete(id); }
    for (const [id, el] of wordEls) if (!live.has(id)) {
      // The others close up over the length they had.
      share(el, 0, 100);
      el.classList.add('gone');
      setTimeout(() => el.remove(), GONE_MS);
      wordEls.delete(id);
    }
  }

  // By the clues, in the main lists and the phone's sheet. Nothing scrolls for
  // them. None while the clues are hidden: where someone is would say something
  // about the grid. again: the clues have moved under them.
  function here(again = false) {
    const { snap } = now;
    /** @type {Map<Word, SnapshotPlayer[]>} */
    const on = new Map();
    if (now.lit) for (const p of snap?.players ?? []) {
      const w = !p.you && p.cursor && now.wordOf(p.cursor.x, p.cursor.y, p.cursor.dir);
      if (w) addTo(on, w, p);
    }
    const live = new Set();
    for (const [w, people] of on) people.forEach((p, k) => {
      const lis = clueEls.get(w.i) ?? [];
      // One for each list, so someone who turns a corner leaves one and joins the other.
      const id = `${p.color} ${p.name} ${w.dir}`;
      live.add(id);
      let at = hereEls.get(id);
      if (!at) {
        at = { key: '', els: lis.map((li) => {
          const el = document.createElement('span');
          el.className = 'here';
          el.setAttribute('aria-hidden', 'true');
          li.parentElement?.append(el);
          return el;
        }) };
        hereEls.set(id, at);
      }
      const rest = people.length > HERE_MAX && k === HERE_MAX - 1 ? people.length - k : 0;
      const key = [w.i, k, rest, k < HERE_MAX, initials(p.name)].join();
      if (key === at.key && !again) return;
      const first = !at.key;
      at.key = key;
      at.els.forEach((el, n) => {
        paint(el, p.color);
        el.textContent = rest ? `+${rest}` : initials(p.name);
        el.classList.toggle('rest', !!rest);
        el.hidden = k >= HERE_MAX;
        el.style.transition = again || first ? 'none' : '';
        el.style.translate = `${-13 * k}px ${lis[n].offsetTop}px`;
      });
    });
    for (const [id, at] of hereEls) {
      if (live.has(id)) continue;
      for (const el of at.els) el.remove();
      hereEls.delete(id);
    }
  }

  // Clues that wrap anew, a list that comes into view, or the page's own font
  // coming late move the clues under the badges.
  const moved = new ResizeObserver(() => here(true));
  for (const list of lists) moved.observe(list);
  document.fonts?.ready.then(() => here(true));

  return { flags, here };
}

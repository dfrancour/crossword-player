// Where everyone else is: their initials riding along with their cursors, the
// outlines around their words, and their initials by the clues they're on.
// Each is kept per player, so it glides instead of being redrawn. Colors alone
// aren't unique: a returning player keeps theirs even if it's been handed out
// since.

import { initials, paint } from './common.mjs';
import { stretchesOf } from './kinds.mjs';
import { setHidden, setText } from './page.mjs';

/**
 * @import { Square, Word } from '../core/format.mjs'
 * @import { SnapshotPlayer } from '../core/protocol.mjs'
 * @import { Row } from './acrostic-row.mjs'
 * @import { Now } from './page.mjs'
 */

const HERE_MAX = 3; // on a clue: past this many, the last counts the rest
const FLAGS_MAX = 4; // and on a square
const WHOLE_MAX = 3; // others in the room: past this many, a scattered word is outlined only where they are
const GONE_MS = 260; // an outline closing up (board.css)
const SVG = 'http://www.w3.org/2000/svg';

/** @type {<K, V>(map: Map<K, V[]>, key: K, item: V) => void} */
const addTo = (map, key, item) => { map.set(key, [...(map.get(key) ?? []), item]); };

// What each badge and outline was last given, so it's given only what's new:
// with a room full of people this runs for every move any of them makes.
/** @type {WeakMap<Element, Map<string, string | number | null>>} */
const given = new WeakMap();
/** @type {(el: Element, name: string, value: string | number | null) => boolean} */
function isNew(el, name, value) {
  const had = given.get(el) ?? new Map();
  given.set(el, had);
  if (had.get(name) === value) return false;
  had.set(name, value);
  return true;
}
/** @type {(el: HTMLElement | SVGSVGElement, name: string, value: number) => void} */
const put = (el, name, value) => { if (isNew(el, name, value)) el.style.setProperty(name, String(value)); };
/** @type {(el: HTMLElement | SVGSVGElement, by: string | null) => void} */
const color = (el, by) => { if (isNew(el, 'color', by)) paint(el, by); };

// The part of the line round a word that's a player's: it's a hundred long,
// whatever the word.
/** @param {SVGSVGElement} box @param {number} length @param {number} from */
function share(box, length, from) {
  if (!isNew(box, 'share', `${length} ${from}`)) return;
  const line = /** @type {SVGRectElement} */ (box.firstChild);
  line.style.strokeDasharray = `${length} ${100 - length}`;
  line.style.strokeDashoffset = String(-from);
  // Square ends fill the corner the line starts and ends at. None has none.
  line.style.strokeLinecap = length ? 'square' : 'butt';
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
 * @param {Row | null} how.row             the acrostic's
 * @param {HTMLElement[]} how.lists        the lists of clues, beside the board and in the phone's sheet
 * @param {Map<number, HTMLElement[]>} how.clueEls  each word's clue in those
 * @param {Now} how.now
 */
export function createPartners({ board, row, lists, clueEls, now }) {
  /** @type {Map<string, HTMLElement>} */
  const flagEls = new Map();    // player -> badge riding on their cursor
  /** @type {Map<string, SVGSVGElement>} */
  const wordEls = new Map();    // player -> outline around the word they're in, or player and part
  /** @type {Set<SVGSVGElement>} */
  const fresh = new Set();      // those of them not seen yet
  /** @type {Map<string, { key: string, els: HTMLElement[] }>} */
  const hereEls = new Map();    // player -> badges by the clue they're on, one in each list

  /** @param {HTMLElement} where @param {HTMLElement | SVGSVGElement} el @param {string} className */
  function ride(where, el, className) {
    el.setAttribute('class', className);
    el.setAttribute('aria-hidden', 'true');
    where.append(el);
  }

  // On the board. An outline in their color goes around their word, or around
  // each stretch of it where its squares are here and there. With more than a
  // few people in, those would be boxes all over the board, and each is
  // outlined only in the stretch they're at; and so is everyone else once it's
  // solved, when the board is a picture of who solved what. Fill is kept for
  // the player's own word, so another's never reads as theirs, and shows on top
  // of it. Everyone on the same word shares its outline: a word in one piece in
  // equal lengths of their colors, which slide to make room, and one in several
  // a stretch each, as dashes round single squares wouldn't read. More than
  // four on a square are three and a count. Someone on the acrostic is on its
  // row instead. Once solved, the board shows who filled each square, so the
  // player's own word drops its fill for an outline like everyone else's.
  function flags() {
    const { snap } = now;
    const live = new Set();
    /** @type {Map<string, { el: HTMLElement, p: SnapshotPlayer }[]>} */
    const onSquare = new Map();   // the badges on each square
    /** @type {Map<string, { box: SVGSVGElement, at: boolean, k: number | null }[]>} */
    const onPart = new Map();     // and the outlines around each word, or each part of a scattered one (its kth)
    const crowd = (snap?.players ?? []).filter((p) => !p.you && p.cursor).length > WHOLE_MAX;
    for (const p of snap?.players ?? []) {
      const cursor = p.you ? snap?.solved && now.cur : p.cursor;
      if (!cursor) continue;
      const w = now.wordOf(cursor.x, cursor.y, cursor.dir);
      const inRow = !!row && w === row.word, where = inRow ? row.el : board;
      const id = `${p.color} ${p.name}${inRow ? ' row' : ''}`;
      if (!p.you) {
        live.add(id);
        let el = flagEls.get(id);
        if (!el) {
          el = document.createElement('span');
          ride(where, el, 'flag');
          flagEls.set(id, el);
        }
        const { x, y } = inRow ? row.spot([cursor.x, cursor.y]) : cursor;
        color(el, p.color);
        put(el, '--x', x);
        put(el, '--y', y);
        addTo(onSquare, `${inRow} ${x},${y}`, { el, p });
      }

      const at = (/** @type {Square[]} */ cells) => cells.some(([x, y]) => x === cursor.x && y === cursor.y);
      const all = w && !inRow ? stretchesOf(w) : [];
      const mine = all.filter((cells) => p.you || at(cells) || !(crowd || snap?.solved));
      const parts = inRow ? row.stretches : mine.map((cells) => {
        const [x0, y0] = cells[0], [x1, y1] = cells[cells.length - 1];
        return { x: x0, y: y0, cols: x1 - x0 + 1, rows: y1 - y0 + 1 };
      });
      // One outline is theirs from word to word, and glides. The parts of a
      // scattered one have nowhere to glide to: they're there, or gone.
      parts.forEach((part, k) => {
        const key = parts.length > 1 ? `${id} ${w?.i} ${k}` : `${id} word`; // not the badge's, which stays
        live.add(key);
        let box = wordEls.get(key);
        if (!box) {
          box = outline();
          ride(where, box, parts.length > 1 ? 'pword part' : 'pword');
          wordEls.set(key, box);
          if (parts.length === 1) fresh.add(box);
        }
        box.classList.toggle('mine', !!p.you);
        color(box, p.color);
        for (const [name, value] of Object.entries(part)) put(box, `--${name}`, value);
        addTo(onPart, `${w?.i} ${part.x},${part.y}`, { box, at: !!mine[k] && at(mine[k]), k: all.length > 1 ? all.indexOf(mine[k]) : null });
      });
    }
    for (const on of onSquare.values()) on.forEach(({ el, p }, k) => {
      const last = FLAGS_MAX - 1, rest = on.length > FLAGS_MAX && k === last ? on.length - last : 0;
      setText(el, rest ? `+${rest}` : initials(p.name));
      el.classList.toggle('rest', !!rest);
      setHidden(el, on.length > FLAGS_MAX && k > last);
      put(el, '--k', Math.min(k, last));
      put(el, '--n', Math.min(on.length, FLAGS_MAX));
    });
    for (const on of onPart.values()) {
      // One stretch of several is one player's: whoever is there, or else
      // they take turns through the word.
      const there = on.filter((p) => p.at), whose = there.length ? there : on, { k } = on[0];
      const one = k === null ? null : whose[k % whose.length];
      on.forEach((p, i) => {
        const { box } = p;
        box.classList.toggle('shared', on.length > 1 && !one);
        // Laid out as it starts, so it's seen to grow from there.
        if (fresh.delete(box)) box.getBoundingClientRect();
        if (one) share(box, p === one ? 100 : 0, 0);
        else share(box, 100 / on.length, (100 * i) / on.length);
      });
    }
    for (const [id, el] of flagEls) if (!live.has(id)) { el.remove(); flagEls.delete(id); }
    for (const [id, el] of wordEls) if (!live.has(id)) {
      wordEls.delete(id);
      if (el.matches('.part')) { el.remove(); continue; }
      // The others close up over the length they had.
      share(el, 0, 100);
      el.classList.add('gone');
      setTimeout(() => el.remove(), GONE_MS);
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
    // Those that change: where their clues are is read for all of them before
    // any is written, or each would lay the page out again.
    /** @type {{ at: { els: HTMLElement[] }, first: boolean, p: SnapshotPlayer, k: number, rest: number, to: { list: HTMLElement | null, x: number, y: number }[] }[]} */
    const moves = [];
    for (const [w, people] of on) people.forEach((p, k) => {
      const lis = clueEls.get(w.i) ?? [];
      // One for each list, so someone who turns a corner leaves one and joins the other.
      const id = `${p.color} ${p.name} ${w.dir}`;
      live.add(id);
      const had = hereEls.get(id), rest = people.length > HERE_MAX && k === HERE_MAX - 1 ? people.length - k : 0;
      const key = [w.i, k, rest, k < HERE_MAX, initials(p.name)].join();
      if (key === had?.key && !again) return;
      const at = had ?? { key, els: lis.map(() => {
        const el = document.createElement('span');
        el.className = 'here';
        el.setAttribute('aria-hidden', 'true');
        return el;
      }) };
      at.key = key;
      hereEls.set(id, at);
      moves.push({ at, first: !had, p, k, rest, to: lis.map((li) => {
        // An acrostic's list may be in two columns, the first clue in the first.
        const first = /** @type {HTMLElement} */ (li.parentElement?.querySelector('li'));
        return { list: li.parentElement, x: li.offsetLeft - first.offsetLeft, y: li.offsetTop };
      }) });
    });
    for (const { at, first, p, k, rest, to } of moves) at.els.forEach((el, n) => {
      paint(el, p.color);
      el.textContent = rest ? `+${rest}` : initials(p.name);
      el.classList.toggle('rest', !!rest);
      el.hidden = k >= HERE_MAX;
      el.style.transition = again || first ? 'none' : '';
      el.style.translate = `calc(${to[n].x}px - ${k} * var(--step, 13px)) calc(${to[n].y}px + ${k} * var(--down, 0px))`;
      if (first) to[n].list?.append(el);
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
  // The row goes onto two lines, or back onto one.
  if (row) new ResizeObserver(flags).observe(row.el);

  return { flags, here };
}

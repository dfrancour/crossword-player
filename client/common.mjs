// Shared by the home page and the player: what this browser remembers, the
// theme, time formatting and players' colors.

import { BLOCK, FILLED } from '../core/grid.mjs';
import { COLORS } from '../core/room.mjs';

/** @import { Solved } from '../core/protocol.mjs' */

export const store = {
  /**
   * @param {string} k
   * @param {any} d
   * @returns {any}
   */
  get(k, d) { try { const v = localStorage.getItem(`xw.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  /**
   * @param {string} k
   * @param {unknown} v
   */
  set(k, v) { try { localStorage.setItem(`xw.${k}`, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

// This browser's player: a random id, so two people with the same name are still
// two players. It opens a socket as them, so only the server ever gets it.
/** @returns {string} */
export function playerId() {
  player ??= store.get('player', null);
  if (!player) {
    player = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('player', player);
  }
  return player;
}
/** @type {string | null} */
let player = null; // where nothing can be stored, the page's

export function applyTheme(theme = store.get('theme', 'system')) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** @param {number} s */
export function fmtTime(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

// The share of a progress grid's open squares that are filled, 0 to 1.
/** @param {unknown} grid */
export function progress(grid) {
  if (typeof grid !== 'string') return 0;
  const open = [...grid].filter((ch) => ch !== BLOCK);
  return open.length ? open.filter((ch) => ch === FILLED).length / open.length : 0;
}

// ---------- rooms this browser has played ----------
//
// { id, title, author, w, h,
//   daily,       the date of the daily puzzle it was opened for, or null
//   grid,        progressGrid() from core/grid.mjs
//   elapsedMs, paused, solved,             as in the room's state, paused as this browser last saw it
//   with,        names of the other people seen in the room
//   openedAt, seenAt,                      ms; seenAt is the last time this browser was in the room
//   doneShown,   solved.at of the solve whose summary was shown
//   played,      this browser's player solved squares in it
//   own,         once solved, who solved each square, from owners() below
//   gone }       the room has expired; kept only for solved puzzles
/**
 * @typedef {object} RoomRecord
 * @property {string} id
 * @property {string} [title]
 * @property {string} [author]
 * @property {number} w
 * @property {number} h
 * @property {string | null} [daily]
 * @property {string} [grid]
 * @property {number} [elapsedMs]
 * @property {boolean} [paused]
 * @property {any} [solved]  a Solved, as stored by whichever version of the page
 * @property {string[]} [with]
 * @property {number} openedAt
 * @property {number} seenAt
 * @property {number} [doneShown]
 * @property {boolean} [played]
 * @property {string} [own]
 * @property {boolean} [gone]
 */

const MAX_ROOMS = 30;

/** @returns {RoomRecord[]} */
export function rooms() {
  const list = store.get('rooms', []);
  return Array.isArray(list) ? list.filter((r) => r && typeof r.id === 'string') : [];
}

/**
 * @param {string} id
 * @param {Partial<RoomRecord>} fields  w and h too, the first time
 * @returns {RoomRecord}
 */
export function saveRoom(id, fields) {
  const list = rooms();
  const old = list.find((r) => r.id === id);
  const room = /** @type {RoomRecord} */ ({ openedAt: Date.now(), seenAt: Date.now(), ...old, ...fields, id });
  const all = [room, ...list.filter((r) => r !== old)].sort((a, b) => b.seenAt - a.seenAt);
  store.set('rooms', all.slice(0, MAX_ROOMS));
  return room;
}

// The records of this browser's player, from the solves they played in:
// the highest score on a full-size grid, and the fastest solve without
// reveals of each kind of puzzle (its difficulty and size). Each remembers
// the room that set it and what it beat, so that solve can show it again; a
// first solve sets a record without beating one.
//   { score: { n, id, beat }, fastest: { [kind]: { s, id, beat } } }
// They outlast the rooms list, which keeps only the latest rooms.
/**
 * @param {string | null | undefined} difficulty
 * @param {number} w
 * @param {number} h
 */
export function puzzleKind(difficulty, w, h) {
  return `${difficulty ?? ''}:${w}x${h}`;
}

// A grid big enough for the high score: a mini's is too easy to run up.
export const fullSize = (/** @type {number} */ w, /** @type {number} */ h) => w >= 15 && h >= 15;

// played: whether this browser's player was in the solve. If not, the
// records are only read.
/**
 * @param {string} id
 * @param {Solved} solved
 * @param {{ w: number, h: number, played: boolean }} room
 */
export function noteRecords(id, solved, { w, h, played }) {
  const kind = puzzleKind(solved.difficulty, w, h);
  let rec = store.get('records', null);
  if (!rec || typeof rec !== 'object') {
    // The first time: from the solves this browser still remembers.
    rec = { fastest: {} };
    for (const r of rooms()) {
      if (r.id !== id && r.solved && r.played) setRecords(rec, r.id, r.solved, r, false);
    }
  }
  rec.fastest ??= {};
  if (played) setRecords(rec, id, solved, { w, h }, true);
  store.set('records', rec);
  return { score: rec.score ?? null, fastest: rec.fastest[kind] ?? null };
}

/**
 * @param {any} rec
 * @param {string} id
 * @param {any} s  a Solved, perhaps from storage
 * @param {{ w: number, h: number }} size
 * @param {boolean} beats
 */
function setRecords(rec, id, s, { w, h }, beats) {
  const kind = puzzleKind(s.difficulty, w, h);
  const score = rec.score;
  if (fullSize(w, h) && Number.isFinite(s.score) && score?.id !== id && !(score?.n >= s.score)) {
    rec.score = { n: s.score, id, beat: beats ? score?.n ?? null : null };
  }
  const fast = rec.fastest[kind];
  if (!s.revealedSquares && Number.isFinite(s.seconds) && fast?.id !== id && !(fast?.s <= s.seconds)) {
    rec.fastest[kind] = { s: s.seconds, id, beat: beats ? fast?.s ?? null : null };
  }
}

// Scores of the recent full-size solves this browser's player was in,
// oldest first, but for the room given.
/**
 * @param {string} id
 * @param {number} n
 */
export function recentScores(id, n) {
  return rooms()
    .filter((r) => r.id !== id && r.played && fullSize(r.w, r.h) && Number.isFinite(r.solved?.score))
    .sort((a, b) => a.solved.at - b.solved.at)
    .slice(-n)
    .map((r) => r.solved.score);
}

/** @param {string} id */
export function forgetRoom(id) {
  store.set('rooms', rooms().filter((r) => r.id !== id));
}

// A player's color as CSS: its theme's version from style.css. Anything not
// in the palette (an older room's chat) is drawn as given.
/** @param {string} color */
function playerColor(color) {
  const i = COLORS.indexOf(color);
  return i < 0 ? color : `var(--p${i})`;
}

// Who solved each square of a solved grid, row by row: the number of their
// color, or '-' for a block and a square nobody solved. Kept so the lists can
// draw the solve after its room has gone.
/** @param {readonly (readonly ({ by?: string | null } | null)[])[]} cells */
export function owners(cells) {
  return cells.flat().map((c) => {
    const i = c?.by ? COLORS.indexOf(c.by) : -1;
    return i < 0 ? '-' : String(i);
  }).join('');
}

// What a player's badge says.
/** @param {string} name */
export function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('') || '?';
}

// Colors an element and what's inside it for a player: --pc, their color, and
// --pc-tint, what it is behind text (or another name's pair, such as --me and
// --me-tint). No color takes them off.
/**
 * @param {HTMLElement | SVGElement} el
 * @param {string | null | undefined} color
 */
export function paint(el, color, name = 'pc') {
  const i = COLORS.indexOf(color ?? '');
  // An empty value takes the property off.
  el.style.setProperty(`--${name}`, color ? playerColor(color) : '');
  el.style.setProperty(`--${name}-tint`, i < 0 ? '' : `var(--p${i}-tint)`);
}

// Shared by the home page and the player: what this browser remembers, the
// theme, time formatting and players' colors.

import { BLOCK, FILLED } from '../core/grid.mjs';
import { COLORS } from '../core/players.mjs';

/**
 * @import { Kind } from '../core/format.mjs'
 * @import { Solved } from '../core/protocol.mjs'
 */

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

// ---------- asking the site for something ----------

// Whether there's no connection, as far as the page can tell: the browser says
// so, or the page had to come from the device (sw.js) and nothing has come since.
const { dataset } = globalThis.document?.documentElement ?? { dataset: {} };
export const cutOff = () => navigator.onLine === false || 'kept' in dataset;
// The site's own error, or Cloudflare's for it: that it's had too many requests, say.
export const inTrouble = (/** @type {number} */ status) => status >= 500 || status === 429;
// Something has come after all: an answer, and not that the site is in trouble.
/** @param {Response} res */
export function reached(res) {
  if (!('kept' in dataset) || inTrouble(res.status)) return;
  delete dataset.kept;
  dispatchEvent(new Event('online'));
}

// A fetch of what the page can't go on without, and its JSON, or null for an
// answer that isn't any. If it can't get there or takes longer than ms, it throws
// an Error to show: what the browser says of that isn't for people.
/**
 * @param {string} url
 * @param {number} ms
 * @param {RequestInit} [init]
 * @returns {Promise<{ status: number, ok: boolean, body: any }>}
 */
export async function ask(url, ms, init) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    const text = await res.text();
    reached(res);
    let body = null;
    try { body = JSON.parse(text); } catch { /* not from the site itself */ }
    return { status: res.status, ok: res.ok && body !== null, body };
  } catch {
    throw new Unreachable('Can’t reach Palavered. Check your connection.');
  }
}
export class Unreachable extends Error {}
export const LOAD_MS = 10_000; // to load something
export const OPEN_MS = 30_000; // to open a room: a file can take a while to send

// ---------- rooms this browser has played ----------
//
// { id, title, author, w, h,
//   kind,        what kind of puzzle it is: none for a crossword from before there were others
//   clues,       how many an acrostic has, for the size of its board
//   daily,       the date of the daily puzzle it was opened for, or null
//   grid,        progressGrid() from core/grid.mjs
//   elapsedMs, paused, solved,             as in the room's state, paused as this browser last saw it
//   with,        names of the other people seen in the room
//   openedAt, seenAt,                      ms; seenAt is the last time this browser was in the room
//   doneShown,   solved.at of the solve whose summary was shown
//   played,      this browser's player solved squares in it
//   own,         once solved, who solved each square, from owners() below
//   here, gone } where it is: see whereIs below
/**
 * @typedef {object} RoomRecord
 * @property {string} id
 * @property {string} [title]
 * @property {string} [author]
 * @property {number} w
 * @property {number} h
 * @property {Kind} [kind]
 * @property {number} [clues]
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
 * @property {boolean} [here]
 * @property {boolean} [gone]
 */

// Where one is: in its room; on this device, with no room (device.mjs); or gone,
// its room expired, and kept only for a solved puzzle or while the board can still
// be looked at (device.mjs, seenHere).
/** @typedef {'room' | 'device' | 'gone'} Where */
/** @param {Pick<RoomRecord, 'here' | 'gone'>} room @returns {Where} */
export const whereIs = ({ here, gone }) => (here ? 'device' : gone ? 'gone' : 'room');
// The fields that say so. One on this device is gone too, as it has no room: a page
// from before there were any asks for the room of any that isn't, and forgets it
// when there's none.
/** @param {Where} where */
export const isAt = (where) => ({ here: where === 'device', gone: where !== 'room' });

// Over half a year of a crossword and an acrostic a day. The whole list is read
// and written at once (about 1 ms for this many), and the browser keeps 5 MB.
const MAX_ROOMS = 400;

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
// first solve sets a record without beating one. An acrostic's are apart from
// crosswords', and all in one: no two are the same shape.
//   { score: { n, id, beat }, acrostic: the same, fastest: { [sort]: { s, id, beat } } }
// They outlast the rooms list, which keeps only the latest rooms.
/** @typedef {{ w: number, h: number, kind?: Kind }} Size */
/**
 * @param {string | null | undefined} difficulty
 * @param {Size} size
 */
function sortOf(difficulty, { w, h, kind }) {
  return kind === 'acrostic' ? kind : `${difficulty ?? ''}:${w}x${h}`;
}
/** @type {(size: Size) => 'score' | 'acrostic'} */
const scoreOf = ({ kind }) => (kind === 'acrostic' ? kind : 'score');

// A grid big enough for the high score: a mini's is too easy to run up.
/** @param {Size} size */
export const fullSize = ({ w, h, kind }) => (kind === 'acrostic' ? w * h >= 150 : w >= 15 && h >= 15);

// A crossword's size, as people say it. An acrostic's grid is only as its
// quotation wraps, so it has none to say.
/** @param {Size} size */
export const sizeOf = ({ w, h, kind }) => (kind === 'acrostic' ? '' : `${w}×${h}`);

// played: whether this browser's player was in the solve. If not, the
// records are only read.
/**
 * @param {string} id
 * @param {Solved} solved
 * @param {Size & { played: boolean }} room
 */
export function noteRecords(id, solved, { played, ...size }) {
  let rec = store.get('records', null);
  if (!rec || typeof rec !== 'object') {
    // The first time: from the solves this browser still remembers.
    rec = { fastest: {} };
    for (const r of rooms()) {
      if (r.id !== id && r.solved && r.played) setRecords(rec, r.id, r.solved, r, false);
    }
  }
  rec.fastest ??= {};
  if (played) setRecords(rec, id, solved, size, true);
  store.set('records', rec);
  return { score: rec[scoreOf(size)] ?? null, fastest: rec.fastest[sortOf(solved.difficulty, size)] ?? null };
}

/**
 * @param {any} rec
 * @param {string} id
 * @param {any} s  a Solved, perhaps from storage
 * @param {Size} size
 * @param {boolean} beats
 */
function setRecords(rec, id, s, size, beats) {
  const sort = sortOf(s.difficulty, size), high = scoreOf(size);
  const score = rec[high];
  if (fullSize(size) && Number.isFinite(s.score) && score?.id !== id && !(score?.n >= s.score)) {
    rec[high] = { n: s.score, id, beat: beats ? score?.n ?? null : null };
  }
  const fast = rec.fastest[sort];
  if (!s.revealedSquares && Number.isFinite(s.seconds) && fast?.id !== id && !(fast?.s <= s.seconds)) {
    rec.fastest[sort] = { s: s.seconds, id, beat: beats ? fast?.s ?? null : null };
  }
}

// What this browser kept at the site's old address (moved.mjs), put with what
// it has here: its rooms, each as it was last seen, and the better of the
// records. Who the player is comes only to a browser that's new here.
/** @param {any} from  as move.mjs sends it */
export function takeIn(from) {
  if (typeof from.player === 'string' && !store.get('player', null)) store.set('player', from.player);
  for (const k of ['name', 'theme', 'callAt']) if (from[k] && !store.get(k, null)) store.set(k, from[k]);

  /** @type {Map<string, RoomRecord>} */
  const all = new Map(rooms().map((r) => [r.id, r]));
  for (const r of Array.isArray(from.rooms) ? from.rooms : []) {
    if (typeof r?.id === 'string' && !(/** @type {RoomRecord} */ (all.get(r.id))?.seenAt >= r.seenAt)) all.set(r.id, r);
  }
  const list = [...all.values()].sort((a, b) => b.seenAt - a.seenAt);
  store.set('rooms', list.slice(0, MAX_ROOMS));

  // With none in either place they're made from the rooms when there's a solve
  // to compare (noteRecords); with some in one, the other's rooms still count.
  const rec = store.get('records', null) ?? from.records;
  if (rec && typeof rec === 'object') {
    rec.fastest ??= {};
    const theirs = from.records ?? {};
    for (const k of ['score', 'acrostic']) if (theirs[k] && !(rec[k]?.n >= theirs[k].n)) rec[k] = theirs[k];
    for (const [k, fast] of Object.entries(theirs.fastest ?? {})) if (!(rec.fastest[k]?.s <= fast.s)) rec.fastest[k] = fast;
    for (const r of list) if (r.solved && r.played) setRecords(rec, r.id, r.solved, r, false);
    store.set('records', rec);
  }
  store.set('moved', from.at);
}

// Scores of the recent full-size solves of a kind this browser's player was in,
// oldest first, but for the room given.
/**
 * @param {string} id
 * @param {number} n
 * @param {Kind} [kind]
 */
export function recentScores(id, n, kind) {
  return rooms()
    .filter((r) => r.id !== id && r.played && scoreOf(r) === scoreOf({ ...r, kind }) && fullSize(r) && Number.isFinite(r.solved?.score))
    .sort((a, b) => a.solved.at - b.solved.at)
    .slice(-n)
    .map((r) => r.solved.score);
}

/** @param {string} id */
export function forgetRoom(id) {
  store.set('rooms', rooms().filter((r) => r.id !== id));
}

// A player's color as CSS: its theme's version from base.css. Anything not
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

// Colors an element and what's inside it for a player, by the names of
// docs/player-colors.md: --pc, their color, --pc-line, --pc-tint and --pc-rim
// (or another name's, such as --own). No color takes them off.
/**
 * @param {HTMLElement | SVGElement} el
 * @param {string | null | undefined} color
 */
export function paint(el, color, name = 'pc') {
  const i = COLORS.indexOf(color ?? '');
  // An empty value takes the property off.
  el.style.setProperty(`--${name}`, color ? playerColor(color) : '');
  el.style.setProperty(`--${name}-line`, i < 0 ? color ?? '' : `var(--p${i}-line)`);
  for (const shade of ['tint', 'rim']) el.style.setProperty(`--${name}-${shade}`, i < 0 ? '' : `var(--p${i}-${shade})`);
}

// What's kept on the device: puzzles to start on with no connection, the games
// started here, and the rooms it has been in as they were last seen. Only the
// installed app fills it (offline.mjs), but for the games: one can be started in
// any browser that sockets are blocked in. In IndexedDB, as
// localStorage is small, and holds the list of rooms (common.mjs).
//
// A game here has no room on the server: it's run by the page (solo.mjs) till
// its player invites someone, and then it goes there and is here no more.

import { LOAD_MS, Unreachable, ask, cutOff, forgetRoom, isAt, playerId, rooms, saveRoom, store, whereIs } from './common.mjs';
import { trySocket } from './socket.mjs';

/**
 * @import { Puzzle, PublicPuzzle } from '../core/format.mjs'
 * @import { DailyKind } from '../core/daily.mjs'
 * @import { Snapshot } from '../core/protocol.mjs'
 * @import { SavedRoom } from '../core/room.mjs'
 * @import { DailyList } from './daily.mjs'
 * @typedef {{ key: string, kind: DailyKind, date: string, puzzle: Puzzle }} KeptPuzzle
 * version: of the game's rules, which an older page can't go on with. owner: the
 * page that's playing it, the last to open it. sent: finished, and the site has been told.
 * @typedef {{ id: string, version: number, owner: string, puzzle: Puzzle, saved: SavedRoom | null, at: number, sent?: boolean }} Game
 * @typedef {{ id: string, puzzle: PublicPuzzle, snap: Snapshot, at: number }} SeenRoom
 */

// One more when a saved game changes so that an older page would get it wrong.
export const VERSION = 1;
const KEEP_MS = 14 * 24 * 60 * 60_000; // a room as it was last seen

// Whether the site's pages are here too, and so open with no connection (sw.js).
export const pagesHere = () => !!navigator.serviceWorker?.controller;

/** @type {Promise<IDBDatabase> | null} */
let opening = null;
function db() {
  opening ??= new Promise((done, failed) => {
    const ask = indexedDB.open('palavered', 1);
    ask.onupgradeneeded = () => {
      ask.result.createObjectStore('puzzles', { keyPath: 'key' });
      ask.result.createObjectStore('games', { keyPath: 'id' });
      ask.result.createObjectStore('rooms', { keyPath: 'id' });
      ask.result.createObjectStore('lists');
    };
    ask.onsuccess = () => {
      // Another tab has a version that needs more of it, or the browser has dropped it.
      ask.result.onversionchange = ask.result.onclose = () => { opening = null; ask.result.close(); };
      done(ask.result);
    };
    ask.onerror = ask.onblocked = () => { opening = null; failed(ask.error ?? new Error('blocked')); };
  });
  return opening;
}

/**
 * @param {'puzzles' | 'games' | 'rooms' | 'lists'} store
 * @param {(s: IDBObjectStore) => IDBRequest | void} what
 * @param {IDBTransactionMode} [mode]
 * @returns {Promise<any>}
 */
async function run(store, what, mode = 'readwrite') {
  const to = (await db()).transaction(store, mode);
  return new Promise((done, failed) => {
    const asked = what(to.objectStore(store));
    to.oncomplete = () => done(asked?.result);
    to.onerror = to.onabort = () => failed(to.error);
  });
}
const read = (/** @type {'puzzles' | 'games' | 'rooms' | 'lists'} */ store, /** @type {(s: IDBObjectStore) => IDBRequest} */ what) => run(store, what, 'readonly');

// ---------- puzzles ----------

const keyOf = (/** @type {{ kind: DailyKind, date: string }} */ { kind, date }) => `${kind}/${date}`;
/** @param {{ kind: DailyKind, date: string }} day @returns {Promise<Puzzle | null>} */
export const puzzleHere = async (day) => (await read('puzzles', (s) => s.get(keyOf(day))))?.puzzle ?? null;
/** @returns {Promise<Set<string>>}  each "<kind>/<date>" */
export const puzzlesHere = async () => new Set(await read('puzzles', (s) => s.getAllKeys()));
/** @param {{ kind: DailyKind, date: string, puzzle: Puzzle }[]} list */
export const keepPuzzles = (list) => run('puzzles', (s) => { for (const p of list) s.put({ ...p, key: keyOf(p) }); });
/** @param {string[]} keys */
export const dropPuzzles = (keys) => run('puzzles', (s) => { for (const key of keys) s.delete(key); });

// ---------- the list of daily puzzles ----------

/** @param {'daily' | 'all'} which @returns {Promise<DailyList | null>} */
export const listHere = async (which) => (await read('lists', (s) => s.get(which))) ?? null;
/** @param {'daily' | 'all'} which @param {DailyList} list */
export const keepList = (which, list) => run('lists', (s) => s.put(list, which));

// ---------- games ----------

// Starts one on a puzzle that's here or in a file, and returns its address. Its
// id is the one its room will have.
/** @param {Puzzle} puzzle */
async function startHere(puzzle) {
  const id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // as a room's
  await run('games', (s) => s.put({ id, version: VERSION, owner: '', puzzle, saved: null, at: Date.now() })).catch(() => { throw new Error('There’s no space for that puzzle on this device.'); });
  const { title, author, w, h, kind, daily } = puzzle;
  saveRoom(id, { ...isAt('device'), title, author, w, h, kind, daily: daily ?? null, grid: puzzle.solution.flat().map((v) => (v === null ? '#' : '.')).join('') });
  return `/r/${id}`;
}
// Asks the site for a room, and returns its address. With no connection, or the
// site in trouble, it's a game here instead, if there's a puzzle for one. Where
// sockets are blocked nobody here could get into a room, so none is made: it's a
// game here if that will do, with the puzzle from load(), or null if it won't.
/**
 * @param {string} url
 * @param {number} ms
 * @param {RequestInit} init
 * @param {Puzzle | null} puzzle
 * @param {() => Puzzle | Promise<Puzzle>} load
 */
export async function openRoom(url, ms, init, puzzle, load) {
  if (puzzle && cutOff()) return startHere(puzzle);
  const socket = await trySocket();
  if (socket === 'blocked') {
    const { askAlone } = await import('./alone.mjs');
    return await askAlone() ? startHere(await load()) : null;
  }
  if (puzzle && socket === 'down') return startHere(puzzle);
  try {
    const { ok, status, body } = await ask(url, ms, init);
    // Not a 429 of the site's own, which is this browser asking for too much.
    if (puzzle && (status >= 500 || (!ok && !body))) return startHere(puzzle);
    if (!ok || !body.roomId) throw new Error(body?.error || 'Couldn’t open that puzzle.');
    return `/r/${body.roomId}`;
  } catch (e) {
    if (puzzle && e instanceof Unreachable) return startHere(puzzle);
    throw e;
  }
}
// Has the site make a room of one, with all that was done in it (core/retell.mjs).
/** @param {string} id @param {Puzzle} puzzle @param {ReturnType<import('../core/room.mjs').Room['story']>} story */
export const giveRoom = (id, puzzle, story) => ask(`/api/rooms/${encodeURIComponent(id)}`, LOAD_MS, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ puzzle, story, player: playerId(), name: store.get('name', '') }),
});
// Changes one, if it's here and change() gives something to put in its place.
// It's one step, so no other tab gets in between. Returns what it was.
/** @param {string} id @param {(game: Game) => Partial<Game> | null} change @returns {Promise<Game | null>} */
const changeGame = async (id, change) => (await run('games', (s) => {
  const had = s.get(id);
  had.onsuccess = () => {
    const next = had.result && change(had.result);
    if (next) s.put({ ...had.result, at: Date.now(), ...next });
  };
  return had;
})) ?? null;
// For a page to play it, in place of any that is. An older page leaves it be.
/** @param {string} id @param {string} owner */
export const takeGame = (id, owner) => changeGame(id, (game) => (game.version > VERSION ? null : { owner }));
// Returns whether the page still has it: another may have taken it.
/** @param {string} id @param {string} owner @param {SavedRoom} saved */
export const saveGame = async (id, owner, saved) => (await changeGame(id, (game) => (game.owner === owner ? { version: VERSION, saved } : null)))?.owner === owner;
/** @param {string} id @returns {Promise<Game | null>} */
export const gameHere = async (id) => (await read('games', (s) => s.get(id))) ?? null;
// Daily puzzles finished here that the site hasn't been told of.
/** @returns {Promise<Game[]>} */
export const unsentSolves = async () => (await read('games', (s) => s.getAll())).filter((/** @type {Game} */ g) => g.puzzle.daily && g.saved?.solved && !g.sent && g.version <= VERSION);
/** @param {Game} game */
export const markSent = ({ id, at }) => changeGame(id, () => ({ sent: true, at }));
/** @param {string} id */
export const dropGame = (id) => run('games', (s) => s.delete(id));

// ---------- rooms ----------

/** @param {Omit<SeenRoom, 'at'>} room */
export const keepSeen = (room) => run('rooms', (s) => s.put({ ...room, at: Date.now() }));
/** @param {string} id @returns {Promise<SeenRoom | null>} */
export const seenHere = async (id) => (await read('rooms', (s) => s.get(id))) ?? null;
/** @returns {Promise<Set<string>>} */
export const allSeen = async () => new Set(await read('rooms', (s) => s.getAllKeys()));

// Rooms not seen for two weeks go. A solve stays in the list, as any whose room
// has expired does. A game never goes by itself: there's no other copy of it.
export async function tidy() {
  const old = Date.now() - KEEP_MS;
  /** @type {SeenRoom[]} */
  const all = await read('rooms', (s) => s.getAll());
  for (const { id, at } of all) {
    if (at > old) continue;
    await run('rooms', (s) => s.delete(id));
    if (rooms().some((r) => r.id === id && whereIs(r) === 'gone' && !r.solved)) gone(id);
  }
}

// A game that's here no more, and has no room either.
/** @param {string} id */
export function gone(id) {
  if (rooms().find((r) => r.id === id)?.solved) saveRoom(id, isAt('gone'));
  else forgetRoom(id);
}

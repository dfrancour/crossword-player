// Where the game on this page is: in its room on the server, on this device with
// no room, till its player invites someone (device.mjs, solo.mjs), or gone, with
// only its board to look at. And a room's board as this browser last saw it, which
// stands in for a room that can't be reached (docs/offline.md). How the page is
// doing with it, and what that looks like, is game.js's.

import { LOAD_MS, Unreachable, ask, cutOff, isAt, rooms, saveRoom, whereIs } from './common.mjs';
import { VERSION, dropGame, gameHere, giveRoom, gone, keepSeen, pagesHere, seenHere } from './device.mjs';
import { report } from './report.mjs';
import { trySocket } from './socket.mjs';

/**
 * @import { PublicPuzzle } from '../core/format.mjs'
 * @import { Snapshot } from '../core/protocol.mjs'
 * @import { Where } from './common.mjs'
 * @import { SeenRoom } from './device.mjs'
 * @import { createNotices } from './notices.mjs'
 */

const SEEN_MS = 4000; // how long to try for a room that can be shown as it was last seen
const KEEP_MS = 1000; // at most this often, in the middle of play
export const WRONG = 'Something went wrong loading this puzzle.';
export const TRY_LATER = 'Offline. Try that again when you’re back.';

/**
 * @param {object} how
 * @param {string} how.roomId
 * @param {() => Snapshot | null} how.snap  the last there was
 * @param {{ stop: () => void, open: () => void }} how.connection
 * @param {Pick<ReturnType<typeof createNotices>, 'notify' | 'hide'>} how.notices
 * @param {() => void} how.onChange  of where it is, or of whether it can be saved
 */
export function createWhereabouts({ roomId, snap, connection, notices, onChange }) {
  /** @type {Where} */
  let where = 'room';
  /** @type {PublicPuzzle | null} */
  let puzzle = null;
  /** @type {ReturnType<typeof import('./solo.mjs')['createSolo']> | null} */
  let solo = null;              // what runs it, while it's on this device
  let unsaved = false;          // and it can't be saved there just now
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let keepTimer;

  // The puzzle, and the room as it was last seen if that's all there is for now
  // or for good. Null if there's nothing of it.
  /** @returns {Promise<{ puzzle: PublicPuzzle, seen?: SeenRoom } | null>} */
  async function look() {
    const listed = rooms().some((r) => r.id === roomId && whereIs(r) === 'device'), game = listed ? await gameHere(roomId) : null;
    if (game) {
      if (game.version > VERSION) throw new Error('This puzzle needs a newer Palavered. Connect and open it again.');
      const { createSolo, publicPuzzle } = await import('./solo.mjs');
      where = 'device';
      solo = createSolo(roomId, (saved) => { if (saved === unsaved) { unsaved = !saved; onChange(); } });
      return { puzzle: publicPuzzle(game.puzzle) };
    }
    // The browser has dropped it. Left in the list, it would stand for its puzzle.
    if (listed) gone(roomId);
    const seen = pagesHere() ? await seenHere(roomId).catch(() => null) : null;
    if (seen && cutOff()) return { puzzle: seen.puzzle, seen };
    try {
      const res = await ask(`/api/room/${encodeURIComponent(roomId)}`, seen ? SEEN_MS : LOAD_MS);
      if (res.status === 404) {
        if (seen?.snap.started) {
          where = 'gone';
          return { puzzle: seen.puzzle, seen };
        }
        if (seen) gone(roomId); // nothing was played
        return null;
      }
      if (!res.ok) throw new Error(WRONG);
      return { puzzle: res.body };
    } catch (e) {
      if (!seen || !(e instanceof Unreachable)) throw e;
      return { puzzle: seen.puzzle, seen };
    }
  }

  // For opening a room with no connection, as it is now.
  function keep() {
    clearTimeout(keepTimer);
    keepTimer = undefined;
    const now = snap();
    if (now && puzzle && where !== 'device' && pagesHere()) keepSeen({ id: roomId, puzzle, snap: now }).catch(() => {});
  }

  return {
    get where() { return where; },
    get unsaved() { return unsaved; },
    async find() {
      const found = await look();
      puzzle = found?.puzzle ?? null;
      return found;
    },
    // What the page's connection is made over (connection.mjs).
    /** @param {string} url */
    dial: (url) => (solo ? solo.dial(url) : new WebSocket(url)),
    keep,
    keepSoon() { keepTimer ??= setTimeout(keep, KEEP_MS); },

    // For someone to be invited to, a game on this device gets a room, which has
    // it from then on. Anything typed meanwhile goes there, or if there's no
    // making one, on here. Returns whether there's a room. One that this page
    // couldn't get into would be the end of the game for its player.
    async bringOnline() {
      if (!solo) return true;
      notices.notify('Inviting…', { ms: LOAD_MS });
      const socket = await trySocket();
      if (socket !== 'fine') {
        if (socket === 'blocked') report(() => ({ message: 'Socket blocked, HTTP fine (Invite)', stack: '' }));
        notices.notify(socket === 'blocked' ? 'Can’t invite: the WebSocket connection failed.' : TRY_LATER);
        return false;
      }
      const game = await solo?.leave();
      if (!game) return notices.hide(), !solo; // gone from here meanwhile, or pressed twice
      connection.stop();
      notices.notify('Inviting…', { ms: LOAD_MS });
      try {
        const { ok, body } = await giveRoom(roomId, game.puzzle, game.story());
        if (!ok) throw new Error(body?.error ?? 'Couldn’t invite anyone. Try again in a moment.');
        where = 'room';
        solo = null;
        unsaved = false;
        saveRoom(roomId, isAt(where));
        await dropGame(roomId).catch(() => {});
        notices.hide();
        onChange();
        return true;
      } catch (e) {
        notices.notify(e instanceof Unreachable ? TRY_LATER : /** @type {Error} */ (e).message);
        return false;
      } finally {
        connection.open();
      }
    },

    // The room is gone, but not what this browser has of it, which only the app
    // can show again.
    lose() {
      where = 'gone';
      if (!pagesHere()) gone(roomId);
      else if (rooms().some((r) => r.id === roomId)) saveRoom(roomId, isAt(where));
    },

    // Whether a game that was on this device isn't any more: another tab had it,
    // and may have invited someone.
    left: async () => !!solo && !await gameHere(roomId),

    // The puzzle as a file, which the server makes if there's a room.
    /** @param {Event} e */
    async download(e) {
      if (!solo) return;
      e.preventDefault();
      const [game, { ipuzFilename, toIpuz }] = await Promise.all([gameHere(roomId), import('../core/ipuz.mjs')]);
      if (!game) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(toIpuz(game.puzzle), null, 2)], { type: 'application/json' }));
      Object.assign(document.createElement('a'), { href: url, download: ipuzFilename(game.puzzle.title, game.puzzle.daily) }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  };
}

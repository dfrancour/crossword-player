// A solve played on a device with no connection, for the room it becomes when
// its player invites someone (client/solo.mjs): everything they did, gone
// through by the room's own rules, as if they had done it there. So a room never
// has what it wouldn't have let happen.

import { HISTORY_MAX, Room } from './room.mjs';

/**
 * @import { Puzzle } from './format.mjs'
 * @import { Conn, SavedRoom } from './room.mjs'
 */

/**
 * @param {Puzzle} puzzle
 * @param {any} story  Room.story(), from a page, which may send anything
 * @param {{ identity: string, name: string }} by
 * @returns {SavedRoom}
 */
export function retell(puzzle, { history, started, paused, elapsedMs, at: ended, edits }, by) {
  const whole = (/** @type {unknown} */ n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;
  if (!Array.isArray(history) || history.length > HISTORY_MAX || ![elapsedMs, ended].every(whole)) throw new Error('That puzzle can’t be shared.');
  // A device's clock can be wrong.
  const at = Math.min(ended, Date.now()), from = at - elapsedMs;
  let now = from;
  const room = new Room(puzzle, { now: () => now, defer: () => {}, after: () => () => {} });
  const conn = /** @type {Conn} */ (/** @type {unknown} */ ({ ...by, lastSeq: 0, send() {}, close() {} }));
  room.join(conn);
  if (started) {
    room.open(conn);
    for (const change of history) {
      const [kind, t, , ...rest] = Array.isArray(change) ? change : [];
      if (!whole(t)) throw new Error('That puzzle can’t be shared.');
      now = Math.max(now, from + Math.min(t, elapsedMs));
      if (kind === 'set') room.setEntries(conn, [[rest[0], rest[1], rest[2]]], rest[3]);
      else if (kind === 'check' && rest[0]) room.check(conn, rest[0]);
      else if (kind === 'reveal' && rest[0]) room.reveal(conn, rest[0]);
    }
  }
  now = at;
  if (paused === true && room.playing()) Object.assign(room, { paused, pausedBy: by.identity });
  room.leave(conn);
  // The page goes on from here, and may send its last letters again.
  for (const [session, seq] of Object.entries(edits ?? {}).slice(-8)) room.resent(session, /** @type {number} */ (seq));
  return room.serialize();
}

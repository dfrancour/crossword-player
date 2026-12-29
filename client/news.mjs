// What happened in the room, in the top bar's notices (notices.mjs), and who
// did it.

/**
 * @import { RoomEvent, Scope, Snapshot } from '../core/protocol.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { createNotices } from './notices.mjs'
 * @import { Now } from './page.mjs'
 */

// A player's color, for the dot by a notice about them. Events say only a
// name, so none if two here share it.
/** @param {Snapshot | null} snap @param {string} name */
export function colorOf(snap, name) {
  const named = (snap?.players ?? []).filter((p) => p.name === name);
  return named.length === 1 ? named[0].color : null;
}

/**
 * @param {RoomEvent} msg
 * @param {object} how
 * @param {Now} how.now
 * @param {Reading} how.reading
 * @param {ReturnType<typeof createNotices>['notify']} how.notify
 * @param {ReturnType<typeof createNotices>['ping']} how.ping
 */
export function tell(msg, { now, reading, notify, ping }) {
  const color = (/** @type {string} */ name) => colorOf(now.snap, name);
  if (msg.kind === 'notQuite') notify('The grid is full, but something isn’t right yet.', { color: msg.color, ms: 5000 });
  if (msg.kind === 'start' && !msg.you) notify(`${msg.by} started the puzzle.`, { color: color(msg.by) });
  if (msg.kind === 'rename') notify(`${msg.from} is now ${msg.to}.`, { color: color(msg.from) ?? color(msg.to) });
  if (msg.kind === 'voice') notify(`${msg.name} ${msg.on ? 'joined' : 'left'} voice.`, { color: color(msg.name) });
  // What it points at is lit already; a press on this goes there.
  if (msg.kind === 'point' && !msg.you) {
    const at = { x: msg.x, y: msg.y, dir: msg.dir }, w = now.wordOf(msg.x, msg.y, msg.dir);
    if (w) ping(`${msg.by} pinged ${reading.name(w)}`, { color: msg.color, at, parts: [`${msg.by} pinged `, { at, says: reading.ref(w) }] });
  }
  // The pause screen says who paused, so only the rest get a notice.
  if (msg.kind === 'resume' && !msg.you) notify(`${msg.by} resumed the puzzle.`, { color: color(msg.by), playing: true });
  if ((msg.kind === 'check' || msg.kind === 'reveal') && !msg.you) {
    const w = msg.scope === 'word' && now.wordOf(msg.x, msg.y, msg.dir), at = msg.scope === 'puzzle' ? null : { x: msg.x, y: msg.y, ...(w && { dir: w.dir }) };
    notify(`${msg.by} ${msg.kind}ed ${scopeName(msg, now, reading)}.`, { color: color(msg.by), at, parts: at && [`${msg.by} ${msg.kind}ed `, { at, says: w ? reading.ref(w) : 'Square' }] });
  }
}

// What a check or reveal covered, as the others hear it: "a square", "24D",
// "clue D", "the puzzle".
/** @param {Scope} at @param {Now} now @param {Reading} reading */
function scopeName(at, now, reading) {
  if (at.scope === 'puzzle') return 'the puzzle';
  const w = at.scope === 'word' ? now.wordOf(at.x, at.y, at.dir) : undefined;
  return w ? reading.name(w) : 'a square';
}

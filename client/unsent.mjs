// The player's letters that the room hasn't saved, kept in the browser too, so
// that they outlast the page: a phone drops one it hasn't shown for a while, and
// someone cut off may reload it. The next page to open the room takes them up
// and sends them as its own (edits.mjs), with the clock the last one read.
//
// Another tab may still have the page they're from, and send them too. So each
// goes with the page load and number it was first typed under, by which the
// room knows one it has had (core/room.mjs, resent).

import { store } from './common.mjs';

const KEEP_MS = 14 * 24 * 60 * 60_000; // longer than an unfinished room lasts

/**
 * @import { Op } from './edits.mjs'
 * What a page load left: ms is what its clock read.
 * @typedef {{ room: string, at: number, ms: number, ops: Op[] }} Left
 */

/** @returns {Record<string, Left>}  by page load */
function all() {
  const kept = store.get('unsent', null);
  const ok = (/** @type {any} */ l) => l && Array.isArray(l.ops) && Date.now() - l.at < KEEP_MS;
  return Object.fromEntries(Object.entries(kept && typeof kept === 'object' ? kept : {}).filter(([, l]) => ok(l)));
}

// What earlier pages left of a room, oldest first, for this one to have instead.
/** @param {string} room @returns {[session: string, left: Left][]} */
export function takeUnsent(room) {
  const kept = all();
  const mine = Object.entries(kept).filter(([, l]) => l.room === room).sort(([, a], [, b]) => a.at - b.at);
  if (mine.length) {
    for (const [session] of mine) delete kept[session];
    store.set('unsent', kept);
  }
  return mine;
}

/**
 * @param {string} room
 * @param {string} session  this page load's
 */
export function createUnsent(room, session) {
  let any = false;
  return {
    /** @param {Op[]} ops @param {number} ms */
    keep(ops, ms) {
      if (!ops.length && !any) return;
      any = !!ops.length;
      const kept = all();
      if (any) kept[session] = { room, at: Date.now(), ms, ops };
      else delete kept[session];
      store.set('unsent', kept);
    },
  };
}

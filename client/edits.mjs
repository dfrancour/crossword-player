// The player's own edits that the room hasn't acknowledged yet. The page
// shows them at once and draws them over every snapshot until one says the
// room has them (its ack reaches their seq); after a reconnect they're sent
// again. Pure, so the tests can drive the real room with it.
//
// Each page load is its own session, counting seq from 1. The room keeps the
// last seq it took from each session, so an edit sent again after the socket
// dropped, which the room took but whose ack was lost, isn't applied twice.

import { EDIT_MAX } from '../core/format.mjs';
import { isLocked } from '../core/grid.mjs';

/**
 * @import { SnapshotCell } from '../core/protocol.mjs'
 * An edit, and which way its player was going when they made it.
 * @typedef {{ seq: number, cells: [x: number, y: number, v: string][], dir?: 'across' | 'down' | 'acrostic' }} Op
 * Squares as the page draws them, null for a block.
 * @typedef {(Partial<SnapshotCell> | null)[][]} Cells
 */

export function createEdits(session = randomId()) {
  let seq = 0;
  /** @type {Op[]} */
  let pending = []; // [{ seq, cells: [[x, y, v]], dir }], oldest first
  return {
    session,
    get pending() { return pending; },
    // A new edit, waiting for its ack: as several, if it's of more squares than
    // the room takes in one.
    /**
     * @param {Op['cells']} cells
     * @param {Op['dir']} [dir]
     */
    add(cells, dir) {
      /** @type {Op[]} */
      const ops = [];
      for (let i = 0; i < cells.length; i += EDIT_MAX) ops.push({ seq: ++seq, cells: cells.slice(i, i + EDIT_MAX), dir });
      pending.push(...ops);
      return ops;
    },
    // The room has every edit up to n.
    /** @param {number} n */
    ack(n) {
      pending = pending.filter((op) => op.seq > n);
    },
    // A snapshot's squares with the edits still waiting drawn over them.
    /**
     * @param {(SnapshotCell | null)[][]} cells
     * @param {string | null} color
     */
    over(cells, color) {
      const out = cells.map((row) => row.map((c) => (c ? { ...c } : null)));
      for (const op of pending) applyOp(out, op, color);
      return out;
    },
  };
}

// An edit as the page shows it before the room has it, in the player's color.
// A locked square keeps its letter: the room will refuse the edit too.
/**
 * @param {Cells} cells
 * @param {Op} op
 * @param {string | null} color
 */
export function applyOp(cells, op, color) {
  for (const [x, y, v] of op.cells) {
    const c = cells[y][x];
    if (!c || isLocked(c)) continue;
    cells[y][x] = { v, by: v ? color : undefined };
  }
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

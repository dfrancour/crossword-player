// The player's own edits, until the room has them for good. The page shows them
// at once and draws them over every snapshot until one says the room has taken
// them (its ack reaches their seq). From then on the snapshots have them, or
// what a partner has typed there since, but the room writes to storage only
// every couple of seconds, and a crash or a deploy before it does would lose
// them. So the page keeps them until a snapshot says they're saved too, and
// after a reconnect sends again all it still has. Pure, so the tests can drive
// the real room with it.
//
// Each page load is its own session, counting seq from 1. The room keeps the
// last seq it took from each session, and saves it with the grid, so an edit
// sent again to a room that still has it isn't applied twice. One that it
// hasn't goes in, as any does, unless someone else has put another letter there
// (core/room.mjs, setEntries).

import { isLocked } from '../core/grid.mjs';

/**
 * @import { Snapshot, SnapshotCell } from '../core/protocol.mjs'
 * An edit, which way its player was going when they made it, and what they saw
 * in its squares before it: what the room had there, not what they had typed.
 * had: the room has acknowledged it. from: the page load it was typed in and its
 * number there, if it wasn't this one.
 * @typedef {{ seq: number, cells: [x: number, y: number, v: string][], dir?: 'across' | 'down' | 'acrostic', was?: string[], had?: boolean, from?: [session: string, seq: number] }} Op
 * Squares as the page draws them, null for a block.
 * @typedef {(Partial<SnapshotCell> | null)[][]} Cells
 */

// before: what earlier pages left unsent (unsent.mjs).
/** @param {[session: string, left: { ops: Op[] }][]} [before] */
export function createEdits(before = [], session = randomId()) {
  let seq = 0;
  /** @type {Op[]} */
  let unsaved = before.flatMap(([typedIn, { ops }]) => ops.map((op) => ({ ...op, seq: ++seq, from: op.from ?? [typedIn, op.seq] }))); // [{ seq, cells: [[x, y, v]], dir }], oldest first
  let taken = 0;    // the highest seq the room has acknowledged
  const waiting = () => unsaved.filter((op) => op.seq > taken);
  return {
    session,
    // What the room has yet to acknowledge.
    get pending() { return waiting(); },
    // That and what it has yet to save: what to send again after a reconnect,
    // saying which it had.
    get unsaved() { return unsaved.map((op) => (op.seq > taken ? op : { ...op, had: true })); },
    // A new edit, waiting for its ack.
    /**
     * @param {Op['cells']} cells
     * @param {Op['dir']} [dir]
     * @param {Op['was']} [was]
     */
    add(cells, dir, was) {
      const op = { seq: ++seq, cells, dir, was };
      unsaved.push(op);
      return op;
    },
    // A snapshot says how far the room has got: which edits it has taken, and
    // which it has saved. One taken whose letter isn't there any more has been
    // typed over (or was refused), and the player has seen so: it isn't sent
    // again, or after a crash it could end up over the letter that replaced it.
    // A room on an older version doesn't say what it has saved, and what it
    // has taken has to do.
    /** @param {Pick<Snapshot, 'ack' | 'saved' | 'cells'>} snapshot */
    ack({ ack, saved = ack, cells }) {
      taken = Math.max(taken, ack);
      const there = (/** @type {Op} */ op) => op.cells.some(([x, y, v]) => cells[y][x]?.v === v);
      unsaved = unsaved.filter((op) => op.seq > saved && (op.seq > ack || there(op)));
    },
    // A snapshot's squares with the edits still waiting drawn over them.
    /**
     * @param {(SnapshotCell | null)[][]} cells
     * @param {string | null} color
     */
    over(cells, color) {
      const out = cells.map((row) => row.map((c) => (c ? { ...c } : null)));
      for (const op of waiting()) applyOp(out, op, color);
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

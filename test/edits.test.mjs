// The player's unacknowledged edits (client/edits.mjs) against the real room:
// whatever happens to an edit on the way, once the room has answered, the
// page has nothing left waiting and shows what the room has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../core/room.mjs';
import { applyOp, createEdits } from '../client/edits.mjs';

// Without the lobby's countdown.
const start = (room, conn) => { for (const x of room.conns) room.handle(x, { t: 'ready' }); room.handle(conn, { t: 'start' }); if (room.countdown) room.open(conn); };

// C A T
// A # O
// B E D
function puzzle() {
  const solution = [['C', 'A', 'T'], ['A', null, 'O'], ['B', 'E', 'D']];
  const words = [
    { i: 0, dir: 'across', num: '1', clue: '', cells: [[0, 0], [1, 0], [2, 0]], linked: [] },
    { i: 1, dir: 'across', num: '4', clue: '', cells: [[0, 2], [1, 2], [2, 2]], linked: [] },
    { i: 2, dir: 'down', num: '1', clue: '', cells: [[0, 0], [0, 1], [0, 2]], linked: [] },
    { i: 3, dir: 'down', num: '3', clue: '', cells: [[2, 0], [2, 1], [2, 2]], linked: [] },
  ];
  return { w: 3, h: 3, solution, words, styles: {}, preRevealed: [] };
}

// A room whose sends go out only on tick(), as at the end of the host's turn.
function room(saved = null) {
  const queued = [];
  const r = new Room(puzzle(), { saved, defer: (fn) => queued.push(fn) });
  r.tick = () => { for (const fn of queued.splice(0)) fn(); };
  return r;
}

// A player's page, as far as its edits go, doing what game.js does with them
// over a network the test drives: what it sends waits until deliver(), and
// what the room sends until receive(). A page from before sessions (old)
// connects without saying which session it is.
function page(r, identity, { old = false } = {}) {
  const edits = createEdits();
  const p = { edits, cells: null, conn: null, outbox: [] };
  p.connect = (to = r) => {
    r = to;
    const inbox = [];
    p.conn = { identity, name: identity, lastSeq: 0, inbox, send: (m) => inbox.push(m), close() {} };
    if (!old) p.conn.session = edits.session;
    r.join(p.conn);
    // On open, everything still waiting goes again.
    p.outbox = edits.pending.map((op) => ({ t: 'set', seq: op.seq, cells: op.cells }));
  };
  p.type = (x, y, v) => {
    const [op] = edits.add([[x, y, v]]);
    applyOp(p.cells, op, p.conn.color);
    p.outbox.push({ t: 'set', seq: op.seq, cells: op.cells });
  };
  p.deliver = () => { for (const m of p.outbox.splice(0)) r.handle(p.conn, m); };
  p.receive = () => {
    for (const m of p.conn.inbox.splice(0)) {
      if (m.t !== 'state') continue;
      edits.ack(m.ack);
      p.cells = edits.over(m.cells, p.conn.color);
    }
  };
  // The socket goes: what was on its way either way is lost with it.
  p.drop = () => {
    r.leave(p.conn);
    p.conn.inbox.length = 0;
    p.outbox.length = 0;
  };
  p.connect();
  return p;
}

const settle = (r, ...pages) => {
  for (let i = 0; i < 3; i++) {
    for (const p of pages) p.deliver();
    r.tick();
    for (const p of pages) p.receive();
  }
};

function assertSettled(r, p, what) {
  assert.deepEqual(p.edits.pending, [], `${what}: nothing left waiting`);
  assert.deepEqual(p.cells, r.snapshotFor(p.conn).cells, `${what}: the page shows the room's grid`);
}

const ALL = [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'T'], [0, 1, 'A'], [2, 1, 'O'], [0, 2, 'B'], [1, 2, 'E'], [2, 2, 'D']];

test('an edit the room ignores is acknowledged and stops showing: in the lobby, while paused, once solved', () => {
  const cases = {
    lobby: () => {},
    paused: (r, b) => { start(r, b.conn); r.handle(b.conn, { t: 'pause' }); },
    solved: (r, b) => { start(r, b.conn); r.handle(b.conn, { t: 'set', seq: 1, cells: ALL }); },
  };
  for (const [when, setUp] of Object.entries(cases)) {
    const r = room();
    const a = page(r, 'a'), b = page(r, 'b');
    settle(r, a, b);
    // a types before hearing what b did.
    setUp(r, b);
    a.type(1, 0, 'X');
    assert.equal(a.cells[0][1].v, 'X', `${when}: shown at once`);
    settle(r, a, b);
    assertSettled(r, a, when);
    assert.equal(a.cells[0][1].v, when === 'solved' ? 'A' : '', when);
  }
});

test('an edit to a square a partner revealed first gives way to the revealed letter', () => {
  const r = room();
  const a = page(r, 'a'), b = page(r, 'b');
  start(r, b.conn);
  settle(r, a, b);
  a.type(1, 0, 'X');
  r.handle(b.conn, { t: 'reveal', scope: 'square', x: 1, y: 0 });
  r.tick();
  a.receive();
  assert.equal(a.edits.pending.length, 1, 'the room has yet to see the edit');
  assert.equal(a.cells[0][1].v, 'A', 'but the revealed letter shows over it');
  assert.equal(a.cells[0][1].o, 'revealed');
  settle(r, a, b);
  assertSettled(r, a, 'after the ack');
});

test('an edit that never reached the room goes again on reconnect', () => {
  const r = room();
  const a = page(r, 'a');
  start(r, a.conn);
  settle(r, a);
  a.type(0, 0, 'C');
  a.drop();
  a.connect();
  settle(r, a);
  assertSettled(r, a, 'after the reconnect');
  assert.equal(r.cells[0][0].v, 'C');
});

test('an edit of more squares than the room takes in one goes as several', () => {
  const line = Array.from({ length: 40 }, (_, x) => [x, 0]);
  const r = new Room({ w: 40, h: 1, solution: [line.map(() => 'A')], words: [{ i: 0, dir: 'across', num: '1', clue: '', cells: line, linked: [] }], styles: {}, preRevealed: [] }, { defer: () => {} });
  const a = { identity: 'a', name: 'a', lastSeq: 0, send() {}, close() {} };
  r.join(a);
  start(r, a);
  const edits = createEdits(), ops = edits.add(line.map(([x, y]) => [x, y, 'B']), 'across');
  for (const op of ops) r.handle(a, { t: 'set', ...op });
  assert.equal(r.cells[0].filter((c) => c.v === 'B').length, 40);
  edits.ack(ops.at(-1).seq);
  assert.deepEqual(edits.pending, []);
});

// The room took the edit, but the socket dropped before its ack came back,
// so the page sends it again. A partner has typed over it since.
function lostAck(r, a, b) {
  a.type(0, 0, 'X');
  a.deliver();
  a.drop();
  b.type(0, 0, 'C');
  settle(r, b);
}

test('an edit the room took before the socket dropped isn’t applied again over a partner’s letter', () => {
  const r = room();
  const a = page(r, 'a'), b = page(r, 'b');
  start(r, a.conn);
  settle(r, a, b);
  lostAck(r, a, b);
  a.connect();
  settle(r, a, b);
  assert.equal(r.cells[0][0].v, 'C', 'the partner’s letter stays');
  assert.equal(r.tally.wrong, 1, 'the wrong letter counts once');
  assertSettled(r, a, 'after the reconnect');
  // Edits after the reconnect still go in.
  a.type(2, 0, 'T');
  settle(r, a, b);
  assert.equal(r.cells[0][2].v, 'T');
  assertSettled(r, a, 'a new edit');
});

test('a room rebuilt from storage between the drop and the reconnect still knows the edit', () => {
  const r = room();
  const a = page(r, 'a'), b = page(r, 'b');
  start(r, a.conn);
  settle(r, a, b);
  lostAck(r, a, b);
  b.drop();
  // Evicted with nobody connected: the next socket wakes it from storage.
  const again = room(JSON.parse(JSON.stringify(r.serialize())));
  a.connect(again);
  settle(again, a);
  assert.equal(again.cells[0][0].v, 'C');
  assertSettled(again, a, 'after the reconnect');
});

test('a new page load counts its edits from 1 again, and they go in', () => {
  const r = room();
  const first = page(r, 'a');
  start(r, first.conn);
  settle(r, first);
  first.type(0, 0, 'C');
  settle(r, first);
  first.drop();
  const reloaded = page(r, 'a');
  settle(r, reloaded);
  reloaded.type(1, 0, 'A');
  settle(r, reloaded);
  assert.equal(r.cells[0][1].v, 'A');
  assertSettled(r, reloaded, 'the reloaded page');
});

test('a page from before sessions has its edit applied again, as it always was', () => {
  const r = room();
  const a = page(r, 'a', { old: true }), b = page(r, 'b');
  start(r, a.conn);
  settle(r, a, b);
  lostAck(r, a, b);
  a.connect();
  settle(r, a, b);
  assert.equal(r.cells[0][0].v, 'X');
  assert.equal(r.tally.wrong, 2);
  assertSettled(r, a, 'after the reconnect');
});

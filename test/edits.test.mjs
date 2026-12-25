// The player's own edits (client/edits.mjs) against the real room: whatever
// happens to an edit on the way, or to the room before it has saved it, once
// the room has answered, the page has nothing left waiting and shows what the
// room has.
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
// save() is the host's: what it returns is what a crash after it leaves.
function room(saved = null) {
  const queued = [];
  const r = new Room(puzzle(), { saved, defer: (fn) => queued.push(fn) });
  r.tick = () => { for (const fn of queued.splice(0)) fn(); };
  r.save = () => {
    const stored = JSON.parse(JSON.stringify(r.serialize()));
    r.stored();
    return stored;
  };
  return r;
}

// A player's page, as far as its edits go, doing what game.js does with them
// over a network the test drives: what it sends waits until deliver(), and
// what the room sends until receive(). A page from before sessions (old)
// connects without saying which session it is, and knows nothing of saves.
function page(r, identity, { old = false } = {}) {
  const edits = createEdits();
  const p = { edits, cells: null, conn: null, outbox: [] };
  p.connect = (to = r) => {
    r = to;
    const inbox = [];
    p.conn = { identity, name: identity, lastSeq: 0, inbox, send: (m) => inbox.push(m), close() {} };
    if (!old) p.conn.session = edits.session;
    r.join(p.conn);
    // On open, everything not known to be saved goes again.
    p.outbox = old
      ? edits.pending.map((op) => ({ t: 'set', seq: op.seq, cells: op.cells }))
      : [{ t: 'resend', edits: edits.unsaved }];
  };
  p.type = (x, y, v) => {
    const op = edits.add([[x, y, v]]);
    applyOp(p.cells, op, p.conn.color);
    p.outbox.push({ t: 'set', seq: op.seq, cells: op.cells });
  };
  p.deliver = () => { for (const m of p.outbox.splice(0)) r.handle(p.conn, m); };
  p.receive = () => {
    for (const m of p.conn.inbox.splice(0)) {
      if (m.t !== 'state') continue;
      edits.ack(old ? { ack: m.ack, cells: m.cells } : m);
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

// The room crashes, or a deploy resets it, and comes back as it was last saved.
// Every socket goes with it, with what was on its way.
function crash(stored, ...pages) {
  for (const p of pages) p.drop();
  return room(stored);
}

test('an edit acknowledged but not saved goes again to a room rebuilt from its last save', () => {
  const r = room();
  const a = page(r, 'a');
  start(r, a.conn);
  settle(r, a);
  a.type(0, 0, 'C');
  settle(r, a);
  const stored = r.save();
  a.type(1, 0, 'X');
  a.type(2, 0, 'T');
  settle(r, a);
  assertSettled(r, a, 'before the crash');
  const again = crash(stored, a);
  assert.equal(again.cells[0][1].v, '', 'the save is from before them');
  a.connect(again);
  settle(again, a);
  assert.deepEqual(again.cells[0].map((c) => c.v), ['C', 'X', 'T']);
  assert.deepEqual([again.tally.wrong, again.history.length], [1, 3], 'each counts once');
  assertSettled(again, a, 'after the crash');
  // And again, before that room has saved them either.
  const third = crash(stored, a);
  a.connect(third);
  settle(third, a);
  assert.deepEqual(third.cells[0].map((c) => c.v), ['C', 'X', 'T']);
});

test('a crash before the room has answered the edits sent again loses none of them', () => {
  const r = room();
  const a = page(r, 'a');
  start(r, a.conn);
  const stored = r.save();
  settle(r, a);
  a.type(0, 0, 'C');
  settle(r, a);
  const again = crash(stored, a);
  a.connect(again);
  // The snapshot for joining comes without the letter, ahead of the edit.
  again.tick();
  a.receive();
  const third = crash(stored, a);
  a.connect(third);
  settle(third, a);
  assert.equal(third.cells[0][0].v, 'C');
});

test('the page lets go of an edit at the first snapshot after the room has saved it', () => {
  const r = room();
  const a = page(r, 'a'), b = page(r, 'b');
  start(r, a.conn);
  settle(r, a, b);
  a.type(0, 0, 'C');
  settle(r, a, b);
  assert.deepEqual([a.edits.pending.length, a.edits.unsaved.length], [0, 1]);
  r.save();
  b.type(2, 0, 'T');
  settle(r, a, b);
  assert.equal(a.edits.unsaved.length, 0);
});

test('edits sent again to a room that didn’t crash change nothing, saved or not', () => {
  for (const saved of [false, true]) {
    const r = room();
    const a = page(r, 'a'), b = page(r, 'b');
    start(r, a.conn);
    settle(r, a, b);
    a.type(0, 0, 'X');
    a.type(1, 0, 'A');
    settle(r, a, b);
    if (saved) r.save();
    assert.equal(a.edits.unsaved.length, 2, 'it has yet to hear of a save');
    a.drop();
    b.type(0, 0, 'C');
    settle(r, b);
    const was = () => JSON.stringify([r.cells, r.tally, r.history]);
    const before = was();
    a.connect();
    settle(r, a, b);
    assert.equal(was(), before);
    assertSettled(r, a, 'after the reconnect');
  }
});

test('an edit waiting to be saved isn’t drawn over a partner’s letter, or a check of it', () => {
  const r = room();
  const a = page(r, 'a'), b = page(r, 'b');
  start(r, a.conn);
  settle(r, a, b);
  a.type(0, 0, 'X');
  settle(r, a, b);
  b.type(0, 0, 'C');
  settle(r, a, b);
  assert.equal(a.cells[0][0].v, 'C');
  a.type(1, 0, 'A');
  settle(r, a, b);
  r.handle(b.conn, { t: 'check', scope: 'square', x: 1, y: 0 });
  settle(r, a, b);
  assert.equal(a.edits.unsaved.length, 1);
  assert.equal(a.cells[0][1].chk, 'right');
});

test('a letter typed over before a crash stays typed over, whoever is back first', () => {
  for (const first of ['a', 'b']) {
    const r = room();
    const a = page(r, 'a'), b = page(r, 'b');
    start(r, a.conn);
    const stored = r.save();
    settle(r, a, b);
    a.type(0, 0, 'X');
    a.type(1, 0, 'A');
    settle(r, a, b);
    b.type(0, 0, 'C');
    settle(r, a, b);
    const again = crash(stored, a, b);
    for (const p of first === 'a' ? [a, b] : [b, a]) {
      p.connect(again);
      settle(again, p);
    }
    settle(again, a, b);
    assert.deepEqual(again.cells[0].map((c) => c.v), ['C', 'A', ''], `${first} first`);
    assertSettled(again, a, 'a');
    assertSettled(again, b, 'b');
  }
});

test('a tab come back to after typing in another doesn’t put its letters back', () => {
  const r = room();
  const tab = page(r, 'a');
  start(r, tab.conn);
  settle(r, tab);
  tab.type(0, 0, 'X');
  settle(r, tab);
  tab.drop();
  const other = page(r, 'a');
  settle(r, other);
  other.type(0, 0, 'C');
  settle(r, other);
  other.drop();
  // Also once the room has been to storage and back.
  for (const host of [r, room(r.save())]) {
    tab.connect(host);
    settle(host, tab);
    assert.equal(host.cells[0][0].v, 'C');
    tab.drop();
  }
});

test('a room on an older version, which doesn’t say what it has saved: an ack is enough, as it was', () => {
  const edits = createEdits();
  edits.add([[0, 0, 'C']]);
  edits.add([[1, 0, 'A']]);
  edits.ack({ ack: 1, cells: [[{ v: 'C' }, { v: '' }]] });
  assert.deepEqual([edits.pending.length, edits.unsaved.length], [1, 1]);
});

test('a room saved when it kept one session a player still knows that one', () => {
  const r = room();
  const a = page(r, 'a');
  start(r, a.conn);
  settle(r, a);
  a.type(0, 0, 'X');
  settle(r, a);
  const stored = { ...r.save(), lastEdit: { a: [a.edits.session, 1] } };
  stored.cells[0][0] = { ...stored.cells[0][0], v: 'C' };
  const again = crash(stored, a);
  a.connect(again);
  settle(again, a);
  assert.equal(again.cells[0][0].v, 'C');
  assert.equal(a.edits.unsaved.length, 0);
});

test('the room remembers the last edit of a limited number of page loads, the latest', () => {
  const r = room();
  const conn = { identity: 'a', name: 'a', lastSeq: 0, send() {}, close() {} };
  r.join(conn);
  start(r, conn);
  for (let i = 0; i < 100; i++) r.handle({ ...conn, session: `s${i}` }, { t: 'set', seq: 1, cells: [] });
  assert.deepEqual([r.lastEdit.size, r.lastEdit.has('s99'), r.lastEdit.has('s0')], [64, true, false]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAYERS, RESEND_MOST } from '../core/players.mjs';
import { HISTORY_MAX, Room } from '../core/room.mjs';

function puzzle() {
  const solution = [['C', 'A', 'T'], ['A', null, 'O'], ['B', 'E', 'D']];
  const words = [
    { i: 0, dir: 'across', num: '1', clue: '', cells: [[0, 0], [1, 0], [2, 0]], linked: [] },
    { i: 1, dir: 'across', num: '4', clue: '', cells: [[0, 2], [1, 2], [2, 2]], linked: [] },
    { i: 2, dir: 'down', num: '1', clue: '', cells: [[0, 0], [0, 1], [0, 2]], linked: [] },
    { i: 3, dir: 'down', num: '3', clue: '', cells: [[2, 0], [2, 1], [2, 2]], linked: [] },
  ];
  return {
    w: 3, h: 3, solution, words, styles: {}, preRevealed: [],
  };
}

function conn(identity) {
  const inbox = [];
  const c = { identity, name: identity, lastSeq: 0, inbox, closed: false, send: (m) => inbox.push(m) };
  c.close = () => { c.closed = true; };
  return c;
}

const flush = () => new Promise((r) => setImmediate(r));
const type = (room, c, entries, seq) => room.handle(c, { t: 'set', seq, cells: entries });
// Without the wait when there are others in the lobby.
const start = (room, c) => { for (const x of room.conns) room.handle(x, { t: 'ready' }); room.handle(c, { t: 'start' }); if (room.countdown) room.open(c); };
const ALL = [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'T'], [0, 1, 'A'], [2, 1, 'O'], [0, 2, 'B'], [1, 2, 'E'], [2, 2, 'D']];

test('players share entries and acks track each sender', async () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, [[0, 0, 'c']], 1);
  await flush();
  const sa = a.inbox.findLast((m) => m.t === 'state');
  const sb = b.inbox.findLast((m) => m.t === 'state');
  assert.equal(sb.cells[0][0].v, 'C');
  assert.equal(sa.ack, 1);
  assert.equal(sb.ack, 0);
  assert.notEqual(a.color, b.color);
});

test('answers are never in snapshots until entered or revealed', async () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  await flush();
  const s = a.inbox.findLast((m) => m.t === 'state');
  assert.ok(!JSON.stringify(s).includes('"T"'));
});

test('check marks wrong letters and locks right ones', async () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  type(room, a, [[0, 0, 'C'], [1, 0, 'X']], 1);
  room.handle(a, { t: 'check', scope: 'word', x: 0, y: 0, dir: 'across' });
  assert.equal(room.cells[0][0].chk, 'right');
  assert.equal(room.cells[0][1].chk, 'wrong');
  type(room, a, [[0, 0, 'Q']], 2);
  assert.equal(room.cells[0][0].v, 'C', 'checked-correct square is locked');
  type(room, a, [[1, 0, 'A']], 3);
  assert.equal(room.cells[0][1].chk, null, 'retyping clears the wrong mark');
});

test('solving stops the clock and records the time and reveals', async () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  room.handle(a, { t: 'reveal', scope: 'square', x: 1, y: 0 });
  type(room, a, ALL.filter(([x, y]) => !(x === 1 && y === 0)), 1);
  assert.ok(room.solved);
  assert.equal(room.solved.revealedSquares, 1);
  assert.deepEqual(room.solved.revealed, [[1, 0]]);
  assert.equal(typeof room.solved.seconds, 'number');
  assert.equal(room.runningSince, null);
  type(room, a, [[0, 0, '']], 2);
  assert.equal(room.cells[0][0].v, 'C', 'solved grid is frozen');
});

test('a solve credits each square to whoever first typed it right', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b'), c = conn('c');
  room.join(a); room.join(b); room.join(c);
  start(room, a);
  type(room, a, [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'X']], 1);
  type(room, b, [[2, 0, 'T'], [0, 0, 'C']], 1); // a's C stands; b fixes the X
  room.handle(c, { t: 'reveal', scope: 'square', x: 0, y: 1 });
  room.handle(b, { t: 'name', name: 'Bea' });
  room.leave(b);
  type(room, a, [[2, 1, 'O'], [0, 2, 'B'], [1, 2, 'E'], [2, 2, 'D']], 2);
  assert.ok(room.solved);
  assert.deepEqual(room.solvedFor(a).players, [
    { name: 'a', color: a.color, squares: 6, you: true },
    { name: 'Bea', color: b.color, squares: 1 },
  ]);
  assert.equal(room.solved.squares, 8, 'the players and the revealed square add up');
  assert.deepEqual(room.solvedFor(c).players.map((p) => p.you), [undefined, undefined]);
  const leaks = JSON.stringify([room.snapshotFor(c), room.summary()]);
  assert.ok(!/"id"/.test(leaks), 'identities stay in the room');
});

test('clearing and retyping someone else\'s answers takes none of their credit', () => {
  const room = new Room(puzzle());
  const a = conn('a'), troll = conn('troll');
  room.join(a); room.join(troll);
  start(room, a);
  type(room, a, [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'T']], 1);
  type(room, troll, [[0, 0, ''], [1, 0, 'Q'], [2, 0, '']], 1);
  type(room, troll, [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'T']], 2);
  // A square a reveal fills after someone had solved it is still theirs.
  type(room, troll, [[0, 1, 'A']], 3);
  type(room, a, [[0, 1, 'Z']], 2);
  room.handle(a, { t: 'reveal', scope: 'square', x: 0, y: 1 });
  type(room, troll, [[2, 1, 'O'], [0, 2, 'B'], [1, 2, 'E'], [2, 2, 'D']], 4);
  assert.ok(room.solved);
  assert.deepEqual(room.solved.players.map((p) => [p.name, p.squares]), [['troll', 5], ['a', 3]]);
  assert.equal(room.solved.revealedSquares, 1);
  assert.equal(room.solved.wrong, 2, 'the Q and the Z');
});

test('given squares belong to nobody, and shares add up to the rest', () => {
  const p = puzzle();
  p.preRevealed = [[1, 0], [1, 2]];
  const room = new Room(p);
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, [[0, 0, 'C'], [2, 0, 'T'], [0, 1, 'A']], 1);
  room.handle(b, { t: 'reveal', scope: 'square', x: 2, y: 1 });
  type(room, b, [[0, 2, 'B'], [2, 2, 'D']], 1);
  assert.ok(room.solved);
  assert.equal(room.solved.squares, 6);
  const solvedBy = room.solved.players.reduce((n, pl) => n + pl.squares, 0);
  assert.equal(solvedBy, 5);
  assert.equal(room.solved.squares - solvedBy, 1, 'the one revealed');
});

test('the solved board shows who solved each square and when', async () => {
  let now = 1e6; // a clock at 0 would read as stopped
  const room = new Room(puzzle(), { now: () => now });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  now += 4000;
  type(room, b, [[0, 0, 'C']], 1);
  now += 5000;
  type(room, a, [[0, 0, '']], 1);
  type(room, a, ALL, 2);
  const s = room.snapshotFor(a);
  assert.equal(s.cells[0][0].by, b.color, 'b solved it, though a typed the letter standing');
  assert.equal(s.cells[0][0].t, 4);
  assert.equal(s.cells[2][2].by, a.color);
  assert.equal(s.cells[2][2].t, 9);
  assert.deepEqual(room.solved.last, [2, 2]);
});

test('while solving, a square shows who typed its letter, and no solve times', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, [[0, 0, 'C']], 1);
  type(room, b, [[0, 0, ''], [0, 0, 'C']], 1);
  const s = room.snapshotFor(a);
  assert.equal(s.cells[0][0].by, b.color);
  assert.equal(s.cells[0][0].t, undefined);
});

test('the group score: par pace for the puzzle\'s difficulty, with help costing time', () => {
  const solve = (p, play, seconds = 16) => {
    let now = 1e6;
    const room = new Room(p, { now: () => now });
    const a = conn('a');
    room.join(a);
    start(room, a);
    play(room, a);
    now += seconds * 1000;
    type(room, a, ALL, 9);
    return room.solved;
  };
  const monday = { ...puzzle(), daily: '2026-11-30' };
  const score = (par, time) => Math.round(100 + 40 * Math.log2(par / time));
  // 8 squares at Monday's 2.6 s: par is 20.8 s.
  assert.equal(solve(monday, () => {}).score, score(20.8, 16));
  assert.equal(solve(monday, () => {}, 8).score, score(20.8, 16) + 40, 'twice as fast, 40 more');
  assert.equal(solve({ ...puzzle(), difficulty: 'Saturday' }, () => {}).score, score(8 * 8, 16));
  assert.equal(solve(puzzle(), () => {}).score, score(8 * 3.5, 16), 'no difficulty: a Wednesday');
  // Wrong letters cost nothing; a check that finds one costs 2 squares' par,
  // a revealed square 8.
  const wrong = solve(monday, (room, a) => type(room, a, [[0, 0, 'X'], [1, 0, 'Y']], 1));
  assert.equal(wrong.score, score(20.8, 16));
  assert.equal(wrong.wrong, 2);
  const checked = solve(monday, (room, a) => {
    type(room, a, [[0, 0, 'X'], [1, 0, 'Y']], 1);
    room.handle(a, { t: 'check', scope: 'word', x: 0, y: 0, dir: 'across' });
  });
  assert.equal(checked.score, score(20.8, 16 + 4 * 2.6));
  assert.equal(checked.checks, 1);
  const revealed = solve(monday, (room, a) => room.handle(a, { t: 'reveal', scope: 'square', x: 0, y: 0 }));
  assert.equal(revealed.score, score(20.8, 16 + 8 * 2.6));
  // Checking letters that are right is free.
  const fine = solve(monday, (room, a) => {
    type(room, a, [[0, 0, 'C']], 1);
    room.handle(a, { t: 'check', scope: 'puzzle' });
  });
  assert.equal(fine.score, score(20.8, 16));
});

test('credit, solve times and the tally survive a reload', () => {
  let now = 1e6;
  const room = new Room(puzzle(), { now: () => now });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  now += 3000;
  type(room, b, [[0, 0, 'C'], [1, 0, 'Q']], 1);
  room.handle(a, { t: 'check', scope: 'square', x: 1, y: 0 });
  room.leave(b);
  room.leave(a);
  const again = new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())), now: () => now });
  const a2 = conn('a');
  again.join(a2);
  now += 7000;
  type(again, a2, ALL.slice(1), 1);
  assert.deepEqual(again.solved.players.map((p) => [p.name, p.squares]), [['a', 7], ['b', 1]]);
  assert.equal(again.snapshotFor(a2).cells[0][0].t, 3);
  assert.equal(again.solved.wrong, 1);
  assert.equal(again.solved.checks, 1);
  assert.equal(again.cells[0][1].h, true, 'the check found it wrong before anyone typed it right');
});

test('full but wrong grid sends one notQuite event', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  type(room, a, ALL.map(([x, y, v]) => [x, y, x === 0 && y === 0 ? 'Z' : v]), 1);
  type(room, a, [[2, 2, 'D']], 2);
  assert.equal(a.inbox.filter((m) => m.kind === 'notQuite').length, 1);
  // Nor again from the room rebuilt from storage, until it has been put right or emptied.
  const again = new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())) });
  const b = conn('a');
  again.join(b);
  const told = () => b.inbox.filter((m) => m.kind === 'notQuite').length;
  type(again, b, [[0, 0, 'Y']], 1);
  assert.equal(told(), 0);
  type(again, b, [[0, 0, '']], 2);
  type(again, b, [[0, 0, 'Z']], 3);
  assert.equal(told(), 1);
});

test('a resend is taken an edit at a time, and anything else in one is ignored', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  const edits = [{ seq: 1, cells: [[0, 0, 'X']], dir: 'across' }, null, 7, { t: 'delete', seq: 2, cells: [[0, 0, 'C'], [1, 0, 'A']], dir: 'down' }];
  room.handle(a, { t: 'resend', edits });
  assert.deepEqual([room.cells[0][0].v, room.cells[0][1].v, a.lastSeq], ['C', 'A', 2]);
  assert.deepEqual(room.history.map((c) => c.at(-1)), ['across', 'down', 'down']);
  room.handle(a, { t: 'resend', edits: Array(RESEND_MOST + 1).fill({ seq: 3, cells: [[2, 0, 'T']] }) });
  room.handle(a, { t: 'resend' });
  assert.equal(room.cells[0][2].v, '');
});

test('notQuite says where the last letter went and whose it was, not where the mistake is', () => {
  const heard = (wrongAt) => {
    const room = new Room(puzzle());
    const a = conn('a'), b = conn('b');
    room.join(a); room.join(b);
    start(room, a);
    type(room, a, ALL.slice(0, 7).map(([x, y, v]) => [x, y, `${x},${y}` === wrongAt ? 'Z' : v]), 1);
    type(room, b, [[2, 2, wrongAt === '2,2' ? 'Z' : 'D']], 1);
    const [msg] = a.inbox.filter((m) => m.kind === 'notQuite');
    assert.deepEqual(msg, { t: 'event', kind: 'notQuite', last: [2, 2], color: b.color });
    return msg;
  };
  assert.deepEqual(heard('0,0'), heard('1,2'));
  assert.deepEqual(heard('0,0'), heard('2,2'));
});

test('whoever fixes a full but wrong grid finds it, after a reload too', () => {
  let now = 1e6;
  const room = new Room(puzzle(), { now: () => now });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, ALL.slice(0, 4), 1);
  now += 4000;
  type(room, b, ALL.slice(4).map(([x, y, v]) => [x, y, x === 2 && y === 2 ? 'Z' : v]), 1);
  assert.deepEqual(room.tally.stuck, [[2, 2]]);
  const again = new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())), now: () => now });
  const a2 = conn('a');
  again.join(a2);
  type(again, a2, [[2, 2, 'D']], 2);
  const [pa, pb] = again.solved.players;
  assert.deepEqual(pa.badge, { kind: 'found', key: [[2, 2]], on: [] });
  assert.equal(pb.badge, undefined);
});

test('a fix that wasn\'t one of the wrong squares finds nothing', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, ALL.slice(0, 4), 1);
  type(room, b, ALL.slice(4).map(([x, y, v]) => [x, y, x === 2 && y === 2 ? 'Z' : v]), 1);
  // Cleared and retyped elsewhere, the wrong square fixed on the way.
  type(room, b, [[0, 2, ''], [2, 2, 'D']], 2);
  type(room, a, [[0, 2, 'B']], 2);
  assert.ok(room.solved);
  assert.ok(room.solved.players.every((p) => !p.badge));
});

test('a room saved mid-solve before squares were credited keeps its typists\' squares', () => {
  const saved = {
    started: true, elapsedMs: 42_000, ids: [], tally: { wrong: 0, checks: 0 },
    cells: puzzle().solution.map((row, y) => row.map((v, x) => (v === null ? null
      : x === 2 && y === 2 ? { v: '', o: 'typed', by: null, chk: null }
        : { v: x === 1 && y === 0 ? 'Q' : v, o: 'typed', by: y === 0 ? 'b' : 'a', chk: null }))),
  };
  let now = 1e6;
  const room = new Room(puzzle(), { saved, now: () => now });
  const a = conn('a');
  room.join(a);
  type(room, a, [[1, 0, 'A'], [2, 2, 'D']], 1);
  // b, who never came back, is a name the room never saw.
  assert.deepEqual(room.solved.players.map((p) => [p.name, p.squares]), [['a', 6], ['Someone', 2]], 'nothing counted as revealed');
  assert.equal(room.solved.revealedSquares, 0);
  assert.equal(room.cells[0][0].t, 42);
  assert.equal(typeof room.cells[0][0].by, 'number');
});

test('once solved, each square names its solver by place in players', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  type(room, b, [[0, 0, 'C']], 1);
  type(room, a, ALL.slice(1), 1);
  const s = room.snapshotFor(a);
  assert.deepEqual(s.solved.players.map((p) => p.name), ['a', 'b']);
  assert.equal(s.cells[0][0].p, 1);
  assert.equal(s.cells[2][2].p, 0);
});

test('room holds at most MAX_PLAYERS people, each in their own color', () => {
  const room = new Room(puzzle());
  const colors = new Set();
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const c = conn(`p${i}`);
    assert.equal(room.join(c), null);
    colors.add(c.color);
  }
  assert.equal(colors.size, MAX_PLAYERS);
  assert.match(room.join(conn('extra')), /already has/);
});

test('a player who comes back finds their color still theirs', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b'), c = conn('c');
  room.join(a); room.join(b);
  room.leave(b);
  room.join(c);
  const b2 = conn('b');
  room.join(b2);
  assert.equal(b2.color, b.color);
  assert.equal(new Set([a.color, b2.color, c.color]).size, 3);
});

test('players who left count toward the limit, once they have left a mark', () => {
  const room = new Room(puzzle());
  const conns = [];
  for (let i = 0; i < MAX_PLAYERS; i++) { conns.push(conn(`p${i}`)); room.join(conns[i]); }
  start(room, conns[0]);
  conns.forEach((c, i) => type(room, c, [ALL[i]], 1)); // a square each: the grid's eight
  room.leave(conns[7]);
  assert.match(room.join(conn('extra')), /already has/);
});

test('chat is a mark too', () => {
  const room = new Room(puzzle());
  const conns = [];
  for (let i = 0; i < MAX_PLAYERS; i++) { conns.push(conn(`p${i}`)); room.join(conns[i]); }
  room.handle(conns[7], { t: 'chat', text: 'hi' });
  room.leave(conns[7]);
  assert.match(room.join(conn('extra')), /already has/);
});

test('someone who left no mark gives up their place when the room needs it', () => {
  const room = new Room(puzzle());
  const conns = [];
  for (let i = 0; i < MAX_PLAYERS; i++) { conns.push(conn(`p${i}`)); room.join(conns[i]); }
  start(room, conns[0]);
  type(room, conns[6], [[0, 0, 'C']], 1);
  room.leave(conns[6]);
  room.leave(conns[7]);
  const extra = conn('extra');
  assert.equal(room.join(extra), null);
  assert.equal(extra.color, conns[7].color);
  assert.deepEqual(room.snapshotFor(extra).away.map((p) => p.name), ['p6'], 'p7 is forgotten');
  assert.match(room.join(conn('p7')), /already has/, 'and comes back as a newcomer');
  const p6 = conn('p6');
  assert.equal(room.join(p6), null);
  assert.equal(p6.color, conns[6].color);
});

test('a player who opens the room in another tab moves there, even when the room is full', () => {
  const room = new Room(puzzle());
  const conns = [];
  for (let i = 0; i < MAX_PLAYERS; i++) { conns.push(conn(`p${i}`)); room.join(conns[i]); }
  const again = conn('p0');
  assert.equal(room.join(again), null);
  assert.ok(conns[0].closed, 'the old tab is closed');
  assert.ok(!conns[1].closed);
  assert.equal(again.color, conns[0].color);
  const players = room.snapshotFor(again).players;
  assert.equal(players.length, MAX_PLAYERS);
  assert.equal(players.filter((p) => p.you).length, 1);
});

test('pause stops entries and the clock', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  room.handle(a, { t: 'pause' });
  assert.equal(room.runningSince, null);
  type(room, a, [[0, 0, 'C']], 1);
  assert.equal(room.cells[0][0].v, '');
});

test('everyone hears who paused, resumed, checked or revealed', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  const events = (c) => c.inbox.filter((m) => m.t === 'event' && m.kind !== 'start');
  room.handle(b, { t: 'pause' });
  assert.equal(room.snapshotFor(a).pausedBy, 'b');
  assert.equal(room.snapshotFor(b).pausedBy, null, 'the pause screen doesn’t name you to yourself');
  assert.deepEqual([a, b].map((c) => room.snapshotFor(c).pausedColor), [b.color, b.color]);
  room.handle(a, { t: 'resume' });
  assert.equal(room.snapshotFor(b).pausedBy, null);
  type(room, a, [[0, 0, 'C'], [1, 0, 'X']], 1);
  room.handle(b, { t: 'check', scope: 'word', x: 1, y: 0, dir: 'nonsense', extra: 1 });
  room.handle(b, { t: 'check', scope: 'word', x: 0, y: 2, dir: 'across' }); // nothing typed there: nothing to say
  room.handle(b, { t: 'reveal', scope: 'square', x: 2, y: 0 });
  room.handle(b, { t: 'reveal', scope: 'square', x: 2, y: 0 }); // already right
  room.handle(b, { t: 'check', scope: 'bogus' });
  assert.deepEqual(events(a), [
    { t: 'event', kind: 'pause', by: 'b', you: false },
    { t: 'event', kind: 'resume', by: 'a', you: true },
    { t: 'event', kind: 'check', scope: 'word', x: 1, y: 0, dir: 'across', by: 'b', you: false },
    { t: 'event', kind: 'reveal', scope: 'square', x: 2, y: 0, by: 'b', you: false },
  ]);
  assert.equal(events(b).length, 4);
  assert.ok(events(b).every((m) => m.you === (m.by === 'b')));
});

test('who paused survives serialize/restore', () => {
  const p = puzzle();
  const room = new Room(p);
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  room.handle(a, { t: 'pause' });
  const copy = new Room(p, { saved: JSON.parse(JSON.stringify(room.serialize())) });
  copy.join(b);
  assert.equal(copy.snapshotFor(b).pausedBy, 'a');
  assert.equal(copy.snapshotFor(b).pausedColor, a.color); // who isn't here
});

test('state survives serialize/restore', () => {
  const p = puzzle();
  const room = new Room(p);
  const a = conn('a');
  room.join(a);
  start(room, a);
  type(room, a, [[0, 0, 'C']], 1);
  room.handle(a, { t: 'chat', text: 'hi' });
  const copy = new Room(p, { saved: JSON.parse(JSON.stringify(room.serialize())) });
  assert.equal(copy.cells[0][0].v, 'C');
  assert.equal(copy.chat[0].text, 'hi');
});

test('chat is limited to two messages a second per connection', () => {
  let t = 1000;
  const room = new Room(puzzle(), { now: () => t });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  room.handle(a, { t: 'chat', text: 'one' });
  room.handle(a, { t: 'chat', text: 'dropped' });
  room.handle(b, { t: 'chat', text: 'other person' });
  t += 500;
  room.handle(a, { t: 'chat', text: 'two' });
  assert.deepEqual(room.chat.map((m) => m.text), ['one', 'other person', 'two']);
  assert.deepEqual(a.inbox.filter((m) => m.t === 'chatRejected'), [{ t: 'chatRejected', text: 'dropped' }]);
});

test('an edit can carry the cursor', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  room.handle(a, { t: 'start' });
  room.handle(a, { t: 'set', seq: 1, cells: [[0, 0, 'C']], cursor: { x: 1, y: 0, dir: 'across' } });
  assert.equal(room.cells[0][0].v, 'C');
  assert.deepEqual(a.cursor, { x: 1, y: 0, dir: 'across' });
  room.handle(a, { t: 'set', seq: 2, cells: [[0, 1, 'A']], cursor: null });
  assert.equal(room.cells[1][0].v, 'A');
});

// A started room whose sends wait for tick(), with everyone's inbox emptied.
function ticking(names = ['a', 'b', 'c']) {
  const queued = [];
  const room = new Room(puzzle(), { defer: (fn) => queued.push(fn) });
  const tick = () => { for (const fn of queued.splice(0)) fn(); };
  const conns = names.map((n) => conn(n));
  for (const c of conns) room.join(c);
  start(room, conns[0]);
  tick();
  for (const c of conns) c.inbox.length = 0;
  return { room, tick, conns };
}
const move = (room, c, x, y, dir = 'across') => room.handle(c, { t: 'cursor', x, y, dir });
const kinds = (c) => c.inbox.map((m) => m.t);

test('a cursor move tells the others where it went, and sends no snapshot', () => {
  const { room, tick, conns: [a, b, c] } = ticking();
  move(room, a, 2, 0, 'down');
  tick();
  assert.deepEqual(a.inbox, [], 'the mover hears nothing');
  for (const other of [b, c]) assert.deepEqual(other.inbox, [{ t: 'cursor', peer: a.peer, x: 2, y: 0, dir: 'down' }]);
});

test('cursor moves in one tick send each mover once, where they ended up', () => {
  const { room, tick, conns: [a, b, c] } = ticking();
  move(room, a, 1, 0);
  move(room, a, 2, 0);
  move(room, b, 0, 2, 'down');
  tick();
  assert.deepEqual(a.inbox, [{ t: 'cursor', peer: b.peer, x: 0, y: 2, dir: 'down' }]);
  assert.deepEqual(b.inbox, [{ t: 'cursor', peer: a.peer, x: 2, y: 0, dir: 'across' }]);
  assert.equal(c.inbox.length, 2);
});

test('a cursor move in the same tick as something everyone sees goes out in the snapshots', () => {
  const others = {
    edit: (room, [, b]) => type(room, b, [[0, 0, 'C']], 1),
    check: (room, [, b]) => room.handle(b, { t: 'check', scope: 'puzzle' }),
    pause: (room, [, b]) => room.handle(b, { t: 'pause' }),
    join: (room) => room.join(conn('d')),
    leave: (room, [, , c]) => room.leave(c),
    rename: (room, [, b]) => room.handle(b, { t: 'name', name: 'Bea' }),
    voice: (room, [, b]) => voice(room, b, true),
  };
  for (const [what, act] of Object.entries(others)) {
    const { room, tick, conns } = ticking();
    const [a, b] = conns;
    move(room, a, 2, 2);
    act(room, conns);
    tick();
    for (const c of [a, b]) {
      assert.ok(!kinds(c).includes('cursor'), `${what}: no cursor message`);
      assert.ok(kinds(c).includes('state'), `${what}: a snapshot`);
    }
    assert.deepEqual(lastState(b).players.find((p) => p.peer === a.peer).cursor, { x: 2, y: 2, dir: 'across' }, what);
  }
});

test('an edit the room ignores is still acknowledged, and its typist gets that snapshot instead of the cursors', () => {
  const ignored = {
    lobby: (room) => { room.started = false; },
    paused: (room, b) => room.handle(b, { t: 'pause' }),
    solved: (room, b) => type(room, b, ALL, 50),
    unchanged: (room, b) => type(room, b, [[0, 0, 'C']], 50),
  };
  for (const [when, setUp] of Object.entries(ignored)) {
    const { room, tick, conns: [a, b, c] } = ticking();
    setUp(room, b);
    tick();
    for (const x of [a, b, c]) x.inbox.length = 0;
    move(room, a, 2, 2);
    room.handle(b, { t: 'set', seq: 51, cells: [[0, 0, 'C']], cursor: { x: 1, y: 2, dir: 'across' } });
    tick();
    assert.deepEqual(kinds(b), ['state'], `${when}: the typist gets one snapshot`);
    assert.equal(b.inbox[0].ack, 51, when);
    assert.deepEqual(b.inbox[0].players.find((p) => p.peer === a.peer).cursor, { x: 2, y: 2, dir: 'across' }, when);
    assert.deepEqual(c.inbox, [
      { t: 'cursor', peer: a.peer, x: 2, y: 2, dir: 'across' },
      { t: 'cursor', peer: b.peer, x: 1, y: 2, dir: 'across' },
    ], `${when}: the others hear only the cursors`);
  }
});

test('an edit without a cursor, sent while paused, is acknowledged', () => {
  const { room, tick, conns: [a] } = ticking(['a']);
  room.handle(a, { t: 'pause' });
  tick();
  a.inbox.length = 0;
  type(room, a, [[0, 0, 'C']], 7);
  tick();
  assert.equal(lastState(a).ack, 7);
  assert.equal(room.cells[0][0].v, '');
});

test('a player who opens the room in another tab in the same tick as a cursor move gets only snapshots', () => {
  const { room, tick, conns: [a, b] } = ticking(['a', 'b']);
  move(room, a, 2, 2);
  const a2 = conn('a');
  room.join(a2);
  tick();
  assert.ok(a.closed);
  assert.deepEqual(kinds(a), [], 'the replaced tab hears nothing more');
  assert.ok(!kinds(b).includes('cursor'));
  assert.equal(lastState(b).players.length, 2);
});

test('a reloaded room sends cursor moves under the same peer', () => {
  const p = puzzle();
  const room = new Room(p);
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  const queued = [];
  const copy = new Room(p, { saved: JSON.parse(JSON.stringify(room.serialize())), defer: (fn) => queued.push(fn) });
  copy.reattach(a); copy.reattach(b);
  b.inbox.length = 0;
  move(copy, a, 1, 0);
  for (const fn of queued.splice(0)) fn();
  assert.deepEqual(b.inbox, [{ t: 'cursor', peer: a.peer, x: 1, y: 0, dir: 'across' }]);
});

test('rejects malformed entries', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  start(room, a);
  type(room, a, [[1, 1, 'A'], [0, 0, '<b>'], [9, 9, 'A'], [0, 0, 'TOOLONGVALUE']], 1);
  assert.equal(room.cells[1][1], null);
  assert.equal(room.cells[0][0].v, '');
});

test('clock and deferral come from the host', () => {
  let t = 1000;
  const queued = [];
  const room = new Room(puzzle(), { now: () => t, defer: (fn) => queued.push(fn) });
  const a = conn('a');
  room.join(a);
  start(room, a);
  t += 5000;
  assert.equal(room.elapsed(), 5000);
  type(room, a, [[0, 0, 'C']], 1);
  type(room, a, [[1, 0, 'A']], 2);
  assert.equal(queued.length, 1, 'snapshots coalesce until the host runs the deferred send');
  queued.shift()();
  assert.equal(a.inbox.findLast((m) => m.t === 'state').ack, 2);
});

test('a reloaded room keeps player colors and, with players still connected, the running clock', () => {
  let t = 1000;
  const p = puzzle();
  const room = new Room(p, { now: () => t });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  t += 4000;
  const saved = JSON.parse(JSON.stringify(room.serialize()));
  t += 6000; // asleep; players still connected

  const copy = new Room(p, { saved, now: () => t });
  copy.resumeClock(saved);
  copy.reattach(a); copy.reattach(b);
  assert.equal(copy.elapsed(), 10_000);
  copy.handle(a, { t: 'pause' });
  copy.handle(a, { t: 'resume' });
  assert.equal(copy.emptyMs, 0, 'there was someone here all along');
  assert.equal(copy.colorFor('b'), b.color);
  const c = conn('c');
  copy.join(c);
  assert.ok(![a.color, b.color].includes(c.color), 'newcomers still get a free color');

  // A plain restart (nobody connected) doesn't count the downtime.
  const cold = new Room(p, { saved, now: () => t });
  assert.equal(cold.elapsed(), 4000);
});

test('summary shows progress and who is there, not answers', () => {
  const room = new Room(puzzle());
  const a = conn('a'), a2 = conn('a'), b = conn('b');
  room.join(a); room.join(a2); room.join(b);
  start(room, a2);
  type(room, a2, [[0, 0, 'C'], [1, 0, 'X']], 1);
  const s = room.summary();
  assert.equal(s.grid, '++.' + '.#.' + '...');
  assert.deepEqual(s.players.map((p) => p.name), ['a', 'b'], 'one entry per person');
  const c = conn('c');
  room.join(c);
  assert.equal(c.color, s.next, 'the next player got another color than it said');
  assert.equal(s.solved, null);
  assert.ok(!JSON.stringify(s).includes('"T"'));
});

test('summary and the public puzzle carry a daily room’s date', () => {
  assert.equal(new Room({ ...puzzle(), daily: '2026-12-03' }).summary().daily, '2026-12-03');
  assert.equal(new Room(puzzle()).summary().daily, null);
});

test('a crossword takes no acrostic direction', async () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  start(room, a);
  room.handle(a, { t: 'cursor', x: 0, y: 0, dir: 'acrostic' });
  assert.equal(a.cursor, undefined);
  room.handle(a, { t: 'set', cells: [[1, 0, 'A']], dir: 'acrostic' });
  assert.equal(room.history[0][6], null);
  room.handle(a, { t: 'check', scope: 'word', x: 0, y: 0, dir: 'acrostic' });
  assert.equal(b.inbox.findLast((m) => m.kind === 'check').dir, 'across');
  assert.equal(room.cells[0][1].chk, 'right');
});

test('the explanation reaches players only once the puzzle is solved', () => {
  const room = new Room({ ...puzzle(), explanation: 'It was cats all along' });
  const a = conn('a');
  room.join(a);
  start(room, a);
  type(room, a, ALL.slice(0, -1), 1);
  const before = room.snapshotFor(a);
  assert.equal(before.explanation, null);
  assert.ok(!JSON.stringify(room.summary()).includes('cats'));
  type(room, a, ALL.slice(-1), 2);
  assert.ok(room.solved);
  assert.equal(room.snapshotFor(a).explanation, 'It was cats all along');
  assert.ok(!JSON.stringify(room.summary()).includes('cats'), 'not in the summary, which anyone with the link can read');
  assert.equal(new Room(puzzle()).snapshotFor(conn('b')).explanation, null);
});

test('a new room waits in the lobby until a player starts it', () => {
  let t = 1000;
  const room = new Room(puzzle(), { now: () => t });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  t += 5000;
  assert.equal(room.elapsed(), 0, 'the clock waits for the start');
  type(room, a, [[0, 0, 'C']], 1);
  room.handle(a, { t: 'reveal', scope: 'square', x: 1, y: 0 });
  room.handle(a, { t: 'pause' });
  assert.equal(room.cells[0][0].v, '');
  assert.equal(room.cells[0][1].v, '');
  assert.equal(room.paused, false);
  room.handle(a, { t: 'chat', text: 'ready?' });
  assert.equal(room.chat.length, 1, 'chat works in the lobby');

  start(room, b);
  assert.equal(room.started, true);
  assert.ok(a.inbox.some((m) => m.t === 'event' && m.kind === 'start' && m.by === 'b'));
  t += 3000;
  assert.equal(room.elapsed(), 3000);
  type(room, a, [[0, 0, 'C']], 1);
  assert.equal(room.cells[0][0].v, 'C');
  assert.equal(room.snapshotFor(a).started, true);
  assert.equal(room.summary().started, true);
});

// A lobby whose clock moves only by pass().
function gathering(...names) {
  let t = 1000, timers = [];
  const after = (fn, ms) => { const e = { fn, at: t + ms }; timers.push(e); return () => { timers = timers.filter((x) => x !== e); }; };
  const room = new Room(puzzle(), { now: () => t, after });
  const players = names.map(conn);
  for (const c of players) room.join(c);
  const pass = (ms) => { t += ms; for (const e of timers.filter((x) => x.at <= t)) { timers = timers.filter((x) => x !== e); e.fn(); } };
  const ready = (...who) => { for (const c of who) room.handle(c, { t: 'ready' }); };
  return { room, players, pass, ready, timers: () => timers.length };
}

test('being ready starts nothing, and Start does after a countdown', () => {
  const { room, players: [a, b], pass, ready } = gathering('a', 'b');
  ready(a);
  assert.deepEqual(room.snapshotFor(b).players.map((p) => p.ready), [true, false]);
  ready(b);
  pass(60_000);
  assert.equal(room.started, false);
  assert.equal(room.snapshotFor(b).startsIn, null);
  room.handle(a, { t: 'start' });
  assert.equal(room.snapshotFor(b).startsIn, 3000);
  pass(2000);
  room.handle(b, { t: 'start' }); // already on its way
  assert.equal(room.snapshotFor(b).startsIn, 1000);
  assert.equal(room.started, false);
  pass(1000);
  assert.equal(room.started, true);
  assert.equal(room.snapshotFor(a).startsIn, null);
  assert.equal(room.elapsed(), 0, 'the clock starts with the grid');
  const heard = (c) => c.inbox.filter((m) => m.t === 'event');
  assert.deepEqual(heard(a), [{ t: 'event', kind: 'start', by: 'a', you: true }]);
  assert.deepEqual(heard(b), [{ t: 'event', kind: 'start', by: 'a', you: false }]);
});

test('it starts only once everyone there is ready, and anyone can stop the countdown', () => {
  const { room, players: [a, b, c], pass, ready, timers } = gathering('a', 'b', 'c');
  ready(a, b);
  for (const x of [a, c]) room.handle(x, { t: 'start' });
  assert.equal(room.countdown, null, 'c is not ready');
  ready(c);
  room.handle(a, { t: 'start' });
  pass(1000);
  ready(c); // neither stops it nor starts it again
  assert.equal(room.snapshotFor(c).startsIn, 2000);
  room.handle(b, { t: 'wait' });
  assert.equal(room.countdown, null);
  assert.equal(timers(), 0);
  pass(10_000);
  assert.equal(room.started, false);
  assert.ok([a, b, c].every((x) => x.ready), 'waiting leaves them ready');
  room.handle(c, { t: 'start' });
  pass(3000);
  room.handle(a, { t: 'wait' }); // too late
  assert.equal(room.started, true);
});

test('someone who leaves holds nobody up', () => {
  const { room, players: [a, b, c], ready } = gathering('a', 'b', 'c');
  ready(a, b);
  room.leave(c);
  room.handle(a, { t: 'start' });
  assert.ok(room.countdown);
});

test('someone alone starts at once, and never by being ready', () => {
  const { room, players: [a], pass, ready } = gathering('a');
  ready(a);
  pass(10_000);
  assert.equal(room.started, false);
  room.handle(a, { t: 'start' });
  assert.equal(room.started, true);
});

test('who comes and goes in the lobby', () => {
  const { room, players: [a, b], pass, ready, timers } = gathering('a', 'b', 'c');
  const back = (name) => { const c = conn(name); room.join(c); return c; };
  // A dropped socket doesn't lose anyone their place, or stop the countdown.
  ready(...room.conns);
  room.handle(b, { t: 'start' });
  room.leave(a);
  const a2 = back('a');
  assert.ok(a2.ready && room.countdown);
  // Nor does another tab.
  const a3 = back('a');
  assert.ok(a2.closed && a3.ready && room.countdown);
  // Someone new does, and one who dropped out before they were ready.
  const d = back('d');
  assert.equal(room.countdown, null);
  room.leave(d);
  room.handle(b, { t: 'start' });
  assert.ok(room.countdown);
  assert.equal(back('d').ready, false);
  assert.equal(room.countdown, null);
  // Gone longer, they have to say so again.
  room.leave(a3);
  pass(61_000);
  const a4 = back('a');
  assert.equal(a4.ready, false);
  // Nobody left to start it for.
  ready(...room.conns);
  room.handle(b, { t: 'start' });
  assert.ok(room.countdown);
  for (const x of [...room.conns]) room.leave(x);
  assert.equal(timers(), 0);
  assert.equal(room.started, false);
});

test('the lobby survives a reload', () => {
  const p = puzzle();
  const room = new Room(p);
  room.join(conn('a'));
  const saved = JSON.parse(JSON.stringify(room.serialize()));
  assert.equal(new Room(p, { saved }).started, false);
});

test('players can change their name, in the lobby or mid-solve', async () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  room.handle(a, { t: 'chat', text: 'hi' });
  room.handle(a, { t: 'name', name: '  Ann <b>Lee</b> ' });
  assert.equal(a.name, 'Ann bLeeb', 'cleaned like a name given on joining');
  assert.ok(b.inbox.some((m) => m.t === 'event' && m.kind === 'rename' && m.from === 'a' && m.to === 'Ann bLeeb'));
  assert.ok(!a.inbox.some((m) => m.kind === 'rename'), 'the player who changed it isn’t told');
  await flush();
  assert.deepEqual(b.inbox.findLast((m) => m.t === 'state').players.map((p) => p.name), ['Ann bLeeb', 'b']);
  assert.equal(room.summary().players[0].name, 'Ann bLeeb');
  assert.equal(room.chat[0].name, 'a', 'past chat keeps the old name');

  start(room, b);
  const events = b.inbox.length;
  for (const name of ['', '<>', 'Ann bLeeb', 42, null]) room.handle(a, { t: 'name', name });
  assert.equal(a.name, 'Ann bLeeb', 'empty, unusable or unchanged names are ignored');
  assert.ok(!b.inbox.slice(events).some((m) => m.kind === 'rename'));
  room.handle(a, { t: 'name', name: 'Ann' });
  assert.equal(a.name, 'Ann');
});

// ---------- voice ----------
// The call itself is in call.test.mjs; here, what a room shows of it.

const lastState = (c) => c.inbox.findLast((m) => m.t === 'state');
// In the room's own call unless more says another.
const voice = (room, c, on, more = {}) => room.handle(c, on ? { t: 'voice', on, muted: false, call: room.call, peer: `peer-${c.name}`, ...more } : { t: 'voice', on, ...more });
const OTHER = 'o'.repeat(22);

test('every player has a peer id, stable per person and never their player id', async () => {
  const p = puzzle();
  const room = new Room(p);
  const a = conn('p:secret-a'), b = conn('p:secret-b');
  a.name = 'Ann'; b.name = 'Bo';
  room.join(a); room.join(b);
  await flush();
  const peers = lastState(b).players.map((x) => x.peer);
  assert.equal(peers.length, 2);
  assert.notEqual(peers[0], peers[1]);
  assert.ok(peers.every((x) => /^[A-Za-z0-9_-]{11}$/.test(x)));
  assert.ok(!JSON.stringify(lastState(b)).includes('secret'), 'no identities in snapshots');
  assert.deepEqual(lastState(b).players.map((x) => x.voice), [null, null]);

  // Another tab, or a reconnect, is the same peer; so is a reloaded room with the socket still open.
  const a2 = conn('p:secret-a');
  room.join(a2);
  assert.equal(a2.peer, a.peer);
  const copy = new Room(p, { saved: JSON.parse(JSON.stringify(room.serialize())) });
  copy.reattach(a2); copy.reattach(b);
  const a3 = conn('p:secret-a');
  copy.join(a3);
  assert.equal(a3.peer, a.peer);
});

test('a room shows who is in voice, and tells those who aren’t of a press on Join or Leave', async () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b'), c = conn('c');
  for (const x of [a, b, c]) room.join(x);
  voice(room, c, true);
  voice(room, a, true, { say: true });
  await flush();
  assert.match(lastState(b).call, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(lastState(b).players.map((p) => p.voice), [{ muted: false, peer: 'peer-a' }, null, { muted: false, peer: 'peer-c' }]);
  const told = (x) => x.inbox.filter((m) => m.kind === 'voice').map((m) => [m.name, m.on]);
  assert.deepEqual(told(b), [['a', true]], 'not of c, who came in already talking');
  assert.deepEqual([told(a), told(c)], [[], []], 'the call tells those in it');

  voice(room, a, true, { muted: true, say: true });
  await flush();
  assert.deepEqual(lastState(b).players[0].voice, { muted: true, peer: 'peer-a' });
  voice(room, a, false, { say: true });
  await flush();
  assert.equal(lastState(b).players[0].voice, null);
  assert.deepEqual(told(b), [['a', true], ['a', false]]);

  for (const bad of [{ on: 'yes' }, { call: 'short' }, { peer: 'has space' }, { peer: undefined }]) voice(room, a, true, bad);
  await flush();
  assert.equal(lastState(b).players[0].voice, null);

  // Another tab, or a reconnect, isn't in it until its page says so.
  const c2 = conn('c');
  room.join(c2);
  await flush();
  assert.ok(lastState(b).players.every((p) => !p.voice));
});

test('everyone in voice in a room is in one call: the one the first of them is in', async () => {
  const room = new Room(puzzle());
  const own = room.call;
  const a = conn('a'), b = conn('b'), c = conn('c');
  for (const x of [a, b, c]) room.join(x);
  voice(room, a, true);
  await flush();
  voice(room, b, true, { call: OTHER, say: true });
  await flush();
  assert.equal(lastState(b).call, own, 'told which to move to');
  assert.deepEqual(lastState(c).players.map((p) => !!p.voice), [true, false, false], 'b can’t be heard here');
  assert.ok(!c.inbox.some((m) => m.kind === 'voice'), 'nor said to be in voice');
  voice(room, b, true, { call: own });
  await flush();
  assert.deepEqual(lastState(c).players.map((p) => !!p.voice), [true, true, false]);

  // With nobody in voice, someone brings the call they're in...
  voice(room, a, false); voice(room, b, false);
  voice(room, b, true, { call: OTHER });
  await flush();
  assert.equal(lastState(c).call, OTHER);
  // ...and takes it with them: it doesn't stay behind for whoever's next.
  room.leave(b);
  await flush();
  assert.equal(lastState(c).call, own);
  assert.equal(new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())) }).call, own);
  assert.equal(new Room(puzzle(), { call: OTHER }).voiceCall(), OTHER, 'a room can be opened with a call to carry on');
});

test('however people come, go and join, those in voice in a room are in one call', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const calls = ['x', 'y', 'z'].map((s) => s.repeat(22));
  const room = new Room(puzzle());
  const all = ['a', 'b', 'c', 'd'].map(conn);
  for (let i = 0; i < 3000; i++) {
    const p = all[rnd(4)];
    if (!room.conns.has(p)) room.join(p);
    else if (rnd(5) === 0) room.leave(p);
    else voice(room, p, rnd(3) > 0, { call: calls[rnd(3)] });
    const inVoice = [...room.conns].filter((c) => c.voice);
    assert.ok(new Set(inVoice.map((c) => c.voice.call)).size <= 1);
    assert.equal(room.voiceCall(), inVoice[0]?.voice.call ?? room.call);
  }
});

test('a room nobody has talked in for hours has a new call', async () => {
  let t = 1e9;
  const hours = (n) => { t += n * 3600_000; };
  const room = new Room(puzzle(), { call: OTHER, now: () => t });
  const a = conn('a'), b = conn('b');
  room.join(a);
  voice(room, a, true);
  hours(5);
  room.join(b);
  assert.equal(room.voiceCall(), OTHER, 'a is talking');
  room.leave(a);
  hours(2);
  const later = new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())), now: () => t });
  later.join(conn('a'));
  assert.equal(later.call, OTHER, 'the same evening');
  hours(2);
  const c = conn('c');
  later.join(c);
  await flush();
  assert.notEqual(later.call, OTHER);
  assert.match(lastState(c).call, /^[A-Za-z0-9_-]{22}$/);
  const { call } = later;
  later.join(conn('d'));
  assert.equal(later.call, call, 'and keeps it');
});

test('someone opening another room is said in the chat', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  room.leave(a);
  const to = { id: 'x'.repeat(22), title: 'Saturday' };
  room.opened('a', { identity: 'a', name: 'Ann' }, to);
  const said = b.inbox.findLast((m) => m.t === 'chat').message;
  assert.deepEqual({ ...said, at: 0 }, { at: 0, name: 'Ann', color: a.color, text: 'opened Saturday', to });
  room.opened('b', { identity: 'c', name: 'Cy' }, to);
  assert.deepEqual({ ...room.chat[1], at: 0 }, { at: 0, name: 'Cy', color: null, text: 'opened Saturday', to }, 'b’s friend, who hasn’t been here');
  room.opened('stranger', { identity: 'a', name: 'Ann' }, to);
  assert.equal(room.chat.length, 2, 'not where nobody in the call has been');
  assert.deepEqual(new Room(puzzle(), { saved: JSON.parse(JSON.stringify(room.serialize())) }).chat[0].to, to);
});

test('a room is news once, of whoever opened it, to the call they opened it from', () => {
  const again = (r) => new Room(puzzle(), { saved: JSON.parse(JSON.stringify(r.serialize())) });
  const room = new Room(puzzle(), { call: OTHER });
  assert.equal(room.news(OTHER, 'a'), null, 'nobody has come in');
  room.join(conn('a')); room.join(conn('b'));
  assert.equal(room.news(OTHER, 'b'), null, 'b only came along');
  assert.equal(room.news('z'.repeat(22), 'a'), null, 'other people’s call');
  const next = again(room);
  assert.equal(next.news(OTHER, 'a'), puzzle().title);
  assert.equal(next.news(OTHER, 'a'), null);
  assert.equal(again(next).news(OTHER, 'a'), null);
});

test('a room opened from no call is news of its first player, and takes up their call', () => {
  const again = (r) => new Room(puzzle(), { saved: JSON.parse(JSON.stringify(r.serialize())) });
  const room = again(new Room(puzzle()));
  assert.equal(room.news(OTHER, 'a'), null, 'nobody has come in');
  room.join(conn('a'));
  assert.equal(room.news(OTHER, 'b'), null, 'b isn’t here');
  assert.equal(room.news(OTHER, 'a'), puzzle().title);
  assert.equal(room.voiceCall(), OTHER);
  assert.equal(room.news(OTHER, 'a'), null, 'once');
  assert.equal(again(room).news('z'.repeat(22), 'a'), null);

  // Their own page again, from another tab, is no leaving.
  const tabs = new Room(puzzle());
  tabs.join(conn('a')); tabs.join(conn('a'));
  assert.equal(tabs.news(OTHER, 'a'), puzzle().title);

  const shared = new Room(puzzle()), b = conn('b'), { call } = shared;
  shared.join(conn('a')); shared.join(b);
  shared.leave(b);
  assert.equal(shared.news(OTHER, 'a'), null, 'someone else has been in');
  assert.equal(shared.call, call);

  const old = new Room(puzzle()), a = conn('a');
  old.join(a);
  old.leave(a);
  old.join(conn('a'));
  assert.equal(again(old).news(OTHER, 'a'), null, 'a has been before');
});

test('players who have left are listed as away, by name and color', () => {
  const room = new Room(puzzle());
  const a = conn('a'), b = conn('b'), c = conn('c');
  room.join(a); room.join(b); room.join(c);
  assert.deepEqual(room.snapshotFor(a).away, []);
  room.leave(b);
  room.leave(c);
  assert.deepEqual(room.snapshotFor(a).away, [{ name: 'b', color: b.color }, { name: 'c', color: c.color }]);
  room.join(conn('b'));
  assert.deepEqual(room.snapshotFor(a).away.map((p) => p.name), ['c'], 'back again');

  const reloaded = new Room(puzzle(), { saved: room.serialize() });
  const a2 = conn('a');
  reloaded.join(a2);
  assert.deepEqual(reloaded.snapshotFor(a2).away.map((p) => p.name), ['b', 'c'], 'and after a reload');
});

test('people lists everyone who has been in, with the squares they solved, and no identities', () => {
  const room = new Room(puzzle());
  const a = conn('p:alice'), b = conn('p:bob');
  a.name = 'Alice'; b.name = 'Bob';
  room.join(a); room.join(b);
  start(room, a);
  type(room, a, [[0, 0, 'C'], [1, 0, 'A']], 1);
  type(room, b, [[2, 0, 'T'], [0, 1, 'X']], 1);
  room.leave(b);
  const people = room.people();
  assert.deepEqual(people.map(({ name, here, letters }) => ({ name, here, letters })), [
    { name: 'Alice', here: true, letters: 2 },
    { name: 'Bob', here: false, letters: 1 },
  ]);
  assert.ok(people.every((p) => p.color));
  assert.ok(!JSON.stringify(people).includes('p:'));
});

test('any player can delete the room for everyone, and each hears who did', async () => {
  let destroyed = 0;
  const room = new Room(puzzle(), { destroy: async () => { destroyed++; } });
  const a = conn('a'), b = conn('b'), outsider = conn('c');
  room.join(a); room.join(b);
  await room.handle(outsider, { t: 'delete' });
  assert.equal(destroyed, 0, 'only someone in the room');
  await room.handle(b, { t: 'delete' });
  assert.equal(destroyed, 1);
  assert.deepEqual(a.inbox.at(-1), { t: 'deleted', by: 'b', you: false });
  assert.deepEqual(b.inbox.at(-1), { t: 'deleted', by: 'b', you: true });
});

// ---------- presses while waiting ----------

// A room with a clock to move on, its storage writes counted, and each
// player's messages since the last look.
function poking(names = ['a', 'b', 'c']) {
  const at = { now: 1000 };
  const saves = { n: 0 };
  const queued = [];
  const room = new Room(puzzle(), { now: () => at.now, onChange: () => { saves.n++; }, defer: (fn) => queued.push(fn) });
  const conns = names.map(conn);
  for (const c of conns) room.join(c);
  const tick = () => { for (const fn of queued.splice(0)) fn(); };
  const heard = () => {
    tick();
    return conns.map((c) => c.inbox.splice(0));
  };
  heard();
  return { room, at, saves, conns, heard };
}

test('a press in the lobby goes to the others, with the presser’s color', () => {
  const { room, conns: [a, b], heard } = poking();
  room.handle(a, { t: 'poke', peer: b.peer, i: 2 });
  const poke = { t: 'poke', color: a.color, peer: b.peer, i: 2 };
  assert.deepEqual(heard(), [[], [poke], [poke]]);
});

test('a press on a paused board goes to the others, black squares too', () => {
  const { room, at, conns: [a, b], heard } = poking();
  start(room, a);
  room.handle(a, { t: 'pause' });
  heard();
  room.handle(b, { t: 'poke', x: 2, y: 0 });
  at.now += 1000;
  room.handle(b, { t: 'poke', x: 1, y: 1 });
  const pokes = [{ t: 'poke', color: b.color, x: 2, y: 0 }, { t: 'poke', color: b.color, x: 1, y: 1 }];
  assert.deepEqual(heard(), [pokes, [], pokes]);
});

test('a press is nothing while playing and once solved', () => {
  const { room, at, conns: [a, b], heard } = poking();
  const press = () => {
    at.now += 1000;
    for (const where of [{ x: 0, y: 0 }, { peer: b.peer, i: 0 }]) room.handle(a, { t: 'poke', ...where });
  };
  start(room, a);
  heard();
  press();
  assert.deepEqual(heard(), [[], [], []]);
  type(room, a, ALL, 1);
  assert.ok(room.solved);
  heard();
  press();
  assert.deepEqual(heard(), [[], [], []]);
});

test('a press changes nothing: no save, no snapshot, and the room stays paused or in its lobby', () => {
  const { room, at, saves, conns: [a, b], heard } = poking();
  for (const where of [{ peer: b.peer, i: 0 }, { x: 0, y: 0 }]) {
    const before = JSON.stringify(room.serialize()), saved = saves.n;
    at.now += 1000;
    room.handle(a, { t: 'poke', ...where });
    const [, others] = heard();
    assert.deepEqual(others.map((m) => m.t), ['poke']);
    assert.equal(JSON.stringify(room.serialize()), before);
    assert.equal(saves.n, saved);
    if (!room.started) {
      start(room, a);
      room.handle(a, { t: 'pause' });
      heard();
    }
  }
  assert.ok(room.paused);
});

test('presses that make no sense go nowhere', () => {
  const { room, at, conns: [a, b], heard } = poking();
  const outsider = conn('x');
  const bad = (c, list) => {
    for (const where of list) {
      at.now += 1000;
      room.handle(c, { t: 'poke', ...where });
      assert.deepEqual(heard(), [[], [], []], JSON.stringify(where));
    }
  };
  const lobby = [{}, { peer: b.peer }, { i: 0 }, { peer: 'nobody', i: 0 }, { peer: b.peer, i: -1 }, { peer: b.peer, i: 24 }, { peer: b.peer, i: 1.5 },
    { peer: b.peer, i: '0' }, { peer: [b.peer], i: 0 }, { peer: 'b', i: 0 }, { x: 0, y: 0 }];
  bad(a, lobby);
  bad(outsider, [{ peer: b.peer, i: 0 }]);
  start(room, a);
  room.handle(a, { t: 'pause' });
  heard();
  bad(a, [{}, { x: 0 }, { x: -1, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }, { x: 0.5, y: 0 }, { x: '0', y: 0 }, { x: NaN, y: 0 }, { peer: b.peer, i: 0 }]);
  bad(outsider, [{ x: 0, y: 0 }]);
});

test('only what a press is gets passed on', () => {
  const { room, conns: [a, b], heard } = poking();
  room.handle(a, { t: 'poke', peer: b.peer, i: 1, color: 'red', by: 'b', x: 1, junk: 'x'.repeat(100) });
  assert.deepEqual(heard()[1], [{ t: 'poke', color: a.color, peer: b.peer, i: 1 }]);
});

test('presses are limited to one every 200 ms per connection', () => {
  const { room, at, conns: [a, b], heard } = poking();
  const press = (c, i) => room.handle(c, { t: 'poke', peer: a.peer, i });
  press(a, 0);
  press(a, 1);
  press(b, 2);
  at.now += 199;
  press(a, 3);
  at.now += 1;
  press(a, 4);
  assert.deepEqual(heard()[2].map((m) => m.i), [0, 2, 4]);
});

// The letters a history makes, by the rules its comment in core/room.mjs gives.
function replay(p, history) {
  const board = p.solution.map((row) => row.map((v) => (v === null ? null : '')));
  for (const [x, y] of p.preRevealed) board[y][x] = p.solution[y][x];
  for (const [kind, , , ...what] of history) {
    if (kind === 'set') {
      const [x, y, v] = what;
      board[y][x] = v;
    } else if (kind === 'reveal') {
      const [{ scope, x, y, dir }] = what;
      const cells = scope === 'square' ? [[x, y]]
        : scope === 'word' ? p.words.find((w) => w.dir === dir && w.cells.some(([a, b]) => a === x && b === y)).cells
          : p.solution.flatMap((row, b) => row.flatMap((v, a) => (v === null ? [] : [[a, b]])));
      for (const [a, b] of cells) board[b][a] = p.solution[b][a];
    }
  }
  return board;
}
const letters = (room) => room.cells.map((row) => row.map((c) => c && c.v));

test('the history has every change to the board, with who and when, and makes the board again', () => {
  let now = 1000;
  const p = { ...puzzle(), preRevealed: [[2, 2]] };
  const room = new Room(p, { now: () => now });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  type(room, a, [[0, 0, 'C']], 1); // in the lobby: nothing
  start(room, a);
  now += 1500;
  room.handle(a, { t: 'set', seq: 2, cells: [[0, 0, 'x'], [1, 0, 'A']], dir: 'across', cursor: { x: 2, y: 0, dir: 'down' } });
  type(room, a, [[0, 0, 'X'], [1, 1, 'Q'], [2, 2, 'Q']], 3); // the same letter, a block, a given square
  now += 500;
  room.handle(b, { t: 'check', scope: 'word', x: 0, y: 0, dir: 'across' });
  room.handle(b, { t: 'check', scope: 'square', x: 0, y: 1, dir: 'down' }); // empty
  room.handle(b, { t: 'set', seq: 1, cells: [[0, 0, '']], dir: 'sideways' });
  room.handle(a, { t: 'pause' });
  now += 60_000; // off the clock
  type(room, b, [[0, 0, 'C']], 2); // while paused: nothing
  room.handle(a, { t: 'resume' });
  now += 1000;
  room.handle(a, { t: 'reveal', scope: 'word', x: 0, y: 0, dir: 'down' });
  room.handle(a, { t: 'reveal', scope: 'square', x: 0, y: 0, dir: 'down' }); // already right
  assert.deepEqual(room.history, [
    ['set', 1500, 0, 0, 0, 'X', 'across'],
    ['set', 1500, 0, 1, 0, 'A', 'across'],
    ['check', 2000, 1, { scope: 'word', x: 0, y: 0, dir: 'across' }],
    ['set', 2000, 1, 0, 0, '', null],
    ['reveal', 3000, 0, { scope: 'word', x: 0, y: 0, dir: 'down' }],
  ]);
  assert.deepEqual(replay(p, room.history), letters(room));

  const again = new Room(p, { saved: JSON.parse(JSON.stringify(room.serialize())), now: () => now });
  assert.deepEqual(again.history, room.history, 'it survives a reload');
  again.join(a);
  type(again, a, ALL, 4);
  assert.ok(again.solved);
  assert.deepEqual(replay(p, again.history), p.solution, 'up to the last letter');
});

test('players get every letter once it’s solved, ahead of hearing so, and not before', async () => {
  let now = 10_000;
  const room = new Room({ ...puzzle(), preRevealed: [[2, 2]] }, { now: () => now });
  const a = conn('a'), b = conn('b'), c = conn('c');
  const told = (p) => p.inbox.filter((m) => m.t === 'history');
  room.join(a); room.join(b);
  start(room, a);
  now += 1000;
  type(room, a, [[0, 0, 'X'], [2, 0, 'T']], 1);
  now += 1000;
  room.handle(a, { t: 'check', scope: 'puzzle' });
  type(room, b, [[0, 0, '']], 1);
  now += 1000;
  room.handle(b, { t: 'reveal', scope: 'word', x: 0, y: 0, dir: 'across' });
  room.join(c);
  await flush();
  assert.deepEqual([a, b, c].flatMap(told), []);
  type(room, a, ALL, 2);
  await flush();
  assert.ok(room.solved);
  const letters = [
    [1000, 0, 0, 'X'], [1000, 2, 0, 'T'], [2000, 0, 0, ''], [3000, 0, 0, 'C'], [3000, 1, 0, 'A'],
    [3000, 0, 1, 'A'], [3000, 2, 1, 'O'], [3000, 0, 2, 'B'], [3000, 1, 2, 'E'],
  ];
  for (const p of [a, b, c]) {
    assert.deepEqual(told(p), [{ t: 'history', letters }]);
    assert.ok(p.inbox.findIndex((m) => m.t === 'history') < p.inbox.findIndex((m) => m.t === 'state' && m.solved));
  }
  const late = conn('d');
  room.join(late);
  assert.deepEqual(told(late), [{ t: 'history', letters }]);
  room.history = null;
  const later = conn('e');
  room.join(later);
  assert.deepEqual(told(later), [], 'none from a room without the whole of it');
});

test('a history is the whole solve or null', () => {
  const room = new Room(puzzle());
  const a = conn('a');
  room.join(a);
  const old = () => { const { history, ...saved } = room.serialize(); return JSON.parse(JSON.stringify(saved)); };
  assert.deepEqual(new Room(puzzle(), { saved: old() }).history, [], 'saved in the lobby, before rooms kept one');
  start(room, a);
  type(room, a, [[0, 0, 'C']], 1);
  const under = new Room(puzzle(), { saved: old() });
  under.join(a);
  type(under, a, [[1, 0, 'A']], 2);
  assert.equal(under.history, null, 'saved mid-solve, before rooms kept one');
  assert.equal(new Room(puzzle(), { saved: JSON.parse(JSON.stringify(under.serialize())) }).history, null);

  for (let i = 1; i < HISTORY_MAX; i++) type(room, a, [[0, 0, i % 2 ? 'X' : 'Y']], i + 1);
  assert.equal(room.history.length, HISTORY_MAX);
  type(room, a, [[0, 0, 'C']], HISTORY_MAX + 1);
  assert.equal(room.history, null, 'too long to keep');
  assert.equal(room.cells[0][0].v, 'C', 'the solve goes on');
});

test('played says how a solve went, finished or not, without saying who', () => {
  let now = 10_000;
  const room = new Room(puzzle(), { now: () => now });
  const a = conn('p:secret-a'), b = conn('p:secret-b');
  a.name = 'Ann'; b.name = 'Bo';
  room.join(a); room.join(b);
  start(room, a);
  room.handle(a, { t: 'chat', text: 'hello there' });
  now += 5000;
  type(room, b, [[0, 0, 'X']], 1);
  const half = room.played();
  assert.deepEqual([half.started, half.elapsedMs, half.solved, half.history], [true, 5000, null, [['set', 5000, 1, 0, 0, 'X', null]]]);
  assert.deepEqual(half.puzzle.solution, puzzle().solution);
  type(room, a, ALL, 1);
  const done = room.played();
  assert.equal(done.solved.seconds, 5);
  assert.equal(done.solved.wrong, 1);
  assert.equal(done.history.length, 9);
  assert.doesNotMatch(JSON.stringify([half, done]), /secret|Ann|Bo\b|hello|#0267c7/);
});

test('a group typing wrong letters isn’t quiet', () => {
  for (const [tries, badge] of [[[], 'unstuck'], [[60, 120, 180], undefined]]) {
    let now = 10_000;
    const room = new Room(puzzle(), { now: () => now });
    const a = conn('a'), b = conn('b');
    room.join(a); room.join(b);
    start(room, a);
    const from = now;
    type(room, a, ALL.slice(0, 2), 1);
    tries.forEach((s, i) => { now = from + s * 1000; type(room, a, [[2, 0, i % 2 ? 'X' : 'Y']], 2 + i); });
    now = from + 200_000;
    type(room, b, ALL.slice(2), 1);
    assert.equal(room.solved.players.find((p) => p.name === 'b').badge?.kind, badge);
  }
});

test('a ping goes to everyone, saves nothing, and points only at a word that’s there', () => {
  let saves = 0, time = 0;
  const room = new Room(puzzle(), { onChange: () => { saves++; }, now: () => time });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  const pings = () => b.inbox.filter((m) => m.kind === 'point');
  const ping = (at) => { time += 1000; room.handle(a, { t: 'point', ...at }); };
  const word = { x: 2, y: 1, dir: 'down' };
  ping(word);
  assert.equal(pings().length, 0, 'not in the lobby');
  start(room, a);
  const before = saves;
  ping({ ...word, junk: 1 });
  for (const at of [{ ...word, x: 1 }, { ...word, dir: 'across' }, { ...word, dir: 'acrostic' }, { x: 2, y: 1 }, { ...word, y: '1' }, {}]) ping(at);
  assert.deepEqual(pings(), [{ t: 'event', kind: 'point', by: 'a', you: false, color: a.color, ...word }]);
  assert.equal(saves, before);
  time += 10_000;
  for (let i = 0; i < 9; i++) room.handle(a, { t: 'point', ...word });
  assert.equal(pings().length, 1 + 6, 'a few at once');
  time += 1000;
  for (let i = 0; i < 3; i++) room.handle(a, { t: 'point', ...word });
  assert.equal(pings().length, 1 + 6 + 1, 'then one a second');
  // One sent on time after one that was held up on its way.
  for (const late of [300, -300, 0]) { time += 1000 + late; room.handle(a, { t: 'point', ...word }); }
  assert.equal(pings().length, 8 + 3, 'as the page counts them, however long each took to come');
  room.handle(a, { t: 'pause' });
  ping(word);
  assert.equal(pings().length, 11, 'nor while paused');
});

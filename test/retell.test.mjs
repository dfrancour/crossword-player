// A solve played on a device, gone through again by the room it becomes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { retell } from '../core/retell.mjs';
import { Room } from '../core/room.mjs';

const puzzle = () => ({
  w: 3, h: 1, solution: [['C', 'A', 'T']], styles: {}, preRevealed: [],
  words: [{ i: 0, dir: 'across', num: '1', clue: '', cells: [[0, 0], [1, 0], [2, 0]], linked: [] }],
});
const me = { identity: 'p:me', name: 'Me' };
const FROM = 1_700_000_000_000;

// A game on a device, with a clock to set; c is its player.
function device() {
  const clock = { now: FROM };
  const room = new Room(puzzle(), { now: () => clock.now, defer: () => {}, after: () => () => {} });
  const c = { ...me, session: 'page', lastSeq: 0, send() {}, close() {} };
  let seq = 0;
  room.join(c);
  room.open(c);
  return { clock, room, c, type: (x, v) => room.handle(c, { t: 'set', seq: ++seq, cells: [[x, 0, v]] }) };
}
const sent = (room) => JSON.parse(JSON.stringify(room.story()));
const again = (saved) => new Room(puzzle(), { saved: JSON.parse(JSON.stringify(saved)) });

test('a game goes to its room as it was, its clock, its checks and its last letters included', () => {
  const { clock, room, c, type } = device();
  clock.now += 2000; type(0, 'C');
  clock.now += 1000; type(1, 'X');
  clock.now += 1000; room.handle(c, { t: 'check', scope: 'puzzle' });
  clock.now += 3000;
  const there = again(retell(puzzle(), sent(room), me));
  assert.deepEqual(there.cells, room.cells);
  assert.deepEqual(there.history, room.history);
  assert.deepEqual([there.started, there.elapsed(), there.solved], [true, 7000, null]);
  assert.equal(there.lastEdit.get('page'), 2, 'so a letter that’s sent again isn’t typed twice');
});

test('a finished one is finished there, with the same time and score', () => {
  const { clock, room, type } = device();
  for (const [x, v] of [...'CAT'].entries()) { clock.now += 1234; type(x, v); } // not on a second
  clock.now += 60_000;
  const there = again(retell(puzzle(), sent(room), me));
  assert.ok(room.solved);
  assert.deepEqual([there.solved.seconds, there.solved.score, there.solved.at], [room.solved.seconds, room.solved.score, room.solved.at]);
});

test('what no room would have let happen is refused, or doesn’t happen', () => {
  const { clock, room, type } = device();
  clock.now += 1000; type(0, 'X');
  const story = sent(room);
  for (const bad of [{}, { ...story, history: 'x' }, { ...story, elapsedMs: -1 }, { ...story, history: [['set', -5, 0, 0, 0, 'C', 'across']] }, { ...story, history: [null] }]) assert.throws(() => retell(puzzle(), bad, me));
  const odd = { ...story, history: [['set', 1, 0, 9, 9, 'C', 'across'], ['win', 2, 0]] };
  assert.deepEqual(again(retell(puzzle(), odd, me)).solved, null);
});

test('time the computer slept isn’t played', () => {
  const { clock, room } = device();
  clock.now += 1000;
  clock.now += 3600_000;
  room.slept(3600_000);
  assert.equal(room.elapsed(), 1000);
  room.slept(3600_000);
  assert.equal(room.elapsed(), 0, 'never less than nothing');
});

test('a clock that was set back, or is wrong, is no reason to refuse it', () => {
  const { clock, room, type } = device();
  clock.now += 5000; type(0, 'C');
  clock.now -= 2000; type(1, 'A');
  const there = again(retell(puzzle(), sent(room), me));
  assert.deepEqual(there.cells.flat().map((c) => c.v), ['C', 'A', '']);
  clock.now += 4000; type(2, 'T');
  assert.ok(again(retell(puzzle(), { ...sent(room), at: Date.now() * 2 }, me)).solved.at <= Date.now());
});

// Devices keep these, and an app that was offline may send its story long after the
// site has changed. Leave them as they are: what changes has to go on reading them.
test('a game saved by the first version there was goes on, and can have a room', () => {
  const saved = JSON.parse(`{"cells":[[{"v":"C","o":"typed","by":0,"chk":"right","s":0,"t":2},{"v":"X","o":"typed","by":0,"chk":"wrong","h":true},{"v":"","o":"typed","by":null,"chk":null}]],
    "elapsedMs":7000,"started":true,"paused":false,"pausedBy":null,"solved":null,"call":"2hh85NsxvTS_fY0vTRhF6Q","voiceAt":1700000000000,"unannounced":false,"unclaimed":false,"chat":[],
    "colors":{"p:me":0},"names":{"p:me":"Me"},"ids":["p:me"],"tally":{"wrong":1,"checks":1,"stuck":[]},
    "history":[["set",2000,0,0,0,"C","across"],["set",3000,0,1,0,"X","across"],["check",4000,0,{"scope":"puzzle"}]],
    "lastEdit":{"page":2},"clock":{"elapsedMs":7000,"runningSince":null},"emptySince":1700000007000,"emptyMs":0,"wasFullAndWrong":false}`);
  const story = JSON.parse(`{"history":[["set",2000,0,0,0,"C","across"],["set",3000,0,1,0,"X","across"],["check",4000,0,{"scope":"puzzle"}]],
    "started":true,"paused":false,"elapsedMs":7000,"at":1700000007000,"edits":{"page":2}}`);
  for (const room of [again(saved), again(retell(puzzle(), story, me))]) {
    assert.deepEqual([room.elapsed(), room.history.length, room.lastEdit.get('page')], [7000, 3, 2]);
    assert.deepEqual(room.cells[0].map(({ v, chk }) => [v, chk]), [['C', 'right'], ['X', 'wrong'], ['', null]]);
    const c = { ...me, session: 'page', lastSeq: 0, send() {}, close() {} };
    room.join(c);
    for (const [x, v, seq] of [[1, 'A', 3], [2, 'T', 4]]) room.handle(c, { t: 'set', seq, cells: [[x, 0, v]] });
    assert.deepEqual([room.solved.seconds, room.solved.wrong, room.solved.checks], [7, 1, 1]);
  }
});

test('paused, it’s paused there too', () => {
  const { room, c, type } = device();
  type(0, 'C');
  room.handle(c, { t: 'pause' });
  assert.equal(again(retell(puzzle(), sent(room), me)).paused, true);
});

test('sent again after its answer was lost, a room someone has been in takes the letters it lacks', () => {
  const { room, type } = device();
  type(0, 'C');
  const there = again(retell(puzzle(), sent(room), me));
  const pal = { identity: 'p:pal', name: 'Pal', session: 'pal', lastSeq: 0, send() {}, close() {} };
  there.join(pal);
  there.handle(pal, { t: 'set', seq: 1, cells: [[1, 0, 'X']], was: [''] });
  type(1, 'A'); type(2, 'T');
  there.takeMore(retell(puzzle(), { ...sent(room) }, me));
  assert.deepEqual(there.cells.flat().map((c) => c.v), ['C', 'X', 'T']);
  const lobby = new Room(puzzle(), { defer: () => {}, after: () => () => {} });
  lobby.join({ ...me, session: 'page', lastSeq: 0, send() {}, close() {} });
  lobby.join(pal);
  lobby.takeMore(retell(puzzle(), sent(room), me));
  assert.deepEqual([lobby.started, lobby.cells.flat().map((c) => c.v)], [true, ['C', 'A', 'T']], 'from the lobby too');
});

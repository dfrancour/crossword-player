import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// The browser's storage, in memory.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
};
const { isAt, noteRecords, recentScores, rooms, saveRoom, whereIs } = await import('../client/common.mjs');

beforeEach(() => mem.clear());
const BIG = { w: 15, h: 15 };
const solve = (score, seconds, more = {}) => ({ at: Date.now(), score, seconds, revealedSquares: 0, difficulty: 'Monday', ...more });
const room = (id, s, fields = {}) => saveRoom(id, { ...BIG, solved: s, played: true, ...fields });

test('a first solve sets the records without beating one', () => {
  const rec = noteRecords('r1', solve(120, 300), { ...BIG, played: true });
  assert.deepEqual(rec.score, { n: 120, id: 'r1', beat: null });
  assert.deepEqual(rec.fastest, { s: 300, id: 'r1', beat: null });
});

test('a better solve beats them, and shows it again when reopened', () => {
  noteRecords('r1', solve(120, 300), { ...BIG, played: true });
  const rec = noteRecords('r2', solve(150, 250), { ...BIG, played: true });
  assert.deepEqual(rec.score, { n: 150, id: 'r2', beat: 120 });
  assert.deepEqual(rec.fastest, { s: 250, id: 'r2', beat: 300 });
  assert.deepEqual(noteRecords('r2', solve(150, 250), { ...BIG, played: true }).score, { n: 150, id: 'r2', beat: 120 });
  const worse = noteRecords('r3', solve(100, 400), { ...BIG, played: true });
  assert.equal(worse.score.id, 'r2');
  assert.equal(worse.fastest.id, 'r2');
});

test('fastest is kept for each kind of puzzle, and only without reveals', () => {
  noteRecords('r1', solve(120, 300), { ...BIG, played: true });
  const tuesday = noteRecords('r2', solve(100, 500, { difficulty: 'Tuesday' }), { ...BIG, played: true });
  assert.deepEqual(tuesday.fastest, { s: 500, id: 'r2', beat: null });
  const helped = noteRecords('r3', solve(110, 200, { revealedSquares: 3 }), { ...BIG, played: true });
  assert.equal(helped.fastest.id, 'r1');
});

test('someone who only looked at a solve keeps their own records', () => {
  noteRecords('r1', solve(120, 300), { ...BIG, played: true });
  const rec = noteRecords('r2', solve(200, 100), { ...BIG, played: false });
  assert.equal(rec.score.id, 'r1');
  assert.equal(rec.fastest.id, 'r1');
});

test('a mini sets its own fastest, but not the high score', () => {
  noteRecords('r1', solve(120, 300), { ...BIG, played: true });
  const rec = noteRecords('m1', solve(170, 25), { w: 5, h: 5, played: true });
  assert.equal(rec.score.id, 'r1');
  assert.deepEqual(rec.fastest, { s: 25, id: 'm1', beat: null });
});

test('the first time, the records come from the solves this browser played', () => {
  room('a', solve(130, 400, { at: 1 }));
  room('b', solve(160, 280, { at: 2 }), { played: false });
  room('c', solve(170, 30, { at: 3 }), { w: 5, h: 5 });
  const rec = noteRecords('d', solve(140, 350), { ...BIG, played: true });
  assert.deepEqual(rec.score, { n: 140, id: 'd', beat: 130 });
  assert.deepEqual(rec.fastest, { s: 350, id: 'd', beat: 400 });
});

test('recent scores: full-size solves this browser played, oldest first, but this one', () => {
  room('a', solve(130, 400, { at: 3 }));
  room('b', solve(110, 400, { at: 1 }));
  room('c', solve(160, 280, { at: 2 }), { played: false });
  room('d', solve(170, 30, { at: 4 }), { w: 5, h: 5 });
  room('e', solve(90, 400, { at: 5 }));
  assert.deepEqual(recentScores('e', 11), [110, 130]);
  assert.deepEqual(recentScores('x', 2), [130, 90]);
});

test('an acrostic’s records are its own', () => {
  noteRecords('x1', solve(150, 300), { ...BIG, played: true });
  const ACROSTIC = { w: 17, h: 14, kind: 'acrostic' };
  const first = noteRecords('a1', solve(200, 1500), { ...ACROSTIC, played: true });
  assert.deepEqual(first, { score: { n: 200, id: 'a1', beat: null }, fastest: { s: 1500, id: 'a1', beat: null } });
  // Whatever its shape and difficulty.
  const next = noteRecords('a2', solve(210, 1200, { difficulty: 'Friday' }), { w: 20, h: 13, kind: 'acrostic', played: true });
  assert.deepEqual(next.score, { n: 210, id: 'a2', beat: 200 });
  assert.deepEqual(next.fastest, { s: 1200, id: 'a2', beat: 1500 });
  const crossword = noteRecords('x2', solve(160, 280), { ...BIG, kind: 'crossword', played: true });
  assert.deepEqual(crossword, { score: { n: 160, id: 'x2', beat: 150 }, fastest: { s: 280, id: 'x2', beat: 300 } });
});

test('recent scores are of the same kind of puzzle', () => {
  room('x', solve(100, 300, { at: 1 }));
  room('a', solve(200, 1500, { at: 2 }), { w: 17, h: 14, kind: 'acrostic' });
  assert.deepEqual(recentScores('new', 5), [100]);
  assert.deepEqual(recentScores('new', 5, 'crossword'), [100]);
  assert.deepEqual(recentScores('new', 5, 'acrostic'), [200]);
});

test('a game on this device is no room to a page from before there were any', () => {
  for (const where of ['device', 'room', 'gone']) assert.equal(whereIs(saveRoom('r1', { ...BIG, ...isAt(where) })), where);
  saveRoom('r1', isAt('device'));
  // That page asks for the room of each that isn't gone, and forgets those there's none for.
  assert.deepEqual(rooms().filter((r) => !r.gone), []);
  assert.equal(whereIs({}), 'room', 'nor has it written where any is');
});

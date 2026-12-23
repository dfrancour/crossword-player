// A room playing an acrostic (core/room.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPuzzle } from '../core/format.mjs';
import { Room } from '../core/room.mjs';
import { acrostic } from './acrostics.mjs';

const EXPLANATION = '“I think, therefore I am” — F. Aith';

function conn(identity) {
  const inbox = [];
  return { identity, name: identity, lastSeq: 0, inbox, send: (m) => inbox.push(m), close() {} };
}
// A room under way with two players in it, and the clock at 0. at: sets it, in seconds.
function playing(puzzle = acrostic()) {
  let t = 1000;
  const room = new Room({ ...puzzle, explanation: EXPLANATION }, { now: () => t, defer: () => {} });
  const a = conn('a'), b = conn('b');
  room.join(a); room.join(b);
  room.open(a);
  const answer = ([x, y]) => [x, y, room.puzzle.solution[y][x]];
  return {
    room, a, b,
    at: (s) => { t = 1000 + s * 1000; },
    word: (dir, n = 0) => room.puzzle.words.filter((w) => w.dir === dir)[n].cells,
    // The word from its player's cursor, going its way.
    type: (c, dir, cells) => room.handle(c, { t: 'set', cells: cells.map(answer), dir, cursor: { x: cells[0][0], y: cells[0][1], dir } }),
    ask: (c, t, dir, [x, y]) => room.handle(c, { t, scope: 'word', x, y, dir }),
  };
}
const chk = (room, cells) => cells.map(([x, y]) => room.cells[y][x].chk);

test('an acrostic played through: by answer, along the quotation and along the acrostic', () => {
  const { room, a, b, at, word, type, ask } = playing();
  const secret = () => !/I think|Aith/.test(JSON.stringify([a.inbox, b.inbox, room.snapshotFor(a), room.summary(), publicPuzzle(room.puzzle)]));
  assert.equal(room.summary().kind, 'acrostic');

  // Clue C, whose squares are on two rows.
  at(10);
  type(a, 'down', word('down', 2));
  assert.deepEqual(a.cursor, { x: 4, y: 0, dir: 'down' });
  assert.deepEqual(room.history[0], ['set', 10_000, 0, 4, 0, 'I', 'down']);
  ask(b, 'check', 'down', word('down', 2)[1]);
  assert.deepEqual(chk(room, word('down', 2)), Array(5).fill('right'));
  assert.equal(room.cells.flat().filter((c) => c?.chk).length, 5, 'nothing but the answer');
  assert.deepEqual(a.inbox.findLast((m) => m.t === 'event'), { t: 'event', kind: 'check', scope: 'word', x: 5, y: 0, dir: 'down', by: 'b', you: false });

  // THEREFORE, which goes on over the end of a row, one letter wrong.
  at(20);
  type(b, 'across', word('across', 2));
  room.handle(b, { t: 'set', cells: [[0, 2, 'X']], dir: 'across' });
  ask(b, 'check', 'across', [1, 2]);
  assert.deepEqual(chk(room, word('across', 2)), ['right', 'right', 'right', 'right', 'right', 'right', 'wrong', 'right', 'right']);
  assert.equal(room.history.at(-2)[6], 'across');

  // The acrostic, the squares of it that aren't locked already.
  at(30);
  type(a, 'acrostic', word('acrostic'));
  assert.equal(a.cursor.dir, 'acrostic');
  ask(a, 'check', 'acrostic', word('acrostic')[4]);
  assert.deepEqual(chk(room, word('acrostic')), Array(5).fill('right'));
  assert.deepEqual(a.inbox.findLast((m) => m.kind === 'check').dir, 'acrostic');

  assert.ok(secret(), 'nothing of the quotation or its source yet');
  assert.equal(room.solved, null);
  at(190);
  room.handle(b, { t: 'set', cells: [[0, 2, 'O']], dir: 'down' });
  for (const n of [1, 3, 4]) type(b, 'across', word('across', n));
  type(b, 'across', word('across', 0));
  assert.ok(room.solved);
  assert.equal(room.solved.kind, 'acrostic');
  assert.equal(room.solved.seconds, 190);
  assert.equal(room.solved.squares, 18);
  assert.equal(room.solved.wrong, 1);
  assert.equal(room.solved.score, 97, 'par is three minutes, and nothing was revealed');
  assert.equal(room.solved.players.reduce((n, p) => n + p.squares, 0), 18);
  // Nothing for two and a half minutes, then b had the last of it.
  assert.deepEqual(room.solved.players.map((p) => [p.id, p.badge?.kind]), [['b', 'breakthrough'], ['a', undefined]]);
  assert.equal(room.snapshotFor(a).explanation, EXPLANATION);
  assert.ok(!/I think|Aith/.test(JSON.stringify(room.summary())), 'not in the summary, which anyone with the link can read');
});

test('revealing an answer, a word of the quotation and the acrostic', () => {
  const { room, a, b, word, ask } = playing();
  const shown = () => room.cells.map((row) => row.map((c) => (c ? c.v || '.' : '#')).join(''));
  ask(a, 'reveal', 'down', [0, 2]);
  assert.deepEqual(shown(), ['.#.....', '#.....F', 'OR.#.#.', '.######']);
  ask(a, 'reveal', 'across', [6, 1]);
  assert.deepEqual(shown(), ['.#.....', '#THEREF', 'ORE#.#.', '.######']);
  ask(a, 'reveal', 'acrostic', word('acrostic')[0]);
  assert.deepEqual(shown(), ['.#..I..', '#THEREF', 'ORE#.#A', '.######']);
  assert.deepEqual(b.inbox.filter((m) => m.kind === 'reveal').map((m) => m.dir), ['down', 'across', 'acrostic']);
  // Off the acrostic there's only the square to show.
  ask(a, 'reveal', 'acrostic', [0, 0]);
  assert.deepEqual(shown(), ['I#..I..', '#THEREF', 'ORE#.#A', '.######']);
  assert.equal(b.inbox.some((m) => JSON.stringify(m).includes('I think')), false);
  room.handle(a, { t: 'reveal', scope: 'puzzle' });
  assert.equal(room.solved.revealedSquares, 18);
  // The replay has each square a reveal filled.
  assert.equal(b.inbox.findLast((m) => m.t === 'history').letters.length, 18);
});

test('a solve is the same after a reload, half way along the acrostic', () => {
  const { room, a, word, type } = playing();
  type(a, 'acrostic', word('acrostic').slice(0, 3));
  const again = new Room(room.puzzle, { saved: JSON.parse(JSON.stringify(room.serialize())) });
  assert.deepEqual(again.cells, room.cells);
  assert.deepEqual(again.history, room.history);
});

test('directions that are the names of other things go nowhere', () => {
  const { room, a } = playing();
  for (const dir of ['__proto__', 'constructor', 'toString', 'Acrostic', ['down'], null, 1]) {
    room.handle(a, { t: 'cursor', x: 0, y: 0, dir });
    assert.equal(a.cursor, undefined);
    room.handle(a, { t: 'check', scope: 'word', x: 0, y: 0, dir });
    room.handle(a, { t: 'set', cells: [[0, 0, room.cells[0][0].v ? '' : 'I']], dir });
    assert.equal(room.history.at(-1)[6] ?? null, null);
  }
});

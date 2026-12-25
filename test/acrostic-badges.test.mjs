import test from 'node:test';
import assert from 'node:assert/strict';
import { ACROSTIC_KINDS, acrosticBadgeSays } from '../core/acrostic-badges.mjs';
import { KINDS } from '../core/badges.mjs';
import { Room } from '../core/room.mjs';
import { game } from './acrostic-games.mjs';
import { long, sample, spelled } from './acrostics.mjs';

// A solve of the sample by three players, a, b and c, through a real room. type
// puts in the right letters, one a second, where they aren't already. busy is a
// typing with no direction, which earns nothing, and rest is that for what's
// left; earned ends the solve so, and is each player's badge.
function solve(puzzle = sample()) {
  let now = 1000;
  const room = new Room(puzzle, { now: () => now, defer: () => {} });
  const conns = ['a', 'b', 'c'].map((identity) => ({ identity, name: identity, lastSeq: 0, send() {}, close() {} }));
  for (const c of conns) room.join(c);
  room.open(conns[0]);
  const { words, solution } = puzzle, inDir = (dir) => words.filter((w) => w.dir === dir);
  const right = ([x, y]) => solution[y][x];
  const g = {
    room,
    answer: (num) => words.find((w) => w.dir === 'down' && w.num === num).cells,
    // Words of the quotation, from one that's spelled so.
    quote(from, n = 1) {
      const all = inDir('across'), k = all.findIndex((w) => spelled(puzzle, w) === from);
      return all.slice(k, k + n).flatMap((w) => w.cells);
    },
    row: inDir('acrostic')[0].cells,
    at(s) { now = 1000 + s * 1000; return g; },
    put(p, dir, square, v) { room.handle(conns[p], { t: 'set', cells: [[...square, v]], dir }); return g; },
    type(p, dir, squares, each = 1) {
      for (const q of squares) {
        if (room.cells[q[1]][q[0]].v === right(q)) continue;
        now += each * 1000;
        g.put(p, dir, q, right(q));
      }
      return g;
    },
    reveal(p, [x, y]) { room.handle(conns[p], { t: 'reveal', scope: 'square', x, y, dir: 'down' }); return g; },
    busy: (squares, each) => g.type(0, undefined, squares, each),
    rest: () => g.busy(room.allCells(), 0.1),
    earned() {
      if (!room.solved) g.rest();
      return Object.fromEntries(room.solved.players.map((p) => [p.id, p.badge]));
    },
    says: (id) => acrosticBadgeSays(g.earned()[id], puzzle).replace('\u00a0', ' '),
  };
  return g;
}
const answersOf = (g, letters) => [...letters].flatMap((l) => g.answer(l));
const squares = (list) => list.map(String).sort();

test('byline: a good part of the acrostic, typed along its row while much of it was empty', () => {
  // MARK TWAIN, with the R and T there, and a letter of the title.
  const g = solve().busy([2, 4, 10].map((k) => solve().row[k]));
  g.type(1, 'acrostic', g.row.slice(0, 9));
  const b = g.earned().b;
  assert.equal(b.kind, 'byline');
  assert.deepEqual(b.on, g.row.slice(0, 9), 'the letters that were there too: it’s the name');
  assert.equal(g.says('b'), 'Got 7 letters of the acrostic with 3 of its 19 filled in');

  const few = solve();
  assert.equal(few.type(1, 'acrostic', few.row.slice(0, 4)).earned().b, undefined, 'four letters');
  const late = solve();
  late.busy(late.row.slice(0, 13));
  assert.equal(late.type(1, 'acrostic', late.row).earned().b, undefined, 'six, but two thirds of it was there');
  const clues = solve();
  assert.equal(clues.type(1, 'down', clues.row).earned().b, undefined, 'the same letters, a clue at a time');
  const slow = solve();
  assert.equal(slow.type(1, 'acrostic', slow.row.slice(0, 9), 31).earned().b, undefined, 'one at a time, as each came to them');
  const wrong = solve();
  wrong.type(1, 'acrostic', wrong.row.slice(0, 4)).put(1, 'acrostic', wrong.row[4], 'Q').type(1, 'acrostic', wrong.row.slice(5, 9));
  assert.equal(wrong.earned().b, undefined, 'a wrong letter left in the middle of it');
  const fixed = solve();
  fixed.type(1, 'acrostic', fixed.row.slice(0, 4)).put(1, 'acrostic', fixed.row[4], 'Q').type(1, 'acrostic', fixed.row.slice(4, 9));
  assert.equal(fixed.says('b'), 'Got 9 letters of the acrostic with nothing filled in', 'and one put right as they went');
});

test('read ahead: a run of the quotation, most of it empty', () => {
  const g = solve();
  const run = g.quote('DISPOSED', 3); // DISPOSED OF PERMANENTLY
  g.busy([run[0], run[9], run[10], run[14]]).type(1, 'across', run);
  assert.deepEqual(g.earned().b, { kind: 'ahead', key: [], on: run, n: 3, had: 4 });
  assert.equal(g.says('b'), 'Read 3 words ahead of the clues with 4 of 21 letters filled in');

  const easy = solve();
  assert.equal(easy.type(1, 'across', easy.quote('THE', 1)).earned().b, undefined, 'one easy word');
  const two = solve();
  assert.equal(two.type(1, 'across', two.quote('OF', 2).slice(2)).earned().b, undefined, 'a long one');
  const full = solve(), most = full.quote('DISPOSED', 3);
  full.busy(most.filter((_, k) => k % 5 > 2)).type(1, 'across', most);
  assert.equal(full.earned().b, undefined, 'more than a third of it was there');
  const clues = solve();
  assert.equal(clues.type(1, 'down', clues.quote('DISPOSED', 3)).earned().b, undefined, 'the same squares, by their clues');
});

test('read ahead: only what they read, not the words before it that were there', () => {
  const g = solve();
  const before = g.quote('NAMED', 4), run = g.quote('DISPOSED', 3); // NAMED REEDER WAS ALSO
  g.busy(before.slice(0, -1)).type(1, 'across', [...before, ...run]);
  assert.deepEqual(g.earned().b.on, run);
  // A run with a wrong word in it stops there.
  const cut = solve(), all = cut.quote('NAMED', 7);
  cut.type(1, 'across', all.slice(0, 20)).put(1, 'across', all[20], 'Q').type(1, 'across', all.slice(21));
  assert.equal(cut.earned().b.on.length, 18, 'NAMED REEDER WAS ALSO, not DISPOSED: the longer half is the first');
});

test('read ahead: the longest run has it, and what they read twice counts once', () => {
  const g = solve();
  g.type(1, 'across', g.quote('DISPOSED', 3)).type(2, 'across', g.quote('DURING', 6)); // to HOURS
  assert.equal(g.earned().b, undefined);
  assert.equal(g.earned().c.kind, 'ahead');
  const again = solve(), run = again.quote('DISPOSED', 3);
  again.busy(run);
  for (const q of run) again.put(1, 'across', q, '');
  assert.equal(again.type(1, 'across', run).earned().b, undefined, 'wiped and typed again: they’re whoever’s they were');
});

test('read ahead: DON’T is one word, though its apostrophe has a square', () => {
  const g = solve(long(17, 'We came late. “Don’t stay,” she’d said, and we never did find out what for.', 6));
  g.type(1, 'across', g.quote('DON', 6)); // DON T STAY SHE D SAID
  assert.equal(g.says('b'), 'Read 4 words ahead of the clues with nothing filled in');
  assert.equal(g.earned().b.on.length, 16);
});

test('cold open: a long answer with none of its squares filled, a third of the grid in', () => {
  const g = solve().at(0);
  g.busy(answersOf(g, 'ABCDEFG')).type(1, 'down', g.answer('K')); // 70 squares of 187
  assert.deepEqual(g.earned().b, { kind: 'cold', key: [], on: g.answer('K'), had: 70 });
  assert.equal(g.says('b'), 'Got clue K with 70 squares filled in, none of them its own');

  const early = solve();
  early.busy(answersOf(early, 'ABCDEF')).type(1, 'down', early.answer('K')); // 59
  assert.equal(early.earned().b, undefined, 'everyone’s clues are empty as it begins');
  const helped = solve();
  helped.busy([...answersOf(helped, 'ABCDEFG'), helped.answer('K')[3]]).type(1, 'down', helped.answer('K'));
  assert.equal(helped.earned().b, undefined, 'one letter there');
  const wrong = solve();
  wrong.busy(answersOf(wrong, 'ABCDEFG')).put(0, undefined, wrong.answer('K')[3], 'Q').type(1, 'down', wrong.answer('K'));
  assert.equal(wrong.earned().b, undefined, 'or a wrong one');
  const read = solve();
  read.busy(answersOf(read, 'ABCDEFG')).type(1, 'across', read.answer('K'));
  assert.equal(read.earned().b, undefined, 'from the quotation');
  const shared = solve();
  shared.busy(answersOf(shared, 'ABCDEFG')).type(1, 'down', shared.answer('K').slice(0, 9)).type(2, 'down', shared.answer('K'));
  assert.equal(shared.earned().b, undefined, 'the end of it was someone else’s');
});

test('breakthrough: the board moved again after its longest quiet, with what they got', () => {
  const begin = () => { const g = solve(); return g.busy(g.answer('A')).at(200); };
  const g = begin();
  // Clue S, eight letters, and more by others soon after.
  g.type(1, 'down', g.answer('S')).type(1, 'down', g.answer('P').slice(0, 2)).type(2, 'across', g.quote('NEXT', 1)).type(0, undefined, g.answer('B'));
  const b = g.earned().b;
  assert.equal(b.kind, 'breakthrough');
  assert.deepEqual(b.key, g.answer('S'));
  assert.equal(b.quiet, 191); // from second 10 to 201
  assert.match(g.says('b'), /^Broke a 3-minute lull with clue S, and \d+ more squares followed$/);

  const short = solve();
  short.busy(short.answer('A')).at(125).type(1, 'down', short.answer('S'));
  assert.equal(short.earned().b, undefined, 'under two minutes');
  const little = begin();
  assert.equal(little.type(1, 'down', little.answer('S').slice(0, 3)).earned().b, undefined, 'three letters');
  const stalled = begin();
  stalled.type(1, 'down', stalled.answer('S')).at(330);
  assert.equal(stalled.earned().b, undefined, 'and then nothing for two minutes');
  const shown = begin();
  shown.reveal(1, shown.answer('S')[0]).type(1, 'down', shown.answer('S'));
  assert.equal(shown.earned().b, undefined, 'a reveal ended it');
  const tried = begin();
  tried.put(1, 'down', tried.answer('S')[0], 'Q').at(230).type(1, 'down', tried.answer('S'));
  assert.equal(tried.earned().b, undefined, 'typing again, but nothing right for half a minute');
  const read = begin();
  assert.match(read.type(1, 'across', read.quote('SHOT', 1)).says('b'), / lull in the quotation, and /);
  const long = begin();
  long.type(1, 'down', long.answer('S')).at(2100).busy(long.answer('B'));
  assert.equal(long.earned().b, undefined, 'not the longest it stood still');
});

test('breakthrough: or with it they finished what was left', () => {
  const g = solve();
  // All but the last seven of a clue.
  g.busy(g.room.allCells().filter((q) => !g.answer('P').slice(1).some((k) => String(k) === String(q))), 0.1).at(300);
  g.type(1, 'down', g.answer('P'));
  assert.equal(g.says('b'), 'Broke a 5-minute lull with clue P');
});

// The quotation's words of three letters or more that an answer has a letter in.
const words = (g, num) => g.room.puzzle.words.filter((w) => w.dir === 'across' && w.cells.length > 2 && w.cells.some((q) => g.answer(num).some((k) => String(k) === String(q))));

test('domino: empty words that others went to from its letters, and finished', () => {
  const g = solve();
  const [one, two] = words(g, 'M').map((w) => w.cells);
  g.type(1, 'down', g.answer('M')).type(2, 'across', [...one, ...two]);
  const b = g.earned().b;
  assert.equal(b.kind, 'domino');
  assert.equal(g.says('b'), 'Opened up 2 empty words with clue M');
  assert.equal(b.key.length, [...one, ...two].filter((q) => g.answer('M').some((k) => String(k) === String(q))).length, 'where they meet it');
  assert.deepEqual(squares([...b.key, ...b.on]), squares([...new Map([...one, ...two, ...g.answer('M')].map((q) => [String(q), q])).values()]));

  const only = solve();
  assert.equal(only.type(1, 'down', only.answer('M')).type(2, 'across', one).earned().b, undefined, 'one word');
  const self = solve();
  assert.equal(self.type(1, 'down', self.answer('M')).type(1, 'across', [...one, ...two]).earned().b, undefined, 'their own reading');
  const later = solve();
  later.type(1, 'down', later.answer('M')).busy(later.answer('B'), 9).type(2, 'across', [...one, ...two]);
  assert.equal(later.earned().b, undefined, 'over a minute and a half on');
  const there = solve(), other = one.find((q) => !there.answer('M').some((k) => String(k) === String(q)));
  there.busy([other]).type(1, 'down', there.answer('M')).type(2, 'across', [...one, ...two]);
  assert.equal(there.earned().b, undefined, 'one of them had another letter to go on');
  const clues = solve();
  assert.equal(clues.type(1, 'down', clues.answer('M')).type(2, 'down', [...one, ...two]).earned().b, undefined, 'filled by their clues');
});

test('domino: not words that someone was already reading their way to', () => {
  const g = solve();
  const [one, two] = words(g, 'M').map((w) => w.cells);
  const start = g.quote('IT', 1);
  g.type(1, 'down', g.answer('M').slice(0, 9)).type(2, 'across', start).type(1, 'down', g.answer('M')).type(2, 'across', [...one, ...two]);
  assert.equal(g.earned().b, undefined);
});

test('one badge a player, the greatest, and one of each to a game', () => {
  const g = solve();
  g.type(1, 'acrostic', g.row).type(1, 'across', g.quote('DISPOSED', 3)).type(2, 'across', g.quote('DURING', 5)); // to the end of TWENTY-FOUR, one word
  const { b, c } = g.earned();
  assert.equal(b.kind, 'byline');
  assert.equal(c.kind, 'ahead', 'the next longest run, as b has a badge');
  assert.equal(new Set([...KINDS, ...ACROSTIC_KINDS]).size, 10, 'no kind is both a crossword’s and an acrostic’s');
});

test('none for a solo solve, or from a room without the whole of its history', () => {
  const solo = solve();
  solo.type(1, 'acrostic', solo.row).type(1, 'down', solo.room.allCells());
  assert.equal(solo.room.solved.players.length, 1);
  assert.equal(solo.earned().b, undefined);

  const begin = () => { const g = solve(); return g.type(1, 'acrostic', g.row); };
  assert.ok(begin().earned().b);
  const none = begin();
  none.room.history = null;
  assert.equal(none.earned().b, undefined, 'no history');
  const part = begin().busy(solve().answer('A'));
  part.room.history.splice(25, 2);
  assert.equal(part.earned().b, undefined, 'some of it missing');
  const mute = solve();
  assert.equal(mute.type(1, undefined, mute.row).earned().b, undefined, 'a page that didn’t say which way');
});

// Made-up solves (acrostic-games.mjs) say no more than how the rules behave
// together; what people do will move these.
test('most made-up games give one or two, and none is in most games', () => {
  const N = 150, count = Object.fromEntries(ACROSTIC_KINDS.map((k) => [k, 0]));
  const by = [0, 0, 0, 0, 0, 0, 0];
  for (let seed = 0; seed < N; seed++) {
    const { room } = game(seed);
    assert.ok(room.solved, `game ${seed} ended`);
    const given = room.solved.players.flatMap((p) => p.badge ?? []);
    assert.equal(new Set(given.map((b) => b.kind)).size, given.length, 'one of each');
    by[given.length]++;
    for (const b of given) {
      count[b.kind]++;
      const says = acrosticBadgeSays(b, room.puzzle);
      assert.ok(!/undefined|NaN|null/.test(says) && says.length < 70, says);
    }
  }
  const all = Object.values(count).reduce((a, b) => a + b);
  assert.ok(all / N > 0.8 && all / N < 1.8, `${all / N} a game`);
  assert.ok(by[1] + by[2] > 0.6 * N, `one or two in ${by[1] + by[2]} of ${N}`);
  for (const [kind, n] of Object.entries(count)) assert.ok(n > 0.03 * N && n < 0.5 * N, `${kind} in ${n} of ${N}`);
});

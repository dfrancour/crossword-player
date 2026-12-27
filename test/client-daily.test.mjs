// A day's two puzzles in the browser (client/daily.mjs): which rooms are whose, and
// what opening each asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byline, openDaily, stateFor } from '../client/daily.mjs';

const date = '2026-12-24';
const solved = { at: 1, seconds: 300, revealedSquares: 0 };

test('a day’s crossword and acrostic each have their own rooms', () => {
  const list = [
    { id: 'old', daily: date, seenAt: 1 }, // saved before there were acrostics
    { id: 'acrostic', daily: date, kind: 'acrostic', seenAt: 2, solved },
    { id: 'other', daily: '2026-12-23', kind: 'acrostic', seenAt: 3 },
  ];
  const at = (p, rooms = list) => { const s = stateFor(p, rooms); return [s.kind, s.room?.id]; };
  assert.deepEqual(at({ date, kind: 'crossword' }), ['resume', 'old']);
  assert.deepEqual(at({ date, kind: 'acrostic' }), ['solved', 'acrostic']);
  assert.deepEqual(at({ date, kind: 'acrostic' }, [list[0]]), ['play', undefined]);
  assert.deepEqual(at({ date, kind: 'crossword' }, [list[1]]), ['play', undefined]);
});

test('under a title: its date, whose it is, and a size only when it’s unusual', () => {
  const p = { date, author: 'Crossbot', w: 15, h: 15 };
  const day = byline({ date }, date);
  assert.equal(byline(p, date, true), `${day} · By Crossbot`);
  assert.equal(byline({ ...p, w: 21, h: 21 }, date, true), `${day} · By Crossbot · 21×21`);
  assert.equal(byline({ ...p, kind: 'acrostic', w: 27, h: 8 }, date), `${day} · By Crossbot · Acrostic`);
  assert.equal(byline({ author: 'Pat Doe', w: 15, h: 15 }, date), 'By Pat Doe');
  assert.equal(byline({ w: 15, h: 15 }, date), '');
});

test('without a connection it says it couldn’t, in our words', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(openDaily({ date, kind: 'crossword' }), { message: 'Couldn’t open that puzzle.' });
});

test('each opens at its own address', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, { method }) => {
    asked.push(`${method} ${url}`);
    return Response.json({ roomId: 'r' }, { status: 201 });
  });
  assert.equal(await openDaily({ date, kind: 'crossword' }), '/r/r');
  await openDaily({ date, kind: 'acrostic' }, { call: 'c', room: 'r', player: 'p', capability: 'proof' });
  assert.deepEqual(asked, [
    `POST /api/daily/crossword/${date}`,
    `POST /api/daily/acrostic/${date}?call=c&room=r&player=p&capability=proof`,
  ]);
});

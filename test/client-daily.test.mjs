// A day's two puzzles in the browser (client/daily.mjs): which rooms are whose, and
// what opening each asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byline, openDaily, stateFor } from '../client/daily.mjs';
import { trySocket } from '../client/socket.mjs';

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

test('without a connection, or an answer, it says so in our words', async (t) => {
  const says = (message) => assert.rejects(openDaily({ date, kind: 'crossword' }), { message });
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await says('Can’t reach Palavered. Check your connection.');
  // One that never comes. The browser's own clock is behind AbortSignal.timeout.
  t.mock.method(AbortSignal, 'timeout', (ms) => { assert.ok(ms > 0); return AbortSignal.abort(); });
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => { signal.throwIfAborted(); });
  await says('Can’t reach Palavered. Check your connection.');
  t.mock.method(globalThis, 'fetch', async () => new Response('<h1>502</h1>', { status: 502 }));
  await says('Couldn’t open that puzzle.');
  t.mock.method(globalThis, 'fetch', async () => new Response('<h1>Sign in</h1>'));
  await says('Couldn’t open that puzzle.');
});

// A page's sockets, each of which does as it's told once it's asked for.
function sockets(t, does) {
  const globals = { location: { protocol: 'https:', host: 'site' }, WebSocket: class { constructor() { setImmediate(does, this); } close() {} } };
  for (const [k, value] of Object.entries(globals)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    t.after(() => (was ? Object.defineProperty(globalThis, k, was) : delete globalThis[k]));
  }
}

test('a socket works only if the site itself answers on it', async (t) => {
  let site = () => Response.json({ ok: true });
  t.mock.method(globalThis, 'fetch', async () => site());
  let late;
  t.mock.method(AbortSignal, 'timeout', () => (late = new AbortController()).signal);
  // What each socket does in turn.
  const found = async (...does) => { sockets(t, (ws) => does.shift()(ws)); return trySocket(); };
  const answer = (ws) => { ws.onmessage(); ws.onclose(); }, refuse = (ws) => ws.onclose();
  assert.equal(await found(answer), 'fine');
  assert.equal(await found(refuse, answer), 'fine', 'one refusal may be chance');
  assert.equal(await found(refuse, refuse), 'blocked');
  // Opened by something on the way, and then nothing.
  assert.equal(await found((ws) => { ws.onopen?.(); late.abort(); }), 'blocked');
  site = () => new Response('<h1>Sign in</h1>');
  assert.equal(await found(refuse, refuse), 'down');
  site = () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await found(() => {}), 'down', 'without the site, a socket isn’t waited for');
});

test('each opens at its own address', async (t) => {
  const asked = [];
  sockets(t, (ws) => ws.onmessage());
  t.mock.method(globalThis, 'fetch', async (url, { method }) => {
    if (url === '/healthz') return Response.json({ ok: true });
    asked.push(`${method} ${url}`);
    return Response.json({ roomId: 'r' }, { status: 201 });
  });
  assert.equal(await openDaily({ date, kind: 'crossword' }), '/r/r');
  await openDaily({ date, kind: 'acrostic' }, 'c');
  assert.deepEqual(asked, [`POST /api/daily/crossword/${date}`, `POST /api/daily/acrostic/${date}?call=c`]);
});

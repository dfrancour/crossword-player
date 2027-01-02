// End to end: runs the Worker and its Durable Objects under `wrangler dev`. A
// room: played, saved, deleted. The other worker-*.test.mjs are the rest; each
// file runs at the same time as the others.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { createConnection } from '../client/connection.mjs';
import { createEdits } from '../client/edits.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { connect, dial } from './sockets.mjs';
import { createRoom, puzzle, start, tempDir } from './wrangler.mjs';

// Two at a time: each has a server to itself, and some do little but wait.
describe('a room', { concurrency: 2 }, () => {
  test('any player can delete the room for everyone', { timeout: 120_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir);
    t.after(() => w.stop());
    const { roomId } = await (await createRoom(w.base, puzzle)).json();
    const a = connect(w.base, roomId, 'Ann');
    const b = connect(w.base, roomId, 'Bo');
    await Promise.all([a.until((m) => m.t === 'welcome'), b.until((m) => m.t === 'welcome')]);

    b.send({ t: 'delete' });
    assert.deepEqual(await a.until((m) => m.t === 'deleted'), { t: 'deleted', by: 'Bo', you: false });
    assert.equal((await b.until((m) => m.t === 'deleted')).you, true);
    assert.deepEqual(await Promise.all([a.closed, b.closed]), [4010, 4010]);
    assert.equal((await fetch(`${w.base}/api/room/${roomId}/summary`)).status, 404);
    assert.equal(await connect(w.base, roomId, 'Cy').closed, 4004, 'its link finds no room');
  });

  test('create a room, play, and persist across a restart', { timeout: 120_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    let w = await start(dir);
    t.after(() => w.stop());

    // Only valid puzzles make rooms.
    assert.equal((await createRoom(w.base, { ...puzzle, solution: [['<', 'A', 'T']] })).status, 400);
    // A body that isn't a puzzle at all says so, not how the server tripped on
    // it. From an address of their own, under its limit of rooms a minute.
    const refused = async (body) => {
      const r = await fetch(`${w.base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' }, body });
      assert.equal(r.status, 400, body);
      return (await r.json()).error;
    };
    assert.equal(await refused('not json'), 'Expected an .ipuz or .puz file. See /llms.txt.');
    for (const body of ['{}', '[]', 'null', '42', '"x"']) {
      assert.match(await refused(body), /^invalid puzzle: [a-z]/, body);
    }
    assert.equal(await refused(JSON.stringify({ ...puzzle, words: undefined })), 'invalid puzzle: words must be a non-empty list');
    const res = await createRoom(w.base, { ...puzzle, notes: 'Hello', extra: 'dropped', id: 'whatever' });
    assert.equal(res.status, 201);
    const { roomId } = await res.json();
    assert.match(roomId, /^[A-Za-z0-9_-]{22}$/);

    // Pages, assets and headers. The rest of the scripts and styles the pages ask
    // for are hashes.test.mjs's.
    for (const p of ['/', `/r/${roomId}`, '/crosswords', '/static/game.js', '/core/daily.mjs', '/static/schibsted-grotesk.woff2', '/static/schibsted-grotesk-ext.woff2', '/static/favicon.ico', '/static/favicon.svg', '/static/apple-touch-icon.png', '/static/dfrancour.png']) {
      const r = await fetch(`${w.base}${p}`);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
      assert.match(r.headers.get('permissions-policy'), /microphone=\(self\)/);
    }
    // A page holds off drawing for its script only when it's come to from another
    // of the site's, which is still up meanwhile.
    for (const p of ['/', '/crosswords', '/acrostics', '/my-puzzles', '/about', `/r/${roomId}`]) {
      for (const [from, waits] of [['same-origin', true], ['cross-site', false], ['none', false]]) {
        const body = await (await fetch(`${w.base}${p}`, { headers: { 'Sec-Fetch-Site': from } })).text();
        assert.equal(/<script[^>]* blocking="render"/.test(body), waits, `${p} from ${from}`);
      }
    }
    assert.match((await fetch(`${w.base}/core/read-puz.mjs`)).headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${w.base}/static/nope.js`)).status, 404);
    // Files are revalidated rather than downloaded again; API answers aren't kept.
    const first = await fetch(`${w.base}/static/game.js`);
    assert.equal(first.headers.get('cache-control'), 'no-cache');
    const again = await fetch(`${w.base}/static/game.js`, { headers: { 'If-None-Match': first.headers.get('etag') } });
    assert.equal(again.status, 304);
    assert.match(again.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match((await fetch(`${w.base}/core/grid.mjs`)).headers.get('content-type'), /javascript/);
    for (const p of ['/core/nope.mjs', '/static/core/grid.mjs', '/package.json', '/worker/index.mjs', '/core/../package.json']) {
      assert.equal((await fetch(`${w.base}${p}`)).status, 404, p);
    }

    const pub = await (await fetch(`${w.base}/api/room/${roomId}`)).json();
    assert.equal(pub.title, 'Test');
    assert.equal((await fetch(`${w.base}/api/room/${roomId}`)).headers.get('cache-control'), 'no-store');
    assert.equal(pub.solution, undefined);
    assert.equal(pub.notes, 'Hello');
    assert.equal(pub.extra, undefined);
    assert.equal((await fetch(`${w.base}/api/room/AAAAAAAAAAAAAAAAAAAAAA`)).status, 404);
    assert.equal((await fetch(`${w.base}/api/room/short`)).status, 404);

    // The puzzle downloads as .ipuz, answers included, and opens again as the same puzzle.
    const file = await fetch(`${w.base}/api/room/${roomId}/ipuz`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-disposition'), 'attachment; filename="Test.ipuz"; filename*=UTF-8\'\'Test.ipuz');
    assert.match(file.headers.get('content-security-policy'), /default-src 'self'/);
    assert.deepEqual(parseIpuz(await file.text()), { ...puzzle, notes: 'Hello', explanation: '' });
    assert.equal((await fetch(`${w.base}/api/room/AAAAAAAAAAAAAAAAAAAAAA/ipuz`)).status, 404);
    assert.equal((await fetch(`${w.base}/api/room/${roomId}/nope`)).status, 404);

    // Two players with the same name are still two players; unicode names survive.
    const a = connect(w.base, roomId, 'Zoë');
    const b = connect(w.base, roomId, 'Zoë');
    await Promise.all([a.opened, b.opened]);
    assert.equal((await a.until((m) => m.t === 'welcome')).name, 'Zoë');
    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    await a.until((m) => m.t === 'state' && m.players.length === 2 && m.players.every((p) => p.ready));
    a.send({ t: 'start' });
    await b.until((m) => m.t === 'state' && m.startsIn);
    await a.until((m) => m.t === 'state' && m.started);
    a.send({ t: 'set', seq: 1, cells: [[0, 0, 'c']] });
    const seen = await b.until((m) => m.t === 'state' && m.cells[0][0].v === 'C');
    assert.equal(seen.players.length, 2);
    assert.notEqual(seen.players[0].color, seen.players[1].color);
    const sum = await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json();
    assert.equal(sum.grid, '+..');
    assert.equal(sum.title, 'Test');
    assert.equal(sum.players.length, 2);
    assert.equal(sum.solved, null);
    assert.equal((await fetch(`${w.base}/api/room/AAAAAAAAAAAAAAAAAAAAAA/summary`)).status, 404);
    b.send({ t: 'chat', text: 'hello' });
    await a.until((m) => m.t === 'chat');
    // Without TURN secrets there's no voice: no controls, no relay, no direct fallback.
    assert.equal((await a.until((m) => m.t === 'welcome')).voice, false);
    const caller = dial(w.base, (await a.until((m) => m.t === 'state')).call, 'Ann');
    await caller.opened;
    caller.send({ t: 'turn' });
    assert.equal((await caller.until((m) => m.t === 'turn')).error, 'Voice isn’t available right now.');
    caller.ws.close();
    await caller.closed;
    a.ws.send('ping');
    await a.until((m) => m === 'pong');
    a.ws.close(); b.ws.close();
    await Promise.all([a.closed, b.closed]);

    // A page sends its unacknowledged edits again when its socket comes back.
    // One the room already took isn't applied again over a partner's letter.
    const { roomId: other } = await (await createRoom(w.base, puzzle)).json();
    const d = connect(w.base, other, 'Di', 'playerdi1', 'session1');
    const e = connect(w.base, other, 'Ed');
    await Promise.all([d.opened, e.opened]);
    d.send({ t: 'ready' });
    e.send({ t: 'ready' });
    await d.until((m) => m.t === 'state' && m.players.length === 2 && m.players.every((p) => p.ready));
    d.send({ t: 'start' });
    await d.until((m) => m.t === 'state' && m.started);
    d.send({ t: 'set', seq: 1, cells: [[1, 0, 'X']] });
    await d.until((m) => m.t === 'state' && m.ack === 1);
    d.ws.close();
    await d.closed;
    e.send({ t: 'set', seq: 1, cells: [[1, 0, 'A']] });
    await e.until((m) => m.t === 'state' && m.cells[0][1].v === 'A');
    const back = connect(w.base, other, 'Di', 'playerdi1', 'session1');
    await back.opened;
    back.send({ t: 'set', seq: 1, cells: [[1, 0, 'X']] });
    assert.equal((await back.until((m) => m.t === 'state' && m.ack === 1)).cells[0][1].v, 'A');
    back.ws.close(); e.ws.close();
    await Promise.all([back.closed, e.closed]);

    // A socket into a room that doesn't exist is closed with a reason, so the
    // player stops retrying.
    const nowhere = connect(w.base, 'AAAAAAAAAAAAAAAAAAAAAA', 'Zoë');
    assert.equal(await nowhere.closed, 4004);

    // A socket needs a player id and a name.
    const bad = new WebSocket(`${w.base.replace('http', 'ws')}/ws?room=${roomId}&name=x`, { headers: { Origin: w.base } });
    assert.equal(await new Promise((r) => { bad.addEventListener('error', () => r('error')); bad.addEventListener('open', () => r('open')); }), 'error');

    // A socket must come from a page on this host: a missing, foreign or
    // malformed Origin is refused, not an error.
    const upgrade = (origin) => new Promise((resolve, reject) => {
      const headers = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' };
      if (origin !== undefined) headers.Origin = origin;
      const req = httpRequest(`${w.base}/ws?room=${roomId}&player=player-origin&name=x`, { headers });
      req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
      req.on('upgrade', (res, sock) => { sock.destroy(); resolve(101); });
      req.on('error', reject);
      req.end();
    });
    assert.deepEqual(
      await Promise.all([undefined, 'https://elsewhere.example', 'null', 'not a url'].map(upgrade)),
      [403, 403, 403, 403],
    );

    // Restart: the room comes back from Durable Object storage.
    await w.stop();
    w = await start(dir);
    const c = connect(w.base, roomId, 'Zoë');
    await c.opened;
    assert.equal((await c.until((m) => m.t === 'chatHistory')).messages[0].text, 'hello');
    const st = await c.until((m) => m.t === 'state');
    assert.equal(st.cells[0][0].v, 'C');
    assert.ok(st.clock.elapsedMs > 0);
    // Nobody was in the other meanwhile, and its clock stopped. Its player's went on.
    const { elapsedMs } = await (await fetch(`${w.base}/api/room/${other}/summary`)).json();
    const late = connect(w.base, other, 'Di', 'playerdi1', 'session1', '/ws?clock=3600000&');
    await late.opened;
    assert.ok((await late.until((m) => m.t === 'state')).clock.elapsedMs > elapsedMs + 200);
    late.ws.close();
    await late.closed;
    c.send({ t: 'reveal', scope: 'square', x: 1, y: 0 });
    c.send({ t: 'set', seq: 1, cells: [[2, 0, 'T']] });
    const done = await c.until((m) => m.t === 'state' && m.solved);
    assert.equal(done.solved.revealedSquares, 1);
    assert.equal(done.solved.revealed.length, 1);
    assert.equal(typeof done.solved.seconds, 'number');
    c.ws.close();
    await c.closed;
  });

  test('a flooding connection is closed rather than silently losing edits', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir);
    t.after(() => w.stop());
    const { roomId } = await (await createRoom(w.base, puzzle)).json();
    const a = connect(w.base, roomId, 'Ann');
    await a.opened;
    for (let i = 1; i <= 80; i++) a.send({ t: 'cursor', x: i % 3, y: 0, dir: 'across' });
    assert.equal(await a.closed, 4008);
  });

  test('a cursor move reaches the others as just the cursor, and a game from a device gets a room', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir);
    t.after(() => w.stop());
    const { roomId } = await (await createRoom(w.base, puzzle)).json();
    const a = connect(w.base, roomId, 'Ann');
    const b = connect(w.base, roomId, 'Bo');
    const both = (c) => c.until((m) => m.t === 'state' && m.players.length === 2);
    const [sa] = await Promise.all([both(a), both(b)]);
    const peer = sa.players.find((p) => p.you).peer;
    const seen = b.inbox.length;
    a.send({ t: 'cursor', x: 2, y: 0, dir: 'down' });
    assert.deepEqual(await b.until((m) => m.t === 'cursor'), { t: 'cursor', peer, x: 2, y: 0, dir: 'down' });
    assert.ok(!b.inbox.slice(seen).some((m) => m.t === 'state'));
    a.ws.close(); b.ws.close();
    await Promise.all([a.closed, b.closed]);

    // A game from someone's device gets a room, if it's one, and not one someone else has.
    const bring = (id, sent) => fetch(`${w.base}/api/rooms/${id}`, { method: 'POST', body: JSON.stringify({ puzzle, player: 'playerann', name: 'Ann', story: { history: [['set', 500, 0, 0, 0, 'C', 'across']], started: true, elapsedMs: 1000, at: Date.now(), edits: {} }, ...sent }) });
    const id = 'AAAAAAAAAAAAAAAAAAAAAA', summary = () => fetch(`${w.base}/api/room/${id}/summary`);
    assert.equal((await bring(id, { story: { history: 'x' } })).status, 400);
    assert.equal((await bring(id, { puzzle: null })).status, 400);
    assert.equal((await summary()).status, 404, 'so there’s no room');
    assert.equal((await bring(id)).status, 201);
    assert.equal((await (await summary()).json()).grid, '+..');
    assert.equal((await bring(id)).status, 201, 'sent again, as when the answer was lost');
    assert.equal((await bring(id, { player: 'playerbob', name: 'Bob' })).status, 400);
  });
});

// The page's own connection, with what it needs of a browser. at(base) is where
// it finds the site, which a restarted server has moved.
function pageIn(t, roomId, base) {
  const Socket = globalThis.WebSocket;
  const at = (to) => { globalThis.location = new URL(to); };
  at(base);
  globalThis.WebSocket = class extends Socket { constructor(url) { super(url, { headers: { Origin: location.origin } }); } };
  globalThis.addEventListener = () => {}; // it never hears that it's back on a network
  globalThis.document = { addEventListener: () => {} }; // nor that it's looked at again
  const left = new AbortController();
  t.after(() => { left.abort(); globalThis.WebSocket = Socket; delete globalThis.location; delete globalThis.addEventListener; delete globalThis.document; });
  const edits = createEdits();
  let heard = () => {};
  const page = {
    edits, at, drops: 0,
    until: (pred) => new Promise((r) => { heard = (m) => { if (pred(m)) r(m); }; }),
  };
  page.connection = createConnection({
    roomId, edits, signal: left.signal, name: () => 'Ann', cursor: () => ({ x: 0, y: 0, dir: 'across' }), clock: () => 0,
    onMessage: (m) => { if (m.t === 'state') edits.ack(m); heard(m); },
    onTrouble: () => {}, onFailed: () => { page.drops++; }, onClosed: () => {},
  });
  return page;
}

test('a letter acknowledged but not saved when the server dies is back once the page is', { timeout: 120_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  let w = await start(dir);
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const { connection, edits, until, at } = pageIn(t, roomId, w.base);
  const type = async (x, v) => {
    const done = until((m) => m.t === 'state' && m.ack === op.seq);
    const op = edits.add([[x, 0, v]], 'across');
    connection.typed(op);
    return done;
  };
  const joined = until((m) => m.t === 'state');
  connection.open();
  await joined;
  const started = until((m) => m.started);
  connection.send({ t: 'start' });
  await started;
  await type(0, 'C');
  // Past the save, which the next letter's snapshot then tells of.
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await type(1, 'A')).saved, 1);
  await w.stop('SIGKILL');
  w = await start(dir);
  // A look at the room before the page finds it: the letter went with the server.
  assert.equal((await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json()).grid, '+..');
  const back = until((m) => m.t === 'state' && m.ack === 2);
  at(w.base);
  assert.deepEqual((await back).cells[0].map((c) => c.v), ['C', 'A', '']);
});

test('a page back online with more edits than messages allowed a second sends them in one go', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const w = await start(dir);
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const page = pageIn(t, roomId, w.base);
  const { connection: c, edits, until } = page;
  // A player in the room already, so that it's started.
  const b = connect(w.base, roomId, 'Bo');
  await b.until((m) => m.t === 'state');
  b.send({ t: 'start' });
  await b.until((m) => m.started);
  // Typed offline: X and Y over and over, then C.
  for (let i = 0; i < 250; i++) edits.add([[0, 0, i === 249 ? 'C' : 'XY'[i % 2]]], 'across');
  const done = until((m) => m.t === 'state' && m.ack === 250);
  c.open();
  const state = await done;
  assert.equal(state.cells[0][0].v, 'C');
  assert.deepEqual([edits.pending.length, page.drops], [0, 0]);
  b.ws.close();
  await b.closed;
});

// End to end: runs the Worker and its Durable Objects under `wrangler dev`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRoom, puzzle, start } from './wrangler.mjs';
import { parseIpuz } from '../client/ipuz.mjs';
import { dayBefore, today } from '../core/daily.mjs';
import { dailyIpuz, fakeRepo, publish } from './repo.mjs';

let players = 0;
function connect(base, room, name, player = `player${++players}xyz`, session = null, at = '/ws?') {
  const qs = new URLSearchParams({ ...(room && { room }), player, name, ...(session && { session }) });
  const ws = new WebSocket(`${base.replace('http', 'ws')}${at}${qs}`, {
    headers: { Origin: base },
  });
  const inbox = [];
  const waiters = [];
  ws.addEventListener('message', (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { m = e.data; }
    inbox.push(m);
    for (const w of [...waiters]) w();
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const closed = new Promise((r) => ws.addEventListener('close', (e) => r(e.code), { once: true }));
  const until = (pred) => new Promise((resolve) => {
    const check = () => {
      const m = inbox.find(pred);
      if (!m) return;
      waiters.splice(waiters.indexOf(check), 1);
      resolve(m);
    };
    waiters.push(check);
    check();
  });
  return { ws, inbox, opened, closed, until, send: (m) => ws.send(JSON.stringify(m)) };
}

test('a file written in the repository leaves the running server alone', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const a = connect(w.base, roomId, 'Ann');
  await a.until((m) => m.t === 'welcome');
  // In node_modules, which git ignores and wrangler dev doesn't.
  const scratch = fileURLToPath(new URL(`../node_modules/.xw-scratch-${process.pid}`, import.meta.url));
  t.after(() => rm(scratch, { force: true }));
  await writeFile(scratch, '');
  await new Promise((r) => setTimeout(r, 1000));
  assert.doesNotMatch(w.log(), /Reloading/);
  assert.equal(a.ws.readyState, WebSocket.OPEN);
});

test('any player can delete the room for everyone', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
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
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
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
  assert.equal(await refused('not json'), 'Expected a puzzle.');
  for (const body of ['{}', '[]', 'null', '42', '"x"']) {
    assert.match(await refused(body), /^invalid puzzle: [a-z]/, body);
  }
  assert.equal(await refused(JSON.stringify({ ...puzzle, words: undefined })), 'invalid puzzle: words must be a non-empty list');
  const res = await createRoom(w.base, { ...puzzle, notes: 'Hello', extra: 'dropped', id: 'whatever' });
  assert.equal(res.status, 201);
  const { roomId } = await res.json();
  assert.match(roomId, /^[A-Za-z0-9_-]{22}$/);

  // Pages, assets and headers.
  for (const p of ['/', `/r/${roomId}`, '/static/game.js', '/static/home.js', '/static/common.mjs', '/static/puz.mjs', '/static/daily.mjs', '/static/rows.mjs', '/static/edits.mjs', '/static/report.mjs', '/static/lobby.mjs', '/static/names.mjs', '/static/pause.mjs', '/static/lost.mjs', '/static/schibsted-grotesk.woff2', '/static/schibsted-grotesk-ext.woff2', '/core/redact.mjs', '/core/daily.mjs', '/puzzles', '/static/puzzles.js', '/static/favicon.ico', '/static/favicon.svg', '/static/apple-touch-icon.png', '/static/dfrancour.png']) {
    const r = await fetch(`${w.base}${p}`);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(r.headers.get('permissions-policy'), /microphone=\(self\)/);
  }
  // A page holds off drawing for its script only when it's come to from another
  // of the site's, which is still up meanwhile.
  for (const p of ['/', '/puzzles', '/my-puzzles', `/r/${roomId}`]) {
    for (const [from, waits] of [['same-origin', true], ['cross-site', false], ['none', false]]) {
      const body = await (await fetch(`${w.base}${p}`, { headers: { 'Sec-Fetch-Site': from } })).text();
      assert.equal(/<script[^>]* blocking="render"/.test(body), waits, `${p} from ${from}`);
    }
  }
  assert.match((await fetch(`${w.base}/static/puz.mjs`)).headers.get('content-type'), /javascript/);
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
  c.send({ t: 'reveal', scope: 'square', x: 1, y: 0 });
  c.send({ t: 'set', seq: 1, cells: [[2, 0, 'T']] });
  const done = await c.until((m) => m.t === 'state' && m.solved);
  assert.equal(done.solved.revealedSquares, 1);
  assert.equal(done.solved.revealed.length, 1);
  assert.equal(typeof done.solved.seconds, 'number');
  c.ws.close();
  await c.closed;
});

test('rooms delete themselves: sooner once solved, soonest if nobody joined', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { UNJOINED_ROOM_SECONDS: '2', SOLVED_ROOM_SECONDS: '2', ROOM_IDLE_SECONDS: '7' });
  t.after(() => w.stop());
  const make = async () => (await (await createRoom(w.base, puzzle)).json()).roomId;
  const [unjoined, solved, unsolved] = [await make(), await make(), await make()];
  for (const [room, cells] of [[solved, [[0, 0, 'C'], [1, 0, 'A'], [2, 0, 'T']]], [unsolved, [[0, 0, 'C']]]]) {
    const c = connect(w.base, room, 'Zoë');
    await c.opened;
    c.send({ t: 'start' });
    c.send({ t: 'set', seq: 1, cells });
    await c.until((m) => m.t === 'state' && m.cells[0][0].v === 'C' && (cells.length === 1 || m.solved));
    c.ws.close();
    await c.closed;
  }
  const status = async (room) => (await fetch(`${w.base}/api/room/${room}/summary`)).status;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Asking after a room doesn't keep it alive.
  assert.deepEqual([await status(unjoined), await status(solved), await status(unsolved)], [200, 200, 200]);
  await sleep(4000);
  assert.deepEqual([await status(unjoined), await status(solved), await status(unsolved)], [404, 404, 200]);
  await sleep(5000);
  assert.equal(await status(unsolved), 404);
});

test('limits how many rooms the whole site creates a day', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { ROOMS_PER_DAY: '2' });
  t.after(() => w.stop());
  // Invalid puzzles don't use up the day's rooms.
  assert.equal((await createRoom(w.base, 'not json')).status, 400);
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await createRoom(w.base, puzzle)).status);
  assert.deepEqual(codes, [201, 201, 429]);
});

test('limits how many rooms one address creates a day', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { ROOMS_PER_ADDRESS_PER_DAY: '2' });
  t.after(() => w.stop());
  const res = [];
  for (let i = 0; i < 3; i++) res.push(await createRoom(w.base, puzzle));
  assert.deepEqual(res.map((r) => r.status), [201, 201, 429]);
  assert.match((await res[2].json()).error, /You’ve opened a lot/);
});

test('limits how fast one address can create rooms', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  // The local limiter counts in windows on the clock's minutes. A burst that
  // crosses into the next minute starts counting again, so begin well inside one.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await createRoom(w.base, puzzle)).status);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(201));
  assert.equal(codes.at(-1), 429);
});

test('a flooding connection is closed rather than silently losing edits', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const a = connect(w.base, roomId, 'Ann');
  await a.opened;
  for (let i = 1; i <= 80; i++) a.send({ t: 'cursor', x: i % 3, y: 0, dir: 'across' });
  assert.equal(await a.closed, 4008);
});

test('a cursor move reaches the others as just the cursor', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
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
});

test('opening a room in a second tab closes the first',{ timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const first = connect(w.base, roomId, 'Ann', 'sameplayerxyz');
  await first.until((m) => m.t === 'state');
  const second = connect(w.base, roomId, 'Ann', 'sameplayerxyz');
  assert.equal(await first.closed, 4009);
  const s = await second.until((m) => m.t === 'state' && m.players.length === 1);
  assert.ok(s.players[0].you);
  second.ws.close();
  await second.closed;
});

// In the voice call a room names, as client/call.mjs joins it.
const dial = (base, call, name, player) => connect(base, null, name, player, null, `/call?call=${call}&`);

test('a voice call passes setup between those in it, and goes on from room to room', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const room = connect(w.base, roomId, 'Ann', 'annplayer');
  assert.equal((await room.until((m) => m.t === 'welcome')).voice, true);
  const { call } = await room.until((m) => m.t === 'state');

  const a = dial(w.base, call, 'Ann', 'annplayer'), b = dial(w.base, call, 'Bo', 'boplayer'), c = dial(w.base, call, 'Cy', 'cyplayer');
  await Promise.all([a.opened, b.opened, c.opened]);
  a.send({ t: 'turn' });
  assert.deepEqual(await a.until((m) => m.t === 'turn'), { t: 'turn', iceServers: [], expiresIn: null, policy: 'all' });
  a.send({ t: 'voice', on: true, muted: false });
  await a.until((m) => m.t === 'call' && m.players[0].voice);
  b.send({ t: 'voice', on: true, muted: true });
  const all = await a.until((m) => m.t === 'call' && m.players.length === 2);
  assert.ok(!JSON.stringify(all).includes('boplayer'), 'nobody hears anyone’s player id');
  const peer = Object.fromEntries(all.players.map((p) => [p.name, p.peer]));

  c.send({ t: 'rtc', to: peer.Ann, cid: 'cy1', sdp: { type: 'offer', sdp: 'v=0' } });
  a.send({ t: 'rtc', to: peer.Bo, cid: 'ann1', from: 'someone', sdp: { type: 'offer', sdp: 'v=0' } });
  assert.deepEqual(await b.until((m) => m.t === 'rtc'), { t: 'rtc', from: peer.Ann, cid: 'ann1', rcid: null, sdp: { type: 'offer', sdp: 'v=0' } });
  assert.ok(!a.inbox.some((m) => m.t === 'rtc'), 'nothing from Cy, who hasn’t joined');

  // Leaving the room is nothing to the call; and a dropped socket is the same peer again.
  room.ws.close();
  await room.closed;
  b.ws.close(1000);
  await a.until((m) => m.t === 'call' && m.players.length === 1);
  const b2 = dial(w.base, call, 'Bo', 'boplayer');
  await b2.opened;
  b2.send({ t: 'voice', on: true, muted: false, resume: true });
  const back = await a.until((m) => m.t === 'call' && m.players.length === 2);
  assert.equal(back.players.find((p) => p.name === 'Bo').peer, peer.Bo);
  assert.equal(a.inbox.filter((m) => m.kind === 'voice').length, 1, 'quietly');
  b2.ws.close(4001);
  assert.equal((await a.until((m) => m.kind === 'voice' && !m.on)).name, 'Bo', 'leaving on purpose is said');
  assert.equal((await fetch(`${w.base}/call?call=short&player=annplayer&name=Ann`)).status, 426);
  for (const x of [a, c]) x.ws.close();
  await Promise.all([a.closed, b.closed, b2.closed, c.closed]);
});

const settle = () => new Promise((r) => setTimeout(r, 1100)); // past DAILY_FRESH_SECONDS

test('daily puzzles: listed, opened as rooms, and served from the saved copy when the repository is down', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const vars = { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' };
  let w = await start(dir, vars);
  t.after(() => w.stop());
  const list = async (all = false) => (await fetch(`${w.base}/api/daily${all ? '/all' : ''}`)).json();
  // Each from its own address, so the per-minute limit on new rooms stays out of the way.
  let address = 0;
  const open = (date) => fetch(`${w.base}/api/daily/${date}`, { method: 'POST', headers: { 'CF-Connecting-IP': `10.0.0.${++address}` } });

  // Nothing published yet: an empty list, and nothing to open.
  const empty = await list();
  assert.deepEqual(empty.puzzles, []);
  assert.equal(empty.more, false);
  assert.match(empty.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await open('2026-01-02')).status, 404);

  // Nine days published, the newest without its file yet.
  const dates = Array.from({ length: 9 }, (_, i) => `2026-01-${String(9 - i).padStart(2, '0')}`);
  publish(repo, dates, { files: dates.slice(1) });
  await settle();
  const recent = await list();
  assert.deepEqual(recent.puzzles.map((p) => p.date), dates.slice(0, 7), 'the newest seven');
  assert.equal(recent.more, true);
  assert.deepEqual(recent.puzzles[1], { date: '2026-01-08', title: 'Puzzle for 2026-01-08', author: 'Crossbot', width: 3, height: 1, blocks: '...' });
  assert.equal((await list(true)).puzzles.length, 9);

  // Opening one makes a room with the date, and the answers and the
  // explanation stay on the server.
  const res = await open('2026-01-08');
  assert.equal(res.status, 201);
  const { roomId } = await res.json();
  const pub = await (await fetch(`${w.base}/api/room/${roomId}`)).json();
  assert.equal(pub.daily, '2026-01-08');
  assert.equal(pub.title, 'Puzzle for 2026-01-08');
  assert.equal(pub.solution, undefined);
  assert.equal(pub.explanation, undefined);
  assert.equal((await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json()).daily, '2026-01-08');
  // Its link unfurls with the day, rather than Crossbot's name.
  assert.match(await (await fetch(`${w.base}/r/${roomId}`)).text(), /<meta property="og:description" content="Solve it together · Thu, Jan 8">/);
  // It downloads with its date, in the file and its name.
  const file = await fetch(`${w.base}/api/room/${roomId}/ipuz`);
  assert.match(file.headers.get('content-disposition'), /filename="2026-01-08 Puzzle for 2026-01-08\.ipuz"/);
  assert.equal((await file.json()).date, '01/08/2026');

  assert.equal((await open('2026-01-09')).status, 503, 'listed, but its file isn’t there');
  assert.equal((await open('2026-01-10')).status, 404, 'not listed');
  assert.equal((await open('2026-02-30')).status, 404, 'not a date');
  assert.equal((await open('2026-1-8')).status, 405);
  assert.equal((await fetch(`${w.base}/api/daily/2026-01-08`)).status, 404, 'no GET of a puzzle');

  // An unchanged file is asked for with its ETag and isn't sent again.
  await settle();
  assert.equal((await open('2026-01-08')).status, 201);
  assert.ok(repo.log.some((r) => r.path === '/puzzles/2026/2026-01-08.ipuz' && r.inm), 'asked with If-None-Match');

  // A puzzle that can't be read is refused, without using up a room.
  repo.files.set('puzzles/2026/2026-01-07.ipuz', dailyIpuz('2026-01-07', { solution: [['C', 'A', '?']] }));
  assert.equal((await open('2026-01-07')).status, 503);

  // The repository goes down: the saved copies carry on, and only every so often is it asked again.
  repo.down = true;
  await settle();
  repo.log.length = 0;
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await open('2026-01-08')).status, 201);
  assert.equal((await open('2026-01-06')).status, 503, 'never fetched, so nothing saved');
  assert.equal(repo.log.filter((r) => r.path === '/index.json').length, 1, 'one check for the index, not one per request');

  // ...and they survive a restart.
  await w.stop();
  w = await start(dir, vars);
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await open('2026-01-08')).status, 201);

  // Back up, with a puzzle withdrawn and a new one published.
  repo.down = false;
  publish(repo, ['2026-01-10', ...dates.filter((d) => d !== '2026-01-08')], { files: ['2026-01-10'] });
  await settle();
  assert.equal((await list()).puzzles[0].date, '2026-01-10');
  assert.equal((await open('2026-01-08')).status, 404, 'withdrawn');
  assert.equal((await open('2026-01-10')).status, 201);

  // An index of a version this site doesn't know keeps the last good one.
  repo.files.set('index.json', JSON.stringify({ schema_version: 2, puzzles: [] }));
  await settle();
  assert.equal((await list()).puzzles[0].date, '2026-01-10');
});

test('a puzzle opened by someone in voice, from the archive or a file, carries on their call', { timeout: 60_000 }, async (t) => {
  const repo = await fakeRepo();
  t.after(() => repo.close());
  publish(repo, ['2026-01-08']);
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { DAILY_SOURCE: repo.base });
  t.after(() => w.stop());
  const CALL = 'c'.repeat(22);
  const callOf = async (res) => {
    assert.equal(res.status, 201);
    const c = connect(w.base, (await res.json()).roomId, 'Ann', 'annplayer');
    const { call } = await c.until((m) => m.t === 'state');
    c.ws.close();
    await c.closed;
    return call;
  };
  const daily = (qs = '') => fetch(`${w.base}/api/daily/2026-01-08${qs}`, { method: 'POST' });
  const file = (qs = '') => fetch(`${w.base}/api/rooms${qs}`, { method: 'POST', body: JSON.stringify(puzzle) });
  for (const open of [daily, file]) {
    assert.equal(await callOf(await open(`?call=${CALL}`)), CALL);
    const own = await callOf(await open('?call=nonsense'));
    assert.match(own, /^[A-Za-z0-9_-]{22}$/);
    assert.notEqual(own, CALL);
  }
});

test('a new room is said where the others in the call are, by whoever opened it', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const COLOR = '#0267c7', CALL = 'c'.repeat(22);
  const make = async (title, qs = '') => (await (await fetch(`${w.base}/api/rooms${qs}`, { method: 'POST', body: JSON.stringify({ ...puzzle, title }) })).json()).roomId;
  const enter = async (id, name) => { const c = connect(w.base, id, name, `${name.toLowerCase()}player`); await c.until((m) => m.t === 'state'); return c; };
  const at = (c, id) => c.send({ t: 'at', room: { id, title: 'What the page says', color: COLOR } });
  const talk = async (call, name, id) => {
    const c = dial(w.base, call, name, `${name.toLowerCase()}player`);
    await c.opened;
    at(c, id);
    c.send({ t: 'voice', on: true, muted: false });
    await c.until((m) => m.t === 'call' && m.players.some((p) => p.you && p.voice));
    return c;
  };
  const said = (c) => c.inbox.filter((m) => m.t === 'chat').map((m) => `${m.message.name} ${m.message.text}`);
  const quiet = () => new Promise((r) => setTimeout(r, 400));

  const [one, family, next] = [await make('One'), await make('Family'), await make('Next', `?call=${CALL}`)];
  const [bo, mum] = [await enter(one, 'Bo'), await enter(family, 'Mum')];
  const b = await talk(CALL, 'Bo', one), a = await talk(CALL, 'Ann', one);
  at(a, family); // a look at it, on the way
  await b.until((m) => m.t === 'call' && m.players.some((p) => p.room?.id === family));

  // Someone else who has the link is neither here nor there; nor is another call.
  await enter(next, 'Ann');
  at(b, next);
  const other = await talk('d'.repeat(22), 'Ann', next);
  await quiet();
  assert.deepEqual([said(bo), said(mum)], [[], []]);
  other.ws.close(4001);
  at(b, one);
  await a.until((m) => m.t === 'call' && m.players.some((p) => p.name === 'Bo' && p.room?.id === one));

  // Her socket has dropped on the way: it's still she who opened it.
  a.ws.close(1000);
  await talk(CALL, 'Ann', next);
  assert.deepEqual((await b.until((m) => m.t === 'opened')).room, { id: next, title: 'Next', color: COLOR });
  assert.deepEqual((await bo.until((m) => m.t === 'chat')).message.to, { id: next, title: 'Next' });
  await quiet();
  assert.deepEqual([said(bo), said(mum)], [['Ann opened Next'], []]);
});

test('the home page comes with the newest puzzles and /puzzles with them all, and neither waits on the repository once it has today’s', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' });
  t.after(() => w.stop());
  const page = async (at = '/') => {
    const res = await fetch(`${w.base}${at}`);
    const html = await res.text();
    const data = JSON.parse(html.match(/<script type="application\/json" id="daily-list">(.*?)<\/script>/s)[1]);
    return { res, html, data };
  };

  let { res, html, data } = await page();
  assert.deepEqual(data.puzzles, []);
  assert.equal(res.headers.get('etag'), null, 'changes with the list, so never a 304');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);

  // Today's and yesterday's, one with a title that tries to end the script.
  const day = today();
  const index = (title) => JSON.stringify({ schema_version: 1, puzzles: [
    { date: day, title, author: 'Crossbot', width: 3, height: 1, blocks: '...' },
    { date: dayBefore(day), title: 'Yesterday', author: 'Crossbot', width: 3, height: 1, blocks: '...' },
  ] });
  repo.files.set('index.json', index('Ends </script><b>here'));
  await settle();
  ({ html, data } = await page());
  assert.deepEqual(data.puzzles.map((p) => [p.date, p.title]), [[day, 'Ends </script><b>here'], [dayBefore(day), 'Yesterday']]);
  assert.equal(data.today, day);
  assert.ok(!html.includes('</script><b>'));

  // /puzzles comes with every one, as /api/daily/all has them.
  const dates = [day];
  while (dates.length < 9) dates.push(dayBefore(dates.at(-1)));
  repo.files.set('index.json', JSON.stringify({ schema_version: 1, puzzles: dates.map((date) => ({ date, title: date, author: 'Crossbot', width: 3, height: 1, blocks: '...' })) }));
  await settle();
  const every = async () => (await (await fetch(`${w.base}/api/daily/all`)).json()).puzzles.length;
  for (let i = 0; i < 100 && await every() !== 9; i++) await new Promise((r) => setTimeout(r, 100));
  ({ res, data } = await page('/puzzles'));
  assert.deepEqual(data.puzzles.map((p) => p.date), dates);
  assert.equal(data.today, day);
  assert.equal(res.headers.get('etag'), null);
  ({ data } = await page());
  assert.equal(data.puzzles.length, 7);
  assert.equal(data.more, true);
  repo.files.set('index.json', index('Ends </script><b>here'));
  await settle();
  for (let i = 0; i < 100 && await every() !== 2; i++) await new Promise((r) => setTimeout(r, 100));

  // It has today's, so a change is served from the next request on, not the
  // one that finds it due.
  repo.files.set('index.json', index('Corrected'));
  await settle();
  assert.equal((await page()).data.puzzles[0].title, 'Ends </script><b>here', 'the saved copy, at once');
  let title;
  for (let i = 0; i < 100 && title !== 'Corrected'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    title = (await (await fetch(`${w.base}/api/daily`)).json()).puzzles[0].title;
  }
  assert.equal(title, 'Corrected', 'checked after');
});

test('no daily source: no puzzles, and uploads work as before', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { DAILY_SOURCE: '' });
  t.after(() => w.stop());
  assert.deepEqual((await (await fetch(`${w.base}/api/daily`)).json()).puzzles, []);
  assert.equal((await fetch(`${w.base}/api/daily/2026-01-02`, { method: 'POST' })).status, 404);
  assert.equal((await createRoom(w.base, puzzle)).status, 201);
});

test('pages report errors to the log, without what leads to a room', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  // The local limiter counts in windows on the clock's minutes; see the room
  // limit's test.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
  const report = (body, headers = {}) => fetch(`${w.base}/api/log`, {
    method: 'POST',
    headers: { Origin: w.base, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

  // The Worker redacts what it's sent, whether or not the page did.
  const room = 'AbCdEfGhIjKlMnOpQrStUv';
  const res = await report({
    page: 'game',
    message: `Failed at ${w.base}/r/${room}`,
    stack: `draw@${w.base}/static/game.js:12:3\nconnect@${w.base}/ws?room=${room}&player=player1xyz&name=Zo%C3%AB:1:2`,
    source: `${w.base}/static/game.js:12:3`,
    extra: 'dropped',
  }, { 'User-Agent': 'TestBrowser/1.0' });
  assert.equal(res.status, 204);
  let logged;
  for (let i = 0; !(logged = w.log().match(/client error \{[^}]*\}/)) && i < 40; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(logged, 'the report is logged');
  for (const kept of ['Failed at /r/_', 'draw@/static/game.js:12:3', 'connect@/ws:1:2', "source: '/static/game.js:12:3'", "ua: 'TestBrowser/1.0'"]) {
    assert.ok(logged[0].includes(kept), kept);
  }
  for (const gone of [room, 'player1xyz', 'Zo', '127.0.0.1', 'dropped']) assert.ok(!logged[0].includes(gone), gone);

  // Only JSON, from a page on this site.
  assert.equal((await report({ page: 'game' }, { Origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await report({ page: 'game' }, { Origin: 'null' })).status, 403);
  assert.equal((await report({ page: 'game' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await report('page=game', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  // A few KB of it, shaped like a report.
  assert.equal((await report({ page: 'game', message: 'x'.repeat(5000) })).status, 413);
  for (const bad of ['not json', 'null', { page: 'elsewhere' }, { page: 'home', message: { text: 'x' } }]) {
    assert.equal((await report(bad)).status, 400, JSON.stringify(bad));
  }

  // 20 a minute from one address; everything above that got past the Origin
  // and type checks counts.
  const codes = [];
  for (let i = 0; i < 15; i++) codes.push((await report({ page: 'home', message: `again ${i}` })).status);
  assert.deepEqual(codes.slice(0, 14), Array(14).fill(204));
  assert.equal(codes.at(-1), 429);
});

test('a room’s link unfurls as its puzzle, and search engines get only the public pages', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const get = async (p) => {
    const res = await fetch(`${w.base}${p}`);
    return { res, body: await res.text() };
  };
  const meta = (html, attr) => html.match(new RegExp(`<meta ${attr} content="([^"]*)">`))?.[1];

  // The puzzle's title, author and grid, and nothing of who's there.
  const { roomId } = await (await createRoom(w.base, { ...puzzle, title: 'Cats & "Dogs" <b>' })).json();
  const ann = connect(w.base, roomId, 'Annabel');
  await ann.until((m) => m.t === 'welcome');
  let { res, body } = await get(`/r/${roomId}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('etag'), null);
  assert.ok(body.includes('<title>Cats &amp; "Dogs" &lt;b&gt;</title>'));
  assert.equal(meta(body, 'property="og:title"'), 'Cats & &quot;Dogs&quot; <b> · Crossword');
  assert.equal(meta(body, 'property="og:description"'), 'Solve it together · Me');
  assert.equal(meta(body, 'name="description"'), 'Solve it together · Me');
  assert.ok(!body.includes('Annabel'));
  const picture = `/r/${roomId}/grid.png`;
  assert.equal(meta(body, 'property="og:image"'), `https://crossword.dfrancour.dev${picture}`);
  assert.equal(meta(body, 'property="og:image:alt"'), 'Crossword grid');
  const before = await fetch(`${w.base}${picture}`);
  assert.equal(before.status, 200);
  assert.equal(before.headers.get('content-type'), 'image/png');
  assert.equal(before.headers.get('x-robots-tag'), 'noindex');
  // The same picture however far the solve has got.
  const bytes = Buffer.from(await before.arrayBuffer());
  ann.send({ t: 'start' });
  ann.send({ t: 'set', seq: 1, cells: [[0, 0, 'C']] });
  while ((await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json()).grid !== '+..') await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(Buffer.from(await (await fetch(`${w.base}${picture}`)).arrayBuffer()), bytes);
  ann.ws.close();

  // A title that already says it's a crossword isn't told twice; no author, no trailing dot.
  const plain = await (await createRoom(w.base, { ...puzzle, title: 'Sunday Crossword', author: '' })).json();
  ({ body } = await get(`/r/${plain.roomId}`));
  assert.equal(meta(body, 'property="og:title"'), 'Sunday Crossword');
  assert.equal(meta(body, 'property="og:description"'), 'Solve it together');

  // No room: the player, which says so, as a 404.
  for (const id of ['A'.repeat(22), 'short']) {
    ({ res, body } = await get(`/r/${id}`));
    assert.equal(res.status, 404, id);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.ok(body.includes('id="error-modal"'));
    assert.equal(meta(body, 'property="og:title"'), 'Crossword');
    assert.equal(meta(body, 'property="og:image"'), 'https://crossword.dfrancour.dev/static/preview.png');
    assert.equal((await get(`/r/${id}/grid.png`)).res.status, 404, id);
  }

  // A page for people at a path that isn't anything; JSON under /api/.
  ({ res, body } = await get('/nope'));
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.ok(body.includes('aria-label="Not found"'));
  ({ res, body } = await get('/api/nope'));
  assert.equal(res.status, 404);
  assert.deepEqual(JSON.parse(body), { error: 'Not found.' });
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');

  // The home page and /puzzles are for search engines; the pages as files aren't.
  for (const p of ['/', '/puzzles']) {
    ({ res, body } = await get(p));
    assert.equal(res.headers.get('x-robots-tag'), null, p);
    assert.equal(meta(body, 'property="og:image"'), 'https://crossword.dfrancour.dev/static/preview.png', p);
  }
  assert.equal((await get('/static/index.html')).res.headers.get('x-robots-tag'), 'noindex');
  // Nor is the list of a browser's own rooms.
  assert.equal((await get('/my-puzzles')).res.headers.get('x-robots-tag'), 'noindex');
  ({ body } = await get('/robots.txt'));
  assert.match(body, /^Disallow: \/api\/$/m);
  assert.ok(body.includes('Sitemap: https://crossword.dfrancour.dev/sitemap.xml'));
  ({ res, body } = await get('/sitemap.xml'));
  assert.match(res.headers.get('content-type'), /^application\/xml/);
  assert.deepEqual([...body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), ['https://crossword.dfrancour.dev/', 'https://crossword.dfrancour.dev/puzzles']);

  // Icons where clients look for them, and the files the pages point to.
  for (const p of ['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/static/preview.png']) {
    assert.equal((await get(p)).res.status, 200, p);
  }
  const manifest = JSON.parse((await get('/static/manifest.webmanifest')).body);
  for (const icon of manifest.icons) assert.equal((await get(icon.src)).res.status, 200, icon.src);
});

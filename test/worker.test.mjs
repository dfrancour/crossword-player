// End to end: runs the Worker and its Durable Objects under `wrangler dev`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const wrangler = path.join(rootDir, 'node_modules/.bin/wrangler');

const puzzle = {
  format: 1, title: 'Test', author: 'Me', copyright: '',
  w: 3, h: 1,
  solution: [['C', 'A', 'T']],
  styles: {}, preRevealed: [],
  words: [{ i: 0, dir: 'across', num: '1', clue: 'Pet', cells: [[0, 0], [1, 0], [2, 0]], linked: [] }],
};

async function freePort() {
  const srv = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

// Starts wrangler dev; storage lives in persistDir so a restart keeps it.
async function start(persistDir, vars = {}) {
  const port = await freePort();
  const args = ['dev', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(await freePort()),
    '--persist-to', persistDir, '--env-file', '/dev/null', '--show-interactive-dev-session=false'];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const proc = spawn(wrangler, args, { cwd: rootDir, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ }
    if (i > 120 || proc.exitCode !== null) throw new Error(`wrangler dev didn't start:\n${log}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    base,
    async stop() {
      const exited = new Promise((r) => proc.once('exit', r));
      process.kill(-proc.pid, 'SIGTERM'); // wrangler and its workerd child
      await exited;
    },
  };
}

const createRoom = (base, body) => fetch(`${base}/api/rooms`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

let players = 0;
function connect(base, room, name, player = `player${++players}xyz`) {
  const qs = new URLSearchParams({ room, player, name });
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?${qs}`, {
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

test('create a room, play, and persist across a restart', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let w = await start(dir);
  t.after(() => w.stop());

  // Only valid puzzles make rooms.
  assert.equal((await createRoom(w.base, { ...puzzle, solution: [['<', 'A', 'T']] })).status, 400);
  assert.equal((await createRoom(w.base, 'not json')).status, 400);
  const res = await createRoom(w.base, { ...puzzle, notes: 'Hello', extra: 'dropped', id: 'whatever' });
  assert.equal(res.status, 201);
  const { roomId } = await res.json();
  assert.match(roomId, /^[A-Za-z0-9_-]{22}$/);

  // Pages, assets and headers.
  for (const p of ['/', `/r/${roomId}`, '/static/game.js', '/static/home.js', '/static/common.mjs', '/static/puz.mjs', '/static/favicon.ico', '/static/apple-touch-icon.png']) {
    const r = await fetch(`${w.base}${p}`);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(r.headers.get('permissions-policy'), /microphone=\(self\)/);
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

  // Two players with the same name are still two players; unicode names survive.
  const a = connect(w.base, roomId, 'Zoë');
  const b = connect(w.base, roomId, 'Zoë');
  await Promise.all([a.opened, b.opened]);
  assert.equal((await a.until((m) => m.t === 'welcome')).name, 'Zoë');
  a.send({ t: 'start' });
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
  // Without TURN secrets there's no voice: no relay, no direct fallback.
  a.send({ t: 'turn' });
  assert.equal((await a.until((m) => m.t === 'turn')).error, 'Voice isn’t available right now.');
  a.ws.send('ping');
  await a.until((m) => m === 'pong');
  a.ws.close(); b.ws.close();
  await Promise.all([a.closed, b.closed]);

  // A socket into a room that doesn't exist is closed with a reason, so the
  // player stops retrying.
  const nowhere = connect(w.base, 'AAAAAAAAAAAAAAAAAAAAAA', 'Zoë');
  assert.equal(await nowhere.closed, 4004);

  // A socket needs a player id and a name.
  const bad = new WebSocket(`${w.base.replace('http', 'ws')}/ws?room=${roomId}&name=x`, { headers: { Origin: w.base } });
  assert.equal(await new Promise((r) => { bad.addEventListener('error', () => r('error')); bad.addEventListener('open', () => r('open')); }), 'error');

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

test('a room nobody joins deletes itself', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { UNJOINED_ROOM_SECONDS: '2' });
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  assert.equal((await fetch(`${w.base}/api/room/${roomId}`)).status, 200);
  await new Promise((r) => setTimeout(r, 4000));
  assert.equal((await fetch(`${w.base}/api/room/${roomId}`)).status, 404);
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

test('opening a room in a second tab closes the first', { timeout: 60_000 }, async (t) => {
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

test('voice setup passes only between players in voice', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const a = connect(w.base, roomId, 'Ann');
  const b = connect(w.base, roomId, 'Bo');
  const c = connect(w.base, roomId, 'Cy');
  await Promise.all([a.opened, b.opened, c.opened]);
  const all = await a.until((m) => m.t === 'state' && m.players.length === 3);
  const peer = Object.fromEntries(all.players.map((p) => [p.name, p.peer]));

  a.send({ t: 'turn' });
  assert.deepEqual(await a.until((m) => m.t === 'turn'), { t: 'turn', iceServers: [], expiresAt: null, policy: 'all' });

  a.send({ t: 'voice', on: true, muted: false });
  b.send({ t: 'voice', on: true, muted: true });
  await c.until((m) => m.t === 'state' && m.players.filter((p) => p.voice).length === 2);
  assert.ok(c.inbox.some((m) => m.t === 'event' && m.kind === 'voice' && m.name === 'Ann'));

  c.send({ t: 'rtc', to: peer.Ann, cid: 'cy1', sdp: { type: 'offer', sdp: 'v=0' } });
  a.send({ t: 'rtc', to: peer.Cy, cid: 'ann1', sdp: { type: 'offer', sdp: 'v=0' } });
  a.send({ t: 'rtc', to: peer.Bo, cid: 'ann1', from: peer.Cy, sdp: { type: 'offer', sdp: 'v=0' } });
  const got = await b.until((m) => m.t === 'rtc');
  assert.deepEqual(got, { t: 'rtc', from: peer.Ann, cid: 'ann1', rcid: null, sdp: { type: 'offer', sdp: 'v=0' } });
  b.send({ t: 'rtc', to: peer.Ann, cid: 'bo1', rcid: 'ann1', sdp: { type: 'answer', sdp: 'v=0' } });
  const answer = await a.until((m) => m.t === 'rtc');
  assert.equal(answer.from, peer.Bo);
  assert.equal(a.inbox.filter((m) => m.t === 'rtc').length, 1, 'nothing from Cy, who isn’t in voice');
  assert.ok(!c.inbox.some((m) => m.t === 'rtc'), 'nothing to Cy');
  for (const x of [a, b, c]) x.ws.close();
  await Promise.all([a.closed, b.closed, c.closed]);
});

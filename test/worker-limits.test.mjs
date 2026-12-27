// End to end, under `wrangler dev`: how long rooms last, how many there can be,
// and that a player is in one once.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from './sockets.mjs';
import { createRoom, puzzle, start, tempDir } from './wrangler.mjs';

// Two at a time: each has a server to itself, and some do little but wait.
describe('limits', { concurrency: 2 }, () => {
  test('rooms delete themselves: sooner once solved, soonest if nobody joined', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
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
    const dir = tempDir('xw-worker-');
    const w = await start(dir, { ROOMS_PER_DAY: '2' });
    t.after(() => w.stop());
    // Invalid puzzles don't use up the day's rooms.
    assert.equal((await createRoom(w.base, 'not json')).status, 400);
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await createRoom(w.base, puzzle)).status);
    assert.deepEqual(codes, [201, 201, 429]);
  });

  test('limits how many rooms one address creates a day', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir, { ROOMS_PER_ADDRESS_PER_DAY: '2' });
    t.after(() => w.stop());
    const res = [];
    for (let i = 0; i < 3; i++) res.push(await createRoom(w.base, puzzle));
    assert.deepEqual(res.map((r) => r.status), [201, 201, 429]);
    assert.match((await res[2].json()).error, /You’ve opened a lot/);
  });

  test('one address gets fewer once half the site’s rooms for the day are gone', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir, { ROOMS_PER_DAY: '8', ROOMS_PER_ADDRESS_PER_DAY: '5', ROOMS_PER_ADDRESS_ONCE_BUSY: '2' });
    t.after(() => w.stop());
    const from = async (ip) => (await createRoom(w.base, puzzle, { 'CF-Connecting-IP': ip })).status;
    const codes = [];
    // One takes the first half, and then no more, short of its five.
    for (let i = 0; i < 5; i++) codes.push(await from('203.0.113.1'));
    assert.deepEqual(codes, [201, 201, 201, 201, 429]);
    // The rest is there for others, at two each: an IPv6 /48 is one of them,
    // whichever of its /64s it asks from.
    assert.deepEqual([await from('2001:db8:1:1::1'), await from('2001:db8:1:2::1'), await from('2001:db8:1:3::1')], [201, 201, 429]);
    assert.deepEqual([await from('203.0.113.2'), await from('203.0.113.2'), await from('203.0.113.3')], [201, 201, 429]);
  });

  test('limits how fast one address can create rooms', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir);
    t.after(() => w.stop());
    const minute = () => Math.floor(Date.now() / 60_000), began = minute();
    let made = 0, res;
    while ((res = await createRoom(w.base, puzzle)).status === 201 && made < 21) made++;
    assert.equal(res.status, 429);
    // The local limiter counts by the clock's minutes, and starts again if one
    // turned meanwhile.
    if (minute() === began) assert.equal(made, 10);
    else assert.ok(made >= 10 && made <= 20, `${made} rooms`);
  });

  test('opening a room in a second tab closes the first', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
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

  test('a puzzle too large is refused, whatever its sender says of its size', { timeout: 60_000 }, async (t) => {
    const dir = tempDir('xw-worker-');
    const w = await start(dir);
    t.after(() => w.stop());
    const large = 'x'.repeat(300 * 1024);
    assert.equal((await createRoom(w.base, large)).status, 413);
    // Sent in pieces, with no Content-Length: refused before it's all in.
    let sent = 0;
    const body = new ReadableStream({
      async pull(c) {
        await new Promise((r) => setTimeout(r, 5));
        c.enqueue(new TextEncoder().encode('x'.repeat(64 * 1024)));
        if (++sent === 400) c.close();
      },
    });
    const res = await fetch(`${w.base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, duplex: 'half' });
    assert.equal(res.status, 413);
    assert.ok(sent < 400, `${sent} pieces sent`);
    // In pieces is fine for one that isn't too large.
    const whole = new Blob([JSON.stringify(puzzle)]).stream();
    assert.equal((await fetch(`${w.base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: whole, duplex: 'half' })).status, 201);
  });
});

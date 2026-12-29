// End to end, under `wrangler dev`: voice calls, and the rooms they go on to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeRepo, publish } from './repo.mjs';
import { connect, dial } from './sockets.mjs';
import { createRoom, puzzle, start, tempDir } from './wrangler.mjs';

test('a voice call passes setup between those in it, and goes on from room to room', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const room = connect(w.base, roomId, 'Ann', 'annplayer');
  assert.equal((await room.until((m) => m.t === 'welcome')).voice, true);
  const { call } = await room.until((m) => m.t === 'state');
  const boRoom = connect(w.base, roomId, 'Bo', 'boplayer');
  const cyRoom = connect(w.base, roomId, 'Cy', 'cyplayer');
  const [annAuth, boAuth, cyAuth] = await Promise.all([
    room.until((m) => m.t === 'callAuth' && m.call === call),
    boRoom.until((m) => m.t === 'callAuth' && m.call === call),
    cyRoom.until((m) => m.t === 'callAuth' && m.call === call),
  ]);

  const a = dial(w.base, call, 'Ann', 'annplayer', annAuth);
  const b = dial(w.base, call, 'Bo', 'boplayer', boAuth);
  const c = dial(w.base, call, 'Cy', 'cyplayer', cyAuth);
  await Promise.all([a.opened, b.opened, c.opened]);
  const bReconnect = await b.until((m) => m.t === 'auth');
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
  const b2 = dial(w.base, call, 'Bo', 'boplayer', bReconnect);
  await b2.opened;
  b2.send({ t: 'voice', on: true, muted: false, resume: true });
  const back = await a.until((m) => m.t === 'call' && m.players.length === 2);
  assert.equal(back.players.find((p) => p.name === 'Bo').peer, peer.Bo);
  assert.equal(a.inbox.filter((m) => m.kind === 'voice').length, 1, 'quietly');
  b2.ws.close(4001);
  assert.equal((await a.until((m) => m.kind === 'voice' && !m.on)).name, 'Bo', 'leaving on purpose is said');
  assert.equal((await fetch(`${w.base}/call?call=short&player=annplayer&name=Ann`)).status, 426);
  for (const x of [a, c, boRoom, cyRoom]) x.ws.close();
  await Promise.all([a.closed, b.closed, b2.closed, c.closed, boRoom.closed, cyRoom.closed]);
});

test('a puzzle opened by someone in voice, from the archive or a file, carries on their call', { timeout: 60_000 }, async (t) => {
  const repo = await fakeRepo();
  t.after(() => repo.close());
  publish(repo, ['2026-01-08']);
  const dir = tempDir('xw-worker-');
  const w = await start(dir, { DAILY_SOURCE: repo.base, VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const seedId = (await (await createRoom(w.base, puzzle)).json()).roomId;
  const seed = connect(w.base, seedId, 'Ann', 'annplayer');
  const { call: CALL } = await seed.until((m) => m.t === 'state');
  const auth = await seed.until((m) => m.t === 'callAuth' && m.call === CALL);
  const authorized = `?${new URLSearchParams({ call: CALL, room: auth.room, player: 'annplayer', capability: auth.capability })}`;
  const callOf = async (res) => {
    assert.equal(res.status, 201);
    const c = connect(w.base, (await res.json()).roomId, 'Viewer', 'viewerplayer');
    const { call } = await c.until((m) => m.t === 'state');
    c.ws.close();
    await c.closed;
    return call;
  };
  const daily = (qs = '') => fetch(`${w.base}/api/daily/crossword/2026-01-08${qs}`, { method: 'POST' });
  const file = (qs = '') => fetch(`${w.base}/api/rooms${qs}`, { method: 'POST', body: JSON.stringify(puzzle) });
  for (const open of [daily, file]) {
    assert.equal(await callOf(await open(authorized)), CALL);
    const own = await callOf(await open(`?call=${CALL}`));
    assert.match(own, /^[A-Za-z0-9_-]{22}$/);
    assert.notEqual(own, CALL);
  }
  const changed = auth.capability.endsWith('A') ? 'B' : 'A';
  const tampered = new URLSearchParams({ call: CALL, room: auth.room, player: 'annplayer', capability: `${auth.capability.slice(0, -1)}${changed}` });
  assert.notEqual(await callOf(await file(`?${tampered}`)), CALL, 'a changed capability cannot carry the call');
  const wrongPlayer = new URLSearchParams({ call: CALL, room: auth.room, player: 'otherplayer', capability: auth.capability });
  assert.notEqual(await callOf(await file(`?${wrongPlayer}`)), CALL, 'a capability is bound to its player');
  seed.ws.close();
  await seed.closed;
});

test('a new room is said where the others in the call are, by whoever opened it', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const COLOR = '#0267c7';
  const make = async (title, auth = null) => {
    const query = auth ? `?${new URLSearchParams({ call: auth.call, room: auth.room, player: auth.player, capability: auth.capability })}` : '';
    return (await (await fetch(`${w.base}/api/rooms${query}`, { method: 'POST', body: JSON.stringify({ ...puzzle, title }) })).json()).roomId;
  };
  const enter = async (id, name) => {
    const player = `${name.toLowerCase()}player`;
    const c = connect(w.base, id, name, player);
    c.state = await c.until((m) => m.t === 'state');
    c.auth = { ...(await c.until((m) => m.t === 'callAuth' && m.call === c.state.call)), player };
    return c;
  };
  const at = (c, id) => c.send({ t: 'at', room: { id, title: 'What the page says', color: COLOR } });
  const talk = async (auth, name, id) => {
    const c = dial(w.base, auth.call, name, auth.player, auth);
    await c.opened;
    at(c, id);
    c.send({ t: 'voice', on: true, muted: false });
    await c.until((m) => m.t === 'call' && m.players.some((p) => p.you && p.voice));
    return c;
  };
  const said = (c) => c.inbox.filter((m) => m.t === 'chat').map((m) => `${m.message.name} ${m.message.text}`);
  const quiet = () => new Promise((r) => setTimeout(r, 400));

  const one = await make('One'), family = await make('Family');
  const [bo, mum, ann] = [await enter(one, 'Bo'), await enter(family, 'Mum'), await enter(one, 'Ann')];
  const next = await make('Next', bo.auth);
  const b = await talk(bo.auth, 'Bo', one), a = await talk(ann.auth, 'Ann', one);
  at(a, family); // a look at it, on the way
  await b.until((m) => m.t === 'call' && m.players.some((p) => p.room?.id === family));

  // Someone else who has the link is neither here nor there; nor is another call.
  const annNext = await enter(next, 'Ann');
  at(b, next);
  const wrong = dial(w.base, 'd'.repeat(22), 'Ann', 'annplayer', annNext.auth);
  await assert.rejects(wrong.opened, 'a capability cannot be moved to another call');
  await quiet();
  assert.deepEqual([said(bo), said(mum)], [[], []]);
  at(b, one);
  await a.until((m) => m.t === 'call' && m.players.some((p) => p.name === 'Bo' && p.room?.id === one));

  // Her socket has dropped on the way: it's still she who opened it.
  a.ws.close(1000);
  await talk(annNext.auth, 'Ann', next);
  assert.deepEqual((await b.until((m) => m.t === 'opened')).room, { id: next, title: 'Next', color: COLOR });
  assert.deepEqual((await bo.until((m) => m.t === 'chat')).message.to, { id: next, title: 'Next' });
  await quiet();
  assert.deepEqual([said(bo), said(mum)], [['Ann opened Next'], []]);
});

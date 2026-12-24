// End to end, under `wrangler dev`: voice calls, and the rooms they go on to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fakeRepo, publish } from './repo.mjs';
import { connect, dial } from './sockets.mjs';
import { createRoom, puzzle, start } from './wrangler.mjs';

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
  const daily = (qs = '') => fetch(`${w.base}/api/daily/crossword/2026-01-08${qs}`, { method: 'POST' });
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

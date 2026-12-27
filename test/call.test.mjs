// A voice call: who's in it, and what passes between them (core/call.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Call } from '../core/call.mjs';
import { COLORS, MAX_PLAYERS } from '../core/players.mjs';

function conn(identity) {
  const inbox = [];
  const c = { identity, name: identity, peer: `peer-${identity}`, voice: null, authorized: true, authorizedUntil: Infinity, inbox, closed: false, send: (m) => inbox.push(m) };
  c.close = () => { c.closed = true; };
  return c;
}

const voice = (call, c, on, more = {}) => call.handle(c, { t: 'voice', on, muted: false, ...more });
const rtc = (call, c, to, more = {}) => call.handle(c, { t: 'rtc', to, cid: 'c1', ...more });
const rtcIn = (c) => c.inbox.filter((m) => m.t === 'rtc');
const lastSeen = (c) => c.inbox.findLast((m) => m.t === 'call').players;

test('everyone in a call sees who else is, and hears them come and go', () => {
  let t = 1000;
  const call = new Call({ now: () => t });
  const a = conn('a'), b = conn('b');
  call.join(a); call.join(b);
  assert.deepEqual(lastSeen(a), [{ name: 'a', you: true, peer: 'peer-a', voice: null, room: null }], 'b has only connected');
  voice(call, a, true);
  assert.deepEqual(lastSeen(b).map((p) => p.name), ['b'], 'nobody looks in without being in it');
  voice(call, b, true);
  const heard = (c) => c.inbox.filter((m) => m.kind === 'voice').map((m) => [m.name, m.on]);
  assert.deepEqual(heard(a), [['b', true]]);
  assert.deepEqual(heard(b), [], 'a was there before b');
  voice(call, b, true, { muted: true });
  call.handle(b, { t: 'name', name: 'Bea' });
  assert.deepEqual(lastSeen(a)[1], { name: 'Bea', you: false, peer: 'peer-b', voice: { muted: true }, room: null });
  assert.equal(heard(a).length, 1, 'muting isn’t announced');
  t += 1000;
  voice(call, b, false);
  assert.deepEqual(heard(a), [['b', true], ['Bea', false]]);
  assert.deepEqual(lastSeen(a).map((p) => p.name), ['a']);
  voice(call, b, 'yes');
  assert.equal(b.voice, null, 'on must be a boolean');
});

test('people in a call see which room each is in', () => {
  const call = new Call();
  const a = conn('a'), b = conn('b');
  call.join(a); call.join(b);
  voice(call, a, true); voice(call, b, true);
  const room = { id: 'r'.repeat(22), title: 'Saturday', color: COLORS[2] };
  call.handle(a, { t: 'at', room: { ...room, more: 1 } });
  assert.deepEqual(lastSeen(b)[0].room, room);
  for (const bad of [null, {}, { ...room, id: '../elsewhere' }, { ...room, title: 5 }, { ...room, color: 'url(//x)' }]) call.handle(a, { t: 'at', room: bad });
  assert.deepEqual(lastSeen(b)[0].room, room);
  call.handle(a, { t: 'at', room: { ...room, title: 'x'.repeat(500) } });
  assert.equal(lastSeen(b)[0].room.title.length, 100);
});

test('a call holds as many as a room, each once', () => {
  const call = new Call();
  for (let i = 0; i < MAX_PLAYERS; i++) assert.equal(call.join(conn(`p${i}`)), null);
  assert.equal(call.join(conn('late')), 'This call is full.');
  const [first] = call.conns, again = conn('p0');
  assert.equal(call.join(again), null, 'the same player from another tab');
  assert.ok(first.closed);
  assert.equal(call.conns.size, MAX_PLAYERS);
});

test('joining or leaving voice too quickly is refused with a snapshot of the real state', async () => {
  let t = 1000;
  const call = new Call({ now: () => t });
  const a = conn('a'), b = conn('b');
  call.join(a); call.join(b);
  voice(call, a, true);
  t += 100;
  const before = a.inbox.length;
  voice(call, a, false);
  assert.deepEqual(a.voice, { muted: false }, 'still in voice');
  const reply = a.inbox.slice(before).find((m) => m.t === 'call');
  assert.deepEqual(reply.players.find((p) => p.you).voice, { muted: false });
  voice(call, a, true, { muted: true });
  assert.deepEqual(a.voice, { muted: true }, 'muting isn’t limited');
  t += 500;
  voice(call, a, false);
  assert.equal(a.voice, null);
});

test('a socket that comes back rejoins voice without an announcement', () => {
  let t = 1000;
  const call = new Call({ now: () => t });
  const a = conn('a'), b = conn('b');
  call.join(a); call.join(b);
  voice(call, b, true);
  const announced = () => b.inbox.filter((m) => m.kind === 'voice').length;

  // Claiming to resume without having been in voice is a join like any other.
  voice(call, a, true, { resume: true });
  assert.deepEqual(a.voice, { muted: false });
  assert.equal(announced(), 1);

  // The socket drops and a new one comes back: quiet.
  call.leave(a);
  t += 5000;
  const a2 = conn('a');
  call.join(a2);
  voice(call, a2, true, { resume: true });
  assert.deepEqual(a2.voice, { muted: false });
  assert.equal(announced(), 1);

  // Replaced by a reconnect before the room noticed the old socket go: quiet too.
  const a3 = conn('a');
  call.join(a3);
  voice(call, a3, true, { resume: true });
  assert.equal(announced(), 1);

  // Gone too long, and it's news again.
  call.leave(a3);
  t += 61_000;
  const a4 = conn('a');
  call.join(a4);
  voice(call, a4, true, { resume: true });
  assert.equal(announced(), 2);
});

test('taking over from another tab isn’t announced, unless that one wasn’t in voice', () => {
  let t = 1000;
  const call = new Call({ now: () => t });
  const a = conn('a'), b = conn('b');
  call.join(b); call.join(a);
  voice(call, b, true);
  const announced = () => b.inbox.filter((m) => m.kind === 'voice').map((m) => m.on);
  const a2 = conn('a');
  call.join(a2);
  voice(call, a2, true);
  assert.deepEqual(announced(), [true]);
  const a3 = conn('a'), a4 = conn('a');
  call.join(a3); call.join(a4); // a3 never got as far as voice
  t += 90_000; // the browser was asking about the microphone
  voice(call, a4, true);
  assert.deepEqual(announced(), [true]);
  t += 1000;
  voice(call, a4, false);
  t += 1000;
  voice(call, a4, true);
  assert.deepEqual(announced(), [true, false, true], 'only that once');
});

test('rtc goes only between players in voice, from the peer the room says', () => {
  const call = new Call();
  const a = conn('a'), b = conn('b'), c = conn('c');
  call.join(a); call.join(b); call.join(c);
  voice(call, a, true);

  rtc(call, a, b.peer, { sdp: { type: 'offer', sdp: 'v=0' } });
  assert.equal(rtcIn(b).length, 0, 'not to someone out of voice');
  rtc(call, c, a.peer, { sdp: { type: 'offer', sdp: 'v=0' } });
  assert.equal(rtcIn(a).length, 0, 'not from someone out of voice');

  voice(call, b, true);
  rtc(call, a, b.peer, { from: c.peer, rcid: 'r1', sdp: { type: 'offer', sdp: 'v=0', extra: 1 }, junk: 1 });
  assert.deepEqual(rtcIn(b), [{ t: 'rtc', from: a.peer, cid: 'c1', rcid: 'r1', sdp: { type: 'offer', sdp: 'v=0' } }]);
  rtc(call, b, a.peer); // a bare hello
  assert.deepEqual(rtcIn(a), [{ t: 'rtc', from: b.peer, cid: 'c1', rcid: null }]);
  rtc(call, a, a.peer);
  assert.equal(rtcIn(a).length, 1, 'not to yourself');
  rtc(call, a, 'nobody');
  assert.equal(rtcIn(c).length, 0);
});

test('rtc messages are checked for shape and size', () => {
  const call = new Call();
  const a = conn('a'), b = conn('b');
  call.join(a); call.join(b);
  voice(call, a, true); voice(call, b, true);
  const cand = (candidate, more = {}) => ({ candidate, sdpMid: '0', sdpMLineIndex: 0, ...more });
  const bad = [
    { cid: undefined },
    { cid: 'x'.repeat(17) },
    { cid: 'has space' },
    { rcid: 'bad/id' },
    { sdp: { type: 'pranswer', sdp: 'v=0' } },
    { sdp: { type: 'offer' } },
    { sdp: null },
    { sdp: { type: 'offer', sdp: 'x'.repeat(17 * 1024) } },
    { ice: cand('c') },
    { ice: Array.from({ length: 21 }, () => cand('c')) },
    { ice: [cand('x'.repeat(513))] },
    { ice: [cand('c', { sdpMLineIndex: -1 })] },
    { ice: [cand('c', { sdpMid: 7 })] },
    { ice: [{ sdpMid: '0' }] },
  ];
  for (const more of bad) rtc(call, a, b.peer, more);
  assert.equal(rtcIn(b).length, 0);

  rtc(call, a, b.peer, { ice: [cand('candidate:1 1 udp 1 203.0.113.1 3478 typ relay', { foo: 1 }), { candidate: '' }] });
  assert.deepEqual(rtcIn(b)[0].ice, [
    { candidate: 'candidate:1 1 udp 1 203.0.113.1 3478 typ relay', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: null },
    { candidate: '', sdpMid: null, sdpMLineIndex: null, usernameFragment: null },
  ]);
});

test('turn hands out the host’s relay servers, or says voice is unavailable', async () => {
  let t = 1000;
  const iceServers = [{ urls: ['turn:turn.example:3478'], username: 'u', credential: 'p' }];
  const servers = { iceServers, expiresAt: t + 5000 };
  let calls = 0;
  const call = new Call({ now: () => t, turn: async () => { calls++; return servers; } });
  const outsider = conn('outsider');
  outsider.authorized = false;
  call.join(outsider);
  await call.handle(outsider, { t: 'turn' });
  assert.deepEqual(outsider.inbox.findLast((m) => m.t === 'turn'), { t: 'turn', error: 'Voice isn’t available right now.' });
  const expired = conn('expired');
  expired.authorizedUntil = t;
  call.join(expired);
  await call.handle(expired, { t: 'turn' });
  assert.deepEqual(expired.inbox.findLast((m) => m.t === 'turn'), { t: 'turn', error: 'Voice isn’t available right now.' });
  assert.equal(calls, 0, 'an unauthorized socket never reaches the credential host');
  const a = conn('a');
  call.join(a);
  await call.handle(a, { t: 'turn' });
  // How long they last, not when they end: the browser's clock may be off.
  assert.deepEqual(a.inbox.findLast((m) => m.t === 'turn'), { t: 'turn', iceServers, expiresIn: 5000, policy: 'relay' });
  await call.handle(a, { t: 'turn' });
  assert.ok(a.inbox.findLast((m) => m.t === 'turn').error, 'at most one a second');
  assert.equal(calls, 1);

  for (const turn of [async () => null, async () => { throw new Error('down'); }, undefined]) {
    const r = new Call({ turn });
    const b = conn('b');
    r.join(b);
    await r.handle(b, { t: 'turn' });
    assert.deepEqual(b.inbox.findLast((m) => m.t === 'turn'), { t: 'turn', error: 'Voice isn’t available right now.' });
  }

  const dev = new Call({ turn: async () => ({ iceServers: [], expiresAt: null, policy: 'all' }) });
  const d = conn('d');
  dev.join(d);
  await dev.handle(d, { t: 'turn' });
  assert.deepEqual(d.inbox.findLast((m) => m.t === 'turn'), { t: 'turn', iceServers: [], expiresIn: null, policy: 'all' });
});

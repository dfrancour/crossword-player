// The page's connection to its room (client/connection.mjs), over sockets that
// open, answer or go quiet as each test has them, on a clock it moves by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from '../client/connection.mjs';

function connect(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const sockets = [], told = [], page = new EventTarget(), edits = { session: 's', unsaved: [], pending: [] }, left = new AbortController();
  class Socket {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor(url) { this.url = new URL(url); sockets.push(this); }
    send(m) { this.sent.push(m); }
    close() { this.closed = true; }
    // What the network and the room do.
    opens() { this.readyState = 1; this.onopen(); }
    says(data = '{"t":"chatHistory"}') { this.onmessage({ data }); }
    drops(code = 1006) { this.readyState = 3; this.onclose({ code }); }
  }
  const on = page.addEventListener.bind(page);
  const globals = { WebSocket: Socket, location: { protocol: 'https:', host: 'site' }, addEventListener: on, document: { addEventListener: on, visibilityState: 'visible' }, navigator: { onLine: true } };
  for (const [k, value] of Object.entries(globals)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    t.after(() => (was ? Object.defineProperty(globalThis, k, was) : delete globalThis[k]));
  }
  const connection = createConnection({
    roomId: 'r', name: () => 'Ann', edits, cursor: () => ({ x: 0, y: 0, dir: 'across' }), clock: () => 5000.4, signal: left.signal,
    onMessage: (m) => told.push(m.t),
    onTrouble: (trouble) => told.push(trouble || 'back'),
    onFailed: (times, why) => told.push(`${times} ${why}`),
    onClosed: (code) => told.push(`closed ${code}`),
  });
  t.after(() => left.abort());
  connection.open();
  return { connection, sockets, page, left, edits, pass: (ms) => t.mock.timers.tick(ms), heard: () => told.splice(0) };
}

test('a socket that never answers is given up, opened or not', (t) => {
  const { sockets, pass, heard } = connect(t);
  pass(1000);
  assert.deepEqual(heard(), ['slow'], 'there’s nothing else to see yet');
  pass(7000);
  assert.deepEqual(heard(), ['1 no answer']);
  assert.ok(sockets[0].closed);
  pass(1000);
  assert.equal(sockets.length, 2);
  sockets[1].opens();
  pass(8000);
  assert.deepEqual(heard(), ['lost', '2 no answer']);
  pass(2000);
  // The one given up has nothing more to say.
  sockets[1].says();
  sockets[1].drops();
  assert.deepEqual(heard(), []);
  sockets[2].opens();
  sockets[2].says();
  assert.deepEqual(heard(), ['back', 'chatHistory']);
  pass(8000);
  assert.deepEqual(heard(), [], 'it was given up after it answered');
});

test('a connection that goes quiet is found by its pings', (t) => {
  const { sockets, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].says();
  heard();
  pass(20_000);
  assert.equal(sockets[0].sent.at(-1), 'ping');
  sockets[0].says('pong');
  pass(19_000);
  assert.deepEqual(heard(), []);
  pass(1000);
  pass(8000);
  assert.deepEqual(heard(), ['slow', '1 no answer']);
  pass(1000);
  assert.equal(sockets.length, 2);
});

test('back on a network, it tries at once', (t) => {
  const { sockets, page, pass } = connect(t);
  for (let i = 0; i < 4; i++) { sockets.at(-1).drops(); pass(i < 3 ? 1000 * 2 ** i : 10); }
  assert.equal(sockets.length, 4);
  page.dispatchEvent(new Event('online'));
  assert.equal(sockets.length, 5);
  // Under way, it's left to go on, and the wait it cut short is over.
  page.dispatchEvent(new Event('online'));
  pass(7000);
  assert.equal(sockets.length, 5);
  // Open, it's asked whether it still works.
  sockets[4].opens();
  sockets[4].says();
  page.dispatchEvent(new Event('online'));
  assert.equal(sockets[4].sent.at(-1), 'ping');
});

test('nothing tries again once the room has said no, or the page is left', (t) => {
  const { connection, sockets, page, left, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].drops(4009);
  assert.deepEqual(heard(), ['closed 4009']);
  page.dispatchEvent(new Event('online'));
  pass(60_000);
  assert.equal(sockets.length, 1);
  connection.open(); // Use here
  sockets[1].drops();
  left.abort();
  pass(60_000);
  assert.equal(sockets.length, 2);
  assert.deepEqual(heard(), ['1 1006']);
});

const edit = { seq: 1, cells: [[0, 0, 'A']] };

test('a connection that dies as someone types is found by the letter', async (t) => {
  const { connection, sockets, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].says();
  heard();
  connection.typed(edit);
  await Promise.resolve();
  pass(3000);
  assert.deepEqual(heard(), ['slow']);
  pass(5000);
  assert.deepEqual(heard(), ['1 no answer']);
});

test('an answer to something else isn’t one to an edit', (t) => {
  const { connection, sockets, edits, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].says();
  heard();
  edits.pending.push(edit);
  connection.typed(edit);
  return Promise.resolve().then(() => {
    // Something else arrives, but not the answer.
    pass(2000);
    sockets[0].says();
    pass(2900);
    assert.deepEqual(heard(), ['chatHistory']);
    pass(100);
    assert.deepEqual(heard(), ['slow']);
    assert.equal(connection.ask({ t: 'pause' }), false, 'it looks open, but nothing goes out on it');
    pass(5000);
    assert.deepEqual(heard(), ['1 no answer']);
    pass(2000);
    assert.deepEqual(heard(), ['lost']);
    sockets[1].opens();
    edits.pending.length = 0;
    sockets[1].says();
    assert.deepEqual(heard(), ['back', 'chatHistory']);
    pass(15_000);
    assert.deepEqual(heard(), []);
  });
});

test('a drop that’s over within a few seconds isn’t mentioned', (t) => {
  const { connection, sockets, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].says();
  heard();
  sockets[0].drops();
  assert.equal(connection.ask({ t: 'pause' }), false);
  pass(1000);
  sockets[1].opens();
  sockets[1].says('pong');
  pass(5000);
  assert.deepEqual(heard(), ['1 1006']);
});

test('something asked of the room is followed by a ping, and a page looked at again sends one', (t) => {
  const { connection, sockets, page, pass, heard } = connect(t);
  sockets[0].opens();
  sockets[0].says();
  heard();
  assert.equal(connection.ask({ t: 'pause' }), true);
  assert.deepEqual(sockets[0].sent.slice(-2), ['{"t":"pause"}', 'ping']);
  sockets[0].says('pong');
  const { length } = sockets[0].sent;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(sockets[0].sent.slice(length), ['ping']);
  navigator.onLine = false;
  pass(3000);
  assert.deepEqual(heard(), ['lost'], 'the browser knows there’s no network');
});

test('connecting, it says what the clock reads, and then sends its edits', (t) => {
  const { sockets, edits, page, pass, heard } = connect(t);
  edits.unsaved.push(edit);
  sockets[0].opens();
  assert.deepEqual(sockets[0].sent.map((m) => JSON.parse(m).t), ['cursor', 'resend']);
  assert.equal(sockets[0].url.searchParams.get('clock'), '5000');
  // Told the network has gone, it asks at once.
  sockets[0].says();
  page.dispatchEvent(new Event('offline'));
  assert.equal(sockets[0].sent.at(-1), 'ping');
  // Once the room won't have it back, there's nothing to doubt.
  heard();
  sockets[0].drops(4010);
  pass(20_000);
  assert.deepEqual(heard(), ['closed 4010']);
});

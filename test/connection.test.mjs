// The page's connection to its room (client/connection.mjs), over sockets that
// open, answer or go quiet as each test has them, on a clock it moves by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from '../client/connection.mjs';

function connect(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const sockets = [], told = [], page = new EventTarget(), left = new AbortController();
  class Socket {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor() { sockets.push(this); }
    send(m) { this.sent.push(m); }
    close() { this.closed = true; }
    // What the network and the room do.
    opens() { this.readyState = 1; this.onopen(); }
    says(data = '{"t":"chatHistory"}') { this.onmessage({ data }); }
    drops(code = 1006) { this.readyState = 3; this.onclose({ code }); }
  }
  const globals = { WebSocket: Socket, location: { protocol: 'https:', host: 'site' }, addEventListener: page.addEventListener.bind(page) };
  for (const [k, value] of Object.entries(globals)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    t.after(() => (was ? Object.defineProperty(globalThis, k, was) : delete globalThis[k]));
  }
  const connection = createConnection({
    roomId: 'r', name: () => 'Ann', edits: { session: 's', unsaved: [] }, cursor: () => ({ x: 0, y: 0, dir: 'across' }), signal: left.signal,
    onMessage: (m) => told.push(m.t),
    onDown: (down) => told.push(down ? 'down' : 'back'),
    onFailed: (times, why) => told.push(`${times} ${why}`),
    onClosed: (code) => told.push(`closed ${code}`),
  });
  t.after(() => left.abort());
  connection.open();
  return { connection, sockets, page, left, pass: (ms) => t.mock.timers.tick(ms), heard: () => told.splice(0) };
}

test('a socket that never answers is given up, opened or not', (t) => {
  const { sockets, pass, heard } = connect(t);
  pass(1000);
  assert.deepEqual(heard(), ['down'], 'it’s slow, and says so');
  pass(7000);
  assert.deepEqual(heard(), ['1 no answer']);
  assert.ok(sockets[0].closed);
  pass(1000);
  assert.equal(sockets.length, 2);
  sockets[1].opens();
  pass(8000);
  assert.deepEqual(heard(), ['2 no answer']);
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
  assert.deepEqual(heard(), ['down', '1 no answer']);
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
  assert.ok(!heard().includes('back'));
});

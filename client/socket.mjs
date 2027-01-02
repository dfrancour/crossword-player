// Whether this page can have a WebSocket just now, which playing in a room takes:
// some browsers and networks let pages through and no sockets. It's asked at the
// press it matters to, before there's a room, and never kept, as the next network
// may be another.

const WAIT_MS = 8000; // the longest for both answers: each is a new connection, which can be slow (as in connection.mjs)

/** @param {AbortSignal} stop @returns {Promise<boolean>} */
const opens = (stop) => new Promise((done) => {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/test`);
  // Only this says it works: something on the way can open a socket itself.
  ws.onmessage = () => done(true);
  ws.onclose = () => done(false);
  stop.addEventListener('abort', () => { done(false); ws.close(); });
});

/** @param {AbortSignal} signal @returns {Promise<boolean>} */
const answers = (signal) => fetch('/healthz', { cache: 'no-store', signal })
  .then((res) => res.json()).then(({ ok }) => ok === true).catch(() => false);

// fine; blocked: the site answers, but no socket gets to it; or down: nothing does.
/** @returns {Promise<'fine' | 'blocked' | 'down'>} */
export async function trySocket() {
  const stop = AbortSignal.timeout(WAIT_MS);
  // One refusal may be chance.
  const socket = opens(stop).then((is) => is || (!stop.aborted && opens(stop))).catch(() => false), site = answers(stop);
  // Without the site there's no waiting for the socket.
  if (await Promise.race([socket, site.then((is) => is && socket)])) return 'fine';
  return await site ? 'blocked' : 'down';
}

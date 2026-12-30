// The player's connection to the room: what goes over its WebSocket and when,
// and coming back when it drops. What the messages say is core/protocol.mjs.

import { playerId } from './common.mjs';
import { RESEND_MOST } from '../core/players.mjs';

/**
 * @import { ClientMessage, Cursor, ServerMessage } from '../core/protocol.mjs'
 * @import { Op, createEdits } from './edits.mjs'
 */

const RETRY_MS = 1000, RETRY_MOST = 10_000;
const PING_MS = 20_000; // the host closes connections that are silent for a minute
const ANSWER_MS = 8000; // the longest the room takes to answer a new socket, or a ping
const SLOW_MS = 1000;   // a new socket that takes longer has the page say so
// The room says why it won't have this page back (core/protocol.mjs). 4003
// comes with a message of its own.
const FULL = 4003, FOR_GOOD = [4004, 4009, 4010];

/**
 * @param {object} how
 * @param {string} how.roomId
 * @param {() => string} how.name
 * @param {ReturnType<typeof createEdits>} how.edits
 * @param {() => Cursor} how.cursor
 * @param {AbortSignal} how.signal  the page has been left
 * @param {(msg: ServerMessage) => void} how.onMessage
 * @param {(down: boolean) => void} how.onDown  there's no connection, or there is again
 * @param {(times: number, why: string) => void} how.onFailed  it dropped, or never opened: how many times since the room last answered, and the close code or that nothing came
 * @param {(code: number) => void} how.onClosed  for good, unless it's opened again
 */
export function createConnection({ roomId, name, edits, cursor, signal, onMessage, onDown, onFailed, onClosed }) {
  /** @type {WebSocket | null} */
  let ws = null;                // the one in use: what comes of any before it is ignored
  let retryMs = RETRY_MS;
  let failures = 0;             // since the room last answered
  let down = false;             // as the page was last told
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;               // set while waiting to try again
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let answerTimer;              // set while the room has something to answer
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let slowTimer;
  /** @type {Op[]} */
  let unsent = [];              // edits made since the last flush()
  let cursorDue = false;        // the cursor moved since it was last sent
  let flushDue = false;

  /** @param {boolean} is */
  function setDown(is) {
    clearTimeout(slowTimer);
    if (is === down) return;
    down = is;
    onDown(is);
  }

  function stopTimers() {
    for (const t of [retryTimer, answerTimer, slowTimer]) clearTimeout(t);
    retryTimer = answerTimer = undefined;
  }

  function open() {
    if (signal.aborted) return;
    stopTimers();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams({ room: roomId, player: playerId(), name: name(), session: edits.session });
    const socket = ws = new WebSocket(`${proto}://${location.host}/ws?${qs}`);
    expectAnswer();
    slowTimer = setTimeout(() => setDown(true), SLOW_MS);
    ws.onopen = () => {
      if (ws !== socket) return;
      unsent = []; // they're among the edits sent below
      cursorDue = false;
      send({ t: 'cursor', ...cursor() });
      // The room may have been rebuilt from its last save, without edits it
      // had acknowledged. Those it still has, it ignores.
      const { unsaved } = edits;
      for (let i = 0; i < unsaved.length; i += RESEND_MOST) send({ t: 'resend', edits: unsaved.slice(i, i + RESEND_MOST) });
    };
    ws.onmessage = (e) => {
      if (ws !== socket) return;
      // Only this says it works: something on the way can open a socket itself.
      clearTimeout(answerTimer);
      answerTimer = undefined;
      retryMs = RETRY_MS;
      failures = 0;
      setDown(false);
      if (e.data === 'pong') return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      onMessage(msg);
    };
    ws.onclose = (e) => {
      if (ws !== socket) return;
      stopTimers();
      if (e.code === FULL) return;
      if (FOR_GOOD.includes(e.code)) return onClosed(e.code);
      failed(String(e.code));
    };
  }

  /** @param {string} why */
  function failed(why) {
    ws = null;
    setDown(true);
    retryTimer = setTimeout(open, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MOST);
    onFailed(++failures, why);
  }

  // A socket can go nowhere without the browser hearing of it for minutes. One
  // the room doesn't answer on is given up, without waiting for it to close.
  function expectAnswer() {
    answerTimer ??= setTimeout(() => {
      const socket = ws;
      stopTimers();
      failed('no answer');
      socket?.close();
    }, ANSWER_MS);
  }

  function ping() {
    if (ws?.readyState !== WebSocket.OPEN) return;
    ws.send('ping');
    expectAnswer();
  }

  // Now, if it's waiting to. A try under way goes on.
  function retry() {
    if (retryTimer !== undefined) open();
  }

  function stop() {
    stopTimers();
    const socket = ws;
    ws = null;
    socket?.close();
  }

  // A keystroke usually makes an edit and moves the cursor. Both go out at the
  // end of the event as one message, which keeps fast typing (or a held key)
  // well under the server's per-connection message limit.
  function queue() {
    if (flushDue) return;
    flushDue = true;
    queueMicrotask(flush);
  }

  function flush() {
    flushDue = false;
    const ops = unsent;
    const at = cursorDue ? { ...cursor() } : undefined;
    unsent = [];
    cursorDue = false;
    ops.forEach((op, i) => send({ t: 'set', seq: op.seq, cells: op.cells, dir: op.dir, cursor: i === ops.length - 1 ? at : undefined }));
    if (at && !ops.length) send({ t: 'cursor', ...at });
  }

  // Returns whether the message went out. Edits don't need to know: they wait
  // in `edits` and are sent again on reconnect. Anything queued goes first,
  // so messages keep their order.
  /** @param {ClientMessage} msg */
  function send(msg) {
    if (flushDue) flush();
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }

  const pinging = setInterval(ping, PING_MS);
  // On a network again, perhaps another one, which the old socket won't be on.
  addEventListener('online', () => { retry(); ping(); }, { signal });
  signal.addEventListener('abort', () => {
    clearInterval(pinging);
    stop();
  });

  return {
    open,
    retry,
    stop,
    send,
    // The player moved, or typed: both go out at the end of the event.
    moved() {
      cursorDue = true;
      queue();
    },
    /** @param {Op} op */
    typed(op) {
      unsent.push(op);
      queue();
    },
  };
}

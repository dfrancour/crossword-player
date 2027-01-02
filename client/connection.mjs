// The player's connection to the room: what goes over its WebSocket and when,
// and coming back when it drops. What the messages say is core/protocol.mjs.

import { playerId } from './common.mjs';
import { RESEND_MOST } from '../core/players.mjs';

/**
 * @import { ClientMessage, Cursor, ServerMessage } from '../core/protocol.mjs'
 * @import { Op, createEdits } from './edits.mjs'
 * @import { createSolo } from './solo.mjs'
 * @typedef {ReturnType<ReturnType<typeof createSolo>['dial']>} SoloSocket  a game on the device
 * How the connection is: fine, slow to answer or coming back, or there's none.
 * @typedef {'' | 'slow' | 'lost'} Trouble
 */

const RETRY_MS = 1000, RETRY_MOST = 10_000;
const PING_MS = 20_000; // the host closes connections that are silent for a minute
const ANSWER_MS = 8000; // the longest the room takes to answer a new socket, an edit or a ping
// How long there's been no answer, or no connection, when the page says so: a
// drop that's over sooner is no news. The first time there's nothing else to see.
const SLOW_MS = 3000, FIRST_SLOW_MS = 1000;
const LOST_MS = 10_000; // and when it says more than that
// The room says why it won't have this page back (core/protocol.mjs). 4003
// comes with a message of its own.
const FULL = 4003, FOR_GOOD = [4004, 4009, 4010];

/**
 * @param {object} how
 * @param {string} how.roomId
 * @param {() => string} how.name
 * @param {ReturnType<typeof createEdits>} how.edits
 * @param {() => Cursor} how.cursor
 * @param {() => number} how.clock  what the page's clock reads, in ms, for the room to know before it answers
 * @param {(url: string) => WebSocket | SoloSocket} [how.dial]
 * @param {AbortSignal} how.signal  the page has been left
 * @param {() => void} [how.onHeard]  the room has answered, whatever it said
 * @param {(msg: ServerMessage) => void} how.onMessage
 * @param {(trouble: Trouble) => void} how.onTrouble
 * @param {(times: number, why: string) => void} how.onFailed  it dropped, or never opened: how many times since the room last answered, and the close code or that nothing came
 * @param {(code: number) => void} how.onClosed  for good, unless it's opened again
 */
export function createConnection({ roomId, name, edits, cursor, clock, dial = (url) => new WebSocket(url), signal, onHeard = () => {}, onMessage, onTrouble, onFailed, onClosed }) {
  /** @type {WebSocket | SoloSocket | null} */
  let ws = null;                // the one in use: what comes of any before it is ignored
  let retryMs = RETRY_MS;
  let failures = 0;             // since the room last answered
  /** @type {Trouble} */
  let trouble = '';             // as the page was last told
  let answered = false;         // the room ever has
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;               // set while waiting to try again
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let answerTimer;              // set while the room has something to answer
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let doubtTimer;               // set from when an answer is due until there is one
  /** @type {Op[]} */
  let unsent = [];              // edits made since the last flush()
  let cursorDue = false;        // the cursor moved since it was last sent
  let flushDue = false;

  /** @param {Trouble} is */
  function tell(is) {
    if (is === trouble) return;
    trouble = is;
    onTrouble(is);
  }

  // There may be trouble: it's some time since there ought to have been an
  // answer, however often it's tried again meanwhile.
  // One timer after the other: a phone that was frozen has them all come due as
  // it wakes, when it has only just begun to look.
  function doubt() {
    const slow = answered ? SLOW_MS : FIRST_SLOW_MS;
    doubtTimer ??= setTimeout(() => {
      doubtTimer = setTimeout(() => tell('lost'), LOST_MS - slow);
      tell(navigator.onLine === false ? 'lost' : 'slow');
    }, slow);
  }

  function endDoubt() {
    clearTimeout(doubtTimer);
    doubtTimer = undefined;
  }

  function stopTimers() {
    for (const t of [retryTimer, answerTimer]) clearTimeout(t);
    retryTimer = answerTimer = undefined;
  }

  // lost: it's known that there's no connection, though there may be soon.
  function open({ lost = false } = {}) {
    if (signal.aborted) return;
    if (lost) tell('lost');
    stopTimers();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams({ room: roomId, player: playerId(), name: name(), session: edits.session, clock: String(Math.round(clock())) });
    const socket = ws = dial(`${proto}://${location.host}/ws?${qs}`);
    expectAnswer();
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
    ws.onmessage = (/** @type {{ data: string }} */ e) => {
      if (ws !== socket) return;
      // Only this says it works: something on the way can open a socket itself.
      clearTimeout(answerTimer);
      answerTimer = undefined;
      retryMs = RETRY_MS;
      failures = 0;
      answered = true;
      endDoubt();
      onHeard();
      tell('');
      if (e.data !== 'pong') {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        onMessage(msg);
      }
      if (ws === socket && edits.pending.length) expectAnswer();
    };
    ws.onclose = (/** @type {{ code: number }} */ e) => {
      if (ws !== socket) return;
      stopTimers();
      if (e.code === FULL || FOR_GOOD.includes(e.code)) endDoubt();
      if (e.code === FULL) return;
      if (FOR_GOOD.includes(e.code)) return onClosed(e.code);
      failed(String(e.code));
    };
  }

  /** @param {string} why */
  function failed(why) {
    ws = null;
    doubt();
    retryTimer = setTimeout(() => open(), retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MOST);
    onFailed(++failures, why);
  }

  // A socket can go nowhere without the browser hearing of it for minutes. One
  // the room doesn't answer on is given up, without waiting for it to close.
  function expectAnswer() {
    doubt();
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
    endDoubt();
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
    ops.forEach((op, i) => send({ t: 'set', seq: op.seq, cells: op.cells, dir: op.dir, was: op.was, cursor: i === ops.length - 1 ? at : undefined }));
    if (at && !ops.length) send({ t: 'cursor', ...at });
    // The room answers every edit, whatever comes of it.
    if (ops.length && ws?.readyState === WebSocket.OPEN) expectAnswer();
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
  // On a network again, perhaps another one, which the old socket won't be on;
  // or looked at again, and a phone that slept may have lost it without hearing.
  const look = () => { retry(); ping(); };
  addEventListener('online', look, { signal });
  addEventListener('offline', ping, { signal });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); }, { signal });
  signal.addEventListener('abort', () => {
    clearInterval(pinging);
    stop();
  });

  return {
    open,
    retry,
    stop,
    send,
    get trouble() { return trouble; },
    // For what can't wait for the connection to be back, as an edit can. Returns
    // whether it went out, as far as anyone can tell yet: a ping after it finds
    // out soon if it didn't.
    /** @param {ClientMessage} msg */
    ask(msg) {
      if (trouble || !send(msg)) return false;
      ping();
      return true;
    },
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

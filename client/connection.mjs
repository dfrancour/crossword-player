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
 * @param {(down: boolean) => void} how.onDown  the connection has dropped, or is back
 * @param {(code: number) => void} how.onClosed  for good, unless it's opened again
 */
export function createConnection({ roomId, name, edits, cursor, signal, onMessage, onDown, onClosed }) {
  /** @type {WebSocket | null} */
  let ws = null;
  let retryMs = RETRY_MS;
  /** @type {Op[]} */
  let unsent = [];              // edits made since the last flush()
  let cursorDue = false;        // the cursor moved since it was last sent
  let flushDue = false;

  function open() {
    if (signal.aborted) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams({ room: roomId, player: playerId(), name: name(), session: edits.session });
    ws = new WebSocket(`${proto}://${location.host}/ws?${qs}`);
    ws.onopen = () => {
      retryMs = RETRY_MS;
      unsent = []; // they're among the edits sent below
      cursorDue = false;
      onDown(false);
      send({ t: 'cursor', ...cursor() });
      // The room may have been rebuilt from its last save, without edits it
      // had acknowledged. Those it still has, it ignores.
      const { unsaved } = edits;
      for (let i = 0; i < unsaved.length; i += RESEND_MOST) send({ t: 'resend', edits: unsaved.slice(i, i + RESEND_MOST) });
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      onMessage(msg);
    };
    ws.onclose = (e) => {
      if (signal.aborted || e.code === FULL) return;
      if (FOR_GOOD.includes(e.code)) return onClosed(e.code);
      onDown(true);
      setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, RETRY_MOST);
    };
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

  const ping = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, PING_MS);
  signal.addEventListener('abort', () => {
    clearInterval(ping);
    ws?.close();
  });

  return {
    open,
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

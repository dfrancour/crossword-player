// One Durable Object per room: owns the room's puzzle and solve, and the
// players' WebSockets. Uses hibernatable WebSockets, so the object can be
// evicted from memory while players sit idle; it rebuilds the Room from
// storage and the sockets' attachments when the next message arrives.
//
// A room deletes everything it stored once nobody has been connected for
// ROOM_IDLE_SECONDS (default 3 days), or SOLVED_ROOM_SECONDS (default 3 days)
// once its puzzle is solved. A room nobody ever joined goes
// UNJOINED_ROOM_SECONDS (default 1 day) after it was made.

import { DurableObject } from 'cloudflare:workers';
import { RTC_ID_RE } from '../core/call.mjs';
import { CALL_RE, Room } from '../core/room.mjs';
import { publicPuzzle } from '../core/format.mjs';
import { voiceConfigured } from './turn.mjs';

/**
 * @import { Puzzle } from '../core/format.mjs'
 * @import { Conn, SavedRoom } from '../core/room.mjs'
 * @import { VoiceEnv } from './turn.mjs'
 * What the room stores under 'state'.
 * @typedef {SavedRoom & { lastActive: number }} Stored
 * A connection, with what the object keeps for itself.
 * @typedef {Conn & { roomId: string, lastSeen: number, windowStart: number, count: number, flooded: boolean, gone: boolean }} HostConn
 */

const FLOOD_PER_SECOND = 60;
const SILENT_CLOSE_MS = 60_000; // clients ping every 20s; drop dead phones after a minute
const SWEEP_MS = 30_000;
const MAX_SOCKETS = 16; // MAX_PLAYERS people, one socket each, plus slack
const SAVE_MS = 2_000;
const DEFAULT_IDLE_SECONDS = 3 * 24 * 60 * 60;
const DEFAULT_SOLVED_SECONDS = 3 * 24 * 60 * 60;
const DEFAULT_UNJOINED_SECONDS = 24 * 60 * 60;
// After an alarm fails. Cloudflare retries a throwing alarm only six times,
// after which nothing would ever delete the room, so it never throws.
const ALARM_RETRY_MS = 10 * 60_000;
/** @type {(keyof HostConn)[]} */
const CONN_FIELDS = ['identity', 'session', 'name', 'color', 'cursor', 'lastSeq', 'lastSeen', 'peer', 'voice', 'ready', 'roomId'];

// Opens a socket and closes it at once with a reason. A plain HTTP error
// reaches the browser's WebSocket only as a failed connection, which it would
// keep retrying.
/**
 * @param {number} code
 * @param {string} reason
 */
function refuse(code, reason) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

/** @extends {DurableObject<VoiceEnv>} */
export class RoomObject extends DurableObject {
  /**
   * @param {DurableObjectState} ctx
   * @param {VoiceEnv} env
   */
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {Room | null} */
    this.room = null;
    /** @type {Map<WebSocket, HostConn>} */
    this.conns = new Map(); // WebSocket -> conn
    /** @type {number | null} */
    this.saveTimer = null;
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      /** @type {Puzzle | undefined} */
      const puzzle = await ctx.storage.get('puzzle');
      if (!puzzle) return;
      /** @type {Stored | null} */
      const saved = (await ctx.storage.get('state')) ?? null;
      this.start(puzzle, saved);
      // One from before rooms had a call has just been given it, to keep.
      if (saved && this.room && !saved.call) await ctx.storage.put('state', { ...saved, call: this.room.call });
    });
  }

  /**
   * @param {Puzzle} puzzle
   * @param {Stored | null} saved
   * @param {string | null} [call]
   */
  start(puzzle, saved, call = null) {
    this.room = new Room(puzzle, { saved, call, onChange: () => this.save(), destroy: () => this.destroy() });
    const live = this.liveSockets();
    if (live.length) {
      // Woke from hibernation with players still connected.
      this.room.resumeClock(saved);
      for (const ws of live) {
        const conn = this.connFor(ws);
        if (conn) this.room.reattach(conn);
      }
    }
  }

  // Changes are written at most once per SAVE_MS, so a burst of messages is one
  // write rather than hundreds. A pending timer keeps the object from
  // hibernating, so the write still happens. A crash or deploy inside that
  // window loses it, and the pages, whose sockets that closes, send their edits
  // since the last one again (client/edits.mjs). Anything else in it is lost: a
  // check, a reveal, chat, a pause.
  save() {
    this.saveTimer ??= setTimeout(() => this.flush(), SAVE_MS);
  }

  // One key, so one row written. Nothing sent after a put leaves until it's on
  // disk (the runtime's output gate), so no page hears of a save that failed.
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.room) return;
    this.ctx.storage.put('state', { ...this.room.serialize(), lastActive: Date.now() });
    this.room.stored();
  }

  // How long the room is kept after its last player leaves, or after it was
  // made if nobody joined.
  /** @param {Stored | null | undefined} state */
  keepMs(state) {
    /** @type {(name: 'UNJOINED_ROOM_SECONDS' | 'SOLVED_ROOM_SECONDS' | 'ROOM_IDLE_SECONDS', fallback: number) => number} */
    const seconds = (name, fallback) => (Number(this.env[name]) || fallback) * 1000;
    // Everyone who joins gets a color, so no colors means nobody ever joined.
    if (!Object.keys(state?.colors ?? {}).length) return seconds('UNJOINED_ROOM_SECONDS', DEFAULT_UNJOINED_SECONDS);
    if (state?.solved) return seconds('SOLVED_ROOM_SECONDS', DEFAULT_SOLVED_SECONDS);
    return seconds('ROOM_IDLE_SECONDS', DEFAULT_IDLE_SECONDS);
  }

  // ---------- RPC from the Worker ----------

  // The Worker validated the puzzle and picked a fresh random id. The writes
  // go out together, with no await between them, so they land as one: a
  // stored room always has the alarm that will delete it.
  // call: the voice call it carries on, when it's opened from another room.
  /**
   * @param {Puzzle} puzzle
   * @param {string | null} [call]
   */
  async create(puzzle, call = null) {
    if (this.room) throw new Error('room already exists');
    this.start(puzzle, null, call);
    const writes = [
      this.ctx.storage.put('puzzle', puzzle),
      this.ctx.storage.setAlarm(Date.now() + this.keepMs(null)),
    ];
    this.flush();
    await Promise.all(writes);
  }

  publicPuzzle() {
    return this.room ? publicPuzzle(this.room.puzzle) : null;
  }

  // With the answers, for downloading as .ipuz.
  puzzle() {
    return this.room?.puzzle ?? null;
  }

  // From a call: whether this room is news to it (Room.news), and that one of
  // its people has opened another (Room.opened).
  /** @param {Parameters<Room['news']>} from */
  news(...from) {
    return this.room?.news(...from) ?? null;
  }

  /** @param {Parameters<Room['opened']>} what */
  opened(...what) {
    this.room?.opened(...what);
  }

  // Read-only, so checking on a room from the home page doesn't keep it alive.
  summary() {
    return this.room?.summary() ?? null;
  }

  // ---------- RPC from crossword-player-admin ----------
  // It calls these through a Durable Object binding. This Worker never does, so
  // nothing on the site can reach them.

  // Read-only, like summary(): that plus everyone who has been in the room,
  // and its times.
  async inspect() {
    if (!this.room) return null;
    const times = await this.times();
    return { ...this.room.summary(), people: this.room.people(), ...times };
  }

  // Read-only too: how the solve went, whether or not it's finished, with the
  // answers and without saying who (Room.played), and the room's times.
  async played() {
    if (!this.room) return null;
    const times = await this.times();
    return { ...this.room.played(), ...times };
  }

  // When the room was last active, and when it will delete itself: null while
  // anyone is connected.
  async times() {
    /** @type {Stored | undefined} */
    const state = await this.ctx.storage.get('state');
    const lastActive = state?.lastActive ?? null;
    return { lastActive, expiresAt: this.liveSockets().length ? null : (lastActive ?? 0) + this.keepMs(state) };
  }

  // Deletes the room now, as expiring does. Its players' pages say it was
  // deleted; one opening it afterwards finds no such room. A player can ask
  // for this too (Room.remove).
  async destroy() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.room = null;
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.close(4010, 'room deleted'); } catch { /* already closing */ }
    }
    this.conns.clear();
    // Deletes the alarm too (compatibility date 2026-02-24 and later).
    await this.ctx.storage.deleteAll();
  }

  // ---------- WebSockets ----------

  // The Worker has already checked origin and identity; it passes them in headers.
  /** @param {Request} request */
  async fetch(request) {
    if (!this.room) return refuse(4004, 'no such room');
    if (this.liveSockets().length >= MAX_SOCKETS) return new Response('room busy', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const conn = this.attach(server, {
      identity: `p:${request.headers.get('X-Player')}`,
      roomId: request.headers.get('X-Room'),
      session: request.headers.get('X-Session'), // null from a page loaded before sessions
      name: decodeURIComponent(/** @type {string} */ (request.headers.get('X-Name'))),
      color: null, cursor: null, lastSeq: 0, lastSeen: Date.now(), peer: null, voice: null,
    });
    const err = this.room.join(conn);
    if (err) {
      conn.send({ t: 'error', message: err });
      this.conns.delete(server);
      server.close(4003, 'room full');
    } else {
      conn.send({ t: 'welcome', name: conn.name, color: conn.color, voice: voiceConfigured(this.env) });
      this.remember(server, conn);
      await this.grantCapability(conn, this.room.voiceCall());
      await this.armSweep();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * @param {WebSocket} ws
   * @param {string | ArrayBuffer} data
   */
  webSocketMessage(ws, data) {
    const conn = this.connFor(ws);
    if (!conn || !this.room || conn.flooded || conn.gone) return;
    const now = Date.now();
    if (now - conn.windowStart > 1000) { conn.windowStart = now; conn.count = 0; }
    if (++conn.count > FLOOD_PER_SECOND) {
      // Close rather than drop: a dropped edit followed by an acked one would
      // tell the client the dropped edit landed. It reconnects and resends.
      conn.flooded = true;
      ws.close(4008, 'too many messages');
      return this.disconnect(ws);
    }
    if (typeof data !== 'string') return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    conn.lastSeen = now;
    if (msg?.t === 'callAuth') {
      this.remember(ws, conn);
      return this.grantCapability(conn, this.room.voiceCall());
    }
    if (msg?.t === 'voice' && msg.on === true) {
      this.remember(ws, conn);
      return this.authorizeVoice(ws, conn, msg);
    }
    const done = this.room.handle(conn, msg);
    if (this.room) this.remember(ws, conn); // no room: the message deleted it
    return done; // a promise while deleting it, so the object waits for it
  }

  // Give one of this room's players a short-lived capability for its call.
  // The grant is stored by that call's Durable Object and bound there to this
  // room and identity; the browser receives only its opaque handle.
  /** @param {HostConn} conn @param {string} call */
  async grantCapability(conn, call) {
    if (!CALL_RE.test(call) || conn.gone || !this.room?.conns.has(conn)) return;
    try {
      const grant = await this.env.CALLS.get(this.env.CALLS.idFromName(call)).issueCapability(conn.roomId, conn.identity);
      if (!grant || conn.gone) return;
      conn.send({
        t: 'callAuth', call, room: conn.roomId, capability: grant.capability,
        expiresIn: Math.max(0, grant.expiresAt - Date.now()),
      });
    } catch (e) {
      console.error('room: authorizing voice:', e);
    }
  }

  /** @param {string} call */
  async grantRoom(call) {
    await Promise.all([...(this.room?.conns ?? [])].map((conn) => this.grantCapability(/** @type {HostConn} */ (conn), call)));
  }

  // A page cannot move a room to an attacker-chosen call merely by claiming
  // to be in it. The call itself confirms this identity and server-issued peer
  // before the room accepts the voice state or grants anyone else access.
  /** @param {WebSocket} ws @param {HostConn} conn @param {any} msg */
  async authorizeVoice(ws, conn, msg) {
    if (!this.room || !CALL_RE.test(msg.call ?? '') || !RTC_ID_RE.test(msg.peer ?? '')) return;
    const here = [...this.room.conns].some((c) => c.voice);
    if (here && msg.call !== this.room.voiceCall()) {
      this.room.handle(conn, msg);
      this.remember(ws, conn);
      return;
    }
    try {
      const call = this.env.CALLS.get(this.env.CALLS.idFromName(msg.call));
      if (!(await call.hasAuthorizedCaller(conn.identity, msg.peer))) return;
      await this.grantRoom(msg.call);
      this.room.handle(conn, msg);
      if (this.room) this.remember(ws, conn);
    } catch (e) {
      console.error('room: checking voice:', e);
    }
  }

  // Closes our end too, or the browser's socket waits in CLOSING.
  /** @param {WebSocket} ws */
  webSocketClose(ws) {
    try { ws.close(1000); } catch { /* already closed */ }
    return this.closed(ws);
  }

  /** @param {WebSocket} ws */
  webSocketError(ws) {
    return this.closed(ws);
  }

  // Once the last player has gone, the alarm works out when the room expires
  // straight away rather than at the next sweep.
  /** @param {WebSocket} ws */
  async closed(ws) {
    this.disconnect(ws);
    // No room: it was deleted, and an alarm would store something again.
    if (this.room && !this.liveSockets().length) await this.ctx.storage.setAlarm(Date.now());
  }

  async alarm() {
    try {
      await this.sweep();
    } catch (e) {
      console.error('room alarm:', e);
      await this.ctx.storage.setAlarm(Date.now() + ALARM_RETRY_MS);
    }
  }

  // While anyone is connected: every SWEEP_MS, close sockets that have gone
  // quiet (no messages, no pings). Otherwise: delete the room once it has been
  // left long enough.
  async sweep() {
    const now = Date.now();
    for (const ws of this.liveSockets()) {
      const conn = this.connFor(ws);
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(conn?.lastSeen ?? 0, pinged) > SILENT_CLOSE_MS) {
        try { ws.close(4000, 'no keep-alive'); } catch { /* already closing */ }
        this.disconnect(ws);
      }
    }
    if (this.liveSockets().length) return this.ctx.storage.setAlarm(now + SWEEP_MS);
    /** @type {Stored | undefined} */
    const state = await this.ctx.storage.get('state');
    const expires = (state?.lastActive ?? 0) + this.keepMs(state);
    if (now < expires) return this.ctx.storage.setAlarm(expires);
    this.room = null;
    // Deletes the alarm too (compatibility date 2026-02-24 and later).
    await this.ctx.storage.deleteAll();
  }

  async armSweep() {
    const at = await this.ctx.storage.getAlarm();
    if (at === null || at > Date.now() + SWEEP_MS) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  // ---------- connections ----------

  liveSockets() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN && !this.conns.get(ws)?.gone);
  }

  /**
   * @param {WebSocket} ws
   * @param {any} fields  CONN_FIELDS, new or from the socket's attachment
   */
  attach(ws, fields) {
    /** @type {HostConn} */
    const conn = {
      ...fields,
      windowStart: 0, count: 0, flooded: false, gone: false,
      send(msg) { try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } },
      // The Room has already let go of it; webSocketClose has nothing to do.
      close() {
        conn.gone = true;
        try { ws.close(4009, 'open in another tab'); } catch { /* already closing */ }
      },
    };
    this.conns.set(ws, conn);
    return conn;
  }

  /** @param {WebSocket} ws */
  connFor(ws) {
    if (this.conns.has(ws)) return this.conns.get(ws);
    const saved = ws.deserializeAttachment();
    return saved ? this.attach(ws, saved) : null;
  }

  // Attachments survive hibernation; keep the player's state there.
  /**
   * @param {WebSocket} ws
   * @param {HostConn} conn
   */
  remember(ws, conn) {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const k of CONN_FIELDS) out[k] = conn[k];
    ws.serializeAttachment(out);
  }

  /** @param {WebSocket} ws */
  disconnect(ws) {
    const conn = this.connFor(ws);
    if (!conn || conn.gone) return;
    conn.gone = true;
    this.room?.leave(conn);
    if (!this.liveSockets().length) this.flush();
  }
}

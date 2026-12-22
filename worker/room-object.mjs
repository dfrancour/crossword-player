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
import { Room } from '../core/room.mjs';
import { publicPuzzle } from '../core/format.mjs';

/**
 * @import { Puzzle } from '../core/format.mjs'
 * @import { Conn, SavedRoom, TurnServers } from '../core/room.mjs'
 * The voice secrets (README), which wrangler.jsonc doesn't list.
 * @typedef {Env & { TURN_KEY_ID?: string, TURN_KEY_API_TOKEN?: string, VOICE_DEV_DIRECT?: string }} RoomEnv
 * What the room stores under 'state'.
 * @typedef {SavedRoom & { lastActive: number }} Stored
 * A connection, with what the object keeps for itself.
 * @typedef {Conn & { lastSeen: number, windowStart: number, count: number, flooded: boolean, gone: boolean }} HostConn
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
const CONN_FIELDS = ['identity', 'session', 'name', 'color', 'cursor', 'lastSeq', 'lastSeen', 'peer', 'voice', 'ready'];
// Voice relay credentials last this long, and a room hands out the same ones
// while more than half of that is left.
const TURN_TTL_SECONDS = 4 * 60 * 60;
const TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';
const TURN_RETRY_MS = 30_000; // after the API fails, voice stays unavailable this long before asking again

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

/** @extends {DurableObject<RoomEnv>} */
export class RoomObject extends DurableObject {
  /**
   * @param {DurableObjectState} ctx
   * @param {RoomEnv} env
   */
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {Room | null} */
    this.room = null;
    /** @type {Map<WebSocket, HostConn>} */
    this.conns = new Map(); // WebSocket -> conn
    /** @type {number | null} */
    this.saveTimer = null;
    /** @type {TurnServers | null} */
    this.turnServers = null;  // { iceServers, expiresAt } shared by the room's players
    /** @type {Promise<TurnServers | null> | null} */
    this.turnFetch = null;
    this.turnFailedAt = -Infinity;
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      /** @type {Puzzle | undefined} */
      const puzzle = await ctx.storage.get('puzzle');
      if (puzzle) this.start(puzzle, (await ctx.storage.get('state')) ?? null);
    });
  }

  /**
   * @param {Puzzle} puzzle
   * @param {Stored | null} saved
   */
  start(puzzle, saved) {
    this.room = new Room(puzzle, { saved, onChange: () => this.save(), turn: () => this.turn(), destroy: () => this.destroy() });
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
  // hibernating, so the write still happens; only a crash or deploy inside
  // that window loses the last edits.
  save() {
    this.saveTimer ??= setTimeout(() => this.flush(), SAVE_MS);
  }

  // One key, so one row written.
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.room) this.ctx.storage.put('state', { ...this.room.serialize(), lastActive: Date.now() });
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

  // Whether voice is set up here at all: the TURN secrets, or local development.
  // The page shows no voice controls otherwise.
  voiceConfigured() {
    return this.env.VOICE_DEV_DIRECT === '1' || !!(this.env.TURN_KEY_ID && this.env.TURN_KEY_API_TOKEN);
  }

  // Cloudflare TURN credentials for voice (docs/voice-chat.md). Without the
  // secrets voice is unavailable, except that VOICE_DEV_DIRECT=1 (local
  // development only) lets browsers connect without a relay.
  /** @returns {Promise<TurnServers | null>} */
  async turn() {
    if (this.env.VOICE_DEV_DIRECT === '1') return { iceServers: [], expiresAt: null, policy: 'all' };
    if (!this.voiceConfigured()) return null;
    const left = (this.turnServers?.expiresAt ?? 0) - Date.now();
    if (left > TURN_TTL_SECONDS * 1000 / 2) return this.turnServers;
    // The API is down or the key revoked: don't ask it again for every player.
    if (Date.now() - this.turnFailedAt < TURN_RETRY_MS) return null;
    // voiceConfigured() has checked that both secrets are there.
    this.turnFetch ??= generateIceServers(/** @type {string} */ (this.env.TURN_KEY_ID), /** @type {string} */ (this.env.TURN_KEY_API_TOKEN))
      .then((servers) => { this.turnServers = servers; return servers; })
      .catch((e) => { console.error('TURN credentials:', e); this.turnFailedAt = Date.now(); return null; })
      .finally(() => { this.turnFetch = null; });
    return this.turnFetch;
  }

  // ---------- RPC from the Worker ----------

  // The Worker validated the puzzle and picked a fresh random id. The writes
  // go out together, with no await between them, so they land as one: a
  // stored room always has the alarm that will delete it.
  /** @param {Puzzle} puzzle */
  async create(puzzle) {
    if (this.room) throw new Error('room already exists');
    this.start(puzzle, null);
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
      conn.send({ t: 'welcome', name: conn.name, color: conn.color, voice: this.voiceConfigured() });
      this.remember(server, conn);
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
    const done = this.room.handle(conn, msg);
    if (this.room) this.remember(ws, conn); // no room: the message deleted it
    return done; // a promise while asking for TURN credentials, so the object waits for it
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

// Only TURN URLs: relay-only connections don't use STUN, and browsers block port 53.
/**
 * @param {string} keyId
 * @param {string} token
 * @returns {Promise<TurnServers>}
 */
async function generateIceServers(keyId, token) {
  const expiresAt = Date.now() + TURN_TTL_SECONDS * 1000;
  const res = await fetch(`${TURN_API}/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`TURN API ${res.status}`);
  const body = await res.json();
  const iceServers = [];
  for (const s of [body.iceServers ?? []].flat()) {
    const urls = [s.urls ?? []].flat().filter((u) => /^turns?:/.test(u) && !/:53(\?|$)/.test(u));
    if (urls.length && s.username && s.credential) iceServers.push({ urls, username: s.username, credential: s.credential });
  }
  if (!iceServers.length) throw new Error('TURN API returned no relay servers');
  return { iceServers, expiresAt };
}

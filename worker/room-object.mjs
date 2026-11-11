// One Durable Object per room: owns the room's puzzle and solve, and the
// players' WebSockets. Uses hibernatable WebSockets, so the object can be
// evicted from memory while players sit idle; it rebuilds the Room from
// storage and the sockets' attachments when the next message arrives.
//
// A room deletes everything it stored once nobody has been connected for
// ROOM_IDLE_SECONDS (default 7 days), or UNJOINED_ROOM_SECONDS (default 1 day)
// if nobody ever joined it.

import { DurableObject } from 'cloudflare:workers';
import { Room } from '../core/room.mjs';
import { publicPuzzle } from '../core/format.mjs';

const FLOOD_PER_SECOND = 60;
const SILENT_CLOSE_MS = 60_000; // clients ping every 20s; drop dead phones after a minute
const SWEEP_MS = 30_000;
const MAX_SOCKETS = 16; // MAX_PLAYERS people, one socket each, plus slack
const SAVE_MS = 2_000;
const DEFAULT_IDLE_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_UNJOINED_SECONDS = 24 * 60 * 60;
const CONN_FIELDS = ['identity', 'name', 'color', 'cursor', 'autocheck', 'lastSeq', 'lastSeen', 'peer', 'voice'];
// Voice relay credentials last this long, and a room hands out the same ones
// while more than half of that is left.
const TURN_TTL_SECONDS = 4 * 60 * 60;
const TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';
const TURN_RETRY_MS = 30_000; // after the API fails, voice stays unavailable this long before asking again

// Opens a socket and closes it at once with a reason. A plain HTTP error
// reaches the browser's WebSocket only as a failed connection, which it would
// keep retrying.
function refuse(code, reason) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

export class RoomObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.conns = new Map(); // WebSocket -> conn
    this.saveTimer = null;
    this.turnServers = null;  // { iceServers, expiresAt } shared by the room's players
    this.turnFetch = null;
    this.turnFailedAt = -Infinity;
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const puzzle = await ctx.storage.get('puzzle');
      if (puzzle) this.start(puzzle, (await ctx.storage.get('state')) ?? null);
    });
  }

  start(puzzle, saved) {
    this.room = new Room(puzzle, { saved, onChange: () => this.save(), turn: () => this.turn() });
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

  idleMs() {
    return (Number(this.env.ROOM_IDLE_SECONDS) || DEFAULT_IDLE_SECONDS) * 1000;
  }

  unjoinedMs() {
    return (Number(this.env.UNJOINED_ROOM_SECONDS) || DEFAULT_UNJOINED_SECONDS) * 1000;
  }

  // Whether voice is set up here at all: the TURN secrets, or local development.
  // The page shows no voice controls otherwise.
  voiceConfigured() {
    return this.env.VOICE_DEV_DIRECT === '1' || !!(this.env.TURN_KEY_ID && this.env.TURN_KEY_API_TOKEN);
  }

  // Cloudflare TURN credentials for voice (docs/voice-chat.md). Without the
  // secrets voice is unavailable, except that VOICE_DEV_DIRECT=1 (local
  // development only) lets browsers connect without a relay.
  async turn() {
    if (this.env.VOICE_DEV_DIRECT === '1') return { iceServers: [], expiresAt: null, policy: 'all' };
    if (!this.voiceConfigured()) return null;
    const left = (this.turnServers?.expiresAt ?? 0) - Date.now();
    if (left > TURN_TTL_SECONDS * 1000 / 2) return this.turnServers;
    // The API is down or the key revoked: don't ask it again for every player.
    if (Date.now() - this.turnFailedAt < TURN_RETRY_MS) return null;
    this.turnFetch ??= generateIceServers(this.env.TURN_KEY_ID, this.env.TURN_KEY_API_TOKEN)
      .then((servers) => { this.turnServers = servers; return servers; })
      .catch((e) => { console.error('TURN credentials:', e); this.turnFailedAt = Date.now(); return null; })
      .finally(() => { this.turnFetch = null; });
    return this.turnFetch;
  }

  // ---------- RPC from the Worker ----------

  // The Worker validated the puzzle and picked a fresh random id.
  async create(puzzle) {
    if (this.room) throw new Error('room already exists');
    await this.ctx.storage.put('puzzle', puzzle);
    this.start(puzzle, null);
    this.flush();
    await this.ctx.storage.setAlarm(Date.now() + this.unjoinedMs());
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

  // ---------- WebSockets ----------

  // The Worker has already checked origin and identity; it passes them in headers.
  async fetch(request) {
    if (!this.room) return refuse(4004, 'no such room');
    if (this.liveSockets().length >= MAX_SOCKETS) return new Response('room busy', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const conn = this.attach(server, {
      identity: `p:${request.headers.get('X-Player')}`,
      name: decodeURIComponent(request.headers.get('X-Name')),
      color: null, cursor: null, autocheck: false, lastSeq: 0, lastSeen: Date.now(), peer: null, voice: null,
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
    this.remember(ws, conn);
    return done; // a promise while asking for TURN credentials, so the object waits for it
  }

  webSocketClose(ws) {
    this.disconnect(ws);
  }

  webSocketError(ws) {
    this.disconnect(ws);
  }

  // While anyone is connected: every SWEEP_MS, close sockets that have gone
  // quiet (no messages, no pings). Otherwise: delete the room once it has been
  // idle long enough.
  async alarm() {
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
    const state = await this.ctx.storage.get('state');
    // Rooms saved before lastActive moved into the state kept it as its own key.
    const lastActive = state?.lastActive ?? (await this.ctx.storage.get('lastActive'));
    // Everyone who joins gets a color, so no colors means nobody ever joined.
    const joined = Object.keys(state?.colors ?? {}).length > 0;
    const expires = (lastActive ?? 0) + (joined ? this.idleMs() : this.unjoinedMs());
    if (now < expires) return this.ctx.storage.setAlarm(expires);
    this.room = null;
    await this.ctx.storage.deleteAlarm();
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

  attach(ws, fields) {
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

  connFor(ws) {
    if (this.conns.has(ws)) return this.conns.get(ws);
    const saved = ws.deserializeAttachment();
    return saved ? this.attach(ws, saved) : null;
  }

  // Attachments survive hibernation; keep the player's state there.
  remember(ws, conn) {
    const out = {};
    for (const k of CONN_FIELDS) out[k] = conn[k];
    ws.serializeAttachment(out);
  }

  disconnect(ws) {
    const conn = this.connFor(ws);
    if (!conn || conn.gone) return;
    conn.gone = true;
    this.room?.leave(conn);
    if (!this.liveSockets().length) this.flush();
  }
}

// Only TURN URLs: relay-only connections don't use STUN, and browsers block port 53.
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

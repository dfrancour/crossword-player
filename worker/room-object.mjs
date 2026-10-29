// One Durable Object per room: owns the room's puzzle and solve, and the
// players' WebSockets. Uses hibernatable WebSockets, so the object can be
// evicted from memory while players sit idle; it rebuilds the Room from
// storage and the sockets' attachments when the next message arrives.
//
// A room deletes everything it stored once nobody has been connected for
// ROOM_IDLE_SECONDS (default 7 days).

import { DurableObject } from 'cloudflare:workers';
import { Room } from '../core/room.mjs';
import { publicPuzzle } from '../core/format.mjs';

const FLOOD_PER_SECOND = 60;
const SILENT_CLOSE_MS = 60_000; // clients ping every 20s; drop dead phones after a minute
const SWEEP_MS = 30_000;
const MAX_SOCKETS = 16; // MAX_PLAYERS people, a few tabs each
const DEFAULT_IDLE_SECONDS = 7 * 24 * 60 * 60;
const CONN_FIELDS = ['identity', 'name', 'color', 'cursor', 'autocheck', 'lastSeq', 'lastSeen'];

export class RoomObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.conns = new Map(); // WebSocket -> conn
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const puzzle = await ctx.storage.get('puzzle');
      if (puzzle) this.start(puzzle, (await ctx.storage.get('state')) ?? null);
    });
  }

  start(puzzle, saved) {
    this.room = new Room(puzzle, { saved, onChange: () => this.save() });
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

  // Every change is written; the runtime coalesces writes and holds outgoing
  // messages until they're stored. One key, so one row written per change.
  save() {
    this.ctx.storage.put('state', { ...this.room.serialize(), lastActive: Date.now() });
  }

  idleMs() {
    return (Number(this.env.ROOM_IDLE_SECONDS) || DEFAULT_IDLE_SECONDS) * 1000;
  }

  // ---------- RPC from the Worker ----------

  // The Worker validated the puzzle and picked a fresh random id.
  async create(puzzle) {
    if (this.room) throw new Error('room already exists');
    await this.ctx.storage.put('puzzle', puzzle);
    this.start(puzzle, null);
    this.save();
    await this.ctx.storage.setAlarm(Date.now() + this.idleMs());
  }

  publicPuzzle() {
    return this.room ? publicPuzzle(this.room.puzzle) : null;
  }

  // Read-only, so checking on a room from the home page doesn't keep it alive.
  summary() {
    return this.room?.summary() ?? null;
  }

  // ---------- WebSockets ----------

  // The Worker has already checked origin and identity; it passes them in headers.
  async fetch(request) {
    if (!this.room) return new Response('no such room', { status: 404 });
    if (this.liveSockets().length >= MAX_SOCKETS) return new Response('room busy', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const conn = this.attach(server, {
      identity: `p:${request.headers.get('X-Player')}`,
      name: decodeURIComponent(request.headers.get('X-Name')),
      color: null, cursor: null, autocheck: false, lastSeq: 0, lastSeen: Date.now(),
    });
    const err = this.room.join(conn);
    if (err) {
      conn.send({ t: 'error', message: err });
      this.conns.delete(server);
      server.close(4003, 'room full');
    } else {
      conn.send({ t: 'welcome', name: conn.name, color: conn.color });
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
    this.room.handle(conn, msg);
    this.remember(ws, conn);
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
    // Rooms saved before lastActive moved into the state kept it as its own key.
    const lastActive = (await this.ctx.storage.get('state'))?.lastActive ?? (await this.ctx.storage.get('lastActive'));
    const expires = (lastActive ?? 0) + this.idleMs();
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
  }
}

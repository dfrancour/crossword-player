// One Durable Object per voice call: passes connection setup between the
// browsers in it (core/call.mjs). Its WebSockets hibernate, as a room's do
// (worker/room-object.mjs), and who's in the call is kept with them. It stores
// only short-lived room/player capabilities besides the alarm that closes
// sockets gone quiet.

import { DurableObject } from 'cloudflare:workers';
import { Call } from '../core/call.mjs';
import { CALL_CAPABILITY_RE, CALL_CAPABILITY_TTL_MS, matchesCallCapability, newCallCapability } from './call-capability.mjs';
import { TURN_TTL_SECONDS, generateIceServers, voiceConfigured } from './turn.mjs';

/**
 * @import { Caller, TurnServers } from '../core/call.mjs'
 * @import { CallRoom } from '../core/protocol.mjs'
 * @import { VoiceEnv } from './turn.mjs'
 * A connection, with what the object keeps for itself.
 * @typedef {Caller & { call: string, authRoom: string, asked?: string, lastSeen: number, windowStart: number, count: number, gone: boolean }} HostCaller
 * call: this one's id. asked: the last room they came to, once it has been
 * asked whether it's news.
 */

const PER_SECOND = 60;
const SILENT_CLOSE_MS = 60_000; // pages ping every 20s
const SWEEP_MS = 30_000;
const TURN_RETRY_MS = 30_000;   // after the API fails, voice stays unavailable this long before asking again
const LEFT = 4001;              // the code a page closes with when its player pressed Leave voice
const ROOM_RE = /^[A-Za-z0-9_-]{22}$/;
const IDENTITY_RE = /^p:[A-Za-z0-9_-]{8,64}$/;
const capabilityKey = (/** @type {string} */ identity) => `cap:${identity}`;

/** @extends {DurableObject<VoiceEnv>} */
export class CallObject extends DurableObject {
  /**
   * @param {DurableObjectState} ctx
   * @param {VoiceEnv} env
   */
  constructor(ctx, env) {
    super(ctx, env);
    this.call = new Call({ turn: () => this.turn() });
    /** @type {Map<WebSocket, HostCaller>} */
    this.conns = new Map();
    /** @type {TurnServers | null} */
    this.turnServers = null; // shared by everyone in the call
    /** @type {Promise<TurnServers | null> | null} */
    this.turnFetch = null;
    this.turnFailedAt = -Infinity;
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    for (const ws of ctx.getWebSockets()) {
      const saved = ws.deserializeAttachment(); // null once it's gone
      if (saved) this.call.reattach(this.attach(ws, saved));
    }
  }

  // The same credentials for everyone while more than half their time is left.
  // Without the secrets voice is unavailable, except that VOICE_DEV_DIRECT=1
  // (local development only) lets browsers connect without a relay.
  /** @returns {Promise<TurnServers | null>} */
  async turn() {
    const { env } = this;
    if (env.VOICE_DEV_DIRECT === '1') return { iceServers: [], expiresAt: null, policy: 'all' };
    if (!voiceConfigured(env)) return null;
    const left = (this.turnServers?.expiresAt ?? 0) - Date.now();
    if (left > TURN_TTL_SECONDS * 1000 / 2) return this.turnServers;
    // The API is down or the key revoked: don't ask it again for every player.
    if (Date.now() - this.turnFailedAt < TURN_RETRY_MS) return null;
    // voiceConfigured() has checked that both secrets are there.
    this.turnFetch ??= generateIceServers(/** @type {string} */ (env.TURN_KEY_ID), /** @type {string} */ (env.TURN_KEY_API_TOKEN))
      .then((servers) => { this.turnServers = servers; return servers; })
      .catch((e) => { console.error('TURN credentials:', e); this.turnFailedAt = Date.now(); return null; })
      .finally(() => { this.turnFetch = null; });
    return this.turnFetch;
  }

  // ---------- authorization RPC from rooms and the Worker ----------

  // A room calls this only for one of its players and its current call. Keeping
  // the grant in this call's object binds it to the call without putting that
  // authority in a caller-controlled identifier.
  /** @param {string} room @param {string} identity */
  async issueCapability(room, identity) {
    if (!ROOM_RE.test(room) || !IDENTITY_RE.test(identity)) return null;
    const capability = newCallCapability();
    const expiresAt = Date.now() + CALL_CAPABILITY_TTL_MS;
    await this.ctx.storage.put(capabilityKey(identity), { capability, room, expiresAt });
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > expiresAt) await this.ctx.storage.setAlarm(expiresAt);
    return { capability, expiresAt };
  }

  // Used before /call and before a new room is allowed to inherit this call.
  /** @param {string} capability @param {string} room @param {string} identity */
  async acceptsCapability(capability, room, identity) {
    if (!CALL_CAPABILITY_RE.test(capability) || !ROOM_RE.test(room) || !IDENTITY_RE.test(identity)) return false;
    /** @type {{ capability?: string, room?: string, expiresAt?: number } | undefined} */
    const grant = await this.ctx.storage.get(capabilityKey(identity));
    return matchesCallCapability(grant, capability, room);
  }

  // A room accepts a client's claim that it is in this call only when the
  // corresponding authorized call connection actually exists.
  /** @param {string} identity @param {string} peer */
  hasAuthorizedCaller(identity, peer) {
    const now = Date.now();
    return [...this.call.conns].some((conn) => conn.authorized && conn.authorizedUntil > now
      && conn.identity === identity && conn.peer === peer);
  }

  // The Worker has already checked origin and identity; it passes them in headers.
  /** @param {Request} request */
  async fetch(request) {
    const identity = `p:${request.headers.get('X-Player')}`;
    const authRoom = request.headers.get('X-Call-Room') ?? '';
    const capability = request.headers.get('X-Call-Capability') ?? '';
    if (!(await this.acceptsCapability(capability, authRoom, identity))) return new Response('forbidden', { status: 403 });
    const renewed = await this.issueCapability(authRoom, identity);
    if (!renewed) return new Response('forbidden', { status: 403 });
    const peer = await peerId(this.ctx.id.toString(), identity);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const conn = this.attach(server, {
      identity, peer, voice: null, lastSeen: Date.now(),
      call: request.headers.get('X-Call'),
      authRoom,
      authorized: true,
      authorizedUntil: renewed.expiresAt,
      name: decodeURIComponent(/** @type {string} */ (request.headers.get('X-Name'))),
    });
    const err = this.call.join(conn);
    if (err) {
      this.forget(server, conn);
      server.close(4003, 'call full');
      return new Response(null, { status: 101, webSocket: client });
    }
    this.remember(server, conn);
    conn.send({
      t: 'auth', call: conn.call, room: authRoom, capability: renewed.capability,
      expiresIn: Math.max(0, renewed.expiresAt - Date.now()),
    });
    const sweepAt = Date.now() + SWEEP_MS;
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > sweepAt) await this.ctx.storage.setAlarm(sweepAt);
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * @param {WebSocket} ws
   * @param {string | ArrayBuffer} data
   */
  webSocketMessage(ws, data) {
    const conn = this.conns.get(ws);
    if (!conn || conn.gone || typeof data !== 'string') return;
    const now = Date.now();
    if (now - conn.windowStart > 1000) { conn.windowStart = now; conn.count = 0; }
    if (++conn.count > PER_SECOND) {
      ws.close(4008, 'too many messages');
      return this.gone(ws);
    }
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    conn.lastSeen = now;
    if (msg?.t === 'auth') return this.renewCapability(ws, conn);
    const from = conn.room?.id;
    const done = this.call.handle(conn, msg);
    const { room } = conn, came = conn.voice && room && room.id !== conn.asked;
    if (came) conn.asked = room.id;
    this.remember(ws, conn);
    if (came) return this.cameTo(conn, room, from);
    return done; // a promise while asking for TURN credentials, so the object waits for it
  }

  /** @param {WebSocket} ws @param {HostCaller} conn */
  async renewCapability(ws, conn) {
    const renewed = await this.issueCapability(conn.authRoom, conn.identity);
    if (!renewed || conn.gone) return;
    conn.authorizedUntil = renewed.expiresAt;
    this.remember(ws, conn);
    conn.send({
      t: 'auth', call: conn.call, room: conn.authRoom, capability: renewed.capability,
      expiresIn: Math.max(0, renewed.expiresAt - Date.now()),
    });
  }

  // Someone in voice has come to a room. If they've opened it, or are the first
  // to come to it, the rooms the others are in say so in their chats, for them
  // to follow, and the call to whoever is out of one. With no others, it's the
  // room they've come from.
  // Going to a room someone has been in already is nobody's business: it may be
  // other people's. The page says where it is, but whether that's a new room,
  // and its title, come from the room.
  /**
   * @param {HostCaller} conn
   * @param {CallRoom} room
   * @param {string | undefined} from
   */
  async cameTo(conn, room, from) {
    const { ROOMS } = this.env;
    // Where they are now: of two people opening one each at once, only the
    // first then hears of the other's.
    /** @type {Map<string, string>} */
    const rooms = new Map();
    for (const c of this.call.conns) if (c !== conn && c.voice && c.room) rooms.set(c.room.id, c.identity);
    rooms.delete(room.id);
    if (!rooms.size && from && from !== room.id) rooms.set(from, conn.identity);
    try {
      const title = await ROOMS.get(ROOMS.idFromName(room.id)).news(conn.call, conn.identity);
      if (title === null) return;
      this.call.opened(conn, { ...room, title });
      const by = { identity: conn.identity, name: conn.name }, to = { id: room.id, title };
      await Promise.all([...rooms].map(([id, member]) => ROOMS.get(ROOMS.idFromName(id)).opened(member, by, to)));
    } catch (e) {
      console.error('call: telling of a new room:', e);
    }
  }

  /**
   * @param {WebSocket} ws
   * @param {number} code
   */
  webSocketClose(ws, code) {
    // Its own end too, or the browser's socket waits in CLOSING.
    try { ws.close(1000); } catch { /* already closed */ }
    this.gone(ws, code === LEFT);
  }

  /** @param {WebSocket} ws */
  webSocketError(ws) {
    this.gone(ws);
  }

  // While anyone is connected: every SWEEP_MS, close sockets that have gone
  // quiet (no messages, no pings).
  async alarm() {
    const now = Date.now();
    for (const [ws, conn] of this.conns) {
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(conn.lastSeen, pinged) <= SILENT_CLOSE_MS) continue;
      try { ws.close(4000, 'no keep-alive'); } catch { /* already closing */ }
      this.gone(ws);
    }
    if (this.conns.size) return this.ctx.storage.setAlarm(now + SWEEP_MS);
    const grants = await this.ctx.storage.list({ prefix: 'cap:' });
    let next = Infinity;
    for (const [key, value] of grants) {
      const expiresAt = Number(/** @type {any} */ (value)?.expiresAt) || 0;
      if (expiresAt <= now) await this.ctx.storage.delete(key);
      else next = Math.min(next, expiresAt);
    }
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAll();
  }

  /**
   * @param {WebSocket} ws
   * @param {any} fields  new, or from the socket's attachment
   */
  attach(ws, fields) {
    /** @type {HostCaller} */
    const conn = {
      ...fields,
      windowStart: 0, count: 0, gone: false,
      send(msg) { try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } },
      // The Call has already let go of it.
      close: () => {
        this.forget(ws, conn);
        try { ws.close(4009, 'open in another tab'); } catch { /* already closing */ }
      },
    };
    this.conns.set(ws, conn);
    return conn;
  }

  // Attachments survive hibernation; keep who it is there.
  /**
   * @param {WebSocket} ws
   * @param {HostCaller} conn
   */
  remember(ws, { identity, name, peer, voice, room, call, authRoom, authorized, authorizedUntil, asked, tookOver, lastSeen }) {
    ws.serializeAttachment({ identity, name, peer, voice, room, call, authRoom, authorized, authorizedUntil, asked, tookOver, lastSeen });
  }

  /**
   * @param {WebSocket} ws
   * @param {HostCaller} conn
   */
  forget(ws, conn) {
    conn.gone = true;
    this.conns.delete(ws);
    ws.serializeAttachment(null);
  }

  // left: on purpose, so the others are told.
  /** @param {WebSocket} ws */
  gone(ws, left = false) {
    const conn = this.conns.get(ws);
    if (!conn || conn.gone) return;
    this.forget(ws, conn);
    if (left && conn.voice) {
      this.call.announce(conn, false);
      conn.voice = null;
    }
    this.call.leave(conn);
  }
}

// The same for a player whenever they're in this call, with nothing stored,
// and nothing to anyone else about who they are.
/**
 * @param {string} call
 * @param {string} identity
 */
async function peerId(call, identity) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${call} ${identity}`));
  return btoa(String.fromCharCode(...new Uint8Array(hash, 0, 9))).replace(/\+/g, '-').replace(/\//g, '_');
}

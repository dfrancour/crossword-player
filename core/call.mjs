// A voice call: who's in it, and their browsers' connection setup, passed
// between them. The audio itself goes from browser to browser
// (docs/voice-chat.md). A call goes on while the people in it move from puzzle
// to puzzle. Each room names the call its Join voice joins (core/room.mjs), and
// each person here says which room they're in, so the others can go there.
//
// The host (a Durable Object, worker/call-object.mjs) supplies the
// connections, the clock and the relay servers. A page has a connection for as
// long as it's joining or in the call, and nothing is stored: a call nobody is
// in is nothing.

import { COLORS, MAX_PLAYERS, cleanName } from './players.mjs';

/**
 * @import { CallClientMessage, CallRoom, CallServerMessage, IceServer, Relayed } from './protocol.mjs'
 *
 * A page's connection, from the host.
 * @typedef {object} Caller
 * @property {string} identity  never leaves the host, as in a room
 * @property {string} name
 * @property {string} peer   where setup for them goes, the same whenever this
 *   player is in this call, so a connection between two browsers outlasts a
 *   dropped socket
 * @property {{ muted: boolean } | null} voice  null until they're in: a page
 *   connects first, to ask for the relay servers
 * @property {CallRoom | null} [room]  the room they're in, or were last
 * @property {boolean} [tookOver]  they were in voice in another tab, which this one ended
 * @property {number} [lastVoiceAt]
 * @property {number} [lastTurnAt]
 * @property {boolean} authorized  the host validated a room-issued call
 *   capability for this player before accepting the socket
 * @property {number} authorizedUntil  expiry on the host's clock
 * @property {(msg: CallServerMessage) => void} send
 * @property {() => void} close
 *
 * Voice relay servers, from the host: expiresAt is ms on its clock.
 * @typedef {{ iceServers: IceServer[], expiresAt: number | null, policy?: 'all' | 'relay' }} TurnServers
 */

const VOICE_GAP_MS = 500; // joining or leaving, per connection: each one reshapes everyone's mesh
const TURN_GAP_MS = 1000;
// Someone whose socket went while they were in and comes back within this long
// rejoins without an announcement.
const VOICE_RESUME_MS = 60_000;
const RTC_MAX = 16 * 1024;
const RTC_ICE_MAX = 20;
export const RTC_ID_RE = /^[A-Za-z0-9_-]{1,16}$/;
const ROOM_RE = /^[A-Za-z0-9_-]{22}$/;
const TITLE_MAX = 100;
const VOICE_UNAVAILABLE = 'Voice isn’t available right now.';

const { isInteger } = Number;

export class Call {
  // turn: resolves to the relay servers, or null if voice isn't available
  /** @param {{ now?: () => number, turn?: () => Promise<TurnServers | null> }} [host] */
  constructor({ now = () => Date.now(), turn = async () => null } = {}) {
    this.now = now;
    this.turn = turn;
    /** @type {Set<Caller>} */
    this.conns = new Set();
    /** @type {Map<string, number>} */
    this.goneAt = new Map(); // identity -> when their socket went while they were in
  }

  // Returns an error string if there's no space. A player is in a call once:
  // joining from another tab closes the old one's connection.
  /** @param {Caller} conn */
  join(conn) {
    const others = new Set([...this.conns].map((c) => c.identity).filter((id) => id !== conn.identity));
    if (others.size >= MAX_PLAYERS) return 'This call is full.';
    for (const old of [...this.conns]) {
      if (old.identity !== conn.identity) continue;
      if (old.voice || old.tookOver) conn.tookOver = true;
      this.leave(old);
      old.close();
    }
    this.conns.add(conn);
    this.changed();
    return null;
  }

  // Re-adds a connection that stayed open while the host slept.
  /** @param {Caller} conn */
  reattach(conn) {
    this.conns.add(conn);
  }

  /** @param {Caller} conn */
  leave(conn) {
    if (!this.conns.delete(conn)) return;
    if (conn.voice) this.goneAt.set(conn.identity, this.now());
    this.changed();
  }

  /**
   * @param {Caller} conn
   * @param {CallClientMessage} msg  checked field by field, since anyone can
   *   send anything
   */
  handle(conn, msg) {
    switch (msg?.t) {
      case 'voice': return this.setVoice(conn, msg);
      case 'rtc': return this.relay(conn, msg);
      case 'turn': return this.giveTurn(conn);
      case 'name': return this.rename(conn, msg.name);
      case 'at': return this.setRoom(conn, msg.room);
      default:
    }
  }

  // A refused join or leave answers with a snapshot, which shows the sender
  // its real state, so its client can try again.
  /**
   * @param {Caller} conn
   * @param {{ on: boolean, muted?: boolean, resume?: boolean }} msg
   */
  setVoice(conn, msg) {
    if (typeof msg.on !== 'boolean') return;
    if (msg.on !== !!conn.voice) {
      const now = this.now();
      if (now - (conn.lastVoiceAt ?? -Infinity) < VOICE_GAP_MS) return conn.send(this.snapshotFor(conn));
      conn.lastVoiceAt = now;
      // A socket coming back after a drop rejoins quietly; it never left for
      // the others' ears. Only one the call saw go, so nobody joins unannounced.
      // So does another tab that has taken over.
      const goneAt = this.goneAt.get(conn.identity) ?? -Infinity;
      this.goneAt.delete(conn.identity);
      const back = conn.tookOver || (msg.resume === true && now - goneAt < VOICE_RESUME_MS);
      conn.tookOver = false;
      if (!(msg.on && back)) this.announce(conn, msg.on);
    }
    conn.voice = msg.on ? { muted: !!msg.muted } : null;
    this.changed();
  }

  /**
   * @param {Caller} conn
   * @param {boolean} on
   */
  announce(conn, on) {
    for (const c of this.conns) if (c !== conn && c.voice) c.send({ t: 'event', kind: 'voice', name: conn.name, on });
  }

  /**
   * @param {Caller} conn
   * @param {unknown} raw
   */
  rename(conn, raw) {
    const name = cleanName(raw);
    if (!name || name === conn.name) return;
    conn.name = name;
    this.changed();
  }

  /**
   * @param {Caller} conn
   * @param {Partial<CallRoom> | null | undefined} room
   */
  setRoom(conn, room) {
    const { id = '', title, color = '' } = room ?? {};
    if (!ROOM_RE.test(id) || typeof title !== 'string' || !COLORS.includes(color)) return;
    conn.room = { id, title: title.slice(0, TITLE_MAX), color };
    this.changed();
  }

  // They've opened that room for another puzzle.
  /**
   * @param {Caller} conn
   * @param {CallRoom} room
   */
  opened(conn, room) {
    for (const c of this.conns) if (c !== conn && c.voice) c.send({ t: 'opened', name: conn.name, peer: conn.peer, room });
  }

  // Offers, answers and candidates, only between two people in the call. The
  // call sets who it's from and copies only the fields it knows.
  /**
   * @param {Caller} conn
   * @param {Extract<CallClientMessage, { t: 'rtc' }>} msg
   */
  relay(conn, msg) {
    if (!conn.voice || typeof msg.to !== 'string') return;
    if (!RTC_ID_RE.test(msg.cid ?? '') || (msg.rcid != null && !RTC_ID_RE.test(msg.rcid))) return;
    let target = null;
    for (const c of this.conns) if (c.peer === msg.to && c !== conn) target = c;
    if (!target?.voice) return;
    /** @type {Relayed} */
    const out = { t: 'rtc', from: conn.peer, cid: msg.cid, rcid: msg.rcid ?? null };
    if (msg.sdp !== undefined) {
      const { type, sdp } = msg.sdp ?? {};
      if ((type !== 'offer' && type !== 'answer') || typeof sdp !== 'string') return;
      out.sdp = { type, sdp };
    }
    if (msg.ice !== undefined) {
      if (!Array.isArray(msg.ice) || msg.ice.length > RTC_ICE_MAX) return;
      out.ice = [];
      for (const c of msg.ice) {
        if (typeof c?.candidate !== 'string' || c.candidate.length > 512) return;
        const mid = c.sdpMid ?? null, line = c.sdpMLineIndex ?? null, frag = c.usernameFragment ?? null;
        if (mid !== null && (typeof mid !== 'string' || mid.length > 32)) return;
        if (line !== null && !(isInteger(line) && line >= 0 && line < 64)) return;
        if (frag !== null && (typeof frag !== 'string' || frag.length > 256)) return;
        out.ice.push({ candidate: c.candidate, sdpMid: mid, sdpMLineIndex: line, usernameFragment: frag });
      }
    }
    if (JSON.stringify(out).length > RTC_MAX) return;
    target.send(out);
  }

  // Relay credentials, from the host. The host admits only a player holding a
  // current capability from a room in this call; keep that check at the sink
  // too, so another host or an old hibernated socket can't expose credentials.
  /** @param {Caller} conn */
  async giveTurn(conn) {
    const now = this.now();
    if (!conn.authorized || !(conn.authorizedUntil > now)) return conn.send({ t: 'turn', error: VOICE_UNAVAILABLE });
    if (now - (conn.lastTurnAt ?? -Infinity) < TURN_GAP_MS) return conn.send({ t: 'turn', error: VOICE_UNAVAILABLE });
    conn.lastTurnAt = now;
    let servers = null;
    try {
      servers = await this.turn();
    } catch {
      // The host logs it; the player only needs to know voice is out.
    }
    if (!servers) return conn.send({ t: 'turn', error: VOICE_UNAVAILABLE });
    // How long they last rather than when they end, so a browser whose clock
    // is off still renews them in time.
    const { iceServers, expiresAt, policy } = servers;
    const expiresIn = expiresAt == null ? null : Math.max(0, expiresAt - this.now());
    conn.send({ t: 'turn', iceServers, expiresIn, policy: policy === 'all' ? 'all' : 'relay' });
  }

  /**
   * @param {Caller} conn
   * @returns {Extract<CallServerMessage, { t: 'call' }>}
   */
  snapshotFor(conn) {
    // Someone who has only connected isn't there yet for the others, nor they
    // for them: nobody looks in unseen.
    const players = [...this.conns].filter((c) => c === conn || (conn.voice && c.voice))
      .map((c) => ({ name: c.name, you: c === conn, peer: c.peer, voice: c.voice && { muted: c.voice.muted }, room: c.room ?? null }));
    return { t: 'call', players };
  }

  changed() {
    for (const c of this.conns) c.send(this.snapshotFor(c));
  }
}

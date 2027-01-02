// One shared solve of one puzzle. The server holds the solution; clients send
// intents (type, check, reveal, ...) and receive full-state snapshots, or,
// when only a player's cursor moved, just that cursor.
//
// A new room waits in a lobby while players gather; the clock starts and the
// grid opens when one of them starts it, after a few seconds in which anyone
// can stop it. That takes everyone there having said they're ready, which
// starts nothing by itself: they may be waiting for someone still to come.
//
// The host (a Durable Object in worker/room-object.mjs) supplies the
// connections, persistence, clock and deferral, so the rules have no runtime
// dependencies and are tested directly.

import { ANSWER_RE } from './format.mjs';
import { PRE_REVEALED, REVEALED, TYPED, isDir, isLocked, progressGrid, wordIndex } from './grid.mjs';
import { acrosticBadges } from './acrostic-badges.mjs';
import { badges } from './badges.mjs';
import { CHAT_MAX, COLORS, MAX_PLAYERS, NAME_MAX, RESEND_MOST, cleanChat, cleanName, fullPings, takePing } from './players.mjs';
import { wordsOf } from './quotation.mjs';
import { difficultyOf, groupScore } from './score.mjs';

/**
 * @import { Dir, Puzzle, Square } from './format.mjs'
 * @import { Origin } from './grid.mjs'
 * @import { Badge } from './badges.mjs'
 * @import { Pings } from './players.mjs'
 * @import { Announced, ChatMessage, ClientMessage, Cursor, Letter, Poked, Scope, ServerMessage, Snapshot, SnapshotCell, Solved, SolvedPlayer } from './protocol.mjs'
 */

/**
 * A square, as the constructor below describes it.
 * @typedef {object} Cell
 * @property {string} v
 * @property {Origin} o
 * @property {number | null} by
 * @property {'right' | 'wrong' | null} chk
 * @property {number | null} [s]
 * @property {number} [t]
 * @property {boolean} [h]
 *
 * A player's connection, from the host. The room sets color, peer and voice
 * when it joins, and the last* times as it goes.
 * @typedef {object} Conn
 * @property {string} identity
 * @property {string | null} [session]  the page load it's from (see resent)
 * @property {string} name
 * @property {string} color  until it joins, the host may have null here
 * @property {Cursor | null} [cursor]
 * @property {number} lastSeq
 * @property {string} peer   the same
 * @property {{ muted: boolean, peer: string, call: string } | null} [voice]  the
 *   call they're in, as their page says, and where they are in it (core/call.mjs)
 * @property {boolean} [ready]  in the lobby, said they're ready to start
 * @property {number} [lastChatAt]
 * @property {number} [lastPokeAt]
 * @property {Pings} [pings]
 * @property {(msg: ServerMessage) => void} send
 * @property {() => void} close
 *
 * A solve as the room keeps it: each player with their identity.
 * @typedef {Omit<Solved, 'players'> & { players?: RoomPlayer[] }} RoomSolved
 * @typedef {Omit<SolvedPlayer, 'you'> & { id: string }} RoomPlayer
 *
 * One change to the board, in the history the constructor below describes. t
 * is ms into the solve, on its clock, and by a place in ids. set is one
 * square's new letter, '' when emptied, and dir which way its player was going,
 * so which clue it was for, or in an acrostic whether it was for one (null if
 * their page didn't say); check and reveal are what was asked for.
 * @typedef {(
 *   | [kind: 'set', t: number, by: number, x: number, y: number, v: string, dir: Cursor['dir'] | null]
 *   | [kind: 'check' | 'reveal', t: number, by: number, asked: Scope]
 * )} Change
 *
 * One square's new letter, from the history: a set, or a square a reveal filled,
 * which is by nobody and no way.
 * @typedef {{ t: number, x: number, y: number, v: string, by: number | null, dir: Dir | null }} Step
 *
 * A check or reveal as asked for: the scope, and the cursor it's around.
 * @typedef {Cursor & { scope: Scope['scope'] }} ScopeAsked
 *
 * What serialize() returns, for the host to store. restore() takes one
 * saved by any version, which may lack fields or have them in an older form.
 * @typedef {ReturnType<Room['serialize']>} SavedRoom
 */

// Far more changes than a solve takes (a large, messy one is about 2,000). The
// history is saved with the grid, so without a limit someone typing without end
// could make a room too big to save.
export const HISTORY_MAX = 10_000;
const CHAT_KEEP = 200;
const CHAT_GAP_MS = 500; // at most two chat messages a second per connection
const POKE_GAP_MS = 200; // presses while waiting, per connection; client/game.js sends at most one each 250 ms
const PING_SLACK = 0.5; // of a ping: takePing in players.mjs
const COUNTDOWN_MS = 3000; // from someone pressing Start to the grid opening
// A player who was ready and drops out of the lobby is still ready if they're
// back within this long.
const READY_RESUME_MS = 60_000;
// With nobody in voice here for this long, whoever comes next starts afresh:
// the room's call may be that of rooms other people have by now.
const CALL_KEEP_MS = 3 * 60 * 60_000;
// A call's id, like a room's, is all it takes to get into it.
export const CALL_RE = /^[A-Za-z0-9_-]{22}$/;
const PEER_RE = /^[A-Za-z0-9_-]{1,16}$/;
// How many page loads the room remembers the last edit of: eight for each of
// eight players. They're saved with the grid, so there has to be a limit.
const SESSIONS_KEEP = 64;
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;

export class Room {
  // saved:    a previous serialize() result, or null for a fresh room
  // onChange: called whenever state worth saving changes
  // now:      clock in ms (default Date.now)
  // defer:    runs a callback soon, after the current burst of messages
  // after:    runs a callback in so many ms, and returns what calls it off
  // call:     the call a fresh room starts with; one of its own without it
  // destroy:  deletes the room for everyone: what the host stored, and its
  //           connections
  /**
   * @param {Puzzle} puzzle
   * @param {object} [host]
   * @param {any} [host.saved]
   * @param {() => void} [host.onChange]
   * @param {() => number} [host.now]
   * @param {(fn: () => void) => void} [host.defer]
   * @param {(fn: () => void, ms: number) => () => void} [host.after]
   * @param {string | null} [host.call]
   * @param {() => Promise<void>} [host.destroy]
   */
  constructor(puzzle, { saved = null, onChange = () => {}, now = () => Date.now(), defer = defaultDefer, after = defaultAfter, call = null, destroy = async () => {} } = {}) {
    this.puzzle = puzzle;
    this.destroy = destroy;
    this.onChange = onChange;
    this.now = now;
    this.defer = defer;
    this.after = after;
    /** @type {Set<Conn>} */
    this.conns = new Set();
    // What the next send carries (sendDue): a snapshot for everyone, a
    // snapshot for each player with an edit to acknowledge, and the cursors
    // that moved, for the rest.
    this.fullDue = false;
    /** @type {Set<Conn>} */
    this.ackDue = new Set();
    /** @type {Set<Conn>} */
    this.cursorsDue = new Set();
    this.sendQueued = false;
    /** @type {Map<string, number>} */
    this.colorOf = new Map(); // identity -> color index: the room's players, each their own
    // identity -> peer id, what the players' pages know each other by. Not the
    // player id, which opens a socket as that player and so stays private.
    /** @type {Map<string, string>} */
    this.peerOf = new Map();
    // identity -> last name seen, so a solve can credit players who have left
    // and the board can show who has been here.
    /** @type {Map<string, string>} */
    this.nameOf = new Map();
    // Everyone who has been in, in the order they came. Squares name players
    // by their place here: a number is shorter to store than an identity.
    /** @type {string[]} */
    this.ids = [];
    const { w, h } = puzzle;

    this.words = wordsOf(puzzle);
    this.wordAt = wordIndex(w, h, this.words); // wordAt.across[y][x] -> word index

    // A square: its letter (v), where the letter came from (o), who typed it
    // (by), what a check said of it (chk), and, once someone types it right,
    // who that was (s) and when, in seconds into the solve (t). That first
    // right letter is the square's credit for good: clearing it and typing it
    // again doesn't move it. A reveal of a square nobody had typed right
    // stamps only t. h marks one a check showed wrong before anyone typed it
    // right. by and s are places in ids.
    // Typed without the nulls for blocks: the room reaches a square only
    // through isCell or allCells, which skip them.
    this.cells = /** @type {Cell[][]} */ (grid(w, h, /** @type {Cell | null} */ (null)));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (puzzle.solution[y][x] !== null) this.cells[y][x] = { v: '', o: TYPED, by: null, chk: null };
    }
    for (const [x, y] of puzzle.preRevealed) {
      const c = this.cells[y]?.[x];
      if (c) Object.assign(c, { v: puzzle.solution[y][x], o: PRE_REVEALED });
    }

    this.elapsedMs = 0;
    /** @type {number | null} */
    this.runningSince = null;
    // While nobody's here to play, when that began. And the time there was nobody
    // that no page has said it was played in all the same (caughtUp).
    /** @type {number | null} */
    this.emptySince = null;
    this.emptyMs = 0;
    this.started = false;
    // The lobby's last seconds: when it starts, and what calls it off.
    /** @type {{ at: number, cancel: () => void } | null} */
    this.countdown = null;
    /** @type {Map<string, { at: number, ready: boolean }>} */
    this.leftLobby = new Map(); // identity -> when their socket went, and whether they were ready
    this.paused = false;
    /** @type {string | null} */
    this.pausedBy = null; // the identity of whoever paused, while paused
    /** @type {RoomSolved | null} */
    this.solved = null;
    // The voice call (core/call.mjs) that Join voice joins here while nobody
    // here is in one: see voiceCall.
    this.call = call ?? randomId(16);
    this.voiceAt = now(); // when someone was last in voice here, or it was opened
    // Whether it was opened by someone in a call that hasn't heard of it: see news.
    this.unannounced = call !== null;
    // Or, opened by nobody in a call (an upload by a program, say), whether it's
    // still only its first player's, who hasn't left since coming in: it's then
    // theirs as if they had opened it, and goes with the call they're in.
    this.unclaimed = call === null;
    /** @type {ChatMessage[]} */
    this.chat = [];
    this.wasFullAndWrong = false;
    // How the solve went, beyond the squares: wrong letters typed, checks
    // asked for, and the squares that were wrong when the grid last went
    // full but wrong.
    /** @type {{ wrong: number, checks: number, stuck: Square[] }} */
    this.tally = { wrong: 0, checks: 0, stuck: [] };
    // Every change to the board, oldest first: played over the given squares,
    // it makes the board as it is. What it leaves out follows from the puzzle:
    // which letters were wrong, what a check found, what a reveal filled.
    // It's the whole solve or null, never part of one: null in a room that was
    // under way before rooms kept it, or that went past HISTORY_MAX. It gives
    // answers away (a reveal, a letter left alone after a check), so players
    // get its letters only once it's solved, for the replay (tellHistory).
    /** @type {Change[] | null} */
    this.history = [];
    // session -> seq of the last edit taken from that page load, the one typed
    // from last at the end (see resent). A player can have more than one: a
    // tab they left for another may come back and send its edits again.
    /** @type {Map<string, number>} */
    this.lastEdit = new Map();
    // The same as of the last save (see stored).
    /** @type {Map<string, number>} */
    this.savedEdit = new Map();
    // The squares changed since the room was made, or rebuilt from a save, as "x,y".
    /** @type {Set<string>} */
    this.touched = new Set();
    if (saved) this.restore(saved);
  }

  // ---------- persistence ----------

  /** @param {any} s a SavedRoom, from any version */
  restore(s) {
    if (Array.isArray(s.ids)) this.ids = s.ids.filter((/** @type {unknown} */ id) => typeof id === 'string');
    const upTo = Math.floor((Number(s.elapsedMs) || 0) / 1000);
    if (s.cells?.length === this.puzzle.h) {
      for (let y = 0; y < this.puzzle.h; y++) for (let x = 0; x < this.puzzle.w; x++) {
        const src = s.cells[y]?.[x];
        const c = this.cells[y][x];
        if (!src || !c) continue;
        Object.assign(c, pick(src, ['v', 'o', 'by', 'chk', 's', 't', 'h']));
        // Saved before squares were credited, when by was an identity: the
        // right letters are their typists', solved by the time of the save.
        if (typeof c.by === 'string') {
          c.by = this.placeOf(c.by);
          if (c.o === TYPED && c.v === this.puzzle.solution[y][x] && c.s == null) Object.assign(c, { s: c.by, t: upTo });
        }
      }
    }
    this.elapsedMs = Number(s.elapsedMs) || 0;
    this.emptySince = Number(s.emptySince) || null;
    this.emptyMs = Number(s.emptyMs) || 0;
    this.started = !!s.started;
    this.paused = !!s.paused;
    this.pausedBy = (this.paused && s.pausedBy) || null;
    this.solved = s.solved ?? null;
    if (CALL_RE.test(s.call ?? '')) this.call = s.call;
    this.voiceAt = Number(s.voiceAt) || 0;
    this.unannounced = !!s.unannounced;
    this.unclaimed = !!s.unclaimed;
    this.chat = Array.isArray(s.chat) ? s.chat.slice(-CHAT_KEEP) : [];
    for (const [identity, idx] of Object.entries(s.colors ?? {})) {
      if (isInteger(idx) && idx >= 0 && idx < COLORS.length) this.colorOf.set(identity, idx);
    }
    for (const [identity, name] of Object.entries(s.names ?? {})) {
      if (typeof name === 'string') this.nameOf.set(identity, name);
    }
    for (const [key, e] of Object.entries(s.lastEdit ?? {})) {
      // Saved before it was by session: identity -> [session, seq].
      const [session, seq] = Array.isArray(e) ? e : [key, e];
      if (typeof session === 'string' && isInteger(seq)) this.lastEdit.set(session, seq);
    }
    this.stored();
    const stuck = Array.isArray(s.tally?.stuck) ? s.tally.stuck.filter((/** @type {any} */ q) => Array.isArray(q) && this.isCell(q[0], q[1])) : [];
    this.history = Array.isArray(s.history) ? s.history : this.started ? null : [];
    this.tally = { wrong: Number(s.tally?.wrong) || 0, checks: Number(s.tally?.checks) || 0, stuck };
    // Saved before it was kept: its players have been told already.
    const { full, correct } = this.filled();
    this.wasFullAndWrong = s.wasFullAndWrong ?? (full && !correct);
  }

  // For hosts that reload a room while its players stay connected (a Durable
  // Object waking from hibernation): keep the clock running from where it was
  // instead of restarting it at the reload.
  /** @param {any} s a SavedRoom, from any version */
  resumeClock(s) {
    if (!s?.clock?.runningSince || this.paused || this.solved) return;
    this.elapsedMs = Number(s.clock.elapsedMs) || 0;
    this.runningSince = s.clock.runningSince;
    this.emptySince = null;
  }

  serialize() {
    return {
      cells: this.cells,
      elapsedMs: this.elapsed(),
      started: this.started,
      paused: this.paused,
      pausedBy: this.pausedBy,
      solved: this.solved,
      call: this.call,
      voiceAt: this.voiceAt,
      unannounced: this.unannounced,
      unclaimed: this.unclaimed,
      chat: this.chat,
      colors: Object.fromEntries(this.colorOf),
      names: Object.fromEntries(this.nameOf),
      ids: this.ids,
      tally: this.tally,
      history: this.history,
      lastEdit: Object.fromEntries(this.lastEdit),
      clock: { elapsedMs: this.elapsedMs, runningSince: this.runningSince },
      // A room that's rebuilt with its clock running has been without its
      // players since this save, as far as it knows.
      emptySince: this.runningSince ? this.now() : this.emptySince,
      emptyMs: this.emptyMs,
      wasFullAndWrong: this.wasFullAndWrong,
    };
  }

  // The host has stored what serialize() returns now, so the edits in it are
  // safe: the next snapshots tell the pages, which then let go of them. There's
  // no message for it alone, as an edit sent again meanwhile does no harm.
  // edits: those it had, if it has gone on since.
  stored(edits = this.lastEdit) {
    this.savedEdit = new Map(edits);
  }

  // ---------- timer ----------

  elapsed(now = this.now()) {
    return this.elapsedMs + (this.runningSince ? now - this.runningSince : 0);
  }

  updateClock() {
    const shouldRun = this.conns.size > 0 && this.playing();
    const now = this.now();
    if (shouldRun && !this.runningSince) {
      this.runningSince = now;
      if (this.emptySince) this.emptyMs += Math.max(0, now - this.emptySince);
      this.emptySince = null;
    }
    if (!shouldRun && this.runningSince) {
      this.elapsedMs += now - this.runningSince;
      this.runningSince = null;
      if (this.playing()) this.emptySince = now;
    }
  }

  // The host was asleep that long, and its players with it: nobody was playing.
  /** @param {number} ms */
  slept(ms) {
    if (!this.runningSince) return;
    this.runningSince = Math.min(this.now(), this.runningSince + ms);
    this.changed(true);
  }

  // A player who was cut off and went on: what their page's clock reads. If
  // others were here the clock went on without them, and there's nothing to
  // make up. If nobody was, it stopped, and a solve would be timed without what
  // they did meanwhile. It's taken only as far as there was such time, and once.
  /** @param {number} ms */
  caughtUp(ms) {
    const by = Math.min(ms - this.elapsed(), this.emptyMs);
    if (!this.playing() || !isInteger(ms) || by <= 0) return;
    this.elapsedMs += by;
    this.emptyMs -= by;
  }

  // ---------- players ----------

  identities() {
    return new Set([...this.conns].map((c) => c.identity));
  }

  // Returns an error string if the player can't join. A player is in the room
  // once: joining from another tab closes the old tab's connection (conn.close
  // is the host's). ms: what the page's clock reads, if it was here before.
  /** @param {Conn} conn @param {number} [ms] */
  join(conn, ms = 0) {
    for (const old of this.conns) {
      if (old.identity !== conn.identity) continue;
      this.conns.delete(old);
      this.noteLeft(old);
      old.close();
    }
    const now = this.now();
    if (now - this.voiceAt > CALL_KEEP_MS && ![...this.conns].some((c) => c.voice)) {
      this.call = randomId(16);
      this.voiceAt = now;
    }
    let idx = this.colorOf.get(conn.identity);
    if (idx === undefined) {
      idx = this.freeColor();
      if (idx < 0) return `This puzzle already has ${MAX_PLAYERS} players.`;
      this.colorOf.set(conn.identity, idx);
    }
    conn.color = COLORS[idx];
    this.nameOf.set(conn.identity, conn.name);
    this.placeOf(conn.identity);
    if (this.ids.length > 1) this.unclaimed = false;
    conn.peer = this.peerOf.get(conn.identity) ?? randomId();
    this.peerOf.set(conn.identity, conn.peer);
    conn.voice = null; // a new connection isn't in voice until its page says so
    this.conns.add(conn);
    this.gather(conn);
    this.updateClock();
    this.caughtUp(ms);
    conn.send({ t: 'chatHistory', messages: this.chat });
    if (this.solved) this.tellHistory([conn]);
    this.changed(true); // the clock may have started
    return null;
  }

  // The color the next new player gets, if there's one to spare.
  nextColor() {
    const taken = new Set(this.colorOf.values());
    return COLORS.find((_, i) => !taken.has(i)) ?? null;
  }

  // A color nobody in the room has had. Failing that, the color of someone
  // who left without a mark on the room, who is forgotten to make the space:
  // a second device, or a look in. -1 once everyone has played.
  freeColor() {
    const taken = new Set(this.colorOf.values());
    const free = COLORS.findIndex((_, i) => !taken.has(i));
    if (free >= 0) return free;
    const here = this.identities();
    for (const [id, idx] of this.colorOf) {
      if (here.has(id) || this.leftAMark(id)) continue;
      for (const m of [this.colorOf, this.nameOf, this.peerOf, this.leftLobby]) m.delete(id);
      return idx;
    }
    return -1;
  }

  // Whether anything in the room is theirs: a letter or reveal on the board,
  // a square they solved, chat (in their color, which is theirs alone), or
  // the pause.
  /** @param {string} identity */
  leftAMark(identity) {
    const n = this.ids.indexOf(identity);
    const color = this.colorFor(identity);
    return this.pausedBy === identity
      || this.chat.some((m) => m.color === color)
      || (n >= 0 && this.allCells().some(([x, y]) => this.cells[y][x].by === n || this.cells[y][x].s === n));
  }

  // Re-adds a connection that stayed open while the host reloaded the room.
  // It already has its color and peer id and has seen the chat.
  /** @param {Conn} conn */
  reattach(conn) {
    const idx = COLORS.indexOf(conn.color);
    if (idx >= 0) this.colorOf.set(conn.identity, idx);
    this.nameOf.set(conn.identity, conn.name);
    this.placeOf(conn.identity);
    if (conn.peer) this.peerOf.set(conn.identity, conn.peer);
    this.conns.add(conn);
  }

  /** @param {Conn} conn */
  leave(conn) {
    if (this.conns.delete(conn)) {
      this.noteLeft(conn);
      this.unclaimed = false;
      if (!this.conns.size) this.callOff();
    }
    this.updateClock();
    this.changed(true);
  }

  // ---------- intents ----------

  /**
   * @param {Conn} conn
   * @param {ClientMessage} msg  what a page sends; the room checks every
   *   field all the same, since anyone can send anything
   */
  handle(conn, msg) {
    if (typeof msg?.t !== 'string') return;
    this.acknowledge(conn, msg.seq);
    switch (msg.t) {
      case 'cursor': return this.setCursor(conn, msg);
      case 'set':
        // An edit carries the cursor where typing moved it: one message a keystroke.
        if (msg.cursor && typeof msg.cursor === 'object') this.setCursor(conn, msg.cursor);
        if (this.resent(conn.session, msg.seq)) return;
        return this.setEntries(conn, msg.cells, msg.dir, msg);
      case 'resend':
        if (!Array.isArray(msg.edits) || msg.edits.length > RESEND_MOST) return;
        for (const edit of msg.edits) {
          if (!edit || typeof edit !== 'object') continue;
          this.acknowledge(conn, edit.seq);
          // Both are noted, whichever it was taken by.
          const before = Array.isArray(edit.from) && SESSION_RE.test(edit.from[0]) && this.resent(edit.from[0], edit.from[1]);
          if (!this.resent(conn.session, edit.seq) && !before) this.setEntries(conn, edit.cells, edit.dir, edit, true);
        }
        return;
      case 'check': return this.check(conn, msg);
      case 'reveal': return this.reveal(conn, msg);
      case 'ready': return this.setReady(conn);
      case 'start': return this.start(conn);
      case 'wait': return this.wait(conn);
      case 'pause': return this.setPaused(conn, true);
      case 'resume': return this.setPaused(conn, false);
      case 'chat': return this.say(conn, msg.text);
      case 'name': return this.rename(conn, msg.name);
      case 'voice': return this.setVoice(conn, msg);
      case 'poke': return this.poke(conn, msg);
      case 'point': return this.point(conn, msg);
      case 'delete': return this.remove(conn);
      default:
    }
  }

  // A raised seq is always acknowledged with a snapshot, even when the room
  // ignores the edit (lobby, paused, solved, nothing changed): the client
  // keeps an edit it hasn't seen acknowledged and draws it over every
  // snapshot.
  /** @param {Conn} conn @param {unknown} seq */
  acknowledge(conn, seq) {
    if (!isInteger(seq) || seq <= conn.lastSeq) return;
    conn.lastSeq = seq;
    this.ackDue.add(conn);
    this.queueSend();
  }

  // Whether an edit is one the room already took, sent again: a page sends
  // every edit it hasn't been told is saved again when its socket comes back.
  // Applied twice, it could put back a letter a partner has typed over since,
  // and count a wrong one again.
  // seq starts from 1 at each page load, so it's compared only within the
  // page's session (conn.session, from the socket's address; or for a letter an
  // earlier page load left unsent, that one's). A page from
  // before sessions has none, and its edits all go in, as they always did.
  // Saved with the grid, so a room rebuilt from storage knows just the edits
  // its grid has: one from after that save goes in when it's sent again.
  /**
   * @param {string | null | undefined} session
   * @param {number | undefined} seq
   */
  resent(session, seq) {
    if (!session || !isInteger(seq)) return false;
    if (seq <= (this.lastEdit.get(session) ?? 0)) return true;
    this.lastEdit.delete(session); // to go in at the end
    this.lastEdit.set(session, seq);
    if (this.lastEdit.size > SESSIONS_KEEP) this.lastEdit.delete([...this.lastEdit.keys()][0]);
    this.onChange();
    return false;
  }

  // A press on a square while there's nothing else to do: the others see it
  // ripple. In the lobby it's a letter of someone's name, and while paused a
  // square of the board; any other time it's nothing. The room only passes it
  // on: it changes no state, saves nothing and sends no snapshot. One too soon
  // after the last is dropped. A black square is as good as any other, as the
  // board is face down: refusing it would say which they are.
  /**
   * @param {Conn} conn
   * @param {Extract<ClientMessage, { t: 'poke' }>} msg
   */
  poke(conn, msg) {
    if (!this.conns.has(conn)) return;
    const { x, y, peer, i } = /** @type {{ x?: unknown, y?: unknown, peer?: unknown, i?: unknown }} */ (msg);
    /** @type {Poked} */
    let at;
    if (!this.started) {
      if (typeof peer !== 'string' || ![...this.conns].some((c) => c.peer === peer)) return;
      if (!isInteger(i) || i < 0 || i >= NAME_MAX) return;
      at = { peer, i };
    } else if (this.paused && !this.solved) {
      if (!isInteger(x) || !isInteger(y) || x < 0 || y < 0 || x >= this.puzzle.w || y >= this.puzzle.h) return;
      at = { x, y };
    } else return;
    const now = this.now();
    if (now - (conn.lastPokeAt ?? -Infinity) < POKE_GAP_MS) return;
    conn.lastPokeAt = now;
    for (const c of this.conns) if (c !== conn) c.send({ t: 'poke', color: conn.color, ...at });
  }

  // A ping: the others see a word lit. As with a press while waiting, the room only
  // passes it on. Never while the board is hidden.
  /**
   * @param {Conn} conn
   * @param {Extract<ClientMessage, { t: 'point' }>} msg
   */
  point(conn, msg) {
    const { x, y } = msg, dir = this.wayOf(msg.dir);
    if (!this.conns.has(conn) || !this.started || this.paused || !this.isCell(x, y) || !dir || this.wordAt[dir][y][x] < 0) return;
    conn.pings ??= fullPings();
    if (!takePing(conn.pings, this.now(), PING_SLACK)) return;
    for (const c of this.conns) c.send({ t: 'event', kind: 'point', x, y, dir, by: conn.name, you: c === conn, color: conn.color });
  }

  // Any player may delete the room, for everyone. Each hears who did it, then
  // the host deletes what it stored and closes the connections.
  /** @param {Conn} conn */
  remove(conn) {
    if (!this.conns.has(conn)) return;
    this.callOff();
    for (const c of this.conns) c.send({ t: 'deleted', by: conn.name, you: c === conn });
    return this.destroy();
  }

  // Also in the lobby, while paused and once solved: flags show on the solved
  // board too.
  /**
   * @param {Conn} conn
   * @param {Cursor} cursor
   */
  setCursor(conn, { x, y, dir }) {
    const way = this.wayOf(dir);
    if (!this.isCell(x, y) || !way) return;
    conn.cursor = { x, y, dir: way };
    this.cursorsDue.add(conn);
    this.queueSend();
  }

  // was: what each square held when it was typed in (a page on an older version
  // doesn't say). However long it took to get here, a moment or hours, whoever
  // typed it hadn't seen what others have put there since, so it only goes over
  // a letter of someone else's that it was typed over. Or, had, any that was
  // there before it, if the room had it and then lost it, to be rebuilt from an
  // earlier save: everyone saw it go in. late: sent again after the page was cut
  // off. A pause doesn't stop that: it was typed before the page heard of it.
  /**
   * @param {Conn} conn
   * @param {[x: number, y: number, v: string][]} entries
   * @param {Cursor['dir']} [dir]
   * @param {{ was?: unknown, had?: unknown }} [seen]
   */
  setEntries(conn, entries, dir, { was, had } = {}, late = false) {
    if (!this.started || this.solved || (this.paused && !late) || !Array.isArray(entries) || entries.length > 32) return;
    /** @type {Square | null} */
    let last = null;
    const who = this.placeOf(conn.identity), way = this.wayOf(dir);
    for (const [i, e] of entries.entries()) {
      if (!Array.isArray(e)) continue;
      const [x, y, raw] = e;
      if (!this.isCell(x, y) || typeof raw !== 'string') continue;
      const v = raw.toUpperCase();
      if (v !== '' && !ANSWER_RE.test(v)) continue;
      const c = this.cells[y][x];
      if (isLocked(c) || c.v === v) continue;
      const first = late && had === true && !this.touched.has(`${x},${y}`);
      if (Array.isArray(was) && !first && c.v && c.by !== who && c.v !== was[i]) continue;
      this.touched.add(`${x},${y}`);
      Object.assign(c, { v, o: TYPED, by: v ? who : null, chk: null });
      this.record(['set', this.elapsed(), who, x, y, v, way]);
      if (v && v !== this.puzzle.solution[y][x]) this.tally.wrong++;
      else if (v && c.s == null) Object.assign(c, { s: who, t: this.secondsIn() });
      last = [x, y];
    }
    if (last) this.afterGridChange(last);
  }

  /**
   * @param {Conn} conn
   * @param {ScopeAsked} msg
   */
  check(conn, msg) {
    if (!this.playing()) return;
    let any = false;
    for (const [x, y] of this.scopeCells(msg)) {
      const c = this.cells[y][x];
      if (!c.v || c.o !== TYPED) continue;
      c.chk = c.v === this.puzzle.solution[y][x] ? 'right' : 'wrong';
      if (c.chk === 'wrong' && c.s == null) c.h = true;
      any = true;
    }
    if (any) {
      this.tally.checks++;
      this.record(['check', this.elapsed(), this.placeOf(conn.identity), this.scopeOf(msg)]);
      this.announce(conn, { kind: 'check', ...this.scopeOf(msg) });
    }
    this.changed(true);
  }

  /**
   * @param {Conn} conn
   * @param {ScopeAsked} msg
   */
  reveal(conn, msg) {
    if (!this.playing()) return;
    /** @type {Square | null} */
    let last = null;
    for (const [x, y] of this.scopeCells(msg)) {
      const c = this.cells[y][x];
      const answer = this.puzzle.solution[y][x];
      if (c.v === answer) continue; // already right: stays typed
      Object.assign(c, { v: answer, o: REVEALED, by: this.placeOf(conn.identity), chk: null });
      if (c.s == null) c.t = this.secondsIn();
      this.touched.add(`${x},${y}`);
      last = [x, y];
    }
    if (last) {
      this.record(['reveal', this.elapsed(), this.placeOf(conn.identity), this.scopeOf(msg)]);
      this.announce(conn, { kind: 'reveal', ...this.scopeOf(msg) });
    }
    this.afterGridChange(last);
  }

  /** @param {Change} change */
  record(change) {
    if (!this.history) return;
    if (this.history.length < HISTORY_MAX) this.history.push(change);
    else this.history = null;
  }

  /** @param {Iterable<Conn>} to */
  tellHistory(to) {
    const letters = this.letters();
    if (letters) for (const c of to) c.send({ t: 'history', letters });
  }

  /** @returns {Letter[] | null} */
  letters() {
    return this.steps()?.map(({ t, x, y, v }) => [t, x, y, v]) ?? null;
  }

  // The history as the letters it put on the board, with each square a reveal
  // filled as one of its own.
  /** @returns {Step[] | null} */
  steps() {
    if (!this.history) return null;
    const { solution, preRevealed } = this.puzzle;
    const board = new Map(preRevealed.map(([x, y]) => [`${x},${y}`, solution[y][x]]));
    /** @type {Step[]} */
    const out = [];
    const put = (/** @type {Step} */ s) => { board.set(`${s.x},${s.y}`, s.v); out.push(s); };
    for (const change of this.history) {
      if (change[0] === 'set') {
        const [, t, by, x, y, v, dir] = change;
        put({ t, x, y, v, by, dir });
      } else if (change[0] === 'reveal') {
        const [, t, , asked] = change;
        for (const [x, y] of this.scopeCells(/** @type {ScopeAsked} */ (asked))) {
          const v = /** @type {string} */ (solution[y][x]);
          if (board.get(`${x},${y}`) !== v) put({ t, x, y, v, by: null, dir: null });
        }
      }
    }
    return out;
  }

  // ---------- the lobby ----------

  // Says so to the others, and no more. There's no taking it back.
  /** @param {Conn} conn */
  setReady(conn) {
    if (this.started || conn.ready || !this.conns.has(conn)) return;
    conn.ready = true;
    this.changed(false);
  }

  // Someone alone starts it at once. With others there, anyone can once
  // they're all ready, and they get the countdown's warning.
  /** @param {Conn} conn */
  start(conn) {
    if (this.started || this.countdown || !this.conns.has(conn)) return;
    if (this.conns.size === 1) return this.open(conn);
    if (![...this.conns].every((c) => c.ready)) return;
    this.countdown = { at: this.now() + COUNTDOWN_MS, cancel: this.after(() => this.open(conn), COUNTDOWN_MS) };
    this.changed(false);
  }

  // Stops the countdown, and leaves everyone as ready as they were.
  /** @param {Conn} conn */
  wait(conn) {
    if (!this.countdown || !this.conns.has(conn)) return;
    this.callOff();
    this.changed(false);
  }

  // Someone coming in: as ready as they were if they only dropped out. Anyone
  // not ready stops the countdown.
  /** @param {Conn} conn */
  gather(conn) {
    if (this.started) return;
    const left = this.leftLobby.get(conn.identity);
    this.leftLobby.delete(conn.identity);
    conn.ready = !!left?.ready && this.now() - left.at < READY_RESUME_MS;
    if (!conn.ready) this.callOff();
  }

  /** @param {Conn} conn */
  noteLeft(conn) {
    if (conn.voice) this.voiceAt = this.now();
    if (!this.started) this.leftLobby.set(conn.identity, { at: this.now(), ready: !!conn.ready });
  }

  callOff() {
    this.countdown?.cancel();
    this.countdown = null;
  }

  /** @param {Conn} by */
  open(by) {
    this.callOff();
    if (this.started) return;
    this.started = true;
    this.leftLobby.clear();
    this.updateClock();
    this.announce(by, { kind: 'start' });
    this.changed(true);
  }

  // Pausing stops the clock and hides the grid for everyone, so everyone hears
  // who did it, and the room remembers who paused for the pause screen.
  /**
   * @param {Conn} conn
   * @param {boolean} paused
   */
  setPaused(conn, paused) {
    if (!this.started || this.solved || this.paused === paused) return;
    this.paused = paused;
    this.pausedBy = paused ? conn.identity : null;
    this.updateClock();
    this.emptyMs = 0; // a page that's cut off counts on through a pause, which is no playing
    this.announce(conn, { kind: paused ? 'pause' : 'resume' });
    if (paused) return this.changed(true);
    // Letters sent late may have filled the grid meanwhile. If they're not all
    // right the board is up again before it's told, as it shows there.
    const { full, correct } = this.filled();
    if (full && !correct && !this.wasFullAndWrong) {
      this.changed(true);
      this.sendDue();
    }
    const last = this.history?.findLast((change) => change[0] === 'set');
    this.afterGridChange(last?.[0] === 'set' ? [last[3], last[4]] : null);
  }

  /**
   * @param {Conn} conn
   * @param {string} text
   */
  say(conn, text) {
    if (typeof text !== 'string') return;
    const now = this.now();
    if (now - (conn.lastChatAt ?? -Infinity) < CHAT_GAP_MS) {
      // Hand it back, so the sender can send it again rather than lose it.
      conn.send({ t: 'chatRejected', text: text.slice(0, CHAT_MAX) });
      return;
    }
    const clean = cleanChat(text);
    if (!clean) return;
    conn.lastChatAt = now;
    this.addChat({ at: now, name: conn.name, color: conn.color, text: clean });
  }

  // The title of a room someone in a call has just opened, or is the first to
  // come to, for the others in the call to hear of: once, and only of the first
  // to come in. A room opened from a call is news only to that one; any other
  // takes up its first player's, as if it had been opened from there.
  /**
   * @param {string} call
   * @param {string} identity
   */
  news(call, identity) {
    if (identity !== this.ids[0] || !(this.unclaimed || (this.unannounced && call === this.call))) return null;
    this.call = call;
    this.unannounced = this.unclaimed = false;
    this.onChange();
    return this.puzzle.title;
  }

  // Someone has opened another puzzle: a message says so, for people here to
  // follow. member is whoever in the same call is here, or was last, which may
  // be the one who opened it; it's nobody else's place to say it here.
  /**
   * @param {string} member
   * @param {{ identity: string, name: string }} by
   * @param {{ id: string, title: string }} to
   */
  opened(member, by, to) {
    if (!this.nameOf.has(member)) return;
    this.addChat({ at: this.now(), name: by.name, color: this.colorFor(by.identity), text: `opened ${to.title}`, to });
  }

  /** @param {ChatMessage} msg */
  addChat(msg) {
    this.chat.push(msg);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
    this.broadcast({ t: 'chat', message: msg });
    this.onChange();
  }

  // Chat already sent keeps the name it went out under.
  /**
   * @param {Conn} conn
   * @param {string} raw
   */
  rename(conn, raw) {
    if (typeof raw !== 'string') return;
    const name = cleanName(raw);
    if (!name || name === conn.name) return;
    const was = conn.name;
    conn.name = name;
    this.nameOf.set(conn.identity, name);
    for (const c of this.conns) if (c !== conn) c.send({ t: 'event', kind: 'rename', from: was, to: name });
    this.changed(false);
  }

  // ---------- voice ----------
  // A call (core/call.mjs) outlasts a room, so a group can go from puzzle to
  // puzzle in one. But everyone in voice in a room is in the same call: whoever
  // you see in voice here, you hear.

  // The room's call: the one people here are in, which they may have come with.
  // While nobody is, it's the room's own, the one it was opened with.
  voiceCall() {
    for (const c of this.conns) if (c.voice) return c.voice.call;
    return this.call;
  }

  // What a player's page says of them. Someone who comes in from another call
  // while people here are in theirs isn't in voice here: they get a snapshot,
  // which shows their page the call to move to (client/call.mjs).
  // say: they've just pressed Join or Leave, which those the call itself
  // doesn't tell hear from here.
  /**
   * @param {Conn} conn
   * @param {Extract<ClientMessage, { t: 'voice' }>} msg
   */
  setVoice(conn, msg) {
    if (!this.conns.has(conn) || typeof msg.on !== 'boolean') return;
    const was = conn.voice;
    if (msg.on) {
      const { call = '', peer = '', muted } = msg;
      if (!CALL_RE.test(call) || !PEER_RE.test(peer)) return;
      conn.voice = null;
      const here = [...this.conns].some((c) => c.voice);
      if (!here || call === this.voiceCall()) conn.voice = { muted: !!muted, peer, call };
      else if (!was) return conn.send(this.snapshotFor(conn));
    } else {
      conn.voice = null;
    }
    if (was || conn.voice) this.voiceAt = this.now();
    if (msg.say === true && !!was !== !!conn.voice) {
      for (const c of this.conns) if (c !== conn && !c.voice) c.send({ t: 'event', kind: 'voice', name: conn.name, on: !!conn.voice });
    }
    this.changed(false);
  }

  // ---------- grid helpers ----------

  playing() {
    return this.started && !this.paused && !this.solved;
  }

  /**
   * @param {any} x
   * @param {any} y
   * @returns {boolean}
   */
  isCell(x, y) {
    return isInteger(x) && isInteger(y) && !!this.cells[y]?.[x];
  }

  // A direction as a player sent it, or null for one this puzzle has no words
  // in: only an acrostic has an acrostic to go along.
  /**
   * @param {unknown} dir
   * @returns {Dir | null}
   */
  wayOf(dir) {
    return isDir(dir) && (dir !== 'acrostic' || this.puzzle.kind === 'acrostic') ? dir : null;
  }

  allCells() {
    /** @type {Square[]} */
    const out = [];
    for (let y = 0; y < this.puzzle.h; y++) for (let x = 0; x < this.puzzle.w; x++) {
      if (this.cells[y][x]) out.push([x, y]);
    }
    return out;
  }

  /**
   * @param {ScopeAsked} asked
   * @returns {Square[]}
   */
  scopeCells({ scope, x, y, dir }) {
    if (scope === 'puzzle') return this.allCells();
    if (!this.isCell(x, y)) return [];
    if (scope === 'square') return [[x, y]];
    if (scope === 'word') {
      const idx = this.wordAt[this.wayOf(dir) ?? 'across'][y][x];
      return idx >= 0 ? this.words[idx].cells : [[x, y]];
    }
    return [];
  }

  // What a check or reveal covered, for telling the others: the cell and
  // direction only where they matter. scopeCells has already vetted them.
  /**
   * @param {ScopeAsked} asked
   * @returns {Scope}
   */
  scopeOf({ scope, x, y, dir }) {
    if (scope === 'puzzle') return { scope };
    if (scope === 'square') return { scope, x, y };
    return { scope: 'word', x, y, dir: this.wayOf(dir) ?? 'across' };
  }

  // Whether every square has a letter, and every letter is right.
  filled() {
    let correct = true;
    for (const [x, y] of this.allCells()) {
      const v = this.cells[y][x].v;
      if (!v) return { full: false, correct: false };
      if (v !== this.puzzle.solution[y][x]) correct = false;
    }
    return { full: true, correct };
  }

  // last: the square changed last, where the solve ends if this ends it. Under
  // a pause it doesn't, as nobody's there to see it: it's looked at on Resume.
  /** @param {Square | null} last */
  afterGridChange(last = null) {
    if (this.paused) return this.changed(true);
    const { full, correct } = this.filled();
    if (full && correct) {
      this.updateClock();
      const seconds = Math.floor(this.elapsed() / 1000);
      this.solved = { at: this.now(), seconds, last, ...this.result(seconds, last) };
      this.elapsedMs = seconds * 1000;
      this.runningSince = null;
      this.tellHistory(this.conns);
    } else if (full && !this.wasFullAndWrong) {
      this.tally.stuck = this.allCells().filter(([x, y]) => this.cells[y][x].v !== this.puzzle.solution[y][x]);
      // Where the last letter went and who put it there, never where the
      // mistake is.
      const by = last && this.cells[last[1]][last[0]].by;
      this.broadcast({ t: 'event', kind: 'notQuite', last, color: by == null ? null : this.colorFor(this.ids[by]) });
    }
    this.wasFullAndWrong = full && !correct;
    this.changed(true);
  }

  // What a finished solve records:
  //   revealedSquares, revealed: the squares showing a revealed letter
  //   squares:  the squares players had to fill (given ones belong to nobody)
  //   players:  each player who solved squares, and how many, most first;
  //             with the squares a reveal filled, they add up to squares.
  //             And any badge they earned (core/badges.mjs, or an
  //             acrostic's core/acrostic-badges.mjs)
  //   score:    the group's score (core/score.mjs)
  //   wrong:    wrong letters typed
  //   checks:   checks that looked at a letter
  //   kind:     'acrostic' for one, else left out
  // The identities in players stay in the room: see solvedFor.
  /**
   * @param {number} seconds
   * @param {Square | null} last
   */
  result(seconds, last) {
    /** @type {Square[]} */
    const revealed = [];
    let squares = 0, unsolved = 0, checked = 0;
    for (const [x, y] of this.allCells()) {
      const c = this.cells[y][x];
      if (c.o === REVEALED) revealed.push([x, y]);
      if (c.o === PRE_REVEALED) continue;
      squares++;
      if (c.s == null) unsolved++;
      else if (c.h) checked++;
    }
    const difficulty = difficultyOf(this.puzzle), { kind } = this.puzzle;
    const score = groupScore({ seconds, squares, revealed: unsolved, checked, difficulty, kind });
    return {
      revealedSquares: revealed.length, revealed, squares, players: this.shares(this.badges(seconds, last)), score, difficulty,
      wrong: this.tally.wrong, checks: this.tally.checks,
      ...(kind === 'acrostic' && { kind }),
    };
  }

  // An acrostic's are its own, and are all in its history: without it, none.
  /**
   * @param {number} seconds
   * @param {Square | null} last
   * @returns {Map<number, Badge>}
   */
  badges(seconds, last) {
    const { words } = this, { w, h, kind } = this.puzzle;
    const changes = this.history?.map(([, t]) => Math.floor(t / 1000));
    if (kind === 'acrostic') {
      const steps = this.steps();
      return steps && changes ? acrosticBadges({ words, cells: this.cells, seconds, steps, changes }) : new Map();
    }
    return badges({ w, h, words, cells: this.cells, seconds, last, stuck: this.tally.stuck, changes });
  }

  // Squares each player solved, most first: each square is theirs who first
  // typed it right. With the badge each earned, from badges.
  /**
   * @param {Map<number, Badge>} badges
   * @returns {RoomPlayer[]}
   */
  shares(badges = new Map()) {
    /** @type {Map<number, number>} */
    const count = new Map();
    for (const [x, y] of this.allCells()) {
      const c = this.cells[y][x];
      if (c.s != null && c.o !== PRE_REVEALED) count.set(c.s, (count.get(c.s) ?? 0) + 1);
    }
    return [...count]
      .map(([n, squares]) => {
        const id = this.ids[n];
        const badge = badges.get(n);
        return { id, name: this.nameOf.get(id) ?? 'Someone', color: this.colorFor(id), squares, ...(badge && { badge }) };
      })
      .sort((a, b) => b.squares - a.squares || a.name.localeCompare(b.name));
  }

  // A player's place in ids, which squares name them by.
  /** @param {string} identity */
  placeOf(identity) {
    let n = this.ids.indexOf(identity);
    if (n < 0) n = this.ids.push(identity) - 1;
    return n;
  }

  secondsIn() {
    return Math.floor(this.elapsed() / 1000);
  }

  // ---------- output ----------

  // The solve as a player sees it: the scores without identities, and which
  // one is theirs (none, for conn null).
  /**
   * @param {Conn | null} conn
   * @returns {Solved | null}
   */
  solvedFor(conn) {
    if (!this.solved?.players) return this.solved;
    const players = this.solved.players.map(({ id, ...s }) => (conn && id === conn.identity ? { ...s, you: true } : s));
    return { ...this.solved, players };
  }

  /**
   * @param {Conn} conn
   * @returns {Snapshot}
   */
  snapshotFor(conn) {
    // Once solved, each square's solver as a place in solved.players.
    const rank = new Map((this.solved?.players ?? []).map((p, i) => [p.id, i]));
    const cells = this.cells.map((row) => row.map((c) => {
      if (!c) return null;
      /** @type {SnapshotCell} */
      const out = { v: c.v };
      if (c.o !== TYPED) out.o = c.o;
      if (c.chk) out.chk = c.chk;
      // While solving, who typed the letter, so it lands in their color. Once
      // solved, who solved the square (p) and when, for the solved board and
      // the replay.
      const by = this.solved ? c.s : c.by;
      if (by != null) out.by = this.colorFor(this.ids[by]);
      if (this.solved && c.t != null) out.t = c.t;
      if (this.solved && c.s != null && rank.has(this.ids[c.s])) out.p = rank.get(this.ids[c.s]);
      return out;
    }));
    /** @type {Snapshot['players']} */
    const players = [];
    for (const p of this.conns) {
      players.push({
        name: p.name, color: p.color, cursor: p.cursor ?? null, you: p === conn,
        peer: p.peer, voice: p.voice ? { muted: p.voice.muted, peer: p.voice.peer } : null,
        ready: !!p.ready,
      });
    }
    return {
      t: 'state',
      ack: conn.lastSeq,
      saved: this.savedEdit.get(conn.session ?? '') ?? 0,
      cells,
      players,
      away: this.away(),
      clock: { elapsedMs: this.elapsed(), running: !!this.runningSince },
      started: this.started,
      startsIn: this.countdown && Math.max(0, this.countdown.at - this.now()),
      paused: this.paused,
      pausedBy: this.pausedBy && this.pausedBy !== conn.identity ? this.nameOf.get(this.pausedBy) ?? null : null,
      pausedColor: this.pausedBy && this.colorFor(this.pausedBy),
      solved: this.solvedFor(conn),
      // The constructor's note, which may give the theme away: only once solved.
      explanation: (this.solved && this.puzzle.explanation) || null,
      call: this.voiceCall(),
    };
  }

  // For the home page's list of a player's rooms: how far along the solve is
  // and who is in it now. Same grid encoding as the client's list: '#' block,
  // '.' empty, '+' filled.
  summary() {
    const grid = progressGrid(this.cells);
    const players = [...this.conns].map((p) => ({ name: p.name, color: p.color, peer: p.peer, ready: !!p.ready }));
    const { title, author, w, h } = this.puzzle;
    return { kind: this.puzzle.kind ?? 'crossword', title, author, w, h, daily: this.puzzle.daily ?? null, grid, elapsedMs: this.elapsed(), started: this.started, solved: this.solvedFor(null), players, next: this.nextColor() };
  }

  // The solve so far, or as it finished, for looking at how the puzzle played:
  // the puzzle, answers included, and its history. Players are only their
  // numbers in that: no names, identities or chat. For crossword-player-admin.
  played() {
    const { players, ...result } = this.solved ?? {};
    return {
      puzzle: this.puzzle, started: this.started, elapsedMs: this.elapsed(),
      history: this.history, solved: this.solved && result,
    };
  }

  // All that happened, for another host to have the same solve (retell.mjs). A
  // solved one's time is in whole seconds, which its last letter can be past.
  story() {
    return {
      history: this.history, started: this.started, paused: this.paused,
      elapsedMs: Math.max(this.elapsed(), this.history?.at(-1)?.[1] ?? 0), at: this.solved?.at ?? this.now(),
      edits: Object.fromEntries(this.lastEdit),
    };
  }

  // The same game as this, with more of it: what its player has typed since goes
  // in, but not over anyone else's, and the time it took.
  /** @param {SavedRoom} saved */
  takeMore({ ids, cells, started, elapsedMs }) {
    const conn = /** @type {Conn} */ ({ identity: ids[0], name: this.nameOf.get(ids[0]) ?? '' });
    if (started && !this.started) this.open(conn);
    if (this.playing()) this.elapsedMs += Math.max(0, elapsedMs - this.elapsed());
    for (const [x, y] of this.allCells()) {
      const c = cells[y][x];
      if (c?.v && c.o === TYPED) this.setEntries(conn, [[x, y, c.v]], undefined, { was: [''] }, true);
    }
  }

  // Everyone who has been in the room, in the order they first came: the name
  // last seen, their color, whether they're here now, and how many squares
  // they've solved (letters, as the explorer calls it). No identities. For
  // crossword-player-admin's rooms explorer.
  people() {
    const here = this.identities();
    const letters = new Map(this.shares().map((s) => [s.id, s.squares]));
    return [...this.nameOf].map(([id, name]) => ({ name, color: this.colorFor(id), here: here.has(id), letters: letters.get(id) ?? 0 }));
  }

  // Everyone who has been in the room and isn't now, in the order they first
  // came. Name and color only.
  away() {
    const here = this.identities();
    /** @type {Snapshot['away']} */
    const out = [];
    for (const [id, name] of this.nameOf) {
      if (!here.has(id)) out.push({ name, color: this.colorFor(id) });
    }
    return out;
  }

  /** @param {string} identity */
  colorFor(identity) {
    const idx = this.colorOf.get(identity);
    return idx === undefined ? null : COLORS[idx];
  }

  /** @param {ServerMessage} msg */
  broadcast(msg) {
    for (const c of this.conns) c.send(msg);
  }

  // Something one player did to the room for everyone: each hears who, and
  // whether it was them.
  /**
   * @param {Conn} conn
   * @param {Announced} event
   */
  announce(conn, event) {
    for (const c of this.conns) c.send({ t: 'event', ...event, by: conn.name, you: c === conn });
  }

  // Something everyone's snapshot shows changed. Sends coalesce, so a burst
  // of keystrokes sends one update per tick.
  /** @param {boolean} persist */
  changed(persist) {
    if (persist) this.onChange();
    this.fullDue = true;
    this.queueSend();
  }

  queueSend() {
    if (this.sendQueued) return;
    this.sendQueued = true;
    this.defer(() => this.sendDue());
  }

  // Everything one tick asked for, in one go, so a cursor never overtakes a
  // snapshot: a snapshot is made when it's sent and carries every cursor as
  // it is then. Without a snapshot for everyone, the players with an edit to
  // acknowledge get one, and the rest hear only which cursors moved, each
  // where it ended up.
  sendDue() {
    const { fullDue, ackDue, cursorsDue } = this;
    this.sendQueued = false;
    this.fullDue = false;
    this.ackDue = new Set();
    this.cursorsDue = new Set();
    if (fullDue) {
      for (const c of this.conns) c.send(this.snapshotFor(c));
      return;
    }
    const snapped = new Set();
    for (const c of ackDue) {
      if (!this.conns.has(c)) continue;
      c.send(this.snapshotFor(c));
      snapped.add(c);
    }
    for (const mover of cursorsDue) {
      if (!this.conns.has(mover) || !mover.cursor) continue;
      /** @type {ServerMessage} */
      const msg = { t: 'cursor', peer: mover.peer, ...mover.cursor };
      for (const c of this.conns) if (c !== mover && !snapped.has(c)) c.send(msg);
    }
  }
}

// Number.isInteger, as a check the type checker understands.
const isInteger = /** @type {(v: unknown) => v is number} */ (Number.isInteger);

// Called as a plain function: Workers' natives reject being called as a method of the room.
/** @param {() => void} fn */
// @ts-expect-error setImmediate is Node's, where the tests run; neither the Workers nor the DOM types have it.
const defaultDefer = (fn) => (globalThis.setImmediate ? setImmediate(fn) : setTimeout(fn, 0));

/** @type {(fn: () => void, ms: number) => () => void} */
const defaultAfter = (fn, ms) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

// That many random bytes as base64url: 64 bits is 11 characters, and the 128 of
// a room or a call, whose id is all it takes to get in, is 22.
export function randomId(size = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * @template T
 * @param {number} w
 * @param {number} h
 * @param {T} fill
 * @returns {T[][]}
 */
function grid(w, h, fill) {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => fill));
}

/**
 * @param {any} obj
 * @param {string[]} keys
 */
function pick(obj, keys) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

// One shared solve of one puzzle. The server holds the solution; clients send
// intents (type, check, reveal, ...) and receive full-state snapshots.
//
// A new room waits in a lobby while players gather; the clock starts and the
// grid opens when one of them starts the solve.
//
// The host (a Durable Object in worker/room-object.mjs) supplies the
// connections, persistence, clock and deferral, so the rules have no runtime
// dependencies and are tested directly.

import { ANSWER_RE } from './format.mjs';
import { PRE_REVEALED, REVEALED, TYPED, isLocked, progressGrid, wordIndex } from './grid.mjs';

export const MAX_PLAYERS = 8;
// Blue, orange, green, rose, teal, brown, lime, navy. No purple or yellow:
// those mark a player's own word and square. A color is the player's id on
// the wire; client/style.css draws it (--p0…--p7), lighter in dark mode.
export const COLORS = ['#0267c7', '#d05500', '#00713e', '#b72164', '#007f8a', '#713f11', '#769400', '#1d377b'];
const CHAT_KEEP = 200;
const CHAT_GAP_MS = 500; // at most two chat messages a second per connection
const VOICE_GAP_MS = 500; // joining or leaving voice, per connection: each one reshapes everyone's mesh
const TURN_GAP_MS = 1000;
// A player whose socket went while they were in voice and comes back within
// this long rejoins without an announcement.
const VOICE_RESUME_MS = 60_000;
const RTC_MAX = 16 * 1024;
const RTC_ICE_MAX = 20;
const RTC_ID_RE = /^[A-Za-z0-9_-]{1,16}$/;
const VOICE_UNAVAILABLE = 'Voice isn’t available right now.';

export class Room {
  // saved:    a previous serialize() result, or null for a fresh room
  // onChange: called whenever state worth saving changes
  // now:      clock in ms (default Date.now)
  // defer:    runs a callback soon, after the current burst of messages
  // turn:     resolves to voice relay servers { iceServers, expiresAt (ms on
  //           the host's clock), policy? }, or null if voice isn't available
  // destroy:  deletes the room for everyone: what the host stored, and its
  //           connections
  constructor(puzzle, { saved = null, onChange = () => {}, now = () => Date.now(), defer = defaultDefer, turn = async () => null, destroy = async () => {} } = {}) {
    this.puzzle = puzzle;
    this.destroy = destroy;
    this.onChange = onChange;
    this.now = now;
    this.defer = defer;
    this.turn = turn;
    this.conns = new Set();
    this.snapshotDue = false;
    this.colorOf = new Map(); // identity -> color index, stable while the room lives
    // identity -> peer id, the address other browsers send voice setup to. Not
    // the player id, which opens a socket as that player and so stays private.
    this.peerOf = new Map();
    this.voiceGoneAt = new Map(); // identity -> when their socket went while in voice
    // identity -> last name seen, so a solve can credit players who have left
    // and the board can show who has been here.
    this.nameOf = new Map();
    const { w, h } = puzzle;

    this.wordAt = wordIndex(w, h, puzzle.words); // wordAt.across[y][x] -> word index

    this.cells = grid(w, h, null);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (puzzle.solution[y][x] !== null) this.cells[y][x] = { v: '', o: TYPED, by: null, chk: null };
    }
    for (const [x, y] of puzzle.preRevealed) {
      const c = this.cells[y]?.[x];
      if (c) Object.assign(c, { v: puzzle.solution[y][x], o: PRE_REVEALED });
    }

    this.elapsedMs = 0;
    this.runningSince = null;
    this.started = false;
    this.paused = false;
    this.pausedBy = null; // the identity of whoever paused, while paused
    this.solved = null;
    this.chat = [];
    this.wasFullAndWrong = false;
    if (saved) this.restore(saved);
  }

  // ---------- persistence ----------

  restore(s) {
    if (s.cells?.length === this.puzzle.h) {
      for (let y = 0; y < this.puzzle.h; y++) for (let x = 0; x < this.puzzle.w; x++) {
        const src = s.cells[y]?.[x];
        if (src && this.cells[y][x]) Object.assign(this.cells[y][x], pick(src, ['v', 'o', 'by', 'chk']));
      }
    }
    this.elapsedMs = Number(s.elapsedMs) || 0;
    this.started = s.started ?? true; // rooms saved before the lobby existed were already being solved
    this.paused = !!s.paused;
    this.pausedBy = (this.paused && s.pausedBy) || null;
    this.solved = s.solved ?? null;
    this.chat = Array.isArray(s.chat) ? s.chat.slice(-CHAT_KEEP) : [];
    for (const [identity, idx] of Object.entries(s.colors ?? {})) {
      if (Number.isInteger(idx) && idx >= 0 && idx < COLORS.length) this.colorOf.set(identity, idx);
    }
    for (const [identity, name] of Object.entries(s.names ?? {})) {
      if (typeof name === 'string') this.nameOf.set(identity, name);
    }
  }

  // For hosts that reload a room while its players stay connected (a Durable
  // Object waking from hibernation): keep the clock running from where it was
  // instead of restarting it at the reload.
  resumeClock(s) {
    if (!s?.clock?.runningSince || this.paused || this.solved) return;
    this.elapsedMs = Number(s.clock.elapsedMs) || 0;
    this.runningSince = s.clock.runningSince;
  }

  serialize() {
    return {
      cells: this.cells,
      elapsedMs: this.elapsed(),
      started: this.started,
      paused: this.paused,
      pausedBy: this.pausedBy,
      solved: this.solved,
      chat: this.chat,
      colors: Object.fromEntries(this.colorOf),
      names: Object.fromEntries(this.nameOf),
      clock: { elapsedMs: this.elapsedMs, runningSince: this.runningSince },
    };
  }

  // ---------- timer ----------

  elapsed(now = this.now()) {
    return this.elapsedMs + (this.runningSince ? now - this.runningSince : 0);
  }

  updateClock() {
    const shouldRun = this.conns.size > 0 && this.playing();
    const now = this.now();
    if (shouldRun && !this.runningSince) this.runningSince = now;
    if (!shouldRun && this.runningSince) {
      this.elapsedMs += now - this.runningSince;
      this.runningSince = null;
    }
  }

  // ---------- players ----------

  identities() {
    return new Set([...this.conns].map((c) => c.identity));
  }

  // Returns an error string if the player can't join. A player is in the room
  // once: joining from another tab closes the old tab's connection (conn.close
  // is the host's).
  join(conn) {
    for (const old of this.conns) {
      if (old.identity !== conn.identity) continue;
      this.conns.delete(old);
      if (old.voice) this.voiceGoneAt.set(conn.identity, this.now());
      old.close();
    }
    const ids = this.identities();
    if (!ids.has(conn.identity) && ids.size >= MAX_PLAYERS) {
      return `This puzzle already has ${MAX_PLAYERS} players.`;
    }
    if (!this.colorOf.has(conn.identity)) {
      const used = new Set([...ids].map((id) => this.colorOf.get(id)));
      let idx = 0;
      while (used.has(idx) && idx < COLORS.length - 1) idx++;
      this.colorOf.set(conn.identity, idx);
    }
    conn.color = COLORS[this.colorOf.get(conn.identity)];
    this.nameOf.set(conn.identity, conn.name);
    if (!this.peerOf.has(conn.identity)) this.peerOf.set(conn.identity, randomId());
    conn.peer = this.peerOf.get(conn.identity);
    conn.voice = null; // a new connection isn't in voice until it asks
    this.conns.add(conn);
    this.updateClock();
    conn.send({ t: 'chatHistory', messages: this.chat });
    this.changed(true); // the clock may have started
    return null;
  }

  // Re-adds a connection that stayed open while the host reloaded the room.
  // It already has its color and peer id and has seen the chat.
  reattach(conn) {
    const idx = COLORS.indexOf(conn.color);
    if (idx >= 0) this.colorOf.set(conn.identity, idx);
    this.nameOf.set(conn.identity, conn.name);
    if (conn.peer) this.peerOf.set(conn.identity, conn.peer);
    this.conns.add(conn);
  }

  leave(conn) {
    if (this.conns.delete(conn) && conn.voice) this.voiceGoneAt.set(conn.identity, this.now());
    this.updateClock();
    this.changed(true);
  }

  // ---------- intents ----------

  handle(conn, msg) {
    if (typeof msg?.t !== 'string') return;
    if (Number.isInteger(msg.seq) && msg.seq > conn.lastSeq) conn.lastSeq = msg.seq;
    switch (msg.t) {
      case 'cursor': return this.setCursor(conn, msg);
      case 'set':
        // An edit carries the cursor where typing moved it: one message a keystroke.
        if (msg.cursor && typeof msg.cursor === 'object') this.setCursor(conn, msg.cursor);
        return this.setEntries(conn, msg.cells);
      case 'check': return this.check(conn, msg);
      case 'reveal': return this.reveal(conn, msg);
      case 'start': return this.start(conn);
      case 'pause': return this.setPaused(conn, true);
      case 'resume': return this.setPaused(conn, false);
      case 'chat': return this.say(conn, msg.text);
      case 'name': return this.rename(conn, msg.name);
      case 'voice': return this.setVoice(conn, msg);
      case 'rtc': return this.relay(conn, msg);
      case 'turn': return this.giveTurn(conn);
      case 'delete': return this.remove(conn);
      default:
    }
  }

  // Any player may delete the room, for everyone. Each hears who did it, then
  // the host deletes what it stored and closes the connections.
  remove(conn) {
    if (!this.conns.has(conn)) return;
    for (const c of this.conns) c.send({ t: 'deleted', by: conn.name, you: c === conn });
    return this.destroy();
  }

  setCursor(conn, { x, y, dir }) {
    if (!this.isCell(x, y) || (dir !== 'across' && dir !== 'down')) return;
    conn.cursor = { x, y, dir };
    this.changed(false);
  }

  setEntries(conn, entries) {
    if (!this.playing() || !Array.isArray(entries) || entries.length > 32) return;
    let any = false;
    for (const e of entries) {
      if (!Array.isArray(e)) continue;
      const [x, y, raw] = e;
      if (!this.isCell(x, y) || typeof raw !== 'string') continue;
      const v = raw.toUpperCase();
      if (v !== '' && !ANSWER_RE.test(v)) continue;
      const c = this.cells[y][x];
      if (isLocked(c) || c.v === v) continue;
      Object.assign(c, { v, o: TYPED, by: v ? conn.identity : null, chk: null });
      any = true;
    }
    if (any) this.afterGridChange();
    else conn.send(this.snapshotFor(conn)); // still ack the seq
  }

  check(conn, msg) {
    if (!this.playing()) return;
    let any = false;
    for (const [x, y] of this.scopeCells(msg)) {
      const c = this.cells[y][x];
      if (!c.v || c.o !== TYPED) continue;
      c.chk = c.v === this.puzzle.solution[y][x] ? 'right' : 'wrong';
      any = true;
    }
    if (any) this.announce(conn, { kind: 'check', ...scopeOf(msg) });
    this.changed(true);
  }

  reveal(conn, msg) {
    if (!this.playing()) return;
    let any = false;
    for (const [x, y] of this.scopeCells(msg)) {
      const c = this.cells[y][x];
      const answer = this.puzzle.solution[y][x];
      if (c.v === answer) continue; // already right: keeps its typed credit
      Object.assign(c, { v: answer, o: REVEALED, by: conn.identity, chk: null });
      any = true;
    }
    if (any) this.announce(conn, { kind: 'reveal', ...scopeOf(msg) });
    this.afterGridChange();
  }

  start(conn) {
    if (this.started) return;
    this.started = true;
    this.updateClock();
    this.broadcast({ t: 'event', kind: 'start', by: conn.name });
    this.changed(true);
  }

  // Pausing stops the clock and hides the grid for everyone, so everyone hears
  // who did it, and the room remembers who paused for the pause screen.
  setPaused(conn, paused) {
    if (!this.started || this.solved || this.paused === paused) return;
    this.paused = paused;
    this.pausedBy = paused ? conn.identity : null;
    this.updateClock();
    this.announce(conn, { kind: paused ? 'pause' : 'resume' });
    this.changed(true);
  }

  say(conn, text) {
    if (typeof text !== 'string') return;
    const now = this.now();
    if (now - (conn.lastChatAt ?? -Infinity) < CHAT_GAP_MS) {
      // Hand it back, so the sender can send it again rather than lose it.
      conn.send({ t: 'chatRejected', text: text.slice(0, 500) });
      return;
    }
    const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
    if (!clean) return;
    conn.lastChatAt = now;
    const msg = { at: now, name: conn.name, color: conn.color, text: clean };
    this.chat.push(msg);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
    this.broadcast({ t: 'chat', message: msg });
    this.onChange();
  }

  // Chat already sent keeps the name it went out under.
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
  // Audio goes between the players' browsers; the room only says who's in
  // voice and passes their connection setup along (docs/voice-chat.md).

  // A refused join or leave answers with a snapshot, which shows the sender
  // its real state, so its client can try again.
  setVoice(conn, msg) {
    if (typeof msg.on !== 'boolean') return;
    if (msg.on !== !!conn.voice) {
      const now = this.now();
      if (now - (conn.lastVoiceAt ?? -Infinity) < VOICE_GAP_MS) return conn.send(this.snapshotFor(conn));
      conn.lastVoiceAt = now;
      // A socket coming back after a drop rejoins quietly; it never left for
      // the others' ears. Only one the room saw go, so nobody joins unannounced.
      const goneAt = this.voiceGoneAt.get(conn.identity) ?? -Infinity;
      this.voiceGoneAt.delete(conn.identity);
      const resumed = msg.on && msg.resume === true && now - goneAt < VOICE_RESUME_MS;
      if (!resumed) {
        for (const c of this.conns) if (c !== conn) c.send({ t: 'event', kind: 'voice', name: conn.name, on: msg.on });
      }
    }
    conn.voice = msg.on ? { muted: !!msg.muted } : null;
    this.changed(false);
  }

  // Offers, answers and candidates, only between two players in voice. The
  // room sets who it's from and copies only the fields it knows.
  relay(conn, msg) {
    if (!conn.voice || typeof msg.to !== 'string') return;
    if (!RTC_ID_RE.test(msg.cid ?? '') || (msg.rcid != null && !RTC_ID_RE.test(msg.rcid))) return;
    let target = null;
    for (const c of this.conns) if (c.peer === msg.to && c !== conn) target = c;
    if (!target?.voice) return;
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
        if (line !== null && !(Number.isInteger(line) && line >= 0 && line < 64)) return;
        if (frag !== null && (typeof frag !== 'string' || frag.length > 256)) return;
        out.ice.push({ candidate: c.candidate, sdpMid: mid, sdpMLineIndex: line, usernameFragment: frag });
      }
    }
    if (JSON.stringify(out).length > RTC_MAX) return;
    target.send(out);
  }

  // Relay credentials, from the host. Anyone in the room may ask: anyone with
  // the link could join voice anyway.
  async giveTurn(conn) {
    const now = this.now();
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

  // ---------- grid helpers ----------

  playing() {
    return this.started && !this.paused && !this.solved;
  }

  isCell(x, y) {
    return Number.isInteger(x) && Number.isInteger(y) && !!this.cells[y]?.[x];
  }

  allCells() {
    const out = [];
    for (let y = 0; y < this.puzzle.h; y++) for (let x = 0; x < this.puzzle.w; x++) {
      if (this.cells[y][x]) out.push([x, y]);
    }
    return out;
  }

  scopeCells({ scope, x, y, dir }) {
    if (scope === 'puzzle') return this.allCells();
    if (!this.isCell(x, y)) return [];
    if (scope === 'square') return [[x, y]];
    if (scope === 'word') {
      const idx = this.wordAt[dir === 'down' ? 'down' : 'across'][y][x];
      return idx >= 0 ? this.puzzle.words[idx].cells : [[x, y]];
    }
    return [];
  }

  afterGridChange() {
    let full = true, correct = true;
    for (const [x, y] of this.allCells()) {
      const v = this.cells[y][x].v;
      if (!v) { full = false; correct = false; break; }
      if (v !== this.puzzle.solution[y][x]) correct = false;
    }
    if (full && correct) {
      this.updateClock();
      const seconds = Math.floor(this.elapsed() / 1000);
      const revealed = this.allCells().filter(([x, y]) => this.cells[y][x].o === REVEALED);
      this.solved = { at: this.now(), seconds, revealedSquares: revealed.length, revealed, scores: this.scores() };
      this.elapsedMs = seconds * 1000;
      this.runningSince = null;
    } else if (full && !this.wasFullAndWrong) {
      this.broadcast({ t: 'event', kind: 'notQuite' });
    }
    this.wasFullAndWrong = full && !correct;
    this.changed(true);
  }

  // Squares each player typed into the finished grid, most first. A square
  // counts for whoever typed the letter that stands; revealed ones count for
  // nobody. The identities stay in the room: see solvedFor.
  scores() {
    const count = new Map();
    for (const [x, y] of this.allCells()) {
      const c = this.cells[y][x];
      if (c.o === TYPED && c.by) count.set(c.by, (count.get(c.by) ?? 0) + 1);
    }
    return [...count]
      .map(([id, letters]) => ({ id, name: this.nameOf.get(id) ?? 'Someone', color: this.colorFor(id), letters }))
      .sort((a, b) => b.letters - a.letters || a.name.localeCompare(b.name));
  }

  // ---------- output ----------

  // The solve as a player sees it: the scores without identities, and which
  // one is theirs (none, for conn null).
  solvedFor(conn) {
    if (!this.solved?.scores) return this.solved;
    const scores = this.solved.scores.map(({ id, ...s }) => (conn && id === conn.identity ? { ...s, you: true } : s));
    return { ...this.solved, scores };
  }

  snapshotFor(conn) {
    const cells = this.cells.map((row) => row.map((c) => {
      if (!c) return null;
      const out = { v: c.v };
      if (c.o !== TYPED) out.o = c.o;
      if (c.chk) out.chk = c.chk;
      if (c.by) out.by = this.colorFor(c.by);
      return out;
    }));
    const players = [];
    for (const p of this.conns) {
      players.push({
        name: p.name, color: p.color, cursor: p.cursor ?? null, you: p === conn,
        peer: p.peer, voice: p.voice ? { muted: !!p.voice.muted } : null,
      });
    }
    return {
      t: 'state',
      ack: conn.lastSeq,
      cells,
      players,
      away: this.away(),
      clock: { elapsedMs: this.elapsed(), running: !!this.runningSince },
      started: this.started,
      paused: this.paused,
      pausedBy: this.pausedBy && this.pausedBy !== conn.identity ? this.nameOf.get(this.pausedBy) ?? null : null,
      solved: this.solvedFor(conn),
      // The constructor's note, which may give the theme away: only once solved.
      explanation: (this.solved && this.puzzle.explanation) || null,
    };
  }

  // For the home page's list of a player's rooms: how far along the solve is
  // and who is in it now. Same grid encoding as the client's list: '#' block,
  // '.' empty, '+' filled.
  summary() {
    const grid = progressGrid(this.cells);
    const players = [...this.conns].map((p) => ({ name: p.name, color: p.color }));
    const { title, author, w, h } = this.puzzle;
    return { title, author, w, h, daily: this.puzzle.daily ?? null, grid, elapsedMs: this.elapsed(), started: this.started, solved: this.solvedFor(null), players };
  }

  // Everyone who has been in the room, in the order they first came: the name
  // last seen, their color, whether they're here now, and how many of the
  // letters standing are theirs. No identities. For crossword-player-admin's
  // rooms explorer.
  people() {
    const here = this.identities();
    const letters = new Map(this.scores().map((s) => [s.id, s.letters]));
    return [...this.nameOf].map(([id, name]) => ({ name, color: this.colorFor(id), here: here.has(id), letters: letters.get(id) ?? 0 }));
  }

  // Everyone who has been in the room and isn't now, in the order they first
  // came. Name and color only: a returning player keeps a color that may have
  // gone to someone else since.
  away() {
    const here = this.identities();
    const out = [];
    for (const [id, name] of this.nameOf) {
      if (!here.has(id)) out.push({ name, color: this.colorFor(id) });
    }
    return out;
  }

  colorFor(identity) {
    const idx = this.colorOf.get(identity);
    return idx === undefined ? null : COLORS[idx];
  }

  broadcast(msg) {
    for (const c of this.conns) c.send(msg);
  }

  // Something one player did to the room for everyone: each hears who, and
  // whether it was them.
  announce(conn, event) {
    for (const c of this.conns) c.send({ t: 'event', ...event, by: conn.name, you: c === conn });
  }

  // Coalesce snapshots so a burst of keystrokes sends one update per tick.
  changed(persist) {
    if (persist) this.onChange();
    if (this.snapshotDue) return;
    this.snapshotDue = true;
    this.defer(() => {
      this.snapshotDue = false;
      for (const c of this.conns) c.send(this.snapshotFor(c));
    });
  }
}

// Called as a plain function: Workers' natives reject being called as a method of the room.
const defaultDefer = (fn) => (globalThis.setImmediate ? setImmediate(fn) : setTimeout(fn, 0));

// Display names: letters, digits, spaces and a little punctuation, 24 chars max.
export function cleanName(s) {
  return String(s ?? '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 24);
}

// 64 random bits as 11 base64url characters.
function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function grid(w, h, fill) {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => fill));
}

// What a check or reveal covered, for telling the others: the cell and
// direction only where they matter. scopeCells has already vetted them.
function scopeOf({ scope, x, y, dir }) {
  if (scope === 'puzzle') return { scope };
  if (scope === 'square') return { scope, x, y };
  return { scope: 'word', x, y, dir: dir === 'down' ? 'down' : 'across' };
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

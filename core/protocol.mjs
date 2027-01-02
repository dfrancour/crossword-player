// What a room's WebSocket carries, both ways, as JSON: one object a message,
// its type in t. Types only, for the checker (npm run check); there's nothing
// here to run. The room (core/room.mjs) is what reads and writes them, the
// room's Durable Object (worker/room-object.mjs) sends welcome and error, and
// the player reads them (client/game.js). A voice call has a WebSocket of its
// own (at the end).
//
// The page also sends the text "ping" every 20 seconds, which the host
// answers "pong" without waking the room.
//
// The host closes a socket with one of these codes:
//   4000  no keep-alive for a minute
//   4003  the room has its eight players (an error message comes first)
//   4004  no such room
//   4008  more than 60 messages a second
//   4009  the player opened the room in another tab, which has it now
//   4010  the room was deleted (deleted comes first, if a player did it)

/**
 * @import { Dir, Kind, Square } from './format.mjs'
 * @import { Badge } from './badges.mjs'
 */

// ---------- shared ----------

/**
 * @typedef {{ x: number, y: number, dir: Dir }} Cursor
 *
 * What a check or reveal covers. x, y and dir are the cursor's; only a word
 * needs dir.
 * @typedef {{ scope: 'puzzle' } | { scope: 'square', x: number, y: number } | { scope: 'word', x: number, y: number, dir: Dir }} Scope
 *
 * What someone waiting pressed: a square of the paused board, or in the lobby
 * the i-th letter of peer's name.
 * @typedef {{ x: number, y: number } | { peer: string, i: number }} Poked
 *
 * to: a room to go to, in a message from the room itself, that this player has
 * opened that one; text says so too.
 * @typedef {{ at: number, name: string, color: string | null, text: string, to?: { id: string, title: string } }} ChatMessage
 *
 * WebRTC connection setup, in the shape the browser's own objects take.
 * @typedef {{ type: 'offer' | 'answer', sdp: string }} Description
 * @typedef {{ candidate: string, sdpMid?: string | null, sdpMLineIndex?: number | null, usernameFragment?: string | null }} Candidate
 * @typedef {{ urls: string[], username: string, credential: string }} IceServer
 */

// ---------- from the page ----------

/**
 * Any message may carry seq, which the room acknowledges in the next state's
 * ack; the page numbers its edits (set) with it, from 1 each page load.
 * @typedef {ClientIntent & { seq?: number }} ClientMessage
 *
 * @typedef {(
 *   | { t: 'cursor', x: number, y: number, dir: Dir }
 *   | { t: 'set', cells: [x: number, y: number, v: string][], dir?: Dir, was?: string[], cursor?: Cursor }
 *   | { t: 'resend', edits: { seq: number, cells: [x: number, y: number, v: string][], dir?: Dir, was?: string[], had?: boolean, from?: [session: string, seq: number] }[] }
 *   | { t: 'check' | 'reveal', scope: Scope['scope'], x: number, y: number, dir: Dir }
 *   | { t: 'ready' | 'start' | 'wait' | 'pause' | 'resume' | 'delete' }
 *   | { t: 'chat', text: string }
 *   | { t: 'point' } & Cursor
 *   | { t: 'name', name: string }
 *   | { t: 'voice', on: boolean, muted?: boolean, call?: string, peer?: string, say?: boolean }
 *   | { t: 'poke' } & Poked
 * )} ClientIntent
 * set: squares to fill, v '' to empty, which way the player was going, and
 * where typing left the cursor. dir isn't always the cursor's: typing can go on
 * to a word the other way, and an edit sent again comes long after its cursor.
 * was: what each of its squares held when it was typed, as the page had heard,
 * so that it doesn't replace what someone has put there since.
 * resend: after a reconnect, the edits not yet acknowledged, or acknowledged but
 * not yet saved, oldest first, each a set with its own seq. Many to a message
 * (up to RESEND_MOST in core/players.mjs), as one each could be more messages than
 * the host lets through in a second. had: whether the room had acknowledged it.
 * from: the page load it was typed in and its number there, when that wasn't
 * this one.
 * ready: in the lobby, for the others to see.
 * start: at once for someone alone, else after a countdown, once everyone's ready.
 * wait: stops the countdown.
 * voice: the call this player is in, for the room to show, which takes only the
 * one the others here are in, if they're in one. peer is where they
 * are in it; say, that they've just pressed Join or Leave.
 * poke: a press while waiting, for the others to see ripple.
 * point: a ping of a word, "look here", for the others to see lit. By the square
 * the player is on in it.
 */

// ---------- from the room ----------

/**
 * @typedef {(
 *   | { t: 'welcome', name: string, color: string | null, voice: boolean }
 *   | { t: 'error', message: string }
 *   | Snapshot
 *   | { t: 'cursor', peer: string | null, x: number, y: number, dir: Dir }
 *   | { t: 'history', letters: Letter[] }
 *   | { t: 'chatHistory', messages: ChatMessage[] }
 *   | { t: 'chat', message: ChatMessage }
 *   | { t: 'chatRejected', text: string }
 *   | { t: 'event' } & RoomEvent
 *   | { t: 'poke', color: string | null } & Poked
 *   | { t: 'deleted', by: string, you: boolean }
 * )} ServerMessage
 * welcome: voice says whether voice is set up on this site at all.
 * cursor: only another player's cursor moved.
 * history: every letter of a solve, for its replay. Only once it's solved, as
 * it gives answers away: ahead of the snapshot that says so, and to anyone who
 * joins after. Not sent by a room that hasn't the whole of it.
 * chatRejected: a chat message sent too soon after the last, handed back.
 *
 * poke: another player pressed something while waiting, in their color.
 *
 * Something that happened, for a notice in the top bar. Those a player did to the room for
 * everyone (Announced) say who, and whether it was you.
 * @typedef {(
 *   | { kind: 'rename', from: string, to: string }
 *   | { kind: 'notQuite', last?: Square | null, color?: string | null }
 *   | { kind: 'voice', name: string, on: boolean }
 *   | Announced & { by: string, you: boolean }
 *   | { kind: 'point', by: string, you: boolean, color: string | null } & Cursor
 * )} RoomEvent
 * notQuite: last is the square filled last, and color whoever filled it. A
 * room on an older version says neither.
 * point: color is whoever pinged's, as two here can share a name.
 * @typedef {{ kind: 'start' | 'pause' | 'resume' } | ({ kind: 'check' | 'reveal' } & Scope)} Announced
 *
 * A square's new letter, '' when emptied, t ms into the solve. Not whose.
 * @typedef {[t: number, x: number, y: number, v: string]} Letter
 */

/**
 * The room as one player sees it, sent whenever it changes.
 * @typedef {object} Snapshot
 * @property {'state'} t
 * @property {number} ack           the player's highest seq the room has taken
 * @property {number} [saved]       the highest it has stored, which a crash can't
 *   lose. A room on an older version doesn't say.
 * @property {(SnapshotCell | null)[][]} cells   null for a block
 * @property {SnapshotPlayer[]} players  who's here now
 * @property {{ name: string, color: string | null }[]} away  who has been and isn't now
 * @property {{ elapsedMs: number, running: boolean }} clock
 * @property {boolean} started
 * @property {number | null} startsIn  ms, while the lobby counts down
 * @property {boolean} paused
 * @property {string | null} pausedBy  who paused, unless it was you
 * @property {string | null} pausedColor  and their color, yours too
 * @property {Solved | null} solved
 * @property {string | null} explanation  the constructor's note, once solved
 * @property {string} call        the voice call everyone in voice here is in, or that joining joins
 *
 * A square. by is a color: who typed the letter, or once solved, who solved
 * the square. Once solved, t is when, in seconds into the solve, and p the
 * solver's place in solved.players.
 * @typedef {{ v: string, o?: 'revealed' | 'pre', chk?: 'right' | 'wrong', by?: string | null, t?: number, p?: number }} SnapshotCell
 *
 * @typedef {object} SnapshotPlayer
 * @property {string} name
 * @property {string | null} color
 * @property {Cursor | null} cursor
 * @property {boolean} you
 * @property {string | null} peer   what the pages here know them by
 * @property {{ muted: boolean, peer: string } | null} voice  null: not in
 *   voice; else peer is where they are in the call
 * @property {boolean} ready  in the lobby, ready to start
 *
 * A finished solve (core/room.mjs result). A room solved before a field
 * was added doesn't have it.
 * @typedef {object} Solved
 * @property {number} at       ms
 * @property {number} seconds
 * @property {number} revealedSquares
 * @property {Square | null} [last]   the square that finished it
 * @property {Square[]} [revealed]
 * @property {number} [squares]
 * @property {SolvedPlayer[]} [players]
 * @property {number} [score]
 * @property {string | null} [difficulty]
 * @property {Kind} [kind]     only an acrostic's says, so its records can be kept
 *   apart from crosswords'
 * @property {number} [wrong]
 * @property {number} [checks]
 *
 * @typedef {{ name: string, color: string | null, squares: number, badge?: Badge, you?: boolean }} SolvedPlayer
 */

// ---------- a voice call ----------
//
// /call's WebSocket, between a page (client/call.mjs, voice.mjs) and the call
// (core/call.mjs), open for as long as the page is joining or in it. ping and
// the closing codes are as a room's, but for:
//   4001  from the page: they pressed Leave voice
//   4003  the call has its eight people
//   4009  the player is in this call in another tab, which has it now

/**
 * @typedef {(
 *   | { t: 'voice', on: boolean, muted?: boolean, resume?: boolean }
 *   | { t: 'rtc', to: string, cid: string, rcid?: string | null, sdp?: Description, ice?: Candidate[] }
 *   | { t: 'turn' }
 *   | { t: 'name', name: string }
 *   | { t: 'at', room: CallRoom }
 * )} CallClientMessage
 * at: the room they're in now. On the home page it's still the last one.
 * voice: resume rejoins quietly after the socket dropped.
 * rtc: to is a peer id; cid the sender's connection, rcid the one it's for.
 *
 * @typedef {(
 *   | { t: 'call', players: CallPlayer[] }
 *   | { t: 'event', kind: 'voice', name: string, on: boolean }
 *   | { t: 'opened', name: string, peer: string, room: CallRoom }
 *   | Relayed
 *   | { t: 'turn', error: string }
 *   | { t: 'turn', iceServers: IceServer[], expiresIn: number | null, policy: 'all' | 'relay' }
 * )} CallServerMessage
 * call: everyone in it, sent whenever that changes.
 * event: someone else joined or left.
 * opened: someone else has opened a room for another puzzle, or is the first to
 *   come to one, and is in it.
 * turn: relay credentials, which last expiresIn ms (null: no end).
 *
 * voice is null only for you, before you're in; until then there's nobody else.
 * @typedef {{ name: string, you: boolean, peer: string, voice: { muted: boolean } | null, room: CallRoom | null }} CallPlayer
 *
 * color is theirs in that room.
 * @typedef {{ id: string, title: string, color: string }} CallRoom
 *
 * An rtc message passed on: from is the sender's peer id.
 * @typedef {{ t: 'rtc', from: string, cid: string, rcid: string | null, sdp?: Description, ice?: Required<Candidate>[] }} Relayed
 */

export {};

// A game with no room on the server (device.mjs), run by this page: the same
// rules (core/room.mjs) over what looks to the page's connection like a socket
// (connection.mjs), so nothing else of the page is any different. It's saved on
// the device at every change, as a phone doesn't always say when it drops a page.

import { VERSION, dropGame, gone, saveGame, takeGame } from './device.mjs';
import { Room } from '../core/room.mjs';
export { publicPuzzle } from '../core/format.mjs';

/**
 * @import { Conn } from '../core/room.mjs'
 * @import { Game } from './device.mjs'
 */

const LOOK_MS = 1000;
const AGAIN_MS = 1000; // between tries at a save that fails
const ASLEEP_MS = 5000; // the computer's, if that long goes by between looks

// What was done in a game that's over, for the site (core/retell.mjs).
/** @param {Game} game */
export const storyOf = ({ puzzle, saved }) => new Room(puzzle, { saved }).story();

/** @param {string} id @param {(saved: boolean) => void} onSave  whether the device took the last save */
export function createSolo(id, onSave) {
  /** @type {SoloSocket | null} */
  let up = null;
  return {
    /** @param {string} url  a WebSocket's */
    dial(url) { return (up = new SoloSocket(id, new URL(url).searchParams, onSave)); },
    // Ends it here, and returns what there was to it, for the room it's to be.
    // Null if this page hasn't got it: it was deleted, or another tab took it, and
    // what there is here isn't all of it.
    async leave() {
      if (up?.readyState !== WebSocket.OPEN) return null;
      const { room } = up;
      await up.end();
      return room;
    },
  };
}

// As much of a WebSocket as the page's connection uses.
class SoloSocket {
  /** @type {Room | null} */
  room = null;
  /** @type {number} */
  readyState = WebSocket.CONNECTING;
  /** @type {(() => void) | null} */
  onopen = null;
  /** @type {((e: { data: string }) => void) | null} */
  onmessage = null;
  /** @type {((e: { code: number }) => void) | null} */
  onclose = null;
  #left = new AbortController(); // the page has, or another tab has the game
  #let = () => {};               // lets go of it, for another tab
  /** @type {Promise<void> | null} */
  #saving = null;
  #unsaved = false;

  /** @param {string} id @param {URLSearchParams} from @param {(saved: boolean) => void} onSave */
  constructor(id, from, onSave) {
    this.id = id;
    this.onSave = onSave;
    this.clock = Number(from.get('clock'));
    this.owner = from.get('session') ?? '';
    this.conn = /** @type {Conn} */ (/** @type {unknown} */ ({
      identity: `p:${from.get('player')}`, session: this.owner, name: from.get('name') ?? '',
      color: null, cursor: null, lastSeq: 0, peer: null, voice: null,
      send: (/** @type {unknown} */ msg) => this.#tell(JSON.stringify(msg)),
      close() {},
    }));
    this.#open().catch(() => this.#shut(1011));
  }

  async #open() {
    await this.#hold();
    const game = await takeGame(this.id, this.owner);
    const { signal } = this.#left;
    if (signal.aborted) return this.#let();
    if (!game) return this.#shut(4004);
    if (game.version > VERSION) return this.#shut(1011);
    // A phone may set its clock back while this is up: time here only goes on.
    let ahead = 0, latest = 0;
    const now = () => {
      ahead = Math.max(ahead, latest - Date.now());
      return (latest = Date.now() + ahead);
    };
    const room = this.room = new Room(game.puzzle, {
      now, saved: game.saved,
      onChange: () => this.#save(),
      destroy: async () => {
        await this.end();
        await dropGame(this.id);
        gone(this.id);
        this.onclose?.({ code: 4010 });
      },
    });
    room.join(this.conn, this.clock);
    this.#tell(JSON.stringify({ t: 'welcome', name: this.conn.name, color: this.conn.color, voice: false }));
    this.readyState = WebSocket.OPEN;
    this.onopen?.();

    // Nobody's playing while the page is out of sight, or the computer asleep.
    // The second can't be told while it's out of sight, when the clock has
    // stopped already and timers are late or don't come at all.
    let at = now();
    const seen = () => {
      if (document.hidden) room.leave(this.conn);
      else { at = now(); room.join(this.conn); }
    };
    if (document.hidden) seen();
    document.addEventListener('visibilitychange', seen, { signal });
    const look = setInterval(() => {
      const gap = now() - at;
      at += gap;
      if (gap > ASLEEP_MS) room.slept(gap);
    }, LOOK_MS);
    signal.addEventListener('abort', () => clearInterval(look));
  }

  // One tab has it at a time, the last to open it, as with a room. This tells
  // the other at once; what keeps the two apart is whose it is on the device.
  #hold() {
    if (!navigator.locks) return;
    return /** @type {Promise<void>} */ (new Promise((held) => {
      navigator.locks.request(`game ${this.id}`, { steal: true }, () => {
        held();
        return new Promise((done) => { this.#let = () => done(null); });
      }).catch(() => this.#shut(4009));
    }));
  }

  // One at a time, and again if there's been more meanwhile, or the device
  // wouldn't take it: it may be full. Ended, there's one more try.
  #save() {
    this.#unsaved = true;
    this.#saving ??= (async () => {
      const room = /** @type {Room} */ (this.room), { signal } = this.#left;
      while (this.#unsaved) {
        this.#unsaved = false;
        const saved = room.serialize(), edits = new Map(room.lastEdit);
        try {
          if (!await saveGame(this.id, this.owner, saved)) return this.#shut(4009);
          room.stored(edits);
          this.onSave(true);
        } catch {
          this.onSave(false);
          if (signal.aborted) return;
          this.#unsaved = true;
          await new Promise((again) => {
            setTimeout(again, AGAIN_MS);
            signal.addEventListener('abort', again, { once: true });
          });
        }
      }
    })().finally(() => { this.#saving = null; });
  }

  // Once whoever it's for has finished what it's doing.
  /** @param {string} data */
  #tell(data) { queueMicrotask(() => this.onmessage?.({ data })); }

  /** @param {number} code */
  #shut(code) {
    if (this.readyState === WebSocket.CLOSED) return;
    this.#stop();
    this.#let();
    this.onclose?.({ code });
  }

  #stop() {
    this.readyState = WebSocket.CLOSED;
    this.#left.abort();
  }

  /** @param {string} data */
  send(data) {
    if (data === 'ping') this.#tell('pong');
    else this.room?.handle(this.conn, JSON.parse(data));
  }

  // Leaves it as it is now, saved.
  async end() {
    if (this.readyState === WebSocket.CLOSED) return void await this.#saving;
    this.room?.leave(this.conn);
    this.#stop();
    await this.#saving;
    this.#let();
  }

  close() { this.end(); }
}

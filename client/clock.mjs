// The solve's clock as the page has it: what the room last said, and the time
// since. While the page is cut off it goes on, but only while it's in view and
// awake, as a phone that's asleep isn't playing. Till then it's the room's that
// counts, which goes on for a page out of view too. The page says what it reads
// whenever it connects (connection.mjs), for a solve that went on with nobody in
// the room (core/room.mjs, caughtUp).

const ASLEEP_MS = 5000; // it's read several times a second: a longer gap was the computer's
// Between two words from the room no further apart than this, the page was in it:
// it's let go after a minute of silence, when the room next looks
// (worker/room-object.mjs). Further apart, one of them may have waited for a
// phone to wake.
const KEPT_MS = 90_000;

/**
 * @param {object} [how]
 * @param {() => number} [how.now]
 * @param {boolean} [how.inView]
 * @param {number} [how.ms]  what it reads till the room has said
 */
export function createClock({ now = () => performance.now(), inView = true, ms = 0 } = {}) {
  let from = now(), running = false;      // when the room last said
  let unseen = 0;                         // ms out of view or asleep since then, that the room may not have counted
  let heardAt = from, before = 0;         // when it last said anything, and unseen then
  /** @type {number | null} */
  let hiddenAt = inView ? null : from;
  let looked = from;                      // when it was last read

  /** @param {number} t */
  function look(t) {
    if (hiddenAt === null && t - looked > ASLEEP_MS) unseen += t - looked;
    looked = t;
  }

  /** @param {boolean} cutOff */
  function read(cutOff) {
    const t = now();
    look(t);
    if (!running) return ms;
    return ms + t - from - (cutOff ? unseen + (hiddenAt === null ? 0 : t - hiddenAt) : 0);
  }

  return {
    read,
    get at() { return from; },
    /** @param {{ elapsedMs: number, running: boolean }} clock */
    set(clock) {
      ({ elapsedMs: ms, running } = clock);
      from = looked = heardAt = now();
      unseen = before = 0;
      if (hiddenAt !== null) hiddenAt = from;
    },
    // The room has said something, if not what its clock reads.
    heard() {
      const t = now();
      look(t);
      if (hiddenAt !== null) {
        unseen += t - hiddenAt;
        hiddenAt = t;
      }
      if (t - heardAt <= KEPT_MS) unseen = before;
      before = unseen;
      heardAt = t;
    },
    // Another tab has the room now.
    stop() {
      ms = read(true);
      running = false;
    },
    /** @param {boolean} yes */
    view(yes) {
      if (yes === (hiddenAt === null)) return;
      if (hiddenAt !== null) unseen += now() - hiddenAt;
      hiddenAt = yes ? null : now();
      looked = now();
    },
  };
}

// What this browser keeps of the room, for the home page's list (common.mjs,
// saveRoom): its progress, who's been there, and whether its results have been
// seen.

import { isAt, owners, saveRoom } from './common.mjs';
import { progressGrid } from '../core/grid.mjs';

/**
 * @import { PublicPuzzle } from '../core/format.mjs'
 * @import { Snapshot } from '../core/protocol.mjs'
 * @import { RoomRecord, Where } from './common.mjs'
 */

/**
 * @param {string} roomId
 * @param {PublicPuzzle} puzzle
 * @param {Where} where
 * @param {AbortSignal} signal
 */
export function createKeeper(roomId, { title, author, w, h, kind, daily, words }, where, signal) {
  /** @type {RoomRecord} */
  let saved = saveRoom(roomId, {
    title, author, w, h, kind, daily: daily ?? null, ...isAt(where), seenAt: Date.now(),
    ...(kind === 'acrostic' && { clues: words.filter((word) => word.dir === 'down').length }),
  });
  /** @type {number | null} */
  let shown = saved.doneShown ?? null;
  /** @type {Snapshot | null} */
  let last = null;

  // Each write rewrites the whole list (and redraws an open home page), so:
  // right away when the solve or the company changes, at most every 10 seconds
  // while the grid changes, every half minute otherwise, and when the page is
  // hidden.
  /** @param {Snapshot} s */
  function remember(s, now = false) {
    last = s;
    const grid = progressGrid(s.cells);
    const others = s.players.filter((p) => !p.you).map((p) => p.name);
    const company = [...new Set([...(saved.with ?? []), ...others])].slice(-6);
    const solvedAt = s.solved?.at ?? null;
    const news = !saved.grid || solvedAt !== (saved.solved?.at ?? null) || company.join('\n') !== (saved.with ?? []).join('\n');
    const due = Date.now() - saved.seenAt >= (grid === saved.grid ? 30_000 : 10_000);
    if (!now && !news && !due) return;
    saved = saveRoom(roomId, {
      grid, elapsedMs: s.clock.elapsedMs, paused: s.paused, solved: s.solved, with: company, seenAt: Date.now(),
      ...(s.solved?.players?.some((p) => p.you) && { played: true }),
      ...(s.solved && { own: owners(s.cells) }),
    });
  }
  // The list this page gives way to shows the board as it was left.
  addEventListener('pageswap', () => { if (last) remember(last, true); }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && last) remember(last, true);
  }, { signal });

  return {
    remember,
    // solved.at of the solve whose results this browser has shown. starting:
    // they're on their way, and not to be started again.
    get shown() { return shown; },
    // The room is gone, and there's no more to remember.
    stop() { last = null; },
    /** @param {number} at */
    starting(at) { shown = at; },
    /** @param {number} at */
    show(at) {
      shown = at;
      saved = saveRoom(roomId, { doneShown: at });
    },
  };
}

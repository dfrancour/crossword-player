// The room can't be reached, and never has been since the page opened: there's
// nothing to show but why. Some browsers and networks let pages through and block
// the WebSocket a room needs, so the page asks the room something over HTTP, which
// tells that from having no connection at all. The page goes on trying behind
// the dialog (connection.mjs), which goes when it gets in. Once it has been in,
// a connection that drops shows only in the top bar (notices.mjs), as the
// board's still there to type on.

import { report } from './report.mjs';

/** @import { Find } from './page.mjs' */

const LOOK_MS = 8000;   // the longest to wait for the room over HTTP
const TRYING_MS = 1500; // a press shows for this long, however soon it fails

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {string} how.roomId
 * @param {AbortSignal} how.signal
 * @param {() => void} how.dim  a dialog has come or gone (sheets.mjs)
 * @param {() => void} how.onRetry
 * @param {() => void} how.onGone  there's no such room
 */
export function createTrouble({ $, roomId, signal, dim, onRetry, onGone }) {
  const modal = $('trouble-modal'), again = /** @type {HTMLButtonElement} */ ($('trouble-again'));
  let looking = false, pressedAt = -Infinity;
  let round = 0; // one more each time it's over, so a late answer is let go

  /** @returns {Promise<'blocked' | 'gone' | 'down' | 'offline'>} */
  async function look() {
    try {
      const res = await fetch(`/api/room/${encodeURIComponent(roomId)}/summary`, { cache: 'no-store', signal: AbortSignal.timeout(LOOK_MS) });
      return res.ok ? 'blocked' : res.status === 404 ? 'gone' : 'down';
    } catch {
      return 'offline';
    }
  }

  again.addEventListener('click', () => {
    pressedAt = performance.now();
    again.disabled = true;
    again.textContent = 'Trying…';
    onRetry();
  });

  return {
    // One try is no news. times, why: connection.mjs, onFailed.
    /** @param {number} times @param {string} why */
    async failed(times, why) {
      if (times < 2 || looking) return;
      const now = round;
      looking = true;
      const found = await look();
      const wait = pressedAt + TRYING_MS - performance.now();
      if (wait > 0) await new Promise((r) => { setTimeout(r, wait); });
      looking = false;
      if (signal.aborted || now !== round) return;
      if (found === 'gone') return onGone();
      // How often this happens, and to which browsers, is in the logs.
      if (found === 'blocked') report(() => ({ message: `Socket blocked, HTTP fine (${why})`, stack: '' }));
      $('trouble-text').textContent = found === 'blocked' ? 'Can’t join.' : 'Can’t reach Palavered.';
      const more = { blocked: 'The WebSocket connection failed. Your browser or network may be blocking it. Try another browser or network.', offline: 'Check your connection.', down: '' }[found];
      $('trouble-more').textContent = more;
      $('trouble-more').hidden = !more;
      const pressed = again.disabled;
      again.disabled = false;
      again.textContent = 'Try again';
      if (modal.hidden) {
        modal.hidden = false;
        dim();
      } else if (pressed) again.focus(); // disabled, it lost it
    },

    // It's in, or there's no getting in.
    over() {
      round++;
      if (modal.hidden) return;
      modal.hidden = true;
      dim();
    },
  };
}

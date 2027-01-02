// The room's link, shared or copied, once there's a room for it to go to.

/**
 * @import { createNotices } from './notices.mjs'
 * @import { createSheets } from './sheets.mjs'
 * @import { Find } from './page.mjs'
 */

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {string} how.roomId
 * @param {ReturnType<typeof createNotices>['notify']} how.notify
 * @param {ReturnType<typeof createSheets>['confirm']} how.confirm
 * @param {() => true | Promise<boolean>} how.ready  whether there is, made now if it has to be
 */
export function createInvite({ $, roomId, notify, confirm, ready }) {
  const url = `${location.origin}/r/${roomId}`;
  // A phone's share sheet goes straight to a conversation, and can copy too.
  // On a computer, pasting is quicker, even where the browser has a sheet.
  const shares = 'share' in navigator && matchMedia('(pointer: coarse)').matches;

  // Returns whether it went, or its player thought better of it.
  async function give() {
    if (shares) {
      try {
        await navigator.share({ url });
        return true;
      } catch (err) {
        // Closed without sharing, or already up. Anything else, and it's copied.
        if (['AbortError', 'InvalidStateError'].includes(/** @type {DOMException} */ (err).name)) return true;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      notify('Link copied');
      return true;
    } catch {
      return false;
    }
  }

  async function invite() {
    const is = ready(), waited = is !== true;
    if (!await is || await give()) return;
    // A browser lets a page share or copy only just after a press, and making the
    // room took too long for that one, so there's another.
    if (waited && (!await confirm('Your invite link is ready.', { yes: shares ? 'Share' : 'Copy link' }) || await give())) return;
    prompt('Copy this link:', url);
  }

  $('lobby-invite').addEventListener('click', invite);
  $('invite-btn').addEventListener('click', invite);
  if (shares) {
    $('lobby-invite').textContent = 'Share';
    $('menu-invite').textContent = 'Share invite link';
    $('invite-btn').title = 'Share invite link';
    $('invite-btn').ariaLabel = 'Share invite link';
  }
  return invite;
}

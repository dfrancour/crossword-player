// The room's link, shared or copied.

/**
 * @import { createNotices } from './notices.mjs'
 * @import { Find } from './page.mjs'
 */

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {string} how.roomId
 * @param {ReturnType<typeof createNotices>['notify']} how.notify
 */
export function createInvite({ $, roomId, notify }) {
  const url = `${location.origin}/r/${roomId}`;
  // A phone's share sheet goes straight to a conversation, and can copy too.
  // On a computer, pasting is quicker, even where the browser has a sheet.
  const shares = 'share' in navigator && matchMedia('(pointer: coarse)').matches;

  async function invite() {
    if (shares) {
      try {
        return await navigator.share({ url });
      } catch (err) {
        // Closed without sharing, or already up. Anything else, and it's copied.
        if (['AbortError', 'InvalidStateError'].includes(/** @type {DOMException} */ (err).name)) return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      notify('Link copied');
    } catch {
      prompt('Copy this link:', url);
    }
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

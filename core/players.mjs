// What the pages need to know of a room's rules too: its players' colors and
// names, and its limits. Apart from the room itself (room.mjs), so that a page
// that only shows a player's color doesn't load all the rules of a solve.

// Who has played in a room, not who's in it now, so each keeps a color of
// their own for as long as the room lives.
export const MAX_PLAYERS = 8;
// Blue, orange, green, pink, cyan, wine, lime, indigo, the most distinct
// first. No purple or yellow: those mark a player's own word and square; nor
// red, which marks a wrong letter. These are only the players' ids, on the
// wire and in saved rooms, so they stay as they are: client/style.css has the
// colors that are drawn (--p0…--p7, and their tints).
export const COLORS = ['#0267c7', '#d05500', '#00713e', '#b72164', '#007f8a', '#713f11', '#769400', '#1d377b'];
export const NAME_MAX = 24; // characters
// How many edits one message can send again (resend in protocol.mjs).
export const RESEND_MOST = 100;

// Display names: letters, digits, spaces and a little punctuation.
/** @param {unknown} s */
export function cleanName(s) {
  return String(s ?? '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, NAME_MAX);
}

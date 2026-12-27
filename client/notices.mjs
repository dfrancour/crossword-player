// What just happened, over the top bar for a few seconds, with a dot in the
// color of the player it's about. It's one at a time: a new one takes the last
// one's place. While the connection is down, that stands there instead whenever
// there's nothing newer to say.

import { paint } from './common.mjs';

/**
 * @import { Find } from './page.mjs'
 * color: of the player it's about. chat: it's a message, and a press opens the
 * chat. playing: only true while the puzzle's on, so pausing takes it down. to:
 * the room a press goes to, whose title ends the text.
 * @typedef {{ color?: string | null, chat?: boolean, playing?: boolean, to?: { id: string, title: string } | null }} About
 * @typedef {About & { text: string, since: number }} Notice
 */

const SHOWN_MS = 3500;
const SETTLE_MS = 400; // one that has just come up under the finger isn't what they meant to press

/**
 * @param {Find} $
 * @param {{ onChat: () => void, onGo: (url: string) => void }} on  a press on a message, or on a way to another room
 */
export function createNotices($, { onChat, onGo }) {
  const el = $('notice'), words = /** @type {HTMLElement} */ (el.firstElementChild);
  /** @type {Notice | null} */
  let up = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let down = false; // the connection

  /** @param {string} text @param {About & { ms?: number }} [about] */
  function notify(text, { color = null, chat = false, playing = false, to = null, ms = SHOWN_MS } = {}) {
    up = { text, color, chat, playing, to, since: performance.now() };
    clearTimeout(timer);
    timer = setTimeout(hide, ms);
    $('announce').textContent = text;
    draw();
  }

  function hide() {
    clearTimeout(timer);
    up = null;
    draw();
  }

  function draw() {
    /** @type {About & { text: string } | null} */
    const n = up ?? (down ? { text: 'Reconnecting…' } : null);
    // On its way out it keeps its words (player.css).
    el.hidden = !n;
    if (!n) {
      $('announce').textContent = '';
      return;
    }
    el.classList.toggle('stay', !up);
    el.toggleAttribute('data-chat', !!n.chat);
    el.toggleAttribute('data-who', !!n.color);
    if (n.color) paint(el, n.color);
    words.textContent = n.text;
    // A press goes there, as from the chat (player.css).
    if (n.to) words.replaceChildren(n.text.slice(0, -n.to.title.length), Object.assign(document.createElement('u'), { textContent: n.to.title }));
    if (!up) $('announce').textContent = n.text;
  }

  // A message that's up opens the chat, or goes to the room it names; any
  // other notice goes. Typing goes on where it was.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', () => {
    if (!up) return;
    const { chat, to, since } = up;
    if (to && performance.now() - since < SETTLE_MS) return;
    if (chat) onChat();
    hide();
    if (to) onGo(`/r/${to.id}`);
  });

  return {
    notify,
    hide,
    get up() { return up; },
    /** @param {boolean} yes */
    offline(yes) {
      down = yes;
      draw();
    },
  };
}

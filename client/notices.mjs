// What just happened, over the top bar for a few seconds, with a dot in the
// color of the player it's about. It's one at a time: a new one takes the last
// one's place. While the connection is down, that stands there instead whenever
// there's nothing newer to say.

import { paint } from './common.mjs';

/**
 * @import { Find, Now } from './page.mjs'
 * @import { Chip, Place } from './refs.mjs'
 * color: of the player it's about. chat: it's a message, and a press opens the
 * chat. ping: it's a ping, and gives way to the next. playing: only true while the
 * puzzle's on, so pausing takes it down. to:
 * the room a press goes to, whose title ends the text. at: what on the board a
 * press goes to. parts: the text as it's shown, with chips for what it names, each
 * with its own way there.
 * @typedef {{ color?: string | null, chat?: boolean, ping?: boolean, playing?: boolean, to?: { id: string, title: string } | null, at?: Place | null, parts?: (string | Chip)[] | null }} About
 * @typedef {About & { text: string, since: number }} Notice
 */

const SHOWN_MS = 3500;
const PING_MS = 5000;
const AGAIN_MS = 3000; // since the last of the same: it's a new one
const SETTLE_MS = 400; // one that has just come up under the finger isn't what they meant to press
const NEAR = 11;       // px round a chip that a finger may land

/**
 * @param {Find} $
 * @param {Now} now
 * @param {{ onChat: () => void, onGo: (url: string) => void, onPlace: (at: Place) => void, onLate: (about: About) => void }} on  a press on a message, on a way to another room, or on something of the board. onLate: a ping that waited for the bar is up
 */
export function createNotices($, now, { onChat, onGo, onPlace, onLate }) {
  const el = $('notice'), words = /** @type {HTMLElement} */ (el.firstElementChild);
  /** @type {Notice | null} */
  let up = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let down = ''; // what to say of the connection, while there's none
  /** @type {Map<string, number>} */
  const pinged = new Map(); // what has been said to be, and when it last was
  /** @type {{ text: string, about: About, since: number } | null} */
  let waiting = null; // the last ping that found something else in the bar
  /** @type {{ el: HTMLElement, at: Place }[]} */
  let chips = [];

  /** @param {string} text @param {About & { ms?: number }} [about] */
  function notify(text, { color = null, chat = false, ping = false, playing = false, to = null, at = null, parts = null, ms = SHOWN_MS } = {}) {
    up = { text, color, chat, ping, playing, to, at, parts, since: performance.now() };
    clearTimeout(timer);
    timer = setTimeout(next, ms);
    $('announce').textContent = text;
    draw();
  }

  // A ping, which can come again and again, and from several at once. It's said
  // once, however often it comes, and not again till it has stopped, so it leaves
  // the bar to what's under it. It takes the place of another ping, and waits for
  // anything else to go.
  /** @param {string} text @param {About} about */
  function ping(text, about) {
    const t = performance.now();
    for (const [was, at] of pinged) if (t - at >= AGAIN_MS) pinged.delete(was);
    if (pinged.has(text)) pinged.set(text, t);
    else if (up && !up.ping) waiting = { text, about, since: t };
    else sayPing(text, about);
  }
  /** @param {string} text @param {About} about */
  function sayPing(text, about) {
    waiting = null;
    pinged.set(text, performance.now());
    notify(text, { ...about, ping: true, playing: true, ms: PING_MS });
  }

  // The bar is free: for a ping that waited, if it's still news.
  function next() {
    const was = waiting;
    hide();
    if (!was || !now.lit || performance.now() - was.since > PING_MS) return;
    sayPing(was.text, was.about);
    onLate(was.about);
  }

  function hide() {
    clearTimeout(timer);
    up = waiting = null;
    draw();
  }

  function draw() {
    /** @type {About & { text: string } | null} */
    const n = up ?? (down ? { text: down } : null);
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
    // As they are in the chat (player.css): only words while the clues are hidden.
    chips = [];
    words.replaceChildren(...((now.lit && n.parts) || [n.text]).map((part) => {
      if (typeof part === 'string') return part;
      const chip = Object.assign(document.createElement('span'), { className: 'ref', textContent: part.says });
      chips.push({ el: chip, at: part.at });
      return chip;
    }));
    if (n.to) words.replaceChildren(n.text.slice(0, -n.to.title.length), Object.assign(document.createElement('u'), { textContent: n.to.title }));
    if (!up) $('announce').textContent = n.text;
  }

  // The chip pressed, or the nearest of those a finger may have meant. The lines
  // are closer than a finger is wide, and what's past the last isn't there to press.
  /** @param {number} x @param {number} y */
  function chipAt(x, y) {
    const { bottom } = words.getBoundingClientRect();
    let best = null, least = Infinity;
    for (const { el, at } of chips) {
      const r = el.getBoundingClientRect(), dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), far = Math.hypot(dx, dy);
      if (r.top < bottom && dx < NEAR / 2 && dy < NEAR && far < least) [best, least] = [at, far];
    }
    return best;
  }

  // A chip goes to what it names. Elsewhere, a message that's up opens the chat,
  // or goes to the room it names, a ping, a check or a reveal goes where its chip
  // does, and any other notice goes. Typing goes on where it was.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', ({ clientX: x, clientY: y }) => {
    if (!up) return;
    const { chat, to, since } = up, at = chipAt(x, y) ?? up.at;
    if ((to || at) && performance.now() - since < SETTLE_MS) return;
    if (chat && !at) onChat();
    next();
    if (to) onGo(`/r/${to.id}`);
    if (at) onPlace(at);
  });

  return {
    notify,
    ping,
    hide,
    // The clues have been hidden, or are back.
    redraw() { if (up) draw(); },
    get up() { return up; },
    /** @param {string} text  '' once it's back */
    offline(text) {
      if (text === down) return;
      down = text;
      draw();
    },
  };
}

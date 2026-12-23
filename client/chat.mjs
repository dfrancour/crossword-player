// The chat: its messages, the clues they name, what's unread, and where it
// stands. Beside the board it opens under the clues, part of the page: nothing
// dims and the grid still takes the keys. Elsewhere, and in the lobby, it's a
// sheet over the page, as the phone's clues are; on a tablet too, where the
// keys have that room.

import { paint } from './common.mjs';
import { parseRefs } from './refs.mjs';

/**
 * @import { Dir } from '../core/format.mjs'
 * @import { ChatMessage } from '../core/protocol.mjs'
 * @import { createNotices } from './notices.mjs'
 * @import { Find, Now } from './page.mjs'
 * @import { Naming } from './refs.mjs'
 * @import { createSheets } from './sheets.mjs'
 */

const GLOWS = 4; // words lit by one message: one naming half the puzzle doesn't light half the board

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {AbortSignal} how.signal
 * @param {Now} how.now
 * @param {ReturnType<typeof createSheets>} how.sheets
 * @param {ReturnType<typeof createNotices>} how.notices
 * @param {Naming} how.naming  how a message names one of this puzzle's clues (kinds.mjs)
 * @param {(num: string, dir: Dir) => number | undefined} how.find  a clue's word, by its number
 * @param {(word: number, color: string | null) => void} how.onNamed  a message just in names a clue
 * @param {(word: number) => void} how.onPick  a clue named in a message has been pressed
 * @param {(text: string) => boolean} how.say  sends a message, if it can go
 * @param {(open: boolean) => void} how.onPlaced  open: under the clues, taking their lower part
 * @param {() => void} how.focus  gives the grid the keys
 */
export function createChat({ $, body, signal, now, sheets, notices, naming, find, onNamed, onPick, say, onPlaced, focus }) {
  const sheet = $('chat-sheet'), log = $('chat-log'), button = $('chat-btn');
  const input = /** @type {HTMLInputElement} */ ($('chat-input'));
  const side = matchMedia('(min-width: 900px) and (min-height: 501px) and (pointer: fine)');
  /** @type {{ m: ChatMessage, text: HTMLElement }[]} */
  let rows = []; // each message shown, and the element its text is in
  let unread = 0;

  const docked = () => sheet.classList.contains('docked');

  // Puts the chat where it belongs for the window and what's on, open or not.
  // Moving it keeps what was being typed, and the cursor in it.
  function place() {
    const dock = side.matches && !!now.snap?.started;
    if (dock !== docked()) {
      const typing = document.activeElement === input;
      sheet.classList.toggle('docked', dock);
      if (dock) $('kbd').before(sheet);
      else $('scrim').before(sheet);
      if (typing) input.focus({ preventScroll: true });
      log.scrollTop = log.scrollHeight;
      sheets.dim();
    }
    const open = dock && !sheet.hidden;
    body.toggleAttribute('data-chat', open);
    onPlaced(open);
    if (dock) button.setAttribute('aria-expanded', String(open));
    else button.removeAttribute('aria-expanded');
  }

  function open() {
    sheets.open('chat-sheet', () => {
      // The messages are right there now.
      if (notices.up?.chat) notices.hide();
      unread = 0;
      drawUnread();
      place();
      log.scrollTop = log.scrollHeight;
      if (!matchMedia('(pointer: coarse)').matches) input.focus();
    });
  }

  function close() {
    sheet.hidden = true;
    place();
    sheets.close();
    focus();
  }

  // live: said just now. What was said before this page came in is only listed.
  /** @param {ChatMessage} m @param {boolean} live */
  function add(m, live) {
    const div = document.createElement('div');
    div.className = 'm';
    const b = document.createElement('b');
    paint(b, m.color || 'inherit');
    b.textContent = m.name;
    const text = document.createElement('span');
    const t = document.createElement('time');
    t.textContent = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    div.append(b, text, t);
    const named = drawText({ m, text });
    rows.push({ m, text });
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(div);
    if (atBottom) log.scrollTop = log.scrollHeight;
    if (!live) return;
    for (const word of [...named].slice(0, GLOWS)) onNamed(word, m.color);
    const line = `${m.name}${m.to ? '' : ':'} ${m.text}`;
    if (sheet.hidden) {
      unread++;
      drawUnread();
      notices.notify(line, { color: m.color, chat: !m.to, ...(m.to && { to: m.to, ms: 8000 }) });
    } else if (m.name !== now.name || m.color !== now.color) $('announce').textContent = line;
  }

  // A message's text, with the clues it names as buttons. Those are only words
  // while the clues are hidden: that the puzzle has a 14A is for later. Returns
  // the words named.
  /** @param {{ m: ChatMessage, text: HTMLElement }} row */
  function drawText({ m, text }) {
    /** @type {Set<number>} */
    const named = new Set();
    // From the room: they've opened another, and here's the way.
    if (m.to) {
      const a = document.createElement('a');
      a.href = `/r/${m.to.id}`;
      a.textContent = m.to.title;
      text.replaceChildren('opened ', a);
      return named;
    }
    const parts = now.lit ? parseRefs(m.text, find, naming) : [m.text];
    text.replaceChildren(...parts.map((part) => {
      if (typeof part === 'string') return document.createTextNode(part);
      named.add(part.word);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ref';
      b.dataset.word = String(part.word);
      b.textContent = part.text;
      return b;
    }));
    return named;
  }

  // A dot on the chat button; the count is for screen readers.
  function drawUnread() {
    $('unread').hidden = unread === 0;
    button.setAttribute('aria-label', unread ? `Chat, ${unread} unread` : 'Chat');
  }

  button.addEventListener('click', () => {
    if (docked() && !sheet.hidden) close();
    else open();
  });
  side.addEventListener('change', place, { signal });
  log.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-word]'));
    if (b && now.lit) onPick(Number(b.dataset.word));
  });
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text && say(text)) input.value = '';
  });
  // Every sheet's close button, the clues' too.
  for (const b of body.querySelectorAll('[data-close]')) b.addEventListener('click', () => (b.closest('.docked') ? close() : sheets.close()));

  return {
    open,
    place,
    // One just said.
    /** @param {ChatMessage} m */
    add(m) { add(m, true); },
    // All there was before this page came in.
    /** @param {ChatMessage[]} messages */
    history(messages) {
      log.replaceChildren();
      rows = [];
      for (const m of messages) add(m, false);
    },
    // The clues have been hidden, or are back.
    redraw() { rows.forEach(drawText); },
    // One said too soon after the last, handed back.
    /** @param {string} text */
    handBack(text) {
      if (!input.value) input.value = text;
      notices.notify('Not sent: wait a moment between messages.');
    },
  };
}

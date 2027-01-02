// The chat: its messages, the clues they name, what's unread, and where it
// stands. Beside the board it opens under the clues, part of the page: nothing
// dims and the grid still takes the keys. Elsewhere, and in the lobby, it's a
// sheet over the page, as the phone's clues are; on a tablet too, where the
// keys have that room.

import { paint } from './common.mjs';
import { setHidden, setText } from './page.mjs';
import { parseRefs } from './refs.mjs';
import { cleanChat } from '../core/players.mjs';

/**
 * @import { Dir, Word } from '../core/format.mjs'
 * @import { ChatMessage } from '../core/protocol.mjs'
 * @import { createNotices } from './notices.mjs'
 * @import { Find, Now } from './page.mjs'
 * @import { Chip, Naming, Place } from './refs.mjs'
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
 * @param {() => string} how.here  the player's clue, as a message names it
 * @param {(words: Word[], color: string | null) => void} how.onNamed  what a message just in names
 * @param {(at: Place) => void} how.onGo       something a message names has been pressed
 * @param {(word: number) => Word} how.wordAt
 * @param {(text: string) => boolean} how.say  sends a message, if it can go
 * @param {(open: boolean) => void} how.onPlaced  open: under the clues, taking their lower part
 * @param {() => void} how.focus  gives the grid the keys
 */
export function createChat({ $, body, signal, now, sheets, notices, naming, find, here, onNamed, onGo, say, onPlaced, wordAt, focus }) {
  const sheet = $('chat-sheet'), log = $('chat-log'), button = $('chat-btn');
  const input = /** @type {HTMLInputElement} */ ($('chat-input'));
  const side = matchMedia('(min-width: 900px) and (min-height: 501px) and (pointer: fine)');
  /** @type {{ m: ChatMessage, text: HTMLElement }[]} */
  let rows = []; // each message shown, and the element its text is in
  let unread = 0;
  /** @type {string[]} */
  let sent = []; // what the player has said and the room hasn't yet
  const tag = $('chat-tag');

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
    drawText({ m, text });
    rows.push({ m, text });
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(div);
    if (atBottom) log.scrollTop = log.scrollHeight;
    if (!live) return;
    const from = `${m.name}${m.to ? '' : ':'} `, parts = [from, ...partsOf(m)];
    const line = m.to ? from + m.text : parts.map((part) => (typeof part === 'string' ? part : part.says)).join('');
    if (sheet.hidden) {
      unread++;
      drawUnread();
      notices.notify(line, { color: m.color, chat: !m.to, ...(m.to ? { to: m.to, ms: 8000 } : { parts }) });
    } else if (m.name !== now.name || m.color !== now.color) $('announce').textContent = line;
    // Once it's said, as that may be what lights. Each once, however often it's named.
    const named = [...new Set(refsOf(m).flatMap((part) => (typeof part === 'string' ? [] : [wordAt(part.word)])))];
    if (named.length) onNamed(named.slice(0, GLOWS), m.color);
  }

  // What a message says, with a chip for each clue it names. Those are only words
  // while the clues are hidden: that the puzzle has a 14A is for later.
  /** @param {ChatMessage} m @returns {(string | Chip)[]} */
  function partsOf(m) {
    return refsOf(m).map((part) => {
      if (typeof part === 'string') return part;
      const { cells: [[x, y]], dir } = wordAt(part.word);
      return { at: { x, y, dir }, says: part.text };
    });
  }
  /** @param {ChatMessage} m */
  const refsOf = (m) => (now.lit && !m.to ? parseRefs(m.text, find, naming) : [m.text]);

  /** @param {{ m: ChatMessage, text: HTMLElement }} row */
  function drawText({ m, text }) {
    // From the room: they've opened another, and here's the way.
    if (m.to) {
      const a = document.createElement('a');
      a.href = `/r/${m.to.id}`;
      a.textContent = m.to.title;
      text.replaceChildren('opened ', a);
      return;
    }
    text.replaceChildren(...partsOf(m).map((part) => {
      if (typeof part === 'string') return part;
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'ref', textContent: part.says });
      b.addEventListener('click', () => { if (now.lit) onGo(part.at); });
      return b;
    }));
  }

  // In the field, the name of the clue the player is on: a press writes it.
  function drawTag() {
    const name = now.lit ? here() : '';
    setHidden(tag, !name);
    if (!name) return;
    setText(tag, name);
    tag.setAttribute('aria-label', `Write ${name}`);
  }
  // At the cursor, apart from the words beside it, but not from a bracket or a
  // quotation mark that opens.
  function write() {
    const name = here(), { value } = input, from = input.selectionStart ?? value.length, to = input.selectionEnd ?? from;
    const text = `${/[^\s\p{Ps}\p{Pi}]$/u.test(value.slice(0, from)) ? ' ' : ''}${name}${/^\s/.test(value.slice(to)) ? '' : ' '}`;
    if (name && value.length - (to - from) + text.length <= input.maxLength) input.setRangeText(text, from, to, 'end');
    input.focus();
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
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = cleanChat(input.value);
    if (!text || !say(text)) return;
    input.value = '';
    sent.push(text);
  });
  tag.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the keys
  tag.addEventListener('click', write);
  // Every sheet's close button, the clues' too.
  for (const b of body.querySelectorAll('[data-close]')) b.addEventListener('click', () => (b.closest('.docked') ? close() : sheets.close()));

  /** @param {string} text @param {string} why */
  function giveBack(text, why) {
    if (!input.value) input.value = text.slice(0, input.maxLength);
    notices.notify(why);
  }

  return {
    open,
    place,
    // One just said.
    /** @param {ChatMessage} m */
    add(m) {
      if (m.color === now.color && sent.includes(m.text)) sent.splice(sent.indexOf(m.text), 1);
      add(m, true);
    },
    // All there was before this page came in.
    /** @param {ChatMessage[]} messages */
    history(messages) {
      // Said as the connection went, so the room may not have it.
      const before = Math.max(0, ...rows.map(({ m }) => m.at));
      const lost = sent.filter((text) => !messages.some((m) => m.at > before && m.color === now.color && m.text === text)).join(' ');
      sent = [];
      log.replaceChildren();
      rows = [];
      for (const m of messages) add(m, false);
      if (lost) giveBack(lost, 'Not sent: the connection dropped.');
    },
    // With each draw: the player may have moved.
    draw: drawTag,
    // The clues have been hidden, or are back.
    redraw() { rows.forEach(drawText); },
    // One said too soon after the last, handed back.
    /** @param {string} text */
    handBack(text) {
      sent = sent.filter((was) => was !== text);
      giveBack(text, 'Not sent: wait a moment between messages.');
    },
  };
}

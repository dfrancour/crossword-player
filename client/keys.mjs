// What the player types with: the keyboard, the phone's own through a hidden
// input over the grid, and the keys drawn on the page for touch screens. This
// says which key does what; what that does to the grid is cursor.mjs's.

/**
 * @import { Find } from './page.mjs'
 * @typedef {object} Typing
 * @property {(ch: string) => void} letter
 * @property {() => void} back
 * @property {() => void} clear
 * @property {(dx: number, dy: number) => void} arrow
 * @property {(delta: number) => void} next   to the next clue or word, or with -1 the last
 * @property {() => void} turn                switches direction
 * @property {() => void} rebus               starts or finishes several letters in one square
 */

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {boolean} how.turns  whether the keys on the page have one to switch direction, in place of the rebus one
 * @param {AbortSignal} how.signal
 * @param {() => boolean} how.playing  whether the grid is there to be typed in
 * @param {() => boolean} how.busy     whether the keys are for something else
 * @param {() => boolean} how.inRebus
 * @param {Typing} how.on
 * @param {() => void} how.onPing      a ping of the player's word
 * @param {() => void} how.onKey       a key did something
 */
export function createKeys({ $, turns, signal, playing, busy, inRebus, on, onPing, onKey }) {
  const entry = /** @type {HTMLInputElement} */ ($('entry')), pad = $('kbd');

  // Not while the on-screen keyboard is up: the phone's own would open too.
  function focus() {
    if (!pad.hidden || busy()) return;
    entry.focus({ preventScroll: true });
  }

  /** @param {KeyboardEvent} e */
  function press(e) {
    const at = /** @type {Element} */ (e.target);
    if (at !== entry && at.closest?.('input, textarea')) return;
    if (busy() || !playing()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    if (/^[a-zA-Z0-9]$/.test(k)) on.letter(k.toUpperCase());
    else if (k === 'Backspace') on.back();
    else if (k === 'Delete') on.clear();
    else if (k === 'ArrowLeft') on.arrow(-1, 0);
    else if (k === 'ArrowRight') on.arrow(1, 0);
    else if (k === 'ArrowUp') on.arrow(0, -1);
    else if (k === 'ArrowDown') on.arrow(0, 1);
    else if (k === 'Tab') on.next(e.shiftKey ? -1 : 1);
    else if (k === 'Enter') { if (inRebus()) on.rebus(); else on.next(1); }
    else if (k === ' ') on.turn();
    else if (k === 'Escape' || k === 'Insert') on.rebus();
    else if (k === '.') { if (!e.repeat) onPing(); } // once a press, however long
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    onKey();
  }

  // Letters and digits type, with accents dropped; a space switches direction.
  /** @param {string} text */
  function type(text) {
    if (busy() || !playing()) return;
    for (const ch of text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()) {
      if (/^[A-Z0-9]$/.test(ch)) on.letter(ch);
      else if (ch === ' ') on.turn();
    }
  }

  // Keys go to the entry input when it has focus. From anywhere else they
  // still reach the grid, except Tab, Enter and Space on a button or link,
  // which keep their usual jobs so the page can be used from the keyboard.
  entry.addEventListener('keydown', press);
  window.addEventListener('keydown', (e) => {
    const at = /** @type {Element} */ (e.target);
    if (at === entry) return;
    if (['Tab', 'Enter', ' '].includes(e.key) && at.closest?.('button, a, summary, [tabindex]')) return;
    press(e);
    if (e.defaultPrevented) focus();
  }, { signal });

  // Text that arrives without a keydown the player can use: phone keyboards,
  // input methods, dictation, paste.
  entry.addEventListener('beforeinput', (e) => {
    if (e.inputType.startsWith('delete')) {
      e.preventDefault();
      on.back();
    } else if (['insertText', 'insertReplacementText', 'insertFromPaste'].includes(e.inputType)) {
      e.preventDefault();
      type(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    }
  });

  // Composition (input methods, some phone keyboards) can't be cancelled, so
  // it lands in the input; take it out once it's finished.
  const landed = (/** @type {Event} */ e) => {
    if (/** @type {InputEvent} */ (e).isComposing) return;
    type(entry.value);
    entry.value = '';
  };
  entry.addEventListener('input', landed);
  entry.addEventListener('compositionend', landed);

  // The on-screen keyboard is for touch screens, and only those.
  for (const r of ['QWERTYUIOP', 'ASDFGHJKL', '*ZXCVBNM<']) {
    const row = document.createElement('div');
    row.className = 'kbd-row';
    for (const ch of r) {
      const b = document.createElement('button');
      b.type = 'button';
      if (ch === '*') { b.textContent = 'Rebus'; b.className = 'wide'; b.dataset.key = turns ? 'turn' : 'rebus'; b.id = 'mode-key'; }
      else if (ch === '<') { b.textContent = '⌫'; b.className = 'wide'; b.dataset.key = 'back'; b.setAttribute('aria-label', 'Backspace'); }
      else { b.textContent = ch; b.dataset.key = ch; }
      row.append(b);
    }
    pad.append(row);
  }
  // pointerdown keeps focus where it is and avoids the 300ms tap delay.
  pad.addEventListener('pointerdown', (e) => {
    const k = /** @type {Element} */ (e.target).closest('button')?.dataset.key;
    if (!k) return;
    e.preventDefault();
    if (k === 'back') on.back();
    else if (k === 'rebus') on.rebus();
    else if (k === 'turn') on.turn();
    else on.letter(k);
  });
  pad.hidden = !matchMedia('(pointer: coarse)').matches;

  return { focus };
}

// What opens over the page: the sheets (the clues on a phone, the chat where it
// isn't docked) and the dialogs, and the dimming behind them.

/** @import { Find } from './page.mjs' */

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {AbortSignal} how.signal
 * @param {() => boolean} how.naming  whether a name is being written, which has the keys too
 */
export function createSheets({ $, body, signal, naming }) {
  /** @param {string} q @returns {HTMLElement[]} */
  const all = (q) => [...body.querySelectorAll(q)].map((el) => /** @type {HTMLElement} */ (el));

  // Whether something over the page has the keys.
  const over = () => all('.modal, .sheet:not(.docked)').some((m) => !m.hidden);

  // Dims the page behind a sheet or a dialog, and behind a dialog the chat too,
  // which otherwise stands above the dimming.
  function dim() {
    const top = all('.modal').filter((m) => !m.hidden).at(-1) ?? null;
    $('scrim').classList.toggle('over', !!top);
    $('scrim').hidden = !over();
    keepTo(top);
  }

  /** @type {HTMLElement | null} */
  let dialog = null;            // the one that's up
  /** @type {Element | null} */
  let before = null;            // what had the focus when it came

  // While a dialog is up nothing behind it can be reached, by Tab or a screen
  // reader either. The focus goes to its first button, the one that changes
  // nothing if there's a choice, or to the one it has marked, and back to where it
  // was afterwards.
  /** @param {HTMLElement | null} top */
  function keepTo(top) {
    if (top && !dialog) before = document.activeElement;
    for (const el of all('.app, .sheet, .plate, .modal')) el.inert = !!top && el !== top;
    if (top === dialog) return;
    dialog = top;
    const to = /** @type {HTMLElement | null} */ (top ? top.querySelector('[data-focus]:not([hidden])') ?? top.querySelector('button, a') : before);
    if (to?.getClientRects().length) to.focus({ preventScroll: true });
    if (!top) before = null;
  }

  // Those over the page: chat under the clues stays until it's closed itself.
  function close() {
    for (const sheet of all('.sheet:not(.docked)')) sheet.hidden = true;
    dim();
  }

  // Under a dialog, the chat stays: the dialog was asked from it.
  $('scrim').addEventListener('click', () => { if (!$('scrim').classList.contains('over')) close(); });

  return {
    dim,
    close,
    // Whether the keys are for something other than the grid.
    get busy() { return naming() || over(); },

    // Opens a sheet over the page, in place of any that's there. shown: once
    // it's there, before the page behind dims.
    /** @param {string} id */
    open(id, shown = () => {}) {
      close();
      $(id).hidden = false;
      shown();
      dim();
    },

    // more: what it would do, under the question. yes: the button's label, which
    // says what it does. danger: there's no going back.
    /**
     * @param {string} text
     * @param {{ more?: string, yes: string, danger?: boolean }} how
     * @returns {Promise<boolean>}
     */
    confirm(text, { more = '', yes, danger = false }) {
      return new Promise((resolve) => {
        $('confirm-text').textContent = text;
        $('confirm-more').textContent = more;
        $('confirm-more').hidden = !more;
        $('confirm-yes').textContent = yes;
        $('confirm-yes').classList.toggle('danger', danger);
        $('confirm-modal').hidden = false;
        dim();
        const done = (/** @type {boolean} */ v) => {
          $('confirm-modal').hidden = true;
          dim();
          $('confirm-yes').onclick = $('confirm-no').onclick = null;
          resolve(v);
        };
        signal.addEventListener('abort', () => resolve(false), { once: true }); // left with the question up
        $('confirm-yes').onclick = () => done(true);
        $('confirm-no').onclick = () => done(false);
      });
    },
  };
}

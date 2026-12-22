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
    $('scrim').classList.toggle('over', all('.modal').some((m) => !m.hidden));
    $('scrim').hidden = !over();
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

// The player's two menus: Help, to check and reveal, and More.

import { applyTheme, store } from './common.mjs';

/**
 * @import { Scope } from '../core/protocol.mjs'
 * @import { Find } from './page.mjs'
 * @import { createSheets } from './sheets.mjs'
 * @typedef {Scope['scope']} HelpScope
 */

/** @type {Record<string, string>} */
const NEXT_THEME = { system: 'light', light: 'dark', dark: 'system' };
const cap = (/** @type {string} */ s) => s[0].toUpperCase() + s.slice(1);

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {AbortSignal} how.signal
 * @param {string} how.roomId
 * @param {Pick<ReturnType<typeof createSheets>, 'confirm'>} how.sheets
 * @param {(scope: HelpScope) => boolean} how.pointless  whether there's nothing for a check to look at
 * @param {() => void} how.onPointless
 * @param {Record<string, (scope: HelpScope) => void>} how.acts  what each item does, by its data-act: all but the theme
 * @param {() => void} how.onTheme
 * @param {(e: Event) => void} how.onDownload
 */
export function createMenus({ $, body, signal, roomId, sheets, pointless, onPointless, acts, onTheme, onDownload }) {
  const menus = /** @type {HTMLElement[]} */ ([...body.querySelectorAll('.menu')]);
  const openerOf = (/** @type {HTMLElement} */ menu) => /** @type {HTMLElement} */ (body.querySelector(`[data-menu="${menu.id}"]`));

  // A press opens or closes one, and a press anywhere else closes them.
  document.addEventListener('click', (e) => {
    const at = /** @type {Element} */ (e.target);
    const opener = /** @type {HTMLElement | null} */ (at.closest('[data-menu]'));
    for (const m of menus) {
      if (opener && m.id === opener.dataset.menu) m.hidden = !m.hidden;
      else if (!m.contains(at)) m.hidden = true;
      openerOf(m).setAttribute('aria-expanded', String(!m.hidden));
    }
  }, { signal });

  let theme = store.get('theme', 'system');
  $('theme-name').textContent = cap(theme);

  function turnTheme() {
    theme = NEXT_THEME[theme];
    store.set('theme', theme);
    $('theme-name').textContent = cap(theme);
    applyTheme(theme);
    onTheme();
  }

  const download = /** @type {HTMLAnchorElement} */ ($('download'));
  download.href = `/api/room/${encodeURIComponent(roomId)}/ipuz`;
  download.addEventListener('click', (e) => { $('more-menu').hidden = true; onDownload(e); });

  for (const b of /** @type {NodeListOf<HTMLElement>} */ (body.querySelectorAll('.menu [data-act]'))) {
    b.addEventListener('click', async (e) => {
      const menu = /** @type {HTMLElement} */ (b.closest('.menu'));
      menu.hidden = true;
      if (b.hasAttribute('aria-disabled')) return; // from the keyboard: the bar says why
      const { act = '', confirm, confirmMore, confirmYes = '' } = b.dataset;
      if (act === 'check' && pointless(scope)) return onPointless();
      const asked = scope; // which can be changed with the question up
      // Pressed from the keyboard, which comes back here from the question.
      if (confirm && !e.detail) openerOf(menu).focus();
      if (confirm && !(await sheets.confirm(confirm, { more: confirmMore, yes: confirmYes, danger: b.classList.contains('danger') }))) return;
      if (act === 'theme') turnTheme();
      else acts[act]?.(asked);
    });
  }

  // Phones have no room for Help in the bar: it's in the More menu there.
  const narrow = matchMedia('(max-width: 559px)');
  const placeHelp = () => $(narrow.matches ? 'help-narrow' : 'help-menu').append($('help'));
  narrow.addEventListener('change', placeHelp, { signal });
  placeHelp();

  // Check and Reveal share one Square / Word / Puzzle picker. It isn't
  // remembered: every page starts on Word, so a whole-puzzle choice from another
  // day can't check everyone's grid.
  /** @type {HelpScope} */
  let scope = 'word';
  const setScope = (/** @type {HelpScope} */ to) => {
    scope = to;
    /** @type {HTMLInputElement} */ (body.querySelector(`[name="scope"][value="${scope}"]`)).checked = true;
    const check = $('check-btn'), reveal = $('reveal-btn');
    for (const b of [check, reveal]) b.setAttribute('aria-label', `${b.textContent} ${scope}`);
    // The whole puzzle changes everyone's grid, so both ask first.
    const all = scope === 'puzzle';
    reveal.classList.toggle('danger', all);
    if (all) {
      check.dataset.confirm = 'Check the whole puzzle for everyone?';
      reveal.dataset.confirm = 'Reveal the whole puzzle for everyone?';
    } else {
      delete check.dataset.confirm;
      delete reveal.dataset.confirm;
    }
  };
  for (const r of /** @type {NodeListOf<HTMLInputElement>} */ (body.querySelectorAll('[name="scope"]'))) {
    r.addEventListener('change', () => setScope(/** @type {HelpScope} */ (r.value)));
  }
  setScope(scope);

  return {
    get open() { return menus.some((m) => !m.hidden); },
    close() {
      for (const m of menus) {
        if (m.hidden) continue;
        m.hidden = true;
        openerOf(m).setAttribute('aria-expanded', 'false');
        if (m.contains(document.activeElement)) openerOf(m).focus();
      }
    },
  };
}

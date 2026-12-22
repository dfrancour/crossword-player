// Crossword player. The server owns the answers; this page renders the shared
// state, applies the player's own typing optimistically, and sends intents.

import { applyTheme, fmtTime, fullSize, initials, noteRecords, owners, paint, playerId, recentScores, saveRoom, store } from './common.mjs';
import { boardDrawn } from './arrive.mjs';
import { KINDS, badgeSays } from '../core/badges.mjs';
import { isLocked as lockedSquare, progressGrid } from '../core/grid.mjs';
import { applyOp, createEdits } from './edits.mjs';
import { fitBoard } from './fit.mjs';
import { createFx } from './fx.mjs';
import { clearGlows, glow } from './glow.mjs';
import { createLobby, deal } from './lobby.mjs';
import { lose } from './lost.mjs';
import { createNameplate } from './nameplate.mjs';
import * as nav from './nav.mjs';
import { createPause } from './pause.mjs';
import { parseRefs } from './refs.mjs';
import { replayTurns } from './replay.mjs';
import * as call from './call.mjs';
import { voice } from './call.mjs';
import { begin, finder, go } from './visit.mjs';

// The room's page, while it's up (visit.mjs).
export function show(signal) {
  // What goes over the socket (core/protocol.mjs). This file isn't
  // type-checked yet, so the types are for reading.
  /** @import { ClientMessage, ServerMessage } from '../core/protocol.mjs' */

  const { body } = document;     // this page's: another takes its place (visit.mjs)
  const $ = finder(signal);

  const roomId = location.pathname.split('/').pop();
  const MAX_PLAYERS = 8;        // as in core/room.mjs
  const inviteUrl = `${location.origin}/r/${roomId}`;

  let P = null;                 // puzzle (no answers)
  let B = null;                 // P indexed for moving around (nav.mjs)
  let wordAt = null;            // wordAt[dir][y][x] -> word index or -1
  let numAt = null;             // numAt[y][x] -> clue number or ''
  let cellEls = [];             // cellEls[y][x] -> { el, n, v }
  let refs = new Map();         // "14 across" -> word index, for clues named in chat
  let clueEls = new Map();      // word index -> [li in main list, li in sheet]
  let flagEls = new Map();      // player -> badge riding on their cursor
  let wordEls = new Map();      // player -> outline around the word they're in
  let hereEls = new Map();      // player -> badges by the clue they're on, in the main list and the sheet
  let tileEl = null;            // the player's own square: the yellow tile
  let offEls = new Map();       // player -> badge on the edge of the view, while they're out of it

  let snap = null;              // last server snapshot
  let letters = null;           // every letter of the solve, for its replay, once the room sends them
  let cells = null;             // snapshot + this player's edits still waiting for their ack
  const edits = createEdits();  // those edits (edits.mjs)
  let unsent = [];              // edits made since the last flush()
  let cursorDue = false;        // the cursor moved since it was last sent
  let flushDue = false;
  let myName = store.get('name', '');
  let myColor = null;
  let cur = { x: 0, y: 0, dir: 'across' };
  let rebus = null;             // buffer while entering a multi-letter square
  let ws = null;
  let retryMs = 1000;
  let clock = { ms: 0, at: performance.now(), running: false };
  let unread = 0;
  let deletedBy = null;         // who deleted the room (true: this player), told just before the socket closes
  let doneShownFor = null;      // solved.at of the solve whose summary this browser has shown
  let saved = null;             // what was last written to this browser's list of rooms
  let failed = false;           // an error dialog is up, with no room behind it

  const settings = {
    // What Check and Reveal act on. Not remembered: every page starts on Word,
    // so a whole-puzzle choice from another day can't check everyone's grid.
    scope: 'word',
    theme: store.get('theme', 'system'),
  };

  const lobby = createLobby($('stage'), (peer, i) => poke({ peer, i }));
  const plate = createNameplate();
  const fx = createFx($('board'), signal); // what draws the board's big moments
  const pause = createPause({
    board: $('board'), scroller: $('board-scroll'), fx,
    onResume: () => { sendAction({ t: 'resume' }); focusEntry(); },
    onPress: (x, y) => poke({ x, y }),
  });

  call.enter({
    id: roomId,
    title: () => P?.title ?? '',
    name: () => myName,
    send: (msg) => send(msg),
    onChange: () => renderVoice(),
    askListenOnly: () => confirmBox('Your microphone isn’t available. Join voice to listen only?', { yes: 'Listen only' }),
    notice: (text, about) => notify(text, { color: about && colorOf(about) }),
  }, signal);

  // ---------- boot ----------

  const GONE = 'This room doesn’t exist or has expired.';

  applyTheme(settings.theme);
  init().catch((e) => signal.aborted || showError(e.message || 'Something went wrong loading this puzzle.'));

  async function init() {
    // Nothing of the room but its title, until they have a name to be in it with.
    body.toggleAttribute('data-joining', !myName);
    const res = await fetch(`/api/room/${encodeURIComponent(roomId)}`, { signal });
    if (res.status === 404) return showLost(GONE);
    if (!res.ok) throw new Error('Something went wrong loading this puzzle.');
    P = await res.json();
    if (signal.aborted) return;
    index();
    buildBoard();
    buildClues();
    buildKeyboard();
    wireUi();
    const first = P.words.find((w) => w.dir === 'across') ?? P.words[0];
    cur = { x: first.cells[0][0], y: first.cells[0][1], dir: first.dir };

    fx.faces(faces);
    renderTitle('connecting');
    $('title').textContent = P.title;
    // A daily puzzle's date, as a day (so in UTC, where its midday is the same
    // day everywhere). It comes first, so a narrow top bar cuts the rest instead.
    const day = P.daily && new Date(`${P.daily}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    $('byline').textContent = [day, P.author, `${P.w}×${P.h}`].filter(Boolean).join(' · ');
    for (const el of body.querySelectorAll('.note')) {
      el.hidden = !P.notes;
      el.querySelector('p').textContent = P.notes ?? '';
    }
    saved = saveRoom(roomId, { title: P.title, author: P.author, w: P.w, h: P.h, daily: P.daily ?? null, gone: false, seenAt: Date.now() });
    doneShownFor = saved.doneShown ?? null;

    if (!myName) {
      $('lobby').classList.add('joined');
      lobby.hold(true);
      myName = await plate.ask();
      store.set('name', myName);
    }
    connect();
    render();
    every(250, tickClock);
    // Keep-alive: the Cloudflare host closes connections that are silent for a minute.
    every(20_000, () => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); });
  }

  function every(ms, f) {
    const timer = setInterval(f, ms);
    signal.addEventListener('abort', () => clearInterval(timer));
  }

  function index() {
    B = nav.makeBoard(P);
    wordAt = B.wordAt;
    numAt = Array.from({ length: P.h }, () => Array(P.w).fill(''));
    for (const w of P.words) {
      const [x0, y0] = w.cells[0];
      numAt[y0][x0] = w.num;
      refs.set(`${w.num} ${w.dir}`, w.i);
    }
    cells = P.blocks.map((row) => row.map((b) => (b ? null : { v: '' })));
  }

  // ---------- DOM construction ----------

  function buildBoard() {
    const board = $('board');
    // The puzzle's shape, for the board and for the layout around it.
    document.documentElement.style.setProperty('--w', P.w);
    document.documentElement.style.setProperty('--h', P.h);
    const fit = () => fitBoard(board, P);
    fit();
    new ResizeObserver(fit).observe($('board-scroll'));
    new MutationObserver(fit).observe(body, { attributeFilter: ['data-results'] });
    matchMedia('(pointer: coarse)').addEventListener('change', fit, { signal });
    cellEls = [];
    for (let y = 0; y < P.h; y++) {
      const row = [];
      for (let x = 0; x < P.w; x++) {
        const el = document.createElement('div');
        el.className = 'cell';
        el.setAttribute('role', 'gridcell');
        const st = P.styles[`${x},${y}`] || {};
        if (P.blocks[y][x]) el.classList.add('block');
        if (st.void) el.classList.add('void');
        if (st.circle) el.classList.add('circle');
        if (st.wallRight) el.classList.add('wall-r');
        if (st.wallBottom) el.classList.add('wall-b');
        if (st.bg) { el.classList.add('shaded'); el.style.setProperty('--cbg', st.bg); }
        const n = document.createElement('span');
        n.className = 'n';
        n.textContent = numAt[y][x];
        const v = document.createElement('span');
        v.className = 'v';
        el.append(n, v);
        el.dataset.x = x;
        el.dataset.y = y;
        board.append(el);
        row.push({ el, n, v });
      }
      cellEls.push(row);
    }
    // What flashes over the squares (glow.mjs), under the tile and their letters.
    board.append(Object.assign(document.createElement('div'), { className: 'glows' }));
    // The player's own square: a tile that slides between them, over the
    // squares and under their letters.
    tileEl = document.createElement('div');
    tileEl.className = 'tile';
    board.append(tileEl);
    // While typing several letters into one square, they show in a box over it.
    const box = document.createElement('div');
    box.className = 'rebus-box';
    box.id = 'rebus-box';
    box.hidden = true;
    const text = document.createElement('span');
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = 'Enter to finish';
    box.append(text, hint);
    board.append(box);
  }

  // Parsed once per clue: the entry's label asks for the current clue on every render.
  const clueTexts = new Map();
  function clueText(html) {
    let text = clueTexts.get(html);
    if (text === undefined) {
      text = new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
      clueTexts.set(html, text);
    }
    return text;
  }

  function buildClues() {
    for (const [listId, sheetId, dir] of [['across', 'sheet-across', 'across'], ['down', 'sheet-down', 'down']]) {
      for (const w of P.words.filter((w) => w.dir === dir)) {
        const lis = [listId, sheetId].map((id) => {
          const li = document.createElement('li');
          li.dataset.i = w.i;
          const b = document.createElement('b');
          b.textContent = w.num;
          const span = document.createElement('span');
          span.textContent = clueText(w.clue);
          li.append(b, span);
          $(id).append(li);
          return li;
        });
        clueEls.set(w.i, lis);
      }
    }
    sizeNums();
  }

  // The clue numbers' widths, in their own ems, which size the pill round the
  // crossing clue's (style.css). The page's font has narrow ones, so a 1 takes
  // less than a 0. Measured once its font is in, without laying anything out.
  function sizeNums() {
    const font = `600 100px ${getComputedStyle(document.documentElement).getPropertyValue('--font-ui')}`;
    if (document.fonts && !document.fonts.check(font, '0123456789')) {
      document.fonts.load(font, '0123456789').then(sizeNums, () => {});
      return;
    }
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = font;
    for (const [i, lis] of clueEls) {
      const nw = (ctx.measureText(String(P.words[i].num)).width / 100).toFixed(3);
      for (const li of lis) li.style.setProperty('--nw', nw);
    }
  }

  function buildKeyboard() {
    const rows = ['QWERTYUIOP', 'ASDFGHJKL', '*ZXCVBNM<'];
    const kbd = $('kbd');
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'kbd-row';
      for (const ch of r) {
        const b = document.createElement('button');
        b.type = 'button';
        if (ch === '*') { b.textContent = 'Rebus'; b.className = 'wide'; b.dataset.key = 'rebus'; b.id = 'rebus-key'; }
        else if (ch === '<') { b.textContent = '⌫'; b.className = 'wide'; b.dataset.key = 'back'; b.setAttribute('aria-label', 'Backspace'); }
        else { b.textContent = ch; b.dataset.key = ch; }
        row.append(b);
      }
      kbd.append(row);
    }
    // pointerdown keeps focus where it is and avoids the 300ms tap delay.
    kbd.addEventListener('pointerdown', (e) => {
      const k = e.target.closest('button')?.dataset.key;
      if (!k) return;
      e.preventDefault();
      if (k === 'back') backspace();
      else if (k === 'rebus') toggleRebus();
      else typeLetter(k);
    });
    updateKeyboardVisibility();
  }

  // The on-screen keyboard is for touch screens, and only those.
  function updateKeyboardVisibility() {
    $('kbd').hidden = !matchMedia('(pointer: coarse)').matches;
  }

  // ---------- UI wiring ----------

  function wireUi() {
    $('board').addEventListener('click', (e) => {
      focusEntry();
      const el = e.target.closest('.cell');
      if (!el || el.classList.contains('block')) return;
      // The square is in view already, and the grid staying put means a
      // second tap lands on the square the first did.
      tapped = true;
      clickCell(Number(el.dataset.x), Number(el.dataset.y));
      tapped = false;
      // A square tapped at the edge of the view comes fully into it, once a
      // second tap on it (to turn) can no longer come.
      clearTimeout(tapTimer);
      const was = cur;
      tapTimer = setTimeout(() => { if (cur === was && !browsing) follow(true, true); }, 320);
    });
    const scroller = $('board-scroll'), layer = $('offscreen');
    let edgeFrame = 0, held = false, still = 0;
    // A scroll while a finger or the mouse is down is the player looking
    // around. Touch events, since a pointer is cancelled once the page pans.
    for (const t of ['pointerdown', 'touchstart']) scroller.addEventListener(t, () => { held = true; }, { passive: true });
    for (const t of ['pointerup', 'touchend', 'touchcancel']) addEventListener(t, () => { held = false; }, { passive: true, signal });
    scroller.addEventListener('wheel', () => { browsing = true; }, { passive: true });
    scroller.addEventListener('scroll', () => {
      if (held) browsing = true;
      // The badges keep up with a fling rather than easing after it.
      layer.classList.add('moving');
      clearTimeout(still);
      still = setTimeout(() => layer.classList.remove('moving'), 150);
      cancelAnimationFrame(edgeFrame);
      edgeFrame = requestAnimationFrame(() => { renderOffscreen(); renderRebus(); });
    }, { passive: true });
    // A new size (a turned phone, a resized window, the results) can leave the
    // word out of view, but doesn't take the player from where they've looked.
    new ResizeObserver(() => { if (!browsing) follow(false); renderOffscreen(); }).observe(scroller);
    layer.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-me')) {
        browsing = false;
        follow(true);
      } else {
        browsing = true;
        showSquare(Number(b.dataset.x), Number(b.dataset.y));
      }
      focusEntry();
    });
    for (const id of ['across', 'down', 'sheet-across', 'sheet-down']) {
      $(id).addEventListener('click', (e) => {
        const li = e.target.closest('li');
        if (!li) return;
        selectWord(Number(li.dataset.i));
        focusEntry();
        if (id.startsWith('sheet')) closeSheets();
      });
    }
    $('cluebar').addEventListener('click', toggleDir);
    // A narrower bar wraps the clue onto more lines.
    new ResizeObserver(fitClue).observe($('cluebar'));
    // The arrows hand the keys back to the grid, so Space after one switches
    // direction rather than pressing it again.
    $('prev-clue').addEventListener('click', () => { nextWord(-1); focusEntry(); });
    $('next-clue').addEventListener('click', () => { nextWord(1); focusEntry(); });
    // Once solved, the clock holds the final time and opens the results again.
    $('timer').addEventListener('click', () => {
      if (snap?.solved) showDone(snap.solved, { again: true });
      else sendAction({ t: snap?.paused ? 'resume' : 'pause' });
    });

    // lobby
    $('lobby-copy').addEventListener('click', invite);
    $('start').addEventListener('click', () => {
      // One that has just changed under the finger isn't what they meant to press.
      if (lobbyAct.msg && performance.now() - lobbyAct.at > 400) sendAction(lobbyAct.msg);
    });

    // The player's own badge, in the top bar, the lobby or the chat, changes their name.
    for (const id of ['players', 'stage', 'who']) {
      $(id).addEventListener('click', (e) => { if (e.target.closest('[data-rename]')) changeName(id, !e.detail); });
    }

    // menus
    document.addEventListener('click', (e) => {
      const opener = e.target.closest('[data-menu]');
      for (const m of body.querySelectorAll('.menu')) {
        if (opener && m.id === opener.dataset.menu) m.hidden = !m.hidden;
        else if (!m.contains(e.target)) m.hidden = true;
        body.querySelector(`[data-menu="${m.id}"]`).setAttribute('aria-expanded', !m.hidden);
      }
    }, { signal });
    $('download').href = `/api/room/${encodeURIComponent(roomId)}/ipuz`;
    $('download').addEventListener('click', () => { $('more-menu').hidden = true; });
    for (const b of body.querySelectorAll('.menu [data-act]')) {
      b.addEventListener('click', async () => {
        b.closest('.menu').hidden = true;
        if (b.dataset.act === 'check' && canEdit() && !checkable(b.dataset.scope)) return notify('There’s nothing to check.');
        const { confirm, confirmMore, confirmYes } = b.dataset;
        if (confirm && !(await confirmBox(confirm, { more: confirmMore, yes: confirmYes, danger: b.classList.contains('danger') }))) return;
        menuAction(b.dataset.act, b.dataset.scope);
      });
    }


    // Phones have no room for Help in the bar: it's in the More menu there.
    const narrow = matchMedia('(max-width: 559px)');
    const placeHelp = () => $(narrow.matches ? 'help-narrow' : 'help-menu').append($('help'));
    narrow.addEventListener('change', placeHelp, { signal });
    placeHelp();

    // Check and Reveal share one Square / Word / Puzzle picker.
    const setScope = (scope) => {
      settings.scope = scope;
      body.querySelector(`[name="scope"][value="${scope}"]`).checked = true;
      for (const b of [$('check-btn'), $('reveal-btn')]) {
        b.dataset.scope = scope;
        b.setAttribute('aria-label', `${b.textContent} ${scope}`);
      }
      // The whole puzzle changes everyone's grid, so both ask first.
      const all = scope === 'puzzle';
      $('reveal-btn').classList.toggle('danger', all);
      if (all) {
        $('check-btn').dataset.confirm = 'Check the whole puzzle for everyone?';
        $('reveal-btn').dataset.confirm = 'Reveal the whole puzzle for everyone?';
      } else {
        delete $('check-btn').dataset.confirm;
        delete $('reveal-btn').dataset.confirm;
      }
    };
    for (const r of body.querySelectorAll('[name="scope"]')) {
      r.addEventListener('change', () => setScope(r.value));
    }
    setScope(settings.scope);
    $('theme-name').textContent = cap(settings.theme);

    // sheets
    $('clues-btn').addEventListener('click', () => openSheet('clue-sheet'));
    $('invite-btn').addEventListener('click', invite);
    $('chat-btn').addEventListener('click', () => {
      if (chatDocked() && !$('chat-sheet').hidden) closeChat();
      else openSheet('chat-sheet');
    });
    sideChat.addEventListener('change', placeChat, { signal });
    // A message that's up opens the chat, or goes to the room it names; any
    // other notice goes. Typing goes on where it was.
    $('notice').addEventListener('mousedown', (e) => e.preventDefault());
    $('notice').addEventListener('click', () => {
      if (!notice) return;
      const { chat, to, since } = notice;
      // One that has just come up under the finger isn't what they meant to press.
      if (to && performance.now() - since < 400) return;
      if (chat && !plate.asking) openSheet('chat-sheet');
      hideNotice();
      if (to) go(`/r/${to.id}`);
    });
    // A clue named in a message goes there.
    $('chat-log').addEventListener('click', (e) => {
      const b = e.target.closest('[data-word]');
      if (!b || !snap?.started || snap.paused) return;
      closeSheets();
      // Under the board the results stand over the clue, and they've come for it.
      if (!beside.matches && !$('results').hidden) closeDone();
      selectWord(Number(b.dataset.word));
      focusEntry();
    });

    // voice: the toolbar button joins, then is the mute button
    $('voice-btn').addEventListener('click', () => {
      if (!voice.on) call.join();
      else if (voice.listenOnly) openSheet('chat-sheet');
      else voice.setMuted(!voice.muted);
    });
    $('voice-mute').addEventListener('click', () => voice.setMuted(!voice.muted));
    $('voice-leave').addEventListener('click', () => call.leave());
    $('rejoin-btn').addEventListener('click', () => { call.join(); });
    $('rejoin-no').addEventListener('click', () => {
      if (call.offer() === 'lost') call.decline();
      rejoinDeclined = true;
      offerRejoin();
    });
    // Another player's name in the roster mutes them for you.
    $('who').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mute-peer]');
      if (b) voice.toggleMuteFor(b.dataset.mutePeer);
    });
    for (const b of body.querySelectorAll('[data-close]')) b.addEventListener('click', () => (b.closest('.docked') ? closeChat() : closeSheets()));
    // Under a dialog, the chat stays: the dialog was asked from it.
    $('scrim').addEventListener('click', () => { if (!$('scrim').classList.contains('over')) closeSheets(); });
    $('chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('chat-input').value.trim();
      if (!text || !sendAction({ t: 'chat', text })) return;
      $('chat-input').value = '';
    });

    // A badge stays lit until something else is pressed.
    document.addEventListener('click', (e) => { if (!e.target.closest?.('.stamp')) result?.unlight(); }, { capture: true, signal });
    $('done-close').addEventListener('click', closeDone);
    $('done-again').addEventListener('click', () => { if (snap?.solved && !calm.matches) result?.play(true); });
    // The clue was fitted, and partners' badges placed by theirs, in the
    // device's font if the page's own came late.
    document.fonts?.ready.then(() => { fitClue(); renderHere(true); });
    // Clues that wrap anew, or a list that comes into view, move the badges.
    new ResizeObserver(placeResults).observe(body.querySelector('.main'));
    const lists = new ResizeObserver(() => renderHere(true));
    for (const id of ['across', 'down', 'sheet-across', 'sheet-down']) lists.observe($(id));

    // Keys go to the entry input when it has focus. From anywhere else they
    // still reach the grid, except Tab, Enter and Space on a button or link,
    // which keep their usual jobs so the page can be used from the keyboard.
    window.addEventListener('keydown', onEscape, { capture: true, signal });
    $('entry').addEventListener('keydown', onKey);
    $('entry').addEventListener('beforeinput', onBeforeInput);
    $('entry').addEventListener('input', onInput);
    $('entry').addEventListener('compositionend', onInput);
    window.addEventListener('keydown', (e) => {
      if (e.target === $('entry')) return;
      if (['Tab', 'Enter', ' '].includes(e.key) && e.target.closest?.('button, a, summary, [tabindex]')) return;
      onKey(e);
      if (e.defaultPrevented) focusEntry();
    }, { signal });
  }

  function menuAction(act, scope) {
    if (act === 'check' || act === 'reveal') sendAction({ t: act, scope, ...cur });
    else if (act === 'rebus') toggleRebus();
    else if (act === 'invite') invite();
    else if (act === 'delete') sendAction({ t: 'delete' });
    else if (act === 'theme') {
      const next = { system: 'light', light: 'dark', dark: 'system' }[settings.theme];
      settings.theme = next;
      store.set('theme', next);
      $('theme-name').textContent = cap(next);
      applyTheme(next);
      fx.theme();
    }
  }

  // Room beside the board for the clues, or the results.
  const beside = matchMedia('(min-width: 900px) and (min-height: 501px)');
  // There, chat opens under the clues, part of the page: nothing dims and the
  // grid still takes the keys. Elsewhere, and in the lobby, it's a sheet over
  // the page, as the phone's clues are; on a tablet too, where the keys have
  // that room.
  const sideChat = matchMedia('(min-width: 900px) and (min-height: 501px) and (pointer: fine)');
  const chatDocked = () => $('chat-sheet').classList.contains('docked');

  function openSheet(id) {
    closeSheets();
    $(id).hidden = false;
    if (id === 'chat-sheet') {
      // The messages are right there now.
      if (notice?.chat) hideNotice();
      unread = 0;
      updateUnread();
      placeChat();
      const log = $('chat-log');
      log.scrollTop = log.scrollHeight;
      if (!matchMedia('(pointer: coarse)').matches) $('chat-input').focus();
    } else {
      clueEls.get(curWord()?.i)?.[1]?.scrollIntoView({ block: 'center' });
    }
    dim();
  }

  // Puts the chat where it belongs for the window and what's on, open or not.
  // Moving it keeps what was being typed, and the cursor in it.
  function placeChat() {
    const sheet = $('chat-sheet'), dock = sideChat.matches && !!snap?.started;
    if (dock !== chatDocked()) {
      const typing = document.activeElement === $('chat-input');
      sheet.classList.toggle('docked', dock);
      if (dock) $('kbd').before(sheet);
      else $('scrim').before(sheet);
      if (typing) $('chat-input').focus({ preventScroll: true });
      $('chat-log').scrollTop = $('chat-log').scrollHeight;
      dim();
    }
    const open = dock && !sheet.hidden;
    body.toggleAttribute('data-chat', open);
    placeResults();
    // Opening under the lists, it takes their lower part.
    const li = open && clueEls.get(curWord()?.i)?.[0];
    if (li) scrollList(li);
    if (dock) $('chat-btn').setAttribute('aria-expanded', String(open));
    else $('chat-btn').removeAttribute('aria-expanded');
  }

  // Those over the page: chat under the clues stays until it's closed itself.
  function closeSheets() {
    $('clue-sheet').hidden = true;
    if (!chatDocked()) $('chat-sheet').hidden = true;
    dim();
  }

  function closeChat() {
    $('chat-sheet').hidden = true;
    placeChat();
    closeSheets();
    focusEntry();
  }

  // Whether something over the page has the keys.
  const overPage = () => [...body.querySelectorAll('.modal, .sheet:not(.docked)')].some((m) => !m.hidden);
  const modalOpen = () => plate.asking || overPage();

  // Dims the page behind a sheet or a dialog, and behind a dialog the chat too,
  // which otherwise stands above the dimming.
  function dim() {
    const asking = [...body.querySelectorAll('.modal')].some((m) => !m.hidden);
    $('scrim').classList.toggle('over', asking);
    $('scrim').hidden = !overPage();
  }

  function closeMenus() {
    for (const m of body.querySelectorAll('.menu')) {
      if (m.hidden) continue;
      m.hidden = true;
      const opener = body.querySelector(`[data-menu="${m.id}"]`);
      opener.setAttribute('aria-expanded', false);
      if (m.contains(document.activeElement)) opener.focus();
    }
  }

  // Esc closes what's on top: an open menu, then a dialog that can be
  // cancelled, then a sheet, then a badge lit in the results, then those. In the chat under the clues it
  // goes back to the grid and leaves the chat open. Only with nothing open does
  // it reach the grid, where it starts or ends a rebus. The error dialogs have
  // nothing to go back to.
  function onEscape(e) {
    if (e.key !== 'Escape' || e.isComposing) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if ([...body.querySelectorAll('.menu')].some((m) => !m.hidden)) return stop(), closeMenus();
    if (!$('error-modal').hidden || !$('replaced-modal').hidden) return;
    if (plate.asking) return stop(), plate.cancel();
    if (!$('confirm-modal').hidden) return stop(), $('confirm-no').click();
    if (modalOpen()) return stop(), closeSheets(), focusEntry();
    if (e.target.closest?.('.docked')) return stop(), document.activeElement.blur(), focusEntry();
    if (result?.unlight()) return stop();
    if (!$('results').hidden) return stop(), closeDone();
  }

  // ---------- keyboard ----------

  function onKey(e) {
    if (e.target !== $('entry') && e.target.closest?.('input, textarea')) return;
    if (modalOpen()) return;
    if (!snap?.started) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    if (/^[a-zA-Z0-9]$/.test(k)) typeLetter(k.toUpperCase());
    else if (k === 'Backspace') backspace();
    else if (k === 'Delete') clearCurrent();
    else if (k === 'ArrowLeft') arrow(-1, 0);
    else if (k === 'ArrowRight') arrow(1, 0);
    else if (k === 'ArrowUp') arrow(0, -1);
    else if (k === 'ArrowDown') arrow(0, 1);
    else if (k === 'Tab') nextWord(e.shiftKey ? -1 : 1);
    else if (k === 'Enter') { if (rebus !== null) toggleRebus(); else nextWord(1); }
    else if (k === ' ') toggleDir();
    else if (k === 'Escape' || k === 'Insert') toggleRebus();
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    result?.unlight();
  }

  // Text that arrives without a keydown the player can use: phone keyboards,
  // input methods, dictation, paste.
  function onBeforeInput(e) {
    if (e.inputType.startsWith('delete')) {
      e.preventDefault();
      backspace();
    } else if (['insertText', 'insertReplacementText', 'insertFromPaste'].includes(e.inputType)) {
      e.preventDefault();
      typeText(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    }
  }

  // Composition (input methods, some phone keyboards) can't be cancelled, so
  // it lands in the input; take it out once it's finished.
  function onInput(e) {
    if (e.isComposing) return;
    typeText($('entry').value);
    $('entry').value = '';
  }

  // Letters and digits type, with accents dropped; a space switches direction.
  function typeText(text) {
    if (modalOpen() || !snap?.started) return;
    for (const ch of text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()) {
      if (/^[A-Z0-9]$/.test(ch)) typeLetter(ch);
      else if (ch === ' ') toggleDir();
    }
  }

  // Not while the on-screen keyboard is up: the phone's own would open too.
  function focusEntry() {
    if (!$('kbd').hidden || modalOpen()) return;
    $('entry').focus({ preventScroll: true });
  }

  // ---------- grid model ----------

  const wordOf = (x, y, dir) => P.words[wordAt[dir][y][x]];
  const curWord = () => wordOf(cur.x, cur.y, cur.dir);
  const isLocked = (c) => !c || lockedSquare(c);
  const canEdit = () => snap?.started && !snap.solved && !snap.paused && !endDeal;

  // Moves the cursor (entering a rebus being typed, if it leaves the square).
  // Null stays put, and so does everything till the board is in.
  function moveTo(next) {
    if (!next || endDeal) return;
    if (rebus !== null && (next.x !== cur.x || next.y !== cur.y)) commitRebus(false);
    cur = next;
    jumpedFrom = null;
    cursorDue = true;
    if (!tapped) { followDue = true; browsing = false; }
    queueFlush();
    render();
  }

  function select(x, y, dir = cur.dir) {
    moveTo(nav.place(B, x, y, dir));
  }

  function clickCell(x, y) {
    if (x === cur.x && y === cur.y) toggleDir();
    else select(x, y);
  }

  function toggleDir() { moveTo(nav.toggleDir(B, cur)); }
  function selectWord(i) { moveTo(nav.enterWord(B, cells, i)); }
  // Which way the last move went through the clues, so the clue card can
  // slide in from that side: 1 for next, -1 for previous.
  let clueStep = 0;
  function nextWord(delta) { clueStep = delta; moveTo(nav.nextWord(B, cells, cur, delta)); clueStep = 0; }
  function arrow(dx, dy) { moveTo(nav.arrow(B, cur, dx, dy)); }

  // What a key did (from nav.mjs): its edits, then its move, drawn once for both.
  function apply({ edits, cur: next }) {
    const filled = edits.length ? setEntries(edits) : [];
    if (next) moveTo(next);
    else if (edits.length) render();
    washWords(filled);
  }

  // Where typing last jumped from into another word, until the cursor moves.
  let jumpedFrom = null;

  function typeLetter(ch) {
    if (!canEdit()) return;
    if (rebus !== null) {
      if (rebus.length < 8) rebus += ch;
      return render();
    }
    const was = cur, typed = nav.enter(B, cells, cur, ch);
    apply(typed);
    // Typing that went on to another word: backspace from its start comes back.
    if (typed.cur && curWord() !== wordOf(was.x, was.y, was.dir)) jumpedFrom = was;
  }

  function backspace() {
    if (!canEdit()) return;
    if (rebus !== null) {
      rebus = rebus.slice(0, -1);
      return render();
    }
    apply(nav.backspace(B, cells, cur, jumpedFrom));
  }

  function clearCurrent() {
    if (canEdit()) apply(nav.clearSquare(cells, cur));
  }

  function toggleRebus() {
    if (!canEdit()) return;
    if (rebus === null) {
      const c = cells[cur.y][cur.x];
      if (isLocked(c)) return;
      rebus = c.v || '';
      render();
    } else {
      commitRebus(true);
    }
  }

  function commitRebus(move) {
    const value = rebus;
    rebus = null;
    apply(nav.enter(B, cells, cur, value, move));
    render();
  }

  // Returns the squares that were empty. Whoever calls it draws.
  function setEntries(list) {
    const op = edits.add(list, cur.dir);
    const filled = list.filter(([x, y, v]) => v && !cells[y][x]?.v);
    applyOp(cells, op, myColor);
    unsent.push(op);
    queueFlush();
    return filled;
  }

  // Whether a check would look at anything: a letter typed in what it covers.
  function checkable(scope) {
    const typed = (c) => !!c?.v && !c.o;
    if (scope === 'puzzle') return cells.some((row) => row.some(typed));
    const over = (scope === 'word' && curWord()?.cells) || [[cur.x, cur.y]];
    return over.some(([x, y]) => typed(cells[y][x]));
  }

  // ---------- networking ----------

  function connect() {
    if (signal.aborted) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const qs = new URLSearchParams({ room: roomId, player: playerId(), name: myName, session: edits.session });
    ws = new WebSocket(`${proto}://${location.host}/ws?${qs}`);
    ws.onopen = () => {
      retryMs = 1000;
      unsent = []; // every edit still waiting is sent below
      cursorDue = false;
      offline = false;
      drawNotice();
      send({ t: 'cursor', ...cur });
      for (const op of edits.pending) send({ t: 'set', seq: op.seq, cells: op.cells, dir: op.dir });
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      onMessage(msg);
    };
    ws.onclose = (e) => {
      if (signal.aborted || e.code === 4003) return;
      if (e.code === 4004) return showLost(GONE);
      if (e.code === 4010) {
        // Deleted, by a player (who said so just before) or by the site, and its
        // voice with it for whoever was here.
        call.drop({ left: true });
        closeSheets();
        return showLost(deletedBy === true ? 'You deleted this room.' : deletedBy ? `${deletedBy} deleted this room.` : 'This room was deleted.');
      }
      if (e.code === 4009) {
        // This player opened the room in another tab, which took over. Don't
        // reconnect on our own, or the two tabs would take turns kicking each other.
        // Voice goes with it: the other tab has them now.
        call.drop();
        closeSheets();
        $('replaced-modal').hidden = false;
        dim();
        $('use-here').onclick = () => {
          $('replaced-modal').hidden = true;
          dim();
          connect();
        };
        return;
      }
      offline = true;
      drawNotice();
      setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, 10_000);
    };
  }

  // A keystroke usually makes an edit and moves the cursor. Both go out at the
  // end of the event as one message, which keeps fast typing (or a held key)
  // well under the server's per-connection message limit.
  function queueFlush() {
    if (flushDue) return;
    flushDue = true;
    queueMicrotask(flush);
  }

  function flush() {
    flushDue = false;
    const ops = unsent;
    const cursor = cursorDue ? { ...cur } : undefined;
    unsent = [];
    cursorDue = false;
    ops.forEach((op, i) => send({ t: 'set', seq: op.seq, cells: op.cells, dir: op.dir, cursor: i === ops.length - 1 ? cursor : undefined }));
    if (cursor && !ops.length) send({ t: 'cursor', ...cursor });
  }

  // Returns whether the message went out. Edits don't need to know: they wait
  // in `edits` and are sent again on reconnect. Anything queued goes first,
  // so messages keep their order.
  /** @param {ClientMessage} msg */
  function send(msg) {
    if (flushDue) flush();
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }

  // For things the player asked for: if it can't go out now, say so rather than
  // let it vanish.
  /** @param {ClientMessage} msg */
  function sendAction(msg) {
    if (send(msg)) return true;
    notify('Reconnecting… try that again in a moment.');
    return false;
  }

  // A square pressed while there's nothing else to do (core/room.mjs, poke). It
  // shows here at once, and the others hear of it. At most one each 250 ms, a
  // little over what the room takes, so what shows here shows there too.
  let pokedAt = -Infinity;
  function poke(at) {
    const now = performance.now();
    if (now - pokedAt < 250) return;
    pokedAt = now;
    send({ t: 'poke', ...at });
    ripple(at, myColor);
  }

  // A press, theirs or someone else's. One that comes as the wait ends finds
  // nothing to run over.
  function ripple(at, color) {
    if (!snap?.started) lobby.hop(at.peer, at.i, color);
    else if (snap.paused) pause.ripple(at.x, at.y, color);
  }

  /** @param {ServerMessage} msg */
  function onMessage(msg) {
    switch (msg.t) {
      case 'welcome':
        myColor = msg.color;
        plate.wear(myColor);
        voice.setAvailable(msg.voice === true);
        break;
      case 'state': {
        const prevCells = snap?.started && !snap.solved ? cells : null;
        const first = !snap, wasSolved = !snap || !!snap.solved;
        const starting = !!snap && !snap.started && msg.started && !calm.matches;
        const wasPaused = !!snap?.paused, opening = !snap?.started;
        const pauser = snap?.paused ? snap.pausedBy : msg.pausedBy;
        notePlayers(snap, msg);
        if (msg.paused && !wasPaused && notice?.playing) hideNotice();
        snap = msg;
        edits.ack(msg.ack);
        cells = edits.over(msg.cells, myColor);
        clock = { ms: msg.clock.elapsedMs, at: performance.now(), running: msg.clock.running };
        if (msg.paused || msg.solved) rebus = null;
        // The letters set out first, for where the board lies under the lobby;
        // the page changes behind them a frame or two later, however long it takes.
        // A page in the background has no frames, and just changes.
        if (starting && !document.hidden) {
          endDeal = deal(lobby.lift(), $('board'), P.blocks.map((row, y) => row.map((b, x) => (P.styles[`${x},${y}`]?.void ? 'void' : b ? 'block' : 'open'))), fx, dealt);
          body.toggleAttribute('data-dealing', !!endDeal);
          requestAnimationFrame(() => requestAnimationFrame(() => { render(); call.heard(snap); remember(snap); }));
          break;
        }
        // The board's moment goes to whoever draws it first, so it's under way
        // while the page catches up with it.
        const turning = !!msg.paused !== wasPaused, solving = msg.solved && doneShownFor !== msg.solved.at && !wasSolved && !calm.matches;
        if (turning && !opening) turnBoard(msg.paused, pauser, false);
        if (solving) solveWave(msg.solved);
        // In the middle of play it's drawn with the frame, however many come in
        // before it; anything that changes what's on screen is drawn at once.
        if (prevCells && !msg.solved && msg.paused === wasPaused) {
          arrivals ??= prevCells;
          queueRender();
          call.heard(msg);
          remember(msg);
          break;
        }
        render();
        // In: the name they typed goes to its place.
        if (body.hasAttribute('data-joining')) {
          body.removeAttribute('data-joining');
          nameLands();
        }
        // A solve seen before opens on its results, all told. Only as the page
        // opens: once they're closed, a reconnection leaves them so.
        if (first && msg.solved && doneShownFor === msg.solved.at) showDone(msg.solved, { again: true });
        boardDrawn();
        if (turning && opening) turnBoard(msg.paused, pauser, true);
        call.heard(msg); // redraws the voice parts
        if (!msg.solved) inkArrivals(prevCells);
        if (msg.solved && doneShownFor !== msg.solved.at) showDone(msg.solved);
        remember(msg);
        break;
      }
      case 'history':
        letters = msg.letters;
        break;
      case 'cursor': {
        // Only another player's cursor moved: it goes into the last snapshot,
        // so the next render agrees, and only the flags are drawn again. A
        // player this browser hasn't seen yet waits for the next snapshot.
        const p = snap?.players?.find((q) => q.peer === msg.peer && !q.you);
        if (!p || !P) break;
        p.cursor = { x: msg.x, y: msg.y, dir: msg.dir };
        queueRender();
        break;
      }
      case 'chatHistory':
        $('chat-log').replaceChildren();
        chatRows = [];
        for (const m of msg.messages) addChat(m, false);
        break;
      case 'chat':
        addChat(msg.message, true);
        break;
      case 'chatRejected':
        if (!$('chat-input').value) $('chat-input').value = msg.text;
        notify('Not sent: wait a moment between messages.');
        break;
      case 'event':
        if (msg.kind === 'notQuite') nearMiss(msg);
        if (msg.kind === 'start' && !msg.you) notify(`${msg.by} started the puzzle.`, { color: colorOf(msg.by) });
        if (msg.kind === 'rename') notify(`${msg.from} is now ${msg.to}.`, { color: colorOf(msg.from) ?? colorOf(msg.to) });
        if (msg.kind === 'voice') notify(`${msg.name} ${msg.on ? 'joined' : 'left'} voice.`, { color: colorOf(msg.name) });
        // The pause screen says who paused, so only the rest get a notice.
        if (msg.kind === 'resume' && !msg.you) notify(`${msg.by} resumed the puzzle.`, { color: colorOf(msg.by), playing: true });
        if ((msg.kind === 'check' || msg.kind === 'reveal') && !msg.you) notify(`${msg.by} ${msg.kind}ed ${scopeName(msg)}.`, { color: colorOf(msg.by) });
        break;
      case 'poke':
        ripple(msg, msg.color);
        break;
      case 'error':
        showError(msg.message);
        break;
      case 'deleted':
        deletedBy = msg.you || msg.by;
        break;
      default:
    }
  }

  // A player's color, for the dot by a notice about them. Events say only a
  // name, so none if two here share it.
  function colorOf(name) {
    const named = (snap?.players ?? []).filter((p) => p.name === name);
    return named.length === 1 ? named[0].color : null;
  }

  // What a check or reveal covered, as the others hear it: "a square", "24D",
  // "the puzzle".
  function scopeName({ scope, x, y, dir }) {
    if (scope === 'puzzle') return 'the puzzle';
    const w = scope === 'word' && wordOf(x, y, dir);
    return w ? `${w.num}${dir === 'down' ? 'D' : 'A'}` : 'a square';
  }

  // ---------- motion ----------

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const arrivedAt = new Map();   // player -> when this browser first saw them, for their entrance

  // Restarts a one-shot animation class on an element, and takes it off after.
  function flash(el, cls, ms) {
    if (el.classList.contains(cls)) {
      el.classList.remove(cls);
      void el.offsetWidth;
    }
    el.classList.add(cls);
    clearTimeout(el[`_${cls}`]);
    el[`_${cls}`] = setTimeout(() => el.classList.remove(cls), ms);
  }

  // Another player's letters land in their color. This browser's own typing
  // stays still.
  function inkArrivals(prev) {
    if (!prev || calm.matches) return;
    const filled = [];
    for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
      const a = prev[y][x], b = cells[y][x];
      if (!b?.v || a?.v === b.v || !b.by || b.by === myColor || b.o === 'revealed') continue;
      const el = cellEls[y][x].el;
      paint(el, b.by);
      flash(el, 'inked', 800);
      if (!a?.v) filled.push([x, y]);
    }
    washWords(filled);
  }

  // Whether the board may light up: never while its letters are hidden.
  const litBoard = () => !!snap?.started && !snap.paused;

  // A word that just filled up, by anyone's letter, washes square by square,
  // each in the color of whoever typed it, and gray where nobody did. It says
  // the word is full, not that it's right. filled: the squares that were empty.
  // Not for the last of them all: what comes then is the solve's wave, or the
  // one that dies away because something's wrong, and a wash would cheer it.
  function washWords(filled) {
    if (!filled.length || calm.matches || !litBoard()) return;
    if (cells.every((row) => row.every((c) => !c || c.v))) return;
    const full = new Set();
    for (const [x, y] of filled) for (const dir of ['across', 'down']) {
      const w = wordOf(x, y, dir);
      if (w?.cells.every(([u, v]) => cells[v][u]?.v)) full.add(w);
    }
    for (const w of full) w.cells.forEach(([x, y], i) => {
      const c = cells[y][x], by = c.o ? null : c.by;
      glow(cellEls[y][x].el, by, { delay: i * 45, peak: by ? 1 : 0.36, ms: 520, hold: 0.25 });
    });
  }

  // A word someone named in the chat glows once, in their color, on everyone's
  // board: talking about a clue points at it. Without motion, all at once.
  function glowWord(i, color) {
    if (!litBoard()) return;
    P.words[i].cells.forEach(([x, y], n) => glow(cellEls[y][x].el, color, { delay: calm.matches ? 0 : n * 45, ms: 1100 }));
  }

  // The grid is full, but not right. The wave that ends a solve sets out from
  // the last square filled, dies within three or so, and the board shakes its
  // head. It starts from the square just typed and looks the same whatever is
  // wrong, so it gives nothing away. A room on an older version doesn't say
  // which square, and gets just the shake.
  function nearMiss({ last, color }) {
    notify('The grid is full, but something isn’t right yet.', { color, ms: 5000 });
    if (calm.matches || !litBoard()) return;
    if (last) {
      cellEls.forEach((row, y) => row.forEach(({ el }, x) => {
        const d = Math.hypot(x - last[0], y - last[1]);
        if (d >= 3.6 || !cells[y][x]) return;
        // The last letter itself may still be on its way here.
        glow(el, d ? cells[y][x].by : color, { delay: d * 85, peak: (1 - d / 5) * (d && !cells[y][x].by ? 0.36 : 1), ms: 520 });
      }));
    }
    $('board').closest('.board-wrap').animate(
      [0, -5, 5, -5, 5, 0].map((x) => ({ translate: `${x}px` })),
      { duration: 420, delay: last ? 560 : 0, easing: 'ease-in-out' },
    );
  }

  // Ends the board's arrival after Start, if it's still on its way. Till then the
  // clues are hidden (style.css, data-dealing) and the cursor can't be moved or
  // typed with, so nobody reads ahead of a board they can't use yet.
  let endDeal = null;

  // The board is in: the clues, the player's square and the keys, all at once.
  function dealt() {
    endDeal = null;
    body.removeAttribute('data-dealing');
    tileEl.animate({ scale: [0.4, 1], opacity: [0, 1] }, { duration: 200, easing: 'ease-out' });
    queueRender();
  }

  // Pausing turns the board face down and resuming turns it up, from the square
  // of whoever paused. The room says who only when it's someone else.
  function turnBoard(down, by, still) {
    const at = (by && snap.players?.find((p) => p.name === by && !p.you)?.cursor) || cur;
    endDeal?.();
    clearGlows();
    if (down) pause.down(P.blocks.map((row, y) => row.map((_, x) => !!P.styles[`${x},${y}`]?.void)), at, still);
    else pause.up(at);
  }

  // How each square looks now, for the canvas that draws the big moments to have
  // its face ready (fx.mjs).
  function faces({ look, color, colors, mix }) {
    const solved = !!snap?.solved, w = solved ? null : curWord();
    const key = (x, y) => y * P.w + x;
    const word = new Set(w?.cells.map(([x, y]) => key(x, y))), linked = new Set();
    for (const li of w?.linked ?? []) for (const [x, y] of P.words[li]?.cells ?? []) linked.add(key(x, y));
    const out = [];
    for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
      const st = P.styles[`${x},${y}`], c = cells[y][x];
      if (!c) { out.push({ block: !st?.void, void: !!st?.void }); continue; }
      const base = st?.bg ? mix(st.bg, '70%', look.cell, 'srgb') : look.cell, k = key(x, y);
      const own = solved && c.by ? colors.get(c.by)?.t ?? color(c.by) : null;
      out.push({
        n: numAt[y][x], v: c.v, base,
        bg: solved ? (own && !st?.bg ? own : base) : word.has(k) ? look.word : linked.has(k) ? look.linked : base,
        was: solved && curWord()?.cells.some(([u, v]) => u === x && v === y) ? look.word : undefined,
        solved: solved || undefined, own: solved && c.by ? color(c.by) : undefined, tint: (solved && c.by && colors.get(c.by)?.t) || undefined, given: c.o === 'pre' || undefined,
        sel: (!solved && x === cur.x && y === cur.y) || undefined, here: (x === cur.x && y === cur.y) || undefined,
        mark: c.chk === 'wrong' ? 'wrong' : c.o === 'revealed' ? 'revealed' : c.chk === 'right' ? 'right' : undefined,
        circle: st?.circle || undefined, wallR: st?.wallRight || undefined, wallB: st?.wallBottom || undefined,
      });
    }
    return { cur: { x: cur.x, y: cur.y }, cells: out };
  }

  // The last letter in: the letters lift off in a wave from it, and once the
  // last have gone the results come, and put them back (buildResult).
  function solveWave(s) {
    doneShownFor = s.at;
    endDeal?.();
    clearGlows();
    // Under the board the clue and the keys go now, not for the clue lists first.
    if (!beside.matches) body.toggleAttribute('data-results', true);
    setTimeout(() => showDone(s), liftLetters(s));
  }

  // A wave from the last square solved: each square flares in the color of
  // whoever solved it as its letter lifts off. Given letters stay. again: off a
  // board already in its solvers' colors. Returns how long it takes; the squares
  // are empty then, until the board drops the wave.
  function liftLetters(s, again = false) {
    const [lx, ly] = s.last ?? [(P.w - 1) / 2, (P.h - 1) / 2];
    const d = P.blocks.flatMap((row, y) => row.map((_, x) => Math.hypot(x - lx, y - ly))), far = Math.max(...d);
    // The wave takes the same time on any grid: farther squares, closer together.
    const step = Math.min(62, 900 / Math.max(1, far));
    $('board').classList.remove('turning-up');
    $('board').classList.add('wave', 'covered');
    fx.play({ k: 'wave', d, step, again, ms: far * step + 640 });
    return far * step + 640;
  }

  // Players who weren't in the last snapshot get an entrance.
  function notePlayers(prev, next) {
    if (!prev) return;
    const had = new Set((prev.players ?? []).map((p) => p.peer));
    for (const p of next.players ?? []) if (!had.has(p.peer)) arrivedAt.set(p.peer, performance.now());
  }
  // Marks a badge of a player who has just come in. The lists are redrawn on
  // every update, so a redrawn badge picks its entrance up where it was rather
  // than starting it again.
  function arrival(el, p) {
    const t = performance.now() - (arrivedAt.get(p.peer) ?? -1e9);
    if (t >= 900) return;
    el.classList.add('arrive');
    el.style.setProperty('--since', `${-Math.round(t)}ms`);
  }

  // ---------- the grid's view ----------

  // A grid too big to show whole with squares a finger can pick scrolls
  // (style.css, --sq-min). It follows the player: when they type or move by
  // key or clue, their word comes into view with a square around it, or, if
  // the word is too long for that, their square does. Taps on the grid and
  // partners' moves never move it, and nothing does while the player looks
  // around, until they type or move again.
  let followDue = true;
  let tapped = false;
  let browsing = false;
  let tapTimer = 0;         // the player has scrolled the grid themselves since they last moved

  function follow(smooth, squareOnly = false) {
    followDue = false;
    const sc = $('board-scroll');
    if (!cells || !cellEls.length) return;
    if (sc.scrollWidth <= sc.clientWidth && sc.scrollHeight <= sc.clientHeight) return;
    const view = sc.getBoundingClientRect();
    const box = (x, y) => {
      const r = cellEls[y][x].el.getBoundingClientRect();
      return { l: r.left - view.left + sc.scrollLeft, t: r.top - view.top + sc.scrollTop, r: r.right - view.left + sc.scrollLeft, b: r.bottom - view.top + sc.scrollTop };
    };
    const at = box(cur.x, cur.y);
    const w = curWord();
    const [first, last] = w && !squareOnly ? [box(...w.cells[0]), box(...w.cells[w.cells.length - 1])] : [at, at];
    // A square tapped at the edge comes in just far enough to show it whole.
    const pad = squareOnly ? 0 : at.r - at.l;
    // The least scroll that shows lo..hi in a view of size, from pos. A word
    // too long for the view turns a page when the square leaves it: the square
    // goes to the far side, and as much of the word as fits comes in ahead of it.
    const fit = (pos, size, lo, hi, curLo, curHi) => {
      if (hi - lo + 2 * pad > size) {
        if (curLo - pad >= pos && curHi + pad <= pos + size) return pos;
        if (curHi + pad > pos + size) return Math.min(curLo - pad, hi + pad - size);
        return Math.max(curHi + pad - size, lo - pad);
      }
      if (lo - pad < pos) return lo - pad;
      if (hi + pad > pos + size) return hi + pad - size;
      return pos;
    };
    const left = fit(sc.scrollLeft, sc.clientWidth, first.l, last.r, at.l, at.r);
    const top = fit(sc.scrollTop, sc.clientHeight, first.t, last.b, at.t, at.b);
    if (Math.abs(left - sc.scrollLeft) < 1 && Math.abs(top - sc.scrollTop) < 1) return;
    sc.scrollTo({ left, top, behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
  }

  // Scrolls a square to the middle of the view, for a partner's badge.
  function showSquare(x, y) {
    const sc = $('board-scroll'), el = cellEls[y]?.[x]?.el;
    if (!el) return;
    const view = sc.getBoundingClientRect(), r = el.getBoundingClientRect();
    sc.scrollTo({
      left: sc.scrollLeft + (r.left + r.right) / 2 - (view.left + view.right) / 2,
      top: sc.scrollTop + (r.top + r.bottom) / 2 - (view.top + view.bottom) / 2,
      behavior: calm.matches ? 'auto' : 'smooth',
    });
  }

  // Partners whose square is out of view, and the player's own once they've
  // looked away from it: a pin on the edge of the view, where a line from its
  // middle to the square crosses it, pointing at the square. Pressing a
  // partner's shows them; pressing the player's own brings their word back.
  function renderOffscreen() {
    const sc = $('board-scroll'), layer = $('offscreen');
    const live = new Set();
    const scrolls = sc.scrollWidth > sc.clientWidth + 1 || sc.scrollHeight > sc.clientHeight + 1;
    if (scrolls && snap?.started && cellEls.length) {
      const view = sc.getBoundingClientRect(), origin = layer.getBoundingClientRect();
      const inset = 20;
      const mx = (view.left + view.right) / 2, my = (view.top + view.bottom) / 2;
      const hw = view.width / 2 - inset, hh = view.height / 2 - inset;
      const placed = [];
      const whom = (snap.players ?? []).filter((p) => !p.you && p.cursor)
        .map((p) => ({ id: `${p.color} ${p.name}`, name: p.name, color: p.color, at: p.cursor, me: false }));
      // Only once they've looked away: otherwise the view follows it.
      if (canEdit() && browsing) whom.push({ id: 'me', name: myName, color: null, at: cur, me: true });
      for (const p of whom) {
        const c = p.at;
        const el = cellEls[c.y]?.[c.x]?.el;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const dx = (r.left + r.right) / 2 - mx, dy = (r.top + r.bottom) / 2 - my;
        if (Math.abs(dx) <= view.width / 2 - r.width / 3 && Math.abs(dy) <= view.height / 2 - r.height / 3) continue;
        const k = Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6), 1);
        live.add(p.id);
        let b = offEls.get(p.id);
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.toggleAttribute('data-me', p.me);
          // The player's own goes over partners'.
          if (p.me) layer.append(b);
          else layer.prepend(b);
          offEls.set(p.id, b);
        }
        const text = initials(p.name);
        if (b.textContent !== text) b.textContent = text;
        b.title = p.me ? 'Back to your square' : `Show ${p.name}`;
        b.setAttribute('aria-label', b.title);
        b.dataset.x = c.x;
        b.dataset.y = c.y;
        if (p.color) paint(b, p.color);
        b.style.setProperty('--a', `${Math.atan2(dy, dx)}rad`);
        // Along the top or bottom edge, or down a side.
        const across = Math.abs(dy) * hw >= Math.abs(dx) * hh;
        placed.push({ b, across, edge: across ? Math.sign(dy) : Math.sign(dx), x: mx + dx * k - origin.left, y: my + dy * k - origin.top });
      }
      // Pins that would overlap on an edge stand side by side along it.
      placed.sort((a, c) => (a.across ? a.x : a.y) - (c.across ? c.x : c.y));
      for (const [i, m] of placed.entries()) {
        const prev = placed.slice(0, i).findLast((q) => q.across === m.across && q.edge === m.edge);
        if (!prev) continue;
        const key = m.across ? 'x' : 'y';
        m[key] = Math.max(m[key], prev[key] + 30);
      }
      for (const m of placed) {
        m.b.style.setProperty('--px', `${m.x}px`);
        m.b.style.setProperty('--py', `${m.y}px`);
      }
    }
    for (const [id, b] of offEls) if (!live.has(id)) { b.remove(); offEls.delete(id); }
  }

  // ---------- rendering ----------

  // What came over the socket is drawn once a frame. A page in the background
  // has no frames, so there a timer does it.
  let renderFrame = 0, renderTimer = 0;
  let arrivals = null;          // the squares as last drawn, while a snapshot waits to be
  function queueRender() {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(render);
    renderTimer = setTimeout(render, 250);
  }

  function render() {
    if (!P || !cells || signal.aborted) return;
    cancelAnimationFrame(renderFrame);
    clearTimeout(renderTimer);
    renderFrame = 0;
    const prev = arrivals;
    arrivals = null;
    // The phase decides what's on screen; while paused or in the lobby the clues are hidden too.
    const phase = failed ? 'error' : !snap ? 'connecting' : !snap.started ? 'lobby' : snap.paused ? 'paused' : 'playing';
    if (body.dataset.phase !== phase) {
      body.dataset.phase = phase;
      placeChat();
      chatRows.forEach(drawSay);
    }
    // The solve says it all: a notice still up goes.
    if (snap?.solved && !body.hasAttribute('data-solved')) hideNotice();
    body.toggleAttribute('data-solved', !!snap?.solved);
    // Once solved, the player's own word and clue take their color.
    paint(body, snap?.solved ? myColor : null, 'me');
    setHidden($('lobby'), phase !== 'lobby');
    if (phase === 'lobby') renderSeats();
    renderTitle(phase);
    const w = curWord();
    const linked = new Set(w?.linked ?? []);

    // Each square remembers what it last showed, so only those that change are touched.
    for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
      const c = cells[y][x];
      if (!c) continue;
      const sq = cellEls[y][x], { el, v } = sq;
      const isCur = x === cur.x && y === cur.y;
      const isWord = !isCur && !!w && wordAt[cur.dir][y][x] === w.i;
      const isLinked = linked.size > 0 && (linked.has(wordAt.across[y][x]) || linked.has(wordAt.down[y][x]));
      const look = (isCur ? 1 : 0) | (isWord ? 2 : 0) | (isLinked ? 4 : 0) | (c.chk === 'wrong' ? 8 : 0) | (c.chk === 'right' ? 16 : 0) | (c.o === 'revealed' ? 32 : 0);
      if (sq.text !== c.v) {
        sq.text = c.v;
        v.textContent = c.v;
        v.classList.toggle('rebus', c.v.length > 1);
      }
      // Once solved, who solved the square, for the board's tint of each
      // player's squares.
      const own = c.by ?? '';
      if (sq.own !== own) {
        sq.own = own;
        el.dataset.own = own;
        paint(el, own, 'own');
      }
      const was = sq.look ?? 0;
      if (was === look) continue;
      sq.look = look;
      LOOKS.forEach((name, i) => { if ((was ^ look) & (1 << i)) el.classList.toggle(name, !!(look & (1 << i))); });
    }
    if (tileEl._at !== cur) {
      tileEl._at = cur;
      tileEl.style.setProperty('--x', cur.x);
      tileEl.style.setProperty('--y', cur.y);
    }

    // Everything that only writes comes before what measures the page.
    renderFlags();
    renderPlayers();
    const scrollTo = renderClues(w);
    if (prev && !snap.solved && litBoard()) inkArrivals(prev);
    renderHere();
    renderRebus();
    if (followDue) follow(true);
    renderOffscreen();
    for (const li of scrollTo) scrollList(li);
    fx.changed();
    // In the clue's place, and who paused it when it's someone else.
    setHidden($('paused-title'), phase !== 'paused');
    setText($('paused-title'), snap?.pausedBy ? `Paused by ${snap.pausedBy}` : 'Paused');
    const does = snap?.solved ? 'Show results' : snap?.paused ? 'Resume' : 'Pause';
    if ($('timer').title !== does) $('timer').title = does;
    setText($('rebus-key'), rebus !== null ? 'Enter' : 'Rebus');
    tickClock();
  }

  // A square's classes, by their bit in its look.
  const LOOKS = ['sel', 'word', 'linked', 'wrong', 'right', 'revealed'];
  // Writing even the same text or attribute again costs a layout.
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const setHidden = (el, yes) => { if (el.hidden !== yes) el.hidden = yes; };

  // The tab says where the room is at, so it can be watched from another tab:
  // a head count while friends gather, then whether the solve is paused or done.
  function renderTitle(phase) {
    const n = snap?.players?.length ?? 0;
    const status = phase === 'lobby' ? `${n} in lobby`
      : snap?.solved ? 'Solved'
      : phase === 'paused' ? 'Paused'
      : '';
    const title = [status, P.title].filter(Boolean).join(' | ');
    if (document.title !== title) document.title = title;
  }

  // Returns the clues to bring into view.
  function renderClues(w) {
    const crossDir = cur.dir === 'across' ? 'down' : 'across';
    const cross = wordOf(cur.x, cur.y, crossDir);
    for (const word of P.words) {
      const look = (word === w ? 1 : 0) | (word === cross ? 2 : 0) | (word.cells.every(([x, y]) => cells[y][x].v) ? 4 : 0);
      const lis = clueEls.get(word.i);
      const was = lis.look ?? 0;
      if (was === look) continue;
      lis.look = look;
      // The crossing clue moves with every letter typed: it jumps, and only a
      // change of the current clue is animated (style.css).
      const hop = !((was ^ look) & 1);
      for (const li of lis) {
        li.classList.toggle('hop', hop);
        li.classList.toggle('active', !!(look & 1));
        li.classList.toggle('cross', !!(look & 2));
        li.classList.toggle('done', !!(look & 4));
      }
    }
    if (w) {
      // Built only when the clue changes, so its entrance plays once per clue.
      if ($('cluebar').dataset.w !== String(w.i)) {
        // Next and Previous, and moving along the same direction, slide the new
        // clue in from that side; switching direction drops it in from below.
        const was = P.words[$('cluebar').dataset.w];
        const step = clueStep || (was?.dir === w.dir ? Math.sign(w.i - was.i) : 0);
        $('cluebar').dataset.w = w.i;
        const clue = document.createElement('span');
        clue.className = 'clue';
        if (step) clue.dataset.from = step > 0 ? 'next' : 'prev';
        const num = document.createElement('span');
        num.className = 'num';
        num.textContent = `${w.num}${w.dir === 'across' ? 'A' : 'D'}`;
        clue.append(num, clueText(w.clue));
        $('cluebar').replaceChildren(clue);
        fitClue();
      }
      // What a screen reader says for the entry input: no clue while they're hidden.
      const at = w.cells.findIndex(([x, y]) => x === cur.x && y === cur.y) + 1;
      const here = cells[cur.y][cur.x]?.v || 'empty';
      const label = litBoard() && !endDeal ? `${w.num} ${w.dir}: ${clueText(w.clue)}. Square ${at} of ${w.cells.length}, ${here}.` : 'Answer';
      if ($('entry').getAttribute('aria-label') !== label) $('entry').setAttribute('aria-label', label);
    }
    return [w, cross].filter(Boolean).map((x) => clueEls.get(x.i)[0]);
  }

  // Steps the clue bar's type down until the clue fits in its two lines; 3
  // scrolls what still doesn't. It measures the clue's layout height, which
  // its entrance animation doesn't change, and rounding can overflow by a
  // pixel or two, so only a hidden line counts.
  function fitClue() {
    const el = $('cluebar'), clue = el.firstElementChild;
    el.dataset.fit = 0;
    if (!clue) return;
    for (let f = 1; f <= 3 && clue.offsetHeight > el.clientHeight + 4; f++) el.dataset.fit = f;
  }

  function scrollList(li) {
    const list = li.parentElement;
    if (!list.offsetParent) return;
    const top = li.offsetTop;
    // The lists fade out at their ends (style.css), so a clue under a fade isn't in view.
    const fadeTop = 10, fadeBottom = 44;
    if (top < list.scrollTop + fadeTop || top + li.offsetHeight > list.scrollTop + list.clientHeight - fadeBottom) {
      list.scrollTop = top - list.clientHeight / 3;
    }
  }

  // Redrawn only when someone comes, goes or changes their name, so the
  // player's own badge isn't swapped out from under a click or keyboard focus.
  let playersDrawn = null;
  let seatsDrawn = null;
  const playersKey = (people) => JSON.stringify(people.map((p) => [
    p.name, p.color, p.you, p.peer, p.voice, voice.mutedForMe(p.voice?.peer), connecting(p),
  ]));

  // Another voice player this browser should hear but has no audio from yet.
  const connecting = (p) => voice.on && !p.you && !!p.voice && !voice.linked(p.voice.peer);

  // A headset on the badge of someone in voice, a slashed mic if they're muted.
  function voiceMark(p) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `icon vmark${p.voice.muted ? ' off' : ''}`);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', p.voice.muted ? '#i-mic-off' : '#i-headset');
    svg.append(use);
    return svg;
  }
  const voiceLabel = (p) => (!p.voice ? '' : p.voice.muted ? ' (in voice, muted)' : ' (in voice)');

  // The player's own badge is a button that changes their name.
  function badge(tag, p) {
    const el = document.createElement(p.you ? 'button' : tag);
    if (p.you) {
      el.type = 'button';
      el.dataset.rename = '';
      el.title = `${p.name} (you): change your name`;
    } else {
      el.title = p.name;
    }
    return el;
  }

  function renderPlayers() {
    const people = snap?.players ?? [];
    // Those in voice who are in another room, or on the home page.
    const far = call.elsewhere();
    const away = (snap?.away ?? []).filter((a) => !far.some((p) => p.name === a.name));
    const key = [people, far].map(playersKey) + JSON.stringify([away, far.map((p) => p.room?.id)]);
    if (key === playersDrawn) return;
    playersDrawn = key;
    const dots = $('players');
    const who = $('who');
    dots.replaceChildren();
    who.replaceChildren();
    for (const p of [...people, ...far.map((p) => ({ ...p, far: true }))]) {
      const d = badge(p.far && p.room ? 'a' : 'span', p);
      d.className = p.far ? 'dot away' : 'dot';
      if (!p.far) arrival(d, p);
      d.dataset.peer = p.peer;
      paint(d, p.color);
      d.textContent = initials(p.name);
      const where = !p.far ? voiceLabel(p) : p.room ? ` (in voice, in ${p.room.title})` : ' (in voice, not here)';
      if (p.far && p.room) d.href = `/r/${p.room.id}`; // a press goes there
      if (p.voice) { d.append(voiceMark(p)); d.title += where; }
      if (p.you || d.href) d.setAttribute('aria-label', d.title);
      dots.append(d);
      // Another player in voice: their name mutes them for you.
      let s;
      if (!p.you && p.voice) {
        s = document.createElement('button');
        s.type = 'button';
        s.dataset.mutePeer = p.voice.peer;
        const off = voice.mutedForMe(p.voice.peer);
        s.title = off ? `Unmute ${p.name} for you` : `Mute ${p.name} for you`;
        s.classList.toggle('for-me-muted', off);
        s.classList.toggle('away', !!p.far);
      } else {
        s = badge('span', p);
      }
      const i = document.createElement('i');
      i.dataset.peer = p.peer;
      paint(i, p.color);
      s.append(i, document.createTextNode(p.you ? `${p.name} (you)` : p.name));
      if (p.voice) {
        const m = voiceMark(p);
        m.setAttribute('class', `icon${p.voice.muted ? ' off' : ''}`);
        s.append(m);
      }
      if (connecting(p)) {
        s.classList.add('connecting');
        s.title += ' (connecting…)';
      }
      who.append(s);
    }
    // Everyone who has been here and isn't now, faded, after those who are.
    for (const p of away) {
      const d = document.createElement('span');
      d.className = 'dot away';
      paint(d, p.color);
      d.textContent = initials(p.name);
      d.title = `${p.name} (not here)`;
      dots.append(d);
      const s = document.createElement('span');
      s.className = 'away';
      s.title = d.title;
      const i = document.createElement('i');
      paint(i, p.color);
      s.append(i, document.createTextNode(p.name));
      who.append(s);
    }
    renderSpeaking();
  }

  // The lobby's crossword of who's here, and, for screen readers, the list.
  function renderSeats() {
    const people = snap.players ?? [];
    lobby.update(people);
    renderStart(people);
    const key = playersKey(people) + JSON.stringify(people.map((p) => p.ready));
    if (key === seatsDrawn) return;
    seatsDrawn = key;
    $('seats').replaceChildren(...people.map((p) => {
      const li = document.createElement('li');
      li.textContent = `${p.name}${p.you ? ' (you)' : ''}${people.length > 1 && p.ready ? ', ready' : ''}${voiceLabel(p)}`;
      return li;
    }));
    renderSpeaking();
  }

  // How many are ready, or how long till it starts, and the button: this player
  // is ready, then, once everyone is, start the puzzle. That's a press of its
  // own as there may be someone still to come. While it counts down, it stops it.
  const lobbyAct = { label: '', msg: null, at: -Infinity }; // what the button sends, if anything, and when that last changed
  let startsAt = null, startTick = 0;
  function renderStart(people) {
    const alone = people.length < 2, mine = !!people.find((p) => p.you)?.ready;
    const count = $('seat-count');
    const say = (text) => { if (count.textContent !== text) count.textContent = text; };
    startsAt = snap.startsIn == null ? null : clock.at + snap.startsIn;
    clearTimeout(startTick);
    count.classList.toggle('counting', startsAt !== null);
    const tick = () => {
      const left = Math.max(1, startsAt - performance.now()), n = Math.ceil(left / 1000);
      say(`Starting in ${n}`);
      if (n > 1) startTick = setTimeout(tick, left - (n - 1) * 1000 + 5);
    };
    if (startsAt !== null) tick();
    else say(alone ? `${people.length} of ${MAX_PLAYERS}` : `${people.filter((p) => p.ready).length} of ${people.length} ready`);

    const [label, msg] = startsAt !== null ? ['Wait', { t: 'wait' }]
      : alone || people.every((p) => p.ready) ? ['Start puzzle', { t: 'start' }]
      : mine ? ['Ready', null]
      : ['I’m ready', { t: 'ready' }];
    if (label === lobbyAct.label) return;
    if (lobbyAct.label) lobbyAct.at = performance.now();
    Object.assign(lobbyAct, { label, msg });
    const btn = $('start');
    btn.textContent = label;
    btn.classList.toggle('primary', !!msg && startsAt === null);
    btn.classList.toggle('done', !msg);
    // Not disabled, which would lose the keyboard's place on it.
    if (msg) btn.removeAttribute('aria-disabled');
    else btn.setAttribute('aria-disabled', 'true');
  }

  // ---------- voice ----------

  // Back in a room this browser was in voice in until its page went, or here
  // while another of its tabs is: one press brings voice here. It never comes by
  // itself: joining is always the player's own choice.
  let rejoinDeclined = false;
  function offerRejoin() {
    const offer = rejoinDeclined || !voice.available || !snap ? null : call.offer();
    if (offer) {
      $('rejoin').firstElementChild.textContent = offer === 'tab' ? 'You’re in voice in another tab.' : 'You were in voice.';
      $('rejoin-btn').lastElementChild.textContent = offer === 'tab' ? 'Use here' : 'Rejoin voice';
    }
    $('rejoin').hidden = !offer;
  }

  // Called whenever voice changes; speaking lights change often, so they're
  // toggled in place rather than redrawn.
  // Mute buttons show the microphone as it is (slashed while muted) and say what
  // a press does; to a screen reader each is one Mute toggle, pressed while muted.
  let voiceDrawn = null;
  function renderVoice() {
    const on = voice.on, muted = voice.muted, listen = voice.listenOnly;
    // Every snapshot comes through here, and most leave the controls as they were.
    const key = [on, muted, listen, voice.available, voice.joining, !!snap, !on && call.offer()].join();
    if (key === voiceDrawn) {
      if (snap) renderPlayers();
      if (snap && !snap.started) renderSeats();
      if (on) renderSpeaking();
      return;
    }
    voiceDrawn = key;
    // Without a TURN key (or local development) there's no voice to offer.
    // Someone already in voice keeps its controls, so they can still leave.
    const btn = $('voice-btn'), join = voice.joining ? 'Joining…' : 'Join voice';
    btn.hidden = !voice.available && !on;
    btn.disabled = voice.joining;
    btn.querySelector('use').setAttribute('href', !on || listen ? '#i-headset' : muted ? '#i-mic-off' : '#i-mic');
    btn.title = !on ? join : listen ? 'Voice chat (listening only)' : muted ? 'Unmute' : 'Mute';
    btn.querySelector('.label').textContent = !on ? join : listen ? 'Voice' : muted ? 'Unmute' : 'Mute';
    btn.setAttribute('aria-label', !on || listen ? btn.title : 'Mute');
    if (!on || listen) btn.removeAttribute('aria-pressed');
    else btn.setAttribute('aria-pressed', String(muted));
    btn.classList.toggle('off', on && muted);

    $('voice-bar').hidden = !on;
    const mute = $('voice-mute');
    mute.hidden = listen;
    mute.querySelector('use').setAttribute('href', muted ? '#i-mic-off' : '#i-mic');
    mute.querySelector('span').textContent = muted ? 'Unmute' : 'Mute';
    mute.setAttribute('aria-label', 'Mute');
    mute.setAttribute('aria-pressed', String(muted));

    // The mute-for-you marks live in the roster, so it may need redrawing.
    if (snap) renderPlayers();
    offerRejoin();
    if (snap && !snap.started) renderSeats();
    renderSpeaking();
  }

  function renderSpeaking() {
    // Where each player here is in the call. Anyone else marked is only in that.
    const heard = new Map((snap?.players ?? []).map((p) => [p.peer, () => (p.you ? voice.speaking() : !!p.voice && voice.speaking(p.voice.peer))]));
    for (const el of body.querySelectorAll('[data-peer]')) {
      const id = el.dataset.peer;
      el.classList.toggle('speaking', voice.on && (heard.get(id)?.() ?? voice.speaking(id)));
    }
    $('voice-btn').classList.toggle('live', voice.on && voice.speaking());
  }

  // Each other player's initials ride along with their cursor, and an outline
  // in their color goes around their word: fill is kept for the player's own
  // word, so another's never reads as theirs, and shows on top of it. Everyone
  // on the same word shares one outline, in equal lengths of their colors, and
  // more than four on a square are three and a count. Both are kept per player,
  // so they glide instead of being redrawn, and the lengths slide to make room.
  // Colors alone aren't unique: a returning player keeps theirs even if it's
  // been handed out since. Once solved, the board shows who filled each square,
  // so the player's own word drops its fill for an outline like everyone else's.
  function renderFlags() {
    const live = new Set();
    const onSquare = new Map();   // square -> { el, p } of the badges on it
    const onWord = new Map();     // word -> the outlines around it
    for (const p of snap?.players ?? []) {
      const cursor = p.you ? snap.solved && cur : p.cursor;
      if (!cursor) continue;
      const id = `${p.color} ${p.name}`;
      live.add(id);
      if (!p.you) {
        const key = `${cursor.x},${cursor.y}`;
        const el = riding(flagEls, id, () => document.createElement('span'), 'flag');
        paint(el, p.color);
        el.style.setProperty('--x', cursor.x);
        el.style.setProperty('--y', cursor.y);
        onSquare.set(key, [...(onSquare.get(key) ?? []), { el, p }]);
      }

      const w = wordOf(cursor.x, cursor.y, cursor.dir);
      const box = riding(wordEls, id, outline, 'pword');
      box.toggleAttribute('hidden', !w);
      if (!w) continue;
      const [x0, y0] = w.cells[0];
      const [x1, y1] = w.cells[w.cells.length - 1];
      onWord.set(w, [...(onWord.get(w) ?? []), box]);
      paint(box, p.color);
      box.style.setProperty('--x', x0);
      box.style.setProperty('--y', y0);
      box.style.setProperty('--cols', x1 - x0 + 1);
      box.style.setProperty('--rows', y1 - y0 + 1);
    }
    for (const on of onSquare.values()) on.forEach(({ el, p }, k) => {
      const rest = on.length > 4 && k === 3 ? on.length - 3 : 0;
      const text = rest ? `+${rest}` : initials(p.name);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('rest', !!rest);
      el.hidden = on.length > 4 && k > 3;
      el.style.setProperty('--k', Math.min(k, 3));
      el.style.setProperty('--n', Math.min(on.length, 4));
    });
    for (const on of onWord.values()) on.forEach((box, i) => {
      box.classList.toggle('shared', on.length > 1);
      // Laid out as it starts, so it's seen to grow from there.
      if (box._new) box.getBoundingClientRect();
      box._new = false;
      share(box, 100 / on.length, (100 * i) / on.length);
    });
    for (const [id, el] of flagEls) if (!live.has(id)) { el.remove(); flagEls.delete(id); }
    for (const [id, el] of wordEls) if (!live.has(id)) {
      // The others close up over the length they had.
      share(el, 0, 100);
      el.classList.add('gone');
      setTimeout(() => el.remove(), 260);
      wordEls.delete(id);
    }
  }

  function riding(els, id, make, className) {
    let el = els.get(id);
    if (!el) {
      el = make();
      el.setAttribute('class', className);
      el.setAttribute('aria-hidden', 'true');
      $('board').append(el);
      els.set(id, el);
    }
    return el;
  }

  // The line around a word, a hundred long whatever the word, to be shared out.
  // A new one starts with no length, at the end.
  function outline() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    line.setAttribute('pathLength', 100);
    svg.append(line);
    share(svg, 0, 100);
    svg._new = true;
    return svg;
  }

  function share(box, length, from) {
    box.firstChild.style.strokeDasharray = `${length} ${100 - length}`;
    box.firstChild.style.strokeDashoffset = -from;
  }

  // Partners' initials by the clues they're on, in the main lists and the
  // phone's sheet. Like the flags they're kept, and slide when someone moves.
  // Nothing scrolls for them. Past three on a clue the third counts the rest.
  // None while the clues are hidden: where someone is would say something about
  // the grid. again: the clues have moved under them.
  const HERE_MAX = 3;
  function renderHere(again = false) {
    const on = new Map();      // word -> partners on it
    if (snap?.started && !snap.paused) for (const p of snap.players ?? []) {
      const w = !p.you && p.cursor && wordOf(p.cursor.x, p.cursor.y, p.cursor.dir);
      if (w) on.set(w, [...(on.get(w) ?? []), p]);
    }
    const live = new Set();
    for (const [w, people] of on) people.forEach((p, k) => {
      // One for each list, so someone who turns a corner leaves one and joins the other.
      const id = `${p.color} ${p.name} ${w.dir}`;
      live.add(id);
      let here = hereEls.get(id);
      if (!here) {
        here = { key: '', els: clueEls.get(w.i).map((li) => {
          const el = document.createElement('span');
          el.className = 'here';
          el.setAttribute('aria-hidden', 'true');
          li.parentElement.append(el);
          return el;
        }) };
        hereEls.set(id, here);
      }
      const rest = people.length > HERE_MAX && k === HERE_MAX - 1 ? people.length - k : 0;
      const key = [w.i, k, rest, k < HERE_MAX, initials(p.name)].join();
      if (key === here.key && !again) return;
      const first = !here.key;
      here.key = key;
      here.els.forEach((el, n) => {
        paint(el, p.color);
        el.textContent = rest ? `+${rest}` : initials(p.name);
        el.classList.toggle('rest', !!rest);
        el.hidden = k >= HERE_MAX;
        el.style.transition = again || first ? 'none' : '';
        el.style.translate = `${-13 * k}px ${clueEls.get(w.i)[n].offsetTop}px`;
      });
    });
    for (const [id, here] of hereEls) {
      if (live.has(id)) continue;
      for (const el of here.els) el.remove();
      hereEls.delete(id);
    }
  }

  // The box grows away from the nearer edge of the grid's view, and its hint
  // goes above it where there's no room below.
  function renderRebus() {
    const box = $('rebus-box');
    setHidden(box, rebus === null);
    if (rebus === null) return;
    box.firstChild.textContent = rebus;
    box.style.setProperty('--x', cur.x);
    box.style.setProperty('--y', cur.y);
    const view = $('board-scroll').getBoundingClientRect();
    const sq = cellEls[cur.y][cur.x].el.getBoundingClientRect();
    box.classList.toggle('from-right', sq.left + sq.right > view.left + view.right);
    box.classList.remove('hint-up');
    const hint = box.querySelector('.hint')?.getBoundingClientRect();
    box.classList.toggle('hint-up', cur.y === P.h - 1 || (!!hint && hint.bottom > view.bottom));
  }

  function tickClock() {
    const ms = clock.ms + (clock.running ? performance.now() - clock.at : 0);
    const text = fmtTime(Math.floor(ms / 1000));
    if ($('clock').textContent !== text) showTime($('clock'), text);
  }

  // Each digit in a box of its own, all one width: a running clock holds still.
  function showTime(el, text) {
    el.replaceChildren(...[...text].map((ch) => /\d/.test(ch) ? Object.assign(document.createElement('i'), { textContent: ch }) : ch));
  }

  // The home page lists this browser's rooms with their progress. Each write
  // rewrites the whole list (and redraws an open home page), so: right away
  // when the solve or the company changes, at most every 10 seconds while the
  // grid changes, every half minute otherwise, and when the page is hidden.
  let lastSnap = null;
  function remember(s, now = false) {
    lastSnap = s;
    const grid = progressGrid(s.cells);
    const others = s.players.filter((p) => !p.you).map((p) => p.name);
    const company = [...new Set([...(saved.with ?? []), ...others])].slice(-6);
    const solvedAt = s.solved?.at ?? null;
    const news = !saved.grid || solvedAt !== (saved.solved?.at ?? null) || company.join('\n') !== (saved.with ?? []).join('\n');
    const due = Date.now() - saved.seenAt >= (grid === saved.grid ? 30_000 : 10_000);
    if (!now && !news && !due) return;
    saved = saveRoom(roomId, {
      grid, elapsedMs: s.clock.elapsedMs, paused: s.paused, solved: s.solved, with: company, seenAt: Date.now(),
      ...(s.solved?.players?.some((p) => p.you) && { played: true }),
      ...(s.solved && { own: owners(s.cells) }),
    });
  }
  // The list this page gives way to shows the board as it was left.
  addEventListener('pageswap', () => { if (lastSnap) remember(lastSnap, true); }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && lastSnap) remember(lastSnap, true);
  }, { signal });
  signal.addEventListener('abort', () => ws?.close());

  // ---------- chat ----------

  let chatRows = [];            // { m, say } for each message shown: the element its text is in

  // live: said just now. What was said before this page came in is only listed.
  function addChat(m, live) {
    const div = document.createElement('div');
    div.className = 'm';
    const b = document.createElement('b');
    paint(b, m.color || 'inherit');
    b.textContent = m.name;
    const say = document.createElement('span');
    const t = document.createElement('time');
    t.textContent = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    div.append(b, say, t);
    const named = drawSay({ m, say });
    chatRows.push({ m, say });
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(div);
    if (atBottom) log.scrollTop = log.scrollHeight;
    if (!live) return;
    // A message naming half the puzzle doesn't light half the board.
    for (const i of [...named].slice(0, 4)) glowWord(i, m.color);
    const line = `${m.name}${m.to ? '' : ':'} ${m.text}`;
    if ($('chat-sheet').hidden) {
      unread++;
      updateUnread();
      notify(line, { color: m.color, chat: !m.to, ...(m.to && { to: m.to, ms: 8000 }) });
    } else if (m.name !== myName || m.color !== myColor) $('announce').textContent = line;
  }

  // A message's text, with the clues it names as buttons. Those are only words
  // while the clues are hidden: that the puzzle has a 14A is for later. Returns
  // the words named.
  function drawSay({ m, say }) {
    // From the room: they've opened another, and here's the way.
    if (m.to) {
      const a = document.createElement('a');
      a.href = `/r/${m.to.id}`;
      a.textContent = m.to.title;
      say.replaceChildren('opened ', a);
      return new Set();
    }
    const parts = litBoard() ? parseRefs(m.text, (num, dir) => refs.get(`${num} ${dir}`)) : [m.text];
    const named = new Set();
    say.replaceChildren(...parts.map((part) => {
      if (typeof part === 'string') return document.createTextNode(part);
      named.add(part.word);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ref';
      b.dataset.word = part.word;
      b.textContent = part.text;
      return b;
    }));
    return named;
  }

  // A dot on the chat button; the count is for screen readers.
  function updateUnread() {
    $('unread').hidden = unread === 0;
    $('chat-btn').setAttribute('aria-label', unread ? `Chat, ${unread} unread` : 'Chat');
  }

  // ---------- dialogs ----------

  // What just happened, over the top bar for a few seconds, with a dot in the
  // color of the player it's about. It's one at a time: a new one takes the
  // last one's place. While the connection is down, that stands there instead
  // whenever there's nothing newer to say.
  let notice = null;            // { text, color, chat } while one is up
  let noticeTimer = 0;
  let offline = false;
  // playing: only true while the puzzle's on, so pausing takes it down.
  function notify(text, { color = null, chat = false, playing = false, to = null, ms = 3500 } = {}) {
    notice = { text, color, chat, playing, to, since: performance.now() };
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideNotice, ms);
    $('announce').textContent = text;
    drawNotice();
  }

  function hideNotice() {
    clearTimeout(noticeTimer);
    notice = null;
    drawNotice();
  }

  function drawNotice() {
    const el = $('notice'), n = notice ?? (offline ? { text: 'Reconnecting…' } : null);
    // On its way out it keeps its words (style.css).
    el.hidden = !n;
    if (!n) {
      $('announce').textContent = '';
      return;
    }
    el.classList.toggle('stay', !notice);
    el.toggleAttribute('data-chat', !!n.chat);
    el.toggleAttribute('data-who', !!n.color);
    if (n.color) paint(el, n.color);
    el.firstElementChild.textContent = n.text;
    // A press goes there, as from the chat (style.css).
    if (n.to) el.firstElementChild.replaceChildren(n.text.slice(0, -n.to.title.length), Object.assign(document.createElement('u'), { textContent: n.to.title }));
    if (!notice) $('announce').textContent = n.text;
  }

  // Where the player's name is on the page, for its letters to come from and go
  // to (nameplate.mjs): its squares in the lobby; after that the badge that was
  // pressed, or else the one in the top bar.
  function nameHome(id = 'players') {
    if (snap && !snap.started) return { squares: lobby.spots };
    return { badge: [id, 'players'].map((b) => $(b).querySelector('[data-rename]')).find((el) => el?.offsetParent) };
  }

  // Sends the letters there. In the lobby they take the place of its own.
  async function nameLands(id) {
    await plate.land(nameHome(id));
    if (!plate.asking) lobby.hold(false);
  }

  // The new name goes out now, or with the next reconnect if the connection is
  // down. id: what their badge is in. byKey: pressed from the keyboard, which
  // then stays on it.
  async function changeName(id, byKey) {
    if (plate.asking) return;
    closeSheets();
    const asked = plate.ask({ name: myName, color: myColor, from: nameHome(id) });
    lobby.hold(true);
    const name = await asked;
    if (name && name !== myName) {
      myName = name;
      store.set('name', name);
      send({ t: 'name', name });
      call.rename(name);
      // Here at once, for the letters to go to.
      const me = snap.players.find((p) => p.you);
      if (me) me.name = name;
      render();
    }
    if (snap.started) focusEntry();
    await nameLands(id);
    if (byKey && !snap.started && !modalOpen()) $('stage').querySelector('[data-rename]')?.focus();
  }

  // more: what it would do, under the question. yes: the button's label, which
  // says what it does. danger: there's no going back.
  /** @param {string} text @param {{ more?: string, yes: string, danger?: boolean }} how */
  function confirmBox(text, { more = '', yes, danger = false }) {
    return new Promise((resolve) => {
      $('confirm-text').textContent = text;
      $('confirm-more').textContent = more;
      $('confirm-more').hidden = !more;
      $('confirm-yes').textContent = yes;
      $('confirm-yes').classList.toggle('danger', danger);
      $('confirm-modal').hidden = false;
      dim();
      const done = (v) => {
        $('confirm-modal').hidden = true;
        dim();
        $('confirm-yes').onclick = $('confirm-no').onclick = null;
        resolve(v);
      };
      signal.addEventListener('abort', () => resolve(false), { once: true }); // left with the question up
      $('confirm-yes').onclick = () => done(true);
      $('confirm-no').onclick = () => done(false);
    });
  }

  // The results of a solve, one thing at a time. The letters have lifted off the
  // board; it fills in again square by square, as it was solved and in its
  // solver's color, the wrong letters coming and going in red, while the clock
  // runs up to the time and each player's bar grows. The score counts up, the
  // last square throws some of the letters, and once they've landed any badges
  // are stamped onto their players' rows one by one, each lighting its squares
  // on the board. Played once by itself, and again, wave and all, by Replay; the
  // clock opens the results again, finished, and so does coming back to the
  // room. They stand where the clues were, and where there's height for both the
  // clues come back under them at the end; on a phone they're where the clue and
  // the keys were. The board doesn't move for them.
  let result = null;
  function showDone(s, { again = false } = {}) {
    doneShownFor = s.at;
    saved = saveRoom(roomId, { doneShown: s.at });
    const title = s.revealedSquares ? 'Finished' : 'Solved';
    $('done-title').textContent = title;
    // The constructor's note: the room sends it only once the puzzle is solved.
    $('done-note').hidden = !snap?.explanation;
    $('done-note-text').textContent = snap?.explanation ?? '';
    result?.finish();
    result = buildResult(s);
    $('results').hidden = false;
    $('results').scrollTop = 0;
    body.toggleAttribute('data-results', true);
    $('announce').textContent = `${title} in ${fmtTime(s.seconds)}`;
    if (!modalOpen()) focusEntry();
    $('done-again').disabled = calm.matches;
    if (again || calm.matches) result.finish();
    else result.play();
    // Once it's all in there, for its height.
    placeResults();
  }

  // Beside the board, the clue lists go under the results if there's height for
  // a fair piece of them; else the two take turns, with a button.
  function placeResults() {
    const results = $('results'), lists = $('clues');
    body.toggleAttribute('data-below', beside.matches && !results.hidden);
    if (!body.hasAttribute('data-below')) return;
    // Side by side the lists need less of it than one over the other.
    const least = matchMedia('(min-width: 1200px)').matches ? 190 : 300;
    if (results.scrollHeight > results.clientHeight + 1 || lists.clientHeight < least) return body.removeAttribute('data-below');
    for (const li of lists.querySelectorAll('li:is(.active, .cross)')) scrollList(li);
  }

  function buildResult(s) {
    // Squares come from the snapshot: once solved, each says who solved it (by)
    // and when (t), and by their place in players (p); one nobody solved has
    // none.
    const board = $('board');
    const squares = [];
    for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
      const c = cells[y][x], { el } = cellEls[y][x];
      if (c && c.o !== 'pre') squares.push({ el, x, y, c, t: c.t ?? s.seconds, who: c.p ?? null });
    }
    squares.sort((a, b) => a.t - b.t);

    // A row for each player's squares, then any a reveal filled. They add up
    // to every square there was to solve.
    // A solve from before squares were credited has no players: no rows.
    const total = s.squares ?? squares.length;
    const players = s.players ?? [];
    const nobody = Math.max(0, total - players.reduce((n, p) => n + p.squares, 0));
    const rows = players.map((p) => playerRow(p, total));
    if (nobody && s.players) rows.push(playerRow({ squares: nobody }, total));
    $('done-players').replaceChildren(...rows.map((r) => r.el));

    // Badges, in the order they're given out. Lighting one dims the grid but
    // for its squares. A pressed one also says what it was for, where the clue
    // is, and stays lit; while they're given out they come too fast to read.
    const awards = rows.filter((r) => r.badge).sort((a, b) => KINDS.indexOf(a.badge.kind) - KINDS.indexOf(b.badge.kind));
    let zone = null, spotted = null;
    const spot = (r, pressed = false) => {
      spotted = r;
      sayBadge(pressed ? r : null);
      for (const el of board.querySelectorAll('.on, .key')) el.classList.remove('on', 'key');
      zone?.remove();
      zone = null;
      board.classList.toggle('spot', !!r);
      for (const a of awards) {
        a.stamp.classList.toggle('lit', a === r);
        a.stamp.setAttribute('aria-pressed', String(a === r));
      }
      if (!r) return;
      const at = ([x, y]) => cellEls[y]?.[x]?.el;
      for (const xy of r.badge.on) at(xy)?.classList.add('on');
      for (const xy of r.badge.key) at(xy)?.classList.add('key');
      if (r.badge.zone) {
        const [x, y, w, h] = r.badge.zone;
        zone = Object.assign(document.createElement('span'), { className: 'zone' });
        paint(zone, r.color);
        Object.assign(zone.style, { left: `${(100 * x) / P.w}%`, top: `${(100 * y) / P.h}%`, width: `${(100 * w) / P.w}%`, height: `${(100 * h) / P.h}%` });
        board.append(zone);
      }
    };
    let timers = [];
    const later = (ms, f) => timers.push(setTimeout(f, ms));
    // The clue lists under the results wait for the end of it.
    const told = (yes) => body.toggleAttribute('data-told', yes);
    // after: ms, for the thrown letters to land first.
    const award = (after) => {
      awards.forEach((r, i) => later(after + i * 900, () => { r.show(true); spot(r); }));
      later(after + awards.length * 900, () => { spot(null); told(true); });
    };
    for (const r of awards) {
      r.stamp.addEventListener('click', () => {
        const again = spotted === r && !$('badgebar').hidden;
        stop();
        told(true); // pressed before they were all given out
        for (const a of awards) a.show(false);
        spot(again ? null : r, true);
      });
    }

    // The checks asked for, which cost the score time; the words are for
    // screen readers and on hover. Wrong letters cost the group nothing, so
    // they go uncounted here.
    const tally = [];
    if (s.checks) tally.push(mark('checked', s.checks, plural(s.checks, 'check')));
    $('done-tally').replaceChildren(...tally);
    $('done-tally').hidden = !tally.length;

    const score = scoreBox(s);
    const time = $('done-time');
    let raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      for (const t of timers) clearTimeout(t);
      timers = [];
    };

    // k: how far along the solve, 0 to 1.
    const showAt = (k) => {
      const now = k * s.seconds;
      const counts = new Map();
      for (const q of squares) {
        const on = q.t <= now && k > 0;
        if (on) counts.set(q.who, (counts.get(q.who) ?? 0) + 1);
      }
      // A player's row counts their place; the row a reveal filled, the rest.
      rows.forEach((r, i) => r.grow(k >= 1 ? r.n : counts.get(r.color ? i : null) ?? 0));
      showTime(time, fmtTime(Math.floor(now)));
    };
    const lastSquare = s.last && cellEls[s.last[1]][s.last[0]].el;
    const finish = () => {
      stop();
      told(true);
      showAt(1);
      score.set(1);
      for (const r of awards) r.show(false);
      spot(null);
      uncover();
    };
    const uncover = () => {
      board.classList.remove('replaying', 'wave', 'covered');
      fx.clear();
    };
    // again: from the wave that lifts the letters off, which the first time has
    // just been.
    const play = (again = false) => {
      stop();
      spot(null);
      told(false);
      $('thrown').replaceChildren();
      for (const r of awards) r.hide();
      score.set(0);
      showAt(0);
      if (again) later(liftLetters(s, true), fill);
      else fill();
    };
    const fill = () => {
      board.classList.add('replaying', 'covered');
      board.classList.remove('wave');
      // The solve in about two and a half seconds, longer for a bigger grid;
      // then the score counts up.
      const replayMs = Math.min(3200, Math.max(1600, 1100 + squares.length * 6.5));
      const scoreMs = 520;
      const t0 = performance.now() + 250;
      const turns = replayTurns(squares.map(({ x, y, c, t }) => ({ x, y, v: c.v, t })), letters, { w: P.w, h: P.h, seconds: s.seconds, full: replayMs });
      // The last square pops as the score starts counting: the solve lands.
      fx.play({ k: 'replay', t0: performance.timeOrigin + t0, turns, full: replayMs, last: s.last && { x: s.last[0], y: s.last[1] }, ms: replayMs + scoreMs });
      let filled = false;
      const frame = (t) => {
        const e = t - t0;
        if (e < replayMs) {
          showAt(Math.max(0, e / replayMs));
        } else {
          if (!filled) { filled = true; showAt(1); }
          const k = Math.min(1, (e - replayMs) / scoreMs);
          score.set(1 - (1 - k) ** 3);
          if (k >= 1) {
            raf = 0;
            uncover();
            throwLetters(squares, lastSquare ?? board);
            award(LAND);
            return;
          }
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };
    // Puts out a badge that was pressed. True if one was.
    const unlight = () => {
      if ($('badgebar').hidden) return false;
      spot(null);
      return true;
    };
    return { play, finish, stop, unlight };
  }

  // What a badge was for, over the clue, or on a phone over the top of the
  // results, in its player's color. r: its row, or null for none.
  function sayBadge(r) {
    const bar = $('badgebar');
    bar.hidden = !r;
    if (!r) return;
    const says = badgeSays(r.badge, { words: P.words, cells });
    const icon = document.createElement('span');
    icon.className = 'mark';
    if (r.badge.where) icon.dataset.where = r.badge.where;
    icon.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${r.badge.kind}"/></svg>`;
    bar.replaceChildren(icon, says);
    paint(bar, r.color);
    $('announce').textContent = says;
  }

  // A player's row, or, without a color, the row of squares a reveal filled:
  // a dot, a name, any badge, the squares, and a bar for their share of all of
  // them.
  function playerRow(p, total) {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'name';
    const n = document.createElement('span');
    n.className = 'n';
    const bar = document.createElement('span');
    bar.className = 'bar';
    bar.innerHTML = '<i></i>';
    if (p.color) {
      paint(li, p.color);
      dot.textContent = initials(p.name);
      name.append(Object.assign(document.createElement('span'), { className: 'pname', textContent: p.name }));
      if (p.you) name.append(Object.assign(document.createElement('span'), { className: 'you', textContent: 'You' }));
      li.setAttribute('aria-label', `${p.name}${p.you ? ' (you)' : ''}: ${plural(p.squares, 'square')}`);
    } else {
      li.className = 'revealed';
      dot.innerHTML = '<svg class="icon"><use href="#i-eye"/></svg>';
      name.textContent = 'Revealed';
      li.setAttribute('aria-label', `Revealed: ${plural(p.squares, 'square')}`);
    }
    li.append(dot, name, n, bar);
    const stamp = p.color && p.badge ? badgeStamp(p.badge) : null;
    let grown = -1;
    if (stamp) name.append(stamp);
    return {
      el: li, n: p.squares, color: p.color ?? null, badge: stamp && p.badge, stamp,
      hide: () => stamp?.classList.add('wait'),
      // Stamped on: with a thump, or, still, as if it always was.
      show: (thump) => {
        stamp.classList.remove('wait', 'in');
        li.classList.remove('thump');
        if (!thump) return;
        void stamp.offsetWidth;
        stamp.classList.add('in');
        li.classList.add('thump');
      },
      grow: (k) => {
        if (k === grown) return;
        grown = k;
        n.textContent = k;
        bar.style.setProperty('--share', `${total ? (100 * k) / total : 0}%`);
      },
    };
  }

  // A badge: its mark and its name, stamped on a little crooked.
  const BADGE = {
    found: ['Found it', -2.4], unstuck: ['Unstuck', 1.8], assist: ['Assist', -1.2], marquee: ['Marquee', 1.5], corner: [null, -2.1],
  };
  function badgeStamp(b) {
    const [label, tilt] = BADGE[b.kind] ?? [];
    const name = b.where ?? label;
    if (!name) return null;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'stamp';
    if (b.where) el.dataset.where = b.where;
    el.style.setProperty('--tilt', `${tilt}deg`);
    el.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${b.kind}"/></svg>`;
    el.append(name);
    return el;
  }

  function mark(kind, n, words) {
    const li = document.createElement('li');
    li.className = kind;
    li.title = words;
    li.setAttribute('aria-label', words);
    const glyph = document.createElement('i');
    glyph.setAttribute('aria-hidden', 'true');
    if (kind === 'checked') glyph.innerHTML = '<svg class="icon"><use href="#i-check"/></svg>';
    li.append(glyph, String(n));
    return li;
  }

  // The score, and the records it sets for the players in it: the highest
  // score on a full-size grid, and the fastest solve without reveals of this
  // kind of puzzle. Beside a full-size grid's score, the run of recent scores
  // with the best before this one as a line across.
  const RUN = 11;
  function scoreBox(s) {
    const n = s.score ?? 0;
    const big = fullSize(P.w, P.h);
    const rec = noteRecords(roomId, s, { w: P.w, h: P.h, played: !!s.players?.some((p) => p.you) });
    const high = big && rec.score?.id === roomId && rec.score.beat != null;
    const fastest = rec.fastest?.id === roomId && rec.fastest.beat != null;
    const best = big && rec.score ? (rec.score.id === roomId ? rec.score.beat : rec.score.n) : null;

    $('done-num').classList.toggle('high', high);
    $('done-num').classList.toggle('fastest', fastest);
    $('done-fastest').textContent = fastest ? `Fastest ${s.difficulty ?? `${P.w}×${P.h}`}` : '';
    $('done-fastest').classList.toggle('new', fastest);
    $('done-best').textContent = high ? 'New high score' : best != null ? `Best ${best}` : '';
    $('done-best').classList.toggle('new', high);

    const run = big ? recentScores(roomId, RUN) : [];
    const hist = $('done-hist');
    hist.hidden = !run.length;
    const top = Math.max(n, best ?? 0, ...run) * 1.08 || 1;
    const bars = [...run, n].map((v, i, all) => {
      const b = document.createElement('i');
      if (i === all.length - 1) b.className = 'today';
      b.style.setProperty('--h', `${(100 * v) / top}%`);
      return b;
    });
    const line = document.createElement('span');
    line.className = 'line';
    line.style.bottom = `${(100 * (best ?? 0)) / top}%`;
    hist.replaceChildren(...bars, ...(best != null ? [line] : []));

    const box = $('done-scorebox');
    // A solve from before scores were kept: just its time.
    box.classList.toggle('bare', !Number.isFinite(s.score));
    const out = $('done-score');
    // Its room from the start, so the time beside it doesn't move as it counts.
    out.style.minWidth = `${String(n).length * 0.55}em`;
    return {
      // k: 0 to 1 of the way to the score.
      set(k) {
        out.textContent = Math.round(n * k);
        box.classList.toggle('replaying', k <= 0);
        box.classList.toggle('scored', k >= 1);
      },
    };
  }

  function closeDone() {
    result?.finish();
    $('results').hidden = true;
    $('thrown').replaceChildren();
    for (const a of ['data-results', 'data-below', 'data-told']) body.removeAttribute(a);
    focusEntry();
  }

  // The last square (or the middle of the board) throws some of the puzzle's
  // letters, in their solvers' colors, up and over to land spread about the
  // middle of the board, where they rest a moment and sink away. All of it
  // stays in view.
  const LAND = 1450; // ms: until the last have landed
  function throwLetters(squares, from) {
    if (calm.matches) return;
    const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
    const at = from.getBoundingClientRect(), b = $('board').getBoundingClientRect();
    const [x0, y0] = mid(at), [cx] = mid(b), cy = b.top + b.height * 0.45;
    // As large as the board's squares where they come from it, within reason.
    const size = Math.max(20, Math.min(40, from.matches('.cell') ? at.width * 0.8 : 22));
    const within = (v, max) => Math.max(size * 0.7, Math.min(max - size * 0.7, v));
    const lettered = squares.filter((q) => q.c.v);
    const picked = [];
    while (picked.length < 24 && lettered.length) picked.push(...lettered.splice(Math.floor(Math.random() * lettered.length), 1));
    $('thrown').replaceChildren(...picked.map(({ c }) => {
      const el = document.createElement('i');
      el.textContent = [...c.v][0];
      if (c.by) paint(el, c.by);
      el.style.setProperty('--s', `${size}px`);
      return el;
    }));
    [...$('thrown').children].forEach((el, i, all) => {
      // Each lands on a turn of a spiral, so no two land together.
      const angle = i * 2.4, r = (0.25 + (0.75 * ((i * 7) % all.length)) / all.length) * b.width * 0.46;
      const tx = within(cx + Math.cos(angle) * r, innerWidth), ty = within(cy + Math.sin(angle) * r * 0.8, innerHeight);
      const up = 90 + ((i * 37) % 70), turn = (i % 2 ? 1 : -1) * (140 + i * 9);
      const pose = (x, y, deg, k) => `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${deg}deg) scale(${k})`;
      el.animate([
        ...Array.from({ length: 13 }, (_, j) => {
          const p = j / 12;
          const y = Math.max(size * 0.7, y0 + (ty - y0) * p - up * 4 * p * (1 - p));
          return { transform: pose(x0 + (tx - x0) * p, y, turn * p, 0.4 + 0.6 * Math.min(1, p * 3)), opacity: 1, offset: p * 0.62 };
        }),
        { transform: pose(tx, ty, turn, 1), opacity: 1, offset: 0.82 },
        { transform: pose(tx, ty + 14, turn, 0.8), opacity: 0 },
      ], { duration: 1500, delay: i * 9, fill: 'both' }).onfinish = () => el.remove();
    });
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }

  async function invite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      notify('Link copied');
    } catch {
      prompt('Copy this link:', inviteUrl);
    }
  }

  function showError(text) {
    // Nothing of the game behind it: there's no game to go back to.
    failed = true;
    plate.shut();
    body.dataset.phase = 'error';
    boardDrawn();
    $('error-text').textContent = text;
    $('error-modal').hidden = false;
    dim();
    call.out({ lost: true });
  }

  // No room to be in: it's gone, or never was.
  function showLost(text) {
    failed = true;
    plate.shut();
    body.dataset.phase = 'error';
    boardDrawn();
    closeMenus();
    $('lost-text').textContent = text;
    if (!$('lost').hidden) return;
    $('lost').hidden = false;
    lose($('lost'), signal);
    call.out({ lost: true });
  }

  function cap(s) { return s[0].toUpperCase() + s.slice(1); }
}

begin(show);

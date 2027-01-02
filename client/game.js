// Crossword player. The server owns the answers; this page renders the shared
// state, applies the player's own typing optimistically, and sends intents.

import { applyTheme, ask, fmtTime, initials, paint, store } from './common.mjs';
import { createRow } from './acrostic-row.mjs';
import { boardDrawn } from './arrive.mjs';
import { createBoard } from './board.mjs';
import { createChat } from './chat.mjs';
import { bring, createClues } from './clues.mjs';
import { createClock } from './clock.mjs';
import { createConnection } from './connection.mjs';
import { createCursor } from './cursor.mjs';
import { byline } from './daily.mjs';
import { today } from '../core/daily.mjs';
import { applyOp, createEdits } from './edits.mjs';
import { createFx } from './fx.mjs';
import { clearGlows } from './glow.mjs';
import { clearShoves } from './shove.mjs';
import { createInvite } from './invite.mjs';
import { createKeeper } from './keeper.mjs';
import { createKeys } from './keys.mjs';
import { readingOf } from './kinds.mjs';
import { createLights } from './lights.mjs';
import { createLobby, deal } from './lobby.mjs';
import { lose } from './lost.mjs';
import { checkSays } from './marks.mjs';
import { createMenus } from './menus.mjs';
import { createNameplate } from './nameplate.mjs';
import * as nav from './nav.mjs';
import { colorOf, tell } from './news.mjs';
import { createNotices } from './notices.mjs';
import { setHidden, setOff, setText, showTime } from './page.mjs';
import { createPartners } from './partners.mjs';
import { createPause } from './pause.mjs';
import { fullPings, takePing } from '../core/players.mjs';
import { createResults } from './results.mjs';
import { createRoster } from './roster.mjs';
import { createSheets } from './sheets.mjs';
import * as call from './call.mjs';
import { voice } from './call.mjs';
import { createView } from './view.mjs';
import { createVoiceControls } from './voice-controls.mjs';
import { createTrouble } from './trouble.mjs';
import { createUnsent, takeUnsent } from './unsent.mjs';
import { begin, finder, go } from './visit.mjs';
import { TRY_LATER, WRONG, createWhereabouts } from './whereabouts.mjs';

/**
 * @import { Dir, PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { ClientMessage, Letter, Poked, Scope, ServerMessage, Snapshot } from '../core/protocol.mjs'
 * @import { Board, Edit } from './nav.mjs'
 * @import { Home } from './nameplate.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { Place } from './refs.mjs'
 * @import { Cells, Now } from './page.mjs'
 * @import { SeenRoom } from './device.mjs'
 */

const HERE_MS = 2000; // how long someone new waits to see who's there, before they're only asked for a name

// The room's page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const { body } = document;     // this page's: another takes its place (visit.mjs)
  const $ = finder(signal);

  const roomId = location.pathname.split('/').pop() ?? '';

  // Here from init on, before anything reads them.
  /** @type {PublicPuzzle} */
  let P;                        // the puzzle, without its answers
  /** @type {Board} */
  let B;                        // P indexed for moving around (nav.mjs)
  /** @type {Reading} */
  let reading;                  // and how its words are gone through and spoken of (kinds.mjs)
  /** @type {Cells} */
  let cells;                    // snapshot + this player's edits still waiting for their ack
  /** @type {Map<string, number>} */
  const refs = new Map();       // "14 across" -> word index, for clues named in chat

  /** @type {Snapshot | null} */
  let snap = null;              // last server snapshot
  /** @type {Letter[] | null} */
  let letters = null;           // every letter of the solve, for its replay, once the room sends them
  const left = takeUnsent(roomId);
  const edits = createEdits(left); // the player's own, till the room has them for good (edits.mjs)
  const unsent = createUnsent(roomId, edits.session);
  /** @type {string} */
  let myName = store.get('name', '');
  /** @type {string | null} */
  let myColor = null;
  const clock = createClock({ inView: !document.hidden, ms: left.at(-1)?.[1].ms });
  const keepUnsent = () => unsent.keep(edits.unsaved, clock.read(true));
  keepUnsent();
  document.addEventListener('visibilitychange', () => { clock.view(!document.hidden); if (document.hidden) { keepUnsent(); game.keep(); } }, { signal });
  /** @type {string | true | null} */
  let deletedBy = null;         // who deleted the room (true: this player), told just before the socket closes
  let failed = false;           // an error dialog is up, with no room behind it
  /** @type {Scope | null} */
  let checked = null;           // what this player has just had checked, till a snapshot has the marks

  // Made once the puzzle is here (init).
  /** @type {ReturnType<typeof createLights>} */
  let light;                    // shows what a ping points at
  /** @type {ReturnType<typeof createBoard>} */
  let board;                    // the squares
  /** @type {ReturnType<typeof createRow>} */
  let row;                      // an acrostic's, under the board: null in a crossword
  /** @type {ReturnType<typeof createChat>} */
  let chat;
  /** @type {ReturnType<typeof createClues>} */
  let clues;
  /** @type {ReturnType<typeof createCursor>} */
  let cursor;                   // the player's square, and what they type there
  /** @type {ReturnType<typeof createKeys>} */
  let keys;                     // what the player types with
  /** @type {ReturnType<typeof createMenus>} */
  let menus;
  /** @type {ReturnType<typeof createPartners>} */
  let partners;                 // where everyone else is
  /** @type {ReturnType<typeof createRoster>} */
  let roster;                   // who's here
  /** @type {ReturnType<typeof createView>} */
  let view;                     // how far the grid is scrolled
  /** @type {ReturnType<typeof createResults>} */
  let results;                  // the end of the solve
  /** @type {ReturnType<typeof createKeeper>} */
  let keeper;                   // what this browser keeps of the room

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Room beside the board for the clues, or the results.
  const beside = matchMedia('(min-width: 900px) and (min-height: 501px)');

  // The room as the page's other parts read it (page.mjs): only this file
  // changes it.
  /** @type {Now} */
  const now = {
    get snap() { return snap; },
    get cells() { return cells; },
    get letters() { return letters; },
    get cur() { return cursor.at; },
    get rebus() { return cursor.rebus; },
    get name() { return myName; },
    get color() { return myColor; },
    get clock() { return clock; },
    get lit() { return litBoard(); },
    get word() { return curWord(); },
    wordOf: (x, y, dir) => wordOf(x, y, dir),
  };

  const notices = createNotices($, now, {
    onChat: () => { if (!plate.asking) chat.open(); }, onGo: go, onPlace: (at) => goTo(at),
    onLate({ at, color = null }) {
      const w = at && wordNamed(at);
      if (w) light(w, color, true);
    },
  });
  const { notify } = notices;
  const connection = createConnection({
    roomId, edits, signal, name: () => myName, cursor: () => cursor.at,
    onClosed,
    dial: (url) => game.dial(url),
    // On this device the clock stops out of view, and says so itself.
    onHeard() { if (game.where === 'room') clock.heard(); },
    onMessage(msg) {
      trouble.over();
      const was = snap;
      onMessage(msg);
      if (msg.t !== 'state') return;
      if (was?.started !== msg.started || was?.paused !== msg.paused || was?.solved?.at !== msg.solved?.at) game.keep();
      else game.keepSoon();
    },
    clock: () => clock.read(true),
    onTrouble: drawStanding,
    onFailed(times, why) { if (!snap && game.where === 'room') trouble.failed(times, why); },
  });
  const { send } = connection;
  const game = createWhereabouts({ roomId, snap: () => snap, connection, notices, onChange: drawStanding });
  const lobby = createLobby($('stage'), (/** @type {string} */ peer, /** @type {number} */ i) => poke({ peer, i }));
  const plate = createNameplate();
  const sheets = createSheets({ $, body, signal, naming: () => plate.asking });
  const trouble = createTrouble({
    $, roomId, signal, dim: sheets.dim, onRetry: connection.retry,
    onGone() {
      connection.stop();
      onClosed(4004);
    },
  });
  const fx = createFx($('board'), signal); // what draws the board's big moments
  const pause = createPause({
    board: $('board'), scroller: $('board-scroll'), fx,
    onPress: (/** @type {number} */ x, /** @type {number} */ y) => poke({ x, y }),
  });

  // Gives the grid the keys.
  const focusGrid = () => keys?.focus();

  const voiceControls = createVoiceControls({ $, now, voice, call, onChat: () => chat?.open() });

  call.enter({
    id: roomId,
    title: () => P?.title ?? '',
    name: () => myName,
    send,
    onChange: drawVoice,
    askListenOnly: () => sheets.confirm('Your microphone isn’t available. Join voice to listen only?', { yes: 'Listen only' }),
    notice: (/** @type {string} */ text, /** @type {string | undefined} */ about) => notify(text, { color: about ? colorOf(snap, about) : null }),
  }, signal);

  // ---------- boot ----------

  const GONE = 'This room is gone.', NONE = 'This room doesn’t exist or has expired.';

  applyTheme(store.get('theme', 'system'));
  init().catch((e) => signal.aborted || showError(e.message || WRONG, { again: true }));

  async function init() {
    // Nothing of the room but its title and who's there, until they have a name to be in it with.
    body.toggleAttribute('data-joining', !myName);
    // If who's there can't be had, or not soon, they're only asked for a name.
    const here = myName ? null : ask(`/api/room/${encodeURIComponent(roomId)}/summary`, HERE_MS).then((r) => (r.ok ? r.body : null), () => null);
    const found = await game.find();
    if (signal.aborted) return;
    if (!found) return showLost(NONE);
    P = found.puzzle;
    index();
    cursor = createCursor({
      puzzle: P, grid: B, reading, now, canEdit, arriving: () => !!endDeal, enter,
      onFilled: (squares, dir) => board.wash(squares, dir),
      onMoved() { view.moved(); connection.moved(); },
      render,
    });
    row = createRow({ $, puzzle: P, now, onPress([x, y]) { focusGrid(); cursor.place(x, y, 'acrostic'); } });
    board = createBoard({ $, body, puzzle: P, wordAt: B.wordAt, row, now, calm, signal });
    clues = createClues({
      $, puzzle: P, now, calm,
      onTurn() { cursor.keys.turn(); focusGrid(); },
      onPick(word, inSheet, at) {
        // Never a turn, though the player may be there already: typing the clue
        // before it to its end goes on to this one's first square.
        if (at) cursor.place(...at, P.words[word].dir);
        else cursor.toWord(word);
        focusGrid();
        if (inSheet) sheets.close();
      },
      // The arrows hand the keys back to the grid, so Space after one switches
      // direction rather than pressing it again.
      onNext(delta) { cursor.keys.next(delta); focusGrid(); },
    });
    view = createView({ $, squares: board.squares, now, calm, signal, playing: canEdit, onScroll: board.drawRebus, focus: focusGrid });
    results = createResults({
      $, body, roomId, puzzle: P, squares: board.squares, row, now, fx, beside, calm,
      bring, onShown: (at) => keeper.show(at), focus: focusGrid,
    });
    roster = createRoster({ $, body, now, voice, elsewhere: call.elsewhere, lobby, onStart: sendAction });
    partners = createPartners({ board: $('board'), row, lists: clues.lists, clueEls: clues.els, now });
    chat = createChat({
      $, body, signal, now, sheets, notices, focus: focusGrid,
      naming: reading.naming, find: (num, dir) => refs.get(`${num} ${dir}`),
      say: (text) => sendAction({ t: 'chat', text }),
      wordAt: (i) => P.words[i], here: clueHere,
      onNamed: (named, color) => {
        if (!canPing()) return;
        for (const w of named) light(w, color);
        pin(named[0], named[0].cells[0], color);
      },
      onGo: goTo,
      onPlaced(open) {
        results.place();
        // Opening under the lists, it takes their lower part.
        if (open) clues.bringCurrent();
      },
    });
    light = createLights({ squares: board.squares, row, clues, reading, notice: noticeOf, now, calm });
    const invite = createInvite({ $, roomId, notify, confirm: sheets.confirm, ready: () => game.where !== 'device' || game.bringOnline() });
    menus = createMenus({
      $, body, signal, roomId, sheets,
      pointless: (scope) => canEdit() && !checkable(scope),
      onPointless: () => notify('There’s nothing to check.'),
      onTheme: () => fx.theme(),
      onDownload: game.download,
      acts: {
        check(scope) {
          $('announce').textContent = ''; // so that the same again is news
          sendAction({ t: 'check', scope, ...cursor.at });
        },
        reveal: (scope) => sendAction({ t: 'reveal', scope, ...cursor.at }),
        rebus: cursor.keys.rebus,
        ping,
        invite,
        delete: () => sendAction({ t: 'delete' }),
      },
    });
    keys = createKeys({
      $, signal, turns: !!reading.key,
      playing: () => !!snap?.started, busy: () => sheets.busy, inRebus: () => cursor.rebus !== null,
      on: cursor.keys,
      onPing: ping,
      onKey: () => results.unlight(),
    });
    wireUi();

    fx.faces(board.faces);
    renderTitle('connecting');
    // In the bar, and where a phone has it instead (player.css): over who paused
    // it, and over the results.
    for (const id of ['title', 'paused-name', 'done-name']) $(id).textContent = P.title;
    $('byline').textContent = byline({ ...P, date: P.daily }, today(), true);
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (body.querySelectorAll('.note'))) {
      el.hidden = !P.notes;
      /** @type {HTMLElement} */ (el.querySelector('p')).textContent = P.notes ?? '';
    }
    keeper = createKeeper(roomId, P, game.where, signal);
    drawStanding();

    if (!myName) {
      $('lobby').classList.add('joined');
      lobby.hold(true);
      const there = await here;
      if (signal.aborted) return;
      if (there?.players.length) {
        body.dataset.company = '';
        // Their name is written in the color the room will give it.
        paint(body, there.next, 'me');
        body.toggleAttribute('data-me', !!there.next);
        $('lobby').hidden = false;
        $('seats').replaceChildren(...there.players.map((/** @type {{ name: string }} */ p) => Object.assign(document.createElement('li'), { textContent: p.name })));
        lobby.company(there.players, there.started);
      }
      const asked = plate.ask();
      boardDrawn((picture) => plate.rise(picture, board.kinds)); // they've a name to write first
      myName = await asked ?? '';
      store.set('name', myName);
    }
    if (found.seen) showSeen(found.seen);
    if (game.where === 'gone') expire();
    else connection.open({ lost: !!found.seen });
    render();
    const ticking = setInterval(tickClock, 250);
    signal.addEventListener('abort', () => clearInterval(ticking));
  }

  // The room as it was last seen, till it can be reached: a page that's cut off.
  // What it had acknowledged was another page's.
  /** @param {SeenRoom} seen */
  function showSeen({ snap: was }) {
    const elapsedMs = Math.max(was.clock.elapsedMs, clock.read(true));
    onMessage({ t: 'welcome', name: myName, color: was.players.find((p) => p.you)?.color ?? null, voice: false });
    onMessage({ ...was, ack: 0, saved: 0, clock: { ...was.clock, elapsedMs } });
  }

  function index() {
    B = nav.makeBoard(P);
    reading = readingOf(P);
    body.dataset.kind = P.kind;
    for (const w of P.words) if (reading.clued.includes(w.dir)) refs.set(`${w.num} ${w.dir}`, w.i);
    cells = P.blocks.map((row) => row.map((b) => (b ? null : { v: '' })));
  }

  // ---------- UI wiring ----------

  // The element pressed, or the one like q it's in.
  /** @param {Event} e @param {string} q */
  const pressed = (e, q) => /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest?.(q));

  function wireUi() {
    $('board').addEventListener('click', (e) => {
      focusGrid();
      const el = pressed(e, '.cell');
      if (!el || el.classList.contains('block')) return;
      view.tap(() => cursor.press(Number(el.dataset.x), Number(el.dataset.y)));
    });
    // Once solved, the clock holds the final time and opens the results again.
    $('timer').addEventListener('click', () => {
      if (snap?.solved) results.show(snap.solved, { again: true });
      else sendAction({ t: snap?.paused ? 'resume' : 'pause' });
    });
    $('resume').addEventListener('click', () => { sendAction({ t: 'resume' }); focusGrid(); });

    // The player's own badge, in the top bar, the lobby or the chat, changes their name.
    for (const id of ['players', 'stage', 'who']) {
      $(id).addEventListener('click', (e) => { if (pressed(e, '[data-rename]')) changeName(id, !e.detail); });
    }

    // sheets
    $('clues-btn').addEventListener('click', () => sheets.open('clue-sheet', clues.centerInSheet));

    // A badge stays lit until something else is pressed.
    document.addEventListener('click', (e) => { if (!pressed(e, '.stamp')) results.unlight(); }, { capture: true, signal });
    window.addEventListener('keydown', onEscape, { capture: true, signal });
  }

  // Esc closes what's on top: an open menu, then a dialog that can be
  // cancelled, then a sheet, then a badge lit in the results, then those. In
  // the chat under the clues it goes back to the grid and leaves the chat open.
  // Only with nothing open does it reach the grid, where it starts or ends a
  // rebus. The error dialogs have nothing to go back to.
  /** @param {KeyboardEvent} e */
  function onEscape(e) {
    if (e.key !== 'Escape' || e.isComposing) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (menus?.open) return stop(), menus.close();
    if (['error-modal', 'trouble-modal', 'replaced-modal'].some((id) => !$(id).hidden)) return;
    if (plate.asking) return stop(), plate.cancel();
    if (!$('confirm-modal').hidden) return stop(), $('confirm-no').click();
    if (sheets.busy) return stop(), sheets.close(), focusGrid();
    if (pressed(e, '.docked')) return stop(), /** @type {HTMLElement} */ (document.activeElement).blur(), focusGrid();
    if (results.unlight()) return stop();
    if (results.open) return stop(), results.close();
  }

  // ---------- grid model ----------

  /** @type {(x: number, y: number, dir: Dir) => Word | undefined} */
  const wordOf = (x, y, dir) => P.words[B.wordAt[dir][y][x]];
  const curWord = () => wordOf(cursor.at.x, cursor.at.y, cursor.at.dir);
  const canEdit = () => game.where !== 'gone' && !!snap?.started && !snap.solved && !snap.paused && !endDeal;
  // A solved board is still there to point at.
  const canPing = () => litBoard() && !endDeal;

  // What the player types, here at once and on its way to the room. Returns the
  // squares that were empty. Whoever calls it draws.
  /** @param {Edit[]} list @param {Dir} dir @returns {Square[]} */
  function enter(list, dir) {
    const filled = list.filter(([x, y, v]) => v && !cells[y][x]?.v);
    board.typing(list, dir);
    const op = edits.add(list, dir, list.map(([x, y]) => snap?.cells[y][x]?.v ?? ''));
    applyOp(cells, op, myColor);
    connection.typed(op);
    keepUnsent();
    return filled.map(([x, y]) => [x, y]);
  }

  // Whether a check would look at anything: a letter typed in what it covers.
  /** @param {Scope['scope']} scope */
  function checkable(scope) {
    const typed = (/** @type {Cells[number][number]} */ c) => !!c?.v && !c.o;
    if (scope === 'puzzle') return cells.some((row) => row.some(typed));
    const over = (scope === 'word' && curWord()?.cells) || [[cursor.at.x, cursor.at.y]];
    return over.some(([x, y]) => typed(cells[y][x]));
  }

  // ---------- pointing at things ----------

  // The player's clue, as a message names it. On a word of a quotation, or along
  // the acrostic, it's their square's.
  function clueHere() {
    if (!P || !cursor) return '';
    const { x, y, dir } = cursor.at, w = [dir, ...reading.clued].filter((d) => reading.clued.includes(d)).map((d) => wordOf(x, y, d)).find(Boolean);
    return w ? reading.ref(w) : '';
  }

  /** @param {Place} at */
  const wordNamed = ({ x, y, dir }) => dir && wordOf(x, y, dir);

  // The notice that's up, if it's about that player and names that word.
  /** @param {Word} w @param {string | null} color */
  function noticeOf(w, color) {
    const { up } = notices;
    return up?.color === color && up.parts?.some((part) => typeof part !== 'string' && wordNamed(part.at) === w) ? $('notice') : null;
  }

  // Shows the others the player's word, and the player that it went: in the top
  // bar, where nothing else of it shows, as under the results on a phone.
  const pings = fullPings();
  function ping() {
    const w = curWord();
    if (w && canPing() && takePing(pings, performance.now()) && sendAction({ t: 'point', ...cursor.at })) {
      if (!light(w, myColor)) {
        const { at } = cursor;
        notices.ping(`Pinged ${reading.name(w)}`, { color: myColor, at, parts: ['Pinged ', { at, says: reading.ref(w) }] });
        light(w, myColor);
      }
      $('announce').textContent = `Pinged ${reading.name(w)}.`; // even if it's the same again
    }
    focusGrid();
  }

  // Out of view, their pin on the edge points to the square. An acrostic's clue
  // isn't at one place on the board.
  /** @param {Word} w @param {Square} at @param {string | null} color */
  function pin(w, [x, y], color) {
    if (!reading.spread.includes(w.dir)) view.point({ x, y }, color ?? '');
  }

  // To something named, or pinged. A clue is entered as when it's pressed.
  /** @param {Place} at */
  function goTo(at) {
    if (!litBoard()) return;
    sheets.close();
    // Under the board the results stand over the clue, and they've come for it.
    if (!beside.matches && results.open) results.close();
    const w = wordNamed(at);
    if (w && reading.clued.includes(w.dir)) cursor.toWord(w.i);
    else cursor.place(at.x, at.y, at.dir ?? reading.onBoard ?? cursor.at.dir);
    focusGrid();
  }

  // ---------- networking ----------

  // How the page is doing with its game, which is all that what follows goes by:
  // what the bar says, what's dimmed, what's refused, and what the clock counts.
  // slow, lost: cut off from a room it has been in. unsaved: the device won't
  // take the game. gone: there's no room, and its board is only to be looked at.
  /** @returns {'live' | 'joining' | 'slow' | 'lost' | 'unsaved' | 'gone'} */
  function standing() {
    if (game.where === 'gone') return 'gone';
    if (connection.trouble) return snap ? connection.trouble : 'joining';
    return game.unsaved ? 'unsaved' : 'live';
  }
  const isCutOff = () => ['slow', 'lost', 'gone'].includes(standing());

  // What the bar says of it. Cut off, the player can go on typing: what can't wait
  // is dimmed, and partners are where they were last seen. On most phones there's
  // room for two lines of a dozen letters.
  function standingSays() {
    const is = standing();
    if (is === 'live') return '';
    if (is === 'joining') return 'Connecting…';
    if (is === 'unsaved') return 'Can’t save this game.';
    if (is === 'gone') return GONE;
    if (canEdit() && edits.pending.length && cells.every((row) => row.every((c) => !c || c.v))) return 'Full, but offline.';
    if (is === 'slow') return 'Reconnecting…';
    return canEdit() ? 'Offline. Keep typing.' : 'Offline.';
  }

  function drawStanding() {
    const off = isCutOff();
    notices.offline(standingSays());
    body.toggleAttribute('data-cut-off', off);
    for (const el of body.querySelectorAll('.live-only')) setOff(el, off);
    setOff($('timer'), off && !snap?.solved); // then it opens the results
    setHidden($('delete-room'), game.where === 'device');
    setHidden($('delete-game'), game.where !== 'device');
  }

  // The room is gone, but not what this browser has of it. Its player may have
  // typed a good deal since, with nobody to tell them.
  function expire() {
    if (snap?.paused) onMessage({ ...snap, paused: false }); // nobody can resume it
    connection.stop();
    clock.stop();
    call.out({ lost: true });
    keeper.stop();
    game.lose();
    drawStanding();
    for (const id of ['invite-btn', 'menu-invite']) setOff($(id), true);
    render();
  }

  // The room won't have this page back, for now or for good.
  /** @param {number} code */
  function onClosed(code) {
    trouble.over();
    clock.stop();
    if (code === 4004) return snap?.started ? expire() : showLost(NONE);
    if (code === 4010) {
      // Deleted, by a player (who said so just before) or by the site, and its
      // voice with it for whoever was here.
      call.drop({ left: true });
      sheets.close();
      return showLost(deletedBy === true ? `You deleted this ${game.where === 'device' ? 'puzzle' : 'room'}.` : deletedBy ? `${deletedBy} deleted this room.` : 'This room was deleted.');
    }
    // This player opened the room in another tab, which took over. Don't
    // reconnect on our own, or the two tabs would take turns kicking each other.
    // Voice goes with it: the other tab has them now.
    call.drop();
    sheets.close();
    $('replaced-modal').hidden = false;
    sheets.dim();
    $('use-here').onclick = async () => {
      if (await game.left()) return location.reload();
      $('replaced-modal').hidden = true;
      sheets.dim();
      connection.open();
    };
  }

  // For things the player asked for: if it can't go out now, say so rather than
  // let it vanish.
  /** @param {ClientMessage} msg */
  function sendAction(msg) {
    if (connection.ask(msg)) return true;
    const is = standing();
    notify(is === 'gone' ? GONE : is === 'lost' ? TRY_LATER : `${snap ? 'Reconnecting' : 'Connecting'}… try that again in a moment.`);
    return false;
  }

  // A square pressed while there's nothing else to do (core/room.mjs, poke). It
  // shows here at once, and the others hear of it. At most one each 250 ms, a
  // little over what the room takes, so what shows here shows there too.
  let pokedAt = -Infinity;
  /** @param {Poked} at */
  function poke(at) {
    const t = performance.now();
    if (t - pokedAt < 250) return;
    pokedAt = t;
    send({ t: 'poke', ...at });
    ripple(at, myColor);
  }

  // A press, theirs or someone else's. One that comes as the wait ends finds
  // nothing to run over.
  /** @param {Poked} at @param {string | null} color */
  function ripple(at, color) {
    if (!snap?.started) { if ('peer' in at) lobby.hop(at.peer, at.i, color); }
    else if (snap.paused && 'x' in at) pause.ripple(at.x, at.y, color);
  }

  /** @param {ServerMessage} msg */
  function onMessage(msg) {
    switch (msg.t) {
      case 'welcome':
        myColor = msg.color;
        plate.wear(myColor);
        // Where they are is in their color (base.css).
        paint(body, myColor, 'me');
        body.toggleAttribute('data-me', !!myColor);
        fx.theme();
        voice.setAvailable(msg.voice === true);
        break;
      case 'state': {
        const prevCells = snap?.started && !snap.solved ? cells : null;
        const first = !snap, wasSolved = !snap || !!snap.solved;
        const starting = !!snap && !snap.started && msg.started && !calm.matches;
        const wasPaused = !!snap?.paused, opening = !snap?.started;
        const pauser = snap?.paused ? snap.pausedBy : msg.pausedBy;
        roster.note(snap?.players, msg.players);
        if (msg.paused && !wasPaused && notices.up?.playing) notices.hide();
        snap = msg;
        delete body.dataset.company; // in with them now
        edits.ack(msg);
        cells = edits.over(msg.cells, myColor);
        clock.set(msg.clock);
        keepUnsent();
        if (msg.paused || msg.solved) cursor.drop();
        if (cursor.setOut()) connection.moved();
        if (checked && canEdit()) $('announce').textContent = checkSays(checked, now, reading);
        checked = null;
        // The letters set out first, for where the board lies under the lobby;
        // the page changes behind them a frame or two later, however long it takes.
        // A page in the background has no frames, and just changes.
        if (starting && !document.hidden) {
          endDeal = deal(lobby.lift(), $('board'), board.kinds, row, fx, dealt);
          body.toggleAttribute('data-dealing', !!endDeal);
          requestAnimationFrame(() => requestAnimationFrame(() => {
            render();
            if (!snap) return;
            call.heard(snap);
            keeper.remember(snap);
          }));
          break;
        }
        // The board's moment goes to whoever draws it first, so it's under way
        // while the page catches up with it.
        const turning = !!msg.paused !== wasPaused, solving = !wasSolved && !calm.matches && keeper.shown !== msg.solved?.at;
        if (turning && !opening) turnBoard(msg.paused, pauser, false);
        if (msg.solved && solving) {
          keeper.starting(msg.solved.at);
          endDeal?.();
          clearGlows();
          clearShoves();
          results.wave(msg.solved);
        }
        // In the middle of play it's drawn with the frame, however many come in
        // before it; anything that changes what's on screen is drawn at once.
        if (prevCells && !msg.solved && msg.paused === wasPaused) {
          arrivals ??= prevCells;
          queueRender();
          call.heard(msg);
          keeper.remember(msg);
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
        if (first && msg.solved && keeper.shown === msg.solved.at) results.show(msg.solved, { again: true });
        boardDrawn((/** @type {HTMLElement} */ picture) => lobby.gather(picture, board.kinds));
        if (turning && opening) turnBoard(msg.paused, pauser, true);
        call.heard(msg); // redraws the voice parts
        if (!msg.solved) clues.ink(board.ink(prevCells));
        if (msg.solved && keeper.shown !== msg.solved.at) results.show(msg.solved);
        keeper.remember(msg);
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
        chat.history(msg.messages);
        break;
      case 'chat':
        chat.add(msg.message);
        break;
      case 'chatRejected':
        chat.handBack(msg.text);
        break;
      case 'event':
        tell(msg, { now, reading, notify, ping: notices.ping });
        if (msg.kind === 'point' && !msg.you && canPing()) {
          const w = wordOf(msg.x, msg.y, msg.dir);
          if (w) {
            light(w, msg.color);
            pin(w, [msg.x, msg.y], msg.color);
          }
        }
        if (msg.kind === 'notQuite') board.nearMiss(msg.last, msg.color);
        // The one who asked for a check has its marks to look at, or to hear of
        // once they're here: the room says so first, and the next snapshot has them.
        if (msg.kind === 'check' && msg.you) checked = msg;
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

  // ---------- motion ----------

  // Whether the board may light up: never while its letters are hidden.
  const litBoard = () => !!snap?.started && !snap.paused;

  // Ends the board's arrival after Start, if it's still on its way. Till then the
  // clues are hidden (player.css, data-dealing) and the cursor can't be moved or
  // typed with, so nobody reads ahead of a board they can't use yet.
  /** @type {(() => void) | null} */
  let endDeal = null;

  // The board is in: the clues, the player's square and the keys, all at once.
  function dealt() {
    endDeal = null;
    body.removeAttribute('data-dealing');
    board.land();
    queueRender();
  }

  // Pausing turns the board face down and resuming turns it up, from the square
  // of whoever paused, and in their color till it's up. The room says who only
  // when it's someone else.
  /** @param {boolean} down @param {string | null} by @param {boolean} still */
  function turnBoard(down, by, still) {
    const at = (by && snap?.players.find((p) => p.name === by && !p.you)?.cursor) || cursor.at;
    if (down) {
      paint(body, snap?.pausedColor ?? myColor, 'pauser');
      fx.theme();
    }
    endDeal?.();
    clearGlows();
    clearShoves();
    const wave = down ? pause.down(board.kinds.map((line) => line.map((kind) => kind === 'void')), at, still) : pause.up(at);
    row?.turn(down, wave);
  }

  // ---------- rendering ----------

  // What came over the socket is drawn once a frame. A page in the background
  // has no frames, so there a timer does it.
  let renderFrame = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let renderTimer;
  /** @type {Cells | null} */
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
      chat.place();
      chat.redraw();
      notices.redraw();
    }
    // The solve says it all: a notice still up goes.
    if (snap?.solved && !body.hasAttribute('data-solved')) notices.hide();
    body.toggleAttribute('data-solved', !!snap?.solved);
    setHidden($('lobby'), phase !== 'lobby' && body.dataset.company === undefined);
    if (phase === 'lobby') roster.seats();
    renderTitle(phase);
    board.draw();
    // Everything that only writes comes before what measures the page.
    partners.flags();
    roster.draw();
    clues.draw({ toward: cursor.step, readable: litBoard() && !endDeal, typing: cursor.typing });
    if (prev && !snap?.solved && litBoard()) clues.ink(board.ink(prev));
    partners.here();
    board.drawRebus();
    view.follow();
    view.drawPins();
    clues.follow();
    fx.changed();
    // In the clue's place: who paused it, when it's someone else, and Resume.
    const pauser = snap?.pausedBy ?? '';
    setHidden($('paused'), phase !== 'paused');
    setHidden($('paused-badge'), !pauser);
    if (pauser) {
      setText($('paused-badge'), initials(pauser));
      paint($('paused-badge'), snap?.pausedColor);
    }
    setText($('paused-title'), pauser ? `Paused by ${pauser}` : 'Paused');
    $('paused-title').classList.toggle('sr-only', !pauser); // the board says it
    const does = snap?.solved ? 'Show results' : snap?.paused ? 'Resume' : 'Pause';
    if ($('timer').title !== does) $('timer').title = does;
    setText($('mode-key'), reading.key?.[cursor.at.dir] ?? (cursor.rebus !== null ? 'Enter' : 'Rebus'));
    chat.draw();
    if (connection.trouble) drawStanding(); // the grid may be full, or the solve over
    tickClock();
  }

  // The tab says where the room is at, so it can be watched from another tab:
  // a head count while friends gather, then whether the solve is paused or done.
  /** @param {string} phase */
  function renderTitle(phase) {
    const n = snap?.players?.length ?? 0;
    const status = phase === 'lobby' ? `${n} in lobby`
      : snap?.solved ? 'Solved'
      : phase === 'paused' ? 'Paused'
      : '';
    const title = [status, P.title].filter(Boolean).join(' | ');
    if (document.title !== title) document.title = title;
  }

  // Whenever voice changes, and with every snapshot: who's in it shows in the
  // lists of who's here.
  function drawVoice() {
    const changed = voiceControls.draw();
    if (snap) roster.draw();
    if (snap && !snap.started) roster.seats();
    if (changed || voice.on) roster?.speaking();
  }

  function tickClock() {
    const text = fmtTime(Math.floor(clock.read(isCutOff()) / 1000));
    if ($('clock').textContent !== text) showTime($('clock'), text);
  }

  // ---------- dialogs ----------

  // Where the player's name is on the page, for its letters to come from and go
  // to (nameplate.mjs): its squares in the lobby; after that the badge that was
  // pressed, or else the one in the top bar.
  /** @returns {Home} */
  function nameHome(id = 'players') {
    if (snap && !snap.started) return { squares: lobby.spots };
    return { badge: [id, 'players'].map((b) => /** @type {HTMLElement | null} */ ($(b).querySelector('[data-rename]'))).find((el) => el?.offsetParent) };
  }

  // Sends the letters there. In the lobby they take the place of its own.
  /** @param {string} [id] */
  async function nameLands(id) {
    await plate.land(nameHome(id));
    if (!plate.asking) lobby.hold(false);
  }

  // The new name goes out now, or with the next reconnect if the connection is
  // down. id: what their badge is in. byKey: pressed from the keyboard, which
  // then stays on it.
  /** @param {string} id @param {boolean} byKey */
  async function changeName(id, byKey) {
    if (plate.asking) return;
    sheets.close();
    const asked = plate.ask({ name: myName, color: myColor, from: nameHome(id) });
    lobby.hold(true);
    const name = await asked;
    if (name && name !== myName) {
      myName = name;
      store.set('name', name);
      send({ t: 'name', name });
      call.rename(name);
      // Here at once, for the letters to go to.
      const me = snap?.players.find((p) => p.you);
      if (me) me.name = name;
      render();
    }
    if (snap?.started) focusGrid();
    await nameLands(id);
    if (byKey && !snap?.started && !sheets.busy) /** @type {HTMLElement | null} */ ($('stage').querySelector('[data-rename]'))?.focus();
  }

  // again: it may work another time, so that's what's offered first.
  /** @param {string} text */
  function showError(text, { again = false } = {}) {
    // Nothing of the game behind it: there's no game to go back to.
    failed = true;
    plate.shut();
    body.dataset.phase = 'error';
    boardDrawn();
    $('error-text').textContent = text;
    $('error-again').hidden = !again;
    $('error-open').classList.toggle('primary', !again);
    $('error-modal').hidden = false;
    sheets.dim();
    call.out({ lost: true });
  }

  // No room to be in: it's gone, or never was.
  /** @param {string} text */
  function showLost(text) {
    failed = true;
    plate.shut();
    body.dataset.phase = 'error';
    boardDrawn();
    menus?.close();
    $('lost-text').textContent = text;
    if (!$('lost').hidden) return;
    $('lost').hidden = false;
    lose($('lost'), signal);
    call.out({ lost: true });
  }
}

begin(show);

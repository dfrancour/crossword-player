// Crossword player. The server owns the answers; this page renders the shared
// state, applies the player's own typing optimistically, and sends intents.

import { applyTheme, fmtTime, paint, sizeOf, store } from './common.mjs';
import { createRow } from './acrostic-row.mjs';
import { boardDrawn } from './arrive.mjs';
import { createBoard } from './board.mjs';
import { isLocked } from '../core/grid.mjs';
import { createChat } from './chat.mjs';
import { bring, createClues } from './clues.mjs';
import { createConnection } from './connection.mjs';
import { applyOp, createEdits } from './edits.mjs';
import { createFx } from './fx.mjs';
import { clearGlows } from './glow.mjs';
import { createKeeper } from './keeper.mjs';
import { createKeys } from './keys.mjs';
import { readingOf } from './kinds.mjs';
import { createLobby, deal } from './lobby.mjs';
import { lose } from './lost.mjs';
import { createMenus } from './menus.mjs';
import { createNameplate } from './nameplate.mjs';
import * as nav from './nav.mjs';
import { createNotices } from './notices.mjs';
import { setHidden, setText, showTime } from './page.mjs';
import { createPartners } from './partners.mjs';
import { createPause } from './pause.mjs';
import { createResults } from './results.mjs';
import { createRoster } from './roster.mjs';
import { createSheets } from './sheets.mjs';
import * as call from './call.mjs';
import { voice } from './call.mjs';
import { createView } from './view.mjs';
import { createVoiceControls } from './voice-controls.mjs';
import { begin, finder, go } from './visit.mjs';

/**
 * @import { Dir, PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { ClientMessage, Cursor, Letter, Poked, Scope, ServerMessage, Snapshot } from '../core/protocol.mjs'
 * @import { Board, Cells as OpenCells, Edit, Trail, Typed } from './nav.mjs'
 * @import { Home } from './nameplate.mjs'
 * @import { Reading } from './kinds.mjs'
 * @import { Cells, Now } from './page.mjs'
 */

// The room's page, while it's up (visit.mjs).
/** @param {AbortSignal} signal */
export function show(signal) {
  const { body } = document;     // this page's: another takes its place (visit.mjs)
  const $ = finder(signal);

  const roomId = location.pathname.split('/').pop() ?? '';
  const inviteUrl = `${location.origin}/r/${roomId}`;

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
  const edits = createEdits();  // the player's own, waiting for their ack (edits.mjs)
  /** @type {string} */
  let myName = store.get('name', '');
  /** @type {string | null} */
  let myColor = null;
  /** @type {Cursor} */
  let cur = { x: 0, y: 0, dir: 'across' };
  /** @type {string | null} */
  let rebus = null;             // buffer while entering a multi-letter square
  let clock = { ms: 0, at: performance.now(), running: false };
  /** @type {string | true | null} */
  let deletedBy = null;         // who deleted the room (true: this player), told just before the socket closes
  let failed = false;           // an error dialog is up, with no room behind it

  // Made once the puzzle is here (init).
  /** @type {ReturnType<typeof createBoard>} */
  let board;                    // the squares
  /** @type {ReturnType<typeof createRow>} */
  let row;                      // an acrostic's, under the board: null in a crossword
  /** @type {ReturnType<typeof createChat>} */
  let chat;
  /** @type {ReturnType<typeof createClues>} */
  let clues;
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
    get cur() { return cur; },
    get rebus() { return rebus; },
    get name() { return myName; },
    get color() { return myColor; },
    get clock() { return clock; },
    get lit() { return litBoard(); },
    get word() { return curWord(); },
    wordOf: (x, y, dir) => wordOf(x, y, dir),
  };

  const notices = createNotices($, { onChat: () => { if (!plate.asking) chat.open(); }, onGo: go });
  const { notify } = notices;
  const connection = createConnection({
    roomId, edits, signal, name: () => myName, cursor: () => cur,
    onMessage, onClosed, onDown: notices.offline,
  });
  const { send } = connection;
  const lobby = createLobby($('stage'), (/** @type {string} */ peer, /** @type {number} */ i) => poke({ peer, i }));
  const plate = createNameplate();
  const sheets = createSheets({ $, body, signal, naming: () => plate.asking });
  const fx = createFx($('board'), signal); // what draws the board's big moments
  const pause = createPause({
    board: $('board'), scroller: $('board-scroll'), fx,
    onResume: () => { sendAction({ t: 'resume' }); focusGrid(); },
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
    notice: (/** @type {string} */ text, /** @type {string | undefined} */ about) => notify(text, { color: about ? colorOf(about) : null }),
  }, signal);

  // ---------- boot ----------

  const GONE = 'This room doesn’t exist or has expired.';

  applyTheme(store.get('theme', 'system'));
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
    row = createRow({ $, puzzle: P, now, onPress([x, y]) { focusGrid(); pressSquare(x, y, 'acrostic'); } });
    board = createBoard({ $, body, puzzle: P, wordAt: B.wordAt, row, now, calm, signal });
    clues = createClues({
      $, puzzle: P, now, beside, calm, onTurn: toggleDir,
      onPick(word, inSheet, at) {
        // Never a turn, though the player may be there already: typing the clue
        // before it to its end goes on to this one's first square.
        if (at) moveTo(nav.place(B, ...at, P.words[word].dir));
        else selectWord(word);
        focusGrid();
        if (inSheet) sheets.close();
      },
      onSquare([x, y], dir) {
        if (x !== cur.x || y !== cur.y || dir !== cur.dir) moveTo(nav.place(B, x, y, dir));
        focusGrid();
      },
      // The arrows hand the keys back to the grid, so Space after one switches
      // direction rather than pressing it again.
      onNext(delta) { nextWord(delta); focusGrid(); },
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
      onNamed: board.glowWord,
      onPick(word) {
        sheets.close();
        // Under the board the results stand over the clue, and they've come for it.
        if (!beside.matches && results.open) results.close();
        selectWord(word);
        focusGrid();
      },
      onPlaced(open) {
        results.place();
        // Opening under the lists, it takes their lower part.
        if (open) clues.bringCurrent();
      },
    });
    menus = createMenus({
      $, body, signal, roomId, sheets,
      pointless: (scope) => canEdit() && !checkable(scope),
      onPointless: () => notify('There’s nothing to check.'),
      onTheme: () => fx.theme(),
      acts: {
        check: (scope) => sendAction({ t: 'check', scope, ...cur }),
        reveal: (scope) => sendAction({ t: 'reveal', scope, ...cur }),
        rebus: toggleRebus,
        invite,
        delete: () => sendAction({ t: 'delete' }),
      },
    });
    keys = createKeys({
      $, signal, turns: !!reading.key,
      playing: () => !!snap?.started, busy: () => sheets.busy, inRebus: () => rebus !== null,
      on: { letter: typeLetter, back: backspace, clear: clearCurrent, arrow, next: nextWord, turn: toggleDir, rebus: toggleRebus },
      onKey: () => results.unlight(),
    });
    wireUi();
    const first = P.words.find((w) => w.dir === reading.clued[0]) ?? P.words[0];
    cur = { x: first.cells[0][0], y: first.cells[0][1], dir: first.dir };

    fx.faces(board.faces);
    renderTitle('connecting');
    $('title').textContent = P.title;
    // A daily puzzle's date, as a day (so in UTC, where its midday is the same
    // day everywhere). It comes first, so a narrow top bar cuts the rest instead.
    const day = P.daily && new Date(`${P.daily}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    $('byline').textContent = [day, P.author, sizeOf(P)].filter(Boolean).join(' · ');
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (body.querySelectorAll('.note'))) {
      el.hidden = !P.notes;
      /** @type {HTMLElement} */ (el.querySelector('p')).textContent = P.notes ?? '';
    }
    keeper = createKeeper(roomId, P, signal);

    if (!myName) {
      $('lobby').classList.add('joined');
      lobby.hold(true);
      myName = await plate.ask() ?? '';
      store.set('name', myName);
    }
    connection.open();
    render();
    const ticking = setInterval(tickClock, 250);
    signal.addEventListener('abort', () => clearInterval(ticking));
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
      view.tap(() => clickCell(Number(el.dataset.x), Number(el.dataset.y)));
    });
    // Once solved, the clock holds the final time and opens the results again.
    $('timer').addEventListener('click', () => {
      if (snap?.solved) results.show(snap.solved, { again: true });
      else sendAction({ t: snap?.paused ? 'resume' : 'pause' });
    });

    // lobby
    $('lobby-copy').addEventListener('click', invite);

    // The player's own badge, in the top bar, the lobby or the chat, changes their name.
    for (const id of ['players', 'stage', 'who']) {
      $(id).addEventListener('click', (e) => { if (pressed(e, '[data-rename]')) changeName(id, !e.detail); });
    }

    // sheets
    $('clues-btn').addEventListener('click', () => sheets.open('clue-sheet', clues.centerInSheet));
    $('invite-btn').addEventListener('click', invite);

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
    if (!$('error-modal').hidden || !$('replaced-modal').hidden) return;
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
  const curWord = () => wordOf(cur.x, cur.y, cur.dir);
  // The squares for nav.mjs, which only reaches open ones.
  const open = () => /** @type {OpenCells} */ (cells);
  const canEdit = () => !!snap?.started && !snap.solved && !snap.paused && !endDeal;

  // An acrostic is set out on as if its first clue with a gap had been chosen, by
  // someone who comes late too. Till then there's no trail.
  function setOut() {
    if (B.straight || trail || !snap?.started || snap.paused) return;
    cur = nav.begin(B, open()) ?? cur;
    trail = nav.setOut(B, open(), cur, true);
    connection.moved();
  }

  // The player's own Check marked something in the word they're in: they're at its
  // first gap, as if they'd just chosen it.
  /** @param {Scope} at */
  function checked(at) {
    const word = curWord();
    if (B.straight || !word) return;
    if ((covered(at) ?? word.cells).some(([x, y]) => cells[y][x]?.chk === 'wrong' && wordOf(x, y, cur.dir) === word)) selectWord(word.i);
  }

  // Moves the cursor (entering a rebus being typed, if it leaves the square).
  // Null stays put, and so does everything till the board is in.
  /** @param {Cursor | null} next */
  function moveTo(next) {
    if (!next || endDeal) return;
    if (rebus !== null && (next.x !== cur.x || next.y !== cur.y)) commitRebus(false);
    cur = next;
    jumpedFrom = null;
    trail = B.straight ? null : nav.setOut(B, open(), cur);
    view.moved();
    connection.moved();
    render();
  }

  /** @param {number} x @param {number} y */
  function clickCell(x, y) {
    // The acrostic is gone along in its own row, not on the board.
    pressSquare(x, y, cur.dir === 'acrostic' ? reading.turn.acrostic : cur.dir);
  }
  // A square pressed, wherever it's shown. The one the player is on turns.
  /** @param {number} x @param {number} y @param {Dir} dir */
  function pressSquare(x, y, dir) {
    if (x === cur.x && y === cur.y && dir === cur.dir) toggleDir();
    else moveTo(nav.place(B, x, y, dir));
  }

  function toggleDir() { moveTo(nav.toggleDir(B, cur)); }
  /** @param {number} i */
  function selectWord(i) { enter(nav.enterWord(B, open(), i)); }
  // Into a word, wherever in it that is: it may be typed from its start.
  /** @param {Cursor | null} next */
  function enter(next) {
    moveTo(next);
    if (next && cur === next && !B.straight) trail = nav.setOut(B, open(), cur, true);
  }
  // Which way the last move went through the clues, so the clue card can
  // slide in from that side: 1 for next, -1 for previous.
  let clueStep = 0;
  /** @param {number} delta */
  function nextWord(delta) { clueStep = delta; enter(nav.nextWord(B, open(), cur, delta)); clueStep = 0; }
  /** @param {number} dx @param {number} dy */
  function arrow(dx, dy) { moveTo(nav.arrow(B, cur, dx, dy)); }

  // What a key did (from nav.mjs): its edits, then its move, drawn once for both.
  // ways: which way each was typed, where a key can put in several.
  /** @param {Typed & { ways?: Dir[], trail?: Trail }} typed */
  function apply({ edits: typed, cur: next, ways, trail: after }) {
    const { dir } = cur, way = (/** @type {number} */ k) => ways?.[k] ?? dir;
    const each = [...new Set(typed.map((_, k) => way(k)))].map((to) => ({ to, list: typed.filter((_, k) => way(k) === to) }));
    const filled = each.map(({ to, list }) => ({ to, squares: setEntries(list, to) }));
    typing = true;
    if (next) moveTo(next);
    else if (typed.length) {
      // What's been emptied is typed in again as if it were typed over.
      if (!B.straight) trail = { ...nav.setOut(B, open(), cur), over: true };
      render();
    }
    typing = false;
    if (after) trail = after;
    for (const { to, list } of each) clues.ink(list.filter(([, , v]) => v).map(([x, y]) => ({ x, y, by: myColor })), to);
    for (const { to, squares } of filled) clues.show(board.wash(squares, to));
  }

  let typing = false;           // what's being drawn is for a key that typed
  // Where typing last jumped from into another of a crossword's words, until the
  // cursor moves.
  /** @type {Cursor | null} */
  let jumpedFrom = null;
  // And in an acrostic, what typing knows of what came before (nav.mjs).
  /** @type {Trail | null} */
  let trail = null;
  // Their own Check, till the squares it marked are here.
  /** @type {Scope | null} */
  let asked = null;

  /** @param {string} ch */
  function typeLetter(ch) {
    if (!canEdit()) return;
    if (rebus !== null) {
      if (rebus.length < 8) rebus += ch;
      return render();
    }
    if (B.straight) {
      const was = cur;
      apply(nav.enter(B, open(), cur, ch));
      // Typing that went on to another word: backspace from its start comes back.
      if (cur !== was && curWord() !== wordOf(was.x, was.y, was.dir)) jumpedFrom = was;
    } else {
      const typed = nav.typeAlong(B, open(), cur, ch, trail);
      apply(typed);
      if (typed.stepped) {
        const [x, y] = typed.stepped;
        board.step(typed.stepped);
        clues.ink([{ x, y, by: myColor }], cur.dir);
      }
    }
  }

  function backspace() {
    if (!canEdit()) return;
    if (rebus !== null) {
      rebus = rebus.slice(0, -1);
      return render();
    }
    apply(B.straight ? nav.backspace(B, open(), cur, jumpedFrom) : nav.takeBack(B, open(), cur, trail, myColor));
  }

  function clearCurrent() {
    if (canEdit()) apply(nav.clearSquare(open(), cur));
  }

  function toggleRebus() {
    // An acrostic's squares have a letter each.
    if (!canEdit() || !reading.rebus) return;
    if (rebus === null) {
      const c = cells[cur.y][cur.x];
      if (!c || isLocked(c)) return;
      rebus = c.v || '';
      render();
    } else {
      commitRebus(true);
    }
  }

  /** @param {boolean} move */
  function commitRebus(move) {
    const value = rebus ?? '';
    rebus = null;
    apply(nav.enter(B, open(), cur, value, move));
    render();
  }

  // Returns the squares that were empty. Whoever calls it draws.
  /** @param {Edit[]} list @param {Dir} dir @returns {Square[]} */
  function setEntries(list, dir) {
    const filled = list.filter(([x, y, v]) => v && !cells[y][x]?.v);
    for (const op of edits.add(list, dir)) {
      applyOp(cells, op, myColor);
      connection.typed(op);
    }
    return filled.map(([x, y]) => [x, y]);
  }

  // The squares a check covers, or null for them all.
  /** @param {Scope} at @returns {Square[] | null} */
  function covered(at) {
    if (at.scope === 'puzzle') return null;
    return (at.scope === 'word' && wordOf(at.x, at.y, at.dir)?.cells) || [[at.x, at.y]];
  }

  // Whether a check would look at anything: a letter typed in what it covers.
  /** @param {Scope['scope']} scope */
  function checkable(scope) {
    const typed = (/** @type {Cells[number][number]} */ c) => !!c?.v && !c.o;
    return covered({ scope, ...cur })?.some(([x, y]) => typed(cells[y][x])) ?? cells.some((row) => row.some(typed));
  }

  // ---------- networking ----------

  // The room won't have this page back, for now or for good.
  /** @param {number} code */
  function onClosed(code) {
    if (code === 4004) return showLost(GONE);
    if (code === 4010) {
      // Deleted, by a player (who said so just before) or by the site, and its
      // voice with it for whoever was here.
      call.drop({ left: true });
      sheets.close();
      return showLost(deletedBy === true ? 'You deleted this room.' : deletedBy ? `${deletedBy} deleted this room.` : 'This room was deleted.');
    }
    // This player opened the room in another tab, which took over. Don't
    // reconnect on our own, or the two tabs would take turns kicking each other.
    // Voice goes with it: the other tab has them now.
    call.drop();
    sheets.close();
    $('replaced-modal').hidden = false;
    sheets.dim();
    $('use-here').onclick = () => {
      $('replaced-modal').hidden = true;
      sheets.dim();
      connection.open();
    };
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
        edits.ack(msg.ack);
        cells = edits.over(msg.cells, myColor);
        clock = { ms: msg.clock.elapsedMs, at: performance.now(), running: msg.clock.running };
        if (msg.paused || msg.solved) rebus = null;
        setOut();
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
          results.wave(msg.solved);
        }
        // In the middle of play it's drawn with the frame, however many come in
        // before it; anything that changes what's on screen is drawn at once.
        if (prevCells && !msg.solved && msg.paused === wasPaused) {
          arrivals ??= prevCells;
          queueRender();
          if (asked) checked(asked);
          asked = null;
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
        boardDrawn();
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
        if (msg.kind === 'check' && msg.you) asked = msg;
        if (msg.kind === 'notQuite') {
          notify('The grid is full, but something isn’t right yet.', { color: msg.color, ms: 5000 });
          board.nearMiss(msg.last, msg.color);
        }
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
  /** @param {string} name */
  function colorOf(name) {
    const named = (snap?.players ?? []).filter((p) => p.name === name);
    return named.length === 1 ? named[0].color : null;
  }

  // What a check or reveal covered, as the others hear it: "a square", "24D",
  // "clue D", "the puzzle".
  /** @param {Scope} at */
  function scopeName(at) {
    if (at.scope === 'puzzle') return 'the puzzle';
    const w = at.scope === 'word' ? wordOf(at.x, at.y, at.dir) : undefined;
    return w ? reading.name(w) : 'a square';
  }

  // ---------- motion ----------

  // Whether the board may light up: never while its letters are hidden.
  const litBoard = () => !!snap?.started && !snap.paused;

  // Ends the board's arrival after Start, if it's still on its way. Till then the
  // clues are hidden (style.css, data-dealing) and the cursor can't be moved or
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
  // of whoever paused. The room says who only when it's someone else.
  /** @param {boolean} down @param {string | null} by @param {boolean} still */
  function turnBoard(down, by, still) {
    const at = (by && snap?.players.find((p) => p.name === by && !p.you)?.cursor) || cur;
    endDeal?.();
    clearGlows();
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
    }
    // The solve says it all: a notice still up goes.
    if (snap?.solved && !body.hasAttribute('data-solved')) notices.hide();
    body.toggleAttribute('data-solved', !!snap?.solved);
    // Once solved, the player's own word and clue take their color.
    paint(body, snap?.solved ? myColor : null, 'me');
    setHidden($('lobby'), phase !== 'lobby');
    if (phase === 'lobby') roster.seats();
    renderTitle(phase);
    board.draw();
    // Everything that only writes comes before what measures the page.
    partners.flags();
    roster.draw();
    const scrollTo = clues.draw({ toward: clueStep, readable: litBoard() && !endDeal, typing });
    if (prev && !snap?.solved && litBoard()) clues.ink(board.ink(prev));
    partners.here();
    board.drawRebus();
    view.follow();
    view.drawPins();
    scrollTo.forEach(bring);
    fx.changed();
    // In the clue's place, and who paused it when it's someone else.
    setHidden($('paused-title'), phase !== 'paused');
    setText($('paused-title'), snap?.pausedBy ? `Paused by ${snap.pausedBy}` : 'Paused');
    const does = snap?.solved ? 'Show results' : snap?.paused ? 'Resume' : 'Pause';
    if ($('timer').title !== does) $('timer').title = does;
    setText($('mode-key'), reading.key?.[cur.dir] ?? (rebus !== null ? 'Enter' : 'Rebus'));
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
    const ms = clock.ms + (clock.running ? performance.now() - clock.at : 0);
    const text = fmtTime(Math.floor(ms / 1000));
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

  async function invite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      notify('Link copied');
    } catch {
      prompt('Copy this link:', inviteUrl);
    }
  }

  /** @param {string} text */
  function showError(text) {
    // Nothing of the game behind it: there's no game to go back to.
    failed = true;
    plate.shut();
    body.dataset.phase = 'error';
    boardDrawn();
    $('error-text').textContent = text;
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

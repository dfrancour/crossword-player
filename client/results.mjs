// The results of a solve, one thing at a time. The letters lift off the board in
// a wave from the last square; it fills in again square by square, as it was
// solved and in its solver's color, the wrong letters coming and going in red,
// while the clock runs up to the time and each player's bar grows. The score
// counts up, the last square throws some of the letters, and once they've landed
// any badges are stamped onto their players' rows one by one, each lighting its
// squares on the board. Played once by itself, and again, wave and all, by
// Replay; the clock opens the results again, finished, and so does coming back
// to the room. They stand where the clues were, and where there's height for
// both the clues come back under them at the end; on a phone they're where the
// clue and the keys were. The board doesn't move for them.

import { fmtTime, fullSize, initials, noteRecords, paint, recentScores } from './common.mjs';
import { showTime } from './page.mjs';
import { readingOf } from './kinds.mjs';
import { createQuotation } from './quotation.mjs';
import { replayTurns } from './replay.mjs';
import { ACROSTIC_KINDS, acrosticBadgeSays } from '../core/acrostic-badges.mjs';
import { KINDS, badgeSays } from '../core/badges.mjs';

/**
 * @import { Badge } from '../core/badges.mjs'
 * @import { PublicPuzzle, Square } from '../core/format.mjs'
 * @import { SnapshotCell, Solved, SolvedPlayer } from '../core/protocol.mjs'
 * @import { Row as AcrosticRow } from './acrostic-row.mjs'
 * @import { createFx } from './fx.mjs'
 * @import { Find, Now } from './page.mjs'
 * A square to replay: when it was solved, and by whom, as a place in
 * solved.players (null: nobody).
 * @typedef {{ el: HTMLElement, x: number, y: number, c: SnapshotCell, t: number, who: number | null }} Solve
 * @typedef {ReturnType<typeof playerRow>} Row
 * @typedef {Row & { badge: Badge, stamp: HTMLElement }} Award
 */

const RUN = 11;    // recent scores beside this one
const LAND = 1450; // ms: until the last of the thrown letters have landed
const AWARD = 900; // ms: from one badge to the next
const SCORE = 520; // ms: the score counting up
const ORDER = [...KINDS, ...ACROSTIC_KINDS]; // a game has one or the other's

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {string} how.roomId
 * @param {PublicPuzzle} how.puzzle
 * @param {{ el: HTMLElement }[][]} how.squares
 * @param {AcrosticRow | null} how.row  an acrostic's, whose letters go and come with the board's
 * @param {Now} how.now
 * @param {Pick<ReturnType<typeof createFx>, 'play' | 'clear'>} how.fx  what draws the board's big moments (fx.mjs)
 * @param {MediaQueryList} how.beside  whether they stand beside the board
 * @param {MediaQueryList} how.calm
 * @param {(li: HTMLElement) => void} how.bring  brings a clue into view in its list
 * @param {(at: number) => void} how.onShown  solved.at
 * @param {() => void} how.focus  gives the grid the keys
 */
export function createResults({ $, body, roomId, puzzle, squares, row, now, fx, beside, calm, bring, onShown, focus }) {
  const board = $('board'), { w, h } = puzzle, reading = readingOf(puzzle), one = reading.clued.length < 2;
  const quotation = reading.quoted ? createQuotation({ $, puzzle, now }) : null;
  /** @type {ReturnType<typeof build> | null} */
  let result = null;

  /** @param {Solved} s */
  function show(s, { again = false } = {}) {
    onShown(s.at);
    const title = s.revealedSquares ? 'Finished' : 'Solved';
    $('done-title').textContent = title;
    result?.finish();
    // The constructor's note: the room sends it only once the puzzle is solved.
    // An acrostic's begins with its quotation, which has a place of its own.
    const explanation = now.snap?.explanation ?? '', note = quotation ? quotation.show(explanation) : explanation;
    $('done-note').hidden = !note;
    $('done-note-text').textContent = note;
    result = build(s);
    $('results').hidden = false;
    $('results').scrollTop = 0;
    body.toggleAttribute('data-results', true);
    $('announce').textContent = `${title} in ${fmtTime(s.seconds)}`;
    focus();
    /** @type {HTMLButtonElement} */ ($('done-again')).disabled = calm.matches;
    if (again || calm.matches) result.finish();
    else result.play();
    // Once it's all in there, for its height.
    place();
  }

  // Beside the board, the clue lists go under the results if there's height for
  // a fair piece of them; else the two take turns, with a button.
  function place() {
    const results = $('results'), lists = $('clues');
    body.toggleAttribute('data-below', beside.matches && !results.hidden);
    if (!body.hasAttribute('data-below')) return;
    // One list, or two side by side, need less of it than one over the other.
    const least = one || matchMedia('(min-width: 1200px)').matches ? 190 : 300;
    if (results.scrollHeight > results.clientHeight + 1 || lists.clientHeight < least) return body.removeAttribute('data-below');
    for (const li of lists.querySelectorAll('li:is(.active, .cross)')) bring(/** @type {HTMLElement} */ (li));
  }

  function close() {
    result?.finish();
    $('results').hidden = true;
    $('thrown').replaceChildren();
    for (const a of ['data-results', 'data-below', 'data-told', 'data-spot']) body.removeAttribute(a);
    focus();
  }

  // The last letter in: the letters lift off in a wave from it, and once the
  // last have gone the results come, and put them back.
  /** @param {Solved} s */
  function wave(s) {
    // Under the board the clue and the keys go now, not for the clue lists first.
    if (!beside.matches) body.toggleAttribute('data-results', true);
    setTimeout(() => show(s), liftLetters(s));
  }

  // A wave from the last square solved: each square flares in the color of
  // whoever solved it as its letter lifts off. Given letters stay. again: off a
  // board already in its solvers' colors. Returns how long it takes; the squares
  // are empty then, until the board drops the wave.
  /** @param {Solved} s */
  function liftLetters(s, again = false) {
    const [lx, ly] = s.last ?? [(w - 1) / 2, (h - 1) / 2];
    const d = puzzle.blocks.flatMap((line, y) => line.map((_, x) => Math.hypot(x - lx, y - ly))), far = Math.max(...d);
    // The wave takes the same time on any grid: farther squares, closer together.
    const step = Math.min(62, 900 / Math.max(1, far));
    board.classList.remove('turning-up');
    board.classList.add('wave', 'covered');
    fx.play({ k: 'wave', d, step, again, ms: far * step + 640 });
    row?.lift({ x: lx, y: ly, step }, again);
    return far * step + 640;
  }

  /** @param {Solved} s */
  function build(s) {
    // Squares come from the snapshot: once solved, each says who solved it (by)
    // and when (t), and by their place in players (p); one nobody solved has
    // none.
    /** @type {Solve[]} */
    const solves = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = now.cells[y][x], { el } = squares[y][x];
      if (c && c.o !== 'pre') solves.push({ el, x, y, c, t: c.t ?? s.seconds, who: c.p ?? null });
    }
    solves.sort((a, b) => a.t - b.t);

    // A row for each player's squares, then any a reveal filled. They add up
    // to every square there was to solve.
    // A solve from before squares were credited has no players: no rows.
    const total = s.squares ?? solves.length;
    const players = s.players ?? [];
    const nobody = Math.max(0, total - players.reduce((n, p) => n + p.squares, 0));
    const rows = players.map((p) => playerRow(p, total));
    if (nobody && s.players) rows.push(playerRow({ squares: nobody }, total));
    sayBadge(null);
    $('done-players').replaceChildren(...rows.map((r) => r.el));

    // Badges, in the order they're given out. Lighting one dims the grid but
    // for its squares. A pressed one also says what it was for, where the clue
    // is, and stays lit; while they're given out they come too fast to read.
    const awards = /** @type {Award[]} */ (rows.filter((r) => r.badge)).sort((a, b) => ORDER.indexOf(a.badge.kind) - ORDER.indexOf(b.badge.kind));
    /** @type {HTMLElement | null} */
    let zone = null;
    /** @type {Award | null} */
    let spotted = null;
    const spot = (/** @type {Award | null} */ r, pressed = false) => {
      spotted = r;
      sayBadge(pressed ? r : null);
      for (const el of board.querySelectorAll('.on, .key')) el.classList.remove('on', 'key');
      zone?.remove();
      zone = null;
      board.classList.toggle('spot', !!r);
      body.toggleAttribute('data-spot', !!r);
      const lit = r && [...r.badge.on, ...r.badge.key];
      row?.light(lit);
      quotation?.light(lit);
      for (const a of awards) {
        a.stamp.classList.toggle('lit', a === r);
        a.stamp.setAttribute('aria-pressed', String(a === r));
      }
      if (!r) return;
      const at = (/** @type {Square} */ [x, y]) => squares[y]?.[x]?.el;
      for (const xy of r.badge.on) at(xy)?.classList.add('on');
      for (const xy of r.badge.key) at(xy)?.classList.add('key');
      if (r.badge.zone) {
        const [zx, zy, zw, zh] = r.badge.zone;
        zone = Object.assign(document.createElement('span'), { className: 'zone' });
        paint(zone, r.color);
        Object.assign(zone.style, { left: `${(100 * zx) / w}%`, top: `${(100 * zy) / h}%`, width: `${(100 * zw) / w}%`, height: `${(100 * zh) / h}%` });
        board.append(zone);
      }
    };
    /** @type {ReturnType<typeof setTimeout>[]} */
    let timers = [];
    const later = (/** @type {number} */ ms, /** @type {() => void} */ f) => timers.push(setTimeout(f, ms));
    // The clue lists under the results wait for the end of it.
    const told = (/** @type {boolean} */ yes) => body.toggleAttribute('data-told', yes);
    // after: ms, for the thrown letters to land first.
    const award = (/** @type {number} */ after) => {
      awards.forEach((r, i) => later(after + i * AWARD, () => {
        // On a phone an acrostic's quotation may have the players out of view.
        if (quotation) r.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        r.show(true);
        spot(r);
      }));
      later(after + awards.length * AWARD, () => { spot(null); told(true); });
    };
    for (const r of awards) {
      r.stamp.addEventListener('click', () => {
        const again = spotted === r && !bar.hidden;
        stop();
        told(true); // pressed before they were all given out
        for (const a of awards) a.show(false);
        spot(again ? null : r, true);
      });
    }

    // The checks asked for, which cost the score time; the words are for
    // screen readers and on hover. Wrong letters cost the group nothing, so
    // they go uncounted here.
    $('done-tally').replaceChildren(...(s.checks ? [checksMark(s.checks)] : []));
    $('done-tally').hidden = !s.checks;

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
    const showAt = (/** @type {number} */ k) => {
      const at = k * s.seconds;
      /** @type {Map<number | null, number>} */
      const counts = new Map();
      for (const q of solves) {
        const on = q.t <= at && k > 0;
        if (on) counts.set(q.who, (counts.get(q.who) ?? 0) + 1);
      }
      // A player's row counts their place; the row a reveal filled, the rest.
      rows.forEach((r, i) => r.grow(k >= 1 ? r.n : counts.get(r.color ? i : null) ?? 0));
      showTime(time, fmtTime(Math.floor(at)));
    };
    const lastSquare = s.last && squares[s.last[1]][s.last[0]].el;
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
      row?.clear();
      quotation?.clear();
    };
    // again: from the wave that lifts the letters off, which the first time has
    // just been.
    const play = (again = false) => {
      stop();
      spot(null);
      told(false);
      turns = replayTurns(solves.map(({ x, y, c, t }) => ({ x, y, v: c.v, t })), now.letters, { w, h, seconds: s.seconds, full: replayMs });
      $('thrown').replaceChildren();
      for (const r of awards) r.hide();
      score.set(0);
      showAt(0);
      quotation?.replay(turns);
      if (again) later(liftLetters(s, true), fill);
      else fill();
    };
    // The solve in about two and a half seconds, longer for a bigger grid; then
    // the score counts up.
    const replayMs = Math.min(3200, Math.max(1600, 1100 + solves.length * 6.5));
    /** @type {ReturnType<typeof replayTurns>} */
    let turns = [];
    const fill = () => {
      board.classList.add('replaying', 'covered');
      board.classList.remove('wave');
      const t0 = performance.now() + 250;
      // The last square pops as the score starts counting: the solve lands.
      fx.play({ k: 'replay', t0: performance.timeOrigin + t0, turns, full: replayMs, last: s.last && { x: s.last[0], y: s.last[1] }, ms: replayMs + SCORE });
      row?.replay(turns);
      let filled = false;
      const frame = (/** @type {number} */ t) => {
        const e = t - t0;
        if (e < replayMs) {
          showAt(Math.max(0, e / replayMs));
          row?.replayAt(e);
          quotation?.replayAt(e);
        } else {
          if (!filled) { filled = true; showAt(1); row?.replayAt(Infinity); quotation?.replayAt(Infinity); }
          const k = Math.min(1, (e - replayMs) / SCORE);
          score.set(1 - (1 - k) ** 3);
          if (k >= 1) {
            raf = 0;
            uncover();
            throwLetters(solves, lastSquare ?? board);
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
      if (bar.hidden) return false;
      spot(null);
      return true;
    };
    return { play, finish, unlight };
  }

  // What a badge was for: in the clue's place, or where a phone's results have
  // that, in its player's row. r: its row, or null for none.
  const bar = $('badgebar'), home = /** @type {HTMLElement} */ (bar.parentElement), after = bar.nextSibling;
  const crowded = matchMedia('(max-width: 899px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
  /** @param {Award | null} r */
  function sayBadge(r) {
    bar.hidden = !r;
    // Never left in a row, as those are made again.
    if (!r || !crowded.matches) home.insertBefore(bar, after);
    else r.el.append(bar);
    if (!r) return;
    const says = reading.quoted ? acrosticBadgeSays(r.badge, puzzle) : badgeSays(r.badge, { words: puzzle.words, cells: now.cells });
    const icon = document.createElement('span');
    icon.className = 'mark';
    if (r.badge.where) icon.dataset.where = r.badge.where;
    icon.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${r.badge.kind}"/></svg>`;
    bar.replaceChildren(icon, says);
    paint(bar, r.color);
    if (crowded.matches) r.el.scrollIntoView({ block: 'nearest' });
    $('announce').textContent = says;
  }

  // The score, and the records it sets for the players in it: the highest
  // score on a full-size grid, and the fastest solve without reveals of this
  // kind of puzzle. An acrostic's are its own. Beside a full-size grid's score,
  // the run of recent scores with the best before this one as a line across.
  /** @param {Solved} s */
  function scoreBox(s) {
    const n = s.score ?? 0;
    const { kind } = puzzle, big = fullSize({ w, h, kind });
    const rec = noteRecords(roomId, s, { w, h, kind, played: !!s.players?.some((p) => p.you) });
    const high = big && rec.score?.id === roomId && rec.score.beat != null;
    const fastest = rec.fastest?.id === roomId && rec.fastest.beat != null;
    const best = big && rec.score ? (rec.score.id === roomId ? rec.score.beat : rec.score.n) : null;

    $('done-num').classList.toggle('high', high);
    $('done-num').classList.toggle('fastest', fastest);
    $('done-fastest').textContent = fastest ? `Fastest ${reading.record || (s.difficulty ?? `${w}×${h}`)}` : '';
    $('done-fastest').classList.toggle('new', fastest);
    $('done-best').textContent = high ? 'New high score' : best != null ? `Best ${best}` : '';
    $('done-best').classList.toggle('new', high);

    const run = big ? recentScores(roomId, RUN, kind) : [];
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
      set(/** @type {number} */ k) {
        out.textContent = String(Math.round(n * k));
        box.classList.toggle('replaying', k <= 0);
        box.classList.toggle('scored', k >= 1);
      },
    };
  }

  // The last square (or the middle of the board) throws some of the puzzle's
  // letters, in their solvers' colors, up and over to land spread about the
  // middle of the board, where they rest a moment and sink away. All of it
  // stays in view.
  /**
   * @param {Solve[]} solves
   * @param {HTMLElement} from
   */
  function throwLetters(solves, from) {
    if (calm.matches) return;
    const at = from.getBoundingClientRect(), b = board.getBoundingClientRect();
    const x0 = at.left + at.width / 2, y0 = at.top + at.height / 2, cx = b.left + b.width / 2, cy = b.top + b.height * 0.45;
    // As large as the board's squares where they come from it, within reason.
    const size = Math.max(20, Math.min(40, from.matches('.cell') ? at.width * 0.8 : 22));
    const within = (/** @type {number} */ v, /** @type {number} */ max) => Math.max(size * 0.7, Math.min(max - size * 0.7, v));
    const lettered = solves.filter((q) => q.c.v);
    /** @type {Solve[]} */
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
      const pose = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ deg, /** @type {number} */ k) => `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${deg}deg) scale(${k})`;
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

  $('done-close').addEventListener('click', close);
  $('done-again').addEventListener('click', () => { if (now.snap?.solved && !calm.matches) result?.play(true); });
  new ResizeObserver(place).observe(/** @type {HTMLElement} */ (body.querySelector('.main')));

  return {
    show, wave, place, close,
    get open() { return !$('results').hidden; },
    // Puts out a badge that was pressed. True if one was.
    unlight: () => result?.unlight() ?? false,
  };
}

/** @type {(n: number, word: string) => string} */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A player's row, or, without a color, the row of squares a reveal filled:
// a dot, a name, any badge, the squares, and a bar for their share of all of
// them.
/**
 * @param {Partial<SolvedPlayer> & { squares: number }} p
 * @param {number} total
 */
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
    const says = p.name ?? '';
    paint(li, p.color);
    dot.textContent = initials(says);
    name.append(Object.assign(document.createElement('span'), { className: 'pname', textContent: says }));
    if (p.you) name.append(Object.assign(document.createElement('span'), { className: 'you', textContent: 'You' }));
    li.setAttribute('aria-label', `${says}${p.you ? ' (you)' : ''}: ${plural(p.squares, 'square')}`);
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
    el: li, n: p.squares, color: p.color ?? null, badge: stamp ? p.badge ?? null : null, stamp,
    hide: () => stamp?.classList.add('wait'),
    // Stamped on: with a thump, or, still, as if it always was.
    show: (/** @type {boolean} */ thump) => {
      stamp?.classList.remove('wait', 'in');
      li.classList.remove('thump');
      if (!thump) return;
      void stamp?.offsetWidth;
      stamp?.classList.add('in');
      li.classList.add('thump');
    },
    grow: (/** @type {number} */ k) => {
      if (k === grown) return;
      grown = k;
      n.textContent = String(k);
      bar.style.setProperty('--share', `${total ? (100 * k) / total : 0}%`);
    },
  };
}

// A badge: its mark and its name, stamped on a little crooked.
/** @type {Record<Badge['kind'], [label: string | null, tilt: number]>} */
const BADGE = {
  found: ['Found it', -2.4], unstuck: ['Unstuck', 1.8], assist: ['Assist', -1.2], marquee: ['Marquee', 1.5], corner: [null, -2.1],
  byline: ['Byline', -1.8], ahead: ['Read ahead', 1.4], cold: ['Cold open', -2.2], breakthrough: ['Breakthrough', 1.2], domino: ['Domino', -1.5],
};
/** @param {Badge} b */
function badgeStamp(b) {
  // A room on a newer version may have kinds this page doesn't.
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

/** @param {number} n */
function checksMark(n) {
  const li = document.createElement('li'), words = plural(n, 'check');
  li.className = 'checked';
  li.title = words;
  li.setAttribute('aria-label', words);
  const glyph = document.createElement('i');
  glyph.setAttribute('aria-hidden', 'true');
  glyph.innerHTML = '<svg class="icon"><use href="#i-check"/></svg>';
  li.append(glyph, String(n));
  return li;
}

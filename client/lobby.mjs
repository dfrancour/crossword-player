// The lobby: everyone in the room as a crossword of their names (names.mjs),
// in their colors once they're ready to start and blank till then. Someone new rearranges it, the squares springing to their
// new places, and Start sends them out for the board to grow from. Coming from a
// list, where the puzzle's picture has grown (arrive.mjs), they first come
// together out of its squares, which is Start the other way round. While they
// wait, pressing a letter makes them all hop, on everyone's screen. Someone new
// sees the others' names here while they write their own (nameplate.mjs).

import { NAME_MAX } from '../core/players.mjs';
import { paint } from './common.mjs';
import { glow } from './glow.mjs';
import { gridNames, layout } from './names.mjs';

/**
 * @import { SnapshotPlayer } from '../core/protocol.mjs'
 * @import { Row } from './acrostic-row.mjs'
 * @import { Kind } from './board.mjs'
 * @import { createFx } from './fx.mjs'
 * @import { Entry } from './names.mjs'
 *
 * A letter's square: its middle and size, in px in the stage; the names it's in,
 * by their place in the list; its place in the crossword; and its player's color.
 * @typedef {HTMLElement & { _mid: Middle, _words: number[], _at: number[], _color: string | null }} Tile
 * @typedef {{ x: number, y: number, s: number }} Middle
 * @typedef {{ x: number, y: number }} Place  a square of the board, or a point on the page
 */

const MAX_SQUARE = 64;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// stage: the element the crossword fills. onPress(peer, i): the i-th letter of
// a player's name, pressed. Screens lay the names out each to fit themselves,
// so a letter goes by whose it is, not where.
/** @param {HTMLElement} stage @param {(peer: string, i: number) => void} onPress */
export function createLobby(stage, onPress) {
  /** @type {Map<string, Tile>} */
  const tiles = new Map();  // "peer:letter" -> its square; one for each name where two cross
  /** @type {Map<string | null, HTMLElement>} */
  const frames = new Map(); // player -> the line around their name
  /** @type {HTMLElement[]} */
  const ghosts = [];        // the empty name, while the player is alone
  /** @type {SnapshotPlayer[]} */
  let people = [];
  /** @type {SnapshotPlayer | null} */
  let me = null;
  let drawn = '';
  let asked = false;        // these are the others, for someone who has yet to write a name
  let started = false;      // then: whether they're solving already
  let under = new DOMRect(); // then: where the stage was
  let away = false;         // their own name is off being written (nameplate.mjs)
  /** @type {Animation[]} */
  let gathering = [];       // letters on their way out of the puzzle's picture

  stage.addEventListener('click', (e) => {
    /** @type {HTMLElement | null} */
    const t = /** @type {Element} */ (e.target).closest('.name-sq');
    if (!t) return;
    // Alone, the empty name's squares set their own name hopping.
    if (t.dataset.peer) onPress(t.dataset.peer, Number(t.dataset.i));
    else if (me?.peer) onPress(me.peer, Math.floor((gridNames([me.name])[0].length - 1) / 2));
  });

  // Their own name is a button that changes it.
  const mine = document.createElement('button');
  mine.type = 'button';
  mine.className = 'my-name';
  mine.dataset.rename = '';
  const pencil = document.createElement('span');
  pencil.className = 'edit';
  mine.append(pencil);

  function draw({ still = false } = {}) {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H || !people.length) return;
    const names = gridNames(people.map((p) => p.name));
    const key = JSON.stringify([W, H, people.map((p, i) => [p.peer, p.color, p.name, names[i]])]);
    if (key === drawn) return;
    if (asked) under = stage.getBoundingClientRect();
    const first = !drawn;
    drawn = key;

    const l = layout(names, W / H);
    // Alone, an empty name crosses theirs: someone else's. Or, for someone new,
    // the one they're about to write.
    const alone = people.length === 1;
    const cx = Math.floor((l.w - 1) / 2);
    const above = alone ? 1 : 0, h = l.h + (alone ? 3 : 0);
    // Room all round for the pencil past the end of their name.
    const size = Math.floor(Math.min(MAX_SQUARE, (W - (asked ? 8 : 56)) / l.w, (H - (asked ? 8 : 56)) / h));
    const ox = Math.round((W - size * l.w) / 2), oy = Math.round((H - size * h) / 2) + above * size;
    // Returns where that is.
    const put = (/** @type {HTMLElement} */ el, /** @type {number} */ x, /** @type {number} */ y) => {
      el.style.setProperty('--s', `${size}px`);
      el.style.setProperty('--x', `${ox + x * size}px`);
      el.style.setProperty('--y', `${oy + y * size}px`);
      return { x: ox + (x + 0.5) * size, y: oy + (y + 0.5) * size, s: size };
    };
    // Around a whole name.
    const around = (/** @type {HTMLElement} */ el, /** @type {Entry} */ e) => {
      put(el, ...e.cells[0]);
      el.style.setProperty('--cols', String(e.dx ? e.cells.length : 1));
      el.style.setProperty('--rows', String(e.dx ? 1 : e.cells.length));
    };
    stage.classList.toggle('still', still || first);

    const live = new Set();
    let n = 0;
    for (const e of l.entries) {
      const p = people[e.word];
      e.cells.forEach(([x, y], i) => {
        const id = `${p.peer}:${i}`;
        live.add(id);
        const s = l.squares.get(`${x},${y}`);
        if (!s) return;
        const words = s.words, _mid = { x: 0, y: 0, s: 0 };
        let t = tiles.get(id);
        if (!t) {
          t = Object.assign(document.createElement('div'), { className: 'name-sq in', _mid, _words: words, _at: [x, y], _color: p.color });
          t.setAttribute('aria-hidden', 'true');
          t.append(document.createElement('i'), document.createElement('b'));
          tiles.set(id, t);
          stage.append(t);
        }
        t.children[0].textContent = s.num;
        t.children[1].textContent = s.ch;
        t.dataset.peer = String(p.peer);
        t.dataset.i = String(i);
        t._words = words;
        t._at = [x, y];
        t._color = p.color;
        // Where two names cross, half in each color.
        paint(t, people[words[0]].color, 'c');
        paint(t, people[words[1] ?? words[0]].color, 'd');
        t.style.setProperty('--n', String(n++));
        // How far along each name it is, so that the color runs along them.
        const along = (/** @type {number} */ word) => String(l.entries.find((o) => o.word === word)?.cells.findIndex(([cx, cy]) => cx === x && cy === y) ?? 0);
        t.style.setProperty('--ci', along(words[0]));
        t.style.setProperty('--di', along(words[1] ?? words[0]));
        t._mid = put(t, x, y);
      });
      let f = frames.get(p.peer);
      if (!f) {
        f = document.createElement('div');
        f.className = 'name-frame';
        f.dataset.peer = String(p.peer); // for its ring while they talk
        frames.set(p.peer, f);
        stage.append(f);
      }
      around(f, e);
      paint(f, p.color);
      // Drawn again once the squares have sprung to their places.
      if (!still && !calm.matches) f.animate({ opacity: [0, 0, 1], offset: [0, 0.65, 1] }, 900);
      if (p.peer === me?.peer) {
        around(mine, e);
        mine.classList.toggle('upright', !e.dx);
        mine.title = `${p.name} (you): change your name`;
        mine.setAttribute('aria-label', mine.title);
        paint(mine, p.color);
      }
    }
    for (const [id, t] of tiles) if (!live.has(id)) { t.remove(); tiles.delete(id); }
    for (const [peer, f] of frames) if (!people.some((p) => p.peer === peer)) { f.remove(); frames.delete(peer); }
    if (me && !mine.isConnected) stage.append(mine);
    if (away) hold(true);

    for (const g of ghosts.splice(0)) g.remove();
    if (alone) {
      for (const y of [-1, 1, 2]) {
        const g = document.createElement('div');
        g.className = 'name-sq open';
        g.setAttribute('aria-hidden', 'true');
        put(g, cx, y);
        ghosts.push(g);
        stage.append(g);
      }
    }
  }

  // Now that they're in, the lobby has its whole space. Everyone's letters are
  // put where they were on the page, to spring to their places from there.
  function stay() {
    const at = stage.getBoundingClientRect(), dx = under.left - at.left, dy = under.top - at.top;
    stage.classList.add('still');
    for (const t of tiles.values()) {
      t.style.setProperty('--x', `${parseFloat(t.style.getPropertyValue('--x')) + dx}px`);
      t.style.setProperty('--y', `${parseFloat(t.style.getPropertyValue('--y')) + dy}px`);
    }
    void stage.offsetWidth;
  }

  // A name is blank squares and gray letters until its player is ready, when it
  // fills with their color. Where two cross, each has its half. Someone alone
  // has nobody to be ready for.
  function ink() {
    const blank = (/** @type {number} */ word) => (asked ? !started : people.length > 1) && !people[word]?.ready;
    for (const t of tiles.values()) {
      const c = blank(t._words[0]), d = blank(t._words[1] ?? t._words[0]);
      t.classList.toggle('blank-c', c);
      t.classList.toggle('blank-d', d);
    }
  }

  // The player's own name as it's drawn: its letters' squares, in order.
  const own = () => Array.from({ length: NAME_MAX }, (_, i) => tiles.get(`${me?.peer}:${i}`)).filter((t) => t !== undefined);

  // Takes their name out of the crossword while it's being written, its place
  // kept, and puts it back.
  /** @param {boolean} on */
  function hold(on) {
    const back = away && !on;
    away = on;
    const f = me ? frames.get(me.peer) : undefined;
    for (const el of [...own(), ...(f ? [f] : []), mine]) {
      el.classList.toggle('away', on);
      el.classList.remove('in');
    }
    // It was in its color while it was written, and goes blank from there.
    if (back) {
      for (const t of own()) t.classList.remove('blank-c', 'blank-d');
      void stage.offsetWidth;
      ink();
    }
    // As when it's drawn: the line around it comes once its letters are there.
    if (back && f && !calm.matches) for (const el of [f, mine]) el.animate({ opacity: [0, 1] }, 200);
  }

  // A turned phone or a resized window: the same names, fitted again.
  new ResizeObserver(() => draw({ still: true })).observe(stage);

  return {
    hold,

    // Where its squares go, on the page: their middles, and their size.
    spots() {
      const at = stage.getBoundingClientRect();
      return own().map(({ _mid: m }) => ({ x: at.left + m.x, y: at.top + m.y, s: m.s }));
    },

    /** @param {SnapshotPlayer[]} list */
    update(list) {
      people = list;
      if (asked) stay();
      asked = false;
      me = list.find((p) => p.you) ?? null;
      draw();
      ink();
    },

    // Who's there, for someone who has yet to write a name: as they'll find
    // them, blank if they're waiting and in their colors if they're solving.
    /** @param {SnapshotPlayer[]} list @param {boolean} playing */
    company(list, playing) {
      people = list;
      asked = true;
      started = playing;
      draw();
      ink();
    },

    // The letters hop, in a wave from the one pressed. Without motion, that
    // one is ringed in the presser's color.
    /** @param {string} peer @param {number} i @param {string | null} color */
    hop(peer, i, color) {
      const from = tiles.get(`${peer}:${i}`);
      if (!from) return;
      if (calm.matches) return glow(from, color, { ring: true });
      const size = from.offsetWidth;
      for (const t of tiles.values()) {
        const d = Math.hypot(t._at[0] - from._at[0], t._at[1] - from._at[1]);
        // Over the frames while it's up. Set apart from the movement, or the
        // page would have to move it itself.
        t.animate({ zIndex: [2, 2] }, { duration: 340, delay: d * 55 });
        t.animate([
          { transform: 'none', easing: 'ease-out' },
          { transform: `translateY(${(-0.38 * size) / (1 + d * 0.12)}px)`, easing: 'ease-in' },
          { transform: 'none' },
        ], { duration: 340, delay: d * 55 });
      }
    },

    // Brings the letters to their places from where Start will send them: squares
    // of picture, which is of the grid and where its board will be.
    /** @param {HTMLElement} picture @param {Kind[][]} kinds */
    gather(picture, kinds) {
      const { goals, side, middle } = squaresIn(picture, kinds);
      const letters = [...tiles.values()].filter((t) => !t.matches('.away'));
      if (!goals.length) return;
      for (const t of letters) t.classList.remove('in');
      const from = letters.map((t) => t.getBoundingClientRect());
      gathering = letters.map((t, i) => t.animate(flight(from[i], middle(landing(goals, i)), side), {
        duration: FLY, delay: Number(t.dataset.i) * 26, easing: SWING, fill: 'backwards', direction: 'reverse',
      }));
      // The line around a name, once its letters are there.
      for (const el of [...frames.values(), mine]) el.animate({ opacity: [0, 0, 1], offset: [0, 0.65, 1] }, 900);
    },

    // The names as they stand, copied over the page, so they can leave the
    // lobby as it goes.
    lift() {
      for (const a of gathering.splice(0)) a.finish();
      const layer = document.createElement('div');
      layer.className = 'dealt';
      layer.setAttribute('aria-hidden', 'true');
      /** @type {(HTMLElement & Partial<Tile>)[]} */
      const all = [...tiles.values(), ...frames.values()];
      for (const t of all) {
        const r = t.getBoundingClientRect();
        if (!r.width || t.matches('.away')) continue;
        const c = /** @type {HTMLElement} */ (t.cloneNode(true));
        c.classList.remove('in', 'speaking', 'blank-c', 'blank-d'); // it's starting: everyone's in
        c.removeAttribute('data-peer');
        lifted.set(c, t._color ?? null);
        c.style.setProperty('--x', `${r.left}px`);
        c.style.setProperty('--y', `${r.top}px`);
        layer.append(c);
      }
      document.body.append(layer);
      stage.style.visibility = 'hidden';
      return layer;
    },
  };
}

// The lifted letters' colors.
/** @type {WeakMap<Element, string | null>} */
const lifted = new WeakMap();

const FLY = 500;             // ms: a letter's flight
const SWING = 'cubic-bezier(0.45, 0, 0.3, 1)';
const STEP = 62, LONG = 900; // ms: how fast the board grows from a landing, a square at a time, and the longest it takes
const BLACK = 920;           // ms: the black squares, after the white

// The open squares in sight of a board, or of a picture of one in its place, for
// letters to go to: a square's size, where its corner is, and its middle. kinds:
// rows of what each is: 'open', 'block' or 'void'.
/** @param {HTMLElement} board @param {Kind[][]} kinds */
function squaresIn(board, kinds) {
  const view = /** @type {HTMLElement} */ (board.parentElement).getBoundingClientRect(), b = board.getBoundingClientRect(), pitch = (b.width - 3) / kinds[0].length, side = pitch - 1;
  const at = (/** @type {Place} */ s) => ({ left: b.left + 2 + s.x * pitch, top: b.top + 2 + s.y * pitch });
  const middle = (/** @type {Place} */ s) => { const { left, top } = at(s); return { x: left + side / 2, y: top + side / 2 }; };
  const open = kinds.flatMap((row, y) => row.flatMap((kind, x) => (kind === 'open' ? [{ x, y }] : [])));
  const seen = open.filter((s) => { const r = at(s); return r.left >= view.left && r.left + side <= view.right && r.top >= view.top && r.top + side <= view.bottom; });
  return { goals: seen.length ? seen : open, side, middle };
}
// The i-th letter's: spread over the board, each name's one after another.
/** @type {(goals: Place[], i: number) => Place} */
const landing = (goals, i) => goals[(i * 53 + 17) % goals.length];
// A letter's way from its place, a rectangle, to the middle of a square.
/** @param {DOMRect} from @param {Place} to @param {number} side */
function flight(from, to, side) {
  const dx = to.x - (from.left + from.right) / 2, dy = to.y - (from.top + from.bottom) / 2, k = side / from.width;
  return [
    { transform: 'none' },
    { transform: `translate(${dx / 2}px, ${dy / 2 - 46}px) scale(${(1 + k) / 2 + 0.15})`, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(${k})` },
  ];
}

// Start: each lifted letter flies to an open square, and the board grows from
// every landing at once, each square in the color of whoever's letter is
// nearest before it drains to white. The black squares come last. Partners'
// letters show as they come; the player's own square waits for done, which runs
// once it's all in. kinds: rows of what each square is: 'open', 'block' or
// 'void'. Returns a function that ends it at once, for when the board has
// something else to show, or null if there's nothing to deal. row: an acrostic's,
// which grows in with the squares over it (acrostic-row.mjs), or null.
/**
 * @param {HTMLElement} layer
 * @param {HTMLElement} board
 * @param {Kind[][]} kinds
 * @param {Row | null} row
 * @param {Pick<ReturnType<typeof createFx>, 'play' | 'retime' | 'clear' | 'tint'>} fx
 * @param {() => void} done
 */
export function deal(layer, board, kinds, row, fx, done) {
  const squares = kinds.flatMap((row, y) => row.map((kind, x) => ({ kind, x, y })));
  const open = squares.filter((s) => s.kind === 'open');
  const letters = [.../** @type {NodeListOf<HTMLElement>} */ (layer.querySelectorAll('.name-sq'))];
  if (calm.matches || !open.length || !letters.length) {
    layer.remove();
    fx.clear();
    return null;
  }
  board.classList.add('laid');
  const { goals, side, middle } = squaresIn(board, kinds);

  /** @type {Animation[]} */
  const anims = [];
  /** @type {(el: Element, frames: Keyframe[] | PropertyIndexedKeyframes, how: KeyframeAnimationOptions) => Animation} */
  const run = (el, frames, how) => { const a = el.animate(frames, how); anims.push(a); return a; };
  for (const f of layer.querySelectorAll('.name-frame')) run(f, { opacity: [1, 0] }, { duration: 150, fill: 'forwards' });
  const from = letters.map((t) => t.getBoundingClientRect());
  const lands = letters.map((t, i) => {
    const goal = landing(goals, i), wait = Number(t.dataset.i) * 26;
    run(t, flight(from[i], middle(goal), side), { duration: FLY, delay: wait, easing: SWING, fill: 'both' });
    run(t, { opacity: [1, 0] }, { duration: 280, delay: FLY + wait + 240, fill: 'forwards' });
    return { x: goal.x, y: goal.y, color: lifted.get(t) ?? null, at: FLY + wait };
  });

  const off = (/** @type {Place} */ s, /** @type {Place} */ l) => Math.hypot(s.x - l.x, s.y - l.y);
  const step = Math.min(STEP, LONG / Math.max(1, ...open.map((s) => Math.min(...lands.map((l) => off(s, l))))));
  // When what grows from the landings gets to a square, and in whose color.
  const reach = (/** @type {Place} */ s) => {
    let at = Infinity;
    /** @type {string | null} */
    let by = null;
    for (const l of lands) {
      const t = l.at + off(s, l) * step;
      if (t < at) { at = t; by = l.color; }
    }
    return { at, color: fx.tint(by) };
  };
  /** @type {number[]} */
  const starts = [];
  /** @type {string[]} */
  const colors = [];
  let last = 0;
  squares.forEach((s, i) => {
    if (s.kind !== 'open') return;
    const { at: wait, color } = reach(s);
    colors[i] = color;
    starts[i] = wait;
    last = Math.max(last, wait);
  });
  const mid = { x: (kinds[0].length - 1) / 2, y: (kinds.length - 1) / 2 };
  const black = Math.max(BLACK, last - 60), slow = Math.min(14, 200 / Math.max(1, off(mid, { x: 0, y: 0 })));
  let end = last + 300;
  squares.forEach((s, i) => {
    if (s.kind !== 'block') return;
    starts[i] = black + off(s, mid) * slow;
    end = Math.max(end, starts[i] + 180);
  });

  row?.squares.forEach((s, k) => {
    const { at: wait, color } = reach(row.place(k));
    run(s.el, [
      { transform: 'scale(0)', backgroundColor: color, easing: 'ease-out' },
      { transform: 'none', backgroundColor: color, offset: 0.4 },
      { transform: 'none', backgroundColor: 'var(--cell)' },
    ], { duration: 420, delay: wait, fill: 'backwards' });
    end = Math.max(end, wait + 420);
  });

  row?.el.classList.add('dealing');
  board.classList.add('dealing');
  fx.play({ k: 'deal', t0: Infinity, at: starts, colors, ms: end });
  // Once the letters are on their way, the squares keep their time.
  let timer = 0;
  anims[anims.length - 1].ready.then((a) => {
    const t0 = performance.timeOrigin + Number(a.startTime);
    fx.retime(t0);
    timer = setTimeout(finish, t0 + end + 120 - (performance.timeOrigin + performance.now()));
  }, () => {});
  const finish = () => {
    clearTimeout(timer);
    for (const a of anims) a.cancel();
    layer.remove();
    row?.el.classList.remove('dealing');
    board.classList.remove('dealing');
    fx.clear();
    done();
  };
  return finish;
}

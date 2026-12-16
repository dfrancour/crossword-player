// The lobby: everyone in the room as a crossword of their names (names.mjs),
// in their colors. Someone new rearranges it, the squares springing to their
// new places, and Start deals them out into the board. While they wait,
// pressing a letter makes them all hop, on everyone's screen.

import { paint, playerColor } from './common.mjs';
import { glow } from './glow.mjs';
import { gridNames, layout } from './names.mjs';

const MAX_SQUARE = 64;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// stage: the element the crossword fills. onPress(peer, i): the i-th letter of
// a player's name, pressed. Screens lay the names out each to fit themselves,
// so a letter goes by whose it is, not where.
export function createLobby(stage, onPress) {
  const tiles = new Map(); // "peer:letter" -> its square; one for each name where two cross
  const ghosts = [];       // the empty name, while the player is alone
  let people = [], me = null, drawn = '';

  stage.addEventListener('click', (e) => {
    const t = e.target.closest('.name-sq');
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
    const first = !drawn;
    drawn = key;

    const l = layout(names, W / H);
    // Alone, an empty name crosses theirs: someone else's.
    const alone = people.length === 1;
    const cx = Math.floor((l.w - 1) / 2);
    const above = alone ? 1 : 0, h = l.h + (alone ? 3 : 0);
    const size = Math.floor(Math.min(MAX_SQUARE, (W - 32) / l.w, (H - 32) / h));
    const ox = Math.round((W - size * l.w) / 2), oy = Math.round((H - size * h) / 2) + above * size;
    const put = (el, x, y) => {
      el.style.setProperty('--s', `${size}px`);
      el.style.setProperty('--x', `${ox + x * size}px`);
      el.style.setProperty('--y', `${oy + y * size}px`);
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
        let t = tiles.get(id);
        if (!t) {
          t = document.createElement('div');
          t.className = 'name-sq in';
          t.setAttribute('aria-hidden', 'true');
          t.append(document.createElement('i'), document.createElement('b'));
          tiles.set(id, t);
          stage.append(t);
        }
        t.firstChild.textContent = s.num;
        t.lastChild.textContent = s.ch;
        t.dataset.peer = p.peer;
        t.dataset.i = i;
        t._at = [x, y];
        // Where two names cross, half in each color.
        t.style.setProperty('--c', playerColor(people[s.words[0]].color));
        t.style.setProperty('--d', playerColor(people[s.words[1] ?? s.words[0]].color));
        t.style.setProperty('--n', n++);
        put(t, x, y);
      });
      if (p.peer === me?.peer) {
        const [x, y] = e.cells[0];
        put(mine, x, y);
        mine.style.setProperty('--cols', e.dx ? e.cells.length : 1);
        mine.style.setProperty('--rows', e.dx ? 1 : e.cells.length);
        mine.title = `${p.name} (you): change your name`;
        mine.setAttribute('aria-label', mine.title);
        paint(mine, p.color);
      }
    }
    for (const [id, t] of tiles) if (!live.has(id)) { t.remove(); tiles.delete(id); }
    if (!mine.isConnected) stage.append(mine);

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

  // A turned phone or a resized window: the same names, fitted again.
  new ResizeObserver(() => draw({ still: true })).observe(stage);

  return {
    update(list) {
      people = list;
      me = list.find((p) => p.you) ?? null;
      draw();
    },

    // The letters hop, in a wave from the one pressed. Without motion, that
    // one lights up in the presser's color.
    hop(peer, i, color) {
      const from = tiles.get(`${peer}:${i}`);
      if (!from) return;
      if (calm.matches) return glow(from, color);
      const size = from.offsetWidth;
      for (const t of tiles.values()) {
        const d = Math.hypot(t._at[0] - from._at[0], t._at[1] - from._at[1]);
        t.animate([
          { transform: 'none', easing: 'ease-out' },
          { transform: `translateY(${(-0.38 * size) / (1 + d * 0.12)}px)`, easing: 'ease-in' },
          { transform: 'none' },
        ], { duration: 340, delay: d * 55 });
      }
    },

    // The squares as they stand, copied over the page, so they can leave the
    // lobby as it goes.
    lift() {
      const layer = document.createElement('div');
      layer.className = 'dealt';
      layer.setAttribute('aria-hidden', 'true');
      for (const t of tiles.values()) {
        const r = t.getBoundingClientRect();
        if (!r.width) continue;
        const c = t.cloneNode(true);
        c.className = 'name-sq';
        c.removeAttribute('data-peer');
        c.style.setProperty('--x', `${r.left}px`);
        c.style.setProperty('--y', `${r.top}px`);
        layer.append(c);
      }
      document.body.append(layer);
      return layer;
    },
  };
}

// Deals the lifted squares out to open squares across the board, which comes
// up under them from its middle: the white squares, then the black. It only
// draws: the board takes letters from the first moment. cells: the board's
// rows of square elements, blocks included.
export function deal(layer, board, cells) {
  const open = cells.flat().filter((el) => !el.matches('.block, .void'));
  const flying = [...layer.children];
  if (calm.matches || !open.length) return layer.remove();
  const my = (cells.length - 1) / 2, mx = (cells[0].length - 1) / 2;
  const far = Math.hypot(mx, my);
  cells.forEach((row, y) => row.forEach((el, x) => el.style.setProperty('--d', (Math.hypot(x - mx, y - my) / far).toFixed(3))));
  // Measured as the squares will lie, before they shrink to come up.
  board.classList.add('laid');
  const view = board.parentElement.getBoundingClientRect();
  const seen = open.map((el) => el.getBoundingClientRect()).filter((r) => r.left >= view.left && r.right <= view.right && r.top >= view.top && r.bottom <= view.bottom);
  const landings = seen.length ? seen : [board.getBoundingClientRect()];
  board.classList.add('dealing');
  setTimeout(() => board.classList.remove('dealing'), 1300);
  // Spread over the board, and no two names' letters in step.
  const anims = flying.map((t, i) => {
    const from = t.getBoundingClientRect(), to = landings[(i * 37 + 11) % landings.length];
    const dx = (to.left + to.right - from.left - from.right) / 2, dy = (to.top + to.bottom - from.top - from.bottom) / 2;
    return t.animate([
      { transform: 'none', opacity: 1, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' },
      { transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width})`, opacity: 1, offset: 0.8 },
      { transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width})`, opacity: 0 },
    ], { duration: 620, delay: i * 12, fill: 'both' }).finished;
  });
  Promise.allSettled(anims).then(() => layer.remove());
}

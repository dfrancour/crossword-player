// Made-up solves of an acrostic, for seeing how often each badge is given: 2 to
// 6 players, some better at clues and some at reading, each with a way of going
// about it, through a real room. The same seed is the same solve. Nobody had
// solved one here when this was written, so how people go about it is a guess.
import { Room } from '../core/room.mjs';
import { sample } from './acrostics.mjs';

// 0 to 1, the same every time (mulberry32).
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The finished room, and who played. players: how many, else 2 to 6. hard: how
// much harder the clues are than usual, in letters needed (0.1: a tenth more).
export function game(seed, { players: count, hard = 0 } = {}) {
  const rnd = random(seed), between = (lo, hi) => lo + (hi - lo) * rnd();
  const spread = (sd) => sd * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const puzzle = sample(), { words, solution } = puzzle;
  const answers = words.filter((w) => w.dir === 'down'), quote = words.filter((w) => w.dir === 'across'), row = words.at(-1);
  const right = ([x, y]) => solution[y][x];

  let now = 1000;
  const room = new Room(puzzle, { now: () => now, defer: () => {} });
  const n = count ?? pick([2, 2, 2, 3, 3, 4, 5, 6]), group = between(-0.12, 0.12);
  const clueHard = new Map(answers.map((w) => [w, between(0.15, 0.95) + hard]));
  const players = Array.from({ length: n }, (_, i) => {
    const clues = group + spread(0.15), reads = group + spread(0.15);
    return {
      conn: { identity: `p${i}`, name: `p${i}`, lastSeq: 0, send() {}, close() {} },
      clues, reads,
      // How likely each is to be what they try next.
      habit: { clue: between(0.4, 1), quote: between(0.1, 0.8), row: rnd() < 0.5 ? between(0.02, 0.12) : 0 },
      key: between(0.22, 0.6), // seconds a letter
      look: between(10, 25),   // seconds to look at something
      free: between(5, 25),    // when they next do something
      doing: null,
      // The share of its letters a word must have before they see it, less
      // than none for one they know outright.
      needs: new Map([
        ...answers.map((w) => [w, clueHard.get(w) - clues + spread(0.14) - 0.1]),
        ...quote.map((w) => [w, between(0.35, 0.9) - reads - (w.cells.length < 4 ? 0.1 : 0)]),
        [row, between(0.35, 0.75) - reads],
      ]),
    };
  });
  for (const p of players) room.join(p.conn);
  room.open(players[0].conn);

  const has = ([x, y]) => room.cells[y][x].v;
  const filled = (cells) => cells.filter(has).length / cells.length;
  const landed = new Map(); // when each square last got a letter
  const fresh = (w) => Math.max(...w.cells.map((q) => landed.get(String(q)) ?? -1));
  const missing = (w) => w.cells.some((q) => has(q) !== right(q));
  // The longer they've been at it, the less they need. How far along the
  // quotation they can read: a word helps with the one after it.
  const sees = (p, w, near = w.cells, help = 0) => filled(near) >= p.needs.get(w) - help - now / 1000 / 9000;
  function reading(p, from) {
    const run = [];
    for (let k = from; k < quote.length; k++) {
      const near = quote.slice(Math.max(0, k - 1), k + 2).flatMap((w) => w.cells);
      if (missing(quote[k]) && !sees(p, quote[k], near, Math.min(0.24, run.length * 0.08))) break;
      run.push(quote[k]);
    }
    return run;
  }
  function next(p) {
    const { clue, quote: q, row: r } = p.habit;
    let at = rnd() * (clue + q + r);
    if ((at -= clue) < 0) {
      const w = pick(answers.filter(missing).length ? answers.filter(missing) : answers);
      return sees(p, w) ? { dir: 'down', words: [w] } : null;
    }
    if ((at -= q) < 0) {
      // They go where there's something to go on, or something new.
      const open = quote.map((w, k) => [w, k]).filter(([w]) => missing(w));
      const [, k] = rnd() < 0.5
        ? pick(open.sort((a, b) => fresh(b[0]) - fresh(a[0])).slice(0, 5))
        : [pick(open), pick(open), pick(open)].sort((a, b) => filled(b[0].cells) - filled(a[0].cells))[0];
      const run = reading(p, k);
      return run.length ? { dir: 'across', words: run } : null;
    }
    return missing(row) && sees(p, row) ? { dir: 'acrostic', words: [row.cells.length > 12 && rnd() < 0.6 ? { ...row, cells: row.cells.slice(0, 9) } : row] } : null;
  }

  for (let turns = 0; !room.solved && turns < 50_000; turns++) {
    const p = players.reduce((a, b) => (b.free < a.free ? b : a));
    now = 1000 + p.free * 1000;
    if (!p.doing) {
      const what = next(p);
      p.free += p.look * between(0.5, 1.8);
      // Now and then a wrong letter, seen and put right as they go or left there.
      if (what) p.doing = { dir: what.dir, squares: what.words.flatMap((w) => w.cells), slip: rnd() < 0.08 };
      continue;
    }
    const { dir, squares } = p.doing;
    let q = squares.shift();
    while (q && has(q) === right(q)) q = squares.shift();
    if (!q) { p.doing = null; p.free += between(1, 5); continue; }
    const slip = p.doing.slip && rnd() < 0.2;
    if (slip && rnd() < 0.7) squares.unshift(q);
    room.handle(p.conn, { t: 'set', cells: [[...q, slip ? 'Q' : right(q)]], dir });
    landed.set(String(q), now);
    p.free += p.key * between(0.6, 2);
  }
  return { room, players: n };
}

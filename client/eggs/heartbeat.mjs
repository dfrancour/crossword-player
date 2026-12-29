// HEARTBEAT: the lines between the page's sections are the trace of a heart. A
// pen goes along each, and draws every beat as it's had by the wordmark, which
// flushes and thumps. After the third it skips one, and comes back with a bigger.
// Then the lines spring flat again.

import { clamp } from './motion.mjs';
import { settled, visible } from './page.mjs';

const SPAN = 5300; // ms, for the pen to go the length of a line
const BEATS = [[420, 1], [1280, 1], [2140, 1], [3820, 1.45], [4660, 1]]; // when, and how strong
const SETTLE = 800;

// How high the trace is, this long after a beat: its small wave before, the spike
// and its dips, and the slow wave after. In ms: how high, when, how wide.
const WAVES = [[0.14, -170, 40], [-0.12, -34, 12], [1, 0, 14], [-0.27, 32, 13], [0.26, 240, 62]];
const trace = (/** @type {number} */ t) => BEATS.reduce((sum, [at, much]) => sum + much * WAVES.reduce((s, [high, when, wide]) => s + high * Math.exp(-(((t - at - when) / wide) ** 2)), 0), 0);

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, calm }) {
  await settled();
  const probe = document.createElement('i');
  mark.append(probe);
  const color = (/** @type {string} */ c) => { probe.style.color = c; return getComputedStyle(probe).color; };
  const red = color('var(--wrong)'), flush = color('color-mix(in oklch, var(--wrong) 45%, var(--fill))'), word = getComputedStyle(squares[0]).backgroundColor;
  probe.remove();

  // The lines on screen, each with its trace, as high as there's room for over it.
  const HIGH = squares[0].offsetWidth * 0.62, UP = Math.ceil(HIGH * 1.6), DOWN = 20;
  const rules = visible('.home > .shelf').map((shelf) => {
    const r = shelf.getBoundingClientRect(), look = getComputedStyle(shelf);
    const w = r.width, part = (/** @type {Partial<CSSStyleDeclaration>} */ style) => {
      const el = document.createElement('div');
      Object.assign(el.style, { position: 'absolute', left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, width: `${w}px`, zIndex: '20', pointerEvents: 'none' }, style);
      return el;
    };
    const points = [];
    for (let t = 0; t <= SPAN; t += 5) points.push(`${((t / SPAN) * w).toFixed(2)},${(UP + 0.5 - HIGH * trace(t)).toFixed(2)}`);
    const drawn = part({ marginTop: `${-UP}px`, height: `${UP + DOWN}px`, transformOrigin: `0 ${UP + 0.5}px` });
    drawn.innerHTML = `<svg width="${w}" height="${UP + DOWN}" style="display: block; overflow: visible" aria-hidden="true"><polyline points="${points.join(' ')}" fill="none" stroke="${red}" stroke-width="1.75" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
    const rest = part({ height: '1px', background: look.borderTopColor, transformOrigin: '100% 0' }); // the line, as far as it hasn't got to
    const pen = part({ width: '7px', height: '7px', margin: '-3px', borderRadius: '50%', background: red, boxShadow: `0 0 10px 2px color-mix(in srgb, ${red} 55%, transparent)` });
    return { shelf, w, drawn, rest, pen };
  });

  if (calm) {
    // One picture, of all of it, that comes and goes.
    const all = rules.map((l) => l.drawn);
    stage.add(all);
    squares.forEach((sq) => sq.animate([{ backgroundColor: word }, { backgroundColor: flush, offset: 0.2 }, { backgroundColor: flush, offset: 0.8 }, { backgroundColor: word }], { duration: 4000 }));
    await stage.still(all, { stay: 2400 });
    return;
  }

  // On a phone the wordmark's clue is where the first line's beats go.
  const clue = /** @type {HTMLElement} */ (mark.parentElement?.querySelector('.mark-clue'));
  if (clue.offsetTop > mark.offsetTop + mark.offsetHeight / 2) {
    const away = clue.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    stage.undo(() => away.cancel());
  }
  stage.dress(mark, { zIndex: '20' });
  stage.clip('overflowX');
  stage.dress(rules.map((l) => l.shelf), { borderTopColor: 'transparent' });
  stage.add(rules.flatMap((l) => [l.drawn, l.rest, l.pen]));
  for (const [at, much] of BEATS) {
    const timing = { duration: 560, delay: at - 60, easing: 'ease-out' };
    const beat = [[0, 0], [0.12, 1], [0.32, 0.1], [0.48, 0.55], [1, 0]]; // lub-dub: when, and how strong
    mark.animate(beat.map(([offset, v]) => ({ offset, scale: 1 + v * 0.055 * much })), timing);
    squares.forEach((sq) => sq.animate(beat.map(([offset, v]) => ({ offset, backgroundColor: `color-mix(in oklch, ${flush} ${v * 100}%, ${word})` })), timing));
  }
  await stage.run(SPAN, (t) => {
    const v = t / SPAN, high = HIGH * trace(t);
    for (const { w, drawn, rest, pen } of rules) {
      drawn.style.clipPath = `inset(0 ${w * (1 - v)}px 0 -2px)`;
      rest.style.transform = `scaleX(${1 - v})`;
      pen.style.transform = `translate(${w * v}px, ${0.5 - high}px)`;
    }
  });
  // Flat again, as a plucked string is.
  await stage.run(SETTLE, (t) => {
    const v = t / SETTLE, fade = clamp((v - 0.55) / 0.45);
    for (const { drawn, rest, pen } of rules) {
      drawn.style.clipPath = 'none';
      drawn.style.transform = `scaleY(${Math.exp(-5 * v) * Math.cos(17 * v)})`;
      drawn.style.opacity = String(1 - fade);
      rest.style.transform = 'none';
      rest.style.opacity = String(fade);
      pen.style.opacity = String(1 - clamp(v * 4));
    }
  });
}
